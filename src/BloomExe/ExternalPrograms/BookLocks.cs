using System;
using System.Collections.Generic;
using System.Linq;

namespace Bloom.ExternalPrograms
{
    /// <summary>A book that an AI is changing.</summary>
    /// <param name="Id">the book's id, which stays the same when its folder gets another name</param>
    /// <param name="FolderPath">the book's folder when it was locked</param>
    /// <param name="ProcessId">the AI's program, if we know it</param>
    /// <param name="ChatId">the conversation of the Assistant (see AiChatApi) that the AI belongs to, or null for an
    /// AI that runs somewhere else, such as in a terminal. We can stop only the first kind. It is BookLocks.kUndo while
    /// Bloom itself undoes an AI's work, and BookLocks.kUpload while it uploads the book.</param>
    public record BookLock(string Id, string FolderPath, int? ProcessId, string ChatId);

    /// <summary>
    /// The books that an AI is changing at this moment. The person can look at them, but Bloom saves
    /// nothing to them (see EditableCollectionSaveContext), because the AI changes their files.
    ///
    /// The AI says when it begins with a book (external/lock-book), and ends the lock when it has Bloom
    /// read the book again (external/update-book). A lock also ends when the person takes the book back, as
    /// after an AI that ended without a word, when the turn or the conversation of the Assistant's AI ends, and with
    /// the collection, since we keep the list only here.
    /// </summary>
    public class BookLocks : IDisposable
    {
        /// <summary>See BookLock.ChatId.</summary>
        public const string kUndo = "undo";

        /// <summary>See BookLock.ChatId.</summary>
        public const string kUpload = "upload";

        // Whether Bloom itself has put a lock on a book, and not an AI.
        private static bool IsOfBloom(BookLock bookLock) => bookLock.ChatId is kUndo or kUpload;

        private readonly object _syncRoot = new object();

        // By the id of the book.
        private readonly Dictionary<string, BookLock> _locks = new Dictionary<string, BookLock>();

        // Books that the person took back from an AI, which we cannot stop.
        private readonly HashSet<string> _takenBack = new HashSet<string>();
        private string _workingChatId;

        /// <summary>The one for the collection that is open, or null when none is.</summary>
        public static BookLocks Current { get; set; }

        /// <summary>
        /// Raised with the id of a book that has been locked, or whose lock has ended.
        /// </summary>
        public event Action<string> Changed;

        /// <summary>
        /// Raised with the ids of books whose locks ended without the AI having Bloom read them again, so
        /// that somebody has to do that.
        /// </summary>
        public event Action<IReadOnlyList<string>> MustReadAgain;

        /// <summary>
        /// Raised with BookLock.ChatId when the person wants a book back from the Assistant's AI, which then
        /// has to stop.
        /// </summary>
        public event Action<string> MustStop;

        /// <summary>
        /// Runs what ends the locks of an AI that has stopped. BookLockApi has it run on the UI thread, where nothing
        /// can save Bloom's old copy of a book between the end of its lock and MustReadAgain.
        /// </summary>
        internal Action<Action> RunRelease = release => release();

        /// <summary>The books that are locked now.</summary>
        public IReadOnlyList<BookLock> All
        {
            get
            {
                lock (_syncRoot)
                    return _locks.Values.ToList();
            }
        }

        /// <summary>
        /// The conversation of the Assistant whose AI is at work, or null. An AI of the Assistant can lock
        /// books only then, so that one that the person stopped does not begin with another book.
        /// </summary>
        public string WorkingChatId
        {
            get
            {
                lock (_syncRoot)
                    return _workingChatId;
            }
            set
            {
                lock (_syncRoot)
                    _workingChatId = value;
            }
        }

        /// <summary>Whether an AI may lock books now. See WorkingChatId.</summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        public bool MayLock(string chatId)
        {
            lock (_syncRoot)
                return chatId == null || chatId == _workingChatId;
        }

        /// <summary>
        /// Whether an AI is changing the book with this id (null for no book) in the collection that is open.
        /// </summary>
        public static bool IsLockedInOpenCollection(string id) => Current?.IsLocked(id) == true;

        /// <summary>
        /// Who has the book with this id (null for no book) locked in the collection that is open: null for nobody,
        /// "assistant" for the AI of the Assistant, "undo" for Bloom, which is undoing what that AI did, "upload" for Bloom,
        /// which is uploading the book, or "otherAi".
        /// </summary>
        public static string WhoLockedInOpenCollection(string id)
        {
            var bookLock = Current?.All.FirstOrDefault(l => l.Id == id);
            if (bookLock == null)
                return null;
            if (bookLock.ChatId == null)
                return "otherAi";
            return IsOfBloom(bookLock) ? bookLock.ChatId : "assistant";
        }

