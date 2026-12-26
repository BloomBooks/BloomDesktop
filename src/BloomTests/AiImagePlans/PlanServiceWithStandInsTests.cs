using System;
using System.IO;
using System.Linq;
using Bloom.AiImagePlans;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.Reporting;

namespace BloomTests.AiImagePlans
{
    /// <summary>
    /// The service and both providers, run against stand-ins for the companies' programs. See StandInComputer.
    /// </summary>
    [TestFixture]
    public class PlanServiceWithStandInsTests
    {
        private StandInComputer _computer;
        private PlanService _service;

        [SetUp]
        public void Setup()
        {
            _computer = new StandInComputer("PlanServiceWithStandInsTests");
            _service = new PlanService(_computer.MakeCodex(), _computer.MakeAntigravity());
        }

        [TearDown]
        public void TearDown()
        {
            _service.Dispose();
            _computer.Dispose();
        }

        private PlanStatus GetStatus(string plan) =>
            _service.GetStatuses().Single(status => status.providerId == plan);

        private PlanStatus WaitForState(string plan, string state)
        {
            StandInComputer.WaitUntil(
                () => GetStatus(plan).state == state,
                $"{plan} is {state}; it is {GetStatus(plan).state}"
            );
            return GetStatus(plan);
        }

        private string StartImage(string plan, string prompt = "a fox", params string[] images) =>
            _service.StartImage(
                new PlanImageRequest
                {
                    providerId = plan,
                    prompt = prompt,
                    images = images,
                },
                () => true
            );

        private PlanImageAnswer WaitForImage(string jobId)
        {
            PlanImageAnswer answer = null;
            StandInComputer.WaitUntil(
                () => (answer = _service.GetImage(jobId)).state != PlanImageAnswer.Running,
                "the image is made or has failed"
            );
            return answer;
        }

        private void AssertImageIsMade(string jobId)
        {
            var answer = WaitForImage(jobId);
            Assert.That(answer.state, Is.EqualTo(PlanImageAnswer.Done), answer.error?.details);
            Assert.That(answer.image, Does.StartWith("data:image/png;base64,"));
        }

        private PlanFailure WaitForFailure(string jobId)
        {
            var answer = WaitForImage(jobId);
            Assert.That(answer.state, Is.EqualTo(PlanImageAnswer.Failed));
            return answer.error;
        }

        private void SetUpGoogle()
        {
            _computer.Put("installed-agy");
            _computer.Put("signed-in");
        }

        private void SetUpChatGpt(string plan = "plus")
        {
            _computer.Put("installed-codex");
            _computer.Put("codex-plan", plan);
        }

        [Test]
        public void Google_GoesFromNotInstalledToReady()
        {
            _computer.Put("installer-waits");
            _computer.Put("sign-in-waits");
            Assert.That(WaitForState(PlanId.Google, PlanState.NotInstalled).canInstall, Is.True);

            _service.Install(PlanId.Google);
            Assert.That(GetStatus(PlanId.Google).state, Is.EqualTo(PlanState.Installing));
            StandInComputer.WaitUntil(
                () => GetStatus(PlanId.Google).log?.Length > 0,
                "the installer has said something"
            );
            _computer.Remove("installer-waits");
            WaitForState(PlanId.Google, PlanState.SignedOut);

            _service.SignIn(PlanId.Google);
            Assert.That(GetStatus(PlanId.Google).state, Is.EqualTo(PlanState.SigningIn));
            _computer.Remove("sign-in-waits");
            WaitForState(PlanId.Google, PlanState.Ready);
        }

        [Test]
        public void Install_ThatFails_SaysWhy_WithoutTheSecretsInTheOutput()
        {
            _computer.Put("installer-fails");
            WaitForState(PlanId.Google, PlanState.NotInstalled);

            _service.Install(PlanId.Google);

            var error = WaitForState(PlanId.Google, PlanState.Error).error;
            Assert.That(error.during, Is.EqualTo(PlanStep.Install));
            Assert.That(error.code, Is.EqualTo(PlanErrorCode.Failed));
            Assert.That(error.details, Does.Contain("Failed to download binary"));
            Assert.That(error.details, Does.Not.Contain("ya29"));
        }

