using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.TeamCollection;
using Bloom.ToPalaso;
using Bloom.Utils;
using Bloom.WebLibraryIntegration;
using Newtonsoft.Json;
using SIL.IO;
using SIL.Reporting;
using SIL.Windows.Forms.FileSystem;

namespace Bloom.Collection
{
    public class BookCollection
    {
        public enum CollectionType
        {
            TheOneEditableCollection,
            SourceCollection,
        }

        public delegate BookCollection Factory(
            string path,
            CollectionType collectionType,
            CollectionSettings collectionSettings = null
        ); //autofac uses this

        public EventHandler CollectionChanged;

        private readonly string _path;
        private List<BookInfo> _bookInfos;
        private TeamCollectionManager _tcManager;

        private readonly BookSelection _bookSelection;
        private IUiTimer _folderChangeDebounceTimer;
        private static HashSet<string> _changingFolders = new HashSet<string>();
        private BloomWebSocketServer _webSocketServer;

        private CollectionSettings _collectionSettings;

        public static event EventHandler CollectionCreated;

        //for moq only
        public BookCollection() { }

        // For unit tests only.
        internal BookCollection(List<BookInfo> state)
        {
            _bookInfos = state;
        }

        public BookCollection(
            string path,
            CollectionType collectionType,
            BookSelection bookSelection,
            TeamCollectionManager tcm = null,
            CollectionSettings collectionSettings = null,
            BloomWebSocketServer webSocketServer = null
        )
        {
            _path = path;
            _bookSelection = bookSelection;
            _tcManager = tcm;
            _webSocketServer = webSocketServer;
            _collectionSettings = collectionSettings;

            Type = collectionType;

            if (collectionType == CollectionType.TheOneEditableCollection)
            {
                MakeCollectionCSSIfMissing();
            }

            CollectionCreated?.Invoke(this, new EventArgs());

            if (ContainsDownloadedBooks)
            {
                WatchDirectory();
            }
        }

        /// <summary>
        /// Called when a file system watcher notices a new book (or some similar change) in our downloaded books folder.
        /// This will happen on a thread-pool thread.
        /// Since we are updating the UI in response we want to deal with it on the main thread.
        /// That also has the effect of a lock, preventing multiple threads trying to respond to changes.
        /// The main purpose of this method is to debounce such changes, since lots of them may
        /// happen in succession while downloading a book, and also some that we don't want
        /// to process may happen while we are selecting one. Debounced changes result in a websocket message
        /// that acts as an event for Javascript, and also raising a C# event.
        /// </summary>
        private void DebounceFolderChanged(string fullPath)
        {
            var shell = Application.OpenForms.Cast<Form>().FirstOrDefault(f => f is Shell);
            SafeInvoke.InvokeIfPossible(
                "update downloaded books",
                shell,
                true,
                (Action)(
                    () =>
                    {
                        // We may notice a change to the downloaded books directory before the other Bloom instance has finished
                        // copying the new book there. Finishing should not take long, because the download is done...at worst
                        // we have to copy the book on our own filesystem. Typically we only have to move the directory.
                        // As a safeguard, wait half a second before we update things.
                        if (_folderChangeDebounceTimer != null)
                        {
                            // Things changed again before we started the update! Forget the old update and wait until things
                            // are stable for the required interval.
                            _folderChangeDebounceTimer.Stop();
                            _folderChangeDebounceTimer.Dispose();
                        }
                        _folderChangeDebounceTimer = UiThread.Current.CreateTimer();
                        _folderChangeDebounceTimer.Tick += (o, args) =>
                        {
                            try
                            {
                                _folderChangeDebounceTimer.Stop();
                                _folderChangeDebounceTimer.Dispose();
                                _folderChangeDebounceTimer = null;

                                // Updating the books involves selecting the modified book, which might involve changing
                                // some files (e.g., adding a branding image, BL-4914), which could trigger this again.
                                // So don't allow it to be triggered by changes to a folder we're already sending
                                // notifications about.
                                // (It's PROBABLY overkill to maintain a set of these...don't expect a notification about
                                // one folder to trigger a change to another...but better safe than sorry.)
                                // (Note that we don't need synchronized access to this dictionary, because all this
                                // happens only on the UI thread.)
                                if (!_changingFolders.Contains(fullPath))
                                {
                                    try
                                    {
                                        _changingFolders.Add(fullPath);
                                        _webSocketServer.SendEvent(
                                            "editableCollectionList",
                                            "reload:" + PathToDirectory
                                        );
                                        if (FolderContentChanged != null)
                                        {
                                            FolderContentChanged(
                                                this,
                                                new ProjectChangedEventArgs() { Path = fullPath }
                                            );
                                        }
                                    }
                                    finally
                                    {
                                        // Now we need to arrange to remove it again. Not right now, because
                                        // whatever changes might be made during event handling may get noticed slightly later.
                                        // But we don't want to miss it if the book gets downloaded again.
                                        RemoveFromChangingFoldersLater(fullPath);
                                    }
                                }
                            }
                            catch (Exception e)
                            {
                                // Prevent unhandled errors from the event handler from causing fatal errors!
                                NonFatalProblem.Report(
                                    ModalIf.Alpha,
                                    PassiveIf.All,
                                    shortUserLevelMessage: "An error occurred while updating the downloaded book folder", // Since this is expected to be very rare, we don't bother localizing this, not even in LowPriority.xlf
                                    moreDetails: $"Folder: {fullPath}",
                                    exception: e
                                );
                            }
                        };
                        _folderChangeDebounceTimer.Interval = 500;
                        _folderChangeDebounceTimer.Start();
                    }
                )
            );
        }

