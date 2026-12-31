using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.ExternalPrograms;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// Finds out what the sidebar's AI has changed in the books, and puts books back as they were. The
    /// Assistant's snapshot tool keeps the copies (see SnapshotTool). Its methods can take seconds, so do
    /// not call them inside the lock of AiChatApi, unless they say that they are quick.
    /// </summary>
    internal class AiBookChanges : IDisposable
    {
        private readonly CollectionSettings _collectionSettings;
        private readonly CollectionModel _collectionModel;
        private readonly BookLocks _bookLocks;
        private readonly BookLockApi _bookLockApi;
        private readonly BookSelection _bookSelection;

        // The names of the folders of the books that the person had open while the AI was at work. A change
        // to one of these can be theirs, unless it was locked.
        private readonly HashSet<string> _booksOpenedMeanwhile = new HashSet<string>(
            StringComparer.OrdinalIgnoreCase
        );

        // When the AI began its present or latest work.
        private DateTime _startOfWork;

        // The latest snapshot that we have dealt with.
        private volatile int _latestSnapshot;

        /// <summary>
        /// Whether an AI that is not the sidebar's had a book locked while ours did its latest work. A snapshot keeps the
        /// state of all the books, so what that one did can then be among what ours recorded as its own.
        /// </summary>
        public bool AnotherAiWorked { get; private set; }

        private volatile bool _isAtWork;

        // Recording is done one at a time, because Stop and the end of the turn can come together.
        private readonly object _recordingLock = new object();

        // Tests replace this, because ProcessBookApi's refuses to run anything without a main window.
        internal Action<Action, int?> InvokeOnUiThread = ProcessBookApi.InvokeOnUiThread;

        public AiBookChanges(
            CollectionSettings collectionSettings,
            CollectionModel collectionModel,
            BookLocks bookLocks,
            BookLockApi bookLockApi,
            BookSelection bookSelection
        )
        {
            _collectionSettings = collectionSettings;
            _collectionModel = collectionModel;
            _bookLocks = bookLocks;
            _bookLockApi = bookLockApi;
            _bookSelection = bookSelection;
            _bookSelection.SelectionChanged += NoteOpenBook;
            _bookLocks.Changed += OnLocksChanged;
        }

        /// <summary>The AI begins with something new. Quick.</summary>
        public void NoteStartOfWork()
        {
            lock (_booksOpenedMeanwhile)
                _booksOpenedMeanwhile.Clear();
            NoteOpenBook(this, null);
            _startOfWork = DateTime.UtcNow;
            AnotherAiWorked = false;
            _isAtWork = true;
            NoteLocksOfAnotherAi();
        }

        /// <summary>The AI has stopped. Quick.</summary>
        public void NoteEndOfWork() => _isAtWork = false;

        /// <summary>
        /// The ids of the books that the AI has made since it began its present work, or none if it is not at work. An AI
        /// does not lock a book that it makes, so BookLocks does not know of them. Quick.
        /// </summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        public List<string> FindBooksMade(string chatId)
        {
            if (!_isAtWork || !Directory.Exists(_collectionSettings.FolderPath))
                return new List<string>();
            return Directory
                .GetDirectories(_collectionSettings.FolderPath)
                // A folder that Bloom renames, because the person changed the title, keeps its time.
                .Where(f =>
                    Directory.GetCreationTimeUtc(f) >= _startOfWork
                    && IsChangeOfAi(chatId, Path.GetFileName(f))
                )
                .Select(GetBookId)
                .Where(id => id != null)
                .ToList();
        }

        private static string GetBookId(string folder)
        {
            try
            {
                return BookMetaData.FromFolder(folder)?.Id;
            }
            catch (Exception e)
            {
                // The AI can have left it half made. The books that it locked must still be released.
                Logger.WriteEvent("AI chat could not read a new book: {0}", e.GetType());
                return null;
            }
        }

        private void OnLocksChanged(string bookId) => NoteLocksOfAnotherAi();

        /// <summary>See AnotherAiWorked.</summary>
        private void NoteLocksOfAnotherAi()
        {
            if (_isAtWork && _bookLocks.All.Any(l => l.ChatId == null))
                AnotherAiWorked = true;
        }

        /// <summary>Remember which book the person has open. See _booksOpenedMeanwhile.</summary>
        private void NoteOpenBook(object sender, BookSelectionChangedEventArgs args)
        {
            var folder = _bookSelection.CurrentSelection?.FolderPath;
            if (folder == null)
                return;
            lock (_booksOpenedMeanwhile)
                _booksOpenedMeanwhile.Add(Path.GetFileName(folder));
        }

        /// <summary>
        /// Every snapshot of the collection (see SnapshotTool.List), after recording what the AI has
        /// changed since the copy that it took and has not recorded itself. That is how a change that it
        /// did not finish can be undone. Call it while the AI's books are still locked.
        /// </summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        /// <param name="unfinished">the names of the folders of those books</param>
        public List<JObject> RecordWork(string chatId, out List<string> unfinished)
        {
            unfinished = new List<string>();
            lock (_recordingLock)
            {
                var snapshots = new List<JObject>();
                try
                {
                    snapshots = SnapshotTool.List(_collectionSettings.FolderPath, chatId);
                    // Without a new copy we would compare with one from before the person's latest edits.
                    if (GetLatest(snapshots) <= _latestSnapshot)
                        return snapshots;
                    unfinished = SnapshotTool.RecordUnfinishedWork(
                        _collectionSettings.FolderPath,
                        chatId,
                        name => IsChangeOfAi(chatId, name)
                    );
                    if (unfinished.Any())
                        snapshots = SnapshotTool.List(_collectionSettings.FolderPath, chatId);
                }
                catch (Exception e)
                {
                    // The turn must end all the same.
                    Logger.WriteError("AI chat could not record what the AI left unfinished", e);
                }
                return snapshots;
            }
        }

        /// <summary>
        /// Whether a change that was made to a book while the AI was at work can only be that AI's: nobody
        /// else can change a book that it has locked, nor one that the person did not open and that no
        /// other AI has locked. Quick.
        /// </summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        /// <param name="folderName">the name of the book's folder</param>
        internal bool IsChangeOfAi(string chatId, string folderName)
        {
            var bookLock = _bookLocks.All.FirstOrDefault(l =>
                string.Equals(
                    Path.GetFileName(l.FolderPath),
                    folderName,
                    StringComparison.OrdinalIgnoreCase
                )
            );
            if (bookLock != null)
                return bookLock.ChatId == chatId;
            lock (_booksOpenedMeanwhile)
                return !_booksOpenedMeanwhile.Contains(folderName);
        }

        private static int GetLatest(List<JObject> snapshots) =>
            snapshots.Any() ? (int)snapshots.Last()["snapshot"] : 0;

        /// <summary>
        /// Those of the snapshots that the sidebar's AI made since we last looked. We then have dealt with
        /// all of them. Quick.
        /// </summary>
        /// <param name="snapshots">all of the collection's, from RecordWork</param>
        public List<JObject> TakeNew(List<JObject> snapshots)
        {
            var before = _latestSnapshot;
            _latestSnapshot = GetLatest(snapshots);
            return snapshots
                .Where(s => (int)s["snapshot"] > before && (bool?)s["byOther"] != true)
                .ToList();
        }

        /// <summary>Whatever snapshots there are now are none of the AI's new work. Returns them (see SnapshotTool.List).</summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        public List<JObject> SkipToNow(string chatId)
        {
            var snapshots = SnapshotTool.List(_collectionSettings.FolderPath, chatId);
            _latestSnapshot = GetLatest(snapshots);
            return snapshots;
        }

        /// <summary>SkipToNow after the person has had the snapshots of this collection deleted. Returns whether there are any left.</summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        public bool StillHasSnapshots(string chatId)
        {
            SkipToNow(chatId);
            return _latestSnapshot > 0;
        }

        /// <summary>
        /// Put back the books that the AI of a conversation changed after a snapshot. Returns false, and
        /// changes nothing, if the person or another AI changed one of them since, unless
        /// <paramref name="overwriteLaterEdits"/> is true. Throws, and changes nothing, if the collection
        /// closes before the books are locked.
        /// </summary>
        public bool PutBack(string chatId, int snapshot, bool overwriteLaterEdits)
        {
            // Read once, because the next project can have opened by the time that we use the UI thread.
            var projectClosings = BloomApiHandler.ProjectClosingCount;
            // Returns the books' folders, or null if the person changed one of them since.
            List<string> Restore(bool dryRun)
            {
                var result = SnapshotTool.Restore(
                    _collectionSettings.FolderPath,
                    chatId,
                    snapshot,
                    overwriteLaterEdits,
                    dryRun
                );
                if ((bool?)result["refused"] == true)
                    return null;
                return result["restored"]
                    .Select(b => Path.Combine(_collectionSettings.FolderPath, (string)b["book"]))
                    .ToList();
            }
            List<string> ThatExist(List<string> folders) =>
                folders.Where(f => RobustFile.Exists(Path.Combine(f, "meta.json"))).ToList();

            var bookFolders = Restore(dryRun: true);
            if (bookFolders != null)
            {
                _bookLocks.WorkingChatId = BookLocks.kUndo;
                try
                {
                    LockForUndo(ThatExist(bookFolders), projectClosings);
                    // Locking saves what the person typed in this moment, so it can refuse now.
                    bookFolders = Restore(dryRun: false);
                    if (bookFolders != null)
                        SnapshotTool.Refresh(ThatExist(bookFolders));
                }
                finally
                {
                    _bookLocks.WorkingChatId = null;
                    // Refresh has ended the locks, unless something went wrong.
                    _bookLocks.ReleaseAllOf(BookLocks.kUndo);
                }
            }
            if (bookFolders == null)
                return false;
            // A book that the AI had made is gone now, so there is nothing to refresh but the list.
            if (bookFolders.Any(f => !Directory.Exists(f)))
                InvokeOnUiThread(
                    () => _collectionModel.ReloadEditableCollection(),
                    projectClosings
                );
            SkipToNow(chatId);
            return true;
        }

        /// <summary>
        /// Lock the books that we are about to put back. Bloom can be busy for a moment, such as when it
        /// has just shown a page again, so we try for a while.
        /// </summary>
        /// <param name="projectClosings">see ProcessBookApi.InvokeOnUiThread</param>
        private void LockForUndo(List<string> bookFolders, int projectClosings)
        {
            var giveUpAt = DateTime.Now.AddSeconds(10);
            while (true)
            {
                string whyNot = null;
                InvokeOnUiThread(
                    () =>
                        whyNot = _bookLockApi.LockBooks(bookFolders, BookLocks.kUndo, null, out _),
                    projectClosings
                );
                if (whyNot == null)
                    return;
                if (whyNot.Contains(BookLockApi.kIsCopyOfSelected))
                    throw new ApplicationException(
                        "Nothing was undone, because one of the books is a copy of the book that is selected in Bloom. Select another book, then try again."
                    );
                if (DateTime.Now > giveUpAt)
                    throw new ApplicationException(
                        "Nothing was undone, because Bloom is busy with something else, such as a dialog that is open, or another AI is changing one of the books. Try again when that is finished."
                    );
                Thread.Sleep(500);
            }
        }

        /// <summary>Stop noting what happens.</summary>
        public void Dispose()
        {
            _bookSelection.SelectionChanged -= NoteOpenBook;
            _bookLocks.Changed -= OnLocksChanged;
        }
    }
}
