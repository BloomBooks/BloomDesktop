using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Utils;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// What we need in order to offer the undoing of an AI's work after Bloom has closed, or crashed, in the middle of it.
    /// </summary>
    internal class WorkUnderway
    {
        /// <summary>See BookLock.ChatId.</summary>
        public string chatId;

        /// <summary>See AiProgram.Id.</summary>
        public string assistant;

        /// <summary>The Bloom whose AI does it.</summary>
        public int processId;

        /// <summary>The latest snapshot from before this work.</summary>
        public int latestSnapshot;

        /// <summary>
        /// The names of the folders of the books that the AI has locked now, which nobody else can have changed.
        /// </summary>
        public List<string> books = new List<string>();

        /// <summary>See AiBookChanges.AnotherAiWorked.</summary>
        public bool anotherAiWorked;

        /// <summary>
        /// Whether we have recorded what the AI did, after Bloom had closed. What has changed since then is not the AI's, but
        /// the person has not seen the offer to undo its work.
        /// </summary>
        public bool isRecorded;
    }

    /// <summary>
    /// Finds out what the sidebar's AI has changed in the books, and puts books back as they were. The
    /// guide's snapshot tool keeps the copies (see SnapshotTool). Its methods can take seconds, so do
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

        // The latest snapshot that we have dealt with.
        private volatile int _latestSnapshot;

        // What the AI is doing now, as it is in FileOfWorkUnderway, or null. Also protects that file.
        private WorkUnderway _workUnderway;

        // Whether the file, if there is one, is about our AI, or about one whose Bloom has closed.
        private bool _workUnderwayIsOurs;
        private readonly object _workUnderwayLock = new object();

        /// <summary>
        /// Whether an AI that is not the sidebar's had a book locked while ours did its latest work. A snapshot keeps the
        /// state of all the books, so what that one did can then be among what ours recorded as its own.
        /// </summary>
        public bool AnotherAiWorked { get; private set; }

        // Recording is done one at a time, because Stop and the end of the turn can come together.
        private readonly object _recordingLock = new object();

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
            _bookLocks.Changed += NoteLockedBooks;
        }

        /// <summary>The AI begins with something new. Quick.</summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        /// <param name="assistant">see AiProgram.Id</param>
        public void NoteStartOfWork(string chatId, string assistant)
        {
            lock (_booksOpenedMeanwhile)
                _booksOpenedMeanwhile.Clear();
            NoteOpenBook(this, null);
            lock (_workUnderwayLock)
            {
                _workUnderway = new WorkUnderway
                {
                    chatId = chatId,
                    assistant = assistant,
                    processId = Environment.ProcessId,
                    latestSnapshot = _latestSnapshot,
                };
                _workUnderwayIsOurs = true;
                NoteLockedBooks();
            }
        }

        /// <summary>
        /// The AI has stopped, or the person has seen the offer to undo what it did before Bloom closed. Quick.
        /// </summary>
        public void NoteEndOfWork()
        {
            lock (_workUnderwayLock)
            {
                _workUnderway = null;
                // Otherwise the file can be about the AI of another Bloom that has this collection open.
                if (_workUnderwayIsOurs)
                    SaveWorkUnderway();
                _workUnderwayIsOurs = false;
            }
        }

        private void NoteLockedBooks()
        {
            lock (_workUnderwayLock)
            {
                if (_workUnderway == null)
                    return;
                _workUnderway.books = _bookLocks
                    .All.Where(l => l.ChatId == _workUnderway.chatId)
                    .Select(l => Path.GetFileName(l.FolderPath))
                    .ToList();
                _workUnderway.anotherAiWorked |= _bookLocks.All.Any(l => l.ChatId == null);
                AnotherAiWorked = _workUnderway.anotherAiWorked;
                SaveWorkUnderway();
            }
        }

        // One for each collection, beside its snapshots, because it is about those.
        private string FileOfWorkUnderway
        {
            get
            {
                var id = MiscUtils.GetMd5HashOfString(
                    _collectionSettings.FolderPath.ToLowerInvariant()
                );
                return Path.Combine(SnapshotTool.StoresFolder, $"at work {id}.json");
            }
        }

        private void SaveWorkUnderway()
        {
            try
            {
                Directory.CreateDirectory(SnapshotTool.StoresFolder);
                if (_workUnderway == null)
                    RobustFile.Delete(FileOfWorkUnderway);
                else
                    RobustFile.WriteAllText(
                        FileOfWorkUnderway,
                        JsonConvert.SerializeObject(_workUnderway)
                    );
            }
            catch (Exception e)
            {
                // The AI can do its work all the same.
                Logger.WriteError("AI chat could not note what the AI is doing", e);
            }
        }

        // Tests replace this.
        internal Func<int, bool> IsRunningBloom = processId =>
        {
            try
            {
                using var process = Process.GetProcessById(processId);
                // Windows can have given the number to another program since.
                return process.ProcessName.StartsWith("Bloom", StringComparison.OrdinalIgnoreCase);
            }
            catch (ArgumentException)
            {
                return false; // It has ended.
            }
        };

        /// <summary>
        /// RecordWork for the work that an AI was doing in this collection when Bloom closed. Returns null if there was
        /// none.
        /// </summary>
        public WorkUnderway RecordInterruptedWork(out List<JObject> snapshots)
        {
            snapshots = null;
            if (!RobustFile.Exists(FileOfWorkUnderway))
                return null;
            var json = RobustFile.ReadAllText(FileOfWorkUnderway);
            var work = JsonConvert.DeserializeObject<WorkUnderway>(json);
            // Another Bloom has this collection open too, and its AI is still at work.
            if (work.processId != Environment.ProcessId && IsRunningBloom(work.processId))
                return null;
            _workUnderwayIsOurs = true;
            _latestSnapshot = work.latestSnapshot;
            AnotherAiWorked = work.anotherAiWorked;
            var before = SnapshotTool.List(_collectionSettings.FolderPath, work.chatId);
            // If another AI has recorded the state of the books since, what has changed after that can be its work.
            if ((bool?)before.LastOrDefault()?["byOther"] != false)
                work.books.Clear();
            snapshots = work.isRecorded
                ? before
                : RecordWork(work.chatId, out _, work.books.Contains);
            work.isRecorded = true;
            lock (_workUnderwayLock)
                RobustFile.WriteAllText(FileOfWorkUnderway, JsonConvert.SerializeObject(work));
            return work;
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
        /// <param name="isOfAi">whether a change to the book with this folder name must be the AI's. If null, see
        /// IsChangeOfAi.</param>
        public List<JObject> RecordWork(
            string chatId,
            out List<string> unfinished,
            Func<string, bool> isOfAi = null
        )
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
                        isOfAi ?? (name => IsChangeOfAi(chatId, name))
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

        /// <summary>Whatever snapshots there are now are none of the AI's new work.</summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        public void SkipToNow(string chatId) =>
            _latestSnapshot = GetLatest(SnapshotTool.List(_collectionSettings.FolderPath, chatId));

        /// <summary>
        /// Put back the books that the AI of a conversation changed after a snapshot. Returns false, and
        /// changes nothing, if the person or another AI changed one of them since, unless
        /// <paramref name="overwriteLaterEdits"/> is true.
        /// </summary>
        public bool PutBack(string chatId, int snapshot, bool overwriteLaterEdits)
        {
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
                    LockForUndo(ThatExist(bookFolders));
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
                Shell
                    .GetShellOrOtherOpenForm()
                    .Invoke((Action)(() => _collectionModel.ReloadEditableCollection()));
            SkipToNow(chatId);
            return true;
        }

        /// <summary>
        /// Lock the books that we are about to put back. Bloom can be busy for a moment, such as when it
        /// has just shown a page again, so we try for a while.
        /// </summary>
        private void LockForUndo(List<string> bookFolders)
        {
            var giveUpAt = DateTime.Now.AddSeconds(10);
            while (true)
            {
                string whyNot = null;
                Shell
                    .GetShellOrOtherOpenForm()
                    .Invoke(
                        (Action)(
                            () =>
                                whyNot = _bookLockApi.LockBooks(
                                    bookFolders,
                                    BookLocks.kUndo,
                                    null,
                                    out _
                                )
                        )
                    );
                if (whyNot == null)
                    return;
                if (DateTime.Now > giveUpAt)
                    throw new ApplicationException(
                        "Nothing was undone, because Bloom is busy with something else, such as a dialog that is open, or another AI is changing one of the books. Try again when that is finished."
                    );
                Thread.Sleep(500);
            }
        }

        /// <summary>
        /// Stop noting what happens. If the AI is at work, the file about that stays, for the next time.
        /// </summary>
        public void Dispose()
        {
            _bookSelection.SelectionChanged -= NoteOpenBook;
            _bookLocks.Changed -= NoteLockedBooks;
        }
    }
}
