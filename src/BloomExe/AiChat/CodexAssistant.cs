using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Bloom.Api;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// A conversation with OpenAI's Codex, through its app server. See
    /// https://learn.chatgpt.com/docs/app-server for the messages.
    /// </summary>
    public class CodexAssistant : AiAssistant
    {
        private const int kInitializeRequest = 0;
        private const int kStartThreadRequest = 1;
        private const int kListModelsRequest = 2;
        private const int kUsageRequest = 3;
        private int _lastRequestId = kUsageRequest;

        // Codex's own default can be "low", with which a model does worse on books.
        private const string kDefaultThinking = "medium";

        private string _threadId;
        private string _turnId;

        // Whether the person pressed Stop before Codex had told us the id of the turn, which stopping needs.
        private bool _mustInterruptAtStart;
        private string _collectionFolder;
        private string _workFolder;
        private readonly object _lock = new object();

        // A message that came before Codex had opened the conversation.
        private Action _sendWhenThreadIsOpen;

        // The text so far of each thing that Codex is saying, by its id.
        private readonly Dictionary<string, string> _texts = new Dictionary<string, string>();

        public CodexAssistant(IAiAssistantListener listener)
            : base(listener) { }

        protected override IEnumerable<string> GetArguments(string workFolder)
        {
            // Prefer the kind of protection that needs no administrator, on computers that have it.
            return new[] { "app-server", "-c", "features.prefer_mxc=true" };
        }

        protected override void AdjustEnvironment(IDictionary<string, string> environment)
        {
            new CodexProgram().UseAccount(environment, Account);
            // Codex shuts its commands in, so the guide's tools that cannot work there have us run them.
            // See GuideToolJobs.
            environment["CONNECT_MY_AI_BLOOM"] = BloomServer.ServerUrl;
        }

        protected override void OnStarted(string collectionFolder, string workFolder)
        {
            _collectionFolder = collectionFolder;
            _workFolder = workFolder;
            Request(kInitializeRequest, "initialize", IntroduceBloom());
        }

        /// <summary>The parameters of the first request to Codex.</summary>
        internal static JObject IntroduceBloom() =>
            new JObject
            {
                ["clientInfo"] = new JObject
                {
                    ["name"] = "bloom",
                    ["title"] = "Bloom",
                    ["version"] = Shell.GetShortVersionInfo(),
                },
            };

        private void Request(int id, string method, JObject parameters)
        {
            Write(
                new JObject
                {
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
                _mustInterruptAtStart = false;
                if (_threadId == null)
                    _sendWhenThreadIsOpen = () => StartTurn(text, imagePaths);
                else
                    StartTurn(text, imagePaths);
            }
        }

        private void StartTurn(string text, IReadOnlyList<string> imagePaths)
        {
            var input = new JArray(
                imagePaths.Select(path => new JObject { ["type"] = "localImage", ["path"] = path })
            );
            input.Add(new JObject { ["type"] = "text", ["text"] = text });
            Request(
                ++_lastRequestId,
                "turn/start",
                new JObject
                {
                    ["threadId"] = _threadId,
                    ["input"] = input,
                    ["model"] = Model,
                    ["effort"] = Thinking,
                    ["sandboxPolicy"] = new JObject
                    {
                        ["type"] = "workspaceWrite",
                        ["writableRoots"] = new JArray(
                            _collectionFolder,
                            _workFolder,
                            SnapshotTool.StoresFolder
                        ),
                        // The guide's tools talk to this Bloom.
                        ["networkAccess"] = true,
                    },
                }
            );
        }

        /// <inheritdoc />
        public override void Interrupt()
        {
            lock (_lock)
            {
                _mustInterruptAtStart = _turnId == null;
                if (_mustInterruptAtStart)
                    return;
                Request(
                    ++_lastRequestId,
                    "turn/interrupt",
                    new JObject { ["threadId"] = _threadId, ["turnId"] = _turnId }
                );
            }
        }

        /// <inheritdoc />
        public override void AskForUsage() =>
            Request(kUsageRequest, "account/rateLimits/read", new JObject());

        /// <inheritdoc />
        public override void AnswerPermission(string permissionId, bool allow)
        {
            // The id in the form (number or string) that Codex used.
            PermissionRequests.TryRemove(permissionId, out var id);
            Write(
                new JObject
                {
                    ["id"] = id,
                    ["result"] = new JObject { ["decision"] = allow ? "accept" : "decline" },
                }
            );
        }

        protected override void HandleOutput(JObject line)
        {
            var method = (string)line["method"];
            if (method == null)
                HandleReply(line);
            else if (line["id"] != null)
                HandleRequestFromCodex(line["id"], method, (JObject)line["params"]);
            else
                HandleNotification(method, (JObject)line["params"]);
        }

        /// <summary>Handle Codex's reply to one of our requests.</summary>
        private void HandleReply(JObject reply)
        {
            if (reply["error"] != null)
            {
                // An account that pays by use has no limits to tell us.
                var id = (int)reply["id"];
                if (id == kUsageRequest)
                    return;
                var problem = (string)reply["error"]["message"];
                if (id is kInitializeRequest or kListModelsRequest or kStartThreadRequest)
                {
                    // There will be no conversation, so nothing that the person says could reach Codex.
                    Dispose();
                    Listener.OnExited(this, problem);
                }
                else
                    Listener.OnTurnEnded(this, problem);
                return;
            }
            switch ((int)reply["id"])
            {
                case kInitializeRequest:
                    Write(new JObject { ["method"] = "initialized" });
                    Request(kListModelsRequest, "model/list", new JObject());
                    break;
                case kListModelsRequest:
                    HandleModels(reply["result"]["data"]);
                    Request(
                        kStartThreadRequest,
                        "thread/start",
                        new JObject
                        {
                            ["cwd"] = _collectionFolder,
                            ["approvalPolicy"] = "on-request",
                            ["approvalsReviewer"] = "user",
                            ["sandbox"] = "workspace-write",
                            // Without what the person set up in Codex for other work.
                            ["config"] = new JObject
                            {
                                ["project_doc_max_bytes"] = 0,
                                ["features.plugins"] = false,
                                ["features.hooks"] = false,
                                ["features.apps"] = false,
                            },
                        }
                    );
                    break;
                case kUsageRequest:
                    var limits = reply["result"]["rateLimits"];
                    Plan = (string)limits["planType"];
                    Listener.OnUsage(
                        this,
                        new[] { limits["primary"], limits["secondary"] }
                            .OfType<JObject>()
                            .Select(limit => new AiUsageLimit
                            {
                                minutes = (int)limit["windowDurationMins"],
                                percentUsed = (double)limit["usedPercent"],
                                resetsAt = (long?)limit["resetsAt"] * 1000,
                            })
                            .ToList()
                    );
                    break;
                case kStartThreadRequest:
                    lock (_lock)
                    {
                        _threadId = (string)reply["result"]["thread"]["id"];
                        _sendWhenThreadIsOpen?.Invoke();
                        _sendWhenThreadIsOpen = null;
                    }
                    break;
            }
        }

        /// <summary>Handle the list of the models that the person's account offers.</summary>
        private void HandleModels(JToken models)
        {
            // Not the one that the person's Codex settings name, because that can be one that is no longer
            // offered, and Codex does not notice that by itself.
            if (models.All(m => (string)m["id"] != Model))
            {
                var best = FindBestModel(models);
                Use(
                    (string)best["id"],
                    GetThinkingLevels(best).Contains(kDefaultThinking)
                        ? kDefaultThinking
                        : (string)best["defaultReasoningEffort"]
                );
            }
            Listener.OnModels(
                this,
                models
                    .Select(m => new AiModel
                    {
                        id = (string)m["id"],
                        name = (string)m["displayName"],
                        description = (string)m["description"],
                        thinkingLevels = GetThinkingLevels(m),
                        oftenMakesMistakes = OftenMakesMistakes(m),
                    })
                    .ToList()
            );
        }

        /// <summary>
        /// The model for somebody who has not chosen one: Codex's own default, unless that is one of the
        /// weak ones and there is a better one. Codex lists the strongest first.
        /// </summary>
        private static JToken FindBestModel(JToken models)
        {
            var defaultModel = models.First(m => (bool)m["isDefault"]);
            return models
                    .OrderByDescending(m => m == defaultModel)
                    .FirstOrDefault(m => !OftenMakesMistakes(m))
                ?? defaultModel;
        }

        // The small models of OpenAI. In December 2026 we had Codex do six requests about books, such as Bloom's
        // users make. GPT-6.3-Astra did all of them, and GPT-6.2-Sol and GPT-6-Sol nearly all. GPT-6.1-Terra,
        // GPT-6-Luna and GPT-5.6-Luna failed many, and GPT-5.6-Luna said that it was done when it was not.
        // Check this again when there are new models.
        private static readonly Regex kWeakModels = new Regex(
            @"\b(luna|terra)\b",
            RegexOptions.IgnoreCase
        );

        private static bool OftenMakesMistakes(JToken model) =>
            kWeakModels.IsMatch((string)model["id"]);

        private static List<string> GetThinkingLevels(JToken model) =>
            ThinkingLevels
                .Intersect(
                    model["supportedReasoningEfforts"].Select(e => (string)e["reasoningEffort"])
                )
                .ToList();

        /// <summary>Handle a question that Codex waits for us to answer.</summary>
        private void HandleRequestFromCodex(JToken id, string method, JObject parameters)
        {
            if (
                method != "item/commandExecution/requestApproval"
                && method != "item/fileChange/requestApproval"
            )
            {
                // Codex waits for an answer to everything that it asks.
                Write(
                    new JObject
                    {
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
            var permissionId = id.ToString();
            PermissionRequests[permissionId] = id;
            Listener.OnPermissionNeeded(
                this,
                permissionId,
                (string)parameters["reason"] ?? "Do something outside this collection",
                (string)parameters["command"] ?? ""
            );
        }

        private void HandleNotification(string method, JObject parameters)
        {
            switch (method)
            {
                case "turn/started":
                    lock (_lock)
                    {
                        _turnId = (string)parameters["turn"]["id"];
                        if (_mustInterruptAtStart)
                            Interrupt();
                    }
                    break;
                case "item/agentMessage/delta":
                    var textId = (string)parameters["itemId"];
                    _texts[textId] =
                        _texts.GetValueOrDefault(textId, "") + (string)parameters["delta"];
                    Listener.OnText(this, textId, _texts[textId]);
                    break;
                case "item/completed":
                    var item = parameters["item"];
                    if ((string)item["type"] == "agentMessage")
                        Listener.OnText(this, (string)item["id"], (string)item["text"]);
                    break;
                case "turn/completed":
                    _turnId = null;
                    _texts.Clear();
                    var turn = parameters["turn"];
                    Listener.OnTurnEnded(
                        this,
                        (string)turn["status"] == "failed"
                            ? (string)turn.SelectToken("error.message") ?? "ChatGPT/Codex stopped."
                            : null
                    );
                    break;
            }
        }
    }
}
