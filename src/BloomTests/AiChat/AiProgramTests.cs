using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom;
using Bloom.AiChat;
using Bloom.Properties;
using Bloom.ToPalaso;
using BloomTemp;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>Tests how Bloom finds out which accounts the AI programs have, and tells them which to use.</summary>
    [TestFixture]
    public class AiProgramTests
    {
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup() => _folder = new TemporaryFolder("AiProgramTests");

        [TearDown]
        public void TearDown() => _folder.Dispose();

        [Test]
        public void FindExe_InAnE2eRunWithStandIns_FindsOnlyThose()
        {
            var cmd = Path.Combine(Environment.SystemDirectory, "cmd.exe");
            var program = new ProgramAt(cmd);
            Environment.SetEnvironmentVariable(
                AiProgram.kFolderOfStandInsVariable,
                _folder.FolderPath
            );
            try
            {
                Assert.That(program.FindExe(), Is.EqualTo(cmd), "not an e2e run");
                Program.RunningE2eTests = true;
                Assert.That(program.FindExe(), Is.Null);
                var standIn = _folder.Combine("claude.exe");
                File.WriteAllText(standIn, "");
                Assert.That(program.FindExe(), Is.EqualTo(standIn));
            }
            finally
            {
                Program.RunningE2eTests = false;
                Environment.SetEnvironmentVariable(AiProgram.kFolderOfStandInsVariable, null);
            }
        }

        /// <summary>Claude Code, installed in a place that the test chooses.</summary>
        private class ProgramAt : ClaudeProgram
        {
            private readonly string _place;

            public ProgramAt(string place) => _place = place;

            protected override IEnumerable<string> GetPlaces() => new[] { _place };
        }

        [Test]
        public void ListAccountFolders_EnvironmentFirst_ThenTheUsualOne_ThenWhatThePersonChose()
        {
            var saved = _folder.FolderPath;
            Assert.That(
                AiProgram.ListAccountFolders(@"C:\env", @"C:\usual", saved),
                Is.EqualTo(new[] { @"C:\env", @"C:\usual", saved })
            );
            Assert.That(
                AiProgram.ListAccountFolders(null, @"C:\usual", null),
                Is.EqualTo(new[] { @"C:\usual" })
            );
            Assert.That(
                AiProgram.ListAccountFolders(@"C:\Usual\", @"C:\usual", @"C:\usual"),
                Has.Count.EqualTo(1),
                "the same folder"
            );
            Assert.That(
                AiProgram.ListAccountFolders("", @"C:\usual", _folder.Combine("gone")),
                Is.EqualTo(new[] { @"C:\usual" })
            );
        }

        [Test]
        public void LeaveOutRepeated_KeepsTheOneInUse_AndAllThatDiffer()
        {
            AiAccount Account(string id, string email, string plan = "plus") =>
                new AiAccount
                {
                    id = id,
                    email = email,
                    plan = plan,
                };
            string[] Keep(string inUse, params AiAccount[] accounts) =>
                AiProgram.LeaveOutRepeated(accounts, inUse).Select(a => a.id).ToArray();

            var a = Account("a", "ann@example.com");
            var sameAsA = Account("b", "Ann@Example.com");
            Assert.That(Keep("b", a, sameAsA), Is.EqualTo(new[] { "b" }));
            Assert.That(Keep("other", a, sameAsA), Is.EqualTo(new[] { "a" }));
            Assert.That(
                Keep("a", a, Account("b", "bob@example.com"), Account("c", a.email, "free")),
                Is.EqualTo(new[] { "a", "b", "c" })
            );
            Assert.That(
                Keep("a", Account("a", null), Account("b", null)),
                Is.EqualTo(new[] { "a", "b" }),
                "we do not know who they are"
            );
        }

        [TestCase(@"C:\other", @"C:\other")]
        // Then the program looks there by itself.
        [TestCase(@"C:\USUAL", null)]
        // The person has not chosen one.
        [TestCase(null, @"C:\env")]
        public void SetAccountFolder(string folder, string expected)
        {
            var environment = new Dictionary<string, string> { ["AI_HOME"] = @"C:\env" };
            AiProgram.SetAccountFolder(environment, "AI_HOME", @"C:\usual", folder);
            Assert.That(environment.GetValueOrDefault("AI_HOME"), Is.EqualTo(expected));
        }

        [Test]
        public void ChosenAccount_IsRememberedForEachProgram()
        {
            var original = Settings.Default.AiChatAccounts;
            try
            {
                Settings.Default.AiChatAccounts = "";
                var codex = AiProgram.Get("codex");
                var claude = AiProgram.Get("claude");
                Assert.That(codex.ChosenAccount, Is.EqualTo(codex.GetAccountFolders()[0]));

                codex.ChosenAccount = _folder.FolderPath;

                Assert.That(codex.ChosenAccount, Is.EqualTo(_folder.FolderPath));
                Assert.That(claude.ChosenAccount, Is.EqualTo(claude.GetAccountFolders()[0]));
                Assert.That(AiProgram.Get("gemini").ChosenAccount, Is.EqualTo(""));
            }
            finally
            {
                Settings.Default.AiChatAccounts = original;
            }
        }

        [Test]
        public void ChosenAccount_ItsFolderIsGone_IsNotAnotherAccount()
        {
            var original = Settings.Default.AiChatAccounts;
            try
            {
                var codex = AiProgram.Get("codex");
                codex.ChosenAccount = _folder.Combine("gone");
                Assert.That(codex.ChosenAccount, Is.Null);

                codex.ChosenAccount = codex.GetAccountFolders()[0].ToUpperInvariant();
                Assert.That(codex.ChosenAccount, Is.Not.Null, "Windows ignores the case");
            }
            finally
            {
                Settings.Default.AiChatAccounts = original;
            }
        }

        [Test]
        public void Claude_ReadStatus()
        {
            var account = ClaudeProgram.ReadStatus(
                "{\"loggedIn\":true,\"email\":\"ann@example.com\",\"subscriptionType\":\"team\"}",
                "a"
            );
            Assert.That(
                (account.id, account.email, account.plan),
                Is.EqualTo(("a", "ann@example.com", "team"))
            );
            Assert.That(
                ClaudeProgram.ReadStatus("Logged in", "a").email,
                Is.Null,
                "an old version"
            );
        }

        [TestCase(
            "{account:{type:'chatgpt',email:'ann@example.com',planType:'free'},requiresOpenaiAuth:true}",
            "ann@example.com free"
        )]
        [TestCase("{account:{type:'apiKey'},requiresOpenaiAuth:true}", " ")]
        [TestCase("{account:null,requiresOpenaiAuth:false}", " ")]
        [TestCase("{account:null,requiresOpenaiAuth:true}", null)]
        public void Codex_ReadAccount(string result, string expected)
        {
            var account = CodexProgram.ReadAccount(JObject.Parse(result), "a");
            Assert.That(
                account == null ? null : $"{account.email} {account.plan}",
                Is.EqualTo(expected)
            );
        }

        [TestCase("gemini-helium-high", true)]
        [TestCase("gemini-4-hydrogen-high", false)]
        public void Gemini_ReadAccount_TellsWhetherItHasAGoodModel(string modelId, bool expected)
        {
            var account = new GeminiProgram().ReadAccount(
                "",
                JObject.Parse($"{{models:{{availableModels:[{{modelId:'{modelId}'}}]}}}}")
            );
            Assert.That(account.offersGoodModel, Is.EqualTo(expected));
        }

        [TestCase("auto", false)]
        [TestCase("accept-edits", true)]
        public void Gemini_ReadAccount(string mode, bool asksBeforeEachStep)
        {
            var account = new GeminiProgram().ReadAccount(
                "Signed in as ann@example.com (Google OAuth).",
                JObject.Parse(
                    $"{{modes:{{availableModes:[{{id:'default'}},{{id:'{mode}'}}]}},"
                        + "_meta:{antigravity:{tier:{id:'free-tier'}}}}"
                )
            );
            Assert.That(
                (account.id, account.email, account.plan, account.AsksBeforeEachStep),
                Is.EqualTo(("", "ann@example.com", "free", asksBeforeEachStep))
            );
        }

        [TestCase("codex", "gpt-6-luna gpt-5.6-luna", false)]
        [TestCase("codex", "gpt-6-luna gpt-6-sol", true)]
        [TestCase("codex", "", true)]
        // What is weak for one maker says nothing about another's models.
        [TestCase("gemini", "gpt-6-luna", true)]
        [TestCase("gemini", "gemini-helium-low gemini-4-hydrogen-low", true)]
        [TestCase("gemini", "gemini-4-hydrogen-high gemini-4-hydrogen-low", false)]
        [TestCase("claude", "haiku", false)]
        public void HasGoodModel(string program, string models, bool expected)
        {
            Assert.That(
                AiProgram
                    .Get(program)
                    .HasGoodModel(models.Split(' ', StringSplitOptions.RemoveEmptyEntries)),
                Is.EqualTo(expected)
            );
        }

        private class CodexForTest : CodexProgram
        {
            public string Exe;
            public string Folder;

            protected override IEnumerable<string> GetPlaces() => new[] { Exe };

            public override IReadOnlyList<string> GetAccountFolders() => new[] { Folder };
        }

        [TestCase("{ result: { data: [{ id: 'gpt-6-luna' }] } }", false)]
        [TestCase("{ result: { data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6-sol' }] } }", true)]
        // We could not find out, so the person can try.
        [TestCase("{ error: { code: 1, message: 'offline' } }", true)]
        public async Task Codex_Describe_TellsWhetherTheAccountHasAGoodModel(
            string answer,
            bool expected
        )
        {
            var codex = new CodexForTest
            {
                Folder = _folder.FolderPath,
                Exe = MakeProgram(
                    @"(m) => write({ id: m.id, ...(m.method === ""model/list"" ? ANSWER
                        : { result: { account: { email: ""ann@example.com"" } } }) })".Replace(
                        "ANSWER",
                        answer
                    )
                ),
            };
            var account = (await codex.Describe()).accounts.Single();
            Assert.That(account.email, Is.EqualTo("ann@example.com"));
            Assert.That(account.offersGoodModel, Is.EqualTo(expected));
        }

        [Test]
        public async Task Describe_ProgramThatDoesNotAnswer_IsNotTakenForSignedOut()
        {
            var codex = new CodexForTest
            {
                Folder = _folder.FolderPath,
                // It answers only the first request, which every conversation begins with.
                Exe = MakeProgram(
                    @"(m) => m.method === ""initialize"" && write({ id: m.id, result: {} })"
                ),
                TimeToDescribe = TimeSpan.FromSeconds(2),
            };
            var info = await codex.Describe();
            Assert.That(info.accounts, Is.Empty);
            Assert.That(info.whyUnknown, Is.EqualTo("didNotAnswer"));

            codex.Exe = MakeProgram(@"(m) => write({ id: m.id, result: { account: null } })");
            codex.TimeToDescribe = TimeSpan.FromMinutes(2);
            info = await codex.Describe();
            Assert.That(info.accounts, Is.Empty, "it said that nobody is signed in");
            Assert.That(info.whyUnknown, Is.Null);
        }

        [Test]
        public void Codex_CanHideFiles_RemembersOnlyARealAnswer()
        {
            var codex = new CodexForTest { Folder = _folder.FolderPath };
            // It notes that its script started, and then does not end by itself, not even when nothing can write to it.
            // Like Codex's sandbox command, it reads nothing: CanHideFiles leaves it the test run's own input, which may
            // hold lines (the nightly's does).
            var marker = _folder.Combine("started.txt");
            codex.Exe = MakeProgramFromScript(
                _folder,
                $@"(await import(""node:fs"")).writeFileSync({JsonConvert.SerializeObject(marker)}, """");
setInterval(() => {{}}, 1000);"
            );
            codex.TimeToTryHiding = TimeSpan.FromSeconds(1);
            var timer = Stopwatch.StartNew();
            var canHide = codex.CanHideFiles("");
            timer.Stop();
            // CanHideFiles remembers an answer that came before the time ran out, so the checks below would fail
            // without saying why the stand-in ended.
            if (timer.Elapsed < codex.TimeToTryHiding)
                Assert.Fail(DescribeEarlyEnd(codex, timer.Elapsed, marker));
            Assert.That(canHide, Is.False, "it did not end");

            codex.TimeToTryHiding = TimeSpan.FromMinutes(2);
            MakeProgramFromScript(_folder, "process.exit(7);");
            Assert.That(codex.CanHideFiles(""), Is.True);

            MakeProgramFromScript(_folder, "process.exit(1);");
            Assert.That(codex.CanHideFiles(""), Is.True, "it is not asked again");
        }

        /// <summary>
        /// Say why a stand-in that should not end by itself answered CanHideFiles before its time ran out: how soon it
        /// answered, whether its script started, and what the stand-in does when it is run directly once more, with the
        /// same arguments and account that CanHideFiles gives it.
        /// </summary>
        private static string DescribeEarlyEnd(CodexForTest codex, TimeSpan elapsed, string marker)
        {
            var scriptStarted = File.Exists(marker);
            File.Delete(marker);
            // The command and account are those that CodexProgram.CanHideFiles gives the program: keep them in step.
            var start = ProcessExtra.GetHiddenStartInfo(codex.Exe);
            foreach (
                var argument in CodexProgram
                    .MakeArguments(CodexProgram.GetPermissions(Path.GetTempPath()))
                    .Prepend("sandbox")
                    .Concat(new[] { "cmd.exe", "/d", "/c", "exit 7" })
            )
                start.ArgumentList.Add(argument);
            codex.UseAccount(start.Environment, "");
            string again;
            try
            {
                using var timeout = new CancellationTokenSource(codex.TimeToTryHiding);
                var (exitCode, output, errors) = ProcessExtra
                    .RunHidden(start, timeout.Token)
                    .GetAwaiter()
                    .GetResult();
                again =
                    $"it ended with exit code {exitCode}, its script {(File.Exists(marker) ? "started" : "did not start")}, "
                    + $"and it printed \"{output.Trim()}\" and the errors \"{errors.Trim()}\"";
            }
            catch (OperationCanceledException)
            {
                again =
                    $"it did not end within {codex.TimeToTryHiding.TotalSeconds} s, as it should, and its script "
                    + (File.Exists(marker) ? "started" : "did not start");
            }
            return $"CanHideFiles answered after {elapsed.TotalMilliseconds:0} ms, before its time of "
                + $"{codex.TimeToTryHiding.TotalMilliseconds:0} ms ran out, so the stand-in ended by itself; "
                + $"its script {(scriptStarted ? "had" : "had not")} started. Run directly once more, {again}.";
        }

        [TestCase("claude", "projects/C--books/{0}.jsonl")]
        [TestCase("codex", "sessions/2026/12/25/rollout-2026-12-25T09-46-43-{0}.jsonl")]
        public void HasConversation_OnlyWhileTheProgramHasItsFile(string program, string file)
        {
            const string kId = "0f663c75-1135-45aa-a02f-88010eb3780d";
            bool HasConversation() =>
                AiProgram.Get(program).HasConversation(_folder.FolderPath, kId);
            Assert.That(HasConversation(), Is.False);
            var path = _folder.Combine(string.Format(file, kId));
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            Assert.That(HasConversation(), Is.False);
            File.WriteAllText(path, "{}");
            Assert.That(HasConversation(), Is.True);
        }

        /// <summary>
        /// Make a stand-in for an AI program, which answers each request with what the JavaScript function
        /// <paramref name="reply"/> writes for it, and return its path.
        /// </summary>
        private string MakeProgram(string reply) => MakeProgram(_folder, reply);

        /// <inheritdoc cref="MakeProgram(string)"/>
        internal static string MakeProgram(TemporaryFolder folder, string reply) =>
            MakeProgramFromScript(
                folder,
                $@"import readline from ""node:readline"";
const write = (m) => console.log(JSON.stringify(m));
const reply = {reply};
readline.createInterface({{ input: process.stdin }}).on(""line"", (line) => reply(JSON.parse(line)));"
            );

        /// <summary>
        /// Make a stand-in for an AI program that runs the JavaScript module <paramref name="script"/>, and return its path.
        /// </summary>
        private static string MakeProgramFromScript(TemporaryFolder folder, string script)
        {
            var scriptPath = folder.Combine("program.mjs");
            File.WriteAllText(scriptPath, script);
            var exe = folder.Combine("program.cmd");
            File.WriteAllText(exe, $"@\"{AssistantSkills.NodePath ?? "node"}\" \"{scriptPath}\"");
            return exe;
        }

        [TestCase(true)]
        [TestCase(false)]
        public async Task Codex_SignIn_OpensItsPage_AndNoticesHowItEnds(bool success)
        {
            var exe = MakeProgram(
                @"(m) => {
                    if (m.method === ""initialize"") write({ id: m.id, result: {} });
                    if (m.method === ""account/login/start"") {
                        write({ id: m.id, result: { authUrl: ""https://example.com/sign-in"" } });
                        write({ method: ""account/login/completed"", params: { success: SUCCESS } });
                    }
                }".Replace("SUCCESS", success ? "true" : "false")
            );
            var opened = new List<string>();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
            var result = await new CodexProgram().SignIn(
                exe,
                _folder.FolderPath,
                opened.Add,
                timeout.Token
            );
            Assert.That(result, Is.EqualTo(success));
            Assert.That(opened, Is.EqualTo(new[] { "https://example.com/sign-in" }));
        }

        [Test]
        public void Codex_SignIn_ProgramEnds_Throws()
        {
            var exe = MakeProgram("() => process.exit(1)");
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
            Assert.ThrowsAsync<ApplicationException>(() =>
                new CodexProgram().SignIn(
                    exe,
                    _folder.FolderPath,
                    _ => Assert.Fail("There is no page to open"),
                    timeout.Token
                )
            );
        }

        private class GeminiForTest : GeminiProgram
        {
            public string Place;
            protected override string UsualPlace => Place;
        }

        [Test]
        public void Gemini_WriteSettings_NamesTheFolderOfTheSkills()
        {
            GeminiProgram.WriteSettings(_folder.FolderPath, new[] { "read_file(x)" });

            var skills = JObject.Parse(
                File.ReadAllText(Path.Combine(_folder.FolderPath, "config", "skills.json"))
            );
            var folder = (string)skills["entries"].Single()["path"];
            Assert.That(
                Directory.GetDirectories(folder).Select(d => Path.Combine(d, "SKILL.md")),
                Is.Not.Empty.And.All.Exist
            );
        }

        [Test]
        public async Task Gemini_AskForUsage_StartsTheProgramOnlyWhenSomeTimeHasPassed()
        {
            var gemini = new GeminiForTest
            {
                Place = MakeProgram(
                    @"process.stdout.write(JSON.stringify({ run: process.pid }), () => process.exit())"
                ),
            };
            var first = await gemini.AskForUsage();
            Assert.That(first["run"], Is.Not.Null, "sanity check");
            Assert.That(await gemini.AskForUsage(), Is.SameAs(first));
            Assert.That(await gemini.AskForUsage(mustBeNew: true), Is.Not.SameAs(first));
            first = await gemini.AskForUsage();
            gemini.TimeBetweenUsage = TimeSpan.Zero;
            Assert.That(await gemini.AskForUsage(), Is.Not.SameAs(first));
        }

        [TestCase("{ result: {} }", true)]
        [TestCase("{ error: { code: -32000, message: 'no' } }", false)]
        public async Task Gemini_SignIn_WaitsForItsAnswer(string answer, bool success)
        {
            var exe = MakeProgram(
                @"(m) => write(m.method === ""authenticate"" && m.params.methodId === ""oauth-personal""
                    ? { id: m.id, ...ANSWER } : { id: m.id, result: {} })".Replace("ANSWER", answer)
            );
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
            var signIn = new GeminiProgram().SignIn(exe, "", _ => { }, timeout.Token);
            if (success)
                Assert.That(await signIn, Is.True);
            else
                Assert.ThrowsAsync<JsonRpcException>(() => signIn);
        }
    }
}