        // Arrange that the specified path should be removed from changingFolders after 10s.
        // This means for 10s we wont pay attention to new changes to
        // this folder. Probably excessive, but this monitor is meant to catch new downloads;
        // it's unlikely the same book can be downloaded again within 10 seconds.
        private static void RemoveFromChangingFoldersLater(string fullPath)
        {
            var waitTimer = UiThread.Current.CreateTimer();
            waitTimer.Interval = 10000;
            waitTimer.Tick += (sender1, args1) =>
            {
                _changingFolders.Remove(fullPath);
                waitTimer.Stop();
                waitTimer.Dispose();
            };
            waitTimer.Start();
        }

        // We will ignore changes to this folder for 10s. This is typically because it
        // has just been selected. That may result in file mods as the book is brought
        // up to date, but we don't want to treat those changes like a new book or
        // version of a book arriving from BL.
        public static void TemporariliyIgnoreChangesToFolder(string fullPath)
        {
            // Only the folder watcher of the downloaded-books collection reads this list, and its
            // handler needs an open Shell, which a console verb never has. A console verb also has
            // no UI thread to tick the timer that takes the folder off the list again.
            if (Program.RunningInConsoleMode)
                return;
            _changingFolders.Add(fullPath);
            RemoveFromChangingFoldersLater(fullPath);
        }

        private void MakeCollectionCSSIfMissing()
        {
            string path = Path.Combine(_path, "customCollectionStyles.css");
            if (RobustFile.Exists(path))
                return;
            RobustFile.Copy(
                BloomFileLocator.GetBrowserFile(
                    false,
                    "bookLayout",
                    "collection styles override template.css"
                ),
                path
            );
        }

        public CollectionType Type { get; private set; }

        private void NotifyCollectionChanged()
        {
            if (CollectionChanged != null)
                CollectionChanged.Invoke(this, null);
        }

        public void DeleteBook(Book.BookInfo bookInfo)
        {
            var didDelete = ConfirmRecycleDialog.Recycle(bookInfo.FolderPath);
            if (!didDelete)
                return;

            Logger.WriteEvent("After BookStorage.DeleteBook({0})", bookInfo.FolderPath);
            HandleBookDeletedFromCollection(bookInfo.FolderPath);
            if (_bookSelection != null)
            {
                _bookSelection.SelectBook(null);
            }
        }

