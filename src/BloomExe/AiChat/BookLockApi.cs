using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.FreezeDoctor;
using Bloom.web.controllers;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// How an AI and Bloom's pages use BookLocks, and what Bloom does when a lock begins or ends.
    /// </summary>
    public class BookLockApi : IDisposable
    {
        private readonly BookLocks _bookLocks;
        private readonly AiChatApi _aiChatApi;
        private readonly ExternalApi _externalApi;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly BookSelection _bookSelection;
        private readonly BloomWebSocketServer _webSocketServer;

        // Called by autofac, which creates the one instance and registers it with the server.
        public BookLockApi(
            BookLocks bookLocks,
            AiChatApi aiChatApi,
            ExternalApi externalApi,
            CollectionModel collectionModel,
            EditingModel editingModel,
            BookSelection bookSelection,
            BloomWebSocketServer webSocketServer
        )
        {
            _bookLocks = bookLocks;
            _aiChatApi = aiChatApi;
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
            // POST {paths, chat?, processId?} before an AI changes some books in the open collection. On
            // the UI thread because it saves the page that is open. external/update-book ends the lock.
            // Replies {books: [{bookFolder, newBookFolder}]}, since saving can rename a book's folder.
            apiHandler.RegisterEndpointHandler(
                "external/lock-book",
                HandleLockBooks,
                handleOnUiThread: true,
                requiresSync: false
            );
            // GET the locked books: [{id, canStop}].
            apiHandler.RegisterEndpointHandler(
                "aiChat/lockedBooks",
                request => request.ReplyWithJson(DescribeLocks()),
                handleOnUiThread: false,
                requiresSync: false
            );
            // POST the id of a locked book to have it back: stops the AI if it is the sidebar's.
            apiHandler.RegisterEndpointHandler(
                "aiChat/endLock",
                request =>
                {
                    if (
                        !GatewayApi.IsFromBloomsOwnPage(
                            request.GetHeader("Origin"),
                            request.GetHeader("Sec-Fetch-Site")
                        )
                    )
                    {
                        request.Failed(
                            HttpStatusCode.Forbidden,
                            "Only Bloom's own pages may take a book back from an AI."
                        );
                        return;
                    }
                    EndLock(request.RequiredPostString());
                    request.PostSucceeded();
                },
                handleOnUiThread: false,
                requiresSync: false
            );
        }

        /// <summary>Give a book back to the person, who asked for it.</summary>
        internal void EndLock(string id)
        {
            var bookLock = _bookLocks.All.FirstOrDefault(l => l.Id == id);
            // It can have ended just now.
            if (bookLock == null)
                return;
            if (bookLock.ChatId != null)
                _aiChatApi.Stop();
            else
                _bookLocks.TakeBack(id);
        }

        private string DescribeLocks() =>
            JsonConvert.SerializeObject(
                _bookLocks.All.Select(l => new { id = l.Id, canStop = l.ChatId != null })
            );

        private void HandleLockBooks(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var folders = data["paths"].Values<string>().ToList();
            var chatId = (string)data["chat"];
            const string kStopped =
                "The person has stopped you. Do not change any books until they ask for something again.";
            if (!_bookLocks.MayLock(chatId))
            {
                request.Failed(kStopped);
                return;
            }
            if (_collectionModel.IsEditableCollectionATeamCollection)
            {
                request.Failed(
                    "Using an AI to change the books of a Team Collection does not work yet."
                );
                return;
            }
            var books = _collectionModel.TheOneEditableCollection.GetBookInfos().ToList();
            var selected = _collectionModel.GetSelectedBookOrNull();
            var result = new List<(string id, string asked, string folder)>();
            foreach (var asked in folders)
            {
                var folder = Path.GetFullPath(asked).TrimEnd('\\', '/');
                bool IsIt(string f) => string.Equals(f, folder, StringComparison.OrdinalIgnoreCase);
                if (selected != null && IsIt(selected.FolderPath))
                {
                    var whyNot = WhyNotLockSelectedBook(selected);
                    if (whyNot != null)
                    {
                        request.Failed(whyNot);
                        return;
                    }
                    // What the person typed must be in the file, where the AI will find it.
                    if (!_editingModel.SaveCurrentPageAndBook())
                    {
                        request.Failed(
                            "Bloom could not save the page that the person has open, so the book is not locked. Do not change it. Bloom has told the person what is wrong."
                        );
                        return;
                    }
                    result.Add((selected.ID, asked, selected.FolderPath));
                    continue;
                }
                // The AI may have made the book, or have given it this name, since Bloom read the collection.
                var id =
                    books.FirstOrDefault(b => IsIt(b.FolderPath))?.Id
                    ?? BookMetaData.FromFolder(folder)?.Id;
                if (id == null)
                {
                    request.Failed("There is no book at " + folder);
                    return;
                }
                result.Add((id, asked, folder));
            }
            if (
                !_bookLocks.Lock(
                    result.Select(b => (b.id, b.folder)),
                    chatId,
                    (int?)data["processId"]
                )
            )
            {
                request.Failed(kStopped);
                return;
            }
            request.ReplyWithJson(
                new
                {
                    books = result.Select(b => new
                    {
                        bookFolder = b.asked,
                        newBookFolder = b.folder,
                    }),
                }
            );
        }

        /// <summary>
        /// Why an AI must not change the selected book at this moment, or null. The words "Bloom is
        /// busy" tell bloom.mjs to try again for a while.
        /// </summary>
        private string WhyNotLockSelectedBook(Book.Book selected)
        {
            if (FreezeDoctorSupport.LongOperationDepth > 0)
                return $"Bloom is busy {FreezeDoctorSupport.StatedActivity}. Try again when it has finished.";
            if (
                _editingModel.NavigatingSoSuspendSaving
                || BookProcessor.IsPageLayoutUpdateUnderway(selected)
            )
                return "Bloom is busy showing or laying out a page of this book. Try again in a moment.";
            if (Shell.GetShellOrNull()?.NavigationLocked == true)
                return "Bloom is busy with something that must finish first, such as an upload, or a dialog that is waiting for the person. Try again when it has finished.";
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
                _webSocketServer.SendString("aiChat", "lockedBooks", DescribeLocks());
                // This is how a change of whether the book can be saved reaches the tabs, menus and buttons.
                if (_bookSelection.CurrentSelection != null)
                    _bookSelection.InvokeSelectionChanged(false);
            });

        /// <summary>
        /// The AI stopped without having Bloom read these books again, and may have changed them.
        /// </summary>
        private void OnMustReadAgain(IReadOnlyList<string> ids) =>
            SoonOnUiThread(() => _externalApi.ReadBooksAgain(ids, keepPlace: true));

        /// <summary>Stop reacting to changes, because the collection is closing.</summary>
        public void Dispose()
        {
            _bookLocks.Changed -= OnChanged;
            _bookLocks.MustReadAgain -= OnMustReadAgain;
        }
    }
}
