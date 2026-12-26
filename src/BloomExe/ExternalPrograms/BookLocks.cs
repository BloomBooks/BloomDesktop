using System;
using System.Collections.Generic;
using System.Linq;

namespace Bloom.ExternalPrograms
{
    /// <summary>A book that an AI is changing.</summary>
    public class BookLock
    {
        /// <summary>The book's instance id, by which to find it when its folder gets another name.</summary>
        public string Id;
        public string FolderPath;

        // The program of the AI, if we know it, so that we can tell two of them apart.
        internal int? ProcessId;
    }

    /// <summary>
    /// The books that an AI is changing at this moment. The person can look at them, but Bloom saves
    /// nothing to them (see EditableCollectionSaveContext), because the AI changes their files.
    ///
    /// The AI says when it begins with a book (external/lock-book), and ends the lock when it has Bloom
    /// read the book again (external/update-book). A lock also ends when the person takes the book back, as
    /// after an AI that ended without a word, and with the collection, since we keep the list only here.
    /// </summary>
    public class BookLocks : IDisposable
    {
        private readonly object _syncRoot = new object();
        private readonly List<BookLock> _locks = new List<BookLock>();

        // Books that the person took back from an AI, which we cannot stop.
        private readonly HashSet<string> _takenBack = new HashSet<string>();

        /// <summary>The one for the collection that is open, or null when none is.</summary>
        public static BookLocks Current { get; set; }

        /// <summary>
        /// Raised when the list has changed. It can come on any thread.
        /// </summary>
        public event Action Changed;

        /// <summary>
        /// Raised with the id of a book whose lock ended without the AI having Bloom read it again, so
        /// that somebody has to do that. It can come on any thread.
        /// </summary>
        public event Action<string> MustReadAgain;

        /// <summary>The books that are locked now.</summary>
        public IReadOnlyList<BookLock> All
        {
            get
            {
                lock (_syncRoot)
                    return _locks.ToList();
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

        /// <summary>
        /// Whether another AI than the caller's has this book locked. An AI may lock its own book again.
        /// </summary>
        /// <param name="processId">see Lock. We can tell two AIs apart only by this.</param>
        public bool IsLockedByAnother(string id, int? processId)
        {
            lock (_syncRoot)
                return _locks.Any(l =>
                    l.Id == id
                    && processId != null
                    && l.ProcessId != null
                    && l.ProcessId != processId
                );
        }

        /// <summary>
        /// Lock some books, given as (id, folder).
        /// </summary>
        /// <param name="processId">the program of the AI, if known</param>
        public void Lock(IEnumerable<(string id, string folderPath)> books, int? processId = null)
        {
            lock (_syncRoot)
            {
                foreach (var (id, folderPath) in books)
                {
                    _takenBack.Remove(id);
                    Remove(id);
                    _locks.Add(
                        new BookLock
                        {
                            Id = id,
                            FolderPath = folderPath,
                            ProcessId = processId,
                        }
                    );
                }
            }
            Changed?.Invoke();
        }

        /// <summary>
        /// End the lock of a book that the caller is about to read again from the disk, if it has one.
        /// </summary>
        public void ReleaseToReadAgain(string id)
        {
            lock (_syncRoot)
            {
                if (!Remove(id))
                    return;
            }
            Changed?.Invoke();
        }

        /// <summary>
        /// Give a book back to the person, although an AI that we cannot stop may still be changing it.
        /// </summary>
        public void TakeBack(string id)
        {
            lock (_syncRoot)
            {
                // The lock can have ended just now, and then the AI finished its work.
                if (!Remove(id))
                    return;
                _takenBack.Add(id);
            }
            Changed?.Invoke();
            MustReadAgain?.Invoke(id);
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

        /// <summary>
        /// Take the lock of this book off the list. Returns false if it has none. Call it inside _syncRoot.
        /// </summary>
        private bool Remove(string id) => _locks.RemoveAll(l => l.Id == id) > 0;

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
