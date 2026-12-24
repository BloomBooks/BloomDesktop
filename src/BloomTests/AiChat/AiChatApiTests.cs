using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bloom.AiChat;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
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
            _api = new AiChatApi(new CollectionSettings(), null, null, null, _webSocketServer)
            {
                AssistantForTests = _assistant,
            };
            _api.RegisterWithApiHandler(_handler);
        }

        [TearDown]
        public void TearDown()
        {
            _api.Dispose();
            _webSocketServer.Dispose();
        }

        private async Task<string> Request(string name, HttpMethods method)
        {
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiChat/" + name,
                method
            );
            await _handler.ProcessRequestAsync(request, "api/aiChat/" + name);
            return request.ReplyContents;
        }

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
