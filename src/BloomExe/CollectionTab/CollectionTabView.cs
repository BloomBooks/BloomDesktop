using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.TeamCollection;
using Bloom.ToPalaso;
using Bloom.Workspace;
using L10NSharp;
using Newtonsoft.Json;
using SIL.Reporting;

namespace Bloom.CollectionTab
{
    public class CollectionTabView : IBloomTabArea, IDisposable
    {
        private readonly CollectionModel _model;
        private WorkspaceTabSelection _tabSelection;
        private BookSelection _bookSelection;
        private BloomWebSocketServer _webSocketServer;
        private TeamCollectionManager _tcManager;
        private SelectedTabChangedEvent _selectedTabChangedEvent;
        private LocalizationChangedEvent _localizationChangedEvent;
        private bool _isDisposed;

        // If we get a book changed event while this tab is not visible (we can only get it for the selected book),
        // this variable keeps track of the book for which we got it, so we can be quite sure to update
        // our data about that book in various ways when we are the active tab again.
        private Book.Book _bookForPendingChanges = null;
        private Book.Book _bookForPendingLabelUpdate = null; // book needing label update when UI ready

        // This is normally (via code in BookSelectionChanged) the same as BookSelection.CurrentSelection.
        // We distinguish it so as to unambiguously identify the (at most) one book which currently
        // has HandleBookContentsChanged() attached to its BookChanged event. This lets us reliably
        // remove that handler when the selection changes or this is disposed.
        private Book.Book _bookSubscribedForContentsChanged;

        internal WorkspaceView WorkspaceView { get; set; }

        public delegate CollectionTabView Factory(); //autofac uses this

        // Event handler delegates stored for unsubscription in Dispose
        private EventHandler _tcStatusChangedHandler;
        private EventHandler<BookSelectionChangedEventArgs> _bookSelectionChangedHandler;

        public CollectionTabView(
            CollectionModel model,
            SelectedTabChangedEvent selectedTabChangedEvent,
            TeamCollectionManager tcManager,
            BookSelection bookSelection,
            WorkspaceTabSelection tabSelection,
            BloomWebSocketServer webSocketServer,
            LocalizationChangedEvent localizationChangedEvent,
            BookRefreshEvent bookRefreshEvent
        )
        {
            _model = model;
            _tabSelection = tabSelection;
            _bookSelection = bookSelection;
            _webSocketServer = webSocketServer;
            _tcManager = tcManager;
            _selectedTabChangedEvent = selectedTabChangedEvent;
            _localizationChangedEvent = localizationChangedEvent;

            // Commented out because of BL-12890, while we think about that.
            //bookRefreshEvent.Subscribe(book => {
            //	// this prevents us responding to book changes too early in the startup process
            //	if(bookSelection.CurrentSelection!=null)
            //		UpdateForBookChanges(book);
            //});

            BookCollection.CollectionCreated += OnBookCollectionCreated;

            _localizationChangedEvent.Subscribe(OnLocalizationChanged);

            //TODO splitContainer1.SplitterDistance = _collectionListView.PreferredWidth;

            _selectedTabChangedEvent.Subscribe(OnSelectedTabChanged);

            SetTeamCollectionStatus(tcManager);
            _tcStatusChangedHandler = (sender, args) =>
            {
                if (WorkspaceView != null && !_isDisposed)
                {
                    SafeInvoke.InvokeIfPossible(
                        "update TC status",
                        WorkspaceView,
                        false,
                        () => SetTeamCollectionStatus(tcManager)
                    );
                }
            };
            TeamCollectionManager.TeamCollectionStatusChanged += _tcStatusChangedHandler;

            _bookSelectionChangedHandler = (sender, e) =>
                BookSelectionChanged(bookSelection.CurrentSelection);
            bookSelection.SelectionChanged += _bookSelectionChangedHandler;
        }

        private void OnLocalizationChanged(object unused)
        {
            _webSocketServer.SendEvent("collection", "reload");
        }

