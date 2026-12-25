using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiImages
{
    /// <summary>
    /// A request that a running Bloom has given to another Bloom with no window (the aiImages command),
    /// so that the user can go on working. A run can take many minutes, so the caller asks for the
    /// status until the state is "done". See AiImageRuns.
    /// </summary>
    internal class AiImagesJob
    {
        private readonly object _lock = new object();
        private string _progress;
        private AiImagesReply _reply;

        public readonly string Id = Guid.NewGuid().ToString("N");

        /// <summary>Whether it has a reply yet.</summary>
        public bool IsRunning
        {
            get
            {
                lock (_lock)
                    return _reply == null;
            }
        }

        /// <summary>What external/ai-images-status answers.</summary>
        public object Status
        {
            get
            {
                lock (_lock)
                    return new
                    {
                        jobId = Id,
                        state = _reply == null ? "running" : "done",
                        progress = _progress,
                        reply = _reply,
                    };
            }
        }

        /// <summary>
        /// Start the other Bloom, and return without waiting for it.
        /// </summary>
        public void Start(AiImagesRequest request)
        {
            Task.Run(async () =>
            {
                AiImagesReply reply;
                try
                {
                    reply = await RunCommand(request);
                }
                catch (Exception e)
                {
                    Logger.WriteError("external/ai-images failed", e);
                    reply = new AiImagesReply { Error = e.Message };
                }
                lock (_lock)
                    _reply = reply;
            });
        }

        /// <summary>
        /// Run the aiImages command and read its reply.
        /// </summary>
        private async Task<AiImagesReply> RunCommand(AiImagesRequest request)
        {
            using var requestFile = TempFile.WithExtension(".json");
            RobustFile.WriteAllText(requestFile.Path, JsonConvert.SerializeObject(request));
            using var process = Process.Start(
                new ProcessStartInfo
                {
                    FileName = Environment.ProcessPath,
                    Arguments =
                        $"aiImages {Program.QuoteArgument(requestFile.Path)} {BloomSettingsProvider.CommandLineArgumentsForChildBloom}",
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                }
            );
            // Both must be read, or it would wait for room to write.
            var errors = ReadProgress(process.StandardError);
            var output = await process.StandardOutput.ReadToEndAsync();
            await process.WaitForExitAsync();
            return ReadReply(output, process.ExitCode, await errors);
        }

        /// <summary>
        /// Note the lines about progress, and return the others.
        /// </summary>
        private async Task<string> ReadProgress(StreamReader reader)
        {
            const string kProgress = "progress ";
            var others = new StringBuilder();
            while (await reader.ReadLineAsync() is { } line)
            {
                if (!line.StartsWith(kProgress, StringComparison.Ordinal))
                {
                    others.AppendLine(line);
                    continue;
                }
                lock (_lock)
                    _progress = line.Substring(kProgress.Length);
            }
            return others.ToString();
        }

        /// <summary>
        /// The reply that the command printed. One that stopped without printing any gives an error.
        /// </summary>
        internal static AiImagesReply ReadReply(string output, int exitCode, string errors)
        {
            return string.IsNullOrWhiteSpace(output)
                ? new AiImagesReply { Error = $"Bloom stopped with exit code {exitCode}. {errors}" }
                : JsonConvert.DeserializeObject<AiImagesReply>(output);
        }
    }
}
