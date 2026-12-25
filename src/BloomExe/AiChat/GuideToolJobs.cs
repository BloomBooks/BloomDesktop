using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Bloom.Api;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// Runs some of the guide's tools (connect-my-ai/tools) for an AI that cannot run them itself. Codex
    /// shuts its commands in (a "sandbox"). There they cannot see which other programs are running, such as
    /// this Bloom, and a browser that they start sometimes hangs. So we give Codex our address, and those
    /// tools hand themselves over to us (see sandbox.mjs).
    ///
    /// What we run is not shut in, so we only run tools of our own, for the sidebar's AI until it is
    /// stopped. They change no book, except by asking Bloom, and write only in the folder of the chat.
    /// </summary>
    public class GuideToolJobs : IDisposable
    {
        private static readonly string[] kTools =
        {
            "bloom/bloom.mjs",
            "pictures/check-fit.mjs",
            "pictures/list-pictures.mjs",
            "pictures/page-pictures.mjs",
            "pictures/text-sizes.mjs",
        };

        private class Job
        {
            public Process Process;
            public Task<string> Output;
            public Task<string> Errors;
        }

        // The folder in which the AI may write, or null when it may not have tools run.
        private string _workFolder;

        // By id. Locking it also keeps a job from starting while StopAll runs.
        private readonly Dictionary<string, Job> _jobs = new Dictionary<string, Job>();

        /// <summary>
        /// Let the AI of a conversation have tools run, until StopAll. <paramref name="workFolder"/> is the
        /// folder in which it may write, whose name is that of the conversation.
        /// </summary>
        public void Allow(string workFolder)
        {
            lock (_jobs)
                _workFolder = workFolder;
        }

        /// <summary>Register the endpoints.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // POST {chat, tool, arguments, folder} to run a tool as if it had been started in that folder.
            // Replies {jobId}.
            apiHandler.RegisterEndpointHandler(
                "external/guide-tool",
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
                "external/guide-tool-status",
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
                var process = Process.Start(GetStartInfo(_workFolder, tool, arguments, folder));
                jobId = Guid.NewGuid().ToString("N");
                _jobs[jobId] = new Job
                {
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
            string tool,
            string[] arguments,
            string folder
        )
        {
            var start = SnapshotTool.GetStartInfo(tool, arguments);
            start.WorkingDirectory = folder;
            start.Environment["CONNECT_MY_AI_CHAT"] = Path.GetFileName(workFolder);
            start.Environment["CONNECT_MY_AI_OUTPUT"] = workFolder;
            start.Environment["CONNECT_MY_AI_ONLY_BLOOM"] = Environment.ProcessPath;
            // Or it would hand itself over again.
            start.Environment.Remove("CONNECT_MY_AI_BLOOM");
            return start;
        }

        /// <summary>What external/guide-tool-status replies.</summary>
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

        /// <summary>Stop all tools, and start no more, because the AI is not at work anymore.</summary>
        public void StopAll()
        {
            lock (_jobs)
            {
                _workFolder = null;
                foreach (var job in _jobs.Values)
                {
                    try
                    {
                        job.Process.Kill(entireProcessTree: true);
                    }
                    catch (InvalidOperationException)
                    {
                        // It ended by itself.
                    }
                }
                _jobs.Clear();
            }
        }

        /// <inheritdoc cref="StopAll"/>
        public void Dispose() => StopAll();
    }
}
