using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// Runs OpenAI's "codex app-server", and speaks its JSON-RPC, one JSON object per line. See
    /// https://learn.chatgpt.com/docs/app-server for the messages; "codex app-server generate-ts" writes all of them.
    /// </summary>
    internal sealed class CodexServer : IAsyncDisposable
    {
        private const int kMethodNotFound = -32601;

        /// <summary>With one of these set, Codex could bill an API account instead of using the plan.</summary>
        internal static readonly string[] kApiKeyVariables = { "OPENAI_API_KEY", "CODEX_API_KEY" };

        // Everything that the person may have turned on in Codex that has nothing to do with making an image. This applies
        // to this process only, and leaves their config.toml alone.
        private static readonly string[] kUnneededFeatures =
        {
            "apps",
            "browser_use",
            "computer_use",
            "goals",
            "hooks",
            "multi_agent",
            "plugins",
            "shell_snapshot",
            "shell_tool",
            "sleep_tool",
            "tool_suggest",
            "unified_exec",
            "view_image",
        };

        private readonly PlanPrograms _programs;
        private readonly Process _process;
        private readonly CancellationToken _cancel;
        private readonly CancellationTokenRegistration _cancelRegistration;
        private readonly object _lock = new object();
        private int _lastRequestId;
        private readonly StringBuilder _errors = new StringBuilder();
        private readonly Dictionary<
            int,
            (string method, TaskCompletionSource<JObject> reply)
        > _waiting = new Dictionary<int, (string method, TaskCompletionSource<JObject> reply)>();

        // Fails when the program goes away or the work is cancelled. Never succeeds.
        private readonly TaskCompletionSource<JObject> _failure = NewSource();

        /// <summary>Gets each message of Codex that is not a reply: its method and its parameters.</summary>
        public Action<string, JObject> OnNotification = (_, _) => { };

        private static TaskCompletionSource<JObject> NewSource() =>
            new TaskCompletionSource<JObject>(TaskCreationOptions.RunContinuationsAsynchronously);

        private CodexServer(
            PlanPrograms programs,
            PlanProgram codex,
            string folder,
            CancellationToken cancel
        )
        {
            _programs = programs;
            _cancel = cancel;
            var start = PlanPrograms.GetStartInfo(
                codex,
                kUnneededFeatures
                    .SelectMany(feature => new[] { "--disable", feature })
                    .Prepend("app-server"),
                kApiKeyVariables
            );
            if (folder != null)
                start.WorkingDirectory = folder;
            try
            {
                _process = programs.Start(start);
            }
            catch (Win32Exception e)
            {
                throw new PlanException(
                    PlanErrorCode.Failed,
                    "Codex could not be started.",
                    PlanText.Redact(e.Message)
                );
            }
            _process.ErrorDataReceived += (_, line) =>
            {
                lock (_errors)
                    _errors.AppendLine(line.Data);
            };
            _process.BeginErrorReadLine();
            _ = Task.Run(ReadOutput);
            _cancelRegistration = cancel.Register(() => _failure.TrySetCanceled(cancel));
        }

        /// <summary>Start Codex, and say who we are, which it wants first.</summary>
        /// <param name="folder">where it works, or null if that does not matter</param>
        public static async Task<CodexServer> Start(
            PlanPrograms programs,
            PlanProgram codex,
            string folder,
            CancellationToken cancel
        )
        {
            cancel.ThrowIfCancellationRequested();
            var server = new CodexServer(programs, codex, folder, cancel);
            try
            {
                await server.Request(
                    "initialize",
                    new JObject
                    {
                        ["clientInfo"] = new JObject
                        {
                            ["name"] = "bloom",
                            ["title"] = "Bloom",
                            ["version"] = Shell.GetShortVersionInfo(),
                        },
                        ["capabilities"] = new JObject { ["experimentalApi"] = true },
                    }
                );
                server.Send(new JObject { ["method"] = "initialized" });
                return server;
            }
            catch
            {
                await server.DisposeAsync();
                throw;
            }
        }

        private async Task ReadOutput()
        {
            try
            {
                string line;
                while ((line = await _process.StandardOutput.ReadLineAsync()) != null)
                    Receive(line);
            }
            catch (Exception e)
            {
                // It went away, or it said something that we do not understand. Whoever waits for it must hear of that.
                _failure.TrySetException(
                    new PlanException(
                        PlanErrorCode.Failed,
                        "Bloom could not read the answer of Codex.",
                        PlanText.Redact(e.Message)
                    )
                );
            }
            string errors;
            lock (_errors)
                errors = _errors.ToString();
            _failure.TrySetException(
                new PlanException(
                    PlanErrorCode.Failed,
                    "Codex stopped before it answered.",
                    PlanText.End(PlanText.Redact(errors), 2000)
                )
            );
            // Nobody may be waiting for it.
            _ = _failure.Task.Exception;
        }

        private void Receive(string line)
        {
            var message = PlanJson.ParseOrNull(line);
            if (message == null)
                return;
            var method = (string)message["method"];
            if (method != null && message["id"] != null)
            {
                // Codex wants us to approve or supply something, which we never do.
                Send(
                    new JObject
                    {
                        ["id"] = message["id"],
                        ["error"] = new JObject
                        {
                            ["code"] = kMethodNotFound,
                            ["message"] = "Not supported",
                        },
                    }
                );
                return;
            }
            if (method != null)
            {
                OnNotification(method, message["params"] as JObject ?? new JObject());
                return;
            }
            (string method, TaskCompletionSource<JObject> reply) request;
            lock (_lock)
            {
                if (!_waiting.Remove((int)message["id"], out request))
                    return;
            }
            if (message["error"] is JObject error)
                request.reply.TrySetException(
                    new PlanException(
                        PlanErrorCode.Failed,
                        "Codex refused a request.",
                        PlanText.Redact($"{request.method}: {error["message"]}")
                    )
                );
            else
                request.reply.TrySetResult(message["result"] as JObject ?? new JObject());
        }

        private void Send(JObject message)
        {
            lock (_lock)
            {
                try
                {
                    _process.StandardInput.WriteLine(PlanJson.Write(message));
                    _process.StandardInput.Flush();
                }
                catch (Exception e) when (e is IOException or InvalidOperationException)
                {
                    // The program went away, which _failure reports.
                }
            }
        }

        /// <summary>
        /// Ask something, and return the result. Throws when Codex refuses, when it goes away, and when it is cancelled.
        /// </summary>
        public Task<JObject> Request(string method, JObject parameters = null)
        {
            var reply = NewSource();
            int id;
            lock (_lock)
            {
                id = ++_lastRequestId;
                _waiting[id] = (method, reply);
            }
            Send(
                new JObject
                {
                    ["method"] = method,
                    ["id"] = id,
                    ["params"] = parameters ?? new JObject(),
                }
            );
            return OrFailure(reply.Task);
        }

        /// <summary>
        /// Wait for something that a notification brings. Throws when Codex goes away first, and when it is cancelled.
        /// </summary>
        public async Task<T> OrFailure<T>(Task<T> task)
        {
            if (await Task.WhenAny(task, _failure.Task) != task)
                await _failure.Task; // This throws.
            return await task;
        }

        /// <summary>
        /// End Codex. Afterward the process is gone. After a cancel it gets no time to finish its work, so that it does not
        /// go on using the plan.
        /// </summary>
        public async ValueTask DisposeAsync()
        {
            _cancelRegistration.Dispose();
            lock (_lock)
            {
                try
                {
                    _process.StandardInput.Close();
                }
                catch (IOException)
                {
                    // It is gone already.
                }
            }
            if (_cancel.IsCancellationRequested || !await PlanPrograms.WaitForEnd(_process))
            {
                PlanPrograms.Stop(_process);
                await PlanPrograms.WaitForEnd(_process);
            }
            _programs.Release(_process);
        }
    }
}
