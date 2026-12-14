using System;
using System.Threading;
using BloomFreezeDoctor.Protocol;

namespace Bloom.FreezeDoctor
{
    /// <summary>
    /// Writes the Freeze Doctor's session file on a thread of its own, so that the threads that change the
    /// session (the UI thread placing a picture, the watchdog) never wait for the disk. A write is a temp
    /// file and a swap, normally a few milliseconds, but the swap is retried while the Doctor is reading the
    /// file or antivirus is scanning it, and a UI thread waiting through that, or stuck in it when a picture
    /// hangs Bloom, is what the Doctor exists to report.
    ///
    /// Only the latest version is kept: a version queued while an earlier one is still being written
    /// replaces any version still waiting, because each version is the whole session. Writes happen one at
    /// a time, and each takes the newest version as it starts, so an older version never lands over a newer
    /// one.
    /// </summary>
    internal sealed class SessionFileWriter
    {
        private readonly Func<DoctorSession, bool> _write;

        /// <summary>The version still to be written, or null when the file is up to date. Set and taken
        /// with Interlocked.Exchange.</summary>
        private DoctorSession _waiting;

        /// <summary>Held for the whole of each write, so that writes never overlap or reorder.</summary>
        private readonly object _writeLock = new object();

        private readonly AutoResetEvent _somethingToWrite = new AutoResetEvent(false);

        /// <param name="write">Writes one version of the session to disk; DoctorSessionStore.TryWrite in
        /// Bloom, and a stand-in in tests. It must not throw.</param>
        internal SessionFileWriter(Func<DoctorSession, bool> write)
        {
            _write = write;
            new Thread(WriteWhenAsked)
            {
                IsBackground = true,
                Name = "Freeze Doctor session file",
            }.Start();
        }

        /// <summary>
        /// Queues this version of the session to be written, and returns at once. Callers that compose the
        /// session under a lock call this under the same lock, so that the version queued last is the
        /// newest.
        /// </summary>
        public void Write(DoctorSession session)
        {
            Interlocked.Exchange(ref _waiting, session);
            _somethingToWrite.Set();
        }

        /// <summary>
        /// Writes any version still waiting, on the calling thread, and returns once it is written (or
        /// writing it failed). For the moments when Bloom may be about to stop: startup, arming a simulated
        /// failure, and exit. Call it without holding the lock that guards the session, since it may wait
        /// for a write already under way.
        /// </summary>
        public void Flush() => WriteWhatIsWaiting();

        private void WriteWhenAsked()
        {
            while (true)
            {
                _somethingToWrite.WaitOne();
                WriteWhatIsWaiting();
            }
        }

        private void WriteWhatIsWaiting()
        {
            lock (_writeLock)
            {
                var session = Interlocked.Exchange(ref _waiting, null);
                if (session != null)
                    _write(session);
            }
        }
    }
}