        [Test]
        public void CancelSetup_StopsTheInstaller()
        {
            _computer.Put("installer-waits");
            WaitForState(PlanId.Google, PlanState.NotInstalled);
            _service.Install(PlanId.Google);
            StandInComputer.WaitUntil(
                () => GetStatus(PlanId.Google).log?.Length > 0,
                "the installer has said something"
            );

            _service.CancelSetup(PlanId.Google);
            WaitForState(PlanId.Google, PlanState.NotInstalled);

            Assert.That((string)_computer.Starts.Single()["program"], Is.EqualTo("installer"));
            Assert.That(StandInComputer.IsRunning(_computer.Starts.Single()), Is.False);
        }

        [Test]
        public void Install_RefusesASecondOne_AndOneOfCodex()
        {
            _computer.Put("installer-waits");
            WaitForState(PlanId.Google, PlanState.NotInstalled);
            _service.Install(PlanId.Google);

            Assert.That(
                () => _service.Install(PlanId.Google),
                Throws.TypeOf<PlanException>().With.Message.Contains("under way")
            );
            Assert.That(
                () => _service.Install(PlanId.ChatGpt),
                Throws.TypeOf<PlanException>().With.Message.Contains("cannot be installed")
            );
        }

        [Test]
        public void SignIn_WhoseWindowCloses_SaysSo()
        {
            _computer.Put("installed-agy");
            _computer.Put("sign-in-fails");
            WaitForState(PlanId.Google, PlanState.SignedOut);

            _service.SignIn(PlanId.Google);

            var error = WaitForState(PlanId.Google, PlanState.Error).error;
            Assert.That(error.during, Is.EqualTo(PlanStep.SignIn));
            Assert.That(error.message, Does.Contain("window closed"));
        }

        [Test]
        public void Google_GetsThePromptAsItIs_AndThePicturesInOrder()
        {
            SetUpGoogle();
            const string prompt =
                "A fox says \"50% & more\" --model x\n/usage\n<é> 2027-01-01T00:00:00Z";

            AssertImageIsMade(
                _service.StartImage(
                    new PlanImageRequest
                    {
                        providerId = PlanId.Google,
                        prompt = prompt,
                        images = new[]
                        {
                            StandInComputer.MakePngUrl(1),
                            StandInComputer.MakePngUrl(2),
                        },
                        aspectRatio = "16:9",
                    },
                    () => true
                )
            );

            var call = _computer.AgyCalls.Single();
            Assert.That((string)call["prompt"], Is.EqualTo(prompt));
            var paths = call["imagePaths"].Select(path => (string)path).ToArray();
            Assert.That(
                paths.Select(Path.GetFileName),
                Is.EqualTo(new[] { "input-1.png", "input-2.png" })
            );
            Assert.That((string)call["aspectRatio"], Is.EqualTo("16:9"));
            Assert.That((string)call["model"], Is.EqualTo("gemini-4-hydrogen-low"));
            Assert.That((bool)call["skipsPermissions"], Is.False);
            Assert.That(
                Path.GetDirectoryName(paths[0]),
                Does.Not.Exist,
                "the pictures should not stay on the disk"
            );
        }

        [Test]
        public void Google_MakesOneImage_WhenTheAgentAsksForTwo()
        {
            SetUpGoogle();
            _computer.Put("agy-behavior.json", "{\"image\":\"twice\"}");

            AssertImageIsMade(StartImage(PlanId.Google));

            Assert.That((int)_computer.AgyCalls.Single()["imagesMade"], Is.EqualTo(1));
        }

        [TestCase("limit", PlanErrorCode.LimitReached)]
        [TestCase("none", PlanErrorCode.NoImage)]
        public void Google_IsNotAskedAgain_AfterAFailure(string behavior, string code)
        {
            SetUpGoogle();
            _computer.Put("agy-behavior.json", $"{{\"image\":\"{behavior}\"}}");

            Assert.That(WaitForFailure(StartImage(PlanId.Google)).code, Is.EqualTo(code));
            // A look at the plan comes after the image, so a second try would have begun by then.
            _service.GetStatuses(recheck: true, PlanId.Google);
            WaitForState(PlanId.Google, PlanState.Ready);

            Assert.That(_computer.AgyCalls, Has.Length.EqualTo(1));
        }

