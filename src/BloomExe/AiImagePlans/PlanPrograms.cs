using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.ToPalaso;
using Bloom.Utils;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// A program with the arguments that always come first. It is started without a shell, so an argument is never read
    /// as a command.
    /// </summary>
    internal class PlanProgram
    {
        public readonly string Path;
        public readonly IReadOnlyList<string> FirstArguments;

        public PlanProgram(string path, params string[] firstArguments)
        {
            Path = path;
            FirstArguments = firstArguments;
        }

        /// <summary>The same program with more arguments that always come first.</summary>
        public PlanProgram With(params string[] arguments) =>
            new PlanProgram(Path, FirstArguments.Concat(arguments).ToArray());

        /// <summary>The first of these programs that is there, or null.</summary>
        public static PlanProgram FindFirst(IEnumerable<string> paths)
        {
            var path = paths.FirstOrDefault(RobustFile.Exists);
            return path == null ? null : new PlanProgram(path);
        }

        /// <summary>Where a file of this name could be in the folders of the PATH.</summary>
        public static IEnumerable<string> GetPlacesOnPath(string fileName) =>
            (Environment.GetEnvironmentVariable("PATH") ?? "")
                .Split(System.IO.Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
                .Select(folder => folder.Trim('"'))
                // One like "." would mean whatever folder Bloom happens to be in.
                .Where(System.IO.Path.IsPathFullyQualified)
                // The programs of the Microsoft Store are there, which can be a desktop app of the same name.
                .Where(folder => !folder.Contains("WindowsApps"))
                .Select(folder => System.IO.Path.Combine(folder, fileName));
    }

    /// <summary>How a program ended, and what it printed.</summary>
    internal class PlanProgramResult
    {
        /// <summary>Null if we stopped it.</summary>
        public int? ExitCode;
        public string Output;
        public string Errors;
        public bool TimedOut;
    }

    /// <summary>
    /// The programs that one provider has running, so that none of them outlives it. They run without a window.
    /// </summary>
    internal sealed class PlanPrograms : IDisposable
    {
        // How long a program may take to be gone after we stopped it, or to close its output after it ended.
        private static readonly TimeSpan kTimeToEnd = TimeSpan.FromSeconds(5);

        private readonly HashSet<Process> _running = new HashSet<Process>();
        private bool _isDisposed;

        /// <summary>How to start a program without a window and without these environment variables.</summary>
        public static ProcessStartInfo GetStartInfo(
            PlanProgram program,
            IEnumerable<string> arguments,
            IEnumerable<string> variablesToRemove
        )
        {
            var start = ProcessExtra.GetHiddenStartInfo(program.Path);
            start.RedirectStandardInput = true;
            start.StandardInputEncoding = new UTF8Encoding(false);
            // Anywhere but in a collection, because these programs look for settings in the folder they start in.
            start.WorkingDirectory = Path.GetTempPath();
            foreach (var argument in program.FirstArguments.Concat(arguments))
                start.ArgumentList.Add(argument);
            foreach (var name in variablesToRemove)
                start.Environment.Remove(name);
            return start;
        }

        public Process Start(ProcessStartInfo start)
        {
            // Within the lock, so that Dispose cannot miss a program that is just being started.
            lock (_running)
            {
                if (_isDisposed)
                    throw new OperationCanceledException("Bloom is closing the collection.");
                var process = Process.Start(start);
                _running.Add(process);
                return process;
            }
        }

        /// <summary>Stop a program and everything that it started, unless it has ended by itself.</summary>
        public static void Stop(Process process)
        {
            try
            {
                ProcessExtra.KillIfRunning(process);
            }
            catch (Exception e) when (e is Win32Exception or AggregateException)
            {
                // Windows says this of a program that is just ending, or that runs as an administrator.
                Logger.WriteEvent("AI image plans: could not stop a program: {0}", e.GetType());
            }
        }

        /// <summary>Forget a program that has been stopped or has ended.</summary>
        public void Release(Process process)
        {
            lock (_running)
                _running.Remove(process);
            process.Dispose();
        }

        /// <summary>Wait until a program is gone, but not for long.</summary>
        public static async Task<bool> WaitForEnd(Process process)
        {
            using var limit = new CancellationTokenSource(kTimeToEnd);
            try
            {
                await process.WaitForExitAsync(limit.Token);
                return true;
            }
            catch (OperationCanceledException)
            {
                return false;
            }
        }

        /// <summary>
        /// Run a program until it ends, or until the time is up or it is cancelled, which stop it. It gets no input. This
        /// does not throw when it is cancelled.
        /// </summary>
        /// <param name="onLine">gets each line of the output as it comes, one at a time</param>
        /// <param name="onErrorLine">the same for the lines of the error output</param>
        public async Task<PlanProgramResult> Run(
            ProcessStartInfo start,
            TimeSpan timeLimit,
            CancellationToken cancel,
            Action<string> onLine = null,
            Action<string> onErrorLine = null
        )
        {
            if (cancel.IsCancellationRequested)
                return new PlanProgramResult { Output = "", Errors = "" };
            using var timeUp = new CancellationTokenSource(timeLimit);
            using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancel, timeUp.Token);
            var output = new StringBuilder();
            var errors = new StringBuilder();
            DataReceivedEventHandler Collect(StringBuilder text, Action<string> onNextLine) =>
                (_, line) =>
                {
                    if (line.Data == null)
                        return;
                    lock (output)
                    {
                        text.Append(line.Data).Append('\n');
                        onNextLine?.Invoke(line.Data);
                    }
                };

            var process = Start(start);
            try
            {
                process.OutputDataReceived += Collect(output, onLine);
                process.ErrorDataReceived += Collect(errors, onErrorLine);
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                process.StandardInput.Close();
                var ended = new TaskCompletionSource();
                process.EnableRaisingEvents = true;
                process.Exited += (_, _) => ended.TrySetResult();
                if (process.HasExited)
                    ended.TrySetResult();
                var wasStopped = false;
                try
                {
                    await ended.Task.WaitAsync(stop.Token);
                }
                catch (OperationCanceledException)
                {
                    wasStopped = true;
                    Stop(process);
                }
                // For the rest of the output. A program that it left running could keep that open for ever.
                await WaitForEnd(process);
                lock (output)
                    return new PlanProgramResult
                    {
                        ExitCode = wasStopped ? null : process.ExitCode,
                        Output = output.ToString(),
                        Errors = errors.ToString(),
                        TimedOut =
                            timeUp.IsCancellationRequested && !cancel.IsCancellationRequested,
                    };
            }
            finally
            {
                Stop(process);
                Release(process);
            }
        }

        /// <summary>Stop all of them, and start no more.</summary>
        public void Dispose()
        {
            Process[] running;
            lock (_running)
            {
                _isDisposed = true;
                running = _running.ToArray();
            }
            foreach (var process in running)
                Stop(process);
        }
    }

    /// <summary>
    /// A folder for the files of one image. It is deleted when the program is done with it.
    /// </summary>
    internal static class PlanFolder
    {
        public static string Make(string prefix)
        {
            // In its long form, because the companies' programs compare it with what Windows tells them.
            var path = Path.Combine(
                LongPathAware.GetLongPath(Path.GetTempPath()),
                prefix + Guid.NewGuid().ToString("N")
            );
            Directory.CreateDirectory(path);
            return path;
        }

        /// <summary>
        /// Delete the folder. What cannot be deleted stays in the temporary folder, and must not lose the image.
        /// </summary>
        public static void Delete(string path)
        {
            try
            {
                RobustIO.DeleteDirectoryAndContents(path);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Logger.WriteEvent(
                    "AI image plans: could not delete a temporary folder: {0}",
                    e.GetType()
                );
            }
        }
    }
}
