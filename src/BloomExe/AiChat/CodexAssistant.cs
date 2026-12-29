using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// A conversation with OpenAI's Codex, through its app server. See
    /// https://learn.chatgpt.com/docs/app-server for the messages.
    /// </summary>
    public class CodexAssistant : JsonRpcAssistant
    {
        private const int kStartThreadRequest = 1;
        private const int kListModelsRequest = 2;
        private const int kUsageRequest = 3;

        // What the number of the question for AskForUsage adds to kUsageRequest, once for each. No other request has so large
        // an id.
        private const int kPerUsageQuestion = 100_000;
        private const int kAccountRequest = 4;
        private const int kInterruptRequest = 5;
        private int _lastRequestId = kInterruptRequest;

        // Below zero, because each turn gets the next number above.
        private const int kAddSkillsRequest = -1;
        private const int kListSkillsRequest = -2;

        // The skills that Codex knows and that are not Bloom's, in the form that its setting skills.config has.
        private JArray _skillsToLeaveOut = new JArray();

        // The conversation once this Codex has opened it. SessionId is the same, but can be there before that.
        private string _threadId;
        private string _turnId;

        // Whether the person pressed Stop before Codex had told us the id of the turn, which stopping needs.
        private bool _mustInterruptAtStart;
        private readonly object _lock = new object();

        // Whether Codex has told us its models, so that it has one that it can use.
        private bool _isReady;

        // Whether we have asked Codex to open the conversation, and it has not done that yet.
        private bool _isOpeningThread;

        // A message that came before Codex had opened the conversation.
        private Action _sendWhenThreadIsOpen;

        /// <param name="program">a CodexProgram</param>
        public CodexAssistant(AiProgram program, IAiAssistantListener listener)
            : base(program, listener)
        {
            CanHideFiles = () => ((CodexProgram)program).CanHideFiles(Account);
            _keysAreHidden = new Lazy<bool>(() => CanHideFiles());
        }

        /// <summary>Tests replace this, which starts Codex.</summary>
        internal Func<bool> CanHideFiles;

        // Whether the person's keys are hidden from the commands that the AI runs. See CodexProgram.CanHideFiles.
        private readonly Lazy<bool> _keysAreHidden;

        protected override IEnumerable<string> GetArguments(string workFolder) =>
            CodexProgram
                .MakeArguments(
                    _keysAreHidden.Value
                        ? CodexProgram.GetPermissions(workFolder)
                        : new[] { CodexProgram.kPreferredProtection }
                )
                .Prepend("app-server");

        protected override JObject Introduction => IntroduceBloom();

        /// <summary>The parameters of the first request to Codex.</summary>
        internal static JObject IntroduceBloom() =>
            new JObject { ["clientInfo"] = JsonRpc.ClientInfo };

        /// <inheritdoc />
        public override void Send(string text, IReadOnlyList<string> imagePaths)
        {
            lock (_lock)
            {
                _mustInterruptAtStart = false;
                if (_threadId != null)
                {
                    StartTurn(text, imagePaths);
                    return;
                }
                _sendWhenThreadIsOpen = () => StartTurn(text, imagePaths);
                if (_isReady && !_isOpeningThread)
                    OpenThread();
            }
        }

        /// <summary>
        /// Open the conversation. This waits until there is a message, because Codex then sends OpenAI a first request, to
        /// be quicker later ("generate": false). It asks for no answer, but we do not know that it is free. Call it inside
        /// the lock.
        /// </summary>
        private void OpenThread()
        {
            _isOpeningThread = true;
            var thread = new JObject
            {
                ["cwd"] = CollectionFolder,
                ["approvalPolicy"] = "on-request",
                ["approvalsReviewer"] = "user",
                // Without what the person set up in Codex for other work.
                ["config"] = new JObject
                {
                    ["project_doc_max_bytes"] = 0,
                    ["features.plugins"] = false,
                    ["features.hooks"] = false,
                    ["features.apps"] = false,
                    ["skills.config"] = _skillsToLeaveOut,
                    // Codex's own.
                    ["skills.bundled.enabled"] = false,
                    // Otherwise the AI gets only the names of the skills.
                    ["features.omit_skill_descriptions"] = false,
                },
            };
            if (!_keysAreHidden.Value)
                thread["sandbox"] = "workspace-write";
            if (SessionId != null)
                thread["threadId"] = SessionId;
            Request(
                kStartThreadRequest,
                SessionId == null ? "thread/start" : "thread/resume",
                thread
            );
        }

        /// <summary>
        /// Read the result of skills/list, and return the setting that turns off all skills outside of this folder: those
        /// that the person has for other work.
        /// </summary>
        internal static JArray FindSkillsToLeaveOut(JObject result, string ourFolder) =>
            new JArray(
                result
                    .SelectTokens("data[*].skills[*].path")
                    .Select(path => (string)path)
                    .Where(path =>
                        !Path.GetFullPath(path)
                            .StartsWith(
                                ourFolder + Path.DirectorySeparatorChar,
                                StringComparison.OrdinalIgnoreCase
                            )
                    )
                    .Distinct()
                    .Select(path => new JObject { ["path"] = path, ["enabled"] = false })
            );

        /// <summary>Start Codex again, and have it go on with this conversation. See StartProgramAgain.</summary>
        protected void GoOnInNewProgram()
        {
            lock (_lock)
            {
                _threadId = null;
                _turnId = null;
                _isReady = false;
                _isOpeningThread = false;
            }
            StartProgramAgain();
        }

        private void StartTurn(string text, IReadOnlyList<string> imagePaths)
        {
            var input = new JArray(
                imagePaths.Select(path => new JObject { ["type"] = "localImage", ["path"] = path })
            );
            input.Add(new JObject { ["type"] = "text", ["text"] = text });
            var turn = new JObject
            {
                ["threadId"] = _threadId,
                ["input"] = input,
                ["model"] = Model,
                ["effort"] = Thinking,
            };
            // This would take the place of the permissions that GetArguments gave.
            if (!_keysAreHidden.Value)
                turn["sandboxPolicy"] = new JObject
                {
                    ["type"] = "workspaceWrite",
                    ["writableRoots"] = new JArray(CollectionFolder, WorkFolder),
                    // The tools in assistant-skills talk to this Bloom.
                    ["networkAccess"] = true,
                };
            Request(++_lastRequestId, "turn/start", turn);
        }

        /// <inheritdoc />
        public override void Interrupt()
        {
            lock (_lock)
            {
                if (_sendWhenThreadIsOpen == null)
                {
                    _mustInterruptAtStart = _turnId == null;
                    if (!_mustInterruptAtStart)
                        Request(
                            kInterruptRequest,
                            "turn/interrupt",
                            new JObject { ["threadId"] = _threadId, ["turnId"] = _turnId }
                        );
                    return;
                }
                _sendWhenThreadIsOpen = null;
            }
            Listener.OnTurnEnded(this, null);
        }

        /// <inheritdoc />
        public override void AskForUsage(int question = 0) =>
            Request(
                kUsageRequest + question * kPerUsageQuestion,
                "account/rateLimits/read",
                new JObject()
            );

        /// <inheritdoc />
        public override void AnswerPermission(string permissionId, bool allow)
        {
            PermissionRequests.TryRemove(permissionId, out var id);
            Reply(id, new JObject { ["decision"] = allow ? "accept" : "decline" });
        }

        /// <summary>
        /// Say in words for the person what Codex says went wrong, and of what kind that is. See
        /// IAiAssistantListener.OnTurnEnded for the category.
        /// </summary>
        protected virtual (string problem, string category) DescribeProblem(string problem) =>
            (problem, null);

        protected override void HandleError(int id, JObject error)
        {
            // An account that pays by use has no limits to tell us.
            // And Codex refuses to stop a turn that has just ended, which it has told us then. The next can be underway.
            if (id % kPerUsageQuestion is kUsageRequest or kInterruptRequest)
                return;
            // An older Codex. The first page of the instructions leads the AI to the skills too.
            if (id is kAddSkillsRequest or kListSkillsRequest)
                return;
            // Such as without the internet. Then we do not keep the person from trying.
            if (id == kAccountRequest)
            {
                AskForModels();
                return;
            }
            var (problem, category) = DescribeProblem((string)error["message"]);
            if (id is kInitializeRequest or kListModelsRequest or kStartThreadRequest)
                EndBecauseItCannotStart(problem, category);
            else
                Listener.OnTurnEnded(this, problem, category);
        }

        protected override void HandleResult(int id, JObject result)
        {
            switch (id % kPerUsageQuestion)
            {
                case kInitializeRequest:
                    Notify("initialized");
                    // Codex handles these in this order.
                    Request(
                        kAddSkillsRequest,
                        "skills/extraRoots/set",
                        new JObject { ["extraRoots"] = new JArray(AssistantSkills.SkillsFolder) }
                    );
                    Request(
                        kListSkillsRequest,
                        "skills/list",
                        new JObject { ["cwds"] = new JArray(CollectionFolder) }
                    );
                    Request(kAccountRequest, "account/read", new JObject());
                    break;
                case kAccountRequest:
                    if (CodexProgram.ReadAccount(result, Account) == null)
                        EndBecauseNobodyIsSignedIn();
                    else
                        AskForModels();
                    break;
                case kListSkillsRequest:
                    lock (_lock)
                        _skillsToLeaveOut = FindSkillsToLeaveOut(
                            result,
                            AssistantSkills.SkillsFolder
                        );
                    break;
                case kListModelsRequest:
                    if (!HandleModels(result["data"]))
                        return;
                    lock (_lock)
                    {
                        _isReady = true;
                        if (_sendWhenThreadIsOpen != null)
                            OpenThread();
                    }
                    Listener.OnReady(this);
                    break;
                case kUsageRequest:
                    var limits = result["rateLimits"];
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
                            .ToList(),
                        id / kPerUsageQuestion
                    );
                    break;
                case kStartThreadRequest:
                    lock (_lock)
                    {
                        SessionId = _threadId = (string)result["thread"]["id"];
                        _isOpeningThread = false;
                        _sendWhenThreadIsOpen?.Invoke();
                        _sendWhenThreadIsOpen = null;
                    }
                    break;
            }
        }

        private void AskForModels() => Request(kListModelsRequest, "model/list", new JObject());

        /// <summary>
        /// Handle the list of the models that the person's account offers. Returns false if none of them is good
        /// enough.
        /// </summary>
        protected virtual bool HandleModels(JToken models) =>
            // The usual one is not the one that the person's Codex settings name, because that can be one that is no
            // longer offered, and Codex does not notice that by itself.
            UseGoodModel(
                models
                    .Select(m => new AiModel
                    {
                        id = (string)m["id"],
                        name = (string)m["displayName"],
                        description = (string)m["description"],
                        thinkingLevels = ThinkingLevels
                            .Intersect(
                                m["supportedReasoningEfforts"]
                                    .Select(e => (string)e["reasoningEffort"])
                            )
                            .ToList(),
                    })
                    .ToList(),
                (string)models.FirstOrDefault(m => (bool)m["isDefault"])?["id"]
            );

        protected override bool HandleRequest(JToken id, string method, JObject parameters)
        {
            if (
                method != "item/commandExecution/requestApproval"
                && method != "item/fileChange/requestApproval"
            )
                return false;
            // Codex counts its questions from 0 again after GoOnInNewProgram, and the chat still shows the earlier ones.
            var permissionId = Guid.NewGuid().ToString();
            PermissionRequests[permissionId] = id;
            Listener.OnPermissionNeeded(
                this,
                permissionId,
                (string)parameters["reason"] ?? "Do something outside this collection",
                (string)parameters["command"] ?? ""
            );
            return true;
        }

        /// <summary>
        /// Get what the AI wrote from a command such as "C:\...\pwsh.exe" -Command 'dir', which Codex makes of it.
        /// </summary>
        private static string RemoveShell(string command)
        {
            var shell = Regex.Match(
                command ?? "",
                @"^[^\n]*?\b(pwsh|powershell)(\.exe)?[""']?( -\w+)*? -Command (?<quote>[""']?)(?<script>.*)\k<quote>$",
                RegexOptions.IgnoreCase | RegexOptions.Singleline
            );
            return shell.Success ? shell.Groups["script"].Value : command;
        }

        protected override void HandleNotification(string method, JObject parameters)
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
                    AddToText((string)parameters["itemId"], (string)parameters["delta"]);
                    break;
                case "item/started":
                    var started = parameters["item"];
                    TellFileOrCommand(
                        // The type "commandExecution" has a command, and "imageView" a path.
                        openedFile: (string)started["type"] == "imageView"
                            ? (string)started["path"]
                            : null,
                        command: RemoveShell((string)started["command"]),
                        stepId: (string)started["id"]
                    );
                    break;
                case "item/completed":
                    var item = parameters["item"];
                    Listener.OnStepEnded(this, (string)item["id"]);
                    if ((string)item["type"] == "agentMessage")
                        Listener.OnText(this, IdPrefix + item["id"], (string)item["text"]);
                    break;
                case "turn/completed":
                    _turnId = null;
                    ForgetTexts();
                    var turn = parameters["turn"];
                    var (problem, category) =
                        (string)turn["status"] == "failed"
                            ? DescribeProblem(
                                (string)turn.SelectToken("error.message")
                                    ?? $"{Program.Name} stopped."
                            )
                            : (null, null);
                    Listener.OnTurnEnded(this, problem, category);
                    break;
            }
        }
    }
}
