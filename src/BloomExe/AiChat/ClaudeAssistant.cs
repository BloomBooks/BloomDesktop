using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Utils;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// A conversation with Claude Code. See https://code.claude.com/docs/en/headless for the messages.
    /// Those of type control_request are not documented there; they are what Anthropic's own Agent SDK
    /// uses (https://github.com/anthropics/claude-agent-sdk-python).
    /// </summary>
    public class ClaudeAssistant : AiAssistant
    {
        private const string kInitializeRequest = "initialize";
        private const string kUsageRequest = "get_usage";

        // Claude Code's name for the latest model of a family.
        private const string kDefaultModel = "opus";
        private string _currentTextId;
        private string _currentText;
        private int _requestCount;
        private volatile bool _interrupted;

        private readonly object _lock = new object();

        // Whether Claude Code has told us its models, so that it has one that it can use.
        private bool _isReady;

        // A message that came before that.
        private JObject _messageThatWaits;

        public ClaudeAssistant(AiProgram program, IAiAssistantListener listener)
            : base(program, listener)
        {
            Use(kDefaultModel, kUsualThinking);
        }

        protected override IEnumerable<string> GetArguments(string workFolder)
        {
            var arguments = new List<string>
            {
                "-p",
                "--input-format",
                "stream-json",
                "--output-format",
                "stream-json",
                "--verbose",
                "--include-partial-messages",
                // Without the instructions, hooks and connections that the person set up for other
                // work. (--bare would do that too, but it ignores the person's Claude subscription.)
                "--setting-sources=",
                "--strict-mcp-config",
                "--tools",
                "Bash,PowerShell,Read,Edit,Write,Glob,Grep,WebSearch,WebFetch,Skill",
                "--plugin-dir",
                AssistantSkills.Folder,
                // Its own skills are for programmers, and would cost the person some 1,500 tokens in every chat.
                "--settings",
                "{\"disableBundledSkills\":true}",
                // Claude Code judges for itself which actions are safe, and asks about the others.
                "--permission-mode",
                "auto",
                "--permission-prompt-tool",
                "stdio",
                "--model",
                Model,
                "--add-dir",
                AssistantSkills.Folder,
                workFolder,
            };
            // Some models have no levels.
            if (Thinking != null)
                arguments.AddRange(new[] { "--effort", Thinking });
            if (SessionId != null)
                arguments.AddRange(new[] { "--resume", SessionId });
            return arguments;
        }

        protected override void AdjustEnvironment(IDictionary<string, string> environment)
        {
            // When Claude Code started Bloom, as in development, these would make this one think that
            // it is part of that session.
            foreach (
                var name in environment
                    .Keys.Where(k =>
                        k == "CLAUDECODE" || k.StartsWith("CLAUDE_CODE_", StringComparison.Ordinal)
                    )
                    .ToList()
            )
                environment.Remove(name);
            environment["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] = "1";
            // Otherwise it has the model think of a title for the conversation, which nobody sees and the person pays for.
            environment["CLAUDE_CODE_DISABLE_TERMINAL_TITLE"] = "1";
            base.AdjustEnvironment(environment);
        }

        protected override void OnStarted(string collectionFolder, string workFolder) =>
            Request(kInitializeRequest);

        /// <inheritdoc />
        public override void Use(string model, string thinking)
        {
            var isSame = model == Model && thinking == Thinking;
            base.Use(model, thinking);
            if (isSame || !IsStarted)
                return; // GetArguments passes them.
            Request("set_model", new JObject { ["model"] = model });
            Request(
                "apply_flag_settings",
                new JObject { ["settings"] = new JObject { ["effortLevel"] = thinking } }
            );
        }

        /// <inheritdoc />
        public override void Send(string text, IReadOnlyList<string> imagePaths)
        {
            _interrupted = false;
            var content = new JArray(
                imagePaths.Select(path => new JObject
                {
                    ["type"] = "image",
                    ["source"] = new JObject
                    {
                        ["type"] = "base64",
                        ["media_type"] = "image/" + Path.GetExtension(path).TrimStart('.'),
                        ["data"] = Convert.ToBase64String(RobustFile.ReadAllBytes(path)),
                    },
                })
            );
            content.Add(new JObject { ["type"] = "text", ["text"] = text });
            var message = new JObject
            {
                ["type"] = "user",
                ["message"] = new JObject { ["role"] = "user", ["content"] = content },
                ["parent_tool_use_id"] = null,
            };
            lock (_lock)
            {
                if (_isReady)
                    Write(message);
                else
                    _messageThatWaits = message;
            }
        }

        /// <inheritdoc />
        public override void Interrupt()
        {
            _interrupted = true;
            lock (_lock)
            {
                if (_messageThatWaits == null)
                {
                    Request("interrupt");
                    return;
                }
                _messageThatWaits = null;
            }
            Listener.OnTurnEnded(this, null);
        }

        /// <inheritdoc />
        public override void AskForUsage(int question = 0) =>
            Request(kUsageRequest, id: $"{kUsageRequest} {question}");

        private void Request(string subtype, JObject details = null, string id = null)
        {
            var request = details ?? new JObject();
            request["subtype"] = subtype;
            Write(
                new JObject
                {
                    ["type"] = "control_request",
                    // The reply repeats this, so it also tells us what the reply is about.
                    ["request_id"] = id ?? subtype + ++_requestCount,
                    ["request"] = request,
                }
            );
        }

        /// <inheritdoc />
        public override void AnswerPermission(string permissionId, bool allow)
        {
            PermissionRequests.TryRemove(permissionId, out var input);
            var answer = allow
                ? new JObject { ["behavior"] = "allow", ["updatedInput"] = input }
                : new JObject
                {
                    ["behavior"] = "deny",
                    ["message"] = "The person said no to this.",
                };
            Write(
                new JObject
                {
                    ["type"] = "control_response",
                    ["response"] = new JObject
                    {
                        ["subtype"] = "success",
                        ["request_id"] = permissionId,
                        ["response"] = answer,
                    },
                }
            );
        }

        /// <inheritdoc />
        public override string FindSessionFile() =>
            AiTranscript.FindClaudeSessionFile(SessionId, Account);

        protected override void HandleOutput(JObject line)
        {
            SessionId = (string)line["session_id"] ?? SessionId;
            if ((string)line["type"] == "assistant")
                foreach (var use in FindBlocks(line, "tool_use"))
                    TellToolUse((string)use["name"], use["input"], (string)use["id"]);
            if ((string)line["type"] == "user")
                foreach (var toolResult in FindBlocks(line, "tool_result"))
                    Listener.OnStepEnded(this, (string)toolResult["tool_use_id"]);
            // Something that a helper of Claude's says is not for the person.
            if (line["parent_tool_use_id"]?.Type == JTokenType.String)
                return;
            switch ((string)line["type"])
            {
                case "stream_event":
                    HandleStreamEvent((JObject)line["event"]);
                    break;
                case "assistant":
                    foreach (var block in line["message"]["content"])
                    {
                        if ((string)block["type"] != "text")
                            continue;
                        // The complete text of what we have been getting in pieces.
                        Listener.OnText(
                            this,
                            _currentTextId ?? Guid.NewGuid().ToString(),
                            (string)block["text"]
                        );
                        _currentTextId = null;
                    }
                    break;
                case "control_request":
                    HandleControlRequest((string)line["request_id"], (JObject)line["request"]);
                    break;
                case "control_response":
                    HandleReply((JObject)line["response"]);
                    break;
                case "result":
                    _currentTextId = null;
                    // Of this turn only. That of the "assistant" lines does not have all that the model wrote.
                    if (line["usage"] is JObject usage)
                        Listener.OnTokens(
                            this,
                            (long)usage["input_tokens"]
                                + ((long?)usage["cache_creation_input_tokens"] ?? 0),
                            (long)usage["output_tokens"]
                        );
                    Listener.OnTurnEnded(
                        this,
                        (bool)line["is_error"] && !_interrupted ? DescribeProblem(line) : null
                    );
                    break;
            }
        }

        /// <summary>The parts of one type in the message of a line. The content can also be a mere string.</summary>
        private static IEnumerable<JToken> FindBlocks(JObject line, string type) =>
            line["message"]["content"] is JArray content
                ? content.Where(block => (string)block["type"] == type)
                : Enumerable.Empty<JToken>();

        /// <summary>Tell the listener about one use of a tool.</summary>
        private void TellToolUse(string tool, JToken input, string id)
        {
            var file = (string)input["file_path"];
            var openedFile = tool == "Read" ? file : null;
            var command = tool is "Bash" or "PowerShell" ? (string)input["command"] : null;
            var skill = tool == "Skill" ? (string)input["skill"] : null;
            var step = new AiStep
            {
                command =
                    command
                    ?? file
                    ?? (string)input["url"]
                    ?? (string)input["query"]
                    ?? (string)input["pattern"],
                skills = AiActivity.GetSubjects(openedFile, command, skill),
                pictureProgram = command == null ? null : AiPictureProgram.Find(command),
            };
            step.label =
                (string)input["description"]
                ?? DescribeTool(tool, Path.GetFileName(file), step.skills.FirstOrDefault());
            TellActivity(AiActivity.Describe(openedFile, command, skill), step, id);
        }

        /// <summary>Say what the AI does with a tool, when it does not say so itself.</summary>
        /// <param name="file">the name of the file that the tool gets, or null</param>
        /// <param name="subject">what the skill is about that the AI reads, or null</param>
        private static string DescribeTool(string tool, string file, string subject)
        {
            if (subject != null)
                return $"Read about {subject}";
            switch (tool)
            {
                case "Read":
                    return (AiActivity.IsPicture(file) ? "Look at " : "Read ") + file;
                case "Edit":
                    return $"Change {file}";
                case "Write":
                    return $"Write {file}";
                case "Glob":
                    return "Look for files";
                case "Grep":
                    return "Search in files";
                case "WebSearch":
                    return "Search the web";
                case "WebFetch":
                    return "Read a web page";
                case "Bash":
                case "PowerShell":
                    return "Run a command";
                default:
                    return $"Use the tool {tool}";
            }
        }

        /// <summary>Handle a piece of something that Claude is in the middle of saying.</summary>
        private void HandleStreamEvent(JObject streamEvent)
        {
            var type = (string)streamEvent["type"];
            if (
                type == "content_block_start"
                && (string)streamEvent["content_block"]["type"] == "text"
            )
            {
                _currentTextId = Guid.NewGuid().ToString();
                _currentText = "";
            }
            else if (
                type == "content_block_delta"
                && (string)streamEvent["delta"]["type"] == "text_delta"
                && _currentTextId != null
            )
            {
                _currentText += (string)streamEvent["delta"]["text"];
                Listener.OnText(this, _currentTextId, _currentText);
            }
        }

        /// <summary>Handle Claude Code's reply to one of our requests.</summary>
        private void HandleReply(JObject reply)
        {
            var requestId = (string)reply["request_id"];
            var isAboutStart = requestId.StartsWith(kInitializeRequest, StringComparison.Ordinal);
            if ((string)reply["subtype"] != "success")
                Logger.WriteEvent(
                    "AI chat: {0} failed: {1}",
                    requestId,
                    PersonalDetails.Remove(reply["error"]?.ToString() ?? "")
                );
            else if (requestId.StartsWith(kUsageRequest, StringComparison.Ordinal))
                Listener.OnUsage(
                    this,
                    GetUsage(reply["response"]["rate_limits"]),
                    int.Parse(requestId.Substring(kUsageRequest.Length))
                );
            else if (isAboutStart && !HandleModels(reply["response"]))
                return;
            if (!isAboutStart)
                return;
            lock (_lock)
            {
                _isReady = true;
                if (_messageThatWaits != null)
                    Write(_messageThatWaits);
                _messageThatWaits = null;
            }
            Listener.OnReady(this);
        }

        /// <summary>
        /// Handle what Claude Code tells about itself as it starts. Returns false if nobody is signed in, or if the
        /// person's account has no model that is good enough.
        /// </summary>
        private bool HandleModels(JToken response)
        {
            Plan = (string)response.SelectToken("account.subscriptionType");
            if (IsSignedOut(response["account"]))
            {
                EndBecauseNobodyIsSignedIn();
                return false;
            }
            // Without a list, we do not keep the person from trying.
            return response["models"] is not JArray models
                || UseGoodModel(
                    models
                        .Where(m =>
                            // "default" is one of the others, and "overflow" marks the older ones.
                            (string)m["value"] != "default"
                            && (bool?)m["overflow"] != true
                        )
                        .Select(m => new AiModel
                        {
                            id = (string)m["value"],
                            exactId = (string)m["resolvedModel"],
                            name = (string)m["displayName"],
                            description = (string)m["description"],
                            thinkingLevels = ThinkingLevels
                                .Intersect(
                                    m["supportedEffortLevels"]?.Values<string>() ?? new string[0]
                                )
                                .ToList(),
                        })
                        .ToList(),
                    kDefaultModel
                );
        }

        // Of an account with a subscription it does not name the source, and of a key it says so separately. Somebody can
        // also have set it up to use Claude through another company.
        private static bool IsSignedOut(JToken account) =>
            (string)account?["tokenSource"] == "none"
            && account["apiKeySource"] == null
            && (string)account["apiProvider"] is (null or "firstParty");

        /// <summary>Handle a question that Claude Code waits for us to answer.</summary>
        private void HandleControlRequest(string requestId, JObject request)
        {
            if ((string)request["subtype"] != "can_use_tool")
                return;
            var input = request["input"];
            PermissionRequests[requestId] = input;
            Listener.OnPermissionNeeded(
                this,
                requestId,
                (string)input["description"] ?? (string)request["tool_name"],
                (string)input["command"]
                    ?? (string)input["file_path"]
                    ?? (string)input["url"]
                    ?? input.ToString()
            );
        }

        /// <summary>
        /// Get the limits that apply to everything that the person does with Claude. There can be others,
        /// for one model. <paramref name="limits"/> is null for an account that pays by use.
        /// </summary>
        private static List<AiUsageLimit> GetUsage(JToken limits)
        {
            var result = new List<AiUsageLimit>();
            foreach (var (name, hours) in new[] { ("five_hour", 5), ("seven_day", 7 * 24) })
            {
                if (limits?.SelectToken(name) is not JObject limit)
                    continue;
                var resetsAt = (DateTime?)limit["resets_at"];
                var precise = (double?)limit["utilization_precise"];
                result.Add(
                    new AiUsageLimit
                    {
                        minutes = hours * 60,
                        percentUsed = precise ?? (double)limit["utilization"],
                        Step = precise == null ? 1 : 0.1,
                        resetsAt = resetsAt.HasValue
                            ? new DateTimeOffset(resetsAt.Value).ToUnixTimeMilliseconds()
                            : null,
                    }
                );
            }
            return result;
        }

        private static string DescribeProblem(JObject result)
        {
            var text = (string)result["result"];
            if (!string.IsNullOrEmpty(text))
                return text;
            return string.Join("\n", result["errors"]?.Values<string>() ?? new string[0]);
        }
    }
}
