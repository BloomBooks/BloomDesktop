using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.web.controllers;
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
        private readonly ProcessBookApi _processBookApi;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly BookSelection _bookSelection;

        // Called by autofac, which creates the one instance and registers it with the server.
        public BookLockApi(
            BookLocks bookLocks,
            ExternalApi externalApi,
            ProcessBookApi processBookApi,
            CollectionModel collectionModel,
            EditingModel editingModel,
            BookSelection bookSelection
        )
        {
            _bookLocks = bookLocks;
            _externalApi = externalApi;
            _processBookApi = processBookApi;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _bookSelection = bookSelection;
            _bookLocks.Changed += OnChanged;
            _bookLocks.MustReadAgain += OnMustReadAgain;
            _bookLocks.RunRelease = SoonOnUiThread;
        }

        /// <summary>Register the endpoints.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // POST {paths, chat?, processId?} before an AI changes some books in the open collection. On
            // the UI thread because it saves the page that is open. external/update-book ends the lock.
            // Replies {books: [{bookFolder, newBookFolder}]}, since saving can rename a book's folder.
            apiHandler.RegisterEndpointHandler(
                "external/lock-book",
                HandleLockBooks,
                handleOnUiThread: true,
                requiresSync: false
            );
            // POST the id of a locked book to have it back. The lock ends on the UI thread, where nothing can
            // save Bloom's old copy before we have read the book again. The Assistant's AI has to stop first.
            apiHandler
                .RegisterEndpointHandler(
                    "bookLock/takeBack",
                    request =>
                    {
                        var id = request.RequiredPostString();
                        if (_bookLocks.TakeBack(id))
                            _externalApi.ReadBookAgain(id, keepPlace: true);
                        request.PostSucceeded();
                    },
                    handleOnUiThread: true,
                    requiresSync: false
                )
                .OnlyForBloomsPages = true;
        }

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
                whyNot = LockBooks(
                    paths.Values<string>(),
                    (string)data["chat"],
                    (int?)data["processId"],
                    out books
                );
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

        /// <summary>What an AI hears that the person has stopped.</summary>
        internal const string kStopped =
            "The person has stopped you. Do not change any books until they ask for something again.";

        /// <summary>Part of what an AI hears about a book that stays unlockable until the person selects another.</summary>
        internal const string kIsCopyOfSelected = "is a copy of the one that is selected in Bloom";

        /// <summary>
        /// Lock some books, after saving what the person typed. Call it on the UI thread. Returns null, or
        /// why we did not, in words for an AI.
        /// </summary>
        /// <param name="chatId">see BookLock</param>
        /// <param name="processId">see BookLock</param>
        /// <param name="locked">the folders that we were asked for, and what they are called now</param>
        internal string LockBooks(
            IEnumerable<string> folders,
            string chatId,
            int? processId,
            out List<(string id, string asked, string folder)> locked
        )
        {
            locked = new List<(string id, string asked, string folder)>();
            if (!_bookLocks.MayLock(chatId))
                return kStopped;
            if (_collectionModel.IsEditableCollectionATeamCollection)
                return "Using an AI to change the books of a Team Collection does not work yet.";
            if (_processBookApi.IsFinishingABook)
                return "Bloom is busy finishing a book. Try again when it has finished.";
            var books = _collectionModel.TheOneEditableCollection.GetBookInfos().ToList();
            var selected = _collectionModel.GetSelectedBookOrNull();
            foreach (var asked in folders)
            {
                var folder = Path.GetFullPath(asked).TrimEnd('\\', '/');
                bool IsIt(string f) => ProcessBookApi.AreSameFolder(f, asked);
                var isSelected = IsIt(selected?.FolderPath);
                // The AI may have made the book, or have given it this name, since Bloom read the collection.
                var id = isSelected
                    ? selected.ID
                    : books.FirstOrDefault(b => IsIt(b.FolderPath))?.Id
                        ?? BookMetaData.FromFolder(folder)?.Id;
                if (id == null)
                    return "There is no book at " + folder;
                // Locks go by id, so this one would keep Bloom from saving what the person types in the original.
                if (!isSelected && id == selected?.ID && Directory.Exists(selected.FolderPath))
                    return $"The book in {folder} {kIsCopyOfSelected}, {selected.FolderPath}, with the same id. Bloom does not have the copy open, so you can change it without a lock.";
                if (_bookLocks.IsLockedByAnother(id, processId, chatId))
                    return $"Another AI is changing the book in {folder} at this moment. Do not change it, and tell the person.";
                if (isSelected)
                {
                    if (WhyNotLockSelectedBook(selected) is { } whyNot)
                        return whyNot;
                    // What the person typed must be in the file, where the AI will find it.
                    if (!_editingModel.SaveCurrentPageAndBook())
                        return "Bloom could not save the page that the person has open, so the book is not locked. Do not change it. Bloom has told the person what is wrong.";
                    // Saving can rename the folder.
                    folder = selected.FolderPath;
                }
                locked.Add((id, asked, folder));
            }
            return _bookLocks.Lock(locked.Select(b => (b.id, b.folder)), processId, chatId)
                ? null
                : kStopped;
        }

        /// <summary>
        /// Why an AI must not change the selected book at this moment, or null. The words "Bloom is
        /// busy" tell the AI's program to try again for a while.
        /// </summary>
        private string WhyNotLockSelectedBook(Book.Book selected)
        {
            if (ProcessBookApi.OtherWork is { } otherWork)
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
        /// Tell Bloom's pages and tabs that the selected book has been locked, or that its lock has ended. This
        /// waits for its turn on the UI thread, so that a page can be typed on again only when the book has
        /// been read again.
        /// </summary>
        private void OnChanged(string id)
        {
            SoonOnUiThread(() =>
            {
                // This is how a change of whether the book can be saved reaches the pages, tabs, menus and
                // buttons. It makes the selected book's thumbnail again, among other things, so other books
                // must not cause it.
                if (_bookSelection.CurrentSelection?.ID == id)
                    _bookSelection.InvokeSelectionChanged(false);
            });
        }

        /// <summary>
        /// Do something when its turn comes on the UI thread. Nothing happens if Bloom's window is gone, or if
        /// the collection closes first.
        /// </summary>
        private static void SoonOnUiThread(Action action)
        {
            var shell = Shell.GetShellOrNull();
            if (shell != null && !shell.IsDisposed && shell.IsHandleCreated)
                BloomApiHandler.RunOffTheApiLock(action);
        }

        /// <summary>
        /// The Assistant's AI stopped without having Bloom read these books again, and may have changed them.
        /// </summary>
        private void OnMustReadAgain(IReadOnlyList<string> ids)
        {
            // Reading a book, for its thumbnail, takes too long for hundreds of books. So of several, we read only the
            // one that the person is looking at.
            var selectedId = _collectionModel.GetSelectedBookOrNull()?.ID;
            if (ids.Contains(selectedId))
                _externalApi.ReadBookAgain(selectedId, keepPlace: true);
            else if (ids.Count == 1)
                _externalApi.ReadBookAgain(ids[0], keepPlace: true);
            else
                _collectionModel.ReloadEditableCollection();
        }

        /// <summary>Stop reacting to changes, because the collection is closing.</summary>
        public void Dispose()
        {
            _bookLocks.Changed -= OnChanged;
            _bookLocks.MustReadAgain -= OnMustReadAgain;
        }
    }
}