        /// <summary>
        /// Clears the cached book list so the next call to GetBookInfos will rescan the folder.
        /// Also fires CollectionChanged to notify subscribers (e.g., the React UI) to refresh.
        /// Call this after external changes to the collection folder (e.g., after TC sync renames a folder).
        /// </summary>
        public void InvalidateBookList()
        {
            lock (_bookInfoLock)
            {
                _bookInfos = null;
            }
            CollectionChanged?.Invoke(this, null);
        }

        /// <summary>
        /// Handles side effects of deleting a book (also used when remotely deleted)
        /// </summary>
        /// <param name="bookInfo"></param>
        public void HandleBookDeletedFromCollection(string folderPath)
        {
            lock (_bookInfoLock)
            {
                var normalizedFolderPath = BookStorage.GetNormalizedPathForOS(folderPath);
                var infoToDelete = _bookInfos.FirstOrDefault(b =>
                    BookStorage.GetNormalizedPathForOS(b.FolderPath) == normalizedFolderPath
                );
                //Debug.Assert(_bookInfos.Contains(bookInfo)); this will occur if we delete a book from the BloomLibrary section
                if (infoToDelete != null) // for paranoia. We shouldn't be trying to delete a book that isn't there.
                    _bookInfos.Remove(infoToDelete);
            }
            if (CollectionChanged != null)
                CollectionChanged.Invoke(this, null);
        }

        public virtual string Name
        {
            get
            {
                var dirName = Path.GetFileName(_path);
                //the UI and existing Localizations want to see "templates", but on disk, "templates" is ambiguous, so the name there is "template books".
                return dirName == "template books" ? "Templates" : dirName;
            }
        }

        public string PathToDirectory
        {
            get { return _path; }
        }

        private object _bookInfoLock = new object();

        /// <summary>
        /// True if this folder is one named xMatter, such as templates/xMatter, which holds
        /// front/back matter packs rather than books.
        /// </summary>
        private static bool IsXMatterFolder(string folderPath)
        {
            return string.Equals(
                Path.GetFileName(folderPath.TrimEnd('\\', '/')),
                "xMatter",
                StringComparison.OrdinalIgnoreCase
            );
        }

        // Needs to be thread-safe
        public virtual IEnumerable<Book.BookInfo> GetBookInfos()
        {
            lock (_bookInfoLock)
            {
                if (_bookInfos == null)
                {
                    _watcherIsDisabled = true;
                    try
                    {
                        _bookInfos = new List<Book.BookInfo>();
                        // templates/xMatter is scanned like any other source collection, but what
                        // it holds are front/back matter packs, not books, so it contributes none.
                        var bookFolders = IsXMatterFolder(_path)
                            ? new DirectoryInfo[0]
                            : ProjectContext
                                .SafeGetDirectories(_path)
                                .Select(dir => new DirectoryInfo(dir))
                                .ToArray();

                        //var orderedBookFolders = bookFolders.OrderBy(f => f.Name);
                        var orderedBookFolders = bookFolders.OrderBy(
                            f => f.Name,
                            new NaturalSortComparer<string>()
                        );
                        foreach (var folder in orderedBookFolders)
                        {
                            if (
                                Path.GetFileName(folder.FullName)
                                    .StartsWith(".", StringComparison.Ordinal)
                            ) //as in ".hg"
                                continue;
                            // Don't want a child folder named xMatter either (even
                            // SIL-Cameroon-Mothballed, which no longer has xmatter in its filename).
                            // Compare whole folder names, not substrings of the whole path: a
                            // checkout, a user folder, a collection, or a book with "xmatter"
                            // somewhere in its name must not lose its books.
                            if (IsXMatterFolder(folder.FullName))
                                continue;
                            // Note: this used to be .bloom-ignore. We believe that is no longer used.
                            // It was changed because files starting with dot are normally invisible,
                            // which could make it hard to see why a book is skipped, and also because
                            // we were having trouble finding a way to get a file called .bloom-ignore
                            // included in the filesThatMightBeNeededInOutput list in gulpfile.js.
                            if (RobustFile.Exists(Path.Combine(folder.FullName, "BloomIgnore.txt")))
                                continue;
                            AddBookInfo(folder.FullName);
                        }
                        if (Type == CollectionType.TheOneEditableCollection)
                        {
                            // The list is rebuilt whenever something invalidates it (e.g., a Team Collection
                            // sync), but statuses are kept across rebuilds, so only books we have never
                            // asked about need a query: normally all of them the first time, then none.
                            // So a change on Bloom Library itself (e.g., a teammate uploads one of these
                            // books) shows up the next time Bloom loads this collection (switching back to
                            // the Collections tab does not count), like any other
                            // change there (e.g., the harvester finishing) that Bloom does not poll for.
                            FetchBloomLibraryStatusInBackground(
                                _bookInfos.Select(info => info.Id),
                                onlyIfNeverRequested: true
                            );
                        }
                    }
                    finally
                    {
                        _watcherIsDisabled = false;
                    }
                }

                _bookInfos = _bookInfos.Where(b => Directory.Exists(b.FolderPath)).ToList();

                // Return a snapshot so callers can enumerate without holding the lock,
                // preventing "Collection was modified" exceptions from concurrent updates.
                return _bookInfos.ToList();
            }
        }

