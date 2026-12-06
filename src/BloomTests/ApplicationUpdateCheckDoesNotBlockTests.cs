using System;
using System.Diagnostics;
using System.Threading;
using Bloom;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// The automatic update check starts on the UI thread (WorkspaceView's update timer), so it
    /// must hand the network lookup of the update table to another thread and return at once.
    /// While the lookup runs on the caller's thread, every UI action and every API call that
    /// waits on the UI thread stops until the server answers, which can take up to the HTTP
    /// client's timeout (BL-17172).
    /// </summary>
    [TestFixture]
    public class ApplicationUpdateCheckDoesNotBlockTests
    {
        private class QuietReporter : UpdateReporter
        {
            public readonly ManualResetEventSlim IsFinished = new ManualResetEventSlim(false);

            public override void Say(string message) { }

            public override void SayWarning(string message) { }

            public override void SayProblem(string message, Exception exception) { }

            public override void OfferToDownload(
                string message,
                string acceptLabel,
                Action accept
            ) { }

            public override void OfferToRestart(
                string message,
                string acceptLabel,
                Action accept
            ) { }

            public override void Finished(
                UpdateAttemptOutcome outcome,
                string downloadedVersion,
                string message
            )
            {
                IsFinished.Set();
            }
        }

        [Test]
        [Category("SkipOnTeamCity")]
        public void CheckForAVelopackUpdate_ReturnsBeforeTheUpdateTableLookupFinishes()
        {
            InstallerSupport._updateTableLookupResult = null;
            var reporter = new QuietReporter();
            var stopwatch = Stopwatch.StartNew();

            ApplicationUpdateSupport.CheckForAVelopackUpdate(
                ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Quiet,
                () => { },
                reporter
            );
            var returnedAfter = stopwatch.ElapsedMilliseconds;
            var lookupDoneWhenItReturned = InstallerSupport._updateTableLookupResult != null;

            // Let the check finish so that it does not run on into another test.
            reporter.IsFinished.Wait(TimeSpan.FromSeconds(120));
            TestContext.Out.WriteLine(
                $"CheckForAVelopackUpdate returned after {returnedAfter} ms; the whole check took {stopwatch.ElapsedMilliseconds} ms; lookup done when it returned: {lookupDoneWhenItReturned}"
            );

            Assert.That(
                lookupDoneWhenItReturned,
                Is.False,
                $"CheckForAVelopackUpdate did the update table's web request on the calling thread ({returnedAfter} ms) before returning, so on the UI thread it freezes Bloom until the server answers."
            );
        }
    }
}
