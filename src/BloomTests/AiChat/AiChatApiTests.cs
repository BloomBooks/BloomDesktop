using System;
using System.Collections.Generic;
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
using Bloom.TeamCollection;
using BloomTemp;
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

        private class FakeAssistant : AiAssistant
        {
            public readonly List<string> Asked = new List<string>();

            public FakeAssistant()
                : base(null) { }

            protected override IEnumerable<string> GetArguments(string workFolder) => new string[0];

            public override void Send(string text, IReadOnlyList<string> imagePaths) =>
                Asked.Add("send " + text);

            public override void Interrupt() => Asked.Add("interrupt");

            public override void AskForUsage() => Asked.Add("usage");

            public override void AnswerPermission(string permissionId, bool allow) =>
                Asked.Add($"answer {permissionId} {allow}");

            protected override void HandleOutput(JObject line) { }
        }

        [SetUp]
        public void Setup()
        {
            _webSocketServer = new BloomWebSocketServer();
            _handler = new BloomApiHandler(new BookSelection());
            _assistant = new FakeAssistant();
            UseCollection(null);
        }

        /// <summary>
        /// Make the API anew, for a collection that is a Team Collection if tcManager says so.
        /// </summary>
        private void UseCollection(TeamCollectionManager tcManager)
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
                new CollectionSettings(),
                collectionModel,
                null,
                null,
                _webSocketServer,
                _bookLocks
            )
            {
                AssistantForTests = _assistant,
            };
            _api.RegisterWithApiHandler(_handler);
        }

        [TearDown]
        public void TearDown()
        {
            _api.Dispose();
            _bookLocks.Dispose();
            _webSocketServer.Dispose();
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
            await _handler.ProcessRequestAsync(request, "api/aiChat/" + name);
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

            _api.OnExited(_assistant, "a problem of now");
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
            _api.EndTurn(earlier, null, new List<JObject>());
            Assert.That(
                LockedBooks,
                Is.EqualTo(new[] { "cat", "dog" }),
                "not of this conversation"
            );

            _api.EndTurn(_assistant, null, new List<JObject>());

            Assert.That(LockedBooks, Is.EqualTo(new[] { "dog" }));
            Assert.That(_bookLocks.WorkingChatId, Is.Null);
        }

        [Test]
        public void ProgramOfTheAiExits_EndsItsLocks()
        {
            LockBooks();
            _api.OnExited(_assistant, "it crashed");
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
            _api.OfferUndo(Snapshots("before", "done"));

            Assert.That(
                (await GetMessages()).Select(m => (string)m["undo"]),
                Is.EqualTo(new[] { null, "available" })
            );

            // Nothing new since then, so a later reply gets no button.
            _api.OnText(_assistant, "c", "Anything else?");
            _api.OfferUndo(Snapshots("before", "done"));
            Assert.That((string)(await GetMessages()).Last()["undo"], Is.Null);
        }

        [Test]
        public async Task OfferUndo_AiSaidNothing_GetsAMessageOfItsOwn()
        {
            _api.OfferUndo(Snapshots("before", "done"));

            var message = (await GetMessages()).Single();
            Assert.That((string)message["undo"], Is.EqualTo("available"));
            Assert.That((string)message["text"], Does.Contain("stopped"));
        }

        [Test]
        public async Task OfferUndo_AiPutThingsBack_TakesTheEarlierButtonsAway()
        {
            _api.OnText(_assistant, "a", "Done");
            _api.OfferUndo(Snapshots("before", "done"));
            Assert.That(
                (string)(await GetMessages()).Single()["undo"],
                Is.EqualTo("available"),
                "sanity check"
            );

            _api.OfferUndo(Snapshots("before", "done", "restored"));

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
            // It need not be connected to the shared folder.
            FolderTeamCollection.CreateTeamCollectionLinkFile(
                folder.FolderPath,
                Path.Combine(folder.FolderPath, "no such folder")
            );
            UseCollection(
                new TeamCollectionManager(
                    CollectionSettings.GetDefaultSettingsFilePath(folder.FolderPath),
                    null,
                    new BookStatusChangeEvent(),
                    null,
                    null,
                    null
                )
            );

            foreach (
                var name in new[]
                {
                    "start",
                    "choose",
                    "send",
                    "useModel",
                    "answerPermission",
                    "undo",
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
        public void Refresh_NoBooks_DoesNothing()
        {
            Assert.That(() => SnapshotTool.Refresh(new string[0]), Throws.Nothing);
        }
    }
}
