using Bloom;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// Which problems NonFatalProblem would show as a dialog on each channel. Under --e2e this
    /// decides whether the e2e fixture fails a test that does not take the problem itself.
    /// </summary>
    [TestFixture]
    public class NonFatalProblemTests
    {
        /// <summary>
        /// A problem shows a dialog when the channel is at or below its threshold, matched
        /// whatever the channel name's case.
        /// </summary>
        [TestCase(ModalIf.All, "Developer/Debug", true)]
        [TestCase(ModalIf.Alpha, "Developer/Debug", true)]
        [TestCase(ModalIf.Beta, "Developer/Debug", true)]
        [TestCase(ModalIf.None, "Developer/Debug", false)]
        [TestCase(ModalIf.Alpha, "Alpha", true)]
        [TestCase(ModalIf.Alpha, "Beta", false)]
        [TestCase(ModalIf.Beta, "Beta", true)]
        [TestCase(ModalIf.Beta, "Release", false)]
        [TestCase(ModalIf.All, "Release", true)]
        [TestCase(ModalIf.None, "Release", false)]
        public void WouldShowDialog_MatchesThresholdToChannel(
            ModalIf threshold,
            string channel,
            bool expected
        )
        {
            Assert.That(NonFatalProblem.WouldShowDialog(threshold, channel), Is.EqualTo(expected));
        }
    }
}
