using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.ToPalaso;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// Runs some of the Assistant's tools (assistant-skills/tools) for an AI that cannot run them itself. Codex and
    /// Gemini shut their commands in (a "sandbox"). There they cannot see which other programs are running, such as
    /// this Bloom, and a browser that they start sometimes hangs. They also must not write where the copies for
    /// Undo are. So we give them our address, and those tools hand themselves over to us (see sandbox.mjs).
    ///
    /// What we run is not shut in, so we only run tools of our own, for the sidebar's AI until it is
    /// stopped. Node lets them write only in the folder of the chat and in one of their own. Those that save
    /// snapshots may also write in the collection and where the copies are.
    /// </summary>
    public class AssistantToolJobs : IDisposable
    {
        // Above kTools, which needs it: static fields get their values in the order of the file.
        private static readonly string[] kToolsThatSaveSnapshots =
        {
            "snapshot/snapshot.mjs",
            "turn-book/turn-book.mjs",
        };
        private static readonly string[] kTools = new[]
        {
            "bloom/bloom.mjs",
            "pictures/check-fit.mjs",
            "pictures/check-theme.mjs",
            "pictures/list-pictures.mjs",
            "pictures/old-game-places.mjs",
            "pictures/page-pictures.mjs",
            "pictures/picture-colors.mjs",
            "pictures/play-page.mjs",
            "pictures/text-sizes.mjs",
            "pictures/try-themes.mjs",
        }
            .Concat(kToolsThatSaveSnapshots)
            .ToArray();

        private class Job
        {
            public Process Process;
            public Task<string> Output;
            public Task<string> Errors;

            // For what the tool only needs while it runs.
            public string TemporaryFolder;
        }

        // The folder in which the AI may write, or null when it may not have tools run.
        private string _workFolder;

        // The one that is open.
        private string _collectionFolder;

        // By id. Locking it also keeps a job from starting while StopAll runs.
        private readonly Dictionary<string, Job> _jobs = new Dictionary<string, Job>();

        /// <summary>
        /// Let the AI of a conversation have tools run, until StopAll. <paramref name="workFolder"/> is the
        /// folder in which it may write, whose name is that of the conversation.
        /// </summary>
        /// <param name="collectionFolder">The only collection of which it may keep copies, or put them back. If
        /// null, there is none.</param>
        public void Allow(string workFolder, string collectionFolder = null)
        {
            lock (_jobs)
            {
                _workFolder = workFolder;
                _collectionFolder = collectionFolder;
            }
        }

        /// <summary>Register the endpoints.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // POST {chat, tool, arguments, folder} to run a tool as if it had been started in that folder.
            // Replies {jobId}.
            apiHandler.RegisterEndpointHandler(
                "external/assistant-tool",
                request =>
                {
                    var data = JObject.Parse(request.RequiredPostJson());
                    var whyNot = Start(
                        (string)data["chat"],
                        (string)data["tool"],
                        data["arguments"].Values<string>().ToArray(),
                        (string)data["folder"],
                        out var jobId
                    );
                    if (whyNot == null)
                        request.ReplyWithJson(new { jobId });
                    else
                        request.Failed(HttpStatusCode.Forbidden, whyNot);
                },
                handleOnUiThread: false,
                // The tool calls the API itself.
                requiresSync: false
            );
            // GET ?jobId=... Replies {isDone, exitCode, output, errors}. The last three are there when it is
            // done, and only once.
            apiHandler.RegisterEndpointHandler(
                "external/assistant-tool-status",
                request => request.ReplyWithJson(GetStatus(request.RequiredParam("jobId"))),
                handleOnUiThread: false,
                requiresSync: false
            );
        }

        /// <summary>
        /// Start a tool. Returns null, or why we did not, in words for the AI.
        /// </summary>
        internal string Start(
            string chatId,
            string tool,
            string[] arguments,
            string folder,
            out string jobId
        )
        {
            jobId = null;
            if (!kTools.Contains(tool))
                return "Bloom does not run " + tool;
            // That would let the AI start any program outside of its sandbox.
            if (arguments.Any(a => a.StartsWith("--bloom", StringComparison.Ordinal)))
                return "Leave out --bloom. The Bloom that you work for does this itself.";
            lock (_jobs)
            {
                if (_workFolder == null || Path.GetFileName(_workFolder) != chatId)
                    return "The person has stopped you. Do nothing more until they ask for something again.";
                if (kToolsThatSaveSnapshots.Contains(tool) && _collectionFolder == null)
                    return "There is no open collection to keep copies of";
                // Node lets a tool write in a folder only if it is there when the tool starts.
                if (kToolsThatSaveSnapshots.Contains(tool))
                    Directory.CreateDirectory(SnapshotTool.StoresFolder);
                jobId = Guid.NewGuid().ToString("N");
                var temporaryFolder = Path.Combine(
                    Path.GetTempPath(),
                    "BloomAssistantTool-" + jobId
                );
                Directory.CreateDirectory(temporaryFolder);
                var process = Process.Start(
                    GetStartInfo(
                        _workFolder,
                        _collectionFolder,
                        temporaryFolder,
                        tool,
                        arguments,
                        folder
                    )
                );
                _jobs[jobId] = new Job
                {
                    TemporaryFolder = temporaryFolder,
                    Process = process,
                    Output = process.StandardOutput.ReadToEndAsync(),
                    Errors = process.StandardError.ReadToEndAsync(),
                };
                return null;
            }
        }

        /// <summary>
        /// How to run a tool for the AI of the conversation that has this work folder, so that the AI
        /// cannot use it to start another program, or to write somewhere else.
        /// </summary>
        internal static ProcessStartInfo GetStartInfo(
            string workFolder,
            string collectionFolder,
            string temporaryFolder,
            string tool,
            string[] arguments,
            string folder
        )
        {
            var start = SnapshotTool.GetStartInfo(tool, arguments);
            var mayWriteIn = new List<string> { workFolder, temporaryFolder };
            if (kToolsThatSaveSnapshots.Contains(tool))
            {
                mayWriteIn.Add(collectionFolder);
                mayWriteIn.Add(SnapshotTool.StoresFolder);
                start.Environment["BLOOM_ASSISTANT_ONLY_COLLECTION"] = collectionFolder;
            }
            // Node follows links out of these folders, so the tools look for those themselves. And it does not limit
            // the programs that they start.
            var limits = new[]
            {
                "--permission",
                "--allow-fs-read=*",
                "--allow-child-process",
                // That would be about the line above.
                "--disable-warning=SecurityWarning",
            }.Concat(mayWriteIn.Select(f => "--allow-fs-write=" + f));
            foreach (var limit in limits.Reverse())
                start.ArgumentList.Insert(0, limit);
            start.Environment["TEMP"] = temporaryFolder;
            start.Environment["TMP"] = temporaryFolder;
            start.WorkingDirectory = folder;
            start.Environment["BLOOM_ASSISTANT_CHAT"] = Path.GetFileName(workFolder);
            start.Environment["BLOOM_ASSISTANT_OUTPUT"] = workFolder;
            start.Environment["BLOOM_ASSISTANT_ONLY_BLOOM"] = Environment.ProcessPath;
            start.Environment["BLOOM_ASSISTANT_HOST"] = BloomServer.ServerUrl;
            start.Environment["BLOOM_ASSISTANT_HOST_EXE"] = Environment.ProcessPath;
            // Or it would hand itself over again.
            start.Environment.Remove("BLOOM_ASSISTANT_BLOOM");
            return start;
        }

        /// <summary>What external/assistant-tool-status replies.</summary>
        internal object GetStatus(string jobId)
        {
            lock (_jobs)
            {
                if (!_jobs.TryGetValue(jobId, out var job))
                    return new
                    {
                        isDone = true,
                        exitCode = 1,
                        output = "",
                        errors = "Bloom has stopped this command.\n",
                    };
                if (!job.Process.HasExited || !job.Output.IsCompleted || !job.Errors.IsCompleted)
                    return new { isDone = false };
                _jobs.Remove(jobId);
                DeleteSoon(job.TemporaryFolder);
                using (job.Process)
                    return new
                    {
                        isDone = true,
                        exitCode = job.Process.ExitCode,
                        output = job.Output.Result,
                        errors = job.Errors.Result,
                    };
            }
        }

        /// <summary>
        /// Delete a folder on another thread, because a browser that has just been stopped can still hold on to it.
        /// </summary>
        private static void DeleteSoon(string folder) =>
            Task.Run(() =>
            {
                try
                {
                    RobustIO.DeleteDirectoryAndContents(folder);
                }
                catch (Exception e)
                {
                    Logger.WriteError("AI chat could not delete the files of a tool", e);
                }
            });

        /// <summary>Stop all tools, and start no more, because the AI is not at work anymore.</summary>
        public void StopAll()
        {
            lock (_jobs)
            {
                _workFolder = null;
                foreach (var job in _jobs.Values)
                {
                    ProcessExtra.KillIfRunning(job.Process);
                    DeleteSoon(job.TemporaryFolder);
                }
                _jobs.Clear();
            }
        }

        /// <inheritdoc cref="StopAll"/>
        public void Dispose() => StopAll();
    }
}
