using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Newtonsoft.Json;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// Notes beside the snapshots which AI has which book locked, so that the snapshots of one AI leave out the
    /// book that another is in the middle of changing. The guide's snapshot tool reads that (see locks.mjs). There is
    /// one file for each lock: "id.json" while the AI has the book, and "id.ended.json" from then until a snapshot
    /// has what that AI left in the book.
    /// </summary>
    internal class LockRecords : IDisposable
    {
        private readonly BookLocks _bookLocks;
        private readonly string _collectionFolder;

        // The files of the locks that we know about. Also keeps two threads from noting changes at the same time.
        private readonly Dictionary<BookLock, string> _files = new Dictionary<BookLock, string>();

        /// <param name="collectionFolder">null in tests that have no collection. Then we note nothing.</param>
        public LockRecords(BookLocks bookLocks, string collectionFolder)
        {
            _bookLocks = bookLocks;
            _collectionFolder = collectionFolder;
            _bookLocks.Changed += NoteLocks;
        }

        private static string Folder => Path.Combine(SnapshotTool.StoresFolder, "locks");

        private void NoteLocks()
        {
            // No AI takes a snapshot while Bloom undoes something: see inTurn in snapshot.mjs.
            lock (_files)
                NoteLocks(_bookLocks.All.Where(l => l.ChatId != BookLocks.kUndo).ToList());
        }

        /// <summary>Make the files agree with these locks. Call it inside the lock of _files.</summary>
        private void NoteLocks(List<BookLock> locks)
        {
            if (_collectionFolder == null)
                return;
            try
            {
                foreach (var ended in _files.Keys.Except(locks).ToList())
                {
                    var file = _files[ended];
                    _files.Remove(ended);
                    RobustFile.Move(file, Path.ChangeExtension(file, ".ended.json"));
                }
                foreach (var bookLock in locks.Where(l => !_files.ContainsKey(l)))
                    _files[bookLock] = Write(bookLock);
            }
            catch (Exception e)
            {
                // The AI can do its work all the same.
                Logger.WriteError("Could not note which books an AI has locked", e);
            }
        }

        private string Write(BookLock bookLock)
        {
            Directory.CreateDirectory(Folder);
            var file = Path.Combine(Folder, Guid.NewGuid().ToString("N") + ".json");
            // Under another name at first, because the tool can look at any moment.
            var temporary = Path.ChangeExtension(file, ".tmp");
            RobustFile.WriteAllText(
                temporary,
                JsonConvert.SerializeObject(
                    new
                    {
                        collection = _collectionFolder,
                        book = bookLock.Id,
                        chat = bookLock.ChatId,
                        ai = DescribeProgram(bookLock.ProcessId),
                        bloom = DescribeProgram(Environment.ProcessId),
                    }
                )
            );
            RobustFile.Move(temporary, file);
            return file;
        }

        /// <summary>
        /// A program's id, and when it started, since Windows gives the id to another program later. Null if we do not
        /// know the id. A program that has ended already has no start.
        /// </summary>
        private static object DescribeProgram(int? processId)
        {
            if (processId == null)
                return null;
            string started = null;
            try
            {
                using var process = Process.GetProcessById(processId.Value);
                started = process.StartTime.ToUniversalTime().ToString("s");
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not find out when the AI's program started", e);
            }
            return new { id = processId, started };
        }

        /// <summary>The collection is closing, so every lock ends.</summary>
        public void Dispose()
        {
            _bookLocks.Changed -= NoteLocks;
            lock (_files)
                NoteLocks(new List<BookLock>());
        }
    }
}