        public void UpdateBookInfo(BookInfo info)
        {
            lock (_bookInfoLock)
            {
                var oldIndex = _bookInfos.FindIndex(i => i.Id == info.Id);
                IComparer<string> comp = new NaturalSortComparer<string>();
                var newKey = Path.GetFileName(info.FolderPath);
                if (oldIndex >= 0)
                {
                    // optimize: very often the new one will belong at the same index,
                    // if that's the case we could just replace.
                    _bookInfos.RemoveAt(oldIndex);
                }

                int newIndex = _bookInfos.FindIndex(x =>
                    comp.Compare(newKey, Path.GetFileName(x.FolderPath)) <= 0
                );
                if (newIndex < 0)
                    newIndex = _bookInfos.Count;
                _bookInfos.Insert(newIndex, info);
            }
            NotifyCollectionChanged();
        }

        public void AddBookInfo(BookInfo bookInfo)
        {
            lock (_bookInfoLock)
            {
                _bookInfos.Add(bookInfo);
            }
            NotifyCollectionChanged();
        }

        /// <summary>
        /// Insert a book into the appropriate place. If there is already a book with the same FolderPath, replace it.
        /// </summary>
        /// <param name="bookInfo"></param>
        public void InsertBookInfo(BookInfo bookInfo)
        {
            lock (_bookInfoLock)
            {
                IComparer<string> comparer = new NaturalSortComparer<string>();
                for (int i = 0; i < _bookInfos.Count; i++)
                {
                    var compare = comparer.Compare(_bookInfos[i].FolderPath, bookInfo.FolderPath);
                    if (compare == 0)
                    {
                        _bookInfos[i] = bookInfo; // Replace
                        return;
                    }
                    if (compare > 0)
                    {
                        _bookInfos.Insert(i, bookInfo);
                        return;
                    }
                }
                _bookInfos.Add(bookInfo);
            }
        }

        private bool BackupFileExists(string folderPath)
        {
            var bakFiles = Directory.GetFiles(folderPath, BookStorage.BackupFilename);
            return bakFiles.Length == 1 && RobustFile.Exists(bakFiles[0]);
        }

