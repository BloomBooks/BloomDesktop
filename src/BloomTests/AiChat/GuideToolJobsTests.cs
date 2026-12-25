using System.IO;
using Bloom.AiChat;
using BloomTemp;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests how Bloom runs the guide's tools for an AI that is shut in. These run the real tools, with Node.
    /// </summary>
    [TestFixture]
    public class GuideToolJobsTests
    {
        private const string kChat = "c0de0001";
        private GuideToolJobs _jobs;
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("GuideToolJobsTests");
            var workFolder = Path.Combine(_folder.FolderPath, kChat);
            Directory.CreateDirectory(workFolder);
            _jobs = new GuideToolJobs();
            _jobs.Allow(workFolder);
        }

        [TearDown]
        public void TearDown()
        {
            _jobs.Dispose();
            _folder.Dispose();
        }

        private string Start(
            out string jobId,
            string chat,
            string tool,
            params string[] arguments
        ) => _jobs.Start(chat, tool, arguments, _folder.FolderPath, out jobId);

        private JObject WaitFor(string jobId)
        {
            JObject status = null;
            Assert.That(
                () =>
                {
                    status = JObject.FromObject(_jobs.GetStatus(jobId));
                    return (bool)status["isDone"];
                },
                Is.True.After(60000, 100),
                "the tool did not end"
            );
            return status;
        }

        [Test]
        public void Start_ToolSucceeds_GivesItsOutput()
        {
            Assert.That(Start(out var jobId, kChat, "bloom/bloom.mjs", "--help"), Is.Null);
            var status = WaitFor(jobId);
            Assert.That((int)status["exitCode"], Is.EqualTo(0), (string)status["errors"]);
            Assert.That((string)status["output"], Does.Contain("node bloom.mjs find"));
        }

        [Test]
        public void Start_WritesOnlyInFolderOfChat()
        {
            var outside = Path.Combine(_folder.FolderPath, "elsewhere");
            Assert.That(
                Start(
                    out var jobId,
                    kChat,
                    "pictures/page-pictures.mjs",
                    "no such book",
                    "--out",
                    outside
                ),
                Is.Null
            );
            var status = WaitFor(jobId);
            Assert.That((int)status["exitCode"], Is.EqualTo(1));
            Assert.That((string)status["errors"], Does.Contain("Choose a place in"));
            Assert.That(Directory.Exists(outside), Is.False);
        }

        [Test]
        public void GetStartInfo_TellsTheToolItsLimits()
        {
            var environment = GuideToolJobs
                .GetStartInfo(@"C:\work\" + kChat, "bloom/bloom.mjs", new string[0], @"C:\")
                .Environment;
            Assert.That(environment["CONNECT_MY_AI_CHAT"], Is.EqualTo(kChat));
            Assert.That(environment["CONNECT_MY_AI_OUTPUT"], Is.EqualTo(@"C:\work\" + kChat));
            Assert.That(
                environment["CONNECT_MY_AI_ONLY_BLOOM"],
                Is.EqualTo(System.Environment.ProcessPath)
            );
        }

        [TestCase("snapshot/snapshot.mjs", "list")]
        [TestCase("../../other.mjs", "x")]
        [TestCase("bloom/bloom.mjs", "check", "x", "--bloom", "C:/other.exe")]
        [TestCase("bloom/bloom.mjs", "check", "x", "--bloom=C:/other.exe")]
        public void Start_SomethingElseThanOurOwnTools_Refuses(
            string tool,
            params string[] arguments
        )
        {
            Assert.That(Start(out var jobId, kChat, tool, arguments), Is.Not.Null);
            Assert.That(jobId, Is.Null);
        }

        [TestCase(null)]
        [TestCase("another")]
        public void Start_AiOfAnotherChat_Refuses(string chat)
        {
            Assert.That(Start(out _, chat, "bloom/bloom.mjs", "--help"), Does.Contain("stopped"));
        }

        [Test]
        public void StopAll_StopsToolsAndStartsNoMore()
        {
            Assert.That(Start(out var jobId, kChat, "bloom/bloom.mjs", "find"), Is.Null);
            _jobs.StopAll();
            var status = WaitFor(jobId);
            Assert.That((int)status["exitCode"], Is.EqualTo(1));
            Assert.That((string)status["errors"], Does.Contain("Bloom has stopped"));
            Assert.That(Start(out _, kChat, "bloom/bloom.mjs", "--help"), Does.Contain("stopped"));
        }
    }
}
