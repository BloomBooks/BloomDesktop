using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// A program that runs without a window and answers requests in the form of JSON-RPC, one JSON object per
    /// line, for a short exchange about its account. (A conversation is an AiAssistant.)
    /// </summary>
    internal class JsonRpcProgram : IDisposable
    {
        private readonly Process _process;
        private int _lastRequestId;

        // What waits for something from the program: replies by the id of the request, notifications by their method.
        private readonly ConcurrentDictionary<string, TaskCompletionSource<JObject>> _waiting =
            new ConcurrentDictionary<string, TaskCompletionSource<JObject>>();

        public JsonRpcProgram(
            string exePath,
            IEnumerable<string> arguments,
            Action<IDictionary<string, string>> adjustEnvironment = null
        )
        {
            var start = new ProcessStartInfo
            {
                FileName = exePath,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardInputEncoding = new UTF8Encoding(false),
                StandardOutputEncoding = Encoding.UTF8,
            };
            foreach (var argument in arguments)
                start.ArgumentList.Add(argument);
            adjustEnvironment?.Invoke(start.Environment);
            _process = Process.Start(start);
            _process.BeginErrorReadLine();
            Task.Run(ReadOutput);
        }

        private async Task ReadOutput()
        {
            try
            {
                string line;
                while ((line = await _process.StandardOutput.ReadLineAsync()) != null)
                {
                    if (!line.StartsWith('{'))
                        continue;
                    var message = JObject.Parse(line);
                    var key = (string)message["method"] ?? message["id"]?.ToString();
                    if (key != null && _waiting.TryRemove(key, out var waiting))
                        waiting.TrySetResult(message);
                }
            }
            catch (Exception e) when (e is IOException or JsonException or ObjectDisposedException)
            {
                // As below: nothing more will come that we can use.
            }
            foreach (var waiting in _waiting.Values)
                waiting.TrySetException(new ApplicationException("The program has ended"));
        }

        /// <summary>Ask something, and return the result. Throws JsonRpcException if the program refuses.</summary>
        public async Task<JObject> Request(
            string method,
            JObject parameters,
            CancellationToken cancel
        )
        {
            var id = ++_lastRequestId;
            var reply = Wait(id.ToString(), cancel);
            Write(
                new JObject
                {
                    ["id"] = id,
                    ["method"] = method,
                    ["params"] = parameters,
                }
            );
            var message = await reply;
            if (message["error"] is JObject error)
                throw new JsonRpcException((int)error["code"], (string)error["message"]);
            return message["result"] as JObject ?? new JObject();
        }

        /// <summary>Tell the program something that it does not reply to.</summary>
        public void Notify(string method) => Write(new JObject { ["method"] = method });

        /// <summary>
        /// Return the parameters of the next notification of this kind. Call it before whatever causes that.
        /// </summary>
        public async Task<JObject> WaitFor(string method, CancellationToken cancel) =>
            (JObject)(await Wait(method, cancel))["params"];

        private Task<JObject> Wait(string key, CancellationToken cancel)
        {
            var source = new TaskCompletionSource<JObject>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            _waiting[key] = source;
            // Now, or it could have ended just before we began to wait.
            if (_process.HasExited)
                source.TrySetException(new ApplicationException("The program has ended"));
            return source.Task.WaitAsync(cancel);
        }

        private void Write(JObject message)
        {
            message["jsonrpc"] = "2.0";
            _process.StandardInput.WriteLine(message.ToString(Formatting.None));
            _process.StandardInput.Flush();
        }

        /// <summary>Stop the program.</summary>
        public void Dispose()
        {
            AiProgram.KillIfRunning(_process);
            _process.Dispose();
        }
    }

    /// <summary>A program's refusal to do what we asked.</summary>
    internal class JsonRpcException : ApplicationException
    {
        /// <summary>The code of the error, which JSON-RPC or the program's own protocol defines.</summary>
        public readonly int Code;

        public JsonRpcException(int code, string message)
            : base(message)
        {
            Code = code;
        }
    }
}
