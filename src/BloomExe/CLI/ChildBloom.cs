using System;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiChat;

namespace Bloom.CLI
{
    /// <summary>
    /// Runs this same Bloom again, with a command and no window, for work that must not happen in the
    /// Bloom that the user has open.
    /// </summary>
    internal static class ChildBloom
    {
        /// <summary>What a command printed on standard output, which is empty when it could not do its work.</summary>
        public class Result
        {
            public string Output;

            /// <summary>For when there is no output: that Bloom stopped, and what it said.</summary>
            public string Failure;
        }

        /// <summary>
        /// Run a command that takes one path, and wait for it.
        /// </summary>
        /// <param name="onErrorLine">gets each line of standard error as it comes, or null</param>
        /// <param name="stop">ends that Bloom. Then this throws an OperationCanceledException.</param>
        public static async Task<Result> Run(
            string verb,
            string path,
            Action<string> onErrorLine = null,
            CancellationToken stop = default
        )
        {
            using var process = Process.Start(
                new ProcessStartInfo
                {
                    FileName = Environment.ProcessPath,
                    Arguments =
                        $"{verb} {Program.QuoteArgument(path)} {BloomSettingsProvider.CommandLineArgumentsForChildBloom}",
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                }
            );
            using var stopping = stop.Register(() => AiProgram.KillIfRunning(process));
            // Both must be read, or Bloom would wait for room to write.
            var readingOutput = process.StandardOutput.ReadToEndAsync();
            var errors = new StringBuilder();
            while (await process.StandardError.ReadLineAsync() is { } line)
            {
                errors.AppendLine(line);
                onErrorLine?.Invoke(line);
            }
            var output = await readingOutput;
            await process.WaitForExitAsync();
            stop.ThrowIfCancellationRequested();
            return new Result
            {
                Output = output,
                Failure = $"Bloom stopped with exit code {process.ExitCode}. {errors}",
            };
        }
    }
}
