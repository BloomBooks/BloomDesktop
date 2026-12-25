using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Threading.Tasks;
using Bloom.AiChat;
using BloomTemp;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>Tests sending conversations to the developers, with a server of our own.</summary>
    [TestFixture]
    public class AiTranscriptSenderTests
    {
        private TemporaryFolder _folder;
        private HttpListener _server;
        private string _host;
        private bool _isWanted;
        private AiTranscriptSender _sender;

        // What the server got, and what it answers.
        private List<(string method, string path, string secret, byte[] body)> _received;
        private int _answer;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("AiTranscriptSenderTests");
            _received = new List<(string method, string path, string secret, byte[] body)>();
            _answer = 204;
            _isWanted = true;
            var portFinder = new TcpListener(IPAddress.Loopback, 0);
            portFinder.Start();
            _host = "http://localhost:" + ((IPEndPoint)portFinder.LocalEndpoint).Port;
            portFinder.Stop();
            _server = new HttpListener();
            _server.Prefixes.Add(_host + "/");
            _server.Start();
            var server = _server;
            Task.Run(() =>
            {
                while (true)
                    Answer(server.GetContext());
            });
            _sender = new AiTranscriptSender(() => WaitingFolder, () => _host, () => _isWanted);
        }

        private void Answer(HttpListenerContext context)
        {
            using var body = new MemoryStream();
            context.Request.InputStream.CopyTo(body);
            _received.Add(
                (
                    context.Request.HttpMethod,
                    context.Request.Url.AbsolutePath,
                    context.Request.Headers["X-Bloom-Transcript-Secret"],
                    body.ToArray()
                )
            );
            context.Response.StatusCode = _answer;
            context.Response.Close();
        }

        [TearDown]
        public void TearDown()
        {
            _server.Close();
            _folder.Dispose();
        }

        private string WaitingFolder => _folder.Combine("waiting");
        private int WaitingCount => Directory.GetFiles(WaitingFolder).Length;

        private static EndedConversation MakeConversation(string sessionFile = null) =>
            new EndedConversation
            {
                conversationId = Guid.NewGuid().ToString(),
                sessionFile = sessionFile,
                messages = new List<AiChatMessage>
                {
                    new AiChatMessage { kind = "person", text = "Hello from Bloom" },
                },
                record = new JObject { ["bloomVersion"] = "6.6" },
            };

        private static Dictionary<string, string> Unzip(byte[] zip)
        {
            using var archive = new ZipArchive(new MemoryStream(zip));
            return archive.Entries.ToDictionary(
                e => e.FullName,
                e => new StreamReader(e.Open()).ReadToEnd()
            );
        }

        [Test]
        public async Task Send_PutsAZipWithTheTranscriptAndBloomsRecord()
        {
            var sessionFile = _folder.Combine("session.jsonl");
            File.WriteAllText(
                sessionFile,
                @"{""type"":""user"",""message"":{""content"":""Write to ann@example.com""}}"
            );
            var conversation = MakeConversation(sessionFile);

            await _sender.Send(conversation);

            var (method, path, secret, body) = _received.Single();
            Assert.That(method, Is.EqualTo("PUT"));
            Assert.That(path, Is.EqualTo("/v1/aiTranscripts/" + conversation.conversationId));
            Assert.That(secret, Does.Match("^[0-9a-f]{64}$"));
            var files = Unzip(body);
            Assert.That(
                files.Keys,
                Is.EquivalentTo(new[] { "AI Helper transcript.jsonl", "bloom.json" })
            );
            Assert.That(files["AI Helper transcript.jsonl"], Does.Contain("Write to [email]"));
            Assert.That(
                (string)JObject.Parse(files["bloom.json"])["bloomVersion"],
                Is.EqualTo("6.6")
            );
            Assert.That(WaitingCount, Is.EqualTo(0));
        }

        [Test]
        public async Task Send_SessionFileIsGone_SendsWhatTheSidebarShowed()
        {
            await _sender.Send(MakeConversation(_folder.Combine("no such file")));
            Assert.That(
                Unzip(_received.Single().body)["AI Helper conversation.txt"],
                Does.Contain("Hello from Bloom")
            );
        }

        [Test]
        public async Task Send_TurnedOff_SendsAndKeepsNothing()
        {
            _isWanted = false;
            await _sender.Send(MakeConversation());
            Assert.That(_received, Is.Empty);
            Assert.That(Directory.Exists(WaitingFolder), Is.False);
        }

        [TestCase(true)]
        [TestCase(false)]
        public async Task ServerCannotTakeItNow_TheNextStartSendsItWithTheSameIdAndSecret(
            bool serverAnswers
        )
        {
            _answer = 500;
            var realHost = _host;
            if (!serverAnswers)
                _host = "http://localhost:1";
            var conversation = MakeConversation();
            await _sender.Send(conversation);
            Assert.That(_received.Count, Is.EqualTo(serverAnswers ? 1 : 0), "sanity check");
            Assert.That(WaitingCount, Is.EqualTo(1));

            _received.Clear();
            _answer = 204;
            _host = realHost;
            await new AiTranscriptSender(
                () => WaitingFolder,
                () => _host,
                () => _isWanted
            ).SendWaiting();

            Assert.That(_received.Single().path, Does.EndWith(conversation.conversationId));
            Assert.That(_received.Single().secret, Is.EqualTo(conversation.secret));
            Assert.That(WaitingCount, Is.EqualTo(0));
        }

        [TestCase(400)]
        [TestCase(413)]
        public async Task ServerRefusesIt_DoesNotTryAgain(int answer)
        {
            _answer = answer;
            await _sender.Send(MakeConversation());
            Assert.That(WaitingCount, Is.EqualTo(0));
        }

        [TestCase("{\"conversationId\":\"cut sho", TestName = "SendWaiting_SpoiledFile")]
        [TestCase("null", TestName = "SendWaiting_EmptyFile")]
        [TestCase(
            "{\"conversationId\":\"0\",\"messages\":null}",
            TestName = "SendWaiting_FileWithoutTheMessages"
        )]
        public async Task SendWaiting_OneFileCannotBeSent_SendsTheOthers(string content)
        {
            Directory.CreateDirectory(WaitingFolder);
            // The folder is read in the order of the names, so this comes first.
            var spoiled = Path.Combine(WaitingFolder, "0.json");
            File.WriteAllText(spoiled, content);
            var good = MakeConversation();

            await _sender.Send(good);

            Assert.That(_received.Single().path, Does.EndWith(good.conversationId));
            // Another Bloom could be writing it just now.
            Assert.That(
                Directory.GetFiles(WaitingFolder),
                Is.EqualTo(new[] { spoiled }),
                "it is kept for a while"
            );

            File.SetLastWriteTimeUtc(spoiled, DateTime.UtcNow.AddDays(-31));
            await _sender.SendWaiting();
            Assert.That(WaitingCount, Is.EqualTo(0));
        }

        [Test]
        public async Task SendWaiting_AnotherProgramHoldsAnOldFile_SendsTheOthers()
        {
            Directory.CreateDirectory(WaitingFolder);
            // The folder is read in the order of the names, so this comes first.
            var held = Path.Combine(WaitingFolder, "0.json");
            File.WriteAllText(held, "{}");
            File.SetLastWriteTimeUtc(held, DateTime.UtcNow.AddDays(-31));
            var good = MakeConversation();
            using (File.Open(held, FileMode.Open, FileAccess.Read, FileShare.None))
                await _sender.Send(good);

            Assert.That(_received.Single().path, Does.EndWith(good.conversationId));
            Assert.That(Directory.GetFiles(WaitingFolder), Is.EqualTo(new[] { held }));
        }

        [Test]
        public async Task SendWaiting_TurnedOffSince_SendsNothing_AndForgetsOnlyWhatIsOld()
        {
            _answer = 500;
            await _sender.Send(MakeConversation());
            var old = MakeConversation();
            old.endedAt = DateTime.UtcNow.AddDays(-31);
            var pathOfOld = Path.Combine(WaitingFolder, old.conversationId + ".json");
            File.WriteAllText(pathOfOld, Newtonsoft.Json.JsonConvert.SerializeObject(old));
            Assert.That(WaitingCount, Is.EqualTo(2), "sanity check");
            _received.Clear();
            _isWanted = false;

            await _sender.SendWaiting();

            Assert.That(_received, Is.Empty);
            Assert.That(WaitingCount, Is.EqualTo(1));
            Assert.That(File.Exists(pathOfOld), Is.False);
        }
    }
}
