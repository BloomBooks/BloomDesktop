using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Bloom.ToPalaso;
using SIL.Code;
using SIL.IO;

namespace Bloom.Collection
{
    /// <summary>
    /// Prevent the collection folder from being moved or renamed while we're running. We can't actually lock a folder,
    /// so we do this by locking the .bloomCollectionFile. We do this in a way that allows others (and our own code)
    /// to read and write to it, just not delete/rename/move it.  BL-11484
    /// Some operations that don't look like moving it (e.g., unzipping a new version of it)
    /// fail unexpectedly, so we provide a way to unlock temporarily for such operations.
    /// </summary>
    public class CollectionLock
    {
        private string _filePath;
        private FileStream _streamToLockCollectionFile;

        // For unit testing we may not need this locking, so can use a dummy lock.
        public CollectionLock() { }

        public CollectionLock(string filePath)
        {
            _filePath = filePath;
        }

        public void Lock()
        {
            if (_filePath == null)
                return;
            // Prevent the collection folder from being moved or renamed while we're running. We can't actually lock a folder,
            // so we do this by locking the .bloomCollectionFile. We do this in a way that allows others (and our own code)
            // to read and write to it, just not delete/rename/move it.  BL-11484
            try
            {
                _streamToLockCollectionFile = RobustFile.Open(
                    _filePath,
                    FileMode.Open,
                    FileAccess.Read,
                    FileShare.ReadWrite
                );
            }
            catch (Exception)
            {
#if DEBUG
                throw;
#endif
                // Swallow because this locking is totally optional and so not worth crashing over if for
                // some reason something else also has it open.
            }
        }

        /// <summary>
        /// Whether some other process has this .bloomCollection file open, as every running Bloom does
        /// (see Lock) for as long as it has the collection open. Bloom's command-line verbs that open a
        /// collection do so too. This must be asked before our own Lock.
        /// </summary>
        /// <remarks>
        /// Asking for the file to ourselves fails if anybody at all has it open, and we can't tell
        /// who. A virus scanner or a backup program lets go of it soon, and RobustFile.Open asks
        /// again several times before it gives up.
        /// </remarks>
        public static bool IsOpenInAnotherBloom(string filePath)
        {
            try
            {
                using (RobustFile.Open(filePath, FileMode.Open, FileAccess.Read, FileShare.None))
                    return false;
            }
            catch (IOException)
            {
                return true;
            }
        }

        /// <summary>
        /// Whether some other process has the collection open that we have locked. See
        /// IsOpenInAnotherBloom.
        /// </summary>
        public bool IsSharedWithAnotherBloom()
        {
            var result = false;
            UnlockFor(() => result = IsOpenInAnotherBloom(_filePath));
            return result;
        }

        public void Unlock()
        {
            if (_filePath == null)
                return;
            // Nothing to close if we never locked, or already unlocked. Without this, unlocking twice
            // throws inside the try below, which a DEBUG build rethrows. ProjectContext.Dispose can
            // run twice: its constructor disposes it when construction fails. (BL-16679)
            if (_streamToLockCollectionFile == null)
                return;
            try
            {
                _streamToLockCollectionFile.Close();
            }
            catch (Exception)
            {
#if DEBUG
                throw;
#endif
                //swallow
            }
            _streamToLockCollectionFile = null;
        }

        // Unlock just while performing the specified task.
        public void UnlockFor(Action task)
        {
            if (_streamToLockCollectionFile != null)
            {
                Unlock();
                try
                {
                    task();
                }
                finally
                {
                    Lock();
                }
            }
            else
            {
                task();
            }
        }
    }
}
