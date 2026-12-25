using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Bloom.Book;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>A book that an AI is changing.</summary>
    public class BookLock
    {
        /// <summary>The book's instance id, by which to find it when its folder gets another name.</summary>
        public string Id;
        public string FolderPath;

        /// <summary>
        /// Which conversation of the sidebar (see AiChatApi) the AI belongs to, or null for an AI that
        /// runs somewhere else, such as in a terminal. We can stop only the first kind. It is
        /// BookLocks.kUndo while Bloom itself undoes an AI's work.
        /// </summary>
        public string ChatId;

        // The program of an AI that runs somewhere else, if we know it, so that the lock ends with it.
        internal int? ProcessId;
        internal Process Program;
    }

    /// <summary>
    /// The books that an AI is changing at this moment. The person can look at them, but Bloom saves
    /// nothing to them (see EditableCollectionSaveContext), because the AI changes their files.
    ///
    /// The AI says when it begins with a book (external/lock-book), and ends the lock when it has Bloom
    /// read the book again (external/update-book). A lock also ends when the person says so, when the
    /// turn or the conversation of the sidebar's AI ends, when the program of another AI ends, and with
    /// the collection, since we keep the list only here.
    /// </summary>
    public class BookLocks : IDisposable
    {
        /// <summary>See BookLock.ChatId.</summary>
        public const string kUndo = "undo";

        private readonly object _syncRoot = new object();
        private readonly List<BookLock> _locks = new List<BookLock>();

        // Books that the person took back from an AI that we could not stop.
        private readonly HashSet<string> _takenBack = new HashSet<string>();
        private string _workingChatId;

        /// <summary>The one for the collection that is open, or null when none is.</summary>
        public static BookLocks Current { get; set; }

        /// <summary>
        /// Raised when the list has changed. It can come on any thread.
        /// </summary>
        public event Action Changed;

        /// <summary>
        /// Raised with the ids of books whose locks ended without the AI having Bloom read them again, so
        /// that somebody has to do that. It can come on any thread.
        /// </summary>
        public event Action<IReadOnlyList<string>> MustReadAgain;

        /// <summary>
        /// Raised with BookLock.ChatId when the person wants a book back from the sidebar's AI, which then
        /// has to stop.
        /// </summary>
        public event Action<string> MustStop;

        /// <summary>Give a book back to the person, who asked for it, or have its AI stop first.</summary>
        public void EndLock(string id)
        {
            var bookLock = All.FirstOrDefault(l => l.Id == id);
            // It can have ended just now, and undoing takes only a moment.
            if (bookLock == null || bookLock.ChatId == kUndo)
                return;
            if (bookLock.ChatId == null)
                TakeBack(id);
            else
                MustStop?.Invoke(bookLock.ChatId);
        }

        /// <summary>The books that are locked now.</summary>
        public IReadOnlyList<BookLock> All
        {
            get
            {
                lock (_syncRoot)
                    return _locks.ToList();
            }
        }

        /// <summary>
        /// The conversation of the sidebar whose AI is at work, or null. An AI of the sidebar can lock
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

        /// <summary>Whether an AI is changing the book in this folder.</summary>
        public bool IsLocked(string folderPath)
        {
            lock (_syncRoot)
                return _locks.Any(l =>
                    string.Equals(l.FolderPath, folderPath, StringComparison.OrdinalIgnoreCase)
                );
        }

        /// <summary>Whether this conversation of the sidebar may lock books now. See WorkingChatId.</summary>
        public bool MayLock(string chatId)
        {
            lock (_syncRoot)
                return chatId == null || chatId == _workingChatId;
        }

        /// <summary>
        /// Whether another AI than the caller's has this book locked, or Bloom has, to undo something. An AI
        /// may lock its own book again.
        /// </summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        /// <param name="processId">see Lock. Of two AIs that are not the sidebar's, we can tell only by this
        /// that they are not the same.</param>
        public bool IsLockedByAnother(string id, string chatId, int? processId = null)
        {
            lock (_syncRoot)
                return _locks.Any(l =>
                    l.Id == id
                    && (
                        l.ChatId != chatId
                        || (processId != null && l.ProcessId != null && l.ProcessId != processId)
                    )
                );
        }

        /// <summary>
        /// Lock some books, given as (id, folder). Returns false, and does nothing, if the person has
        /// stopped the AI in the meantime.
        /// </summary>
        /// <param name="chatId">see BookLock.ChatId</param>
        /// <param name="processId">the program of an AI that is not the sidebar's, if known</param>
        public bool Lock(
            IEnumerable<(string id, string folderPath)> books,
            string chatId,
            int? processId = null
        )
        {
            lock (_syncRoot)
            {
                if (!MayLock(chatId))
                    return false;
                foreach (var (id, folderPath) in books)
                {
                    _takenBack.Remove(id);
                    Remove(l => l.Id == id);
                    var bookLock = new BookLock
                    {
                        Id = id,
                        FolderPath = folderPath,
                        ChatId = chatId,
                        ProcessId = processId,
                    };
                    _locks.Add(bookLock);
                    if (processId != null)
                        EndWithProgram(bookLock, processId.Value);
                }
            }
            Changed?.Invoke();
            return true;
        }

        /// <summary>Have a lock end when a program does.</summary>
        private void EndWithProgram(BookLock bookLock, int processId)
        {
            try
            {
                bookLock.Program = Process.GetProcessById(processId);
                bookLock.Program.Exited += (sender, args) => Release(l => l == bookLock);
                // This raises the event at once if the program has ended already.
                bookLock.Program.EnableRaisingEvents = true;
            }
            catch (Exception e)
            {
                // It ended before we looked, or we may not watch it. The person can still take the book back.
                Logger.WriteError("Could not watch the AI's program", e);
            }
        }

        /// <summary>
        /// End the lock of a book that the caller is about to read again from the disk, if it has one.
        /// </summary>
        public void ReleaseToReadAgain(string id)
        {
            lock (_syncRoot)
            {
                if (!Remove(l => l.Id == id).Any())
                    return;
            }
            Changed?.Invoke();
        }

        /// <summary>End the locks of a conversation of the sidebar, because its AI has stopped working.</summary>
        public void ReleaseAllOf(string chatId) => Release(l => l.ChatId == chatId);

        /// <summary>
        /// Give a book back to the person, although an AI that we cannot stop may still be changing it.
        /// </summary>
        public void TakeBack(string id)
        {
            lock (_syncRoot)
                _takenBack.Add(id);
            Release(l => l.Id == id);
        }

        /// <summary>
        /// Whether the person took this book back from the AI, and may have changed it since. We forget
        /// that when an AI locks the book again.
        /// </summary>
        public bool WasTakenBack(string id)
        {
            lock (_syncRoot)
                return _takenBack.Contains(id);
        }

        private void Release(Func<BookLock, bool> which)
        {
            List<BookLock> released;
            lock (_syncRoot)
                released = Remove(which);
            if (!released.Any())
                return;
            Changed?.Invoke();
            MustReadAgain?.Invoke(released.Select(l => l.Id).ToList());
        }

        /// <summary>Take locks off the list. Call it inside _syncRoot.</summary>
        private List<BookLock> Remove(Func<BookLock, bool> which)
        {
            var removed = _locks.Where(which).ToList();
            foreach (var bookLock in removed)
            {
                _locks.Remove(bookLock);
                bookLock.Program?.Dispose();
            }
            return removed;
        }

        /// <summary>
        /// Forget every lock without telling anybody, because the collection is closing.
        /// </summary>
        public void Dispose()
        {
            lock (_syncRoot)
                Remove(l => true);
        }
    }
}
