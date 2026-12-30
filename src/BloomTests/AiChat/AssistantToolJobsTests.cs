using System;
using System.IO;
using Bloom.AiChat;
using BloomTemp;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests how Bloom runs the Assistant's tools for an AI that is shut in. These run the real tools, with Node.
    /// </summary>
    [TestFixture]
    public class AssistantToolJobsTests
    {
        private const string kChat = "c0de0001";
        private const string kStores = "BLOOM_ASSISTANT_SNAPSHOTS";
        private string _storesBefore;
        private string StoresFolder => Path.Combine(_folder.FolderPath, "stores");
        private AssistantToolJobs _jobs;
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("AssistantToolJobsTests");
            var workFolder = Path.Combine(_folder.FolderPath, kChat);
            Directory.CreateDirectory(workFolder);
            // Not where this person's own copies are.
            _storesBefore = Environment.GetEnvironmentVariable(kStores);
            Environment.SetEnvironmentVariable(kStores, StoresFolder);
            _jobs = new AssistantToolJobs();
            _jobs.Allow(workFolder);
        }

        [TearDown]
        public void TearDown()
        {
            _jobs.Dispose();
            Environment.SetEnvironmentVariable(kStores, _storesBefore);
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

        [TestCase("pictures/page-pictures.mjs")]
        [TestCase("pictures/play-page.mjs")]
        public void Start_WritesOnlyInFolderOfChat(string tool)
        {
            var outside = Path.Combine(_folder.FolderPath, "elsewhere");
            Assert.That(
                Start(
                    out var jobId,
                    kChat,
                    tool,
                    // Not a book, but there.
                    _folder.FolderPath,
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

        private string MakeCollection(string name)
        {
            var folder = Path.Combine(_folder.FolderPath, name);
            Directory.CreateDirectory(folder);
            File.WriteAllText(
                Path.Combine(folder, name + ".bloomCollection"),
                "<Collection><CollectionId>x</CollectionId></Collection>"
            );
            return folder;
        }

        [Test]
        public void Start_SnapshotsOnlyOfTheOpenCollection()
        {
            var open = MakeCollection("open");
            var other = MakeCollection("other");
            _jobs.Allow(Path.Combine(_folder.FolderPath, kChat), open);

            Assert.That(
                Start(out var jobId, kChat, "snapshot/snapshot.mjs", "list", other),
                Is.Null
            );
            Assert.That((string)WaitFor(jobId)["errors"], Does.Contain("that Bloom has open"));

            // It has none yet, and this makes none.
            Assert.That(Start(out jobId, kChat, "snapshot/snapshot.mjs", "list", open), Is.Null);
            Assert.That(
                (string)WaitFor(jobId)["errors"],
                Does.Contain("There are no snapshots of")
            );
        }

        [Test]
        public void Start_FirstSnapshotOnThisComputer_IsKept()
        {
            var open = MakeCollection("open");
            _jobs.Allow(Path.Combine(_folder.FolderPath, kChat), open);
            Assert.That(Directory.Exists(StoresFolder), Is.False, "sanity check");

            Assert.That(
                Start(out var jobId, kChat, "snapshot/snapshot.mjs", "take", open, "Before"),
                Is.Null
            );

            var status = WaitFor(jobId);
            Assert.That((int)status["exitCode"], Is.EqualTo(0), (string)status["errors"]);
            Assert.That(Directory.GetDirectories(StoresFolder).Length, Is.EqualTo(1));
        }

        /// <summary>
        /// Run a program with the limits of the picture tools: it writes the files that it is given, or says why not.
        /// </summary>
        [Test]
        public void GetStartInfo_NodeWritesOnlyInTheFoldersOfTheChatAndTheTool()
        {
            string Make(string name) =>
                Directory.CreateDirectory(Path.Combine(_folder.FolderPath, name)).FullName;
            var (work, temporary, elsewhere) = (Make("work"), Make("temporary"), Make("elsewhere"));
            var start = AssistantToolJobs.GetStartInfo(
                work,
                elsewhere,
                temporary,
                "pictures/page-pictures.mjs",
                new string[0],
                work
            );
            // In place of the tool.
            start.ArgumentList.RemoveAt(start.ArgumentList.Count - 1);
            start.ArgumentList.Add("-e");
            start.ArgumentList.Add(
                "for (const f of process.argv.slice(1)) try { require('fs').writeFileSync(f + '/x', ''); } catch (e) { console.log(e.code); }"
            );
            foreach (var folder in new[] { work, temporary, elsewhere })
                start.ArgumentList.Add(folder);
            using var process = System.Diagnostics.Process.Start(start);
            var output = process.StandardOutput.ReadToEnd();

            Assert.That(output.Trim(), Is.EqualTo("ERR_ACCESS_DENIED"));
            Assert.That(File.Exists(Path.Combine(work, "x")), Is.True);
            Assert.That(File.Exists(Path.Combine(temporary, "x")), Is.True);
            Assert.That(File.Exists(Path.Combine(elsewhere, "x")), Is.False);
        }

        [Test]
        public void GetStartInfo_TellsTheToolItsLimits()
        {
            var environment = AssistantToolJobs
                .GetStartInfo(
                    @"C:\work\" + kChat,
                    null,
                    @"C:\temp",
                    "bloom/bloom.mjs",
                    new string[0],
                    @"C:\"
                )
                .Environment;
            Assert.That(environment["BLOOM_ASSISTANT_CHAT"], Is.EqualTo(kChat));
            Assert.That(environment["BLOOM_ASSISTANT_OUTPUT"], Is.EqualTo(@"C:\work\" + kChat));
            Assert.That(
                environment["BLOOM_ASSISTANT_ONLY_BLOOM"],
                Is.EqualTo(System.Environment.ProcessPath)
            );
            Assert.That(
                environment["BLOOM_ASSISTANT_HOST"],
                Is.EqualTo(Bloom.Api.BloomServer.ServerUrl)
            );
            Assert.That(
                environment["BLOOM_ASSISTANT_HOST_EXE"],
                Is.EqualTo(System.Environment.ProcessPath)
            );
        }

        [TestCase("snapshot/snapshot.mjs", "list")]
        [TestCase("turn-book/turn-book.mjs", "x")]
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
