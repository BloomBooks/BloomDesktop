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
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.TeamCollection;
using Bloom.Utils;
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

        // The analytics events, in place of sending them.
        private List<(string name, Dictionary<string, string> properties)> _events;

        // The ids of conversations for which Bloom was told to make no more pictures.
        private readonly List<string> _picturesStoppedFor = new List<string>();

        // The conversations that would go to the developers if the person has turned that on.
        private List<EndedConversation> _sent;

        private class FakeAssistant : AiAssistant
        {
            public readonly List<string> Asked = new List<string>();

            public FakeAssistant()
                : base(AiProgram.Get("claude"), null) { }

            public void HasPlan(string plan) => Plan = plan;

            protected override IEnumerable<string> GetArguments(string workFolder) => new string[0];

            public override void Send(string text, IReadOnlyList<string> imagePaths) =>
                Asked.Add("send " + text);

            public override void Interrupt() => Asked.Add("interrupt");

            public override void AskForUsage() => Asked.Add("usage");

            public override void AnswerPermission(string permissionId, bool allow) =>
                Asked.Add($"answer {permissionId} {allow}");

            protected override void HandleOutput(JObject line) { }
        }

        private string _featuresBefore;

        [SetUp]
        public void Setup()
        {
            _featuresBefore = Settings.Default.EnabledExperimentalFeatures;
            TurnOn(true);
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
                new WhatBloomShows(
                    new WorkspaceTabSelection(),
                    _bookSelection,
                    new PageSelection()
                ),
                _webSocketServer,
                _bookLocks,
                null,
                _bookSelection
            )
            {
                AssistantForTests = _assistant,
                Track = (name, properties) => _events.Add((name, properties)),
                SaveOpenPage = () => true,
                StopPictures = chatId => _picturesStoppedFor.Add(chatId),
                SendTranscript = conversation => _sent.Add(conversation),
            };
            _api.RegisterWithApiHandler(_handler);
        }

        [TearDown]
        public void TearDown()
        {
            _api.Dispose();
            _bookLocks.Dispose();
            _webSocketServer.Dispose();
            Settings.Default.EnabledExperimentalFeatures = _featuresBefore;
            Settings.Default.Save();
        }

        private static void TurnOn(bool isOn) =>
            ExperimentalFeatures.SetValue(ExperimentalFeatures.kAiHelper, isOn);

        [TestCase("conversation", HttpMethods.Get)]
        [TestCase("isOpen", HttpMethods.Get)]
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

        [Test]
        public async Task TurnedOff_WhatAnAiWasDoingWhenBloomClosed_IsOfferedWhenItIsOnAgain()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            TurnOn(false);
            await Reopen(work);
            TurnOn(true);
            await Reopen(work);
            Assert.That((string)(await GetMessages()).Single()["undo"], Is.EqualTo("available"));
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
        public void ChatsGoToTheDevelopers_OnlyWhileTheAiHelperIsOnToo(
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

        /// <summary>
        /// A collection with one book, "cat", and the real snapshot tool, for tests of what an AI was doing when Bloom closed.
        /// </summary>
        private class InterruptedWork : IDisposable
        {
            public const string kChat = "c0de0002";
            private const string kStores = "CONNECT_MY_AI_SNAPSHOTS";
            private readonly TemporaryFolder _folder = new TemporaryFolder("AiChatApiTests_Work");
            private readonly string _storesBefore = Environment.GetEnvironmentVariable(kStores);
            private string Book => Path.Combine(Collection, "cat", "cat.htm");
            public string Collection => _folder.Combine("animals");
            public string SettingsFile => Path.Combine(Collection, "animals.bloomCollection");

            public InterruptedWork()
            {
                Environment.SetEnvironmentVariable(kStores, _folder.Combine("stores"));
                Directory.CreateDirectory(Path.GetDirectoryName(Book));
                File.WriteAllText(SettingsFile, "<Collection/>");
                File.WriteAllText(
                    Path.Combine(Collection, "cat", "meta.json"),
                    "{\"bookInstanceId\":\"cat\"}"
                );
                Write("before");
            }

            public void Write(string text) =>
                File.WriteAllText(
                    Book,
                    $"<html><body><div class='bloom-page' id='p'><div class='bloom-translationGroup'><div class='bloom-editable' lang='en'><p>{text}</p></div></div></div></body></html>"
                );

            public bool Has(string text) => File.ReadAllText(Book).Contains($"<p>{text}</p>");

            /// <summary>Run the snapshot tool as the AI of a conversation does.</summary>
            public void Snapshot(string command, string chat = kChat)
            {
                var start = SnapshotTool.GetStartInfo(
                    "snapshot/snapshot.mjs",
                    new[] { command, Collection, "a job" }
                );
                start.Environment["CONNECT_MY_AI_CHAT"] = chat;
                using var process = Process.Start(start);
                var errors = process.StandardError.ReadToEnd();
                process.WaitForExit();
                Assert.That(process.ExitCode, Is.EqualTo(0), errors);
            }

            public void Dispose()
            {
                Environment.SetEnvironmentVariable(kStores, _storesBefore);
                _folder.Dispose();
            }
        }

        /// <summary>Have an AI take a snapshot, lock the book, and change it.</summary>
        private void BeginWork(InterruptedWork work)
        {
            UseCollection(null, SubscriptionTier.Pro, work.SettingsFile);
            _api.WorkFolderForTests = InterruptedWork.kChat;
            _api.BookChangesForTests.NoteStartOfWork(InterruptedWork.kChat, "codex");
            _bookLocks.WorkingChatId = InterruptedWork.kChat;
            _bookLocks.Lock(
                new[] { ("cat", Path.Combine(work.Collection, "cat")) },
                InterruptedWork.kChat
            );
            work.Snapshot("take");
            work.Write("half");
        }

        /// <summary>Close the collection and open it again.</summary>
        private async Task Reopen(
            InterruptedWork work,
            SubscriptionTier tier = SubscriptionTier.Pro
        )
        {
            UseCollection(null, tier, work.SettingsFile);
            await _api.OfferInterruptedWork();
        }

        [Test]
        public async Task ClosedWhileTheAiWasChangingABook_OffersToUndoThat_UntilThePersonHasSeenIt()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            await Reopen(work, SubscriptionTier.Basic);
            Assert.That(await GetMessages(), Is.Empty, "the AI Helper does not work here");
            await Reopen(work);
            // Nobody opened the sidebar.
            await Reopen(work);

            var message = (await GetMessages()).Single();
            Assert.That((string)message["undo"], Is.EqualTo("available"));
            Assert.That(
                (string)message["text"],
                Does.Contain("Bloom closed").And.Contain("\"cat\"")
            );
            Assert.That(_assistant.Asked, Is.Empty, "it starts no AI");
            Assert.That(work.Has("half"), Is.True, "only the person decides to undo it");

            AiChatMessage toUndo = null;
            _api.PutBooksBack = (m, overwrite) =>
            {
                toUndo = m;
                return true;
            };
            _api.LeaveConversation(kNoSnapshots, kNoBooks);
            Assert.That(
                (string)(await GetMessages()).Single()["id"],
                Is.EqualTo((string)message["id"])
            );
            await Post(
                "undo",
                new JObject { ["id"] = message["id"], ["overwriteLaterEdits"] = false }
            );
            Assert.That(() => toUndo, Is.Not.Null.After(10000, 20));

            JObject PutBack() =>
                SnapshotTool.Restore(work.Collection, toUndo.ChatId, toUndo.SnapshotBefore, false);
            work.Write("the person's");
            Assert.That((bool)PutBack()["refused"], Is.True, "the person has edited it since");
            work.Write("half");
            PutBack();
            Assert.That(work.Has("before"), Is.True);

            await Reopen(work);
            Assert.That(await GetMessages(), Is.Empty, "the person has seen it");
        }

        [Test]
        public async Task ClosedAfterTheAiRecordedItsWork_ButBeforeItSaidSo_OffersToUndoThat()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            work.Snapshot("done");
            _bookLocks.ReleaseAllOf(InterruptedWork.kChat);
            // This is the person's, since the AI had given the book back.
            work.Write("the person's");
            await Reopen(work);

            var message = (await GetMessages()).Single();
            Assert.That((string)message["undo"], Is.EqualTo("available"));
            Assert.That(
                (bool)
                    SnapshotTool.Restore(work.Collection, InterruptedWork.kChat, 1, false)[
                        "refused"
                    ],
                Is.True
            );
        }

        [Test]
        public async Task ClosedWhileTheAiWasChangingABook_WhatThePersonEditsAfterOpeningAgain_IsNotTheAis()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            await Reopen(work);
            // Without having seen the offer, the person edits the book, and closes and opens the collection once more.
            work.Write("the person's");
            await Reopen(work);

            Assert.That((string)(await GetMessages()).Single()["undo"], Is.EqualTo("available"));
            Assert.That(
                (bool)
                    SnapshotTool.Restore(work.Collection, InterruptedWork.kChat, 1, false)[
                        "refused"
                    ],
                Is.True
            );
            Assert.That(work.Has("the person's"), Is.True);
        }

        [Test]
        public async Task ClosedWhileTheAiWasChangingABook_AnotherAiHasBegunSince_ItsWorkIsLeftAlone()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            work.Snapshot("take", "another");
            work.Write("of the other");
            await Reopen(work);
            Assert.That(await GetMessages(), Is.Empty);
            Assert.That(
                SnapshotTool.List(work.Collection, "another").Count,
                Is.EqualTo(2),
                "nothing was recorded"
            );
        }

        [TestCase(true)]
        [TestCase(false)]
        public async Task WorkOfTheAiOfAnotherBloom_IsInterruptedOnlyIfThatBloomHasEnded(
            bool isRunning
        )
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            var file = Directory.GetFiles(SnapshotTool.StoresFolder, "at work*.json").Single();
            var underway = JObject.Parse(File.ReadAllText(file));
            // Windows gives no program an odd number.
            underway["processId"] = 12345;
            UseCollection(null, SubscriptionTier.Pro, work.SettingsFile);
            File.WriteAllText(file, underway.ToString());
            _api.BookChangesForTests.IsRunningBloom = id => id == 12345 && isRunning;

            await _api.OfferInterruptedWork();

            Assert.That((await GetMessages()).Any(), Is.EqualTo(!isRunning));
            Assert.That(File.Exists(file), Is.EqualTo(isRunning), "the other Bloom needs it");
        }

        [Test]
        public async Task ClosedAfterTheAiHadFinished_OffersNothing()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            work.Snapshot("done");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            await Reopen(work);
            Assert.That(await GetMessages(), Is.Empty);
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
            {
                var book = new Mock<Bloom.Book.Book>();
                book.Setup(b => b.FolderPath).Returns(@"C:\books\" + name);
                _bookSelection.SelectBook(book.Object);
            }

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

            _bookLocks.EndLock("dog");
            Assert.That(LockedBooks, Is.EqualTo(new[] { "cat" }));
            Assert.That(_assistant.Asked, Is.Empty);

            _bookLocks.EndLock("cat");
            Assert.That(_assistant.Asked, Is.EqualTo(new[] { "interrupt" }));
            Assert.That(LockedBooks, Is.EqualTo(new[] { "cat" }), "until it has stopped");
        }

        /// <summary>Lock a book for the sidebar's AI, and another for an AI in a terminal.</summary>
        private void LockBooks()
        {
            // The name of a conversation that has not begun. See AiChatApi.ChatId.
            const string kChatId = "none";
            _bookLocks.WorkingChatId = kChatId;
            Assert.That(_bookLocks.Lock(new[] { ("cat", @"C:\books\cat") }, kChatId), Is.True);
            Assert.That(_bookLocks.Lock(new[] { ("dog", @"C:\books\dog") }, null), Is.True);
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
                    _bookLocks.Lock(new[] { ("emu", @"C:\books\emu") }, "none"),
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
            Assert.That(_bookLocks.Lock(new[] { ("cat", @"C:\books\cat") }, "none"), Is.True);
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
            using var work = new InterruptedWork();
            UseCollection(null, SubscriptionTier.Pro, work.SettingsFile);
            void LockForAnother() =>
                _bookLocks.Lock(new[] { ("dog", Path.Combine(work.Collection, "dog")) }, null);
            var changes = _api.BookChangesForTests;
            changes.NoteStartOfWork("chat", "codex");
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"), kNoBooks);
            async Task<string[]> GetUndos() =>
                (await GetMessages()).Select(m => (string)m["undo"]).ToArray();
            Assert.That(await GetUndos(), Is.EqualTo(new[] { "available" }), "sanity check");

            if (atTheStart)
                LockForAnother();
            changes.NoteStartOfWork("chat", "codex");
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

            changes.NoteStartOfWork("chat", "codex");
            _api.OnText(_assistant, "c", "Done alone");
            _api.OfferUndo(
                Snapshots("before", "done", "before", "done", "before", "done"),
                kNoBooks
            );
            Assert.That((await GetUndos()).Last(), Is.EqualTo("available"));
        }

        [Test]
        public async Task ClosedWhileTwoAisWereChangingBooks_OffersNothing()
        {
            using var work = new InterruptedWork();
            BeginWork(work);
            _bookLocks.Lock(new[] { ("dog", Path.Combine(work.Collection, "dog")) }, null);
            await Reopen(work);
            Assert.That(await GetMessages(), Is.Empty);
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

        [Test]
        public async Task IsOpen_IsSavedForTheUser_ButIsFalseWhereTheAiHelperDoesNotWork()
        {
            var original = Settings.Default.AiChatOpen;
            try
            {
                UseCollection(null, SubscriptionTier.Pro);
                foreach (var wanted in new[] { false, true })
                {
                    await Post("isOpen", wanted);

                    // Forget what was not saved.
                    Settings.Default.Reload();
                    Assert.That(Settings.Default.AiChatOpen, Is.EqualTo(wanted));
                    Assert.That(
                        await Request("isOpen", HttpMethods.Get),
                        Is.EqualTo(wanted ? "true" : "false")
                    );
                }

                UseCollection(null, SubscriptionTier.Basic);
                Assert.That(await Request("isOpen", HttpMethods.Get), Is.EqualTo("false"));
                using var folder = new TemporaryFolder("AiChatApiTests_IsOpen");
                UseTeamCollection(folder.FolderPath, SubscriptionTier.Pro);
                Assert.That(await Request("isOpen", HttpMethods.Get), Is.EqualTo("false"));
                Assert.That(Settings.Default.AiChatOpen, Is.True, "for the next collection");
                Assert.That(_events, Is.Empty, "only a person who opens it counts");
            }
            finally
            {
                Settings.Default.AiChatOpen = original;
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
                Settings.Default.AiChatAssistant = "codex";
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
            Assert.That(
                await GetAsked("assistants?again=true"),
                Is.EqualTo("claude codex gemini openrouter")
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

        [TestCase("daily", "wrongKey", null)]
        [TestCase("good", null, "good")]
        public async Task OpenRouterKey_IsKeptOnlyIfOpenRouterAcceptsIt(
            string key,
            string expectedProblem,
            string expectedKept
        )
        {
            using var folder = new TemporaryFolder("AiChatApiTests-keys");
            using var openRouter = new FakeOpenRouter();
            openRouter.GoodKey = "good";
            // Nothing is left, so no conversation starts.
            openRouter.Key = "{data:{limit:5,limit_remaining:0}}";
            var events = new List<string>();
            _api.Send = (context, eventId, data) => events.Add(eventId);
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
                var request = new PretendRequestInfo(
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiChat/openRouterKey",
                    HttpMethods.Post
                );
                request.SetPostJson(new JObject { ["key"] = " " + key + "\n" }.ToString());
                await _handler.ProcessRequestAsync(request, "api/aiChat/openRouterKey");

                Assert.That(
                    (string)JObject.Parse(request.ReplyContents)["problem"],
                    Is.EqualTo(expectedProblem)
                );
                Assert.That(OpenRouterProgram.Key, Is.EqualTo(expectedKept));
                Assert.That(request.ReplyContents, Does.Not.Contain(key));
                // This has the sidebar show the card anew.
                Assert.That(events.Contains("setup"), Is.EqualTo(expectedKept != null));
                var card = JArray.Parse(await Request("assistants", HttpMethods.Get)).Last();
                Assert.That(
                    (double?)card.SelectToken("accounts[0].credit.keyLimit"),
                    Is.EqualTo(expectedKept == null ? null : (double?)5)
                );
                Assert.That(asked, Is.Empty, "Bloom knows it already");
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
        /// Let the AI finish its greeting, on a plan and with a model, then ask it for something.
        /// </summary>
        private async Task AskForSomething()
        {
            var book = new Mock<Bloom.Book.Book>();
            book.Setup(b => b.FolderPath).Returns(@"C:\books\cat");
            _bookSelection.SelectBook(book.Object);
            _assistant.Use("opus", "low");
            _assistant.HasPlan("Claude Team");
            _api.OnModels(
                _assistant,
                new List<AiModel>
                {
                    new AiModel { id = "opus", exactId = "claude-opus-5-6" },
                }
            );
            _api.OnText(_assistant, "greeting", "I am ready.\n<!--helped:no-->");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            Assert.That(_events, Is.Empty, "the greeting is not a request");
            await Post("send", new { text = kRequestText, images = new string[0] });
            Assert.That(
                _assistant.Asked.Last(),
                Does.StartWith("send ").And.Contain(@"C:\books\cat").And.EndsWith(kRequestText),
                "sanity check: Bloom adds something for the AI"
            );
            Assert.That(_events, Is.Empty, "it has not ended");
        }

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
            Assert.That(name, Is.EqualTo("AI Helper Request"));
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
                Is.EqualTo(new[] { "I am ready.", kRequestText, "Done with C:\\books\\cat" })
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
                // The greeting of the new chat.
                _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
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
            Assert.That(name, Is.EqualTo("AI Helper Undo"));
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

        [Test]
        public void DeleteOldWorkFolders_KeepsThoseOfRecentConversations()
        {
            using var folder = new TemporaryFolder("AiChatApiTests_WorkFolders");
            var old = Path.Combine(folder.FolderPath, "old");
            var recent = Path.Combine(folder.FolderPath, "recent");
            foreach (var path in new[] { old, recent })
            {
                Directory.CreateDirectory(path);
                File.WriteAllText(Path.Combine(path, "pasted.png"), "x");
            }
            Directory.SetCreationTimeUtc(old, DateTime.UtcNow.AddDays(-31));

            AiChatApi.DeleteOldWorkFolders(folder.FolderPath, TimeSpan.FromDays(30));

            Assert.That(Directory.GetDirectories(folder.FolderPath), Is.EqualTo(new[] { recent }));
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
            Assert.That(await GetFeedback("greeting"), Is.Null);
            Assert.That(await GetFeedback("a"), Is.Null);
            Assert.That(await GetFeedback("b"), Is.EqualTo("offered"));
            var request = TakeIds(_events.Single().properties);

            foreach (var feeling in new[] { "sad", "sad", "happy" })
            {
                await Post("feedback", new { id = "b", feeling });
                Assert.That(await GetFeedback("b"), Is.EqualTo(feeling));
            }

            var feedback = _events.Where(e => e.name == "AI Helper Feedback").ToList();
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
                Is.EqualTo(new[] { "I am ready.", kRequestText, "Done" })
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
            _api.OnText(_assistant, "greeting", "I am ready.");
            _api.EndTurn(_assistant, null, kNoSnapshots, kNoBooks);
            _api.LeaveConversation(kNoSnapshots, kNoBooks);
            Assert.That(_sent, Is.Empty);
        }

        [Test]
        public async Task Opened_SendsAnEvent()
        {
            await Request("conversation", HttpMethods.Get);
            Assert.That(_events, Is.Empty, "the sidebar can appear by itself");

            await Request("opened", HttpMethods.Post);

            var (name, properties) = _events.Single();
            Assert.That(name, Is.EqualTo("AI Helper Open"));
            Assert.That(properties["subscriptionTier"], Is.EqualTo("Basic"));
            Assert.That(properties["readiness"], Is.EqualTo("no-subscription"));
        }

        [Test]
        public void Refresh_NoBooks_DoesNothing()
        {
            Assert.That(() => SnapshotTool.Refresh(new string[0]), Throws.Nothing);
        }
    }
}
