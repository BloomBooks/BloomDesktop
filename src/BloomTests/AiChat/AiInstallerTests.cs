using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiChat;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests how Bloom installs the AI programs, with a pretend server of the maker and without running anything.
    /// </summary>
    [TestFixture]
    public class AiInstallerTests
    {
        private TemporaryFolder _folder;
        private FakeServer _server;
        private AiInstaller _installer;
        private List<ProcessStartInfo> _started;
        private List<double?> _progress;
        private string _signer;
        private Func<(int, string)> _run;

        /// <summary>Answers as the maker's server would, without a network.</summary>
        internal class FakeServer : HttpMessageHandler
        {
            public readonly Dictionary<string, byte[]> Files = new Dictionary<string, byte[]>();
            public readonly List<string> Requests = new List<string>();

            // After how many bytes the connection breaks, for each request in turn.
            public readonly Queue<int> Breaks = new Queue<int>();
            public HttpStatusCode? Refusal;

            public void Add(string url, string text) => Files[url] = Encoding.UTF8.GetBytes(text);

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancel
            )
            {
                var url = request.RequestUri.ToString();
                var from = (int)(request.Headers.Range?.Ranges.Single().From ?? 0);
                Requests.Add(from == 0 ? url : $"{url} from {from}");
                if (Refusal != null)
                    return Task.FromResult(new HttpResponseMessage(Refusal.Value));
                if (!Files.TryGetValue(url, out var bytes))
                    return Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound));
                var rest = bytes.Skip(from).ToArray();
                Stream stream = new MemoryStream(rest);
                if (Breaks.TryDequeue(out var end))
                    stream = new BreakingStream(rest.Take(end).ToArray());
                var content = new StreamContent(stream);
                content.Headers.ContentLength = rest.Length;
                var response = new HttpResponseMessage { Content = content };
                if (from > 0)
                {
                    response.StatusCode = HttpStatusCode.PartialContent;
                    content.Headers.ContentRange = new ContentRangeHeaderValue(
                        from,
                        bytes.Length - 1,
                        bytes.Length
                    );
                }
                return Task.FromResult(response);
            }
        }

        /// <summary>Fails when all has been read, as when the connection breaks.</summary>
        private class BreakingStream : MemoryStream
        {
            public BreakingStream(byte[] bytes)
                : base(bytes) { }

            public override async ValueTask<int> ReadAsync(
                Memory<byte> buffer,
                CancellationToken cancel = default
            )
            {
                var count = await base.ReadAsync(buffer, cancel);
                return count > 0 ? count : throw new IOException("The connection broke");
            }
        }

        private class GeminiForTest : GeminiProgram
        {
            public string Place;
            protected override string UsualPlace => Place;
        }

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("AiInstallerTests");
            _server = new FakeServer();
            _started = new List<ProcessStartInfo>();
            _progress = new List<double?>();
            _run = () => (0, "");
            _installer = new AiInstaller(
                "Acme",
                _folder.Combine("downloads"),
                new HttpClient(_server),
                _progress.Add
            )
            {
                WaitBeforeTryingAgain = TimeSpan.Zero,
                GetSigner = path => _signer,
                RunProgram = (start, cancel) =>
                {
                    _started.Add(start);
                    return Task.FromResult(_run());
                },
            };
        }

        [TearDown]
        public void TearDown() => _folder.Dispose();

        private const string kFile = "https://example.com/program.exe";

        [Test]
        public async Task Download_ConnectionBreaks_GoesOnWhereItStopped()
        {
            _server.Add(kFile, "0123456789");
            _server.Breaks.Enqueue(4);
            _server.Breaks.Enqueue(3);

            var path = await _installer.Download(kFile, "program.exe", CancellationToken.None);

            Assert.That(File.ReadAllText(path), Is.EqualTo("0123456789"));
            Assert.That(
                _server.Requests,
                Is.EqualTo(new[] { kFile, kFile + " from 4", kFile + " from 7" })
            );
            Assert.That(_progress, Is.EqualTo(new double?[] { 0.4, 0.7, 1 }).Within(0.001));
        }

        [Test]
        public void Download_ConnectionStaysBroken_GivesUp_AndKeepsWhatItHas()
        {
            _server.Add(kFile, "0123456789");
            foreach (var end in new[] { 4, 0, 0, 0, 0, 0 })
                _server.Breaks.Enqueue(end);

            Assert.ThrowsAsync<IOException>(() =>
                _installer.Download(kFile, "program.exe", CancellationToken.None)
            );

            Assert.That(_server.Requests.Count, Is.EqualTo(5));
            Assert.That(
                File.ReadAllText(Path.Combine(_installer.Folder, "program.exe")),
                Is.EqualTo("0123")
            );
        }

        [Test]
        public void Download_ServerRefuses_DoesNotAskAgain()
        {
            _server.Refusal = HttpStatusCode.Forbidden;
            Assert.ThrowsAsync<HttpRequestException>(() =>
                _installer.Download(kFile, "program.exe", CancellationToken.None)
            );
            Assert.That(_server.Requests.Count, Is.EqualTo(1));
        }

        [Test]
        public void Download_NotHttps_Refuses()
        {
            Assert.ThrowsAsync<ApplicationException>(() =>
                _installer.Download(
                    "http://example.com/program.exe",
                    "program.exe",
                    CancellationToken.None
                )
            );
            Assert.That(_server.Requests, Is.Empty);
        }

        [Test]
        public void Run_ProgramFails_Throws()
        {
            _run = () => (1, "something");
            Assert.ThrowsAsync<ApplicationException>(() =>
                _installer.Run("x.exe", new[] { "install" }, null, CancellationToken.None)
            );
        }

        private const string kClaude = "https://downloads.claude.ai/claude-code-releases";

        private static string Hash(HashAlgorithm algorithm, string text) =>
            Convert
                .ToHexString(algorithm.ComputeHash(Encoding.UTF8.GetBytes(text)))
                .ToLowerInvariant();

        private void ServeClaude(string hash = null)
        {
            hash ??= Hash(SHA256.Create(), "the program");
            _server.Add(kClaude + "/latest", "2.1.358\n");
            _server.Add(
                kClaude + "/2.1.358/manifest.json",
                $"{{platforms:{{'win32-x64':{{checksum:'{hash}'}},'win32-arm64':{{checksum:'{hash}'}}}}}}"
            );
            foreach (var platform in new[] { "win32-x64", "win32-arm64" })
                _server.Add($"{kClaude}/2.1.358/{platform}/claude.exe", "the program");
        }

        [Test]
        public async Task Claude_Install_RunsTheInstallerOfWhatItDownloaded()
        {
            ServeClaude();
            _signer = "Anthropic, PBC";
            await new ClaudeProgram().Install(_installer, CancellationToken.None);
            Assert.That(File.ReadAllText(_started.Single().FileName), Is.EqualTo("the program"));
            Assert.That(_started[0].ArgumentList, Is.EqualTo(new[] { "install", "latest" }));
        }

        [TestCase(null)]
        [TestCase("Somebody Else, Inc.")]
        public void Claude_Install_NotSignedByItsMaker_RunsNothing(string signer)
        {
            ServeClaude();
            _signer = signer;
            Assert.ThrowsAsync<AiInstallException>(() =>
                new ClaudeProgram().Install(_installer, CancellationToken.None)
            );
            Assert.That(_started, Is.Empty);
            Assert.That(Directory.GetFiles(_installer.Folder), Is.Empty);
        }

        [Test]
        public void Claude_Install_WrongHash_RunsNothing()
        {
            ServeClaude(hash: Hash(SHA256.Create(), "something else"));
            _signer = "Anthropic, PBC";
            Assert.ThrowsAsync<AiInstallException>(() =>
                new ClaudeProgram().Install(_installer, CancellationToken.None)
            );
            Assert.That(_started, Is.Empty);
        }

        [Test]
        public void Claude_Install_NotOfferedInThisCountry_SaysSo()
        {
            _server.Add(kClaude + "/latest", "<html>Not available</html>");
            var e = Assert.ThrowsAsync<AiInstallException>(() =>
                new ClaudeProgram().Install(_installer, CancellationToken.None)
            );
            Assert.That(e.Message, Does.Contain("where you are"));
        }

        private GeminiForTest ServeGemini(string hash = null)
        {
            const string kUrl = "https://storage.googleapis.com/agy.exe";
            hash ??= Hash(SHA512.Create(), "the program");
            foreach (var platform in new[] { "windows_amd64", "windows_arm64" })
                _server.Add(
                    "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/"
                        + platform
                        + ".json",
                    $"{{version:'1.6.4',url:'{kUrl}',sha512:'{hash}'}}"
                );
            _server.Add(kUrl, "the program");
            return new GeminiForTest { Place = _folder.Combine("agy", "bin", "agy.exe") };
        }

        [Test]
        public async Task Gemini_Install_PutsTheProgramInItsPlace_EvenIfItsSetupFails()
        {
            var gemini = ServeGemini();
            _signer = "Google LLC";
            _run = () => (1, "");
            await gemini.Install(_installer, CancellationToken.None);
            Assert.That(File.ReadAllText(gemini.Place), Is.EqualTo("the program"));
            Assert.That(_started.Single().FileName, Is.EqualTo(gemini.Place));
        }

        [TestCase(false, "Google LLC")]
        [TestCase(true, "Somebody Else, Inc.")]
        public void Gemini_Install_NotFromItsMaker_PutsNothingInItsPlace(
            bool goodHash,
            string signer
        )
        {
            var gemini = ServeGemini(goodHash ? null : "0000");
            _signer = signer;
            Assert.ThrowsAsync<AiInstallException>(() =>
                gemini.Install(_installer, CancellationToken.None)
            );
            Assert.That(File.Exists(gemini.Place), Is.False);
            Assert.That(_started, Is.Empty);
        }

        [TestCase("OpenAI OpCo, LLC", true)]
        [TestCase("Somebody Else, Inc.", false)]
        [TestCase(null, false)]
        public async Task Codex_Install_RunsTheScriptOnlyIfItsMakerSignedIt(
            string signer,
            bool runs
        )
        {
            _server.Add("https://chatgpt.com/codex/install.ps1", "the script");
            _signer = signer;
            var install = new CodexProgram().Install(_installer, CancellationToken.None);
            if (!runs)
            {
                Assert.ThrowsAsync<AiInstallException>(() => install);
                Assert.That(_started, Is.Empty);
                return;
            }
            await install;
            var start = _started.Single();
            Assert.That(File.ReadAllText(start.ArgumentList.Last()), Is.EqualTo("the script"));
            Assert.That(start.Environment["CODEX_NON_INTERACTIVE"], Is.EqualTo("1"));
            Assert.That(start.Environment["TEMP"], Is.EqualTo(_installer.Folder));
        }

        [Test]
        public async Task Codex_Install_DoesNotGoOnWithTheScriptOfAnEarlierAttempt()
        {
            const string kScript = "https://chatgpt.com/codex/install.ps1";
            _server.Add(kScript, "the new script");
            _signer = "OpenAI OpCo, LLC";
            Directory.CreateDirectory(_installer.Folder);
            File.WriteAllText(Path.Combine(_installer.Folder, "install-codex.ps1"), "the old");

            await new CodexProgram().Install(_installer, CancellationToken.None);

            Assert.That(_server.Requests, Is.EqualTo(new[] { kScript }));
            Assert.That(
                File.ReadAllText(_started.Single().ArgumentList.Last()),
                Is.EqualTo("the new script")
            );
        }

        [Test]
        public async Task WatchSize_CannotLookAtAFile_TriesAgain()
        {
            Assert.That(Directory.Exists(_installer.Folder), Is.False, "sanity check");
            using var stop = new CancellationTokenSource();
            var watching = Task.Run(() => _installer.WatchSize(10, stop.Token));
            Directory.CreateDirectory(_installer.Folder);
            File.WriteAllText(Path.Combine(_installer.Folder, "download"), "12345");
            SpinWait.SpinUntil(
                () => watching.IsFaulted || _progress.LastOrDefault() == 0.5,
                TimeSpan.FromSeconds(20)
            );
            stop.Cancel();
            await watching;
            Assert.That(_progress.Last(), Is.EqualTo(0.5));
        }

        [Test]
        public void DescribeProblem_TellsWhatThePersonCanDoAboutIt()
        {
            string Describe(Exception e) => AiInstaller.DescribeProblem(e, "Acme");
            Assert.That(Describe(new HttpRequestException("x")), Does.Contain("internet"));
            Assert.That(
                Describe(new HttpRequestException("x", null, HttpStatusCode.Forbidden)),
                Does.Contain("Acme").And.Not.Contain("internet")
            );
            Assert.That(
                Describe(new IOException("x", unchecked((int)0x80070070))),
                Does.Contain("disk")
            );
            // Windows found a virus; a rule of the organization forbids the program.
            foreach (var error in new[] { 225, 1260 })
                Assert.That(Describe(new Win32Exception(error)), Does.Contain("antivirus"));
            Assert.That(Describe(new UnauthorizedAccessException()), Does.Contain("antivirus"));
            Assert.That(
                Describe(new ApplicationException("secret details")),
                Is.EqualTo("The installation did not work.")
            );
        }

        [Test]
        public void Authenticode_GetSigner_OnlyOfAFileThatIsAsItWasSigned()
        {
            // A file that Microsoft signed, and that every computer that runs this test has.
            var signed = typeof(object).Assembly.Location;
            Assert.That(
                Authenticode.GetSigner(signed),
                Is.EqualTo(".NET").Or.Contains("Microsoft")
            );

            var changed = _folder.Combine("changed.dll");
            var bytes = File.ReadAllBytes(signed);
            bytes[bytes.Length / 2] ^= 1;
            File.WriteAllBytes(changed, bytes);
            Assert.That(Authenticode.GetSigner(changed), Is.Null);

            var unsigned = _folder.Combine("unsigned.ps1");
            File.WriteAllText(unsigned, "Write-Host hello");
            Assert.That(Authenticode.GetSigner(unsigned), Is.Null);
        }
    }
}
