using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Bloom.AiChat;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests how Bloom gets the programs that the Assistant needs, with a pretend server and pretend programs.
    /// </summary>
    [TestFixture]
    public class AssistantProgramsTests
    {
        private const string kUrl = "https://example.com/programs.zip";
        private static readonly string[] kFiles = { "node/node.exe", "git/git.exe", "git/lib.dll" };
        private TemporaryFolder _folder;
        private AiInstallerTests.FakeServer _server;
        private AssistantPrograms _programs;
        private AiSetup _setup;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("AssistantProgramsTests");
            _server = new AiInstallerTests.FakeServer();
            _programs = new AssistantPrograms
            {
                FolderName = "programs-2",
                Url = kUrl,
                Files = kFiles,
                ParentFolder = _folder.Combine("Bloom"),
            };
            PutOnServer(kFiles.Append("git/LICENSE.txt").ToArray());
            _setup = new AiSetup(
                id => null,
                _folder.Combine("downloads"),
                new HttpClient(_server),
                url => { }
            )
            {
                HelperPrograms = _programs,
            };
        }

        [TearDown]
        public void TearDown()
        {
            _setup.Dispose();
            _folder.Dispose();
        }

        /// <summary>Have the server offer a zip with these files, which is the one that Bloom expects.</summary>
        private void PutOnServer(params string[] files)
        {
            var stream = new MemoryStream();
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Create))
                foreach (var file in files)
                    using (var writer = new StreamWriter(zip.CreateEntry(file).Open()))
                        writer.Write("new");
            PutOnServer(stream.ToArray());
        }

        private void PutOnServer(byte[] bytes)
        {
            _server.Files[kUrl] = bytes;
            _programs.Sha256 = Convert.ToHexString(SHA256.HashData(bytes));
        }

        /// <summary>Put pretend programs where programs would be installed.</summary>
        internal static void MakePrograms(AssistantPrograms programs, string text = "")
        {
            foreach (var file in programs.Files)
            {
                var path = Path.Combine(programs.Folder, file);
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(path, text);
            }
        }

        private Task Install() => _setup.Install(AiSetup.kHelperPrograms);

        private AiSetupState State => _setup.GetState(AiSetup.kHelperPrograms);

        private bool HasDownloads =>
            Directory.Exists(_folder.Combine("downloads", "helperPrograms"));

        private void AssertNothingIsLeft()
        {
            Assert.That(_programs.AreInstalled, Is.False);
            if (Directory.Exists(_programs.ParentFolder))
                Assert.That(Directory.GetFileSystemEntries(_programs.ParentFolder), Is.Empty);
        }

        [Test]
        public async Task Install_PutsBothInTheirFolder_AndLeavesThatOfAnotherVersion()
        {
            var older = new AssistantPrograms
            {
                FolderName = "programs-1",
                Files = kFiles,
                ParentFolder = _programs.ParentFolder,
            };
            MakePrograms(older);
            Assert.That(older.AreInstalled, Is.True, "sanity check");
            Assert.That(_programs.AreInstalled, Is.False, "sanity check");

            await Install();

            Assert.That(State, Is.Null);
            Assert.That(_programs.AreInstalled, Is.True);
            Assert.That(File.ReadAllText(_programs.NodePath), Is.EqualTo("new"));
            Assert.That(older.AreInstalled, Is.True);
            Assert.That(
                Directory.GetDirectories(_programs.ParentFolder).Length,
                Is.EqualTo(2),
                "nothing else is left there"
            );
            Assert.That(HasDownloads, Is.False);
        }

        [Test]
        public async Task Install_AnotherFileThanWeKnow_InstallsNothing_AndCanBeTriedAgain()
        {
            var good = _server.Files[kUrl];
            _server.Files[kUrl] = good.Append((byte)0).ToArray();

            await Install();

            Assert.That(State.problem, Does.Contain("did not use it"));
            AssertNothingIsLeft();

            _server.Files[kUrl] = good;
            await Install();
            Assert.That(State, Is.Null);
            Assert.That(_programs.AreInstalled, Is.True);
        }

        [TestCase(true)]
        [TestCase(false)]
        public async Task Install_UnpackingDoesNotWork_InstallsNothing(bool isZip)
        {
            if (isZip)
                PutOnServer("node/node.exe", "git/git.exe");
            else
                PutOnServer(new byte[] { 1, 2, 3 });
            await Install();
            Assert.That(State.problem, Is.Not.Null);
            AssertNothingIsLeft();
        }

        [Test]
        public async Task Install_ServerDoesNotHaveIt_SaysThatItCouldNotDownload()
        {
            _server.Refusal = HttpStatusCode.NotFound;
            await Install();
            Assert.That(State.problem, Does.StartWith("Bloom could not download them."));
            AssertNothingIsLeft();
        }

        [TestCase(true, TestName = "Cancel_WhileItDownloads_InstallsNothing")]
        [TestCase(false, TestName = "Cancel_WhenAllIsDownloaded_InstallsNothing")]
        public async Task Cancel_InstallsNothing(bool whileItDownloads)
        {
            // After the break it would wait some seconds and go on.
            if (whileItDownloads)
                _server.Breaks.Enqueue(50);
            var changes = 0;
            Task cancelled = null;
            _setup.Changed = (id, state) =>
            {
                if (state == null)
                    return;
                changes++;
                // The first is from before the download, and the next without progress from after it.
                if (changes > 1 && (whileItDownloads || state.progress == null))
                    cancelled ??= _setup.Cancel(id);
            };

            await Install();

            Assert.That(cancelled, Is.Not.Null, "sanity check");
            await cancelled;
            Assert.That(State, Is.Null);
            AssertNothingIsLeft();
            Assert.That(HasDownloads, Is.False);
        }

        [Test]
        public async Task Install_AnotherBloomGotThereFirst_KeepsItsFolder()
        {
            // While this Bloom downloads
            _setup.Changed = (id, state) =>
            {
                if (_programs.AreInstalled)
                    return;
                MakePrograms(_programs, "of the other Bloom");
            };
            await Install();
            Assert.That(State, Is.Null);
            Assert.That(File.ReadAllText(_programs.NodePath), Is.EqualTo("of the other Bloom"));
            Assert.That(Directory.GetDirectories(_programs.ParentFolder).Length, Is.EqualTo(1));
        }

        // An antivirus program can take away any of them, also a library without which Git does not start.
        [TestCase("node/node.exe")]
        [TestCase("git/git.exe")]
        [TestCase("git/lib.dll")]
        public async Task Install_OneFileHasGone_PutsAllBack(string gone)
        {
            MakePrograms(_programs, "old");
            Assert.That(_programs.AreInstalled, Is.True, "sanity check");
            File.Delete(Path.Combine(_programs.Folder, gone));
            Assert.That(_programs.AreInstalled, Is.False);
            await Install();
            Assert.That(_programs.AreInstalled, Is.True);
            Assert.That(File.ReadAllText(_programs.NodePath), Is.EqualTo("new"));
        }

        [Test]
        public void Default_SaysWhatToDownload()
        {
            var programs = AssistantPrograms.Default;
            Assert.That(programs.FolderName, Is.Not.Null.And.Not.Empty);
            Assert.That(programs.Url, Does.StartWith("https://").And.EndsWith(".zip"));
            Assert.That(programs.Sha256, Does.Match("^[0-9a-f]{64}$"));
            Assert.That(programs.DownloadSize, Is.GreaterThan(0));
            Assert.That(programs.Files, Does.Contain("node/node.exe").And.Contain("git/git.exe"));
        }
    }
}
