using System;
using System.IO;
using System.Threading.Tasks;
using Bloom;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests
{
    /// <summary>
    /// Tests of RobustFileIO.RetryWhileFileInUse, which Bloom's localization setup relies on to
    /// start while another Bloom has one of their shared .xlf files open (BL-17383).
    /// </summary>
    [TestFixture]
    public class RobustFileIOTests
    {
        private const string kContent = "the content that the action reads";

        /// <summary>
        /// While something else holds the file open, the action fails as the file being in use;
        /// once it lets go, the next try reads the file. The action itself lets the file go on its
        /// second run, so the test needs no timing.
        /// </summary>
        [Test]
        public void RetryWhileFileInUse_FileComesFree_RunsActionAgainUntilItSucceeds()
        {
            using (var folder = new TemporaryFolder("RetryWhileFileInUse_FileComesFree"))
            {
                var path = Path.Combine(folder.Path, "Bloom.xlf");
                File.WriteAllText(path, kContent);
                using (
                    var holder = new FileStream(
                        path,
                        FileMode.Open,
                        FileAccess.ReadWrite,
                        FileShare.None
                    )
                )
                {
                    var inUse = Assert.Catch(() => File.ReadAllText(path));
                    Assert.That(
                        RobustFileIO.IsFileInUseError(inUse),
                        Is.True,
                        "Sanity check: reading a file held with no sharing should fail as in use: "
                            + inUse
                    );

                    var runs = 0;
                    var read = RobustFileIO.RetryWhileFileInUse(
                        () =>
                        {
                            runs++;
                            if (runs == 2)
                                holder.Dispose();
                            return File.ReadAllText(path);
                        },
                        TimeSpan.FromSeconds(30),
                        "the test file",
                        RobustFileIO.IsOrWrapsFileInUseError
                    );

                    Assert.That(
                        runs,
                        Is.EqualTo(2),
                        "The first run should fail and the second succeed"
                    );
                    Assert.That(read, Is.EqualTo(kContent));
                }
            }
        }

        /// <summary>
        /// A library may wrap the in-use error in one of its own, as L10NSharp does when it cannot
        /// read a localization file; that is still a file in use.
        /// </summary>
        [Test]
        public void IsOrWrapsFileInUseError_SeesThroughWrappers_ButNotOtherErrors()
        {
            var inUse = InUseErrorFromHeldFile();
            Assert.That(RobustFileIO.IsOrWrapsFileInUseError(inUse), Is.True);
            Assert.That(
                RobustFileIO.IsOrWrapsFileInUseError(
                    new InvalidOperationException("outer", new Exception("middle", inUse))
                ),
                Is.True,
                "An in-use error two levels down should be found"
            );
            Assert.That(
                RobustFileIO.IsOrWrapsFileInUseError(
                    new InvalidOperationException("outer", new IOException("disk full"))
                ),
                Is.False
            );
        }

        /// <summary>
        /// The error that reading a file throws while something else holds it with no sharing.
        /// </summary>
        internal static Exception InUseErrorFromHeldFile()
        {
            using (var folder = new TemporaryFolder("RobustFileIOTests_InUseError"))
            {
                var path = Path.Combine(folder.Path, "held.xlf");
                File.WriteAllText(path, kContent);
                using (new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    var error = Assert.Catch(() => File.ReadAllText(path));
                    Assert.That(
                        RobustFileIO.IsFileInUseError(error),
                        Is.True,
                        "Sanity check: reading a held file should fail as in use: " + error
                    );
                    return error;
                }
            }
        }

        /// <summary>
        /// While the file stays in use, the action runs again as long as there is time to wait,
        /// and once the time is up the in-use error comes out, so that the caller can report it.
        /// The call runs in a task with a deadline of its own, so that a wait that never ends
        /// fails this test instead of hanging the run.
        /// </summary>
        [TestCase(
            0,
            TestName = "RetryWhileFileInUse_FileStaysInUse_NoTimeToWait_RunsOnceAndRethrows"
        )]
        [TestCase(
            150,
            TestName = "RetryWhileFileInUse_FileStaysInUse_TimeToWait_TriesAgainThenRethrows"
        )]
        public void RetryWhileFileInUse_FileStaysInUse_RethrowsInUseErrorWhenTimeIsUp(int waitMs)
        {
            using (var folder = new TemporaryFolder("RetryWhileFileInUse_FileStaysInUse"))
            {
                var path = Path.Combine(folder.Path, "Bloom.xlf");
                File.WriteAllText(path, kContent);
                using (new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    var runs = 0;
                    var call = Task.Run(() =>
                        RobustFileIO.RetryWhileFileInUse(
                            () =>
                            {
                                runs++;
                                return File.ReadAllText(path);
                            },
                            TimeSpan.FromMilliseconds(waitMs),
                            "the test file",
                            RobustFileIO.IsOrWrapsFileInUseError
                        )
                    );
                    var finished = ((IAsyncResult)call).AsyncWaitHandle.WaitOne(
                        TimeSpan.FromSeconds(10)
                    );
                    Assert.That(
                        finished,
                        Is.True,
                        $"The wait should end soon after its {waitMs} ms are up"
                    );
                    var error = call.Exception?.InnerException;
                    Assert.That(
                        RobustFileIO.IsFileInUseError(error),
                        Is.True,
                        "The error that comes out should be the in-use error: " + error
                    );
                    if (waitMs == 0)
                        Assert.That(
                            runs,
                            Is.EqualTo(1),
                            "With no time to wait, the action runs once"
                        );
                    else
                        Assert.That(runs, Is.GreaterThan(1), "The action should be tried again");
                }
            }
        }

        /// <summary>
        /// An error that is not a file in use is not worth waiting on, so it comes out at once.
        /// </summary>
        [Test]
        public void RetryWhileFileInUse_OtherError_ThrowsAtOnce()
        {
            var runs = 0;
            Assert.Throws<FileNotFoundException>(() =>
                RobustFileIO.RetryWhileFileInUse<string>(
                    () =>
                    {
                        runs++;
                        throw new FileNotFoundException("no such file");
                    },
                    TimeSpan.FromSeconds(30),
                    "the test file",
                    RobustFileIO.IsOrWrapsFileInUseError
                )
            );
            Assert.That(runs, Is.EqualTo(1), "An error other than in-use should not be retried");
        }
    }
}