        private void OnSelectedTabChanged(object obj)
        {
            if (_tabSelection.ActiveTab == WorkspaceTab.collection)
            {
                Logger.WriteEvent("Entered Collections Tab");
                if (_bookForPendingChanges != null)
                    UpdateForBookChanges(_bookForPendingChanges);
            }
        }

        private void BookSelectionChanged(Book.Book book)
        {
            DetachBookContentsChangedHandler();

            if (book == null)
                return;
            if (book.IsSaveable)
                _model.UpdateThumbnailAsync(book);

            _bookSubscribedForContentsChanged = book;
            book.ContentsChanged += HandleBookContentsChanged;
        }

        private void HandleBookContentsChanged(object sender, EventArgs args)
        {
            var book = sender as Book.Book;
            if (book == null)
            {
                return;
            }

            if (_tabSelection.ActiveTab == WorkspaceTab.collection)
            {
                UpdateForBookChanges(book);
            }
            else
            {
                _bookForPendingChanges = book;
            }
        }

        private void DetachBookContentsChangedHandler()
        {
            if (_bookSubscribedForContentsChanged == null)
            {
                return;
            }

            _bookSubscribedForContentsChanged.ContentsChanged -= HandleBookContentsChanged;
            _bookSubscribedForContentsChanged = null;
        }

        /// <summary>
        /// Review: this doesn't feel comfortable here. But the Workspace needs it, and it has
        /// a reference to this and not to the model. The alternative would be to have a public
        /// Model property. I think this is better, at least until we have more reasons to
        /// make the model public.
        /// This should be thread safe, since the methods that create collections and BookInfos
        /// are locked.
        /// </summary>
        /// <param name="id"></param>
        /// <returns></returns>
        public BookInfo GetBookInfoByFolderPath(string path)
        {
            return _model.GetBookInfoByFolderPath(path);
        }

        private void UpdateForBookChanges(Book.Book book)
        {
            if (book.BookData.GetVariableOrNull("bookTitle", book.Language1Tag) == null)
            {
                var saveNeeded = false;
                if (!string.IsNullOrEmpty(book.BookInfo.Title))
                {
                    saveNeeded = true;
                }
                book.BookInfo.Title = "";
                if (!String.IsNullOrEmpty(book.BookInfo.AllTitles))
                {
                    var titleDict = JsonConvert.DeserializeObject<Dictionary<string, string>>(
                        book.BookInfo.AllTitles
                    );
                    if (titleDict != null && titleDict.ContainsKey(book.Language1Tag))
                    {
                        titleDict.Remove(book.Language1Tag);
                        saveNeeded = true;
                        book.BookInfo.AllTitles = JsonConvert.SerializeObject(titleDict);
                    }
                }
                book.BookInfo.ThumbnailLabel = book.BookInfo.GetBestDisplayTitle(
                    book.CollectionSettings,
                    book
                );
                // While an AI is changing the book's files, our copy of meta.json and the like is older than they are.
                if (saveNeeded && book.IsSaveable)
                    book.BookInfo.Save(); // if we don't save here, the old title stays in the meta.json file.
            }
            _model.UpdateThumbnailAsync(book);
            // Queue the label update to be sent when the collection pane signals it's ready.
            _bookForPendingLabelUpdate = book;

            // This message causes the preview to update.
            _webSocketServer.SendEvent("bookContent", "reload");
            _bookForPendingChanges = null;
        }