        [TestCase(PlanId.Google)]
        [TestCase(PlanId.ChatGpt)]
        public void CancelImage_StopsTheProgram_AndAnotherImageCanBeMade(string plan)
        {
            SetUpGoogle();
            SetUpChatGpt();
            var prefix = plan == PlanId.Google ? "agy" : "codex";
            _computer.Put($"{prefix}-behavior.json", "{\"image\":\"never\"}");
            // It does not end when it is only told to.
            _computer.Put("codex-lingers");
            var first = StartImage(plan);
            JObject[] Calls() => _computer.Read($"{prefix}-calls.jsonl");
            StandInComputer.WaitUntil(() => Calls().Length == 1, "it was asked for an image");
            var running = _computer.Starts.Last(start => (string)start["program"] == prefix);
            Assert.That(StandInComputer.IsRunning(running), Is.True, "setup");
            Assert.That(
                () => StartImage(plan, "too early"),
                Throws.TypeOf<PlanException>().With.Message.Contains("still making")
            );

            _service.CancelImage(first);
            _computer.Remove($"{prefix}-behavior.json");
            string second = null;
            StandInComputer.WaitUntil(
                () =>
                {
                    try
                    {
                        second = StartImage(plan, "a hen");
                        return true;
                    }
                    catch (PlanException e) when (e.Failure.code == PlanErrorCode.Busy)
                    {
                        return false;
                    }
                },
                "the plan is free again"
            );

            Assert.That(StandInComputer.IsRunning(running), Is.False);
            AssertImageIsMade(second);
            Assert.That((string)Calls().Last()["prompt"], Is.EqualTo("a hen"));
        }

        [Test]
        public void Dispose_StopsWhatIsRunning()
        {
            SetUpGoogle();
            SetUpChatGpt();
            _computer.Put("agy-behavior.json", "{\"image\":\"never\"}");
            _computer.Put("codex-behavior.json", "{\"image\":\"never\"}");
            _computer.Put("codex-lingers");
            StartImage(PlanId.Google);
            StartImage(PlanId.ChatGpt);
            StandInComputer.WaitUntil(
                () => _computer.AgyCalls.Any() && _computer.CodexCalls.Any(),
                "both were asked for an image"
            );
            Assert.That(_computer.Starts.Count(StandInComputer.IsRunning), Is.EqualTo(2), "setup");

            _service.Dispose();

            StandInComputer.WaitUntil(
                () => !_computer.Starts.Any(StandInComputer.IsRunning),
                "none of the programs is there"
            );
        }

        [Test]
        public void ChatGpt_GoesFromSignedOutToReady_AndReportsTheLimits()
        {
            _computer.Put("installed-codex");
            _computer.Put("codex-sign-in-waits");
            WaitForState(PlanId.ChatGpt, PlanState.SignedOut);

            _service.SignIn(PlanId.ChatGpt);
            StandInComputer.WaitUntil(
                () => GetStatus(PlanId.ChatGpt).signInUrl != null,
                "there is a page to sign in on"
            );
            Assert.That(
                GetStatus(PlanId.ChatGpt).signInUrl,
                Is.EqualTo("https://auth.openai.com/stand-in")
            );
            _computer.Remove("codex-sign-in-waits");

            var status = WaitForState(PlanId.ChatGpt, PlanState.Ready);
            Assert.That(
                PlanJson.Write(status.usage),
                Is.EqualTo(
                    "[{\"usedPercent\":28.0,\"periodMinutes\":300,\"resetsAt\":4102300000000},"
                        + "{\"usedPercent\":9.0,\"periodMinutes\":10080,\"resetsAt\":4102600000000}]"
                )
            );
            Assert.That(status.signInUrl, Is.Null);
        }

