using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiChat;
using Bloom.Properties;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests what the card of an AI program gets to know while Bloom installs it or the person signs in.
    /// </summary>
    [TestFixture]
    public class AiSetupTests
    {
        private TemporaryFolder _folder;
        private FakeProgram _program;
        private AiSetup _setup;
        private string _accountsBefore;

        // What the sidebar gets: the step, with the problem if there is one, or "none".
        private List<string> _changes;
        private List<string> _signedIn;

        private class FakeProgram : AiProgram
        {
            public Func<AiInstaller, CancellationToken, Task> DoInstall;
            public Func<CancellationToken, Task<bool>> DoSignIn;
            public string SignedInFolder;
            public string Place;

            public override string Id => "claude";

            // Null means its own.
            public string OtherProgram;
            public override string ProgramId => OtherProgram ?? Id;
            public override string Name => "Acme AI";
            public override string Maker => "Acme";
            public override string AnalyticsName => "acme";
            public override bool ShutsCommandsIn => false;
            protected override string ExeName => "no such program.exe";

            protected override IEnumerable<string> GetPlaces() => new[] { Place };

            public override AiAssistant CreateAssistant(IAiAssistantListener listener) => null;

            public override bool HasConversation(string folder, string sessionId) => false;

            protected override Task<AiAccount> AskForAccount(
                string exePath,
                string folder,
                CancellationToken cancel
            ) => null;

            public override Task Install(AiInstaller installer, CancellationToken cancel) =>
                DoInstall(installer, cancel);

            public override Task<bool> SignIn(
                string exePath,
                string folder,
                Action<string> openInBrowser,
                CancellationToken cancel
            )
            {
                SignedInFolder = folder;
                return DoSignIn(cancel);
            }
        }

        [SetUp]
        public void Setup()
        {
            // All test runs on this computer share the saved settings, and _program has the id of a real one.
            _accountsBefore = Settings.Default.AiChatAccounts;
            Settings.Default.AiChatAccounts = "";
            _folder = new TemporaryFolder("AiSetupTests");
            _program = new FakeProgram { Place = _folder.Combine("program.exe") };
            _changes = new List<string>();
            _signedIn = new List<string>();
            _setup = new AiSetup(
                id => _program,
                _folder.Combine("downloads"),
                new HttpClient(),
                url => { }
            )
            {
                Changed = (id, state) =>
                    _changes.Add(state == null ? "none" : $"{state.step} {state.problem}".Trim()),
                SignedIn = (id, account) => _signedIn.Add(id),
            };
        }

        [Test]
        public async Task Install_ProgramThatTwoAisUse_IsOneInstallation_ForBothCards()
        {
            _program.OtherProgram = "codex";
            var changes = new List<string>();
            _setup.Changed = (id, state) => changes.Add($"{id} {state?.step ?? "none"}");
            var count = 0;
            var started = new TaskCompletionSource();
            _program.DoInstall = async (_, cancel) =>
            {
                count++;
                started.TrySetResult();
                await Task.Delay(Timeout.Infinite, cancel);
            };

            var install = _setup.Install("openrouter");
            await started.Task;
            Assert.That(_setup.GetState("codex")?.step, Is.EqualTo("installing"));
            await _setup.Install("codex").WaitAsync(TimeSpan.FromSeconds(60));
            Assert.That(count, Is.EqualTo(1));

            await _setup.Cancel("codex");
            await install;
            Assert.That(
                changes,
                Is.EqualTo(
                    new[]
                    {
                        "codex installing",
                        "openrouter installing",
                        "codex none",
                        "openrouter none",
                    }
                )
            );
        }

        [Test]
        public async Task SignIn_ToOneOfTwoAisWithTheSameProgram_IsNotOnTheCardOfTheOther()
        {
            _program.OtherProgram = "codex";
            _program.DoSignIn = _ => Task.FromResult(false);
            await _setup.SignIn("codex");
            Assert.That(_setup.GetState("codex").problem, Is.Not.Null);
            Assert.That(_setup.GetState("openrouter"), Is.Null);
        }

        [TearDown]
        public void TearDown()
        {
            _setup.Dispose();
            _folder.Dispose();
            Settings.Default.AiChatAccounts = _accountsBefore;
        }

        private Task PretendToInstall(AiInstaller installer)
        {
            Directory.CreateDirectory(installer.Folder);
            File.WriteAllText(Path.Combine(installer.Folder, "download"), "x");
            File.WriteAllText(_program.Place, "x");
            return Task.CompletedTask;
        }

        private bool HasDownloads => Directory.Exists(_folder.Combine("downloads", "claude"));

        [Test]
        public async Task Install_Works_ThenNothingIsGoingOnAnymore()
        {
            _program.DoInstall = (installer, _) => PretendToInstall(installer);
            await _setup.Install("claude");
            Assert.That(_changes, Is.EqualTo(new[] { "installing", "none" }));
            Assert.That(HasDownloads, Is.False);
        }

        [Test]
        public async Task Install_Fails_SaysWhy_AndCanBeTriedAgain()
        {
            _program.DoInstall = (_, _) => throw new HttpRequestException("x");
            await _setup.Install("claude");
            Assert.That(_setup.GetState("claude").step, Is.EqualTo("installing"));
            Assert.That(
                _setup.GetState("claude").problem,
                Does.Contain("reach the website of Acme")
            );

            _program.DoInstall = (installer, _) => PretendToInstall(installer);
            await _setup.Install("claude");
            Assert.That(_setup.GetState("claude"), Is.Null);
        }

        [Test]
        public async Task Install_ProgramIsStillNotThere_IsAProblem()
        {
            _program.DoInstall = (_, _) => Task.CompletedTask;
            await _setup.Install("claude");
            Assert.That(_setup.GetState("claude").problem, Is.Not.Null);
        }

        [Test]
        public async Task Install_ReportsProgress_ButNotEachLittleStep()
        {
            var progress = new List<double?>();
            _setup.Changed = (id, state) => progress.Add(state?.progress);
            _program.DoInstall = async (installer, _) =>
            {
                await PretendToInstall(installer);
                installer.ReportProgress(0.3);
                installer.ReportProgress(0.3001);
                installer.ReportProgress(0.6);
                installer.ReportProgress(null);
                installer.ReportProgress(null);
            };
            await _setup.Install("claude");
            Assert.That(progress, Is.EqualTo(new double?[] { null, 0.3, 0.6, null, null }));
        }

        [Test]
        public async Task Cancel_StopsIt_AndDeletesWhatItDownloaded()
        {
            var started = new TaskCompletionSource();
            _program.DoInstall = async (installer, cancel) =>
            {
                await PretendToInstall(installer);
                started.SetResult();
                await Task.Delay(Timeout.Infinite, cancel);
            };
            var install = _setup.Install("claude");
            await started.Task;
            Assert.That(HasDownloads, Is.True, "sanity check");

            await _setup.Cancel("claude");

            await install;
            Assert.That(_changes, Is.EqualTo(new[] { "installing", "none" }));
            Assert.That(HasDownloads, Is.False);
        }

        [Test]
        public async Task Dispose_KeepsWhatItDownloaded_ForTheNextAttempt()
        {
            var started = new TaskCompletionSource();
            _program.DoInstall = async (installer, cancel) =>
            {
                await PretendToInstall(installer);
                started.SetResult();
                await Task.Delay(Timeout.Infinite, cancel);
            };
            var install = _setup.Install("claude");
            await started.Task;
            _setup.Dispose();
            await install;
            Assert.That(HasDownloads, Is.True);
        }

        [Test]
        public async Task SignIn_PersonIsDone_TellsWhoWantsToKnow()
        {
            _program.DoSignIn = _ => Task.FromResult(true);
            await _setup.SignIn("claude");
            Assert.That(_signedIn, Is.EqualTo(new[] { "claude" }));
            Assert.That(_changes, Is.EqualTo(new[] { "signingIn", "none" }));
        }

        [Test]
        public async Task SignIn_InPlaceOfAnAccount_UsesItsFolder()
        {
            _program.DoSignIn = _ => Task.FromResult(true);
            await _setup.SignIn("claude", @"C:\other");
            Assert.That(_program.SignedInFolder, Is.EqualTo(@"C:\other"));
            await _setup.SignIn("claude");
            Assert.That(_program.SignedInFolder, Is.EqualTo(_program.ChosenAccount));
        }

        [Test]
        public async Task SignIn_InPlaceOfAnAccount_DoesNotWork_SaysThatTheOldOneStays()
        {
            _program.DoSignIn = _ => Task.FromResult(false);
            await _setup.SignIn("claude", @"C:\other");
            Assert.That(_setup.GetState("claude").problem, Does.Contain("still the old one"));
        }

        [Test]
        public async Task SignIn_DoesNotWork_SaysSo()
        {
            _program.DoSignIn = _ => Task.FromResult(false);
            await _setup.SignIn("claude");
            Assert.That(_signedIn, Is.Empty);
            Assert.That(_changes.Last(), Is.EqualTo("signingIn You are not signed in yet."));
        }

        [Test]
        public async Task SignIn_PersonGivesUpWithoutSayingSo_EndsAfterSomeTime()
        {
            _setup.LongestSignIn = TimeSpan.FromMilliseconds(1);
            _program.DoSignIn = async cancel =>
            {
                await Task.Delay(Timeout.Infinite, cancel);
                return true;
            };
            await _setup.SignIn("claude");
            Assert.That(_signedIn, Is.Empty);
            Assert.That(_setup.GetState("claude").problem, Is.Not.Null);
        }

        [Test]
        public async Task SignIn_PersonCancels_EvenIfTheProgramFinishes_IsNotUsed()
        {
            var finish = new TaskCompletionSource<bool>();
            var started = new TaskCompletionSource();
            _program.DoSignIn = _ =>
            {
                started.SetResult();
                return finish.Task;
            };
            var signIn = _setup.SignIn("claude");
            await started.Task;
            var cancelled = _setup.Cancel("claude");
            finish.SetResult(true);
            await signIn;
            await cancelled;
            Assert.That(_signedIn, Is.Empty);
            Assert.That(_setup.GetState("claude"), Is.Null);
        }

        [Test]
        public async Task ClickedTwice_StartsOnce()
        {
            var finish = new TaskCompletionSource<bool>();
            var count = 0;
            _program.DoSignIn = _ =>
            {
                count++;
                return finish.Task;
            };
            var first = _setup.SignIn("claude");
            await _setup.SignIn("claude");
            finish.SetResult(true);
            await first;
            Assert.That(count, Is.EqualTo(1));
        }
    }
}