        private void OnBookCollectionCreated(object collection, EventArgs args)
        {
            var c = collection as BookCollection;
            if (c.ContainsDownloadedBooks)
            {
                c.FolderContentChanged += (sender, eventArgs) =>
                {
                    if (_isDisposed)
                    {
                        Debug.Fail(
                            "FolderContentChanged handler invoked from a CollectionTabView that has already been disposed. Did the collection have cleanup such as StopWatchingDirectory() occur?"
                        );
                        return;
                    }
                    // Not every change there is a book: before each download, FolderWriteCheck writes
                    // a file in this folder and deletes it again (BL-17523). A book there may also have
                    // been deleted. Either way, the list of books has already been told to reload.
                    if (!Directory.Exists(eventArgs.Path))
                        return;
                    if (_tabSelection.ActiveTab == WorkspaceTab.collection)
                    {
                        try
                        {
                            // We got a new or modified book in the downloaded books collection.
                            // If this (collection) tab is active, we want to select it.
                            // (If we're in the middle of editing or publishing some book, we
                            // don't want to change that.)
                            // One day we may enhance it so that we switch tabs and show it,
                            // but there are states where that would be dangerous.
                            var newBook = new BookInfo(eventArgs.Path, false);
                            var book = _model.GetBookFromBookInfo(newBook);
                            if (string.IsNullOrEmpty(book.Storage.ErrorMessagesHtml))
                            {
                                // Happy path. Usually we can make a book object out of a downloaded book folder.
                                _bookSelection.SelectBook(book, false);
                            }
                            else
                            {
                                // We failed to load it. In BL-12034, this took the form of not finding an HTM
                                // file in the folder. This might be because debouncing didn't work
                                // and we haven't finished copying the folder to the final destination.
                                // Try again in a couple of seconds.
                                var t = new Timer();
                                var retries = 1;
                                t.Tick += (o, args1) =>
                                {
                                    retries++;
                                    book = _model.GetBookFromBookInfo(newBook);
                                    if (string.IsNullOrEmpty(book.Storage.ErrorMessagesHtml))
                                    {
                                        t.Stop();
                                        t.Dispose();
                                        _bookSelection.SelectBook(book, false);
                                    }
                                    else if (retries > 3)
                                    {
                                        t.Stop();
                                        t.Dispose();
                                        // Locks Bloom up. Come back to this in 5.6 (BL-12034)
                                        //ErrorReport.NotifyUserOfProblem(book.Storage.ErrorMessagesHtml);

                                        // So instead, go ahead and select it, even though it won't get added to the list
                                        // of books if it has no HTML file. This at least allows the user to see the message once.
                                        _bookSelection.SelectBook(book, false);
                                    }
                                };
                                t.Interval = 2000;
                                t.Start();
                                return;
                            }
                        }
                        catch (Autofac.Core.DependencyResolutionException e)
                        {
                            // e.g. if BookInfo constructor fails
                            NonFatalProblem.Report(
                                ModalIf.Alpha,
                                PassiveIf.All,
                                shortUserLevelMessage: "The downloaded book could not be opened.", // Since this is expected to be very rare, we don't bother localizing this, not even in LowPriority.xlf
                                moreDetails: $"Folder: {eventArgs.Path}",
                                exception: e
                            );
                        }
                    }
                };
            }
        }

        public void ReadyToShowCollections()
        {
            void work()
            {
                // I'm not sure this is the best place to do this. The old LibraryListView had a comment:
                // "If we repair duplicates and there is a reason to toast (e.g. locked meta.json file),
                // The ongoing UI activity focuses Bloom over top of the toast after a brief flash.
                // For that reason, we add a new stage for tasks that need to happen after the UI is updated."
                // I don't fully understand that. In that view, it was done after we created the collection buttons.
                // My current inclination is that it's not a view responsibility at all.
                // However, until we get rid of the old collection tab, it's tricky to move it, so I've just
                // duplicated it here.
                // Doing it at this point seems to work fine.
                CheckForDuplicatesAndRepair();
            }

            if (WorkspaceView != null && WorkspaceView.InvokeRequired)
                WorkspaceView.Invoke((Action)work);
            else
                work();
        }

