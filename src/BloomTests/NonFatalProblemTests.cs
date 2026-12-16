using System;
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

        /// <summary>
        /// The e2e line carries the message, its details and the exception, all on one line
        /// (see NonFatalProblem.E2eProblemLine for why).
        /// </summary>
        [TestCase(true, NonFatalProblem.kE2eDialogMarker)]
        [TestCase(false, NonFatalProblem.kE2eMarker)]
        public void E2eProblemLine_PutsMessageDetailsAndExceptionOnOneLine(
            bool wouldShowDialog,
            string marker
        )
        {
            var exception = Assert.Throws<ArgumentException>(ThrowForTest);

            var line = NonFatalProblem.E2eProblemLine(
                wouldShowDialog,
                "Error in /bloom/api/common/instanceInfo\r\nmore details",
                exception
            );

            Assert.That(line, Does.Not.Contain("\n").And.Not.Contain("\r"));
            Assert.That(
                line,
                Does.StartWith(marker + "Error in /bloom/api/common/instanceInfo | more details | ")
            );
            Assert.That(line, Does.Contain("System.ArgumentException: what threw"));
            Assert.That(line, Does.Contain(nameof(ThrowForTest)));
        }

        /// <summary>
        /// A problem reported without an exception keeps just the message and its details.
        /// </summary>
        [Test]
        public void E2eProblemLine_WithoutException_HasOnlyTheMessage()
        {
            Assert.That(
                NonFatalProblem.E2eProblemLine(false, "short\nlonger", null),
                Is.EqualTo(NonFatalProblem.kE2eMarker + "short | longer")
            );
        }

        private static void ThrowForTest()
        {
            throw new ArgumentException("what threw");
        }
    }
}