        /// <summary>Whether an AI is changing the book with this id (null for no book).</summary>
        public bool IsLocked(string id)
        {
            lock (_syncRoot)
                return id != null && _locks.ContainsKey(id);
        }

        /// <summary>
        /// Whether another AI than the caller's has this book locked, or Bloom has, to undo something. An AI may lock
        /// its own book again.
        /// </summary>
        /// <param name="processId">see BookLock. We can tell two AIs that are not the Assistant's apart only by this.</param>
        /// <param name="chatId">see BookLock</param>
        public bool IsLockedByAnother(string id, int? processId, string chatId = null)
        {
            lock (_syncRoot)
                return _locks.TryGetValue(id, out var bookLock)
                    && (
                        bookLock.ChatId != chatId
                        || (
                            bookLock.ProcessId != null
                            && processId != null
                            && bookLock.ProcessId != processId
                        )
                    );
        }

        /// <summary>
        /// Lock some books. Returns false, and does nothing, if the person has stopped the AI in the meantime.
        /// </summary>
        /// <param name="processId">see BookLock</param>
        /// <param name="chatId">see BookLock</param>
        public bool Lock(
            IEnumerable<(string id, string folderPath)> books,
            int? processId = null,
            string chatId = null
        )
        {
            var newlyLocked = new List<string>();
            lock (_syncRoot)
            {
                if (!MayLock(chatId))
                    return false;
                foreach (var (id, folderPath) in books)
                {
                    _takenBack.Remove(id);
                    if (!_locks.ContainsKey(id))
                        newlyLocked.Add(id);
                    _locks[id] = new BookLock(id, folderPath, processId, chatId);
                }
            }
            foreach (var id in newlyLocked)
                Changed?.Invoke(id);
            return true;
        }

        /// <summary>
        /// End the lock of a book that the caller is about to read again from the disk, if it has one.
        /// </summary>
        public void ReleaseToReadAgain(string id)
        {
            lock (_syncRoot)
            {
                if (!_locks.Remove(id))
                    return;
            }
            Changed?.Invoke(id);
        }

        /// <summary>
        /// Give a book back to the person, although an AI that we cannot stop may still be changing it. The
        /// caller must read the book again if this returns true. If it returns false, the lock has ended
        /// just now, because the AI finished its work, or it will end by itself, because we have told the
        /// Assistant's AI to stop, or because Bloom is undoing something or uploading the book, and ends the lock when that is done.
        /// </summary>
        public bool TakeBack(string id)
        {
            BookLock bookLock;
            lock (_syncRoot)
            {
                if (!_locks.TryGetValue(id, out bookLock))
                    return false;
                if (bookLock.ChatId == null)
                {
                    _locks.Remove(id);
                    _takenBack.Add(id);
                }
            }
            if (bookLock.ChatId == null)
            {
                Changed?.Invoke(id);
                return true;
            }
            if (!IsOfBloom(bookLock))
                MustStop?.Invoke(bookLock.ChatId);
            return false;
        }

        /// <summary>
        /// End the locks of a conversation of the Assistant, because its AI has stopped working. Its books may be
        /// changed, so they must be read again.
        /// </summary>
        public void ReleaseAllOf(string chatId) =>
            RunRelease(() =>
            {
                List<string> released;
                lock (_syncRoot)
                {
                    released = _locks
                        .Values.Where(l => l.ChatId == chatId)
                        .Select(l => l.Id)
                        .ToList();
                    foreach (var id in released)
                        _locks.Remove(id);
                }
                if (!released.Any())
                    return;
                foreach (var id in released)
                    Changed?.Invoke(id);
                MustReadAgain?.Invoke(released);
            });

        /// <summary>
        /// Whether the person took this book back from the AI, and may have changed it since. We forget
        /// that when an AI locks the book again.
        /// </summary>
        public bool WasTakenBack(string id)
        {
            lock (_syncRoot)
                return _takenBack.Contains(id);
        }

        /// <summary>
        /// Forget every lock without telling anybody, because the collection is closing.
        /// </summary>
        public void Dispose()
        {
            lock (_syncRoot)
                _locks.Clear();
        }
    }
}
