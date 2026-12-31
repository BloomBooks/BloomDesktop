using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom;
using Bloom.AiChat;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.ExternalPrograms;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.TeamCollection;
using Bloom.Utils;
using Bloom.WebLibraryIntegration;
using Bloom.Workspace;
using BloomTemp;
using Moq;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests what the chat does with what an assistant tells it, and with the sidebar's requests. The
    /// assistant only notes what it is asked to do.
    /// </summary>
    [TestFixture]
    public class AiChatApiTests
    {
        private BloomWebSocketServer _webSocketServer;
        private BloomApiHandler _handler;
        private AiChatApi _api;
        private FakeAssistant _assistant;
        private BookLocks _bookLocks;
        private BookSelection _bookSelection;
        private WorkspaceTabSelection _tabSelection;
        private SelectedTabChangedEvent _tabChanged;

        // The analytics events, in place of sending them.
        private List<(string name, Dictionary<string, string> properties)> _events;

        // The ids of conversations for which Bloom was told to make no more pictures.
        private readonly List<string> _picturesStoppedFor = new List<string>();

        // The conversations that would go to the developers if the person has turned that on.
        private List<EndedConversation> _sent;

        private class FakeAssistant : AiAssistant
        {
            public readonly List<string> Asked = new List<string>();

            public FakeAssistant(string program = "claude")
                : base(AiProgram.Get(program), null) { }

            public volatile bool HasStarted;

            protected override void OnStarted(string collectionFolder, string workFolder) =>
                HasStarted = true;

            public void HasPlan(string plan) => Plan = plan;

            public override string FindSessionFile() =>
                Program.Id == "claude"
                    ? AiTranscript.FindClaudeSessionFile(SessionId, Account)
                    : null;

            protected override IEnumerable<string> GetArguments(string workFolder) => new string[0];

            public override void Send(string text, IReadOnlyList<string> imagePaths) =>
                Asked.Add("send " + text);

            public override void Interrupt() => Asked.Add("interrupt");

            // What the questions about usage are, which the chat does not wait for.
            public readonly List<int> UsageQuestions = new List<int>();

            public override void AskForUsage(int question = 0)
            {
                if (question == 0)
                    Asked.Add("usage");
                else
                    UsageQuestions.Add(question);
            }

            public override void AnswerPermission(string permissionId, bool allow) =>
                Asked.Add($"answer {permissionId} {allow}");

            protected override void HandleOutput(JObject line) { }
        }

        // Stands for the program of any AI.
        private static readonly string kSomeExe = Path.Combine(
            Environment.SystemDirectory,
            "cmd.exe"
        );

        private string _featuresBefore;
        private string _workFoldersBefore;
        private TemporaryFolder _workFolders;
        private string _pageFoldersBefore;
        private TemporaryFolder _pageFolders;
        private string _assistantBefore;
        private AssistantPrograms _helperPrograms;

        [SetUp]
        public void Setup()
        {
            _workFoldersBefore = AiChatApi.WorkFolders;
            _pageFoldersBefore = AiChatApi.TranscriptPageFolders;
            _workFolders = new TemporaryFolder("AiChatApiTests_WorkFolders");
            AiChatApi.WorkFolders = _workFolders.FolderPath;
            _pageFolders = new TemporaryFolder("AiChatApiTests_PageFolders");
            AiChatApi.TranscriptPageFolders = _pageFolders.FolderPath;
            _featuresBefore = Settings.Default.EnabledExperimentalFeatures;
            TurnOn(true);
            _assistantBefore = Settings.Default.AiChatAssistant;
            Settings.Default.AiChatAssistant = "claude";
            _helperPrograms = new AssistantPrograms
            {
                Files = new[] { "node/node.exe", "git/git.exe" },
                FolderName = "helper programs",
                ParentFolder = _workFolders.FolderPath,
            };
            PutHelperProgramsInPlace();
            _webSocketServer = new BloomWebSocketServer();
            _bookSelection = new BookSelection();
            _handler = new BloomApiHandler(_bookSelection);
            _assistant = new FakeAssistant();
            _events = new List<(string name, Dictionary<string, string> properties)>();
            _sent = new List<EndedConversation>();
            UseCollection(null);
        }

        /// <summary>
        /// Make the API anew, for a collection that is a Team Collection if tcManager says so.
        /// </summary>
        private void UseCollection(
            TeamCollectionManager tcManager,
            SubscriptionTier tier = SubscriptionTier.Basic,
            string settingsFilePath = null
        )
        {
            _api?.Dispose();
            _bookLocks?.Dispose();
            _bookLocks = new BookLocks();
            _handler.ClearEndpointHandlers();
            _tabSelection = new WorkspaceTabSelection();
            _tabChanged = new SelectedTabChangedEvent();
            var collectionModel = new CollectionModel(
                null,
                null,
                null,
                null,
                null,
                null,
                new CreateFromSourceBookCommand(),
                null,
                null,
                null,
                tcManager,
                null,
                null,
                null
            );
            _api = new AiChatApi(
                new CollectionSettings
                {
                    Subscription = Subscription.CreateTempSubscriptionForTier(tier),
                    SettingsFilePath = settingsFilePath,
                },
                collectionModel,
                null,
                new BloomUIState(_tabSelection, new PageSelection(), _bookSelection),
                _webSocketServer,
                _bookLocks,
                null,
                null,
                null,
                _bookSelection,
                _tabChanged
            )
            {
                AssistantForTests = _assistant,
                HelperPrograms = _helperPrograms,
                FindExe = program => kSomeExe,
                Track = (name, properties) => _events.Add((name, properties)),
                SaveOpenPage = () => true,
                StopPictures = chatId => _picturesStoppedFor.Add(chatId),
                SendTranscript = conversation => _sent.Add(conversation),
                GetBookTitle = id => "The " + id,
            };
            _api.RegisterWithApiHandler(_handler);
        }

        [TearDown]
        public void TearDown()
        {
            _api.Dispose();
            _bookLocks.Dispose();
            _webSocketServer.Dispose();
            FeatureStatus.AssistantMayCorrectBooks = false;
            AiChatApi.WorkFolders = _workFoldersBefore;
            _workFolders.Dispose();
            AiChatApi.TranscriptPageFolders = _pageFoldersBefore;
            _pageFolders.Dispose();
            Settings.Default.EnabledExperimentalFeatures = _featuresBefore;
            Settings.Default.AiChatAssistant = _assistantBefore;
            Settings.Default.Save();
        }

        private void PutHelperProgramsInPlace()
        {
            AssistantProgramsTests.MakePrograms(_helperPrograms);
        }

        /// <summary>Whether Bloom says that there are the helper programs, an AI, and all that a chat needs.</summary>
        private async Task<string> GetReadiness()
        {
            var readiness = (await GetConversation())["readiness"];
            return $"{readiness["hasHelperPrograms"]} {readiness["hasAi"]} {readiness["isSetUp"]}";
        }

        [Test]
        public async Task Readiness_IsWhatIsOnThisComputerAtThatMoment()
        {
            Assert.That(await GetReadiness(), Is.EqualTo("True True True"));

            Settings.Default.AiChatAssistant = "";
            Assert.That(await GetReadiness(), Is.EqualTo("True False False"));
            Settings.Default.AiChatAssistant = "claude";

            _api.FindExe = program => program.Id == "claude" ? null : kSomeExe;
            Assert.That(await GetReadiness(), Is.EqualTo("True False False"));
            _api.FindExe = program => kSomeExe;

            foreach (var file in new[] { "git/git.exe", "node/node.exe" })
            {
                File.Delete(Path.Combine(_helperPrograms.Folder, file));
                Assert.That(await GetReadiness(), Is.EqualTo("False True False"), file);
                PutHelperProgramsInPlace();
                Assert.That(await GetReadiness(), Is.EqualTo("True True True"), file);
            }
        }

        [Test]
        public Task Readiness_FolderOfTheChosenAccountIsGone_HasNoAi() =>
            WithoutTheChosenAccount(async () =>
                Assert.That(await GetReadiness(), Is.EqualTo("True False False"))
            );

        [TestCase(true)]
        [TestCase(false)]
        public async Task Send_NotSetUp_IsRefused_AndTheSidebarHearsWhatIsMissing(
            bool programsAreMissing
        )
        {
            LetProgramStart();
            _assistant.Asked.Clear();
            if (programsAreMissing)
                Directory.Delete(_helperPrograms.Folder, true);
            else
                _api.FindExe = program => null;
            var got = CatchWhatTheSidebarGets();

            Assert.That(await Ask("Hello"), Is.EqualTo("false"));

            var (eventId, data) = got.Single();
            Assert.That(eventId, Is.EqualTo("readiness"));
            Assert.That((bool)data["isSetUp"], Is.False);
            Assert.That((bool)data["hasHelperPrograms"], Is.EqualTo(!programsAreMissing));
            Assert.That(_assistant.Asked, Is.Empty);
            Assert.That(await GetMessages(), Is.Empty);
        }

        [Test]
        public Task Choose_WithoutTheHelperPrograms_StartsTheAiOnlyWhenTheyAreHere() =>
            WithSavedChats(async collection =>
            {
                Directory.Delete(_helperPrograms.Folder, true);
                await Post("choose", new { assistant = "gemini", account = "" });

                var conversation = await GetConversation();
                Assert.That((string)conversation["assistant"], Is.EqualTo("gemini"));
                Assert.That((string)conversation["status"], Is.EqualTo("off"));
                Assert.That(await GetReadiness(), Is.EqualTo("False True False"));
                var chosen = _assistant;

                PutHelperProgramsInPlace();
                await Post("openChat", new { });

                Assert.That(chosen.HasStarted, Is.False);
                Assert.That(_assistant, Is.Not.SameAs(chosen));
                Assert.That(_assistant.Program.Id, Is.EqualTo("gemini"));
                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("starting"));
            });

        [Test]
        public void HelperProgramsChange_TheSidebarHearsIt()
        {
            var got = CatchWhatTheSidebarGets();
            _api.HandleSetupChanged(
                AiSetup.kHelperPrograms,
                new AiSetupState { step = "installing", progress = 0.5 }
            );
            Assert.That(got.Single().eventId, Is.EqualTo("readiness"));
        }

        private static void TurnOn(bool isOn) =>
            ExperimentalFeatures.SetValue(ExperimentalFeatures.kAssistant, isOn);

        [TestCase("conversation", HttpMethods.Get)]
        [TestCase("assistants", HttpMethods.Get)]
        [TestCase("opened", HttpMethods.Post)]
        [TestCase("start", HttpMethods.Post)]
        [TestCase("send", HttpMethods.Post)]
        public async Task TurnedOff_RefusesEverythingAndDoesNothing(string name, HttpMethods method)
        {
            TurnOn(false);
            UseCollection(null, SubscriptionTier.Pro);
            _api.Describe = program => throw new ApplicationException("looked for an AI");

            var request = await Send(name, method);

            Assert.That(request.StatusCode, Is.EqualTo(403));
            Assert.That(_events, Is.Empty);
            Assert.That(_assistant.Asked, Is.Empty);
        }

        [TestCase(true, 1)]
        [TestCase(false, 0)]
        public async Task TurnedOffDuringARequest_TellsAnalyticsNothing(
            bool isOn,
            int expectedEvents
        )
        {
            await AskForSomething();

            TurnOn(isOn);
            _api.Dispose();

            Assert.That(_events.Count, Is.EqualTo(expectedEvents));
        }

        [TestCase(true, true, true)]
        [TestCase(true, false, false)]
        [TestCase(false, true, false)]
        public void ChatsGoToTheDevelopers_OnlyWhileTheAssistantIsOnToo(
            bool isOn,
            bool sendChats,
            bool expected
        )
        {
            var before = Settings.Default.SendAiTranscripts;
            try
            {
                Settings.Default.SendAiTranscripts = sendChats;
                TurnOn(isOn);
                Assert.That(AiTranscriptSender.Default.IsWanted, Is.EqualTo(expected));
            }
            finally
            {
                Settings.Default.SendAiTranscripts = before;
                Settings.Default.Save();
            }
        }

        private async Task<PretendRequestInfo> Send(
            string name,
            HttpMethods method,
            Dictionary<string, string> headers = null
        )
        {
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiChat/" + name,
                method,
                headers: headers
            );
            await _handler.ProcessRequestAsync(request, "api/aiChat/" + name.Split('?')[0]);
            return request;
        }

        private async Task<string> Request(string name, HttpMethods method) =>
            (await Send(name, method)).ReplyContents;

        private async Task<JArray> GetMessages() =>
            (JArray)JObject.Parse(await Request("conversation", HttpMethods.Get))["messages"];

        [Test]
        public async Task OnText_SameIdAgain_ReplacesTheMessage()
        {
            _api.OnText(_assistant, "a", "Hel");
            _api.OnText(_assistant, "a", "Hello");
            _api.OnText(_assistant, "b", "Bye");

            Assert.That(
                (await GetMessages()).Select(m => (string)m["text"]),
                Is.EqualTo(new[] { "Hello", "Bye" })
            );
        }

        [Test]
        public async Task CallsFromTheAssistantOfAnEarlierConversation_AreIgnored()
        {
            using var earlier = new FakeAssistant();
            _api.OnText(earlier, "a", "late words");
            _api.OnPermissionNeeded(earlier, "p", "late question", "");
            _api.OnUsage(earlier, new List<AiUsageLimit> { new AiUsageLimit() });
            _api.OnExited(earlier, "late problem");

            var conversation = JObject.Parse(await Request("conversation", HttpMethods.Get));
            Assert.That(conversation["messages"], Is.Empty);
            Assert.That(conversation["usage"], Is.Empty);

            _api.EndChat(_assistant, "a problem of now", kNoSnapshots, kNoBooks);
            Assert.That((string)(await GetMessages()).Single()["kind"], Is.EqualTo("problem"));
        }

        [Test]
        public async Task Stop_WhileTheAiAsksPermission_RefusesIt()
        {
            _api.OnPermissionNeeded(_assistant, "p", "Delete x", "del x");
            Assert.That(
                (string)(await GetMessages()).Single()["answer"],
                Is.EqualTo("asking"),
                "sanity check"
            );

            await Request("stop", HttpMethods.Post);

            Assert.That((string)(await GetMessages()).Single()["answer"], Is.EqualTo("refused"));
            Assert.That(_assistant.Asked, Is.EqualTo(new[] { "answer p False", "interrupt" }));
        }

        [TestCase("p", TestName = "AnswerPermission_AnsweredAlready_DoesNothing")]
        [TestCase("gone", TestName = "AnswerPermission_OfAnotherConversation_DoesNothing")]
        public async Task AnswerPermission_NoLongerAsked_DoesNothing(string id)
        {
            _api.OnPermissionNeeded(_assistant, "p", "Delete x", "del x");
            await Request("stop", HttpMethods.Post);
            _assistant.Asked.Clear();

            await Post("answerPermission", new { id, allow = true });

            Assert.That((string)(await GetMessages()).Single()["answer"], Is.EqualTo("refused"));
            Assert.That(_assistant.Asked, Is.Empty);
        }

        [Test]
        public async Task Stop_StopsThePicturesOfThisChatToo()
        {
            _picturesStoppedFor.Clear();
            await Request("stop", HttpMethods.Post);
            Assert.That(_picturesStoppedFor, Is.EqualTo(new[] { "none" }));
        }

        private static readonly List<JObject> kNoSnapshots = new List<JObject>();
        private static readonly List<string> kNoBooks = new List<string>();

        [TestCase(false, "Done")]
        [TestCase(true, "stopped before I was done, so \"cat\" has only part")]
        public async Task TurnEnds_WithWorkThatTheAiDidNotRecord_CanBeUndone(
            bool stopped,
            string expectedReport
        )
        {
            _api.OnText(_assistant, "a", "Done");
            if (stopped)
                await Request("stop", HttpMethods.Post);

            _api.EndTurn(_assistant, null, Snapshots("before", "done"), new List<string> { "cat" });

            var withUndo = (await GetMessages()).Where(m => (string)m["undo"] == "available");
            Assert.That((string)withUndo.Single()["text"], Does.Contain(expectedReport));
        }

        [Test]
        public async Task NewConversation_WhileTheAiWasChangingABook_BeginsWithUndo()
        {
            LockBooks();
            _api.OnText(_assistant, "a", "I will change it");

            _api.LeaveConversation(Snapshots("before", "done"), new List<string> { "cat" });

            var message = (await GetMessages()).Single();
            Assert.That((string)message["undo"], Is.EqualTo("available"));
            Assert.That((string)message["text"], Does.Contain("\"cat\" has only part"));
            Assert.That(LockedBooks, Is.EqualTo(new[] { "dog" }));
        }

        [Test]
        public async Task NewConversation_WhenTheAiWasNotAtWork_BeginsEmpty()
        {
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);

            _api.LeaveConversation(kNoSnapshots, kNoBooks);

            Assert.That(await GetMessages(), Is.Empty);
        }

        [Test]
        public async Task ProgramOfTheAiExits_WhatItDidCanBeUndone()
        {
            _api.OnText(_assistant, "a", "I will change it");
            _api.EndChat(_assistant, "it crashed", Snapshots("before", "done"), kNoBooks);

            var withUndo = (await GetMessages()).Where(m => (string)m["undo"] == "available");
            Assert.That((string)withUndo.Single()["text"], Does.Contain("already changed"));
        }

        [Test]
        public void IsChangeOfAi_NotForABookThatThePersonOpened_UnlessItIsLocked()
        {
            LockBooks();
            bool IsChangeOfAi(string name) => _api.BookChangesForTests.IsChangeOfAi("none", name);
            Assert.That(IsChangeOfAi("cat"), Is.True, "locked by this AI");
            Assert.That(IsChangeOfAi("emu"), Is.True, "nobody opened it");
            Assert.That(IsChangeOfAi("dog"), Is.False, "locked by another AI");

            foreach (var name in new[] { "cat", "emu" })
                SelectBook(name);

            Assert.That(IsChangeOfAi("cat"), Is.True, "the person cannot have changed it");
            Assert.That(IsChangeOfAi("emu"), Is.False);
        }

        [Test]
        public void FindWorkOfAi_LeavesOutWhatBloomOrThePersonDid()
        {
            JObject Changed(string book, string path, params string[] what) =>
                new JObject
                {
                    ["book"] = book,
                    ["what"] = new JArray(what),
                    ["files"] = new JArray(new JObject { ["path"] = path }),
                };
            var changed = new JObject
            {
                ["books"] = new JArray(
                    Changed("half done", "half done/x.htm", "text"),
                    Changed("only looked at", "only looked at/x.htm"),
                    Changed("the person's", "the person's/x.htm", "text"),
                    Changed("a.css", "a.css", "a file beside the books")
                ),
            };

            Assert.That(
                SnapshotTool.FindWorkOfAi(changed, name => name != "the person's"),
                Is.EqualTo(new[] { "half done" })
            );
        }

        [Test]
        public void PersonEndsTheLock_StopsTheSidebarsAi_ButOnlyTakesTheBookFromAnother()
        {
            LockBooks();

            _bookLocks.TakeBack("dog");
            Assert.That(LockedBooks, Is.EqualTo(new[] { "cat" }));
            Assert.That(_assistant.Asked, Is.Empty);

            _bookLocks.TakeBack("cat");
            Assert.That(_assistant.Asked, Is.EqualTo(new[] { "interrupt" }));
            Assert.That(LockedBooks, Is.EqualTo(new[] { "cat" }), "until it has stopped");
        }

        /// <summary>Lock a book for the sidebar's AI, and another for an AI in a terminal.</summary>
        private void LockBooks()
        {
            // The name of a conversation that has not begun. See AiChatApi.ChatId.
            const string kChatId = "none";
            _bookLocks.WorkingChatId = kChatId;
            Assert.That(
                _bookLocks.Lock(new[] { ("cat", @"C:\books\cat") }, chatId: kChatId),
                Is.True
            );
            Assert.That(_bookLocks.Lock(new[] { ("dog", @"C:\books\dog") }), Is.True);
        }

        private string[] LockedBooks => _bookLocks.All.Select(l => l.Id).ToArray();

        [Test]
        public void TurnEnds_EndsOnlyTheLocksOfThisAi()
        {
            LockBooks();
            using var earlier = new FakeAssistant();
            _api.EndTurn(earlier, null, kNoSnapshots, kNoBooks);
            Assert.That(
                LockedBooks,
                Is.EqualTo(new[] { "cat", "dog" }),
                "not of this conversation"
            );

            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            Assert.That(LockedBooks, Is.EqualTo(new[] { "dog" }));
            Assert.That(_bookLocks.WorkingChatId, Is.Null);
        }

        [Test]
        public void ProgramOfTheAiExits_EndsItsLocks()
        {
            LockBooks();
            _api.EndChat(_assistant, "it crashed", kNoSnapshots, kNoBooks);
            Assert.That(LockedBooks, Is.EqualTo(new[] { "dog" }));
        }

        [Test]
        public async Task Stop_KeepsTheLockUntilTheAiHasStopped_ButNotForever()
        {
            var timeToStop = AiChatApi.TimeToStop;
            try
            {
                AiChatApi.TimeToStop = TimeSpan.FromHours(1);
                LockBooks();
                await Request("stop", HttpMethods.Post);
                Assert.That(LockedBooks, Is.EqualTo(new[] { "cat", "dog" }));
                Assert.That(
                    _bookLocks.Lock(new[] { ("emu", @"C:\books\emu") }, chatId: "none"),
                    Is.False,
                    "an AI that was told to stop must not begin with another book"
                );

                // This time it does not say that it has stopped.
                AiChatApi.TimeToStop = TimeSpan.Zero;
                await Request("stop", HttpMethods.Post);
                Assert.That(
                    SpinWait.SpinUntil(() => LockedBooks.Length == 1, TimeSpan.FromSeconds(20)),
                    Is.True
                );
                Assert.That(LockedBooks, Is.EqualTo(new[] { "dog" }));
            }
            finally
            {
                AiChatApi.TimeToStop = timeToStop;
            }
        }

        [Test]
        public async Task Stop_AiStopsAndWorksAgain_KeepsItsProgram()
        {
            var timeIsUp = new TaskCompletionSource();
            _api.WaitForStop = () => timeIsUp.Task;
            LockBooks();
            var firstStop = _api.Stop();
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            Assert.That(LockedBooks, Is.EqualTo(new[] { "dog" }), "sanity check");

            // The person stops the next work too, and it has its own time to stop.
            _api.WaitForStop = () => new TaskCompletionSource().Task;
            _bookLocks.WorkingChatId = "none";
            Assert.That(
                _bookLocks.Lock(new[] { ("cat", @"C:\books\cat") }, chatId: "none"),
                Is.True
            );
            _ = _api.Stop();
            timeIsUp.SetResult();
            await firstStop;

            Assert.That(LockedBooks, Has.Member("cat"));
            Assert.That(await GetMessages(), Is.Empty);
        }

        [Test]
        public async Task Stop_AiDoesNotStop_ItsProgramEndsAndThePersonIsTold()
        {
            var timeToStop = AiChatApi.TimeToStop;
            try
            {
                AiChatApi.TimeToStop = TimeSpan.Zero;
                LockBooks();
                Assert.That(await GetMessages(), Is.Empty, "sanity check");

                await Request("stop", HttpMethods.Post);

                Assert.That(
                    SpinWait.SpinUntil(() => LockedBooks.Length == 1, TimeSpan.FromSeconds(20)),
                    Is.True
                );
                Assert.That(
                    () => _assistant.Start("there is no such program", "C:\\", "C:\\"),
                    Throws.Nothing,
                    "only an assistant whose program was ended starts nothing"
                );
                var message = (await GetMessages()).Single();
                Assert.That((string)message["kind"], Is.EqualTo("problem"));
                Assert.That((string)message["text"], Does.Contain("did not stop"));
            }
            finally
            {
                AiChatApi.TimeToStop = timeToStop;
            }
        }

        private static List<JObject> Snapshots(params string[] kinds) =>
            kinds
                .Select(
                    (kind, index) =>
                        new JObject
                        {
                            ["snapshot"] = index + 1,
                            ["kind"] = kind,
                            ["booksChanged"] = 1,
                        }
                )
                .ToList();

        [Test]
        public async Task OfferUndo_FinishedWork_CanBeUndoneFromTheLatestReply()
        {
            _api.OnText(_assistant, "a", "I will do it");
            _api.OnText(_assistant, "b", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);

            Assert.That(
                (await GetMessages()).Select(m => (string)m["undo"]),
                Is.EqualTo(new[] { null, "available" })
            );

            // Nothing new since then, so a later reply gets no button.
            _api.OnText(_assistant, "c", "Anything else?");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            Assert.That((string)(await GetMessages()).Last()["undo"], Is.Null);
        }

        [Test]
        public async Task AiSpeaksAndUsesTools_TheSidebarSeesWhatItDoes_AndTheReportIsTheLastMessage()
        {
            var got = CatchWhatTheSidebarGets();
            _api.OnActivity(_assistant, "Reading about “games”");
            _api.OnText(_assistant, "a", "I'm looking at how the old game works.");
            _api.OnActivity(_assistant, "Looking at pictures");
            _api.OnText(_assistant, "b", "Done.\n<!--helped:yes-->");
            _api.EndTurn(_assistant, null, Snapshots("before", "done"), kNoBooks);
            using var earlier = new FakeAssistant();
            _api.OnActivity(earlier, "of another conversation");

            Assert.That(
                got.Where(g => g.eventId is "activity" or "message")
                    .Select(g => (string)(g.data["words"] ?? g.data["message"]["text"]))
                    .Distinct(),
                Is.EqualTo(
                    new[]
                    {
                        "Reading about “games”",
                        "I'm looking at how the old game works.",
                        "Looking at pictures",
                        "Done.",
                    }
                )
            );
            Assert.That(
                (await GetMessages()).Select(m => $"{m["text"]} {m["undo"]}"),
                Is.EqualTo(new[] { "I'm looking at how the old game works. ", "Done. available" })
            );
        }

        /// <summary>Begin a request with a clock that only moves when the returned action is called.</summary>
        private async Task<Action<double>> AskWithClock()
        {
            var now = new DateTime(2026, 5, 5, 0, 0, 0, DateTimeKind.Utc);
            _api.GetTime = () => now;
            _api.WorkFolderForTests = Path.Combine(AiChatApi.WorkFolders, "chat1");
            await AskForSomething();
            return seconds => now = now.AddSeconds(seconds);
        }

        /// <summary>For each message of the AI: its time and its steps with theirs.</summary>
        private async Task<string[]> GetHows() =>
            (await GetMessages())
                .Where(m => (string)m["kind"] == "assistant")
                .Select(m =>
                    $"{m["how"]["seconds"]}: "
                    + string.Join(
                        ", ",
                        m["how"]["steps"].Select(s => $"{s["label"]} {s["seconds"]}")
                    )
                )
                .ToArray();

        [Test]
        public async Task How_EachMessageHasTheWorkUpToTheNextOne_AndTheLastOneTheTotals()
        {
            var wait = await AskWithClock();
            void Work(string label, double seconds)
            {
                _api.OnStep(_assistant, label, new AiStep { label = label });
                wait(seconds);
                _api.OnStepEnded(_assistant, label);
            }
            Work("before any words", 1);
            _api.OnText(_assistant, "a", "I read");
            _api.OnText(_assistant, "a", "I read first");
            wait(2);
            Work("read", 3);
            _api.OnText(_assistant, "b", "I draw");
            var got = CatchWhatTheSidebarGets();
            _api.OnStep(_assistant, "1", new AiStep { label = "draw" });
            _api.OnStep(_assistant, "2", new AiStep { label = "look" });
            wait(4);
            _api.OnStepEnded(_assistant, "2");
            wait(1);
            _api.OnStepEnded(_assistant, "1");
            Assert.That(got, Is.Empty, "it would take away what the sidebar shows beside the dots");
            _api.OnText(_assistant, "c", "Done");
            Assert.That(
                (string)got.First().data["message"]["id"],
                Is.EqualTo("b"),
                "now the sidebar can show the work of that one"
            );
            wait(1);
            Assert.That(
                (await GetMessages()).Any(m => m.SelectToken("how.totals") is JObject),
                Is.False,
                "the AI is still at work"
            );
            _api.OnTokens(_assistant, 34000, 4300);
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            Assert.That(
                await GetHows(),
                Is.EqualTo(new[] { "6: before any words 1, read 3", "5: draw 5, look 4", "1: " })
            );
            var totals = (await GetMessages()).Select(m => m.SelectToken("how.totals")).ToArray();
            Assert.That(totals.SkipLast(1).Any(t => t is JObject), Is.False);
            Assert.That(
                totals.Last().ToString(Formatting.None).Replace('"', '\''),
                Is.EqualTo(
                    "{'seconds':12.0,'ai':'Claude Code','model':'Opus 5.6','thinking':'low','tokensIn':34000,'tokensOut':4300,'spent':0.0}"
                )
            );
            Assert.That(
                SavedAiChat
                    .Load(Path.Combine(AiChatApi.WorkFolders, "chat1"))
                    .messages.Last()
                    .how.totals.tokensOut,
                Is.EqualTo(4300),
                "it is there when the person comes back to the chat"
            );
        }

        [Test]
        public async Task How_PicturesFromTheAiImageEditor_AreInTheMessageAndInTheTotals()
        {
            await AskWithClock();
            _api.OnText(_assistant, "a", "I draw");
            _api.NotePicturesMade("another chat", "Nano Banana", 5);
            _api.NotePicturesMade("chat1", "Nano Banana", 0.25);
            _api.NotePicturesMade("chat1", "Nano Banana", 0.5);
            _api.OnText(_assistant, "b", "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            var messages = (await GetMessages())
                .Where(m => (string)m["kind"] == "assistant")
                .ToArray();
            Assert.That(
                messages[0]["how"]["madePictures"].Select(p => $"{p["model"]} {p["cost"]}"),
                Is.EqualTo(new[] { "Nano Banana 0.25", "Nano Banana 0.5" })
            );
            Assert.That((double)messages[1]["how"]["totals"]["spent"], Is.EqualTo(0.75));
        }

        [Test]
        public async Task How_NextRequest_BeginsAnew()
        {
            var wait = await AskWithClock();
            _api.OnText(_assistant, "a", "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            wait(100);
            Assert.That(await Ask("And now?"), Is.EqualTo("true"));
            wait(2);
            _api.OnText(_assistant, "b", "Done again");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            Assert.That(await GetHows(), Is.EqualTo(new[] { "0: ", "2: " }));
        }

        [Test]
        public void AiLocksBooks_TheSidebarSeesWhatItChanges()
        {
            _bookLocks.WorkingChatId = "none";
            var got = CatchWhatTheSidebarGets();
            void Lock(string id, string chatId) =>
                Assert.That(_bookLocks.Lock(new[] { (id, @"C:\books\" + id) }, null, chatId));

            Lock("emu", null);
            Assert.That(got, Is.Empty, "that is an AI in a terminal");
            Lock("cat", "none");
            Lock("dog", "none");
            _bookLocks.ReleaseToReadAgain("cat");

            Assert.That(
                got.Select(g => $"{g.eventId} {g.data["words"]}"),
                Is.EqualTo(new[] { "activity Changing The cat", "activity Changing 2 books" })
            );
        }

        [Test]
        public async Task TurnFailsInTheMiddleOfABook_SaysSo_AndTheHalfDoneWorkCanBeUndone()
        {
            _api.OnText(_assistant, "a", "I will add a quiz");
            _api.EndTurn(
                _assistant,
                "no credit left",
                Snapshots("before", "done"),
                new List<string> { "cat" }
            );

            var messages = await GetMessages();
            Assert.That((string)messages[0]["undo"], Is.Null, "it says nothing about the change");
            Assert.That((string)messages[1]["text"], Is.EqualTo("no credit left"));
            Assert.That((string)messages[2]["text"], Does.Contain("cat").And.Contain("only part"));
            Assert.That((string)messages[2]["undo"], Is.EqualTo("available"));
        }

        [Test]
        public async Task OfferUndo_AiSaidNothing_GetsAMessageOfItsOwn()
        {
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);

            var message = (await GetMessages()).Single();
            Assert.That((string)message["undo"], Is.EqualTo("available"));
            Assert.That((string)message["text"], Does.Contain("stopped"));
        }

        [Test]
        public async Task OfferUndo_NewWorkAfterPuttingThingsBack_OnlyThatCanBeUndone()
        {
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            _api.OnText(_assistant, "b", "I put it back and did it another way");
            _api.OfferUndo(Snapshots("before", "done", "restored", "before", "done"), kNoBooks);

            Assert.That(
                (await GetMessages()).Select(m => (string)m["undo"]),
                Is.EqualTo(new[] { null, "available" })
            );
            int? snapshot = null;
            _api.PutBooksBack = (message, overwrite) =>
            {
                snapshot = message.SnapshotBefore;
                return true;
            };
            Assert.That(await PressUndo(), Is.EqualTo("undone"));
            Assert.That(snapshot, Is.EqualTo(4));
        }

        [Test]
        public async Task OfferUndo_WorkOfAnotherAi_IsNotOffered()
        {
            _api.OnText(_assistant, "a", "The answer is 4");
            var snapshots = Snapshots("before", "done");
            snapshots[1]["byOther"] = true;
            _api.OfferUndo(snapshots, kNoBooks);
            Assert.That((string)(await GetMessages()).Single()["undo"], Is.Null);
        }

        [TestCase(true, TestName = "OfferUndo_AnotherAiHadABookLockedAtTheStart_IsNotOffered")]
        [TestCase(false, TestName = "OfferUndo_AnotherAiLockedABookMeanwhile_IsNotOffered")]
        public async Task OfferUndo_AnotherAiWorkedAtTheSameTime_IsNotOffered(bool atTheStart)
        {
            void LockForAnother() => _bookLocks.Lock(new[] { ("dog", @"C:\books\dog") });
            var changes = _api.BookChangesForTests;
            changes.NoteStartOfWork();
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            async Task<string[]> GetUndos() =>
                (await GetMessages()).Select(m => (string)m["undo"]).ToArray();
            Assert.That(await GetUndos(), Is.EqualTo(new[] { "available" }), "sanity check");

            if (atTheStart)
                LockForAnother();
            changes.NoteStartOfWork();
            if (!atTheStart)
                LockForAnother();
            _bookLocks.ReleaseToReadAgain("dog");
            _api.OnText(_assistant, "b", "Done again");
            _api.OfferUndo(Snapshots("before", "done", "before", "done"), kNoBooks);
            Assert.That(
                await GetUndos(),
                Is.EqualTo(new string[] { null, null }),
                "the earlier one would put back the later work too"
            );

            changes.NoteStartOfWork();
            _api.OnText(_assistant, "c", "Done alone");
            _api.OfferUndo(
                Snapshots("before", "done", "before", "done", "before", "done"),
                kNoBooks
            );
            Assert.That((await GetUndos()).Last(), Is.EqualTo("available"));
        }

        [Test]
        public async Task OfferUndo_AiPutThingsBack_TakesTheEarlierButtonsAway()
        {
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            Assert.That(
                (string)(await GetMessages()).Single()["undo"],
                Is.EqualTo("available"),
                "sanity check"
            );

            _api.OfferUndo(Snapshots("before", "done", "restored"), kNoBooks);

            Assert.That((string)(await GetMessages()).Single()["undo"], Is.Null);
        }

        [TestCase("Origin", "https://example.com", false)]
        [TestCase("Sec-Fetch-Site", "cross-site", false)]
        [TestCase("Origin", "http://localhost:5173", true)]
        public async Task RequestFromAnotherWebPage_IsRefused(
            string header,
            string value,
            bool allowed
        )
        {
            var headers = new Dictionary<string, string> { [header] = value };
            await Send("stop", HttpMethods.Post, headers);
            Assert.That(_assistant.Asked.Contains("interrupt"), Is.EqualTo(allowed));
        }

        [Test]
        public async Task CommandThatTheAiRuns_CannotAllowWhatTheAiAsks()
        {
            _api.OnPermissionNeeded(_assistant, "p", "Delete x", "del x");
            PagePass.IsNeeded = true;
            try
            {
                async Task<long> Allow(Dictionary<string, string> headers)
                {
                    var request = new PretendRequestInfo(
                        BloomServer.ServerUrlWithBloomPrefixEndingInSlash
                            + "api/aiChat/answerPermission",
                        HttpMethods.Post,
                        headers: headers
                    );
                    request.SetPostJson("{\"id\":\"p\",\"allow\":true}");
                    await _handler.ProcessRequestAsync(request, "api/aiChat/answerPermission");
                    return request.StatusCode;
                }

                // It could learn the id here.
                Assert.That(
                    (await Send("conversation", HttpMethods.Get)).StatusCode,
                    Is.EqualTo(403)
                );
                Assert.That(await Allow(null), Is.EqualTo(403));
                Assert.That(_assistant.Asked, Is.Empty);

                await Allow(new Dictionary<string, string> { ["Cookie"] = PagePass.Header });
                Assert.That(_assistant.Asked, Is.EqualTo(new[] { "answer p True" }));
            }
            finally
            {
                PagePass.IsNeeded = false;
            }
        }

        [Test]
        public async Task SendTranscripts_IsSavedForTheUser_AndUsedAtOnce()
        {
            var original = Settings.Default.SendAiTranscripts;
            try
            {
                Settings.Default.SendAiTranscripts = false;
                Settings.Default.Save();
                Assert.That(await Request("sendTranscripts", HttpMethods.Get), Is.EqualTo("false"));

                foreach (var wanted in new[] { true, false })
                {
                    await Post("sendTranscripts", wanted);

                    // Forget what was not saved.
                    Settings.Default.Reload();
                    Assert.That(Settings.Default.SendAiTranscripts, Is.EqualTo(wanted));
                    Assert.That(AiTranscriptSender.Default.IsWanted, Is.EqualTo(wanted));
                    Assert.That(
                        await Request("sendTranscripts", HttpMethods.Get),
                        Is.EqualTo(wanted ? "true" : "false")
                    );
                }
            }
            finally
            {
                Settings.Default.SendAiTranscripts = original;
                Settings.Default.Save();
            }
        }

        /// <summary>Make the API anew, for a Team Collection.</summary>
        private void UseTeamCollection(
            string folder,
            SubscriptionTier tier = SubscriptionTier.Basic
        )
        {
            // It need not be connected to the shared folder.
            FolderTeamCollection.CreateTeamCollectionLinkFile(
                folder,
                Path.Combine(folder, "no such folder")
            );
            UseCollection(
                new TeamCollectionManager(
                    CollectionSettings.GetDefaultSettingsFilePath(folder),
                    null,
                    new BookStatusChangeEvent(),
                    null,
                    null,
                    null
                ),
                tier
            );
        }

        [Test]
        public async Task InTeamCollection_WhatStartsOrDrivesAnAi_IsRefused()
        {
            Assert.That(
                (bool)
                    JObject.Parse(await Request("conversation", HttpMethods.Get))[
                        "inTeamCollection"
                    ],
                Is.False,
                "sanity check"
            );
            using var folder = new TemporaryFolder("AiChatApiTests_TeamCollection");
            UseTeamCollection(folder.FolderPath);

            foreach (
                var name in new[]
                {
                    "start",
                    "openChat",
                    "choose",
                    "send",
                    "useModel",
                    "answerPermission",
                    "undo",
                    "install",
                    "signIn",
                }
            )
            {
                var request = await Send(name, HttpMethods.Post);
                Assert.That(request.StatusCode, Is.EqualTo(403), name);
                Assert.That(request.StatusDescription, Does.Contain("Team Collections"), name);
            }

            Assert.That(_assistant.Asked, Is.Empty);
            var conversation = JObject.Parse(await Request("conversation", HttpMethods.Get));
            Assert.That((string)conversation["status"], Is.EqualTo("off"));
            Assert.That((bool)conversation["inTeamCollection"], Is.True);
        }

        [Test]
        public void Start_AfterDispose_StartsNoProgram()
        {
            using var assistant = new FakeAssistant();
            Assert.That(
                () => assistant.Start("there is no such program", "C:\\", "C:\\"),
                Throws.Exception,
                "sanity check"
            );
            assistant.Dispose();
            Assert.That(
                () => assistant.Start("there is no such program", "C:\\", "C:\\"),
                Throws.Nothing
            );
        }

        [Test]
        public async Task AccountHasNoGoodModel_ThePersonMustChooseAgain_AndIsToldWhy()
        {
            var original = Settings.Default.AiChatAssistant;
            try
            {
                // An old chat goes on with its own AI.
                Settings.Default.AiChatAssistant = "gemini";
                _api.AssistantForTests = _assistant = new FakeAssistant("codex");
                var got = CatchWhatTheSidebarGets();
                _api.OnNoGoodModel(_assistant);

                Assert.That(Settings.Default.AiChatAssistant, Is.EqualTo(""));
                var started = got.Single(g => g.eventId == "conversationStarted").data;
                Assert.That((string)started["assistant"], Is.EqualTo(""));
                Assert.That((string)started["notice"], Does.Contain("ChatGPT/Codex"));
                // A sidebar that appears later.
                var conversation = JObject.Parse(await Request("conversation", HttpMethods.Get));
                Assert.That((string)conversation["notice"], Is.EqualTo((string)started["notice"]));
                Assert.That((string)conversation["status"], Is.EqualTo("off"));
                _api.OnText(_assistant, "a", "late words");
                Assert.That(await GetMessages(), Is.Empty);
                Assert.That(_assistant.Asked, Is.Empty);
            }
            finally
            {
                Settings.Default.AiChatAssistant = original;
                Settings.Default.Save();
            }
        }

        [Test]
        public async Task AccountHasNoGoodModel_ThePersonGetsBackWhatTheySaid()
        {
            var original = Settings.Default.AiChatAssistant;
            using var folder = new TemporaryFolder("AiChatApiTests_Unsent");
            try
            {
                Settings.Default.AiChatAssistant = "codex";
                _api.WorkFolderForTests = folder.FolderPath;
                const string kPicture = "data:image/png;base64,AAEC";
                await Post("send", new { text = "Make it blue", images = new[] { kPicture } });
                await Post("send", new { text = "And bigger", images = new string[0] });
                Assert.That(_assistant.Asked, Is.Empty, "sanity check: it is not ready");
                var got = CatchWhatTheSidebarGets();

                _api.OnNoGoodModel(_assistant);

                var unsent = got.Single(g => g.eventId == "conversationStarted").data["unsent"];
                Assert.That((string)unsent["text"], Is.EqualTo("Make it blue\n\nAnd bigger"));
                Assert.That(unsent["images"].Values<string>(), Is.EqualTo(new[] { kPicture }));
                // A sidebar that appears later, until the person has said something again.
                async Task<string> GetId() =>
                    (string)
                        JObject
                            .Parse(await Request("conversation", HttpMethods.Get))
                            .SelectToken("unsent.id");
                Assert.That(await GetId(), Is.Not.Null.And.EqualTo((string)unsent["id"]));
                // They have to choose an AI first.
                Settings.Default.AiChatAssistant = "codex";
                await Post("send", new { text = "Make it blue", images = new string[0] });
                Assert.That(await GetId(), Is.Null);
            }
            finally
            {
                Settings.Default.AiChatAssistant = original;
                Settings.Default.Save();
            }
        }

        /// <summary>
        /// Do something while a conversation cannot start, because the folder of the account that the person chose is gone.
        /// Starting one then shows a notice, and runs no program.
        /// </summary>
        private async Task WithoutTheChosenAccount(Func<Task> action)
        {
            var originalAssistant = Settings.Default.AiChatAssistant;
            var originalAccounts = Settings.Default.AiChatAccounts;
            var originalHome = Environment.GetEnvironmentVariable("CODEX_HOME");
            using var folder = new TemporaryFolder("AiChatApiTests_AccountGone");
            try
            {
                UseCollection(null, SubscriptionTier.Pro);
                Settings.Default.AiChatAssistant = "codex";
                AiProgram.Get("codex").ChosenAccount = Path.Combine(folder.FolderPath, "gone");
                // Nobody is signed in here, so if this test fails, it does not use the account of a developer.
                Environment.SetEnvironmentVariable("CODEX_HOME", folder.FolderPath);

                await action();
            }
            finally
            {
                Environment.SetEnvironmentVariable("CODEX_HOME", originalHome);
                Settings.Default.AiChatAssistant = originalAssistant;
                Settings.Default.AiChatAccounts = originalAccounts;
                Settings.Default.Save();
            }
        }

        private async Task<JObject> GetConversation() =>
            JObject.Parse(await Request("conversation", HttpMethods.Get));

        [Test]
        public Task Start_FolderOfTheChosenAccountIsGone_ThePersonMustChooseAgain() =>
            WithoutTheChosenAccount(async () =>
            {
                await Request("start", HttpMethods.Post);

                Assert.That(Settings.Default.AiChatAssistant, Is.EqualTo(""));
                var conversation = await GetConversation();
                Assert.That((string)conversation["status"], Is.EqualTo("off"));
                Assert.That((string)conversation["notice"], Does.Contain("ChatGPT/Codex"));
            });

        /// <summary>Have Bloom undo something until `mayFinish` is set, and ask for a new conversation in the meantime.
        /// </summary>
        private async Task StartWhileBloomUndoes(ManualResetEventSlim mayFinish)
        {
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            _api.PutBooksBack = (message, overwrite) => mayFinish.Wait(20000);
            await Post("undo", new { id = "a", overwriteLaterEdits = false });
            await Request("start", HttpMethods.Post);
        }

        [Test]
        public Task Start_WhileBloomUndoes_WaitsUntilTheBooksAreBack() =>
            WithoutTheChosenAccount(async () =>
            {
                using var mayFinish = new ManualResetEventSlim();
                await StartWhileBloomUndoes(mayFinish);

                var conversation = await GetConversation();
                Assert.That((string)conversation["status"], Is.EqualTo("undoing"));
                Assert.That(conversation["notice"]?.Type, Is.Null.Or.EqualTo(JTokenType.Null));
                Assert.That(
                    await Post("send", new { text = "Hello", images = new string[0] }),
                    Is.EqualTo("false"),
                    "the sidebar must keep a message that no conversation would get"
                );

                mayFinish.Set();
                // The new conversation cannot start here, and says so.
                Assert.That(
                    SpinWait.SpinUntil(
                        () => (string)GetConversation().Result["notice"] != null,
                        TimeSpan.FromSeconds(20)
                    ),
                    Is.True
                );
            });

        [Test]
        public async Task Send_WhileBloomUndoes_AndTheAiHasStopped_TheSidebarKeepsTheMessage()
        {
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            using var mayFinish = new ManualResetEventSlim();
            _api.PutBooksBack = (message, overwrite) => mayFinish.Wait(20000);
            Assert.That(
                (string)(await GetConversation())["status"],
                Is.EqualTo("off"),
                "sanity check"
            );
            await Post("undo", new { id = "a", overwriteLaterEdits = false });

            var taken = await Post("send", new { text = "Hello", images = new string[0] });

            mayFinish.Set();
            Assert.That(taken, Is.EqualTo("false"));
            Assert.That((await GetMessages()).Count, Is.EqualTo(1));
        }

        [Test]
        public Task Start_WhileBloomUndoes_CollectionCloses_NothingStarts() =>
            WithoutTheChosenAccount(async () =>
            {
                using var mayFinish = new ManualResetEventSlim();
                await StartWhileBloomUndoes(mayFinish);
                var got = CatchWhatTheSidebarGets();

                _api.Dispose();
                mayFinish.Set();

                // Bloom says that it has undone the work just before it would start the conversation.
                Assert.That(
                    SpinWait.SpinUntil(
                        () =>
                        {
                            lock (got)
                                return got.Any(g =>
                                    g.eventId == "status" && (string)g.data["status"] != "undoing"
                                );
                        },
                        TimeSpan.FromSeconds(20)
                    ),
                    Is.True
                );
                _api.StartConversation();
                lock (got)
                    Assert.That(
                        got.Select(g => g.eventId),
                        Has.None.EqualTo("conversationStarted")
                    );
                Assert.That(Settings.Default.AiChatAssistant, Is.EqualTo("codex"));
            });

        [Test]
        public async Task Assistants_AsksEachProgramOnce_UntilSomethingMayHaveChanged()
        {
            var asked = new List<string>();
            _api.Describe = program =>
            {
                lock (asked)
                    asked.Add(program.Id);
                return Task.FromResult(new AiAssistantInfo { id = program.Id });
            };
            async Task<string> GetAsked(string name)
            {
                asked.Clear();
                var reply = JArray.Parse(await Request(name, HttpMethods.Get));
                Assert.That(
                    reply.Select(a => (string)a["id"]),
                    Is.EqualTo(new[] { "claude", "codex", "gemini", "openrouter" })
                );
                return string.Join(" ", asked.OrderBy(id => id));
            }

            Assert.That(await GetAsked("assistants"), Is.EqualTo("claude codex gemini openrouter"));
            Assert.That(await GetAsked("assistants"), Is.EqualTo(""));
            _api.HandleSetupChanged("codex", new AiSetupState { step = "installing" });
            Assert.That(await GetAsked("assistants"), Is.EqualTo(""));
            _api.HandleSetupChanged("codex", null);
            Assert.That(await GetAsked("assistants"), Is.EqualTo("codex openrouter"));
            _api.EndTurn(_assistant, "Not logged in", kNoSnapshots, kNoBooks);
            Assert.That(await GetAsked("assistants"), Is.EqualTo("claude"));
        }

        [Test]
        public async Task Assistants_Again_RepliesWithWhatIsKnown_AndThenWithWhatTheProgramsSayNow()
        {
            var described = new SemaphoreSlim(0);
            _api.Send = (context, eventId, data) =>
            {
                if (eventId == "described")
                    described.Release();
            };
            _api.Describe = program =>
                Task.FromResult(new AiAssistantInfo { id = program.Id, installed = false });
            async Task<bool[]> GetInstalled(string name) =>
                JArray
                    .Parse(await Request(name, HttpMethods.Get))
                    .Select(a => (bool)a["installed"])
                    .ToArray();
            var none = new[] { false, false, false, false };
            Assert.That(await GetInstalled("assistants"), Is.EqualTo(none));
            var answer = new TaskCompletionSource<bool>();
            _api.Describe = async program => new AiAssistantInfo
            {
                id = program.Id,
                installed = await answer.Task,
            };

            // The programs have not answered yet.
            Assert.That(await GetInstalled("assistants?again=true"), Is.EqualTo(none));
            Assert.That(described.CurrentCount, Is.EqualTo(0));
            answer.SetResult(true);
            for (var i = 0; i < none.Length; i++)
                Assert.That(await described.WaitAsync(TimeSpan.FromSeconds(30)), Is.True);

            Assert.That(
                await GetInstalled("assistants"),
                Is.EqualTo(new[] { true, true, true, true })
            );
        }

        [Test]
        public async Task Assistants_SlowProgram_IsStillBeingChecked_AndTheSidebarHearsWhenItHasAnswered()
        {
            var answer = new TaskCompletionSource<AiAssistantInfo>();
            var described = new SemaphoreSlim(0);
            _api.TimeToWaitForDescriptions = TimeSpan.FromMilliseconds(50);
            _api.Send = (context, eventId, data) =>
            {
                if (eventId == "described")
                    described.Release();
            };
            _api.Describe = program =>
                program.Id == "codex"
                    ? answer.Task
                    : Task.FromResult(new AiAssistantInfo { id = program.Id });
            async Task<JObject> GetCodex() =>
                (JObject)JArray.Parse(await Request("assistants", HttpMethods.Get))[1];

            var codex = await GetCodex();
            Assert.That((string)codex["id"], Is.EqualTo("codex"));
            Assert.That((string)codex["name"], Is.EqualTo("ChatGPT/Codex"));
            Assert.That((string)codex["whyUnknown"], Is.EqualTo("checking"));
            Assert.That(described.CurrentCount, Is.EqualTo(0));
            // A later request replies at once, and causes no other event.
            _api.TimeToWaitForDescriptions = TimeSpan.FromDays(1);
            Assert.That((string)(await GetCodex())["whyUnknown"], Is.EqualTo("checking"));

            answer.SetResult(
                new AiAssistantInfo
                {
                    id = "codex",
                    accounts = new List<AiAccount> { new AiAccount { id = "a" } },
                }
            );

            Assert.That(await described.WaitAsync(TimeSpan.FromSeconds(30)), Is.True);
            codex = await GetCodex();
            Assert.That((string)codex["whyUnknown"], Is.Null);
            Assert.That((string)codex["accounts"][0]["id"], Is.EqualTo("a"));
            Assert.That(described.CurrentCount, Is.EqualTo(0));
        }

        [Test]
        public async Task ModelThatThePersonChoseIsTooWeak_IsReplaced_AndThatIsSaidOnce()
        {
            var originalModels = Settings.Default.AiChatModels;
            try
            {
                Settings.Default.AiChatModels =
                    "{\"codex\":{\"model\":\"gpt-6-luna\",\"thinking\":\"max\"},\"gemini\":{\"model\":\"x\"}}";
                _api.UseSavedModel("codex", _assistant);
                Assert.That(_assistant.Model, Is.Null);
                Assert.That(Settings.Default.AiChatModels, Does.Not.Contain("luna"));
                Assert.That(Settings.Default.AiChatModels, Does.Contain("gemini"));

                var models = new List<AiModel>
                {
                    new AiModel { id = "gpt-6-sol", name = "GPT-6-Sol" },
                };
                _assistant.Use("gpt-6-sol", "medium");
                _api.OnModels(_assistant, models);
                _api.OnModels(_assistant, models);

                var note = (await GetMessages()).Single();
                Assert.That((string)note["kind"], Is.EqualTo("note"));
                Assert.That(
                    (string)note["text"],
                    Does.Contain("gpt-6-luna").And.Contain("GPT-6-Sol")
                );
            }
            finally
            {
                Settings.Default.AiChatModels = originalModels;
                Settings.Default.Save();
            }
        }

        [Test]
        public async Task UseModel_IsRememberedForEachAi()
        {
            var originalAssistant = Settings.Default.AiChatAssistant;
            var originalModels = Settings.Default.AiChatModels;
            try
            {
                Settings.Default.AiChatModels = "";
                Settings.Default.AiChatAssistant = "claude";
                await Post("useModel", new { model = "opus", thinking = "max" });
                Settings.Default.AiChatAssistant = "gemini";
                _api.AssistantForTests = _assistant = new FakeAssistant("gemini");
                await Post("useModel", new { model = "helium", thinking = "low" });

                Assert.That((_assistant.Model, _assistant.Thinking), Is.EqualTo(("helium", "low")));
                var saved = JObject.Parse(Settings.Default.AiChatModels);
                Assert.That((string)saved["claude"]["model"], Is.EqualTo("opus"));
                Assert.That((string)saved["claude"]["thinking"], Is.EqualTo("max"));
                Assert.That((string)saved["gemini"]["model"], Is.EqualTo("helium"));
            }
            finally
            {
                Settings.Default.AiChatAssistant = originalAssistant;
                Settings.Default.AiChatModels = originalModels;
                Settings.Default.Save();
            }
        }

        [Test]
        public async Task Credit_IsForTheConversationThatAskedForIt()
        {
            using var earlier = new FakeAssistant();
            _api.OnCredit(earlier, new OpenRouterCredit { keyLeft = 1 });
            var conversation = JObject.Parse(await Request("conversation", HttpMethods.Get));
            Assert.That(conversation["credit"].Type, Is.EqualTo(JTokenType.Null));

            _api.OnCredit(_assistant, new OpenRouterCredit { keyLeft = 2, accountLeft = 1 });
            conversation = JObject.Parse(await Request("conversation", HttpMethods.Get));
            Assert.That((double)conversation["credit"]["keyLeft"], Is.EqualTo(2));
            Assert.That((string)conversation["credit"]["runsOutFirst"], Is.EqualTo("account"));
        }

        [Test]
        public async Task KeyIsEnteredOutsideTheSidebar_TheCardShowsIt()
        {
            using var folder = new TemporaryFolder("AiChatApiTests-keys");
            var events = new List<string>();
            _api.Send = (context, eventId, data) => events.Add($"{eventId} {data["id"]}");
            var asked = new List<string>();
            _api.Describe = program =>
            {
                lock (asked)
                    asked.Add(program.Id);
                return Task.FromResult(new AiAssistantInfo { id = program.Id });
            };
            await Request("assistants", HttpMethods.Get);
            asked.Clear();
            ServiceKeyStore.FolderForTests = folder.FolderPath;
            try
            {
                ServiceKeyStore.Set("anotherService", "key");
                Assert.That(events, Is.Empty);

                ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, "key");
                Assert.That(events, Is.EqualTo(new[] { "setup openrouter" }));
                await Request("assistants", HttpMethods.Get);
                Assert.That(asked, Is.EqualTo(new[] { "openrouter" }));
            }
            finally
            {
                ServiceKeyStore.FolderForTests = null;
            }
        }

        private const string kRequestText = "Make the cat on page 3 blue";

        private async Task<string> Post(string name, object data)
        {
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiChat/" + name,
                HttpMethods.Post
            );
            request.SetPostJson(JToken.FromObject(data).ToString(Formatting.None));
            await _handler.ProcessRequestAsync(request, "api/aiChat/" + name);
            return request.ReplyContents;
        }

        /// <summary>
        /// Let the AI's program start, on a plan and with a model, then ask the AI for something.
        /// </summary>
        private async Task AskForSomething()
        {
            SelectBook("cat");
            _assistant.Use("opus", "low");
            _assistant.HasPlan("Claude Team");
            _api.OnModels(
                _assistant,
                new List<AiModel>
                {
                    new AiModel
                    {
                        id = "opus",
                        name = "Opus",
                        exactId = "claude-opus-5-6",
                    },
                }
            );
            LetProgramStart();
            await Post("send", new { text = kRequestText, images = new string[0] });
            Assert.That(
                _assistant.Asked.Last(),
                Does.StartWith("send ").And.Contain(@"C:\books\cat").And.EndsWith(kRequestText),
                "sanity check: Bloom adds something for the AI"
            );
            Assert.That(_events, Is.Empty, "it has not ended");
        }

        private void LetProgramStart()
        {
            _api.StatusForTests = "starting";
            _api.OnReady(_assistant);
        }

        private Task<string> Ask(string text) => Post("send", new { text, images = new string[0] });

        // Only the words that name the first page to read have this.
        private const string kFirstPage = "SKILL.md";

        [Test]
        public async Task ProgramIsReady_TheAiGetsNothing_UntilThePersonAsks_ThenAllInOneMessage()
        {
            LetProgramStart();
            Assert.That(_assistant.Asked, Is.EqualTo(new[] { "usage" }));
            Assert.That(await GetMessages(), Is.Empty);
            Assert.That((string)(await GetConversation())["status"], Is.EqualTo("idle"));
            _assistant.Asked.Clear();

            await Ask(kRequestText);

            var sent = _assistant.Asked.Single();
            Assert.That(sent, Does.Contain(kFirstPage));
            Assert.That(
                sent.Substring(
                    sent.IndexOf(AssistantSkills.kLineBeforeRequest, StringComparison.Ordinal)
                ),
                Does.Contain("[In Bloom now:").And.EndsWith("\n\n" + kRequestText)
            );
            Assert.That(
                (string)(await GetMessages()).Single()["text"],
                Is.EqualTo(kRequestText),
                "the person does not see Bloom's words"
            );

            _api.OnText(_assistant, "a", "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            await Ask("again");
            Assert.That(_assistant.Asked.Last(), Does.StartWith("send [In Bloom now:"));

            _api.LeaveConversation(kNoSnapshots, kNoBooks);
            LetProgramStart();
            await Ask("in a new chat");
            Assert.That(_assistant.Asked.Last(), Does.Contain(kFirstPage));
        }

        [Test]
        public async Task AskedBeforeTheProgramIsReady_WaitsForThat()
        {
            _api.StatusForTests = "starting";
            await Ask("one");
            await Ask("two");
            Assert.That(_assistant.Asked, Is.Empty);

            _api.OnReady(_assistant);

            Assert.That(
                _assistant.Asked.Last(),
                Does.Contain(kFirstPage).And.EndsWith("one").And.Not.Contains("two")
            );
            // It says that again after a change of its settings.
            _api.OnReady(_assistant);
            Assert.That(
                _assistant.Asked.Count(a => a.StartsWith("send ", StringComparison.Ordinal)),
                Is.EqualTo(1)
            );
        }

        [TestCase(null, true, TestName = "StoppedBeforeTheAiSaidAnything_GetsBloomsWordsAgain")]
        [TestCase(
            "I am reading",
            false,
            TestName = "StoppedWhileTheAiReadTheInstructions_IsToldToReadItFirst"
        )]
        public async Task StoppedDuringTheFirstRequest(string said, bool getsWordsAgain)
        {
            await AskForSomething();
            if (said != null)
                _api.OnText(_assistant, "a", said);
            await Request("stop", HttpMethods.Post);
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            await Ask("something else");

            var sent = _assistant.Asked.Last();
            Assert.That(sent, Does.EndWith("something else"));
            Assert.That(sent.Contains(kFirstPage), Is.EqualTo(getsWordsAgain));
            Assert.That(
                sent.Contains("If you have not read Bloom's instructions yet"),
                Is.EqualTo(!getsWordsAgain)
            );
        }

        [TestCase(null, true)]
        [TestCase("I see", false)]
        public Task Stop_TheNoteForTheAiGoesWithTheNextMessage_UnlessItHasAnswered(
            string said,
            bool expected
        ) =>
            WithSavedChats(async collection =>
            {
                const string kNote = "I have opened this chat again";
                await AskAndAnswer("Make it blue", "It is blue");
                await RestartBloom(collection);
                await Ask("And bigger");
                Assert.That(_assistant.Asked.Last(), Does.Contain(kNote), "sanity check");
                if (said != null)
                    _api.OnText(_assistant, "a", said);
                await Request("stop", HttpMethods.Post);
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

                await Ask("something else");

                Assert.That(_assistant.Asked.Last(), Does.EndWith("something else"));
                Assert.That(_assistant.Asked.Last().Contains(kNote), Is.EqualTo(expected));
            });

        [Test]
        public Task Send_WhileAnotherConversationBegins_TheSidebarKeepsTheMessage() =>
            WithoutTheChosenAccount(async () =>
            {
                string taken = null;
                _api.Send = (context, eventId, data) =>
                {
                    if (eventId == "status" && (string)data["status"] == "starting")
                        taken = Ask("Hello").GetAwaiter().GetResult();
                };
                await Request("start", HttpMethods.Post);
                Assert.That(taken, Is.EqualTo("false"));
            });

        private static Dictionary<string, string> PropertiesOfWork =>
            new Dictionary<string, string>
            {
                ["aiApp"] = "claude",
                ["model"] = "claude-opus-5-6",
                ["aiPlan"] = "team",
                ["subscriptionTier"] = "Basic",
            };

        /// <summary>
        /// Take the two random ids out of an event, so that the rest can be compared, and return them.
        /// </summary>
        private static (string request, string conversation) TakeIds(
            Dictionary<string, string> properties
        )
        {
            var ids = (properties["requestId"], properties["conversationId"]);
            Assert.That(Guid.TryParse(ids.Item1, out _), Is.True);
            Assert.That(Guid.TryParse(ids.Item2, out _), Is.True);
            properties.Remove("requestId");
            properties.Remove("conversationId");
            return ids;
        }

        // This comparison of the whole event also shows that it has nothing else in it, such as what the AI
        // said, or the path that Bloom added to what the person typed. Returns the ids.
        private (string request, string conversation) ExpectOneRequestEvent(
            string outcome,
            string helped,
            string problem = null,
            string typed = kRequestText
        )
        {
            var expected = PropertiesOfWork;
            expected["outcome"] = outcome;
            expected["helped"] = helped;
            if (problem != null)
                expected["problem"] = problem;
            expected["request"] = typed;
            expected["requestLength"] = typed.Length.ToString();
            expected["pictureCount"] = "0";
            var (name, properties) = _events.Single();
            Assert.That(name, Is.EqualTo("Assistant Request"));
            var ids = TakeIds(properties);
            Assert.That(properties, Is.EquivalentTo(expected));
            return ids;
        }

        [Test]
        public async Task RequestFinishes_SendsOneEvent_AndTheReportIsNotShown()
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "Done with C:\\books\\cat");
            _api.OnText(_assistant, "b", "<!--helped:partly-->");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            ExpectOneRequestEvent("finished", "partly");
            Assert.That(
                (await GetMessages()).Select(m => (string)m["text"]),
                Is.EqualTo(new[] { kRequestText, "Done with C:\\books\\cat" })
            );

            // The end of the program that comes later is not the end of another request.
            _api.EndChat(_assistant, "it crashed", kNoSnapshots, kNoBooks);
            Assert.That(_events.Count, Is.EqualTo(1));
        }

        [Test]
        public async Task RequestAfterOneWithAReport_WithoutAReport_IsUnknown()
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "Done\n<!--helped:yes-->");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            var first = ExpectOneRequestEvent("finished", "yes");
            _events.Clear();

            await Post("send", new { text = "again", images = new string[0] });
            _api.OnText(_assistant, "b", "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

            var second = ExpectOneRequestEvent("finished", "unknown", typed: "again");
            Assert.That(second.request, Is.Not.EqualTo(first.request));
            Assert.That(second.conversation, Is.EqualTo(first.conversation));
            _events.Clear();

            _api.LeaveConversation(kNoSnapshots, kNoBooks);
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            await Post("send", new { text = "more", images = new string[0] });
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            var inNewChat = ExpectOneRequestEvent("finished", "unknown", typed: "more");
            Assert.That(inNewChat.conversation, Is.Not.EqualTo(first.conversation));
        }

        [Test]
        public async Task RequestFails_SendsTheKindOfProblem_AndNotItsText()
        {
            await AskForSomething();
            _api.EndTurn(
                _assistant,
                @"Not logged in: C:\Users\Ann\.claude",
                kNoSnapshots,
                kNoBooks
            );
            ExpectOneRequestEvent("failed", "unknown", "not-signed-in");
        }

        [Test]
        public async Task ProgramOfTheAiExitsDuringARequest_ItFailed()
        {
            await AskForSomething();
            _api.EndChat(_assistant, @"crash in C:\Users\Ann", kNoSnapshots, kNoBooks);
            ExpectOneRequestEvent("failed", "unknown", "program-ended");
        }

        [TestCase(null)]
        [TestCase("Interrupted")]
        public async Task PersonStopsTheRequest_ItWasStopped(string problem)
        {
            await AskForSomething();
            await Request("stop", HttpMethods.Post);
            Assert.That(_events, Is.Empty, "the AI has not stopped yet");
            _api.EndTurn(_assistant, problem, kNoSnapshots, kNoBooks);
            ExpectOneRequestEvent("stopped", "unknown");
        }

        [TestCase(true)]
        [TestCase(false)]
        public async Task NewChatOrClosingDuringARequest_ItWasStopped(bool newChat)
        {
            await AskForSomething();
            if (newChat)
                _api.LeaveConversation(kNoSnapshots, kNoBooks);
            else
                _api.Dispose();
            ExpectOneRequestEvent("stopped", "unknown");
        }

        /// <summary>Press the Undo of the last message, and return what became of that Undo.</summary>
        private async Task<string> PressUndo()
        {
            var message = (await GetMessages()).Last();
            Assert.That((string)message["undo"], Is.EqualTo("available"), "sanity check");
            await Post("undo", new { id = (string)message["id"], overwriteLaterEdits = false });
            string undo = null;
            Assert.That(
                SpinWait.SpinUntil(
                    () =>
                    {
                        undo = (string)
                            GetMessages()
                                .Result.Single(m => (string)m["id"] == (string)message["id"])[
                                "undo"
                            ];
                        return undo != "undoing";
                    },
                    TimeSpan.FromSeconds(20)
                ),
                Is.True
            );
            return undo;
        }

        [Test]
        public async Task PersonSignsInToAnotherAi_WhileThisOneWorks_DoesNotStopIt()
        {
            var original = Settings.Default.AiChatAssistant;
            await AskForSomething();
            _assistant.Asked.Clear();

            _api.UseAfterSigningIn("gemini", "");

            Assert.That(Settings.Default.AiChatAssistant, Is.EqualTo(original));
            _api.OnText(_assistant, "a", "Done");
            Assert.That((string)(await GetMessages()).Last()["text"], Is.EqualTo("Done"));
        }

        [TestCase(false)]
        [TestCase(true)]
        public async Task Undo_Succeeds_SendsAnEventAboutTheAiThatDidTheWork(bool fromNewChat)
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "Done");
            if (fromNewChat)
            {
                _api.LeaveConversation(Snapshots("before", "done"), kNoBooks);
                LetProgramStart();
            }
            else
                _api.EndTurn(_assistant, null, Snapshots("before", "done"), kNoBooks);
            var request = TakeIds(_events.Single().properties);
            _events.Clear();
            // The person has chosen another model since.
            _assistant.Use("sonnet", "low");
            _api.PutBooksBack = (message, overwrite) => true;

            Assert.That(await PressUndo(), Is.EqualTo("undone"));

            var (name, properties) = _events.Single();
            Assert.That(name, Is.EqualTo("Assistant Undo"));
            Assert.That(TakeIds(properties), Is.EqualTo(request));
            Assert.That(properties, Is.EquivalentTo(PropertiesOfWork));
        }

        [TestCase(false)]
        [TestCase(true)]
        public async Task Undo_TellsTheAiThatDidTheWork_ButNotTheAiOfANewChat(bool newChat)
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "Done");
            if (newChat)
                _api.LeaveConversation(Snapshots("before", "done"), kNoBooks);
            _api.EndTurn(
                _assistant,
                null,
                newChat ? kNoSnapshots : Snapshots("before", "done"),
                kNoBooks
            );
            _api.PutBooksBack = (message, overwrite) => true;
            Assert.That(await PressUndo(), Is.EqualTo("undone"));

            // It can still be putting the status back.
            await Post("send", new { text = "more", images = new string[0] });
            Assert.That(
                SpinWait.SpinUntil(
                    () => _assistant.Asked.Last().EndsWith("more", StringComparison.Ordinal),
                    TimeSpan.FromSeconds(20)
                ),
                Is.True
            );

            Assert.That(_assistant.Asked.Last().Contains("pressed Undo"), Is.EqualTo(!newChat));
        }

        private void TellUsage(int question, double percent) =>
            _api.OnUsage(
                _assistant,
                new List<AiUsageLimit>
                {
                    new AiUsageLimit
                    {
                        minutes = 7 * 24 * 60,
                        percentUsed = percent,
                        Step = 0.1,
                        resetsAt = 1798154400000,
                    },
                },
                question
            );

        private void AnswerAs(string id)
        {
            _api.OnText(_assistant, id, "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
        }

        private async Task<string[]> GetUseOfWeek() =>
            (await GetMessages())
                .Where(m => (string)m["kind"] == "assistant")
                .Select(m => (string)m["usedOfWeek"])
                .ToArray();

        [Test]
        public async Task UseOfWeek_IsWhatThatRequestTook_AlsoWithAnotherWaiting()
        {
            LetProgramStart();
            await Ask("one");
            TellUsage(1, 10);
            await Ask("two");
            AnswerAs("a");
            // The second has begun, so there are two questions: for the end of the first, and for the second.
            Assert.That(_assistant.UsageQuestions, Is.EqualTo(new[] { 1, 2, 3 }));
            TellUsage(3, 11.5);
            TellUsage(2, 11.5);
            AnswerAs("b");
            Assert.That(await GetUseOfWeek(), Is.EqualTo(new[] { "1.5%", null }));
            TellUsage(4, 13.9);
            Assert.That(await GetUseOfWeek(), Is.EqualTo(new[] { "1.5%", "2.4%" }));
        }

        [TestCase(true, TestName = "UseOfWeek_AiSpokeBeforeWeKnewTheUsage_IsUnknown")]
        [TestCase(false, TestName = "UseOfWeek_UsageTookTooLong_IsUnknown")]
        public async Task UseOfWeek_IsUnknown(bool aiSpoke)
        {
            LetProgramStart();
            await Ask("one");
            if (aiSpoke)
                _api.OnText(_assistant, "a", "I am reading");
            else
                _api.TimeForUsage = TimeSpan.Zero;
            TellUsage(1, 10);
            _assistant.Asked.Clear();
            AnswerAs("a");
            Assert.That(_assistant.UsageQuestions, Is.EqualTo(new[] { 1 }));
            Assert.That(_assistant.Asked, Is.EqualTo(new[] { "usage" }), "for the bar");
            Assert.That(await GetUseOfWeek(), Is.EqualTo(new string[] { null }));
        }

        [Test]
        public async Task UseOfWeek_AnswerTookTooLong_CountsOnlyIfNoOtherRequestHasBegun()
        {
            LetProgramStart();
            await Ask("one");
            TellUsage(1, 10);
            AnswerAs("a");
            await Ask("two");
            TellUsage(3, 11);
            _api.TimeForUsage = TimeSpan.Zero;
            TellUsage(2, 12);
            AnswerAs("b");
            TellUsage(4, 12);
            Assert.That(await GetUseOfWeek(), Is.EqualTo(new[] { null, "1%" }));
        }

        [Test]
        public Task UseOfWeek_IsStillThereAfterARestart() =>
            WithSavedChats(async collection =>
            {
                await Ask("one");
                TellUsage(1, 10);
                AnswerAs("a");
                TellUsage(2, 11);
                await RestartBloom(collection);
                Assert.That(await GetUseOfWeek(), Is.EqualTo(new[] { "1%" }));
            });

        [TestCase(true)]
        [TestCase(false)]
        public async Task SaveTranscript_IsNamedForTheChat_AndSavedUnlessThePersonCancels(
            bool cancels
        )
        {
            await Ask("What is 1/2?");
            using var folder = new TemporaryFolder("AiChatApiTests_Transcript");
            var saved = folder.Combine("saved.html");
            string suggested = null;
            _api.ChooseFileToSave = path =>
            {
                suggested = path;
                return cancels ? null : saved;
            };
            string shown = null;
            _api.ShowInFolder = path => shown = path;
            await Post("saveTranscript", new { html = "<p>½</p>" });
            Assert.That(
                suggested,
                Is.EqualTo(
                    Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                        "What is 1 2.html"
                    )
                )
            );
            Assert.That(File.Exists(saved), Is.EqualTo(!cancels));
            Assert.That(shown, Is.EqualTo(cancels ? null : saved));
            if (!cancels)
                Assert.That(File.ReadAllText(saved), Is.EqualTo("<p>½</p>"));
        }

        [Test]
        public async Task RoundEnded_NamesItsLastMessage_NotOneThatWaits()
        {
            LetProgramStart();
            var got = CatchWhatTheSidebarGets();
            List<string> GetEnded() =>
                got.Where(g => g.eventId == "roundEnded")
                    .Select(g => (string)g.data["messageId"])
                    .ToList();
            await Ask("one");
            _api.OnText(_assistant, "a", "Done");
            await Ask("two");
            Assert.That(GetEnded(), Is.Empty);
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            Assert.That(GetEnded(), Is.EqualTo(new[] { "a" }));
            AnswerAs("b");
            Assert.That(GetEnded(), Is.EqualTo(new[] { "a", "b" }));

            await Ask("three");
            _api.OnText(_assistant, "c", "Looking");
            await Ask("four, which the AI never gets");
            await Request("stop", HttpMethods.Post);
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            Assert.That(GetEnded(), Is.EqualTo(new[] { "a", "b", "c" }));
        }

        [Test]
        public Task Send_PictureAfterTheTempFolderWasCleanedUp_StillGoes() =>
            WithSavedChats(async collection =>
            {
                foreach (var folder in Directory.GetDirectories(AiChatApi.WorkFolders))
                    if (Path.GetFileName(folder) != _helperPrograms.FolderName)
                        Directory.Delete(folder, true);

                await Post(
                    "send",
                    new { text = "Use this", images = new[] { "data:image/png;base64,AQI=" } }
                );

                var picture = (string)(await GetMessages()).Single()["images"].Single();
                Assert.That(File.ReadAllBytes(picture), Is.EqualTo(new byte[] { 1, 2 }));
            });

        [TestCase("cat", 1)]
        [TestCase("dog", 0)]
        public Task RoundEnded_OnlyWhenTheEditTabShowsABookOfTheChat(string shown, int expected) =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await Ask("Make it blue");
                var got = CatchWhatTheSidebarGets();
                await OpenBook(shown);
                AnswerAs("a");
                Assert.That(got.Count(g => g.eventId == "roundEnded"), Is.EqualTo(expected));
            });

        [Test]
        public Task RoundEnded_NotWhenTheEditTabShowsTheBookOfAnotherRound() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("dog");
                await Ask("Make it blue");
                await OpenBook("cat");
                await Ask("This one too");
                var got = CatchWhatTheSidebarGets();
                AnswerAs("about the dog");
                AnswerAs("about the cat");
                Assert.That(
                    got.Where(g => g.eventId == "roundEnded")
                        .Select(g => (string)g.data["messageId"]),
                    Is.EqualTo(new[] { "about the cat" })
                );
            });

        [Test]
        public Task RecordTranscriptPage_StaysWithItsMessageAfterRestart_AndTheAiDoesNotFindIt() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make a page", "Done");
                var id = (string)(await GetMessages()).Last()["id"];
                async Task<string> Record(string messageId) =>
                    (string)
                        JObject.Parse(
                            await Post(
                                "recordTranscriptPage",
                                new { messageId, picture = "data:image/jpeg;base64,AQI=" }
                            )
                        )["pagePicture"];
                var picture = await Record(id);
                Assert.That(await Record("of another chat"), Is.Null);
                Assert.That(
                    Directory.GetFiles(
                        AiChatApi.WorkFolders,
                        "*.jpeg",
                        SearchOption.AllDirectories
                    ),
                    Is.Empty,
                    "the AI works in that folder"
                );
                await RestartBloom(collection);
                var withPicture = (await GetMessages())
                    .Where(m => (string)m["pagePicture"] != null)
                    .ToList();
                Assert.That(withPicture.Select(m => (string)m["id"]), Is.EqualTo(new[] { id }));
                Assert.That((string)withPicture[0]["pagePicture"], Is.EqualTo(picture));
                Assert.That(File.ReadAllBytes(picture), Is.EqualTo(new byte[] { 1, 2 }));
            });

        [Test]
        public Task NewChatForAnotherBook_KeepsAllOfTheOldChatThatItOffers() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it blue", "It is blue");
                var id = (string)(await GetChats()).Single()["id"];
                RestartBloomWithoutPanel(collection);
                var folder = Path.Combine(AiChatApi.WorkFolders, id);
                var scratch = Directory.CreateDirectory(Path.Combine(folder, "work")).FullName;
                File.SetLastWriteTimeUtc(
                    Path.Combine(folder, "chat.json"),
                    DateTime.UtcNow.AddDays(-15)
                );

                await OpenBook("dog");
                await OpenChat(null);
                Assert.That(await GetPreviousChat(), Is.Not.Null);
                await _api.DeletingOldChats;

                Assert.That(Directory.Exists(scratch), Is.True);
            });

        [Test]
        public Task NewChat_DeletesTheScratchOfAnOldChat_ButNothingOfTheOneBefore() =>
            WithSavedChats(async collection =>
            {
                string MakeScratch(string chatFolder) =>
                    Directory.CreateDirectory(Path.Combine(chatFolder, "work")).FullName;
                await AskAndAnswer("Make a page", "Done");
                var before = Path.Combine(
                    AiChatApi.WorkFolders,
                    (string)(await GetChats()).Single()["id"]
                );
                var scratchBefore = MakeScratch(before);
                var old = Path.Combine(AiChatApi.WorkFolders, "old");
                var scratchOfOld = MakeScratch(old);
                File.Copy(Path.Combine(before, "chat.json"), Path.Combine(old, "chat.json"));
                File.SetLastWriteTimeUtc(
                    Path.Combine(old, "chat.json"),
                    DateTime.UtcNow.AddDays(-15)
                );

                _api.StartConversation();
                await _api.DeletingOldChats;

                Assert.That(Directory.Exists(scratchOfOld), Is.False);
                Assert.That(Directory.Exists(old), Is.True, "there is room for it");
                Assert.That(Directory.Exists(scratchBefore), Is.True);
            });

        [Test]
        public Task OpenOldChat_MarksItAsUsedAtOnce_SoThatAnotherBloomDoesNotDeleteIt() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make a page", "Done");
                var id = (string)(await GetChats()).Single()["id"];
                var file = Path.Combine(AiChatApi.WorkFolders, id, "chat.json");
                _api.StartConversation();
                await _api.DeletingOldChats;
                var longAgo = DateTime.UtcNow.AddDays(-15);
                File.SetLastWriteTimeUtc(file, longAgo);

                // The AI's program has not started yet.
                await Post("openChat", new { id });

                Assert.That(File.GetLastWriteTimeUtc(file), Is.GreaterThan(longAgo.AddDays(14)));
            });

        /// <summary>Note what the sidebar gets, in place of sending it.</summary>
        private List<(string eventId, JObject data)> CatchWhatTheSidebarGets()
        {
            var got = new List<(string eventId, JObject data)>();
            _api.Send = (context, eventId, data) =>
            {
                lock (got)
                    got.Add((eventId, data));
            };
            return got;
        }

        [Test]
        public void AnswerInManyPieces_SidebarGetsTheLatestTextOnce_AndInOrder()
        {
            var got = CatchWhatTheSidebarGets();
            foreach (var text in new[] { "H", "He", "Hello" })
                _api.OnText(_assistant, "a", text);
            _api.OnPermissionNeeded(_assistant, "p", "Delete x", "del x");

            Assert.That(
                got.Select(g => (string)g.data["message"]["text"]),
                Is.EqualTo(new[] { "Hello", "Delete x" })
            );
        }

        [Test]
        public void PieceOfAnAnswer_ReachesTheSidebarWithoutAnythingAfterIt()
        {
            var got = CatchWhatTheSidebarGets();
            _api.OnText(_assistant, "a", "Hello");
            Assert.That(
                SpinWait.SpinUntil(
                    () =>
                    {
                        lock (got)
                            return got.Count == 1;
                    },
                    TimeSpan.FromSeconds(20)
                ),
                Is.True
            );
        }

        [Test]
        public void NewConversation_TellsTheSidebarWhichAiItIsWith()
        {
            var original = Settings.Default.AiChatAssistant;
            try
            {
                Settings.Default.AiChatAssistant = "codex";
                var got = CatchWhatTheSidebarGets();
                _api.LeaveConversation(kNoSnapshots, kNoBooks);
                Assert.That(
                    (string)got.Single(g => g.eventId == "conversationStarted").data["assistant"],
                    Is.EqualTo("codex")
                );
            }
            finally
            {
                Settings.Default.AiChatAssistant = original;
            }
        }

        [TestCase(true)]
        [TestCase(false)]
        public void ProblemReportAboutARequest_LeavesOutWhatWasPostedToTheChat(bool toChat)
        {
            var registration = toChat
                ? _handler.GetRegistrationForTests("aichat/send")
                : new EndpointRegistration();
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiChat/send",
                HttpMethods.Post
            )
            {
                RequestContentType = "application/json",
            };
            info.SetPostJson("{\"text\":\"secret words\"}");
            var exception = new ApplicationException("disk full");

            ApiRequest.AddDetails(exception, registration, new ApiRequest(info, null, null));

            Assert.That(exception.Data.Contains("Raw Url"), Is.True, "sanity check");
            Assert.That(
                exception.Data.Values.Cast<object>().Any(v => v.ToString().Contains("secret")),
                Is.EqualTo(!toChat)
            );
        }

        [TestCase(true, "available")]
        [TestCase(false, "changedSince")]
        public async Task Undo_DidNotHappen_SendsNoEvent(bool goesWrong, string expectedUndo)
        {
            await AskForSomething();
            _api.EndTurn(_assistant, null, Snapshots("before", "done"), kNoBooks);
            _events.Clear();
            _api.PutBooksBack = (message, overwrite) =>
                goesWrong ? throw new ApplicationException("Bloom is busy") : false;

            Assert.That(await PressUndo(), Is.EqualTo(expectedUndo));

            Assert.That(_events, Is.Empty);
        }

        private async Task<string> GetFeedback(string messageId) =>
            (string)(await GetMessages()).Single(m => (string)m["id"] == messageId)["feedback"];

        [Test]
        public async Task Feedback_SendsAnEventAboutTheRequest_AndAnotherOnlyForAChangeOfMind()
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "I'll do it");
            _api.OnText(_assistant, "b", "Done");
            Assert.That(await GetFeedback("b"), Is.Null, "it has not finished");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            Assert.That(await GetFeedback("a"), Is.Null);
            Assert.That(await GetFeedback("b"), Is.EqualTo("offered"));
            var request = TakeIds(_events.Single().properties);

            foreach (var feeling in new[] { "sad", "sad", "happy" })
            {
                await Post("feedback", new { id = "b", feeling });
                Assert.That(await GetFeedback("b"), Is.EqualTo(feeling));
            }

            var feedback = _events.Where(e => e.name == "Assistant Feedback").ToList();
            Assert.That(
                feedback.Select(e => e.properties["feeling"]),
                Is.EqualTo(new[] { "sad", "happy" })
            );
            Assert.That(TakeIds(feedback[0].properties), Is.EqualTo(request));
            var expected = PropertiesOfWork;
            expected["feeling"] = "sad";
            Assert.That(feedback[0].properties, Is.EquivalentTo(expected));
        }

        [TestCase(true)]
        [TestCase(false)]
        public async Task Feedback_NotOfferedForAnAnswerThatWasCutShort(bool stopped)
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "I'll do it");
            if (stopped)
                await Request("stop", HttpMethods.Post);
            _api.EndTurn(_assistant, stopped ? null : "No credit", kNoSnapshots, kNoBooks);
            Assert.That(await GetFeedback("a"), Is.Null);
        }

        [Test]
        public async Task ReportProblem_ShowsTheReportWithTheConversationAndTheIds()
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            var request = TakeIds(_events.Single().properties);
            string details = null;
            string attached = null;
            using var shown = new ManualResetEventSlim();
            _api.ShowProblemReport = (d, files) =>
            {
                details = d;
                attached = File.ReadAllText(files.Single());
                shown.Set();
            };

            await Post("reportProblem", new { id = "a" });

            Assert.That(shown.Wait(TimeSpan.FromSeconds(20)), Is.True);
            Assert.That(details, Does.Contain(request.request).And.Contain(request.conversation));
            Assert.That(attached, Does.Contain(kRequestText).And.Contain("Done"));
        }

        /// <summary>Click on the sad face of the last answer, and return what the report would have.</summary>
        private async Task<(string details, string[] texts)> ReportLastAnswer()
        {
            var id = (string)(await GetMessages()).Last()["id"];
            (string, string[]) report = default;
            using var shown = new ManualResetEventSlim();
            _api.ShowProblemReport = (details, files) =>
            {
                report = (details, files.Select(File.ReadAllText).ToArray());
                shown.Set();
            };
            await Post("reportProblem", new { id });
            Assert.That(shown.Wait(TimeSpan.FromSeconds(20)), Is.True);
            return report;
        }

        [Test]
        public Task ReportProblem_CannotMakeTheTranscript_TheReportSaysWhy() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                using var locked = File.Open(
                    _sessionFile,
                    FileMode.Open,
                    FileAccess.Read,
                    FileShare.None
                );

                var report = await ReportLastAnswer();

                Assert.That(report.texts, Is.Empty);
                Assert.That(report.details, Does.Match(@"\nThe transcript is missing: \S+"));
            });

        [Test]
        public Task ReportProblem_NothingUsableInTheProgramsFile_HasWhatTheSidebarShowed() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                File.WriteAllText(_sessionFile, "not JSON");

                var report = await ReportLastAnswer();

                Assert.That(report.texts.Single(), Does.Contain("It is blue"));
            });

        [TestCase(true)]
        [TestCase(false)]
        public Task ReportProblem_InAChatThatWasOpenedAgain_HasThatChat(
            bool programHasTheConversation
        ) =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                File.WriteAllText(
                    _sessionFile,
                    "{\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"from s1\"}}"
                );
                if (!programHasTheConversation)
                    File.Delete(_sessionFile);
                var id = (string)(await GetChats()).Single()["id"];
                await Request("start", HttpMethods.Post);
                _api.OnReady(_assistant);
                Assert.That(await GetTexts(), Is.Empty, "sanity check: a new chat");
                await OpenChat(id);

                var report = await ReportLastAnswer();

                Assert.That(
                    report.texts.Single(),
                    Does.Contain(programHasTheConversation ? "from s1" : "It is blue")
                );
                Assert.That(report.details, Does.Not.Contain("missing"));
            });

        [TestCase(true)]
        [TestCase(false)]
        public async Task ConversationEnds_GoesToTheDevelopersOnce_WithIdsAndFeedback(bool newChat)
        {
            await AskForSomething();
            _api.OnText(_assistant, "a", "Done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            var ids = TakeIds(_events.Single().properties);
            await Post("feedback", new { id = "a", feeling = "sad" });
            Assert.That(_sent, Is.Empty, "it goes on");

            if (newChat)
                _api.LeaveConversation(kNoSnapshots, kNoBooks);
            _api.Dispose();

            var sent = _sent.Single();
            Assert.That(sent.conversationId, Is.EqualTo(ids.conversation));
            Assert.That(
                sent.messages.Select(m => m.text),
                Is.EqualTo(new[] { kRequestText, "Done" })
            );
            Assert.That((string)sent.record["conversationId"], Is.EqualTo(ids.conversation));
            Assert.That(
                sent.record["requests"].Single(),
                Is.EqualTo(
                        new JObject
                        {
                            ["requestId"] = ids.request,
                            ["aiApp"] = "claude",
                            ["model"] = "claude-opus-5-6",
                            ["feeling"] = "sad",
                        }
                    )
                    .Using<JToken>(JToken.DeepEquals)
            );
        }

        [Test]
        public void ConversationWithoutARequestEnds_NothingGoesToTheDevelopers()
        {
            LetProgramStart();
            _api.LeaveConversation(kNoSnapshots, kNoBooks);
            Assert.That(_sent, Is.Empty);
        }

        [Test]
        public async Task Opened_SendsAnEvent()
        {
            await Request("conversation", HttpMethods.Get);
            Assert.That(_events, Is.Empty, "only a person who opens it counts");

            await Request("opened", HttpMethods.Post);

            var (name, properties) = _events.Single();
            Assert.That(name, Is.EqualTo("Assistant Open"));
            Assert.That(properties["subscriptionTier"], Is.EqualTo("Basic"));
            Assert.That(properties["readiness"], Is.EqualTo("no-subscription"));
        }

        [TestCase(0, null)]
        [TestCase(1, "less than 1 MB")]
        [TestCase(300L * 1024 * 1024, "300 MB")]
        [TestCase(1024L * 1024 * 1024 * 1229, "1.229,0 GB")]
        [TestCase(1024L * 1024 * 1229, "1,2 GB")]
        public void DescribeSize_IsInThePersonsOwnFormat(long bytes, string expected)
        {
            var original = UserCulture.Current;
            try
            {
                UserCulture.SetForTests(new System.Globalization.CultureInfo("de-DE"));
                Assert.That(AiChatApi.DescribeSize(bytes), Is.EqualTo(expected));
            }
            finally
            {
                UserCulture.SetForTests(original);
            }
        }

        /// <summary>
        /// Do something with a collection that has a snapshot, all in a scratch folder, and with an answer in the chat that
        /// offers Undo.
        /// </summary>
        private async Task WithSnapshot(Func<Task> action)
        {
            const string kStores = "BLOOM_ASSISTANT_SNAPSHOTS";
            var storesBefore = Environment.GetEnvironmentVariable(kStores);
            using var folder = new TemporaryFolder("AiChatApiTests_Snapshots");
            Environment.SetEnvironmentVariable(kStores, folder.Combine("stores"));
            try
            {
                var collection = folder.Combine("animals");
                Directory.CreateDirectory(Path.Combine(collection, "cat"));
                var settings = Path.Combine(collection, "animals.bloomCollection");
                File.WriteAllText(settings, "<Collection/>");
                File.WriteAllText(Path.Combine(collection, "cat", "meta.json"), "{}");
                File.WriteAllText(Path.Combine(collection, "cat", "cat.htm"), "<html/>");
                UseCollection(null, SubscriptionTier.Pro, settings);
                RunSnapshotTool("take", collection, "a job");
                await AskForSomething();
                _api.OnText(_assistant, "a", "Done");
                await action();
            }
            finally
            {
                Environment.SetEnvironmentVariable(kStores, storesBefore);
            }
        }

        private async Task<string> GetSizeOfSnapshots() =>
            (string)
                JObject.Parse(await Request("snapshotStorage?which=this", HttpMethods.Get))["size"];

        private static string FolderToDelete =>
            Path.Combine(Path.GetDirectoryName(SnapshotTool.StoresFolder), "snapshots to delete");

        // While this waits, the environment variable of WithSnapshot still keeps us away from the developer's own snapshots.
        private static void WaitUntilDeleted() =>
            Assert.That(
                SpinWait.SpinUntil(
                    () => !Directory.EnumerateDirectories(FolderToDelete).Any(),
                    20000
                ),
                Is.True
            );

        private async Task DeleteSnapshots(string which)
        {
            await Request("deleteSnapshots?which=" + which, HttpMethods.Post);
            WaitUntilDeleted();
        }

        [Test]
        public Task DeleteSnapshots_OfDeletedCollections_LeavesThisOneAndUndo() =>
            WithSnapshot(async () =>
            {
                _api.EndTurn(_assistant, null, Snapshots("before", "done"), kNoBooks);
                // So that this can wait for the process that FinishDeleting starts.
                Directory.CreateDirectory(Path.Combine(FolderToDelete, "Dogs-abc123"));
                await DeleteSnapshots("deleted");
                Assert.That(await GetSizeOfSnapshots(), Is.EqualTo("less than 1 MB"));
                Assert.That((string)(await GetMessages()).Last()["undo"], Is.EqualTo("available"));
            });

        [Test]
        public Task SnapshotStorageOfAll_DeletesWhatWasCutOff() =>
            WithSnapshot(async () =>
            {
                Directory.CreateDirectory(Path.Combine(FolderToDelete, "Dogs-abc123", "git"));
                await Request("snapshotStorage?which=all", HttpMethods.Get);
                WaitUntilDeleted();
                Assert.That(await GetSizeOfSnapshots(), Is.EqualTo("less than 1 MB"));
            });

        [Test]
        public Task DeleteSnapshots_TheyAreGone_AndSoIsUndo() =>
            WithSnapshot(async () =>
            {
                _api.EndTurn(_assistant, null, Snapshots("before", "done"), kNoBooks);
                Assert.That((string)(await GetMessages()).Last()["undo"], Is.EqualTo("available"));
                Assert.That(await GetSizeOfSnapshots(), Is.EqualTo("less than 1 MB"));

                await DeleteSnapshots("this");

                Assert.That(await GetSizeOfSnapshots(), Is.Null);
                Assert.That((string)(await GetMessages()).Last()["undo"], Is.Null);
                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("idle"));
                await Ask("more");
                Assert.That(_assistant.Asked.Last(), Does.Contain("deleted all the snapshots"));
                // Their numbers begin again.
                _api.OnText(_assistant, "b", "Done again");
                _api.EndTurn(_assistant, null, Snapshots("before", "done"), kNoBooks);
                Assert.That((string)(await GetMessages()).Last()["undo"], Is.EqualTo("available"));
            });

        [TestCase(true, TestName = "DeleteSnapshots_WhileTheAiWorks_DeletesNothing")]
        [TestCase(false, TestName = "DeleteSnapshots_WhileAnotherAiHasABook_DeletesNothing")]
        public Task DeleteSnapshots_WhileAnAiNeedsThem_DeletesNothing(bool isOurs) =>
            WithSnapshot(async () =>
            {
                if (!isOurs)
                {
                    _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
                    _bookLocks.Lock(new[] { ("dog", @"C:\books\dog") });
                }
                await Request("deleteSnapshots?which=this", HttpMethods.Post);
                Assert.That(await GetSizeOfSnapshots(), Is.EqualTo("less than 1 MB"));
            });

        // The assistants that WithSavedChats has made, the latest last.
        private readonly List<FakeAssistant> _made = new List<FakeAssistant>();

        // The file in which the pretend Claude Code keeps the conversation "s1".
        private string _sessionFile;

        /// <summary>
        /// Do something with a collection in which each new chat gets a pretend AI, whose program runs and says nothing.
        /// Claude Code is the chosen one, with an account in a scratch folder.
        /// </summary>
        private async Task WithSavedChats(Func<string, Task> action)
        {
            var assistantBefore = Settings.Default.AiChatAssistant;
            using var folder = new TemporaryFolder("AiChatApiTests_SavedChats");
            try
            {
                _made.Clear();
                _opened.Clear();
                Settings.Default.AiChatAssistant = "claude";
                AiProgram.Get("claude").ChosenAccount = folder.FolderPath;
                _sessionFile = folder.Combine("projects", "books", "s1.jsonl");
                Directory.CreateDirectory(Path.GetDirectoryName(_sessionFile));
                File.WriteAllText(_sessionFile, "{}");
                var collection = folder.Combine("animals");
                Directory.CreateDirectory(collection);
                await RestartBloom(collection);
                await action(collection);
            }
            finally
            {
                _api.Dispose();
                Settings.Default.AiChatAssistant = assistantBefore;
                // Not what it was before: test runs at the same time share the settings file, so that can be
                // the scratch folder of another run.
                Settings.Default.AiChatAccounts = "";
                Settings.Default.Save();
            }
        }

        // The collections that the chat had Bloom open, each with the book to select.
        private readonly List<(string collection, string book)> _opened =
            new List<(string collection, string book)>();

        /// <summary>Close the collection, open one in a new Bloom, and open the panel.</summary>
        private async Task RestartBloom(string collection)
        {
            RestartBloomWithoutPanel(collection);
            await OpenChat(null);
        }

        private void RestartBloomWithoutPanel(string collection)
        {
            UseCollection(
                null,
                SubscriptionTier.Pro,
                Path.Combine(collection, Path.GetFileName(collection) + ".bloomCollection")
            );
            _api.CreateAssistant = (program, listener) =>
            {
                _made.Add(_assistant = new FakeAssistant(program.Id));
                return _assistant;
            };
            _api.OpenCollection = (settingsFile, book) => _opened.Add((settingsFile, book));
        }

        private async Task OpenChat(string id)
        {
            await Post("openChat", new { id });
            _api.OnReady(_assistant);
        }

        /// <summary>Have the AI answer a request, in the conversation that the program calls "s1".</summary>
        private async Task AskAndAnswer(string text, string answer)
        {
            await Ask(text);
            _assistant.SessionId = "s1";
            _api.OnText(_assistant, Guid.NewGuid().ToString(), answer);
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
        }

        private async Task<string[]> GetTexts() =>
            (await GetMessages()).Select(m => (string)m["text"]).ToArray();

        private async Task<JArray> GetChats() =>
            JArray.Parse(await Request("chats", HttpMethods.Get));

        [TestCase(true)]
        [TestCase(false)]
        public Task Restart_ShowsTheLastChat_AndItsAiGoesOnOnlyWhenThePersonAsks(
            bool programHasTheConversation
        ) =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                if (!programHasTheConversation)
                    File.Delete(_sessionFile);

                await RestartBloom(collection);

                Assert.That(await GetTexts(), Is.EqualTo(new[] { "Make it blue", "It is blue" }));
                Assert.That(_assistant.Asked, Is.EqualTo(new[] { "usage" }), "nothing for a model");
                Assert.That(
                    _assistant.SessionId,
                    Is.EqualTo(programHasTheConversation ? "s1" : null)
                );

                await Ask("And bigger");

                var sent = _assistant.Asked.Last();
                Assert.That(sent, Does.EndWith("And bigger"));
                Assert.That(sent.Contains(kFirstPage), Is.EqualTo(!programHasTheConversation));
                Assert.That(sent.Contains("It is blue"), Is.EqualTo(!programHasTheConversation));
                Assert.That(
                    sent.Contains("I have opened this chat again"),
                    Is.EqualTo(programHasTheConversation)
                );
            });

        [Test]
        public Task Chats_AreThoseOfThisCollection_WithTheirNames_TheLatestFirst() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue\nplease", "I read.\n<!--name:Blue cat-->");
                Assert.That(
                    await GetTexts(),
                    Is.EqualTo(new[] { "Make it blue\nplease", "I read." })
                );
                await Request("start", HttpMethods.Post);
                _api.OnReady(_assistant);
                Assert.That(await GetTexts(), Is.Empty);
                Assert.That((await GetChats()).Count, Is.EqualTo(1), "nothing said in the new one");
                await AskAndAnswer("Make a quiz\nplease", "I read.");

                async Task<string[]> GetNames() =>
                    (await GetChats()).Select(c => (string)c["name"]).ToArray();
                Assert.That(await GetNames(), Is.EqualTo(new[] { "Make a quiz", "Blue cat" }));

                // The first goes on, so it is the latest.
                await OpenChat((string)(await GetChats())[1]["id"]);
                Assert.That((string)(await GetConversation())["name"], Is.EqualTo("Blue cat"));
                Assert.That(await GetNames(), Is.EqualTo(new[] { "Make a quiz", "Blue cat" }));
                await AskAndAnswer("And bigger", "Done");
                Assert.That(await GetNames(), Is.EqualTo(new[] { "Blue cat", "Make a quiz" }));

                await RestartBloom(Path.Combine(Path.GetDirectoryName(collection), "plants"));
                Assert.That(await GetNames(), Is.Empty);
                Assert.That(await GetTexts(), Is.Empty);
            });

        private const string kPageOfBook = "https://bloomlibrary.org/book/o6ey7DCHpP";

        /// <summary>Click "Switch and continue".</summary>
        private Task<string> ClickSwitch(string address) => Post("correctBook", new { address });

        [Test]
        public Task CorrectBook_ChatGoesOnInTheNewCollection_AndCanReturn() =>
            WithSavedChats(async collection =>
            {
                var settingsFile = Path.Combine(collection, "animals.bloomCollection");
                File.WriteAllText(settingsFile, "");
                var newCollection = Path.Combine(Path.GetDirectoryName(collection), "The cat");
                var newSettingsFile = Path.Combine(newCollection, "The cat.bloomCollection");
                var bookFolder = Path.Combine(newCollection, "cat");
                Directory.CreateDirectory(bookFolder);
                File.WriteAllText(
                    Path.Combine(bookFolder, "meta.json"),
                    "{\"bookInstanceId\":\"cat\"}"
                );
                Settings.Default.CurrentBookPath = Path.Combine(collection, "dog");
                await AskAndAnswer("Correct the cat", "I will get it.");
                _api.DownloadToCorrect = book =>
                {
                    Assert.That(book, Is.EqualTo(new BookToCorrect("o6ey7DCHpP", false)));
                    return (newSettingsFile, bookFolder);
                };

                Assert.That(await ClickSwitch(kPageOfBook), Is.EqualTo("true"));

                Assert.That(_opened, Is.EqualTo(new[] { (newSettingsFile, bookFolder) }));
                RestartBloomWithoutPanel(newCollection);
                Assert.That(await Request("mustOpen", HttpMethods.Get), Is.EqualTo("true"));
                await OpenChat(null);
                Assert.That(await Request("mustOpen", HttpMethods.Get), Is.EqualTo("false"));

                var sent = _assistant.Asked.Last();
                Assert.That(sent, Does.StartWith("send ").And.Contain(kFirstPage));
                Assert.That(sent, Does.Contain("Correct the cat"), "what was said");
                Assert.That(sent, Does.Contain($"The book is in {bookFolder}."));
                Assert.That(_assistant.SessionId, Is.Null);
                Assert.That(
                    (await GetTexts()).Take(2),
                    Is.EqualTo(new[] { "Correct the cat", "I will get it." })
                );
                Assert.That((string)(await GetMessages()).Last()["kind"], Is.EqualTo("note"));
                Assert.That((string)(await GetConversation())["returnTo"], Is.EqualTo("animals"));
                // It is a chat about the book, so it stays when the person opens that.
                await OpenBook("cat");
                Assert.That(_made.Last(), Is.SameAs(_assistant));
                _api.OnText(_assistant, "done", "It is done.");
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);

                File.Delete(settingsFile);
                Assert.That((string)(await GetConversation())["returnTo"], Is.Null);
                await Request("returnToCollection", HttpMethods.Post);
                Assert.That(_opened.Count, Is.EqualTo(1), "it is gone");

                File.WriteAllText(settingsFile, "");
                await Request("returnToCollection", HttpMethods.Post);
                Assert.That(
                    _opened.Last(),
                    Is.EqualTo((settingsFile, Path.Combine(collection, "dog")))
                );
                RestartBloomWithoutPanel(collection);
                Assert.That(await Request("mustOpen", HttpMethods.Get), Is.EqualTo("true"));
                await OpenChat(null);

                Assert.That((await GetTexts()).Last(), Is.EqualTo("It is done."));
                Assert.That(_assistant.Asked, Is.EqualTo(new[] { "usage" }), "nothing for a model");
                Assert.That((string)(await GetConversation())["returnTo"], Is.Null);
            });

        [Test]
        public Task CorrectBook_Undo_IsNotOfferedInTheOtherCollection() =>
            WithSavedChats(async collection =>
            {
                await Ask("Make it blue");
                _api.OnText(_assistant, "a", "It is blue");
                _api.EndTurn(_assistant, null, Snapshots("done"), kNoBooks);
                Assert.That((string)(await GetMessages()).Last()["undo"], Is.EqualTo("available"));
                var other = Path.Combine(Path.GetDirectoryName(collection), "other");
                var book = Path.Combine(other, "cat");
                Directory.CreateDirectory(book);
                File.WriteAllText(Path.Combine(book, "meta.json"), "{\"bookInstanceId\":\"cat\"}");
                _api.DownloadToCorrect = _ => (Path.Combine(other, "other.bloomCollection"), book);
                await ClickSwitch(kPageOfBook);
                await RestartBloom(other);
                Assert.That((await GetTexts()).First(), Is.EqualTo("Make it blue"));
                Assert.That((await GetMessages()).All(m => (string)m["undo"] == null));
            });

        [TestCase(kPageOfBook, "no internet")]
        [TestCase("https://example.com/book/o6ey7DCHpP", "is not the page of a book")]
        public Task CorrectBook_CannotGetIt_StaysAndSaysWhy(string address, string why) =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Correct the cat", "I will get it.");
                _api.DownloadToCorrect = _ => throw new ApplicationException("no internet");

                Assert.That(await ClickSwitch(address), Is.EqualTo("false"));

                Assert.That(_opened, Is.Empty);
                Assert.That((await GetTexts()).Last(), Does.Contain(why));
                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("idle"));
                await Ask("Try again");
                Assert.That(_assistant.Asked.Last(), Does.Contain(why).And.EndWith("Try again"));
            });

        /// <summary>
        /// Have the AI offer to upload a book of the collection, and click "Upload to Bloom Library".
        /// </summary>
        /// <param name="upload">takes the place of the upload</param>
        private async Task<string> ClickUpload(
            string collection,
            Func<string, UploadResult> upload,
            string email = "ann@example.com"
        )
        {
            var book = Path.Combine(collection, "The cat");
            Directory.CreateDirectory(book);
            File.WriteAllText(Path.Combine(book, "The cat.htm"), "<html/>");
            File.WriteAllText(Path.Combine(book, "meta.json"), "{\"bookInstanceId\":\"cat\"}");
            await AskAndAnswer("Upload the cat", $"Here it is.\n<!--upload:{book}-->");
            _api.SaveLogin = () => email;
            _api.UploadBook = upload;
            return await Post("uploadBook", new { folder = book });
        }

        [Test]
        public Task UploadBook_TheChatAndTheAiHearTheAddress_AndTheAiGoesOn() =>
            WithSavedChats(async collection =>
            {
                const string kPage = "https://bloomlibrary.org/my-books/book/a1";
                var uploaded = new List<string>();
                string statusMeanwhile = null;

                var reply = await ClickUpload(
                    collection,
                    folder =>
                    {
                        uploaded.Add(folder);
                        statusMeanwhile = (string)GetConversation().Result["status"];
                        return new UploadResult(kPage);
                    }
                );

                Assert.That(reply, Is.EqualTo("true"));
                Assert.That(uploaded, Is.EqualTo(new[] { Path.Combine(collection, "The cat") }));
                Assert.That(statusMeanwhile, Is.EqualTo("undoing"), "the AI cannot start");
                var message = (await GetMessages()).Last();
                Assert.That((string)message["kind"], Is.EqualTo("note"));
                Assert.That((string)message["text"], Does.Contain(kPage));
                Assert.That(_assistant.Asked.Last(), Does.StartWith("send ").And.Contain(kPage));
                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("working"));
            });

        [TestCase("ann@example.com", "It has no title.")]
        [TestCase(null, "nobody is signed in")]
        public Task UploadBook_Fails_TheChatAndTheAiHearWhy_AndTheAiGoesOn(
            string email,
            string why
        ) =>
            WithSavedChats(async collection =>
            {
                var reply = await ClickUpload(
                    collection,
                    folder =>
                        email == null
                            ? throw new ApplicationException("began an upload")
                            : new UploadResult(null, why, "All of it"),
                    email
                );

                Assert.That(reply, Is.EqualTo("false"));
                var message = (await GetMessages()).Last();
                Assert.That((string)message["kind"], Is.EqualTo("problem"));
                Assert.That((string)message["text"], Does.Contain(why));
                Assert.That(_assistant.Asked.Last(), Does.StartWith("send ").And.Contain(why));
                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("working"));
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
                Assert.That(
                    _events.Last(e => e.name == "Assistant Request").properties["request"],
                    Is.Empty,
                    "what Bloom said must not get into analytics"
                );
            });

        [Test]
        public Task UploadBook_WhileTheAiWorks_IsRefused() =>
            WithSavedChats(async collection =>
            {
                await Ask("Make it blue");
                _api.UploadBook = _ => throw new ApplicationException("began an upload");
                Assert.That(
                    await Post("uploadBook", new { folder = Path.Combine(collection, "cat") }),
                    Is.EqualTo("false")
                );
                Assert.That(await GetTexts(), Is.EqualTo(new[] { "Make it blue" }));
            });

        [Test]
        public async Task UploadAgreements_AreThoseOfTheUploadCommand() =>
            Assert.That(
                JArray.Parse(await Request("uploadAgreements", HttpMethods.Get)).Values<string>(),
                Is.EqualTo(CommandLineBookUploader.Agreements)
            );

        [TestCase(true)]
        [TestCase(false)]
        public Task Chats_OfACollectionWithTheSameId_AreThoseOfThisOneOnlyIfItMoved(bool isCopy) =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                var chats = AiChatApi.WorkFolders;
                var id = SavedAiChat.FindAll(chats, null, collection).Single().collectionId;
                Assert.That(id, Is.Not.Null.And.Not.Empty, "sanity check");
                if (!isCopy)
                    Directory.Delete(collection, true);

                Assert.That(
                    SavedAiChat.FindAll(chats, id, collection + " 2").Count,
                    Is.EqualTo(isCopy ? 0 : 1)
                );
            });

        [Test]
        public Task Stop_AiWithoutALockDoesNotStop_ItsProgramEnds() =>
            WithSavedChats(async collection =>
            {
                _api.WaitForStop = () => Task.CompletedTask;
                await _api.Stop();
                Assert.That(await GetTexts(), Is.Empty, "it was not at work");

                await Ask("Make it blue");
                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("working"));
                await _api.Stop();

                Assert.That((string)(await GetConversation())["status"], Is.EqualTo("off"));
                Assert.That((await GetTexts()).Last(), Does.Contain("did not stop"));
            });

        [TestCase(true, "claude")]
        [TestCase(false, "gemini")]
        public Task OpenChat_OfAnotherAi_UsesThatOneIfItIsStillHere_AndTheChoiceStays(
            bool isStillHere,
            string expected
        ) =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                await Post("choose", new { assistant = "gemini", account = "" });
                Assert.That(_assistant.Program.Id, Is.EqualTo("gemini"), "sanity check");
                if (!isStillHere)
                    _api.FindExe = program =>
                        program.Id == "claude"
                            ? null
                            : Path.Combine(Environment.SystemDirectory, "cmd.exe");

                await OpenChat((string)(await GetChats()).Single()["id"]);

                Assert.That(_assistant.Program.Id, Is.EqualTo(expected));
                Assert.That(_assistant.SessionId, Is.EqualTo(isStillHere ? "s1" : null));
                var conversation = await GetConversation();
                Assert.That((string)conversation["assistant"], Is.EqualTo("gemini"));
                Assert.That((string)conversation["models"]["assistant"], Is.EqualTo(expected));
                Assert.That(Settings.Default.AiChatAssistant, Is.EqualTo("gemini"));
            });

        [Test]
        public Task OpenChat_TheOneThatIsOpen_StartsItsAiAgainOnlyIfThatHasStopped() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                var id = (string)(await GetChats()).Single()["id"];
                await OpenChat(id);
                Assert.That(_made.Count, Is.EqualTo(1));

                _api.EndChat(_assistant, "it crashed", kNoSnapshots, kNoBooks);
                await OpenChat(null);

                Assert.That(_made.Count, Is.EqualTo(2));
                Assert.That(
                    await GetTexts(),
                    Is.EqualTo(new[] { "Make it blue", "It is blue", "it crashed" })
                );
            });

        [TestCase(true)]
        [TestCase(false)]
        public Task ProgramOfTheAiExits_WhatStillWaited_GoesToTheAiOfTheSameChat_OrBackIntoTheBox(
            bool sameChat
        ) =>
            WithSavedChats(async collection =>
            {
                await Ask("Make it blue");
                await Ask("And bigger");
                _api.EndChat(_assistant, "it crashed", kNoSnapshots, kNoBooks);

                if (sameChat)
                    await OpenChat(null);
                else
                {
                    await Request("start", HttpMethods.Post);
                    _api.OnReady(_assistant);
                }

                Assert.That(_made.Count, Is.EqualTo(2), "sanity check");
                Assert.That(
                    _assistant.Asked.Count(a => a.EndsWith("And bigger", StringComparison.Ordinal)),
                    Is.EqualTo(sameChat ? 1 : 0)
                );
                Assert.That(
                    (string)(await GetConversation()).SelectToken("unsent.text"),
                    Is.EqualTo(sameChat ? null : "And bigger")
                );
            });

        [TestCase(true)]
        [TestCase(false)]
        public Task Send_WhatThePersonHadTyped_IsKeptOnlyIfThatIsNotWhatWasSent(bool keepUnsent) =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "Which blue?");
                await Post(
                    "unsent",
                    new
                    {
                        id = "u",
                        text = "And big",
                        images = new string[0],
                    }
                );
                async Task<string> GetUnsent() =>
                    (string)(await GetConversation()).SelectToken("unsent.text");
                Assert.That(await GetUnsent(), Is.EqualTo("And big"), "sanity check");

                await Post(
                    "send",
                    new
                    {
                        text = "Sky",
                        images = new string[0],
                        keepUnsent,
                    }
                );

                Assert.That(await GetUnsent(), Is.EqualTo(keepUnsent ? "And big" : null));
            });

        private void SelectBook(string id)
        {
            var book = new Mock<Bloom.Book.Book>();
            book.Setup(b => b.FolderPath).Returns(@"C:\books\" + id);
            book.Setup(b => b.BookInfo).Returns(new BookInfo("no such folder", false) { Id = id });
            _bookSelection.SelectBook(book.Object);
        }

        /// <summary>Open a book in the Edit tab, and wait until the chat for it shows.</summary>
        private async Task OpenBook(string id)
        {
            SelectBook(id);
            _tabSelection.ActiveTab = WorkspaceTab.edit;
            var before = _assistant;
            await _api.ShowChatForBook(id);
            if (_assistant != before)
                _api.OnReady(_assistant);
        }

        /// <summary>What the button for going back to the previous chat says, or null if there is none.</summary>
        private async Task<string> GetPreviousChat()
        {
            var previous = (await GetConversation())["previousChat"];
            return previous.Type == JTokenType.Null
                ? null
                : $"{previous["name"]}, {previous["bookTitle"]}";
        }

        private async Task ContinuePreviousChat() =>
            await OpenChat((string)(await GetConversation())["previousChat"]["id"]);

        [Test]
        public Task OpenBook_AfterAChatAboutAnother_HasANewChat_AndEachBookGetsItsOwnBack() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                Assert.That(_made.Count, Is.EqualTo(1), "nobody has said anything yet");
                await AskAndAnswer("Make it blue", "It is blue");
                await OpenBook("cat");
                Assert.That(_made.Count, Is.EqualTo(1), "the chat is about this book");

                await OpenBook("dog");
                Assert.That(await GetTexts(), Is.Empty);
                Assert.That(await GetPreviousChat(), Is.EqualTo("Make it blue, The cat"));

                await OpenBook("cat");
                Assert.That(await GetTexts(), Is.EqualTo(new[] { "Make it blue", "It is blue" }));
                Assert.That(await GetPreviousChat(), Is.Null);

                await OpenBook("dog");
                await AskAndAnswer("Make a quiz", "I made it");
                await OpenBook("cat");
                Assert.That((await GetTexts())[0], Is.EqualTo("Make it blue"));
                await OpenBook("dog");
                Assert.That((await GetTexts())[0], Is.EqualTo("Make a quiz"));
            });

        [Test]
        public Task OpenBook_InTheRunningBloom_ComesFromTheChangeOfTab() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it blue", "It is blue");
                _tabSelection.ActiveTab = WorkspaceTab.collection;
                SelectBook("dog");
                _tabChanged.Raise(new TabChangedDetails { ToTab = WorkspaceTab.collection });
                _tabSelection.ActiveTab = WorkspaceTab.edit;
                _tabChanged.Raise(new TabChangedDetails { ToTab = WorkspaceTab.edit });

                Assert.That(
                    () => GetPreviousChat().Result,
                    Is.EqualTo("Make it blue, The cat").After(10000, 20)
                );
            });

        [Test]
        public Task OpenBook_AfterContinuingThePreviousChatInASecondBook_ThatChatGoesAlongToTheThird() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it landscape", "It is");
                await OpenBook("dog");
                await ContinuePreviousChat();
                Assert.That((await GetTexts())[0], Is.EqualTo("Make it landscape"));
                await OpenBook("dog");
                Assert.That((await GetTexts()).Length, Is.EqualTo(2), "it is the same book");

                await OpenBook("emu");
                Assert.That(await GetTexts(), Is.Empty, "nothing was said about the dog");
                Assert.That(await GetPreviousChat(), Is.EqualTo("Make it landscape, The cat"));

                await ContinuePreviousChat();
                await AskAndAnswer("This one too", "Done");
                await OpenBook("fox");
                Assert.That((await GetTexts()).Last(), Is.EqualTo("Done"));
                Assert.That(await GetPreviousChat(), Is.Null);
            });

        [Test]
        public Task OpenBook_NewChatThatThePersonAskedFor_Stays_AndOffersNoOther() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it blue", "It is blue");
                await OpenBook("cat");
                await Request("start", HttpMethods.Post);
                _api.OnReady(_assistant);
                foreach (var book in new[] { "dog", "cat" })
                {
                    await OpenBook(book);
                    Assert.That(await GetTexts(), Is.Empty);
                    Assert.That(await GetPreviousChat(), Is.Null);
                }

                await OpenBook("dog");
                await AskAndAnswer("Make a quiz", "I made it");
                await OpenBook("cat");
                Assert.That((await GetTexts())[0], Is.EqualTo("Make it blue"));
            });

        [Test]
        public Task NewChatOfBloom_WhoseAiEnds_StartedAgain_StillOffersThePreviousChat() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it blue", "It is blue");
                await OpenBook("dog");
                _api.OnExited(_assistant, "It broke");
                await OpenChat(null);
                Assert.That(await GetPreviousChat(), Is.EqualTo("Make it blue, The cat"));
            });

        [Test]
        public Task OpenBook_AfterAChatInTheCollectionTab_KeepsIt_AlsoWithABookSelectedThere() =>
            WithSavedChats(async collection =>
            {
                SelectBook("cat");
                await AskAndAnswer("What is a big book?", "A book for a class");
                await OpenBook("dog");
                Assert.That((await GetTexts()).Length, Is.EqualTo(2));
            });

        [Test]
        public Task OpenBook_WhileTheAiWorks_KeepsTheChat_UntilTheNextTime() =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await Ask("Make it blue");
                await OpenBook("dog");
                _api.OnPermissionNeeded(_assistant, "p", "run it", "dir");
                await OpenBook("dog");
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
                Assert.That((await GetTexts())[0], Is.EqualTo("Make it blue"));

                await OpenBook("dog");
                Assert.That(await GetPreviousChat(), Is.EqualTo("Make it blue, The cat"));
            });

        [TestCase("And big", false, true)]
        [TestCase("", true, true)]
        [TestCase("", false, false)]
        public Task OpenBook_WithSomethingTypedOrPastedAndNotSent_KeepsTheChat(
            string text,
            bool hasPicture,
            bool stays
        ) =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it blue", "It is blue");
                await Post(
                    "unsent",
                    new
                    {
                        id = "u",
                        text,
                        images = hasPicture
                            ? new[] { "data:image/png;base64,AA==" }
                            : new string[0],
                    }
                );
                await OpenBook("dog");
                Assert.That((await GetTexts()).Length, Is.EqualTo(stays ? 2 : 0));
            });

        [Test]
        public Task BooksThatTheAiChangesOrMakes_AreThoseOfTheChatToo() =>
            WithSavedChats(async collection =>
            {
                void MakeBook(string id)
                {
                    var folder = Directory.CreateDirectory(Path.Combine(collection, id)).FullName;
                    File.WriteAllText(
                        Path.Combine(folder, "meta.json"),
                        $"{{\"bookInstanceId\":\"{id}\"}}"
                    );
                }
                HashSet<string> GetBooks() =>
                    SavedAiChat.FindAll(AiChatApi.WorkFolders, null, collection).Single().books;
                MakeBook("already there");

                await Ask("Make it blue");
                _bookLocks.Lock(
                    new[] { ("cat", Path.Combine(collection, "cat")) },
                    null,
                    _bookLocks.WorkingChatId
                );
                _bookLocks.Lock(new[] { ("of another AI", Path.Combine(collection, "other")) });
                Assert.That(GetBooks(), Is.EquivalentTo(new[] { "cat" }));

                MakeBook("made");
                // Nobody can read the file of this one.
                Directory.CreateDirectory(Path.Combine(collection, "half made", "meta.json"));
                // Bloom does this when the person changes the title of another book meanwhile.
                Directory.Move(
                    Path.Combine(collection, "already there"),
                    Path.Combine(collection, "new title")
                );
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
                Assert.That(GetBooks(), Is.EquivalentTo(new[] { "cat", "made" }));
            });

        [TestCase("dog", "Make it blue, The cat")]
        [TestCase("cat", null)]
        public Task OpenThePanel_WithABookInTheEditTab_TheLastChatShowsOnlyIfItFits(
            string book,
            string expectedPrevious
        ) =>
            WithSavedChats(async collection =>
            {
                await OpenBook("cat");
                await AskAndAnswer("Make it blue", "It is blue");
                await RestartBloom(collection);
                Assert.That((await GetTexts()).Length, Is.EqualTo(2), "in the Collection tab");

                RestartBloomWithoutPanel(collection);
                await OpenBook(book);
                Assert.That(await GetTexts(), Is.Empty, "no chat is open yet");
                await OpenChat(null);

                Assert.That(await GetPreviousChat(), Is.EqualTo(expectedPrevious));
                Assert.That(
                    (await GetTexts()).Length,
                    Is.EqualTo(expectedPrevious == null ? 2 : 0)
                );
            });

        [Test]
        public Task DamagedFiles_AreSkipped() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                await Post(
                    "unsent",
                    new
                    {
                        id = "u",
                        text = "And big",
                        images = new string[0],
                    }
                );
                var unsent = Directory.GetFiles(AiChatApi.WorkFolders, "unsent in *").Single();
                File.WriteAllText(unsent, "{\"id\": ");
                var damaged = Path.Combine(AiChatApi.WorkFolders, "damaged");
                Directory.CreateDirectory(damaged);
                File.WriteAllText(Path.Combine(damaged, "chat.json"), "");

                await RestartBloom(collection);

                Assert.That(await GetTexts(), Is.EqualTo(new[] { "Make it blue", "It is blue" }));
            });

        [Test]
        public Task Restart_WhileTheAiWaitsForPermission_ItWasRefused() =>
            WithSavedChats(async collection =>
            {
                await Ask("Make it blue");
                _api.OnPermissionNeeded(_assistant, "p", "Delete x", "del x");
                await RestartBloom(collection);
                Assert.That((string)(await GetMessages()).Last()["answer"], Is.EqualTo("refused"));
            });

        [Test]
        public Task Restart_KeepsWhatThePersonTypedAndDidNotSend_ForThisCollection() =>
            WithSavedChats(async collection =>
            {
                async Task<string> GetUnsent() =>
                    (string)(await GetConversation()).SelectToken("unsent.text");
                await Post(
                    "unsent",
                    new
                    {
                        id = "u",
                        text = "Make it bl",
                        images = new string[0],
                    }
                );

                await RestartBloom(Path.Combine(Path.GetDirectoryName(collection), "plants"));
                Assert.That(await GetUnsent(), Is.Null);
                // Another with the same name.
                await RestartBloom(Path.Combine(collection, "animals"));
                Assert.That(await GetUnsent(), Is.Null);
                await RestartBloom(collection);
                Assert.That(await GetUnsent(), Is.EqualTo("Make it bl"));

                await Ask("Make it blue");
                await RestartBloom(collection);
                Assert.That(await GetUnsent(), Is.Null);
            });

        [Test]
        public Task OldChat_GoesToTheDevelopersAgain_OnlyWhenItWentOn_InPlaceOfTheEarlierCopy() =>
            WithSavedChats(async collection =>
            {
                await AskAndAnswer("Make it blue", "It is blue");
                await RestartBloom(collection);
                var first = _sent.Single();
                await RestartBloom(collection);
                Assert.That(_sent.Count, Is.EqualTo(1), "only looked at");

                await AskAndAnswer("And bigger", "It is bigger");
                await RestartBloom(collection);

                Assert.That(_sent.Count, Is.EqualTo(2));
                Assert.That(_sent[1].conversationId, Is.EqualTo(first.conversationId));
                Assert.That(_sent[1].secret, Is.EqualTo(first.secret));
                Assert.That(_sent[1].record["requests"].Count(), Is.EqualTo(2));
            });

        [Test]
        public Task Feedback_InAnOldChat_IsAboutTheRequestOfThatTime() =>
            WithSavedChats(async collection =>
            {
                await Ask("Make it blue");
                _assistant.HasPlan("Claude Team");
                _api.OnText(_assistant, "a", "It is blue");
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
                var request = TakeIds(_events.Single().properties);
                _events.Clear();
                await RestartBloom(collection);

                await Post("feedback", new { id = "a", feeling = "happy" });

                var (_, properties) = _events.Single();
                Assert.That(TakeIds(properties), Is.EqualTo(request));
                Assert.That(properties["aiPlan"], Is.EqualTo("team"));
            });

        [Test]
        public Task Undo_InAnOldChat_IsThereAsLongAsTheSnapshotIs() =>
            WithSavedChats(async _ =>
                await WithSnapshot(async () =>
                {
                    // This chat, unlike that of WithSnapshot, is one that is saved.
                    var folder = Environment.GetEnvironmentVariable("BLOOM_ASSISTANT_SNAPSHOTS");
                    var collection = Path.Combine(Path.GetDirectoryName(folder), "animals");
                    // Until it has started, Bloom can still take the snapshot that we make below for an old one.
                    await RestartAndWaitForStart(collection);
                    await Ask("Make it blue");
                    var chat = (string)(await GetChats()).Single()["id"];
                    File.WriteAllText(Path.Combine(collection, "cat", "cat.htm"), "<html>b</html>");
                    RunSnapshotTool("done", collection, "blue", "--chat", chat);
                    _api.OnText(_assistant, "a", "It is blue");
                    _api.EndTurn(_assistant, null, SnapshotTool.List(collection, chat), kNoBooks);
                    async Task<string> GetUndo() =>
                        (string)(await GetMessages()).Single(m => (string)m["id"] == "a")["undo"];
                    Assert.That(await GetUndo(), Is.EqualTo("available"));

                    await RestartAndWaitForStart(collection);
                    Assert.That(await GetUndo(), Is.EqualTo("available"));
                    int? snapshot = null;
                    string chatOfWork = null;
                    _api.PutBooksBack = (message, overwrite) =>
                    {
                        (snapshot, chatOfWork) = (message.SnapshotBefore, message.ChatId);
                        return false;
                    };
                    await Post("undo", new { id = "a", overwriteLaterEdits = false });
                    Assert.That(
                        SpinWait.SpinUntil(() => chatOfWork != null, TimeSpan.FromSeconds(20)),
                        Is.True
                    );
                    Assert.That(chatOfWork, Is.EqualTo(chat));
                    Assert.That(snapshot, Is.EqualTo(1));

                    _api.Dispose();
                    SnapshotTool.Delete("this", collection);
                    RunSnapshotTool("take", collection, "another job");
                    await RestartAndWaitForStart(collection);
                    Assert.That(await GetUndo(), Is.Null);
                })
            );

        /// <summary>RestartBloom, and wait until Bloom has looked at the snapshots, which it does before it starts the AI.</summary>
        private async Task RestartAndWaitForStart(string collection)
        {
            await RestartBloom(collection);
            Assert.That(
                SpinWait.SpinUntil(() => _assistant.HasStarted, TimeSpan.FromSeconds(20)),
                Is.True
            );
        }

        private static void RunSnapshotTool(params string[] arguments)
        {
            using var process = Process.Start(
                SnapshotTool.GetStartInfo("snapshot/snapshot.mjs", arguments)
            );
            var errors = process.StandardError.ReadToEnd();
            process.WaitForExit();
            Assert.That(process.ExitCode, Is.EqualTo(0), errors);
        }

        [Test]
        public void Refresh_NoBooks_DoesNothing()
        {
            Assert.That(() => SnapshotTool.Refresh(new string[0]), Throws.Nothing);
        }
    }
}