        [Test]
        public void ChatGpt_SignInThatNobodyFinishes_CanBeCancelled()
        {
            _computer.Put("installed-codex");
            _computer.Put("codex-sign-in-waits");
            WaitForState(PlanId.ChatGpt, PlanState.SignedOut);
            _service.SignIn(PlanId.ChatGpt);
            StandInComputer.WaitUntil(
                () => GetStatus(PlanId.ChatGpt).signInUrl != null,
                "there is a page to sign in on"
            );

            _service.CancelSetup(PlanId.ChatGpt);

            WaitForState(PlanId.ChatGpt, PlanState.SignedOut);
        }

        [TestCase("https://auth.openai.com.evil.example/")]
        [TestCase("http://auth.openai.com/")]
        public void ChatGpt_GivesNoSignInAddressButOpenAIs(string address)
        {
            _computer.Put("installed-codex");
            _computer.Put("codex-sign-in-waits");
            _computer.Put("codex-sign-in-url", address);
            WaitForState(PlanId.ChatGpt, PlanState.SignedOut);

            _service.SignIn(PlanId.ChatGpt);

            var status = WaitForState(PlanId.ChatGpt, PlanState.Error);
            Assert.That(status.error.during, Is.EqualTo(PlanStep.SignIn));
            Assert.That(status.signInUrl, Is.Null);
        }

        [Test]
        public void ChatGptFree_CannotMakeImages_ButTheAccountIsNamed()
        {
            SetUpChatGpt("free");

            var status = WaitForState(PlanId.ChatGpt, PlanState.Error);

            Assert.That(status.error.code, Is.EqualTo(PlanErrorCode.NotIncludedInPlan));
            Assert.That(status.error.during, Is.EqualTo(PlanStep.Check));
            Assert.That(status.account.email, Is.EqualTo("name@example.com"));
            Assert.That(status.account.plan, Is.EqualTo("Free"));
            Assert.That(
                WaitForFailure(StartImage(PlanId.ChatGpt)).code,
                Is.EqualTo(PlanErrorCode.NotIncludedInPlan)
            );
            Assert.That(_computer.CodexCalls, Is.Empty);
        }

        [Test]
        public void ChatGpt_AccountHasPlanAndWorkspace()
        {
            SetUpChatGpt("edu_pro");
            _computer.Put("codex-workspace", "Hen House");

            var account = WaitForState(PlanId.ChatGpt, PlanState.Ready).account;

            Assert.That(account.plan, Is.EqualTo("Edu pro"));
            Assert.That(account.workspaceName, Is.EqualTo("Hen House"));
        }

        [Test]
        public void ChatGpt_KeepsTheLastLimits_WhileItReadsThemAgain()
        {
            SetUpChatGpt();
            WaitForState(PlanId.ChatGpt, PlanState.Ready);
            _computer.Put("codex-used-percent", "60");

            var during = _service.GetStatuses(recheck: true, PlanId.ChatGpt).First();

            Assert.That(during.state, Is.EqualTo(PlanState.Ready));
            Assert.That(during.isRefreshing, Is.True);
            Assert.That(during.usage[0].usedPercent, Is.EqualTo(28));
            StandInComputer.WaitUntil(
                () => GetStatus(PlanId.ChatGpt).isRefreshing == null,
                "the limits are read"
            );
            Assert.That(GetStatus(PlanId.ChatGpt).usage[0].usedPercent, Is.EqualTo(60));
        }

        [Test]
        public void ChatGpt_GetsThePromptAsItIs_AndThePicturesInOrder()
        {
            SetUpChatGpt();
            const string prompt = "A \"fox\"\nand a hen é 2027-01-01T00:00:00Z";

            AssertImageIsMade(
                StartImage(
                    PlanId.ChatGpt,
                    prompt,
                    StandInComputer.MakePngUrl(1),
                    StandInComputer.MakePngUrl(2),
                    StandInComputer.MakePngUrl(3)
                )
            );

            var call = _computer.CodexCalls.Single();
            Assert.That((string)call["prompt"], Is.EqualTo(prompt));
            Assert.That(
                call["images"].Select(image => (string)image["base64"]),
                Is.EqualTo(
                    new byte[] { 1, 2, 3 }.Select(mark =>
                        Convert.ToBase64String(StandInComputer.MakePng(mark))
                    )
                )
            );
            var folder = Path.GetDirectoryName((string)call.SelectToken("images[0].path"));
            StandInComputer.WaitUntil(
                () => !Directory.Exists(folder),
                "the copies of the pictures are gone"
            );
        }

