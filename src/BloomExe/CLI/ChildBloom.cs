using System;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.ToPalaso;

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

        /// <summary>How to run a command that takes one path. See ProcessExtra.GetHiddenStartInfo.</summary>
        /// <param name="options">the other arguments, already quoted</param>
        public static ProcessStartInfo GetStartInfo(string verb, string path, string options = "")
        {
            var start = ProcessExtra.GetHiddenStartInfo(Environment.ProcessPath);
            start.Arguments =
                $"{verb} {Program.QuoteArgument(path)} {options} {BloomSettingsProvider.CommandLineArgumentsForChildBloom}";
            return start;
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
            using var process = Process.Start(GetStartInfo(verb, path));
            using var stopping = stop.Register(() => ProcessExtra.KillIfRunning(process));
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