        private void AddBookInfo(string folderPath)
        {
            if (!Directory.Exists(folderPath))
                return;
            try
            {
                //this is handy when windows explorer won't let go of the thumbs.db file, but we want to delete the folder
                if (
                    Directory.GetFiles(folderPath, "*.htm").Length == 0
                    && Directory.GetFiles(folderPath, "*.html").Length == 0
                    &&
                    // BL-6099: don't hide the book if we at least have a valid backup file
                    !BackupFileExists(folderPath)
                )
                    return;
                var editable = Type == CollectionType.TheOneEditableCollection;
                ISaveContext sc = editable
                    ? _tcManager?.CurrentCollectionEvenIfDisconnected as ISaveContext
                        ?? ExternalPrograms.EditableCollectionSaveContext.Singleton
                    : NoEditSaveContext.Singleton;
                // I think this is no longer true, but at one point we could sometimes (race condition) select a book
                // before its containing collection was initialized.
                // The bookInfo already in the book would eventually be more up-to-date (e.g., its AppearanceSettings gets
                // Initialized) than a new one we would create here. So use it instead of making a new one.
                // Mar 2025: I think this is no longer a problem, because the BookInfo constructor fully loads
                // AppearanceSettings. Not sure, so I'm leaving this code here, but I've made another exception,
                // because it's bad to use the selection BookInfo if it has the wrong SaveContext.
                var reusableSelectionInfo =
                    (
                        folderPath == _bookSelection.CurrentSelection?.FolderPath
                        && _bookSelection.CurrentSelection.BookInfo.SaveContext == sc
                    )
                        ? _bookSelection.CurrentSelection.BookInfo
                        : null;
                // If an external tool (e.g. BloomBridge via external/update-book +
                // process-book) has overwritten this folder on disk with a *different* book — one whose
                // bookInstanceId no longer matches the selected book we have in memory — then reusing the
                // selection's BookInfo would keep the stale id and hide the new book's identity from the
                // collection. The on-disk id is what callers look the book up by, so a rescan that still
                // reports the old id makes the new book unfindable (this is what made external/process-book
                // fail with "could not find a book with id ..." on a re-import). Only reuse the selection's
                // BookInfo when its id still matches what's on disk; otherwise read fresh. (A missing/unreadable
                // meta.json leaves the id as-is, preserving the previous reuse behavior.)
                // NOTE: BookMetaData.FromFolder is not a pure read — on a corrupt-but-recoverable meta.json
                // it can restore from backup (delete/move) and can throw (IOException / FileException). Both
                // are intentionally handled by the catch below, which degrades to an ErrorBookInfo just as a
                // throwing `new BookInfo(...)` would, so don't "optimize" this assuming it only reads.
                if (
                    reusableSelectionInfo != null
                    && (BookMetaData.FromFolder(folderPath)?.Id ?? reusableSelectionInfo.Id)
                        != reusableSelectionInfo.Id
                )
                {
                    reusableSelectionInfo = null;
                }
                var bookInfo = reusableSelectionInfo ?? new BookInfo(folderPath, editable, sc);
                // ThumbnailLabel is read only for a book whose meta.json has no title (see
                // CollectionApi.HandleBooksRequest); otherwise the button shows the title. Working it
                // out can mean parsing the whole book, so don't do it for books that will not use it.
                if (string.IsNullOrEmpty(bookInfo.Title))
                    bookInfo.ThumbnailLabel = bookInfo.GetBestDisplayTitle(
                        _collectionSettings,
                        _bookSelection.CurrentSelection
                    );
                _bookInfos.Add(bookInfo);
            }
            catch (Exception e)
            {
                // A folder may disappear while rescanning (for example, immediately after delete).
                // In that case, do not create an ErrorBookInfo placeholder entry.
                if (!Directory.Exists(folderPath))
                    return;
                if (e.InnerException != null)
                {
                    e = e.InnerException;
                }
                var jsonPath = Path.Combine(folderPath, BookInfo.MetaDataFileName);
                Logger.WriteError("Reading " + jsonPath, e);
                try
                {
                    Logger.WriteEvent(
                        jsonPath
                            + " Contents: "
                            + System.Environment.NewLine
                            + RobustFile.ReadAllText(jsonPath)
                    );
                }
                catch (Exception readError)
                {
                    Logger.WriteError("Error reading " + jsonPath, readError);
                }

                //_books.Add(new ErrorBook(e, path, Type == CollectionType.TheOneEditableCollection));
                _bookInfos.Add(new ErrorBookInfo(folderPath, e) { });
            }
        }