        [Test]
        public void ChatGpt_ImageInAFileOfCodex_IsTaken_AndTheFileIsRemoved()
        {
            SetUpChatGpt();
            _computer.Put("codex-behavior.json", "{\"image\":\"file\"}");

            AssertImageIsMade(StartImage(PlanId.ChatGpt));

            Assert.That(_computer.PathTo("generated"), Does.Not.Exist);
        }

        [Test]
        public void ChatGpt_RefusesMorePicturesThanCodexTakes_WithoutStartingIt()
        {
            SetUpChatGpt();

            var error = WaitForFailure(
                StartImage(
                    PlanId.ChatGpt,
                    "a fox",
                    Enumerable.Repeat(StandInComputer.MakePngUrl(), 6).ToArray()
                )
            );

            Assert.That(error.code, Is.EqualTo(PlanErrorCode.BadInput));
            Assert.That(_computer.Starts, Is.Empty);
        }

        [Test]
        public void ChatGpt_SaysWhyThereIsNoImage_AndWhenAUsedUpLimitEnds()
        {
            _computer.Put("installed-codex");
            Assert.That(
                WaitForFailure(StartImage(PlanId.ChatGpt)).code,
                Is.EqualTo(PlanErrorCode.NotSignedIn)
            );

            _computer.Put("codex-plan", "plus");
            _computer.Put("codex-behavior.json", "{\"image\":\"limit\"}");
            var limit = WaitForFailure(StartImage(PlanId.ChatGpt));
            Assert.That(limit.code, Is.EqualTo(PlanErrorCode.LimitReached));
            Assert.That(limit.resetsAt, Is.EqualTo(4102600000000));

            _computer.Put("codex-behavior.json", "{\"image\":\"no-image\"}");
            var other = WaitForFailure(StartImage(PlanId.ChatGpt));
            Assert.That(other.code, Is.EqualTo(PlanErrorCode.NoImage));
            Assert.That(other.details, Does.Contain("The request was refused."));
        }

        [Test]
        public void ChatGpt_NeedsNoFolderThatCodexHomeNames_UntilSomebodySignsIn()
        {
            _computer.Put("installed-codex");
            var folder = _computer.PathTo("codex home");
            var earlier = Environment.GetEnvironmentVariable("CODEX_HOME");
            Environment.SetEnvironmentVariable("CODEX_HOME", folder);
            try
            {
                WaitForState(PlanId.ChatGpt, PlanState.SignedOut);
                Assert.That(_computer.Starts, Is.Empty, "Codex would refuse to start");

                _service.SignIn(PlanId.ChatGpt);

                WaitForState(PlanId.ChatGpt, PlanState.Ready);
                Assert.That(folder, Does.Exist);
            }
            finally
            {
                Environment.SetEnvironmentVariable("CODEX_HOME", earlier);
            }
        }

        private void Recheck(string plan)
        {
            _service.GetStatuses(recheck: true, plan);
            StandInComputer.WaitUntil(
                () => GetStatus(plan).isRefreshing == null,
                "the plan has been looked at"
            );
        }

        private int CountOfUsageReads =>
            File.ReadAllText(_computer.PathTo("agy-usage-reads")).Length;

        [Test]
        public void Google_QuotaIsReadAnew_OnlyAfterAnImage()
        {
            SetUpGoogle();
            _computer.Put("agy-quota-left", "0.8");
            var status = WaitForState(PlanId.Google, PlanState.Ready);
            Assert.That(status.account.email, Is.EqualTo("someone@example.com"));
            Assert.That(status.usage.Single().usedPercent, Is.EqualTo(20).Within(0.001));
            Assert.That(status.usage.Single().periodMinutes, Is.EqualTo(10080));

            Recheck(PlanId.Google);
            Recheck(PlanId.Google);
            Assert.That(CountOfUsageReads, Is.EqualTo(1));

            _computer.Put("agy-quota-left", "0.7");
            AssertImageIsMade(StartImage(PlanId.Google));
            Recheck(PlanId.Google);
            Assert.That(CountOfUsageReads, Is.EqualTo(2));
            Assert.That(
                GetStatus(PlanId.Google).usage.Single().usedPercent,
                Is.EqualTo(30).Within(0.001)
            );
        }

