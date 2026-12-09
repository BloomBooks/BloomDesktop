using System;
using System.Collections.Generic;
using System.Threading;
using Bloom;
using Bloom.Properties;
using NUnit.Framework;
using Velopack;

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
        private const string kUpdatesAvailable = "A new version of Bloom is available.";

        private bool _originalAutoUpdate;
        private bool _originalRunningE2eTests;
        private string _originalActAsRelease;
        private string _originalFakeUpdates;

        /// <summary>
        /// Remember what the tests change, for TearDown to put back.
        /// </summary>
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

        /// <summary>
        /// Put back the real update server and everything the test changed.
        /// </summary>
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

        /// <summary>
        /// Check for Updates on the newest Bloom tells the user so.
        /// </summary>
        [Test]
        public void UserChecks_UpToDate_SaysBloomIsUpToDate()
        {
            UseFake(FakeUpdateScenario.UpToDate);
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, reporter);

            Assert.That(reporter.Said, Is.EqualTo(new[] { kUpToDate }));
            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.NothingNewer));
            Assert.That(reporter.Warnings, Is.Empty);
            Assert.That(reporter.Problems, Is.Empty);
        }

        /// <summary>
        /// The timer's check on the newest Bloom does not bother the user.
        /// </summary>
        [Test]
        public void TimerChecks_UpToDate_SaysNothing()
        {
            UseFake(FakeUpdateScenario.UpToDate);
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Quiet, reporter);

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.NothingNewer));
            Assert.That(reporter.Said, Is.Empty, "a check the user did not ask for stays quiet");
        }

        /// <summary>
        /// Check for Updates while offline says Bloom could not connect, and a later check tries again.
        /// </summary>
        [Test]
        public void UserChecks_CannotConnect_WarnsAndLetsTheUserTryAgain()
        {
            UseFake(FakeUpdateScenario.CannotConnect);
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

        /// <summary>
        /// The timer's check while offline does not bother the user.
        /// </summary>
        [Test]
        public void TimerChecks_CannotConnect_SaysNothing()
        {
            UseFake(FakeUpdateScenario.CannotConnect);
            var reporter = new RecordingReporter();

            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Quiet, reporter);

            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Failed));
            Assert.That(reporter.Warnings, Is.Empty);
            Assert.That(reporter.Said, Is.Empty);
        }

        /// <summary>
        /// With automatic updates off, Bloom asks before it downloads an update.
        /// </summary>
        [Test]
        public void UpdateAvailable_AutoUpdateOff_OffersItAndDownloadsNothingUntilAccepted()
        {
            Settings.Default.AutoUpdate = false;
            UseFake(FakeUpdateScenario.UpdateAvailable);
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

        /// <summary>
        /// Once the user has agreed, Bloom downloads the update, and restarting applies it.
        /// </summary>
        [Test]
        public void UpdateAvailable_UserAgreed_DownloadsAndOffersRestartThatAppliesIt()
        {
            var source = UseFake(FakeUpdateScenario.UpdateAvailable);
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

        /// <summary>
        /// A fake update server installs nothing, so exiting after a fake download writes no
        /// record of an update attempt, which would make the next launch warn that it failed.
        /// </summary>
        [Test]
        public void FakeUpdateDownloaded_Exit_AppliesWithoutLeavingAFailedUpdateRecord()
        {
            var markerPath = ApplicationUpdateSupport.UpdateAttemptFilePath;
            Assume.That(
                System.IO.File.Exists(markerPath),
                Is.False,
                "an update attempt record is already there, so this test cannot tell"
            );
            var source = UseFake(FakeUpdateScenario.UpdateAvailable);
            var reporter = new RecordingReporter();
            ApplicationUpdateSupport.CheckForAVelopackUpdate(
                ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Quiet,
                () => Assert.Fail("Bloom should not restart"),
                reporter,
                userHasAlreadyAgreedToUpdate: true
            );
            reporter.WaitForFinish();
            Assert.That(reporter.Outcome, Is.EqualTo(UpdateAttemptOutcome.Downloaded));

            ApplicationUpdateSupport.InstallDownloadedUpdateOnExit();

            Assert.That(source.AskedToApplyUpdates, Is.True);
            Assert.That(source.AskedToRestartAfterApplying, Is.False);
            Assert.That(System.IO.File.Exists(markerPath), Is.False);
        }

        /// <summary>
        /// A download that fails is reported, and later checks this session ask for a restart.
        /// </summary>
        [Test]
        public void DownloadFails_ReportsTheProblemAndRefusesFurtherChecksThisSession()
        {
            UseFake(FakeUpdateScenario.DownloadFails);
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
            Assert.That(
                reporter.Problems,
                Is.EqualTo(new[] { ApplicationUpdateSupport.kUnableToDownloadMessage })
            );
            Assert.That(
                reporter.ProblemExceptions[0].Message,
                Is.EqualTo(FakeUpdateSource.kDownloadFailureMessage)
            );
            Assert.That(reporter.RestartOffers, Is.Empty);

            var later = new RecordingReporter();
            Check(ApplicationUpdateSupport.BloomUpdateMessageVerbosity.Verbose, later);
            Assert.That(
                later.Problems,
                Is.EqualTo(new[] { ApplicationUpdateSupport.kRestartToTryAgainMessage })
            );
            Assert.That(
                later.ProblemExceptions[0].Message,
                Is.EqualTo(FakeUpdateSource.kDownloadFailureMessage),
                "a problem report from the later check carries the exception that caused it"
            );
        }

        /// <summary>
        /// The release-channel setting works only in an e2e run, and only when set to "1".
        /// </summary>
        [TestCase(true, "1", ExpectedResult = true)]
        [TestCase(false, "1", ExpectedResult = false)]
        [TestCase(true, "", ExpectedResult = false)]
        [TestCase(true, "0", ExpectedResult = false)]
        public bool ReleaseChannelForTests_IsOnOnlyWhenAnE2eRunAsksForIt(
            bool runningE2eTests,
            string value
        )
        {
            Program.RunningE2eTests = runningE2eTests;
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kActAsReleaseChannelVariable,
                value
            );

            return ApplicationUpdateSupport.UpdateCodeActsAsReleaseChannelForTests;
        }

        /// <summary>
        /// An e2e run gets the fake update server that it names.
        /// </summary>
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

        /// <summary>
        /// Outside an e2e run the variable is ignored, so a user's environment cannot fake updates.
        /// </summary>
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

        /// <summary>
        /// A scenario that is not one of FakeUpdateScenario's names fails at once, rather than
        /// quietly reaching some other scenario.
        /// </summary>
        [TestCase("upToDat")]
        [TestCase("4")]
        public void E2eRun_UnknownFakeScenario_Throws(string name)
        {
            Program.RunningE2eTests = true;
            Environment.SetEnvironmentVariable(ApplicationUpdateSupport.kFakeUpdatesVariable, name);

            Assert.Throws<ArgumentException>(() =>
            {
                var unused = ApplicationUpdateSupport.UpdateSource;
            });
        }

        /// <summary>
        /// Put a fake update server answering as <paramref name="scenario"/> in place of the real
        /// one, with the update code starting afresh.
        /// </summary>
        private static RecordingFakeUpdateSource UseFake(FakeUpdateScenario scenario)
        {
            var source = new RecordingFakeUpdateSource(scenario);
            ApplicationUpdateSupport.ResetForUnitTests(source);
            return source;
        }

        /// <summary>
        /// A fake update server that also keeps what Bloom asked it to apply, for a test to look at.
        /// </summary>
        private class RecordingFakeUpdateSource : FakeUpdateSource
        {
            public RecordingFakeUpdateSource(FakeUpdateScenario scenario)
                : base(scenario) { }

            /// <summary>
            /// True once Bloom has handed the downloaded update over to be installed on exit.
            /// </summary>
            public bool AskedToApplyUpdates { get; private set; }

            /// <summary>
            /// The restart argument of the last WaitExitThenApplyUpdates call.
            /// </summary>
            public bool AskedToRestartAfterApplying { get; private set; }

            public override void WaitExitThenApplyUpdates(
                VelopackAsset toApply,
                bool silent,
                bool restart
            )
            {
                AskedToApplyUpdates = true;
                AskedToRestartAfterApplying = restart;
            }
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
