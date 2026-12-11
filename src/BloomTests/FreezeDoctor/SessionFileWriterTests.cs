using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.FreezeDoctor;
using BloomFreezeDoctor.Protocol;
using NUnit.Framework;

namespace BloomTests.FreezeDoctor
{
    /// <summary>
    /// The session file is written off the thread that changed the session, so the UI thread never waits
    /// for the disk, and the file always ends up with the newest version.
    /// </summary>
    [TestFixture]
    public class SessionFileWriterTests
    {
        private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(10);

        /// <summary>
        /// A stand-in for the disk whose writes can be held up until the test lets them go, and which
        /// records the sessions it wrote, in order.
        /// </summary>
        private sealed class SlowDisk
        {
            public readonly ManualResetEventSlim LetWritesFinish = new ManualResetEventSlim(false);
            public readonly SemaphoreSlim WriteStarted = new SemaphoreSlim(0);
            private readonly List<string> _written = new List<string>();

            public List<string> Written
            {
                get
                {
                    lock (_written)
                        return _written.ToList();
                }
            }

            public bool Write(DoctorSession session)
            {
                WriteStarted.Release();
                // Longer than the tests' own deadline, so a writer that makes its caller wait is caught
                // waiting rather than let go.
                LetWritesFinish.Wait(Deadline + Deadline);
                lock (_written)
                    _written.Add(session.CollectionName);
                return true;
            }
        }

        private static DoctorSession Version(string name) =>
            new DoctorSession { ProcessId = 1, CollectionName = name };

        /// <summary>
        /// Queuing a version returns while the disk is still busy with it: the caller, often the UI thread
        /// placing a picture, does not wait for the write.
        /// </summary>
        [Test]
        public void Write_DiskIsSlow_ReturnsWithoutWaiting()
        {
            var disk = new SlowDisk();
            var writer = new SessionFileWriter(disk.Write);

            var queuing = Task.Run(() => writer.Write(Version("first")));

            Assert.That(
                disk.WriteStarted.Wait(Deadline),
                Is.True,
                "the writer's own thread should start writing"
            );
            Assert.That(
                queuing.Wait(Deadline),
                Is.True,
                "Write must return while the disk is still busy"
            );
            Assert.That(disk.Written, Is.Empty, "sanity check: the write has not finished yet");
            disk.LetWritesFinish.Set();
            writer.Flush();
            Assert.That(disk.Written, Is.EqualTo(new[] { "first" }));
        }

        /// <summary>
        /// Versions queued while an earlier one is being written replace each other, and the newest is
        /// written after the earlier one, never before it.
        /// </summary>
        [Test]
        public void Write_SeveralWhileTheDiskIsBusy_WritesOnlyTheNewestAfterwards()
        {
            var disk = new SlowDisk();
            var writer = new SessionFileWriter(disk.Write);
            writer.Write(Version("first"));
            Assert.That(
                disk.WriteStarted.Wait(Deadline),
                Is.True,
                "sanity check: the first write is under way"
            );

            writer.Write(Version("second"));
            writer.Write(Version("third"));
            disk.LetWritesFinish.Set();
            writer.Flush();

            Assert.That(disk.Written, Is.EqualTo(new[] { "first", "third" }));
        }
    }
}
