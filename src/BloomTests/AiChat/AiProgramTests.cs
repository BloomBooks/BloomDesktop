using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom;
using Bloom.AiChat;
using Bloom.Properties;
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
            Assert.That(codex.CanHideFiles(""), Is.False, "it did not end");

            codex.TimeToTryHiding = TimeSpan.FromMinutes(2);
            MakeProgram("process.exit(7)");
            Assert.That(codex.CanHideFiles(""), Is.True);

            MakeProgram("process.exit(1)");
            Assert.That(codex.CanHideFiles(""), Is.True, "it is not asked again");
        }

        [Test]
        public void Gemini_DeleteOldConversations_LeavesRecentOnesAndEverythingElse()
        {
            const string kOld = "0f663c75-1135-45aa-a02f-88010eb3780d";
            const string kRecent = "2f672567-c81b-41b2-9c2b-e7b26615ef8f";
            const string kStillUsed = "8e39c1da-20e6-403b-9156-44c9b6807376";
            var root = _folder.Combine("antigravity-cli");
            var longAgo = DateTime.UtcNow.AddDays(-31);
            string Make(string path, bool isOld)
            {
                path = Path.Combine(root, path);
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(path, "x");
                if (isOld)
                    File.SetLastWriteTimeUtc(path, longAgo);
                return path;
            }
            void MakeConversation(string id, bool isOld)
            {
                Make($"conversations/{id}.db", isOld);
                Make($"annotations/{id}.pbtxt", isOld);
                Make($"brain/{id}/.user_uploaded/picture.png", isOld);
                if (isOld)
                    Directory.SetLastWriteTimeUtc(Path.Combine(root, "brain", id), longAgo);
            }
            MakeConversation(kOld, true);
            Make($"conversations/{kOld}.db-wal", true);
            MakeConversation(kRecent, false);
            // Its database is old, but not what is not in the database yet.
            MakeConversation(kStillUsed, true);
            Make($"conversations/{kStillUsed}.db-wal", false);
            // Old, but no conversations.
            Make("settings.json", true);
            Make("conversation_summaries.db", true);
            Make("conversations/notes.txt", true);
            Make($"implicit/{kOld}.pb", true);

            GeminiProgram.DeleteOldConversations(_folder.FolderPath, TimeSpan.FromDays(30));

            Assert.That(
                Directory
                    .EnumerateFiles(root, "*", SearchOption.AllDirectories)
                    .Select(path => Path.GetRelativePath(root, path).Replace('\\', '/')),
                Is.EquivalentTo(
                    new[] { kRecent, kStillUsed }
                        .SelectMany(id =>
                            new[]
                            {
                                $"conversations/{id}.db",
                                $"annotations/{id}.pbtxt",
                                $"brain/{id}/.user_uploaded/picture.png",
                            }
                        )
                        .Concat(
                            new[]
                            {
                                $"conversations/{kStillUsed}.db-wal",
                                "settings.json",
                                "conversation_summaries.db",
                                "conversations/notes.txt",
                                $"implicit/{kOld}.pb",
                            }
                        )
                )
            );
            Assert.That(
                Directory.Exists(Path.Combine(root, "brain", kOld)),
                Is.False,
                "the folder too"
            );
        }

        [Test]
        public void Gemini_DeleteOldConversations_NobodyHasUsedGemini_DoesNothing() =>
            Assert.That(
                () =>
                    GeminiProgram.DeleteOldConversations(
                        _folder.Combine("none"),
                        TimeSpan.FromDays(30)
                    ),
                Throws.Nothing
            );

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
            File.WriteAllText(exe, $"@\"{ConnectMyAi.NodePath}\" \"{script}\"");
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
