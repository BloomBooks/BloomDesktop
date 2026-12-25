using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Bloom.Api;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// A conversation with Gemini, through the Agent Client Protocol of Google's Antigravity CLI. See
    /// https://antigravity.google/docs/cli/acp for what it supports, and https://agentclientprotocol.com for the
    /// messages.
    /// </summary>
    public class GeminiAssistant : AiAssistant
    {
        private const int kInitializeRequest = 0;
        private const int kNewSessionRequest = 1;
        private const int kSettingRequest = 2;
        private int _lastPromptId = 100;

        // It asks only about commands that it does not think safe, which it can do only when Windows can shut the
        // others in.
        private const string kModeThatJudges = "auto";
        private const string kModeThatAsks = "accept-edits";
        private const string kDefaultThinking = "medium";
        private const string kModelOption = "model";
        private const string kThinkingOption = "thought_level";

        private string _collectionFolder;
        private string _workFolder;
        private readonly object _lock = new object();

        // Null until Gemini has opened the conversation.
        private string _sessionId;

        // A message that came before that.
        private Action _sendWhenSessionIsOpen;

        // The text so far of each thing that Gemini is saying, by its id.
        private readonly Dictionary<string, string> _texts = new Dictionary<string, string>();

        public GeminiAssistant(IAiAssistantListener listener)
            : base(listener) { }

        protected override IEnumerable<string> GetArguments(string workFolder) =>
            GeminiProgram.GetArguments();

        protected override void AdjustEnvironment(IDictionary<string, string> environment) =>
            // Gemini shuts its commands in, so the guide's tools that cannot work there have us run them.
            // See GuideToolJobs.
            environment["CONNECT_MY_AI_BLOOM"] = BloomServer.ServerUrl;

        protected override void OnStarted(string collectionFolder, string workFolder)
        {
            _collectionFolder = collectionFolder;
            _workFolder = workFolder;
            Request(kInitializeRequest, "initialize", IntroduceBloom());
        }

        /// <summary>The parameters of the first request to the program.</summary>
        internal static JObject IntroduceBloom() =>
            new JObject
            {
                ["protocolVersion"] = 1,
                ["clientCapabilities"] = new JObject(),
                ["clientInfo"] = new JObject
                {
                    ["name"] = "bloom",
                    ["title"] = "Bloom",
                    ["version"] = Shell.GetShortVersionInfo(),
                },
            };

        /// <summary>The parameters of session/new, for a conversation that works in these folders.</summary>
        internal static JObject DescribeSession(string folder, params string[] otherFolders) =>
            new JObject
            {
                ["cwd"] = folder,
                ["additionalDirectories"] = new JArray(otherFolders),
                ["mcpServers"] = new JArray(),
            };

        private void Request(int id, string method, JObject parameters)
        {
            Write(
                new JObject
                {
                    ["jsonrpc"] = "2.0",
                    ["id"] = id,
                    ["method"] = method,
                    ["params"] = parameters,
                }
            );
        }

        /// <inheritdoc />
        public override void Send(string text, IReadOnlyList<string> imagePaths)
        {
            lock (_lock)
            {
                if (_sessionId == null)
                    _sendWhenSessionIsOpen = () => Prompt(text, imagePaths);
                else
                    Prompt(text, imagePaths);
            }
        }

        private void Prompt(string text, IReadOnlyList<string> imagePaths)
        {
            _texts.Clear();
            var prompt = new JArray(
                imagePaths.Select(path => new JObject
                {
                    ["type"] = "image",
                    ["mimeType"] = "image/" + Path.GetExtension(path).TrimStart('.'),
                    ["data"] = Convert.ToBase64String(RobustFile.ReadAllBytes(path)),
                })
            );
            prompt.Add(new JObject { ["type"] = "text", ["text"] = text });
            Request(
                ++_lastPromptId,
                "session/prompt",
                new JObject { ["sessionId"] = _sessionId, ["prompt"] = prompt }
            );
        }

        /// <inheritdoc />
        public override void Use(string model, string thinking)
        {
            base.Use(model, thinking);
            lock (_lock)
            {
                if (_sessionId == null)
                    return; // HandleNewSession will do it.
                // The model first, because it decides which levels there are.
                Set(kModelOption, model);
                Set(kThinkingOption, thinking);
            }
        }

        private void Set(string option, string value) =>
            Request(
                kSettingRequest,
                "session/set_config_option",
                new JObject
                {
                    ["sessionId"] = _sessionId,
                    ["configId"] = option,
                    ["value"] = value,
                }
            );

        /// <inheritdoc />
        public override void Interrupt()
        {
            lock (_lock)
            {
                if (_sessionId != null)
                {
                    // It then replies to the prompt as usual.
                    Write(
                        new JObject
                        {
                            ["jsonrpc"] = "2.0",
                            ["method"] = "session/cancel",
                            ["params"] = new JObject { ["sessionId"] = _sessionId },
                        }
                    );
                    return;
                }
                if (_sendWhenSessionIsOpen == null)
                    return;
                _sendWhenSessionIsOpen = null;
            }
            Listener.OnTurnEnded(this, null);
        }

        /// <inheritdoc />
        public override void AskForUsage() =>
            Task.Run(async () =>
            {
                try
                {
                    var usage = await ((GeminiProgram)AiProgram.Get("gemini")).AskForUsage();
                    Listener.OnUsage(this, ReadUsage(usage));
                }
                catch (Exception e)
                {
                    Logger.WriteEvent(
                        "AI chat could not ask Gemini for its usage: {0}",
                        e.GetType()
                    );
                }
            });

        /// <summary>
        /// Read what "agy usage --json" prints: how much is left for each group of models. The guide's work goes to
        /// Google's own models.
        /// </summary>
        internal static List<AiUsageLimit> ReadUsage(JObject usage)
        {
            var groups = usage.SelectToken("command.data.groups") ?? new JArray();
            var group =
                groups.FirstOrDefault(g => ((string)g["name"])?.Contains("Gemini") == true)
                ?? groups.FirstOrDefault();
            return (group?["buckets"] ?? new JArray())
                .Select(bucket => new AiUsageLimit
                {
                    minutes = GetMinutes((string)bucket["window"]),
                    percentUsed = 100 * (1 - (double)bucket["remaining_fraction"]),
                    resetsAt = bucket["reset_time"] is { Type: not JTokenType.Null } reset
                        ? new DateTimeOffset((DateTime)reset).ToUnixTimeMilliseconds()
                        : null,
                })
                .Where(limit => limit.minutes > 0)
                .ToList();
        }

        // Google documents a limit for a week, and for the paid plans another for five hours.
        private static int GetMinutes(string window)
        {
            if (window == "weekly")
                return 7 * 24 * 60;
            return Regex.IsMatch(window ?? "", "5|five", RegexOptions.IgnoreCase) ? 5 * 60 : 0;
        }

        /// <inheritdoc />
        public override void AnswerPermission(string permissionId, bool allow)
        {
            PermissionRequests.TryRemove(permissionId, out var request);
            Write(
                new JObject
                {
                    ["jsonrpc"] = "2.0",
                    ["id"] = request["id"],
                    ["result"] = new JObject
                    {
                        ["outcome"] = new JObject
                        {
                            ["outcome"] = "selected",
                            ["optionId"] = request[allow ? "allow" : "refuse"],
                        },
                    },
                }
            );
        }

        protected override void HandleOutput(JObject line)
        {
            var method = (string)line["method"];
            if (method == null)
                HandleReply(line);
            else if (line["id"] != null)
                HandleRequestFromGemini(line["id"], method, (JObject)line["params"]);
            else if (method == "session/update")
                HandleUpdate((JObject)line["params"]["update"]);
        }

        /// <summary>Handle Gemini's reply to one of our requests.</summary>
        private void HandleReply(JObject reply)
        {
            var id = (int)reply["id"];
            if (reply["error"] is JObject error)
            {
                // The conversation goes on with the model that it has.
                if (id == kSettingRequest)
                    Logger.WriteEvent("AI chat: Gemini refused a setting: {0}", error["code"]);
                else
                    Listener.OnTurnEnded(this, (string)error["message"]);
                return;
            }
            var result = (JObject)reply["result"];
            if (id == kInitializeRequest)
                Request(
                    kNewSessionRequest,
                    "session/new",
                    DescribeSession(_collectionFolder, _workFolder)
                );
            else if (id == kNewSessionRequest)
                HandleNewSession(result);
            else if (id != kSettingRequest)
                Listener.OnTurnEnded(this, DescribeProblem((string)result["stopReason"]));
        }

        private static string DescribeProblem(string stopReason)
        {
            switch (stopReason)
            {
                case "end_turn":
                case "cancelled":
                    return null;
                case "refusal":
                    return "Gemini will not do this.";
                default:
                    return "Gemini stopped before it was done. You can tell it to go on.";
            }
        }

        private void HandleNewSession(JObject session)
        {
            Plan = GetPlan(session);
            var models = GetModels(session);
            // What the person chose some time ago can be gone.
            var model = models.FirstOrDefault(m => m.id == Model);
            var levels = (model ?? models[0]).thinkingLevels;
            lock (_lock)
            {
                _sessionId = (string)session["sessionId"];
                Request(
                    kSettingRequest,
                    "session/set_mode",
                    new JObject
                    {
                        ["sessionId"] = _sessionId,
                        ["modeId"] = CanJudgeSteps(session) ? kModeThatJudges : kModeThatAsks,
                    }
                );
                Use(
                    model?.id ?? (string)FindOption(session, kModelOption)["currentValue"],
                    levels.Contains(Thinking) ? Thinking
                        : levels.Contains(kDefaultThinking) ? kDefaultThinking
                        : levels.FirstOrDefault()
                );
                _sendWhenSessionIsOpen?.Invoke();
                _sendWhenSessionIsOpen = null;
            }
            Listener.OnModels(this, models);
        }

        /// <summary>
        /// Whether Gemini can judge by itself which steps are safe. If not, it asks before each command.
        /// </summary>
        /// <param name="session">the result of session/new</param>
        internal static bool CanJudgeSteps(JObject session) =>
            session
                .SelectTokens("modes.availableModes[*].id")
                .Any(id => (string)id == kModeThatJudges);

        /// <summary>
        /// Get the person's plan, such as "free". Google calls it "free-tier", and has other names around that of a paid
        /// one.
        /// </summary>
        /// <param name="session">the result of session/new</param>
        internal static string GetPlan(JObject session)
        {
            var tier = (string)session.SelectToken("_meta.antigravity.tier.id");
            if (tier == null)
                return null;
            var match = Regex.Match(tier, @"free|plus|pro|ultra", RegexOptions.IgnoreCase);
            return match.Success ? match.Value.ToLowerInvariant() : tier;
        }

        private static JToken FindOption(JObject session, string id) =>
            session["configOptions"].First(o => (string)o["id"] == id);

        /// <summary>
        /// Get the models that the person's account offers. The list of levels to think is only that of the model in
        /// use, but there is another list, with each model at each level, such as "gemini-helium-high".
        /// </summary>
        private static List<AiModel> GetModels(JObject session)
        {
            var withLevel = session
                .SelectTokens("models.availableModels[*].modelId")
                .Select(id => (string)id)
                .ToHashSet();
            return FindOption(session, kModelOption)["options"]
                .Select(option => new AiModel
                {
                    id = (string)option["value"],
                    name = (string)option["name"],
                    description = (string)option["description"],
                    thinkingLevels = ThinkingLevels
                        .Where(level => withLevel.Contains($"{option["value"]}-{level}"))
                        .ToList(),
                })
                .ToList();
        }

        /// <summary>Handle a question that Gemini waits for us to answer.</summary>
        private void HandleRequestFromGemini(JToken id, string method, JObject parameters)
        {
            if (method != "session/request_permission")
            {
                Write(
                    new JObject
                    {
                        ["jsonrpc"] = "2.0",
                        ["id"] = id,
                        ["error"] = new JObject
                        {
                            ["code"] = -32601,
                            ["message"] = "Bloom does not support " + method,
                        },
                    }
                );
                return;
            }
            // Never one of the options that also allow or refuse whatever comes later.
            JToken FindAnswer(string kind) =>
                parameters["options"].First(o => (string)o["kind"] == kind)["optionId"];
            var permissionId = "permission-" + id;
            PermissionRequests[permissionId] = new JObject
            {
                ["id"] = id,
                ["allow"] = FindAnswer("allow_once"),
                ["refuse"] = FindAnswer("reject_once"),
            };
            var toolCall = parameters["toolCall"];
            var input = toolCall["rawInput"];
            Listener.OnPermissionNeeded(
                this,
                permissionId,
                (string)input?["toolSummary"] ?? "Do something outside this collection",
                (string)input?["CommandLine"] ?? (string)toolCall["title"] ?? ""
            );
        }

        /// <summary>Handle news of what Gemini is doing. We only show what it says.</summary>
        private void HandleUpdate(JObject update)
        {
            if (
                (string)update["sessionUpdate"] != "agent_message_chunk"
                || (string)update["content"]["type"] != "text"
            )
                return;
            // The ids of a later prompt could be the same.
            var textId = $"{_lastPromptId}-{update["messageId"]}";
            _texts[textId] =
                _texts.GetValueOrDefault(textId, "") + (string)update["content"]["text"];
            Listener.OnText(this, textId, _texts[textId]);
        }
    }
}
