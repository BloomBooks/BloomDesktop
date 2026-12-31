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
using System.Threading;
using System.Threading.Tasks;
using Bloom.ToPalaso;
using Bloom.Utils;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>A reason why an AI program could not be installed, in words for the person.</summary>
    public class AiInstallException : ApplicationException
    {
        public AiInstallException(string message)
            : base(message) { }
    }

    /// <summary>
    /// What it takes to install an AI program from its maker's own address: to download files, to make sure that
    /// they are the maker's, and to run them without a window. What to do with which file is in each AiProgram.
    /// </summary>
    public class AiInstaller
    {
        // These come from the maker's servers at any speed, so only silence counts as a failure.
        internal TimeSpan LongestSilence = TimeSpan.FromSeconds(60);
        internal TimeSpan WaitBeforeTryingAgain = TimeSpan.FromSeconds(3);

        // How often in a row a download may fail without getting any further.
        private const int kTries = 5;
        private const int kHResultDiskFull = unchecked((int)0x80070070);
        private const int kHResultHandleDiskFull = unchecked((int)0x80070027);

        private readonly string _maker;
        private readonly HttpClient _httpClient;
        internal readonly Action<double?> ReportProgress;

        /// <summary>Where the downloads go. AiSetup deletes it afterwards.</summary>
        public readonly string Folder;

        // Tests replace these, which need a file that a maker has signed, or a program to run.
        internal Func<string, string> GetSigner = Authenticode.GetSigner;
        internal Func<
            ProcessStartInfo,
            CancellationToken,
            Task<(int exitCode, string output)>
        > RunProgram = RunHidden;

        /// <param name="maker">see AiProgram.Maker</param>
        /// <param name="reportProgress">gets how much of the download is done, from 0 to 1, or null while we do
        /// something that we cannot measure</param>
        public AiInstaller(
            string maker,
            string folder,
            HttpClient httpClient,
            Action<double?> reportProgress
        )
        {
            _maker = maker;
            Folder = folder;
            _httpClient = httpClient;
            ReportProgress = reportProgress;
        }

        /// <summary>Get a short text, such as a list of files.</summary>
        public async Task<string> GetText(string url, CancellationToken cancel)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            timeout.CancelAfter(LongestSilence);
            using var response = await _httpClient.GetAsync(OnlyHttps(url), timeout.Token);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadAsStringAsync(timeout.Token);
        }

        private static string OnlyHttps(string url) =>
            new Uri(url).Scheme == Uri.UriSchemeHttps
                ? url
                : throw new ApplicationException("Not a safe address to download from");

        /// <summary>
        /// Download a file, and return its path. Throws unless the file is its maker's.
        /// </summary>
        /// <param name="signer">who must have signed it</param>
        /// <param name="getHash">Such as SHA256.HashData, if the maker publishes a hash. Then the name must tell the
        /// version, because we go on with what an earlier attempt left under this name.</param>
        /// <param name="hash">the one that the maker publishes</param>
        public async Task<string> DownloadAndCheck(
            string url,
            string fileName,
            string signer,
            CancellationToken cancel,
            Func<Stream, byte[]> getHash = null,
            string hash = null
        )
        {
            var earlier = Path.Combine(Folder, fileName);
            if (getHash == null && RobustFile.Exists(earlier))
                RobustFile.Delete(earlier);
            var path = await Download(url, fileName, cancel);
            ReportProgress(null);
            if (getHash != null)
                CheckHash(path, getHash, hash);
            CheckSigner(path, signer);
            return path;
        }

        /// <summary>
        /// Download a file of our own, which nobody has signed, and return its path. Throws unless it is the one that we
        /// know.
        /// </summary>
        /// <param name="fileName">must tell the version, as for DownloadAndCheck</param>
        public async Task<string> DownloadAndCheckHash(
            string url,
            string fileName,
            string sha256,
            CancellationToken cancel
        )
        {
            var path = await Download(url, fileName, cancel);
            ReportProgress(null);
            CheckHash(path, SHA256.HashData, sha256);
            return path;
        }

        /// <summary>
        /// Download a file, and return its path. When the connection breaks, we go on where it stopped. That also
        /// goes for what an earlier attempt left in the folder, so the name must tell the version.
        /// </summary>
        internal async Task<string> Download(string url, string fileName, CancellationToken cancel)
        {
            Directory.CreateDirectory(Folder);
            var path = Path.Combine(Folder, fileName);
            var failures = 0;
            while (true)
            {
                var sizeBefore = GetSize(path);
                try
                {
                    await DownloadRest(url, path, cancel);
                    return path;
                }
                catch (Exception e) when (IsConnectionProblem(e) && !cancel.IsCancellationRequested)
                {
                    failures = GetSize(path) > sizeBefore ? 1 : failures + 1;
                    if (failures == kTries)
                        throw;
                    await Task.Delay(WaitBeforeTryingAgain, cancel);
                }
            }
        }

        private static long GetSize(string path) =>
            RobustFile.Exists(path) ? new FileInfo(path).Length : 0;

        private async Task DownloadRest(string url, string path, CancellationToken cancel)
        {
            using var silence = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            silence.CancelAfter(LongestSilence);
            var done = GetSize(path);
            using var request = new HttpRequestMessage(HttpMethod.Get, OnlyHttps(url));
            if (done > 0)
                request.Headers.Range = new RangeHeaderValue(done, null);
            using var response = await _httpClient.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                silence.Token
            );
            // We have all of it already. If that is not so, the hash will tell.
            if (response.StatusCode == HttpStatusCode.RequestedRangeNotSatisfiable)
                return;
            response.EnsureSuccessStatusCode();
            if (response.StatusCode != HttpStatusCode.PartialContent)
                done = 0; // The server begins again.
            var size = done + response.Content.Headers.ContentLength;
            await using var from = await response.Content.ReadAsStreamAsync(silence.Token);
            // robustfile-hook: allow FileStream
            // RobustFile has nothing that appends as the bytes come. If this fails, Download tries again.
            await using var to = new FileStream(
                path,
                done > 0 ? FileMode.Append : FileMode.Create,
                FileAccess.Write
            );
            var buffer = new byte[128 * 1024];
            int count;
            while ((count = await from.ReadAsync(buffer, silence.Token)) > 0)
            {
                silence.CancelAfter(LongestSilence);
                await to.WriteAsync(buffer.AsMemory(0, count), cancel);
                done += count;
                ReportProgress(size > 0 ? (double)done / size.Value : null);
            }
            if (done < size)
                throw new HttpRequestException("The connection ended early");
        }

        /// <summary>
        /// Whether it can help to try again: not when the server says no, or when the disk is full.
        /// </summary>
        private static bool IsConnectionProblem(Exception e) =>
            e is HttpRequestException { StatusCode: null or >= HttpStatusCode.InternalServerError }
            || e is OperationCanceledException
            || (e is IOException && !IsDiskFull(e));

        private static bool IsDiskFull(Exception e) =>
            e.HResult == kHResultDiskFull || e.HResult == kHResultHandleDiskFull;

        /// <summary>
        /// Report how far a program is that downloads something into Folder by itself, until it is stopped.
        /// </summary>
        /// <param name="usualSize">about how much it downloads</param>
        public async Task WatchSize(long usualSize, CancellationToken stop)
        {
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    var size = Directory
                        .EnumerateFiles(Folder, "*", SearchOption.AllDirectories)
                        .Sum(GetSize);
                    // From then on it unpacks.
                    ReportProgress(size < usualSize * 0.98 ? (double)size / usualSize : null);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    // The program deletes files while we look at them. The next time will do.
                }
                await Task.WhenAny(Task.Delay(500, stop));
            }
        }

        /// <summary>Throw unless a file has the hash that its maker published. Then the file is gone.</summary>
        private void CheckHash(string path, Func<Stream, byte[]> getHash, string expected)
        {
            string actual;
            using (var stream = RobustFile.OpenRead(path))
                actual = Convert.ToHexString(getHash(stream));
            if (!actual.Equals(expected, StringComparison.OrdinalIgnoreCase))
                ThrowNotFromMaker(path);
        }

        /// <summary>
        /// Throw unless Windows finds a file's signature good and it is by this signer. Then the file is gone.
        /// </summary>
        private void CheckSigner(string path, string expected)
        {
            if (GetSigner(path) != expected)
                ThrowNotFromMaker(path);
        }

        private void ThrowNotFromMaker(string path)
        {
            // Or the next attempt would take it for a download that is complete.
            RobustFile.Delete(path);
            throw new AiInstallException(
                $"The file that Bloom got is not what {_maker} published, so Bloom did not use it."
            );
        }

        /// <summary>
        /// Run a program without a window, and throw if it fails. Use it only for what DownloadAndCheck returns, and for
        /// what comes with Windows.
        /// </summary>
        public async Task Run(
            string exePath,
            IEnumerable<string> arguments,
            IDictionary<string, string> environment,
            CancellationToken cancel
        )
        {
            ReportProgress(null);
            var start = ProcessExtra.GetHiddenStartInfo(exePath);
            start.WorkingDirectory = Folder;
            start.RedirectStandardInput = true;
            foreach (var argument in arguments)
                start.ArgumentList.Add(argument);
            foreach (var (name, value) in environment ?? new Dictionary<string, string>())
                start.Environment[name] = value;
            var (exitCode, output) = await RunProgram(start, cancel);
            if (exitCode == 0)
                return;
            Logger.WriteEvent(
                "The installer of {0} failed with exit code {1}: {2}",
                _maker,
                exitCode,
                PersonalDetails.Remove(output)
            );
            throw new ApplicationException("The installer failed");
        }

        private static async Task<(int exitCode, string output)> RunHidden(
            ProcessStartInfo start,
            CancellationToken cancel
        )
        {
            var (exitCode, output, errors) = await ProcessExtra.RunHidden(
                start,
                cancel,
                closeInput: true
            );
            return (exitCode, output + errors);
        }

        // Windows' numbers for: access is denied, the file has a virus or something unwanted, and a rule of the
        // organization forbids this program.
        private static readonly int[] kErrorsOfAGuard = { 5, 225, 226, 1260, 4551 };

        /// <summary>Say for the person why an installation failed.</summary>
        internal static string DescribeProblem(Exception e, string maker)
        {
            if (DescribeProblemHere(e) is { } problem)
                return problem;
            if (e is HttpRequestException { StatusCode: not null })
                return $"The website of {maker} did not give Bloom the program.";
            if (IsConnectionProblem(e))
                return $"Bloom could not reach the website of {maker}. Check your internet connection.";
            return "The installation did not work.";
        }

        /// <summary>
        /// Say for the person why an installation failed, if the reason is on this computer or in the file. Otherwise null.
        /// </summary>
        internal static string DescribeProblemHere(Exception e)
        {
            if (e is AiInstallException)
                return e.Message;
            if (IsDiskFull(e))
                return "There is not enough room on this computer's disk.";
            if (
                e is UnauthorizedAccessException
                || (e is Win32Exception w && kErrorsOfAGuard.Contains(w.NativeErrorCode))
                || (e is IOException && kErrorsOfAGuard.Contains(e.HResult & 0xFFFF))
            )
                return "Something on this computer did not allow it, such as an antivirus program or a rule of your organization.";
            return null;
        }
    }
}
