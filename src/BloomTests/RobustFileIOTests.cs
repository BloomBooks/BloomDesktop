using System;
using System.IO;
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
                var holder = new FileStream(
                    path,
                    FileMode.Open,
                    FileAccess.ReadWrite,
                    FileShare.None
                );
                try
                {
                    var inUse = Assert.Catch(() => File.ReadAllText(path));
                    Assert.That(
                        RobustFileIO.IsFileInUseError(inUse),
                        Is.True,
                        "Sanity check: reading a file held with no sharing should fail as in use: "
                            + inUse
                    );

                    var runs = 0;
                    string read = null;
                    RobustFileIO.RetryWhileFileInUse(
                        () =>
                        {
                            runs++;
                            if (runs == 2)
                                holder.Dispose();
                            read = File.ReadAllText(path);
                        },
                        TimeSpan.FromSeconds(30),
                        "the test file"
                    );

                    Assert.That(
                        runs,
                        Is.EqualTo(2),
                        "The first run should fail and the second succeed"
                    );
                    Assert.That(read, Is.EqualTo(kContent));
                }
                finally
                {
                    holder.Dispose();
                }
            }
        }

        /// <summary>
        /// When the file is still in use once the time is up, the in-use error comes out, so that
        /// the caller can report it.
        /// </summary>
        [Test]
        public void RetryWhileFileInUse_FileStaysInUse_RethrowsInUseErrorWhenTimeIsUp()
        {
            using (var folder = new TemporaryFolder("RetryWhileFileInUse_FileStaysInUse"))
            {
                var path = Path.Combine(folder.Path, "Bloom.xlf");
                File.WriteAllText(path, kContent);
                using (new FileStream(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
                {
                    var runs = 0;
                    var error = Assert.Catch(() =>
                        RobustFileIO.RetryWhileFileInUse(
                            () =>
                            {
                                runs++;
                                File.ReadAllText(path);
                            },
                            TimeSpan.Zero,
                            "the test file"
                        )
                    );

                    Assert.That(
                        RobustFileIO.IsFileInUseError(error),
                        Is.True,
                        "The error that comes out should be the in-use error: " + error
                    );
                    Assert.That(runs, Is.EqualTo(1), "With no time to wait, the action runs once");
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
                RobustFileIO.RetryWhileFileInUse(
                    () =>
                    {
                        runs++;
                        throw new FileNotFoundException("no such file");
                    },
                    TimeSpan.FromSeconds(30),
                    "the test file"
                )
            );
            Assert.That(runs, Is.EqualTo(1), "An error other than in-use should not be retried");
        }
    }
}