        [Test]
        public void Google_DoesNotKeepAQuota_ThatItBeganToReadBeforeAnImageWasMade()
        {
            SetUpGoogle();
            _computer.Put("agy-quota-left", "0.8");
            _computer.Put("agy-usage-waits");
            _service.GetStatuses();
            StandInComputer.WaitUntil(
                () => File.Exists(_computer.PathTo("agy-usage-reads")),
                "the quota is being read"
            );
            AssertImageIsMade(StartImage(PlanId.Google));
            _computer.Remove("agy-usage-waits");
            WaitForState(PlanId.Google, PlanState.Ready);

            _computer.Put("agy-quota-left", "0.7");
            Recheck(PlanId.Google);

            Assert.That(
                GetStatus(PlanId.Google).usage.Single().usedPercent,
                Is.EqualTo(30).Within(0.001)
            );
        }

        [TestCase(PlanId.Google, "ok")]
        [TestCase(PlanId.Google, "limit")]
        [TestCase(PlanId.Google, "never")]
        [TestCase(PlanId.ChatGpt, "ok")]
        [TestCase(PlanId.ChatGpt, "no-image")]
        [TestCase(PlanId.ChatGpt, "never")]
        public void NoPicturesStayOnTheDisk_HoweverItEnds(string plan, string behavior)
        {
            SetUpGoogle();
            SetUpChatGpt();
            _computer.Put("agy-behavior.json", $"{{\"image\":\"{behavior}\"}}");
            _computer.Put("codex-behavior.json", $"{{\"image\":\"{behavior}\"}}");

            var jobId = StartImage(plan, "a fox", StandInComputer.MakePngUrl());
            string picture = null;
            StandInComputer.WaitUntil(
                () =>
                {
                    picture = (string)(
                        plan == PlanId.Google
                            ? _computer.AgyCalls.FirstOrDefault()?.SelectToken("imagePaths[0]")
                            : _computer.CodexCalls.FirstOrDefault()?.SelectToken("images[0].path")
                    );
                    return picture != null;
                },
                "the program has the picture"
            );
            if (behavior == "never")
            {
                Assert.That(picture, Does.Exist, "setup");
                _service.CancelImage(jobId);
            }
            else
                Assert.That(
                    WaitForImage(jobId).state,
                    Is.EqualTo(behavior == "ok" ? PlanImageAnswer.Done : PlanImageAnswer.Failed)
                );

            StandInComputer.WaitUntil(
                () => !Directory.Exists(Path.GetDirectoryName(picture)),
                "the folder of the image is gone"
            );
        }

        [Test]
        public void EachPlanCanMakeAnImage_AtTheSameTime()
        {
            SetUpGoogle();
            SetUpChatGpt();
            _computer.Put("image-waits");
            var google = StartImage(PlanId.Google, "a hen");
            var chatGpt = StartImage(PlanId.ChatGpt, "a fox");
            JObject[] GetWorking() =>
                _computer
                    .Starts.Where(start => (string)start["command"] is "-p" or "app-server")
                    .Where(StandInComputer.IsRunning)
                    .ToArray();
            StandInComputer.WaitUntil(
                () => GetWorking().Length == 2 && _computer.CodexCalls.Any(),
                "both are at work"
            );

            _computer.Remove("image-waits");

            AssertImageIsMade(google);
            AssertImageIsMade(chatGpt);
            Assert.That((string)_computer.AgyCalls.Single()["prompt"], Is.EqualTo("a hen"));
            Assert.That((string)_computer.CodexCalls.Single()["prompt"], Is.EqualTo("a fox"));
        }

        [Test]
        public void ChatGpt_ThatEndsInTheMiddle_SaysSo()
        {
            SetUpChatGpt();
            _computer.Put("codex-behavior.json", "{\"image\":\"exits\"}");

            var failure = WaitForFailure(StartImage(PlanId.ChatGpt));

            Assert.That(failure.code, Is.EqualTo(PlanErrorCode.Failed));
            Assert.That(failure.message, Does.Contain("stopped before it answered"));
            Assert.That(failure.details, Does.Contain("panicked for [email]"));
            Assert.That(_computer.CodexCalls, Has.Length.EqualTo(1));
        }

