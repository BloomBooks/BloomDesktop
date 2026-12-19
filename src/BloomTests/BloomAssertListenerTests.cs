using Bloom;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// Tests of when a failed Debug.Assert puts up a dialog.
    /// </summary>
    [TestFixture]
    public class BloomAssertListenerTests
    {
        /// <summary>
        /// The dialog shows only for a developer running Bloom by hand: not in an e2e run, which has
        /// nobody to answer it, and not in a Bloom started with --dont-disturb, which must not put a
        /// dialog in front of the developer. An assert can fire before the arguments are parsed
        /// into the flags, so a flag that only the raw command line carries also prevents it.
        /// </summary>
        [TestCase(false, false, null, true, TestName = "ShouldShowDialog: neither flag: shows")]
        [TestCase(true, false, null, false, TestName = "ShouldShowDialog: e2e flag set: no dialog")]
        [TestCase(
            false,
            true,
            null,
            false,
            TestName = "ShouldShowDialog: dont-disturb flag set: no dialog"
        )]
        [TestCase(
            false,
            false,
            "--e2e",
            false,
            TestName = "ShouldShowDialog: only the command line has --e2e: no dialog"
        )]
        [TestCase(
            false,
            false,
            "--dont-disturb",
            false,
            TestName = "ShouldShowDialog: only the command line has --dont-disturb: no dialog"
        )]
        public void ShouldShowDialog_OnlyWhenNeitherFlagNorCommandLineSaysNo(
            bool e2eFlag,
            bool dontDisturbFlag,
            string flagOnCommandLine,
            bool expected
        )
        {
            var commandLine =
                flagOnCommandLine == null
                    ? new[] { "Bloom.exe" }
                    : new[] { "Bloom.exe", "createArtifacts", flagOnCommandLine };

            Assert.That(
                BloomAssertListener.ShouldShowDialog(e2eFlag, dontDisturbFlag, commandLine),
                Is.EqualTo(expected),
                $"e2e flag {e2eFlag}, dont-disturb flag {dontDisturbFlag}, command line '{string.Join(" ", commandLine)}'"
            );
        }
    }
}
