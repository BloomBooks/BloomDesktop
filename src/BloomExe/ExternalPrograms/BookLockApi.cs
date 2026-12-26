using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.web.controllers;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// How an AI and Bloom's pages use BookLocks, and what Bloom does when a lock begins or ends.
    /// </summary>
    public class BookLockApi : IDisposable
    {
        private readonly BookLocks _bookLocks;
        private readonly ExternalApi _externalApi;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly BookSelection _bookSelection;
        private readonly BloomWebSocketServer _webSocketServer;

        // Called by autofac, which creates the one instance and registers it with the server.
        public BookLockApi(
            BookLocks bookLocks,
            ExternalApi externalApi,
            CollectionModel collectionModel,
            EditingModel editingModel,
            BookSelection bookSelection,
            BloomWebSocketServer webSocketServer
        )
        {
            _bookLocks = bookLocks;
            _externalApi = externalApi;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _bookSelection = bookSelection;
            _webSocketServer = webSocketServer;
            _bookLocks.Changed += OnChanged;
            _bookLocks.MustReadAgain += OnMustReadAgain;
        }

        /// <summary>Register the endpoints.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // POST {paths, processId?} before an AI changes some books in the open collection. On
            // the UI thread because it saves the page that is open. external/update-book ends the lock.
            // Replies {books: [{bookFolder, newBookFolder}]}, since saving can rename a book's folder.
            apiHandler.RegisterEndpointHandler(
                "external/lock-book",
                HandleLockBooks,
                handleOnUiThread: true,
                requiresSync: false
            );
            // GET the locked books: [{id}]. See ILockedBook in lockedBooks.ts.
            apiHandler
                .RegisterEndpointHandler(
                    "bookLock/lockedBooks",
                    request => request.ReplyWithJson(DescribeLocks()),
                    handleOnUiThread: false,
                    requiresSync: false
                )
                .OnlyForBloomsPages = true;
            // POST the id of a locked book to have it back.
            apiHandler
                .RegisterEndpointHandler(
                    "bookLock/takeBack",
                    request =>
                    {
                        _bookLocks.TakeBack(request.RequiredPostString());
                        request.PostSucceeded();
                    },
                    handleOnUiThread: false,
                    requiresSync: false
                )
                .OnlyForBloomsPages = true;
        }

        private string DescribeLocks() =>
            JsonConvert.SerializeObject(_bookLocks.All.Select(l => new { id = l.Id }));

        private void HandleLockBooks(ApiRequest request)
        {
            string whyNot;
            List<(string id, string asked, string folder)> books;
            try
            {
                var data = JObject.Parse(request.RequiredPostJson());
                if (data["paths"] is not JArray paths)
                {
                    request.Failed("external/lock-book requires the 'paths' of the books");
                    return;
                }
                whyNot = LockBooks(paths.Values<string>(), (int?)data["processId"], out books);
            }
            catch (Exception e)
            {
                // The program that asked must hear about this. The person has done nothing wrong.
                Logger.WriteError("external/lock-book failed", e);
                request.Failed("external/lock-book failed: " + e.Message);
                return;
            }
            if (whyNot != null)
                request.Failed(whyNot);
            else
                request.ReplyWithJson(
                    new
                    {
                        books = books.Select(b => new
                        {
                            bookFolder = b.asked,
                            newBookFolder = b.folder,
                        }),
                    }
                );
        }

        /// <summary>
        /// Lock some books, after saving what the person typed. Call it on the UI thread. Returns null, or
        /// why we did not, in words for an AI.
        /// </summary>
        /// <param name="processId">see BookLocks.Lock</param>
        /// <param name="locked">the folders that we were asked for, and what they are called now</param>
        internal string LockBooks(
            IEnumerable<string> folders,
            int? processId,
            out List<(string id, string asked, string folder)> locked
        )
        {
            locked = new List<(string id, string asked, string folder)>();
            if (_collectionModel.IsEditableCollectionATeamCollection)
                return "Using an AI to change the books of a Team Collection does not work yet.";
            var books = _collectionModel.TheOneEditableCollection.GetBookInfos().ToList();
            var selected = _collectionModel.GetSelectedBookOrNull();
            string WhyNotFree(string id, string folder) =>
                _bookLocks.IsLockedByAnother(id, processId)
                    ? $"Another AI is changing the book in {folder} at this moment. Do not change it, and tell the person."
                    : null;
            foreach (var asked in folders)
            {
                var folder = Path.GetFullPath(asked).TrimEnd('\\', '/');
                bool IsIt(string f) => ExternalApi.AreSameFolder(f, asked);
                if (selected != null && IsIt(selected.FolderPath))
                {
                    var whyNot =
                        WhyNotFree(selected.ID, folder) ?? WhyNotLockSelectedBook(selected);
                    if (whyNot != null)
                        return whyNot;
                    // What the person typed must be in the file, where the AI will find it.
                    if (!_editingModel.SaveCurrentPageAndBook())
                        return "Bloom could not save the page that the person has open, so the book is not locked. Do not change it. Bloom has told the person what is wrong.";
                    locked.Add((selected.ID, asked, selected.FolderPath));
                    continue;
                }
                // The AI may have made the book, or have given it this name, since Bloom read the collection.
                var id =
                    books.FirstOrDefault(b => IsIt(b.FolderPath))?.Id
                    ?? BookMetaData.FromFolder(folder)?.Id;
                if (id == null)
                    return "There is no book at " + folder;
                if (WhyNotFree(id, folder) is { } reason)
                    return reason;
                locked.Add((id, asked, folder));
            }
            _bookLocks.Lock(locked.Select(b => b.id), processId);
            return null;
        }

        /// <summary>
        /// Why an AI must not change the selected book at this moment, or null. The words "Bloom is
        /// busy" tell the AI's program to try again for a while.
        /// </summary>
        private string WhyNotLockSelectedBook(Book.Book selected)
        {
            if (ExternalApi.OtherWork is { } otherWork)
                return $"Bloom is busy {otherWork}. Try again when it has finished.";
            if (
                _editingModel.NavigatingSoSuspendSaving
                || BookProcessor.IsPageLayoutUpdateUnderway(selected)
            )
                return "Bloom is busy showing or laying out a page of this book. Try again in a moment.";
            if (Shell.GetShellOrNull()?.NavigationLocked == true)
                return "Bloom is busy with something that must finish first, such as a dialog that the person has open, or an upload. The book is not locked, so do not change it. Ask the person to finish that, then try again.";
            return null;
        }

        /// <summary>
        /// Do something on the UI thread, soon. Nothing happens if Bloom's window is gone.
        /// </summary>
        private static void SoonOnUiThread(Action action)
        {
            var shell = Shell.GetShellOrNull();
            if (shell != null && !shell.IsDisposed && shell.IsHandleCreated)
                shell.BeginInvoke(action);
        }

        /// <summary>
        /// Tell Bloom's pages and tabs which books are locked. This waits for its turn on the UI thread,
        /// so that a page can be typed on again only when the book has been read again.
        /// </summary>
        private void OnChanged() =>
            SoonOnUiThread(() =>
            {
                _webSocketServer.SendString("bookLock", "lockedBooks", DescribeLocks());
                // This is how a change of whether the book can be saved reaches the tabs, menus and buttons.
                // It makes the selected book's thumbnail again, among other things, so other books must
                // not cause it.
                if (IsNewsAbout(_bookSelection.CurrentSelection?.ID))
                    _bookSelection.InvokeSelectionChanged(false);
            });

        // The ids of the books that were locked when we last told Bloom's tabs about a change.
        private HashSet<string> _lockedBefore = new HashSet<string>();

        /// <summary>
        /// Whether the book with this id (null for none) has been locked, or its lock has ended, since the
        /// last call.
        /// </summary>
        internal bool IsNewsAbout(string bookId)
        {
            var locked = _bookLocks.All.Select(l => l.Id).ToHashSet();
            var isNews =
                bookId != null && locked.Contains(bookId) != _lockedBefore.Contains(bookId);
            _lockedBefore = locked;
            return isNews;
        }

        /// <summary>
        /// The person took back this book, which the AI may have changed.
        /// </summary>
        private void OnMustReadAgain(string id) =>
            SoonOnUiThread(() => _externalApi.ReadBookAgain(id, keepPlace: true));

        /// <summary>Stop reacting to changes, because the collection is closing.</summary>
        public void Dispose()
        {
            _bookLocks.Changed -= OnChanged;
            _bookLocks.MustReadAgain -= OnMustReadAgain;
        }
    }
}