        private void CheckForDuplicatesAndRepair()
        {
            var collectionPath = _model.TheOneEditableCollection.PathToDirectory;
            // A book's ID may not be changed if we have a TC and the book is actually in the shared folder.
            // Eventually we may allow it if the book is checked out.
            BookInfo.CheckForDuplicateInstanceIdsAndRepair(
                collectionPath,
                (bookPath) =>
                {
                    if (_tcManager?.CurrentCollection == null)
                    {
                        return true; // OK to change, not a TC.
                    }
                    // Only OK if not present in the TC repo.
                    return !_tcManager.CurrentCollection.IsBookPresentInRepo(
                        Path.GetFileName(bookPath)
                    );
                }
            );
        }

        public string CollectionTabLabel
        {
            get
            {
                return LocalizationManager.GetString(
                    "CollectionTab.CollectionTabLabel",
                    "Collections"
                );
            }
        }

        public string HelpTopicUrl
        {
            get { return "/Tasks/Collections_tab_tasks/Collections_tab_tasks_overview.htm"; }
        }

        /// <summary>
        /// Update the TeamCollection button text/icon/color. Called at Idle time or startup, on the UI thread.
        /// N.B.: It also gets called if the user tries to do something and the TeamCollection suddenly
        /// recognizes it is in a disconnected state.
        /// </summary>
        internal void SetTeamCollectionStatus(ITeamCollectionManager tcManager)
        {
            var status = tcManager?.CollectionStatus ?? TeamCollectionStatus.None;
            _webSocketServer.SendString("collection", "tcStatus", status.ToString());

            // This will cause the CollectionsTabBookPane to reload the status of the book
            // (and the collection itself), which will trickle down to the status panel.
            if (tcManager?.CollectionStatus == TeamCollectionStatus.Disconnected)
            {
                _webSocketServer.SendEvent("bookTeamCollectionStatus", "reload");
            }
        }

        /// <summary>
        /// Update the Bloom Library status of all the books in the editable collection.
        /// </summary>
        /// <remarks>
        /// I'd much rather not have this method, but code keeping track of which tab is active
        /// only has access to the View classes, not the Model classes. So we have to put it here,
        /// at least for now.
        /// </remarks>
        internal void UpdateBloomLibraryStatus(string bookId)
        {
            var collection = _model.TheOneEditableCollection;
            var bookIds = String.IsNullOrEmpty(bookId)
                ? collection.GetBookInfos().Select(info => info.Id)
                : new[] { bookId };
            collection.FetchBloomLibraryStatusInBackground(bookIds);
        }

        /// <summary>
        /// Called by the frontend when the collection pane has finished loading
        /// and is ready to receive book label updates.  This will realphabetize
        /// a renamed book.
        /// </summary>
        internal void ProcessPendingBookLabelUpdate()
        {
            if (_bookForPendingLabelUpdate != null)
            {
                _model.UpdateLabelOfBookInEditableCollection(_bookForPendingLabelUpdate);
                _bookForPendingLabelUpdate = null;
            }
        }

        public void Dispose()
        {
            if (_isDisposed)
                return;

            _isDisposed = true;
            DetachBookContentsChangedHandler();
            BookCollection.CollectionCreated -= OnBookCollectionCreated;
            _localizationChangedEvent.Unsubscribe(OnLocalizationChanged);
            _selectedTabChangedEvent.Unsubscribe(OnSelectedTabChanged);

            // Unsubscribe from standard C# events
            if (_tcStatusChangedHandler != null)
            {
                TeamCollectionManager.TeamCollectionStatusChanged -= _tcStatusChangedHandler;
            }

            if (_bookSelectionChangedHandler != null && _bookSelection != null)
            {
                _bookSelection.SelectionChanged -= _bookSelectionChangedHandler;
            }

            try
            {
                var collections =
                    _model?.GetBookCollections(true) ?? Enumerable.Empty<BookCollection>();
                foreach (var collection in collections)
                    collection?.StopWatchingDirectory();
            }
            catch (Exception e)
            {
                Debug.WriteLine("Caught exception in CollectionTabView.Dispose(): {0}", e);
                if (!Program.RunningInConsoleMode)
                    throw;
            }
        }
    }
}