        protected Color CoverColor
        {
            get { throw new NotImplementedException(); }
            set { throw new NotImplementedException(); }
        }

        public const string DownloadedBooksCollectionNameInEnglish = "Books From BloomLibrary.org";

        public bool ContainsDownloadedBooks
        {
            get { return Name == DownloadedBooksCollectionNameInEnglish; }
        }

        /// <summary>
        /// This includes everything in "factoryCollections" (i.e. Templates folder AND Sample Shells:Vaccinations folder)
        /// </summary>
        public bool IsFactoryInstalled
        {
            get { return BloomFileLocator.IsInstalledFileOrDirectory(PathToDirectory); }
        }

        private FileSystemWatcher _watcher;

        /// <summary>
        /// Watch for changes to your directory (currently just additions and updates). Raise FolderContentChanged if you see anything.
        /// </summary>
        public void WatchDirectory()
        {
            _watcher = new FileSystemWatcher();
            _watcher.Path = PathToDirectory;
            // The default filter, LastWrite|FileName|DirectoryName, is probably OK.
            // Watch everything for now.
            // _watcher.Filter = "*.txt";
            _watcher.Created += WatcherOnChange;
            _watcher.Changed += WatcherOnChange; // TODO: Actually, this raises events if the book folder or one of its file is deleted! Unfortunately, can't find easy way to filter these events out. See BL-12433
            // Begin watching.
            _watcher.EnableRaisingEvents = true;
        }

        /// <summary>
        /// This could plausibly be a Dispose(), but I don't want to make BookCollection Disposable, as most of them don't need it.
        /// </summary>
        public void StopWatchingDirectory()
        {
            if (_watcher != null)
            {
                _watcher.Dispose();
                _watcher = null;
            }
        }

        public event EventHandler<ProjectChangedEventArgs> FolderContentChanged;
        private bool _watcherIsDisabled = false;

        private void WatcherOnChange(object sender, FileSystemEventArgs fileSystemEventArgs)
        {
            if (_watcherIsDisabled)
                return;
            lock (_bookInfoLock)
            {
                _bookInfos = null; // Possibly obsolete; next request will update it.
            }
            DebounceFolderChanged(fileSystemEventArgs.FullPath);
        }

        // The Bloom Library status of each book in this collection that is on Bloom Library, by book id.
        // Kept apart from _bookInfos so that rebuilding the book list does not lose it.
        private readonly Dictionary<string, BloomLibraryStatus> _bloomLibraryStatuses =
            new Dictionary<string, BloomLibraryStatus>();

        // The ids of the books whose status has been asked for (or is being fetched).
        private readonly HashSet<string> _bloomLibraryStatusRequested = new HashSet<string>();
        private readonly object _bloomLibraryStatusLock = new object();

        /// <summary>
        /// The Bloom Library status of the book with this id, or null if it is not on Bloom Library
        /// (or we have not found out yet).
        /// </summary>
        public BloomLibraryStatus GetBloomLibraryStatus(string bookId)
        {
            lock (_bloomLibraryStatusLock)
            {
                return _bloomLibraryStatuses.TryGetValue(bookId, out var status) ? status : null;
            }
        }

        /// <summary>
        /// What the badges on the book buttons need, for every book known to be on Bloom Library:
        /// a map from book id to BloomLibraryStatus.GetBadgeInfo(). Books not in it get no badge.
        /// </summary>
        public Dictionary<string, object> GetBloomLibraryBadgeInfo()
        {
            lock (_bloomLibraryStatusLock)
            {
                return _bloomLibraryStatuses.ToDictionary(
                    kvp => kvp.Key,
                    kvp => kvp.Value.GetBadgeInfo()
                );
            }
        }

