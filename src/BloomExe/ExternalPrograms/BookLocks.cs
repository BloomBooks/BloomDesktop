using System;
using System.Collections.Generic;

namespace Bloom.ExternalPrograms
{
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

        // From the id of each locked book to the process id of the AI's program, if we know it. A book's id
        // stays the same when its folder gets another name.
        private readonly Dictionary<string, int?> _locks = new Dictionary<string, int?>();

        // Books that the person took back from an AI, which we cannot stop.
        private readonly HashSet<string> _takenBack = new HashSet<string>();

        /// <summary>The one for the collection that is open, or null when none is.</summary>
        public static BookLocks Current { get; set; }

        /// <summary>
        /// Raised with the id of a book that has been locked, or whose lock has ended. It can come on any thread.
        /// </summary>
        public event Action<string> Changed;

        /// <summary>
        /// Whether an AI is changing the book with this id (null for no book) in the collection that is open.
        /// </summary>
        public static bool IsLockedInOpenCollection(string id) => Current?.IsLocked(id) == true;

        /// <summary>Whether an AI is changing the book with this id (null for no book).</summary>
        public bool IsLocked(string id)
        {
            lock (_syncRoot)
                return id != null && _locks.ContainsKey(id);
        }

        /// <summary>
        /// Whether another AI than the caller's has this book locked. An AI may lock its own book again.
        /// </summary>
        /// <param name="processId">see Lock. We can tell two AIs apart only by this.</param>
        public bool IsLockedByAnother(string id, int? processId)
        {
            lock (_syncRoot)
                return _locks.TryGetValue(id, out var lockedBy)
                    && lockedBy != null
                    && processId != null
                    && lockedBy != processId;
        }

        /// <summary>
        /// Lock the books with these ids.
        /// </summary>
        /// <param name="processId">the program of the AI, if known</param>
        public void Lock(IEnumerable<string> ids, int? processId = null)
        {
            var newlyLocked = new List<string>();
            lock (_syncRoot)
            {
                foreach (var id in ids)
                {
                    _takenBack.Remove(id);
                    if (!_locks.ContainsKey(id))
                        newlyLocked.Add(id);
                    _locks[id] = processId;
                }
            }
            foreach (var id in newlyLocked)
                Changed?.Invoke(id);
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
        /// just now, because the AI finished its work.
        /// </summary>
        public bool TakeBack(string id)
        {
            lock (_syncRoot)
            {
                if (!_locks.Remove(id))
                    return false;
                _takenBack.Add(id);
            }
            Changed?.Invoke(id);
            return true;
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
        /// Forget every lock without telling anybody, because the collection is closing.
        /// </summary>
        public void Dispose()
        {
            lock (_syncRoot)
                _locks.Clear();
        }
    }
}
