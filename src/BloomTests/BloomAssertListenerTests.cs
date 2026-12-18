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
        private static readonly string[] PlainCommandLine = { "Bloom.exe" };

        [Test]
        public void ShouldShowDialog_NeitherFlag_True()
        {
            Assert.That(
                BloomAssertListener.ShouldShowDialog(false, false, PlainCommandLine),
                Is.True,
                "a developer running Bloom by hand should see the assert"
            );
        }

        [Test]
        public void ShouldShowDialog_E2eFlagSet_False()
        {
            Assert.That(
                BloomAssertListener.ShouldShowDialog(true, false, PlainCommandLine),
                Is.False,
                "an e2e run has nobody to answer a dialog"
            );
        }

        [Test]
        public void ShouldShowDialog_DontDisturbFlagSet_False()
        {
            Assert.That(
                BloomAssertListener.ShouldShowDialog(false, true, PlainCommandLine),
                Is.False,
                "a Bloom started with --dont-disturb must not put a dialog in front of the developer"
            );
        }

        /// <summary>
        /// An assert can fire before the arguments are parsed into the flags; the raw command line
        /// is there from the start.
        /// </summary>
        [TestCase("--e2e")]
        [TestCase("--dont-disturb")]
        public void ShouldShowDialog_OnlyTheCommandLineCarriesTheFlag_False(string flag)
        {
            Assert.That(
                BloomAssertListener.ShouldShowDialog(
                    false,
                    false,
                    new[] { "Bloom.exe", "createArtifacts", flag }
                ),
                Is.False,
                $"{flag} on the command line should prevent the dialog before the flags are parsed"
            );
        }
    }
}
