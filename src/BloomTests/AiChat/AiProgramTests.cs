using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom;
using Bloom.AiChat;
using Bloom.Properties;
using Bloom.ToPalaso;
using BloomTemp;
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
            // It does not end by itself, not even when nothing can write to it.
            codex.Exe = MakeProgram("setInterval(() => {}, 1000)");
            codex.TimeToTryHiding = TimeSpan.FromSeconds(1);
            var diag =
                $"FindExe={codex.FindExe()} Exe={codex.Exe} e2e={Program.RunningE2eTests} standIns={Environment.GetEnvironmentVariable(AiProgram.kFolderOfStandInsVariable)} NodePath={AssistantSkills.NodePath} cwd={Environment.CurrentDirectory} PATHnode={string.Join(";", (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';').Where(p => File.Exists(Path.Combine(p, "node.exe"))))} ComSpec={Environment.GetEnvironmentVariable("ComSpec")} NoDefCwd={Environment.GetEnvironmentVariable("NoDefaultCurrentDirectoryInExePath")}";
            var watch = System.Diagnostics.Stopwatch.StartNew();
            var first = codex.CanHideFiles("");
            diag += $" first={first} after {watch.ElapsedMilliseconds} ms";
            {
                var start = ProcessExtra.GetHiddenStartInfo(codex.Exe);
                foreach (var a in new[] { "sandbox", "cmd.exe", "/d", "/c", "exit 7" })
                    start.ArgumentList.Add(a);
                var w2 = System.Diagnostics.Stopwatch.StartNew();
                try
                {
                    using var t = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                    var (code, o, e) = ProcessExtra
                        .RunHidden(start, t.Token)
                        .GetAwaiter()
                        .GetResult();
                    diag +=
                        $" direct: exit={code} after {w2.ElapsedMilliseconds} ms out=<{o}> err=<{e}>";
                }
                catch (Exception ex)
                {
                    diag += $" direct: {ex.GetType().Name} after {w2.ElapsedMilliseconds} ms";
                }
            }
            Assert.That(first, Is.False, "it did not end " + diag);

            codex.TimeToTryHiding = TimeSpan.FromMinutes(2);
            MakeProgram("process.exit(7)");
            Assert.That(codex.CanHideFiles(""), Is.True, diag);

            MakeProgram("process.exit(1)");
            Assert.That(codex.CanHideFiles(""), Is.True, "it is not asked again");
        }

        [Test]
        public void ProbeHiding_TemporaryDiagnostic()
        {
            var report = new System.Text.StringBuilder();
            report.AppendLine("NodePath=" + (AssistantSkills.NodePath ?? "<null>"));
            foreach (
                var (body, wait, closeInput) in new[]
                {
                    ("setInterval(() => {}, 1000)", 2, false),
                    ("process.exit(7)", 30, false),
                    ("setInterval(() => {}, 1000)", 2, true),
                    ("process.exit(7)", 30, true),
                }
            )
            {
                var exe = MakeProgram(body);
                report.AppendLine("cmd file: " + File.ReadAllText(exe));
                var start = ProcessExtra.GetHiddenStartInfo(exe);
                start.RedirectStandardInput = closeInput;
                foreach (
                    var argument in CodexProgram
                        .MakeArguments(CodexProgram.GetPermissions(Path.GetTempPath()))
                        .Prepend("sandbox")
                        .Concat(new[] { "cmd.exe", "/d", "/c", "exit 7" })
                )
                    start.ArgumentList.Add(argument);
                var watch = System.Diagnostics.Stopwatch.StartNew();
                try
                {
                    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(wait));
                    var (exitCode, output, errors) = ProcessExtra
                        .RunHidden(start, timeout.Token, closeInput)
                        .GetAwaiter()
                        .GetResult();
                    report.AppendLine(
                        $"[{body}, closeInput={closeInput}] exit={exitCode} after {watch.ElapsedMilliseconds} ms; out=<{output}> err=<{errors}>"
                    );
                }
                catch (Exception e)
                {
                    report.AppendLine(
                        $"[{body}, closeInput={closeInput}] {e.GetType().Name} after {watch.ElapsedMilliseconds} ms: {e.Message}"
                    );
                }
            }
            report.AppendLine(
                "args: "
                    + string.Join(
                        " | ",
                        CodexProgram.MakeArguments(CodexProgram.GetPermissions(Path.GetTempPath()))
                    )
            );
            Assert.Fail(report.ToString());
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
        internal static string MakeProgram(TemporaryFolder folder, string reply)
        {
            var script = folder.Combine("program.mjs");
            File.WriteAllText(
                script,
                $@"import readline from ""node:readline"";
const write = (m) => console.log(JSON.stringify(m));
const reply = {reply};
readline.createInterface({{ input: process.stdin }}).on(""line"", (line) => reply(JSON.parse(line)));"
            );
            var exe = folder.Combine("program.cmd");
            File.WriteAllText(exe, $"@\"{AssistantSkills.NodePath ?? "node"}\" \"{script}\"");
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
