using System;
using System.Collections.Generic;
using System.Threading;
using Bloom;
using Bloom.Properties;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// What Bloom's update code decides for each answer the update server can give, driven
    /// through a FakeUpdateSource in place of Velopack, and the settings that let an e2e run of a
    /// developer build reach that code.
    /// </summary>
    [TestFixture]
    public class ApplicationUpdateSupportTests
    {
        private const string kUpToDate = "Your Bloom is up to date.";
        private const string kCannotConnect =
            "Could not connect to the server to check for an update. Are you connected to the internet?";
        private const string kUnableToDownload =
            "Bloom was unable to download and install updates. Restart to try again.";
        private const string kRestartToTryAgain = "Restart Bloom to try checking for updates again";
        private const string kUpdatesAvailable = "A new version of Bloom is available.";

        private bool _originalAutoUpdate;
        private bool _originalRunningE2eTests;
        private string _originalActAsRelease;
        private string _originalFakeUpdates;

        [SetUp]
        public void Setup()
        {
            _originalAutoUpdate = Settings.Default.AutoUpdate;
            _originalRunningE2eTests = Program.RunningE2eTests;
            _originalActAsRelease = Environment.GetEnvironmentVariable(
                ApplicationUpdateSupport.kActAsReleaseChannelVariable
            );
            _originalFakeUpdates = Environment.GetEnvironmentVariable(
                ApplicationUpdateSupport.kFakeUpdatesVariable
            );
        }

        [TearDown]
        public void TearDown()
        {
            ApplicationUpdateSupport.ResetForUnitTests(null);
            Settings.Default.AutoUpdate = _originalAutoUpdate;
            Program.RunningE2eTests = _originalRunningE2eTests;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kActAsReleaseChannelVariable,
                _originalActAsRelease
            );
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kFakeUpdatesVariable,
                _originalFakeUpdates
            );
        }

        [Test]
        public void UserChecks_UpToDate_SaysBloomIsUpToDate()
        {
            ApplicationUpdateSupport.ResetForUnitTests(
                new FakeUpdateSource(FakeUpdateScenario.UpToDate)
            );
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, reporter);

            Assert.That(reporter.Said, Is.EqualTo(new[] { kUpToDate }));
            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.NothingNewer));
            Assert.That(reporter.Warnings, Is.Empty);
            Assert.That(reporter.Problems, Is.Empty);
        }

        [Test]
        public void TimerChecks_UpToDate_SaysNothing()
        {
            ApplicationUpdateSupport.ResetForUnitTests(
                new FakeUpdateSource(FakeUpdateScenario.UpToDate)
            );
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Quiet, reporter);

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.NothingNewer));
            Assert.That(reporter.Said, Is.Empty, "a check the user did not ask for stays quiet");
        }

        [Test]
        public void UserChecks_CannotConnect_WarnsAndLetsTheUserTryAgain()
        {
            ApplicationUpdateSupport.ResetForUnitTests(
                new FakeUpdateSource(FakeUpdateScenario.CannotConnect)
            );
            var first = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, first);

            Assert.That(first.Warnings, Is.EqualTo(new[] { kCannotConnect }));
            Assert.That(first.Outcome, Is.EqualTo(UpdateAttemptOutcome.Failed));
            Assert.That(first.FinishedMessage, Is.EqualTo(kCannotConnect));

            // Being offline is not a failure that needs a restart: the next check tries again.
            var second = new RecordingReporter();
            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, second);
            Assert.That(second.Warnings, Is.EqualTo(new[] { kCannotConnect }));
            Assert.That(second.Problems, Is.Empty);
        }

        [Test]
        public void TimerChecks_CannotConnect_SaysNothing()
        {
            ApplicationUpdateSupport.ResetForUnitTests(
                new FakeUpdateSource(FakeUpdateScenario.CannotConnect)
            );
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Quiet, reporter);

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Failed));
            Assert.That(reporter.Warnings, Is.Empty);
            Assert.That(reporter.Said, Is.Empty);
        }

        [Test]
        public void UpdateAvailable_AutoUpdateOff_OffersItAndDownloadsNothingUntilAccepted()
        {
            Settings.Default.AutoUpdate = false;
            ApplicationUpdateSupport.ResetForUnitTests(
                new FakeUpdateSource(FakeUpdateScenario.UpdateAvailable)
            );
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, reporter);

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Offered));
            Assert.That(reporter.DownloadOffers, Is.EqualTo(new[] { kUpdatesAvailable }));
            Assert.That(reporter.Percents, Is.Empty, "nothing downloads before the user agrees");
            Assert.That(reporter.RestartOffers, Is.Empty);

            // The user clicks Update Now.
            reporter.ResetFinished();
            reporter.AcceptDownload();
            reporter.WaitForFinish();

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Downloaded));
            Assert.That(reporter.DownloadedVersion, Is.EqualTo(FakeUpdateSource.kVersionOffered));
        }

        [Test]
        public void UpdateAvailable_UserAgreed_DownloadsAndOffersRestartThatAppliesIt()
        {
            var source = new FakeUpdateSource(FakeUpdateScenario.UpdateAvailable);
            ApplicationUpdateSupport.ResetForUnitTests(source);
            var reporter = new RecordingReporter();
            var restarts = 0;

            ApplicationUpdateSupport.CheckForAVelopackUpdate(
                ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose,
                () => restarts++,
                reporter,
                userHasAlreadyAgreedToUpdate: true
            );
            reporter.WaitForFinish();

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Downloaded));
            Assert.That(reporter.DownloadedVersion, Is.EqualTo(FakeUpdateSource.kVersionOffered));
            Assert.That(reporter.DownloadOffers, Is.Empty, "the user already said yes");
            Assert.That(reporter.Percents, Does.Contain(100));
            Assert.That(
                reporter.RestartOffers,
                Is.EqualTo(new[] { $"Update for {FakeUpdateSource.kVersionOffered} is ready" })
            );
            Assert.That(source.AskedToApplyUpdates, Is.False, "nothing is applied until a restart");

            // The user clicks Restart Bloom to Update.
            reporter.AcceptRestart();

            Assert.That(source.AskedToApplyUpdates, Is.True);
            Assert.That(source.AskedToRestartAfterApplying, Is.True);
            Assert.That(restarts, Is.EqualTo(1));
        }

        [Test]
        public void DownloadFails_ReportsTheProblemAndRefusesFurtherChecksThisSession()
        {
            ApplicationUpdateSupport.ResetForUnitTests(
                new FakeUpdateSource(FakeUpdateScenario.DownloadFails)
            );
            var reporter = new RecordingReporter();

            ApplicationUpdateSupport.CheckForAVelopackUpdate(
                ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose,
                () => Assert.Fail("Bloom should not restart after a failed download"),
                reporter,
                userHasAlreadyAgreedToUpdate: true
            );
            reporter.WaitForFinish();

            Assert.That(
                reporter.Percents,
                Does.Contain(FakeUpdateSource.kPercentReachedBeforeFailure)
            );
            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Failed));
            Assert.That(reporter.Problems, Is.EqualTo(new[] { kUnableToDownload }));
            Assert.That(
                reporter.ProblemExceptions[0].Message,
                Is.EqualTo(FakeUpdateSource.kDownloadFailureMessage)
            );
            Assert.That(reporter.RestartOffers, Is.Empty);

            var later = new RecordingReporter();
            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, later);
            Assert.That(later.Problems, Is.EqualTo(new[] { kRestartToTryAgain }));
            Assert.That(
                later.ProblemExceptions[0].Message,
                Is.EqualTo(FakeUpdateSource.kDownloadFailureMessage),
                "a problem report from the later check carries the exception that caused it"
            );
        }

        [Test]
        public void E2eRun_ReleaseChannelVariable_TurnsOnReleaseBehaviorForTheUpdateCode()
        {
            Program.RunningE2eTests = true;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kActAsReleaseChannelVariable,
                "1"
            );

            Assert.That(ApplicationUpdateSupport.UpdateCodeActsAsReleaseChannelForTests, Is.True);
        }

        [TestCase(false, "1")]
        [TestCase(true, "")]
        [TestCase(true, "0")]
        public void ReleaseChannelForTests_StaysOffUnlessAnE2eRunAsksForIt(
            bool runningE2eTests,
            string value
        )
        {
            Program.RunningE2eTests = runningE2eTests;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kActAsReleaseChannelVariable,
                value
            );

            Assert.That(ApplicationUpdateSupport.UpdateCodeActsAsReleaseChannelForTests, Is.False);
        }

        [Test]
        public void E2eRun_FakeUpdatesVariable_GivesThatFake()
        {
            Program.RunningE2eTests = true;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kFakeUpdatesVariable,
                "downloadFails"
            );

            var source = ApplicationUpdateSupport.UpdateSource;

            Assert.That(source, Is.TypeOf<FakeUpdateSource>());
            Assert.That(
                ((FakeUpdateSource)source).Scenario,
                Is.EqualTo(FakeUpdateScenario.DownloadFails)
            );
        }

        [Test]
        public void NotAnE2eRun_FakeUpdatesVariable_IsIgnored()
        {
            Program.RunningE2eTests = false;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kFakeUpdatesVariable,
                "upToDate"
            );

            Assert.That(ApplicationUpdateSupport.UpdateSource, Is.TypeOf<VelopackUpdateSource>());
        }

        [Test]
        public void E2eRun_MisspelledFakeScenario_Throws()
        {
            Program.RunningE2eTests = true;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kFakeUpdatesVariable,
                "upToDat"
            );

            Assert.Throws<ArgumentException>(() =>
            {
                var unused = ApplicationUpdateSupport.UpdateSource;
            });
        }

        private static void Check(
            ApplicationUpdateSupport.BloomUpdateMessageVerbosity verbosity,
            RecordingReporter reporter
        )
        {
            ApplicationUpdateSupport.CheckForAVelopackUpdate(
                verbosity,
                () => Assert.Fail("Bloom should not restart"),
                reporter
            );
            reporter.WaitForFinish();
        }

        /// <summary>
        /// Keeps everything the update code says, and what it offers, for a test to look at.
        /// </summary>
        private class RecordingReporter : UpdateReporter
        {
            private readonly ManualResetEventSlim _finished = new ManualResetEventSlim(false);
            private Action _acceptDownload;
            private Action _acceptRestart;

            public readonly List<string> Said = new List<string>();
            public readonly List<string> Warnings = new List<string>();
            public readonly List<string> Problems = new List<string>();
            public readonly List<Exception> ProblemExceptions = new List<Exception>();
            public readonly List<string> DownloadOffers = new List<string>();
            public readonly List<string> RestartOffers = new List<string>();
            public readonly List<int> Percents = new List<int>();
            public UpdateAttemptOutcome? Outcome;
            public string DownloadedVersion;
            public string FinishedMessage;

            public override void Say(string message) => Said.Add(message);

            public override void SayWarning(string message) => Warnings.Add(message);

            public override void SayProblem(string message, Exception exception)
            {
                Problems.Add(message);
                ProblemExceptions.Add(exception);
            }

            public override void OfferToDownload(string message, string acceptLabel, Action accept)
            {
                DownloadOffers.Add(message);
                _acceptDownload = accept;
            }

            public override void OfferToRestart(string message, string acceptLabel, Action accept)
            {
                RestartOffers.Add(message);
                _acceptRestart = accept;
            }

            public override void Percent(int percent) => Percents.Add(percent);

            public override void Finished(
                UpdateAttemptOutcome outcome,
                string downloadedVersion,
                string message
            )
            {
                Outcome = outcome;
                DownloadedVersion = downloadedVersion;
                FinishedMessage = message;
                _finished.Set();
            }

            public void AcceptDownload() => _acceptDownload();

            public void AcceptRestart() => _acceptRestart();

            public void ResetFinished()
            {
                Outcome = null;
                _finished.Reset();
            }

            public void WaitForFinish()
            {
                Assert.That(
                    _finished.Wait(TimeSpan.FromSeconds(10)),
                    Is.True,
                    "the update attempt never reported that it finished"
                );
            }
        }
    }
}