        /// <summary>
        /// Find out from Bloom Library which of these books are there and in what state, then send
        /// the badge info for the whole collection to the UI in one websocket message. The query runs
        /// in the background and can take a while; it is only for the badges, so nothing waits for it.
        /// </summary>
        /// <param name="onlyIfNeverRequested">If true, skip books whose status has already been
        /// asked for since the collection was opened.</param>
        public void FetchBloomLibraryStatusInBackground(
            IEnumerable<string> bookIds,
            bool onlyIfNeverRequested = false
        )
        {
            List<string> idsToFetch;
            lock (_bloomLibraryStatusLock)
            {
                idsToFetch = bookIds
                    .Distinct()
                    .Where(id =>
                        !onlyIfNeverRequested || !_bloomLibraryStatusRequested.Contains(id)
                    )
                    .ToList();
                _bloomLibraryStatusRequested.UnionWith(idsToFetch);
            }
            if (idsToFetch.Count == 0)
                return;
            Task.Run(() => FetchBloomLibraryStatus(idsToFetch));
        }

        /// <summary>
        /// The body of FetchBloomLibraryStatusInBackground: query Bloom Library (two queries in
        /// sandbox mode), record the results, and broadcast the collection's badge info.
        /// </summary>
        private void FetchBloomLibraryStatus(List<string> bookIds)
        {
            Dictionary<string, BloomLibraryStatus> statusesById = null;
            var sandboxStatusesById = new Dictionary<string, BloomLibraryStatus>();
            try
            {
                var bloomLibraryApiClient = new BloomLibraryBookApiClient();
                statusesById = bloomLibraryApiClient.GetLibraryStatusForBooks(
                    bookIds,
                    forceUseProductionData: true
                );
                if (statusesById != null && BookUpload.UseSandbox)
                {
                    sandboxStatusesById = bloomLibraryApiClient.GetLibraryStatusForBooks(
                        bookIds,
                        forceUseProductionData: false
                    );
                }
            }
            catch (Exception e)
            {
                // E.g., an unexpected response. This only feeds the badges, so treat it like any other failure.
                Logger.WriteEvent("Getting the Bloom Library status of books failed: " + e.Message);
                statusesById = null;
            }
            if (statusesById == null || sandboxStatusesById == null)
            {
                // We couldn't find out (e.g., offline). Leave the badges as they are, and let the next
                // rebuild of the book list try these books again.
                lock (_bloomLibraryStatusLock)
                    _bloomLibraryStatusRequested.ExceptWith(bookIds);
                return;
            }
            lock (_bloomLibraryStatusLock)
            {
                foreach (var id in bookIds)
                {
                    if (
                        // This gives precedence to the production status, if the book is in both places.
                        // We decided not to switch the status to multiple if it is in fact in both production and sandbox.
                        // It's not a problem to have an extra upload in the sandbox,
                        // since it won't create any ambiguity about which one to overwrite;
                        // this is not the kind of duplicate ID usage that 'multiple' is meant to warn about.
                        statusesById.TryGetValue(id, out var status)
                        || sandboxStatusesById.TryGetValue(id, out status)
                    )
                        _bloomLibraryStatuses[id] = status;
                    else
                        _bloomLibraryStatuses.Remove(id);
                }
            }
            _webSocketServer.SendString(
                "bookCollection",
                "bloomLibraryBadges",
                JsonConvert.SerializeObject(GetBloomLibraryBadgeInfo())
            );
        }

        public BookInfo GetBookInfoByFolderPath(string path)
        {
            // This might need adjustment if we ever get Linux/Mac versions working. But I think even if we do we
            // should forbid two books in the same collection with names differing only by case. For one thing,
            // it will be a nightmare to make a TC work on Windows if Linux has created two such books.
            // Assuming that, this change is helpful on Windows (e.g., when renaming a book and only case changed)
            // and should be harmless (maybe even helpful in the same way) on Linux/Mac.
            // If it does need fixing, check out the similar method in CollectionModel.
            return GetBookInfos()
                .FirstOrDefault(b => b.FolderPath.ToLowerInvariant() == path.ToLowerInvariant());
        }

        public BookInfo GetBookInfoById(string id)
        {
            return GetBookInfos().FirstOrDefault(b => b.Id == id);
        }
    }

    public class ProjectChangedEventArgs : EventArgs
    {
        public string Path { get; set; }
    }
}
