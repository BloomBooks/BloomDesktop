using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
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
    public class GeminiAssistant : JsonRpcAssistant
    {
        private const int kNewSessionRequest = 1;
        private const int kSettingRequest = 2;
        private int _lastPromptId = 100;

        // It asks only about commands that it does not think safe, which it can do only when Windows can shut the
        // others in.
        private const string kModeThatJudges = "auto";
        private const string kModeThatAsks = "accept-edits";
        private const string kModelOption = "model";
        private const string kThinkingOption = "thought_level";

        private readonly object _lock = new object();

        // Null until Gemini has opened the conversation. SessionId is the same, but can be there before that.
        private string _sessionId;

        // The settings that Gemini does not have yet. It gets each when it has replied to the one before, because it
        // may handle requests that come together in any order.
        private readonly Queue<(string method, JObject parameters)> _settings =
            new Queue<(string method, JObject parameters)>();

        // A message that came before Gemini had opened the conversation, or before it had all settings.
        private Action _sendWhenReady;

        public GeminiAssistant(AiProgram program, IAiAssistantListener listener)
            : base(program, listener) { }

        protected override IEnumerable<string> GetArguments(string workFolder) =>
            GeminiProgram.GetArguments();

        protected override JObject Introduction => IntroduceBloom();

        /// <summary>The parameters of the first request to the program.</summary>
        internal static JObject IntroduceBloom() =>
            new JObject
            {
                ["protocolVersion"] = 1,
                ["clientCapabilities"] = new JObject(),
                ["clientInfo"] = JsonRpc.ClientInfo,
            };

        /// <summary>The parameters of session/new, for a conversation that works in these folders.</summary>
        internal static JObject DescribeSession(string folder, params string[] otherFolders) =>
            new JObject
            {
                ["cwd"] = folder,
                ["additionalDirectories"] = new JArray(otherFolders),
                ["mcpServers"] = new JArray(),
            };

        /// <inheritdoc />
        public override void Send(string text, IReadOnlyList<string> imagePaths)
        {
            lock (_lock)
            {
                if (_sessionId == null || _settings.Any())
                    _sendWhenReady = () => Prompt(text, imagePaths);
                else
                    Prompt(text, imagePaths);
            }
        }

        private void Prompt(string text, IReadOnlyList<string> imagePaths)
        {
            ForgetTexts();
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
                Set(SettingsOfModel);
            }
        }

        // The model first, because it decides which levels there are.
        private (string method, JObject parameters)[] SettingsOfModel =>
            new[] { MakeOption(kModelOption, Model), MakeOption(kThinkingOption, Thinking) };

        private static (string method, JObject parameters) MakeOption(string id, string value) =>
            ("session/set_config_option", new JObject { ["configId"] = id, ["value"] = value });

        /// <summary>Change these settings, in this order. Call it inside the lock.</summary>
        private void Set(IEnumerable<(string method, JObject parameters)> settings)
        {
            var isWaitingForReply = _settings.Any();
            foreach (var setting in settings)
                _settings.Enqueue(setting);
            if (!isWaitingForReply)
                RequestFirstSetting();
        }

        private void RequestFirstSetting()
        {
            var (method, parameters) = _settings.Peek();
            parameters["sessionId"] = _sessionId;
            Request(kSettingRequest, method, parameters);
        }

        /// <summary>Gemini has replied to the first of the settings, so go on with what waits for that.</summary>
        private void HandleReplyToSetting()
        {
            lock (_lock)
            {
                _settings.TryDequeue(out _);
                if (_settings.Any())
                {
                    RequestFirstSetting();
                    return;
                }
                _sendWhenReady?.Invoke();
                _sendWhenReady = null;
            }
            Listener.OnReady(this);
        }

        /// <inheritdoc />
        public override void Interrupt()
        {
            lock (_lock)
            {
                if (_sendWhenReady == null)
                {
                    // It then replies to the prompt as usual.
                    if (_sessionId != null)
                        Notify("session/cancel", new JObject { ["sessionId"] = _sessionId });
                    return;
                }
                _sendWhenReady = null;
            }
            Listener.OnTurnEnded(this, null);
        }

        /// <inheritdoc />
        public override void AskForUsage(int question = 0) =>
            Task.Run(async () =>
            {
                try
                {
                    var usage = await ((GeminiProgram)Program).AskForUsage(
                        mustBeNew: question != 0
                    );
                    Listener.OnUsage(this, ReadUsage(usage), question);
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
        /// Read what "agy usage --json" prints: how much is left for each group of models. The Assistant's work goes to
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
                    Step = HasTenthsOfPercent((double)bucket["remaining_fraction"]) ? 0.1 : 1,
                    resetsAt = bucket["reset_time"] is { Type: not JTokenType.Null } reset
                        ? new DateTimeOffset((DateTime)reset).ToUnixTimeMilliseconds()
                        : null,
                })
                .Where(limit => limit.minutes > 0)
                .ToList();
        }

        // Google does not say how exact its numbers are.
        private static bool HasTenthsOfPercent(double fraction) =>
            Math.Abs(fraction - Math.Round(fraction, 2)) > 0.0001;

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
            Reply(
                request["id"],
                new JObject
                {
                    ["outcome"] = new JObject
                    {
                        ["outcome"] = "selected",
                        ["optionId"] = request[allow ? "allow" : "refuse"],
                    },
                }
            );
        }

        protected override void HandleError(int id, JObject error)
        {
            if (id == kSettingRequest)
            {
                // The conversation goes on with the one that it has.
                Logger.WriteEvent("AI chat: Gemini refused a setting: {0}", error["code"]);
                HandleReplyToSetting();
            }
            else if (id is kInitializeRequest or kNewSessionRequest)
                EndBecauseItCannotStart((string)error["message"]);
            else
                Listener.OnTurnEnded(this, (string)error["message"]);
        }

        protected override void HandleResult(int id, JObject result)
        {
            if (id == kInitializeRequest)
            {
                var session = DescribeSession(CollectionFolder, WorkFolder);
                if (SessionId != null)
                    session["sessionId"] = SessionId;
                Request(
                    kNewSessionRequest,
                    SessionId == null ? "session/new" : "session/resume",
                    session
                );
            }
            else if (id == kNewSessionRequest)
                HandleNewSession(result);
            else if (id == kSettingRequest)
                HandleReplyToSetting();
            else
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
            if (
                !UseGoodModel(
                    GetModels(session),
                    (string)FindOption(session, kModelOption)["currentValue"]
                )
            )
                return;
            lock (_lock)
            {
                // The reply to session/resume need not repeat the id.
                SessionId = _sessionId = (string)session["sessionId"] ?? SessionId;
                var mode = CanJudgeSteps(session) ? kModeThatJudges : kModeThatAsks;
                Set(
                    SettingsOfModel.Prepend(("session/set_mode", new JObject { ["modeId"] = mode }))
                );
            }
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

        protected override bool HandleRequest(JToken id, string method, JObject parameters)
        {
            if (method != "session/request_permission")
                return false;
            // Never one of the options that also allow or refuse whatever comes later.
            JToken FindAnswer(string kind) =>
                parameters["options"].First(o => (string)o["kind"] == kind)["optionId"];
            var permissionId = IdPrefix + "permission-" + id;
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
            return true;
        }

        protected override void HandleNotification(string method, JObject parameters)
        {
            if (method != "session/update")
                return;
            var update = parameters["update"];
            var kind = (string)update["sessionUpdate"];
            if (kind == "tool_call")
            {
                var openedFile =
                    (string)update["kind"] == "read"
                        ? (string)update.SelectToken("locations[0].path")
                        : null;
                var command = (string)update.SelectToken("rawInput.CommandLine");
                // Of other tools, it tells us no more than that.
                if (openedFile != null || command != null)
                    TellToolUse(
                        (string)update["toolCallId"],
                        openedFile,
                        command,
                        label: (string)update.SelectToken("rawInput.toolSummary")
                    );
            }
            else if (
                kind == "tool_call_update"
                && (string)update["status"] is "completed" or "failed"
            )
                Listener.OnStepEnded(this, (string)update["toolCallId"]);
            else if (kind == "agent_message_chunk" && (string)update["content"]["type"] == "text")
                // The ids of a later prompt could be the same.
                AddToText(
                    $"{_lastPromptId}-{update["messageId"]}",
                    (string)update["content"]["text"]
                );
        }
    }
}