        [Test]
        public void Google_ThatDoesNotObeyTheHook_IsStoppedAtTheSecondImage()
        {
            SetUpGoogle();
            _computer.Put("agy-behavior.json", "{\"image\":\"unheld\"}");

            var failure = WaitForFailure(StartImage(PlanId.Google));

            Assert.That(failure.code, Is.EqualTo(PlanErrorCode.NoImage));
            Assert.That(failure.details, Does.Contain("did not read the hooks.json"));
            Assert.That(_computer.Starts.Any(StandInComputer.IsRunning), Is.False);
        }

        // The second one is within our own limit, but each of its quotes takes two characters on the command line.
        [TestCase('x', 28001)]
        [TestCase('"', 20000)]
        public void Google_APromptThatIsTooLong_IsBadInput(char character, int length)
        {
            SetUpGoogle();

            var failure = WaitForFailure(StartImage(PlanId.Google, new string(character, length)));

            Assert.That(failure.code, Is.EqualTo(PlanErrorCode.BadInput));
            Assert.That(failure.message, Does.Contain("too long"));
            Assert.That(_computer.AgyCalls, Is.Empty);
        }

        [Test]
        public void NoProgramGetsApiKeys_ThatACompanyCouldBill()
        {
            var names = new[]
            {
                "OPENAI_API_KEY",
                "CODEX_API_KEY",
                "GEMINI_API_KEY",
                "GOOGLE_API_KEY",
                // This is no key of any company. It shows that the stand-ins do look.
                "BLOOM_TESTS_OTHER_KEY",
            };
            var earlier = names.ToDictionary(name => name, Environment.GetEnvironmentVariable);
            foreach (var name in names)
                Environment.SetEnvironmentVariable(name, "a-key");
            try
            {
                _computer.Put("installed-agy");
                _computer.Put("installed-codex");
                foreach (var plan in new[] { PlanId.Google, PlanId.ChatGpt })
                {
                    WaitForState(plan, PlanState.SignedOut);
                    _service.SignIn(plan);
                    WaitForState(plan, PlanState.Ready);
                    AssertImageIsMade(StartImage(plan));
                }
            }
            finally
            {
                foreach (var name in names)
                    Environment.SetEnvironmentVariable(name, earlier[name]);
            }
            Assert.That(
                _computer
                    .Starts.Select(start => $"{start["program"]} {start["command"]}")
                    .Distinct(),
                Is.EquivalentTo(
                    new[] { "agy login", "agy usage", "agy models", "agy -p", "codex app-server" }
                )
            );
            foreach (var start in _computer.Starts)
                Assert.That(
                    start["apiKeys"].Select(name => (string)name),
                    Is.EqualTo(new[] { "BLOOM_TESTS_OTHER_KEY" }),
                    $"{start["program"]} {start["command"]}"
                );
        }

        [Test]
        public void EmailsAndPrompts_AreNotInTheLog_NorEmailsInTheDetails()
        {
            SetUpGoogle();
            SetUpChatGpt();
            WaitForState(PlanId.Google, PlanState.Ready);
            WaitForState(PlanId.ChatGpt, PlanState.Ready);
            _computer.Put("agy-behavior.json", "{\"image\":\"limit\"}");
            _computer.Put("codex-behavior.json", "{\"image\":\"no-image\"}");
            Logger.Init();
            var logBefore = Logger.LogText.Length;

            var details = new[] { PlanId.Google, PlanId.ChatGpt }
                .Select(plan => WaitForFailure(StartImage(plan, "a secret fox")).details)
                .ToArray();

            Assert.That(details, Has.All.Not.Empty.And.All.Not.Contain("@example.com"));
            var log = Logger.LogText.Substring(logBefore);
            Assert.That(log, Does.Contain("AI image plans: google: image: limit-reached"));
            Logger.ShutDown();
            Assert.That(log, Does.Not.Contain("@example.com").And.Not.Contain("secret fox"));
        }
    }
}
