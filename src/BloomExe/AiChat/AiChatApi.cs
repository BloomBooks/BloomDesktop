using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.web.controllers;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>One thing in the chat, in the form that the sidebar shows (see aiChatConversation.ts).</summary>
    public class AiChatMessage
    {
        public string id;

        /// <summary>"person", "assistant", "permission" or "problem"</summary>
        public string kind;
        public string text;

        /// <summary>The files of the pictures that the person pasted.</summary>
        public List<string> images = new List<string>();

        /// <summary>
        /// For a report of finished work that the person can undo: "available", "undoing", "undone", or
        /// "changedSince" when they changed one of the same books afterwards, so that we must ask.
        /// Null if there is nothing to undo.
        /// </summary>
        public string undo;

        /// <summary>For kind "permission": what exactly it would do, such as a command.</summary>
        public string details;

        /// <summary>For kind "permission": "asking", "allowed" or "refused".</summary>
        public string answer;

        /// <summary>The snapshot that was the latest one before the work that this reports.</summary>
        [JsonIgnore]
        public int SnapshotBefore;
    }

    /// <summary>
    /// The sidebar in which a person talks with their own AI about the books of the open collection.
    /// It runs an AI program that is already on the computer (see AiAssistant), and starts it with the
    /// same words that the person could paste into any AI (ConnectMyAi), so all that the AI knows about
    /// Bloom and about how to behave is in the guide that those words name.
    ///
    /// The conversation is kept here, not in the browser, so that it survives when the page reloads. It
    /// ends when the collection closes.
    /// </summary>
    public class AiChatApi : IAiAssistantListener, IDisposable
    {
        private const string kWebsocketContext = "aiChat";
        private readonly CollectionSettings _collectionSettings;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly WhatBloomShows _whatBloomShows;
        private readonly BloomWebSocketServer _webSocketServer;
        private readonly BookLocks _bookLocks;

        // Protects everything below. The methods that send something to the sidebar expect their caller to
        // hold it.
        private readonly object _lock = new object();
        private AiAssistant _assistant;

        internal AiAssistant AssistantForTests
        {
            set => _assistant = value;
        }
        private readonly List<AiChatMessage> _messages = new List<AiChatMessage>();

        // "off" before the conversation, "starting" until the AI has read the guide and greeted the
        // person, then "working", "undoing" (when we put books back, so the AI must not change them) or
        // "idle".
        private string _status = "off";

        // What the person can choose from, once the AI has told us.
        private List<AiModel> _models = new List<AiModel>();

        // How much of the person's AI plan is used, as of the end of the AI's latest work.
        private List<AiUsageLimit> _usage = new List<AiUsageLimit>();

        // The latest thing that the AI has said since we last sent it something, or null.
        private AiChatMessage _latestReply;

        // What the person said while the AI was still busy with something else.
        private readonly Queue<(string text, List<string> images)> _waiting =
            new Queue<(string text, List<string> images)>();
        private string _workFolder;
        private int _latestSnapshot;

        // Something that happened outside of the conversation, to tell the AI with the next message.
        private string _noteForAi = "";

        // Called by autofac, which creates the one instance and registers it with the server.
        public AiChatApi(
            CollectionSettings collectionSettings,
            CollectionModel collectionModel,
            EditingModel editingModel,
            WhatBloomShows whatBloomShows,
            BloomWebSocketServer webSocketServer,
            BookLocks bookLocks
        )
        {
            _bookLocks = bookLocks;
            _collectionSettings = collectionSettings;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _whatBloomShows = whatBloomShows;
            _webSocketServer = webSocketServer;
        }

        /// <summary>Register the endpoints that the sidebar uses.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // Another web page must not be able to tell the person's AI what to do on this computer.
            EndpointHandler OnlyForBloom(EndpointHandler handler) =>
                request =>
                {
                    if (
                        GatewayApi.IsFromBloomsOwnPage(
                            request.GetHeader("Origin"),
                            request.GetHeader("Sec-Fetch-Site")
                        )
                    )
                        handler(request);
                    else
                        request.Failed(
                            HttpStatusCode.Forbidden,
                            "Only Bloom's own pages may use the AI chat."
                        );
                };
            // None of these needs the API lock, and an AI at work calls the API itself.
            void Register(string name, EndpointHandler handler, bool onUiThread = false) =>
                apiHandler.RegisterEndpointHandler(
                    "aiChat/" + name,
                    OnlyForBloom(handler),
                    onUiThread,
                    requiresSync: false
                );

            // For everything that starts an AI or tells it to do something.
            void RegisterForAi(string name, EndpointHandler handler, bool onUiThread = false) =>
                Register(
                    name,
                    request =>
                    {
                        if (_collectionModel.IsEditableCollectionATeamCollection)
                            request.Failed(
                                HttpStatusCode.Forbidden,
                                "The AI Helper does not work with Team Collections yet."
                            );
                        else
                            handler(request);
                    },
                    onUiThread
                );

            // GET the whole conversation, for a sidebar that has just appeared.
            Register("conversation", HandleConversation);
            // GET which AI programs are on this computer. This takes a second or two.
            Register(
                "assistants",
                request =>
                    request.ReplyWithJson(
                        new[] { "claude", "codex" }
                            .AsParallel()
                            .AsOrdered()
                            .Select(AiAssistantFinder.Find)
                            .ToArray()
                    )
            );
            RegisterForAi(
                "signIn",
                request =>
                {
                    AiAssistantFinder.StartSigningIn(request.RequiredPostString());
                    request.PostSucceeded();
                }
            );
            // POST the id of the AI to use from now on. Starts a new conversation with it.
            RegisterForAi(
                "choose",
                request =>
                {
                    Settings.Default.AiChatAssistant = request.RequiredPostString();
                    Settings.Default.Save();
                    // What we have is about the other AI.
                    lock (_lock)
                        SetUsage(new List<AiUsageLimit>());
                    StartConversation();
                    request.PostSucceeded();
                }
            );
            // POST the model to use, and how much it should think, from the next message on.
            RegisterForAi(
                "useModel",
                request =>
                {
                    var data = JObject.Parse(request.RequiredPostJson());
                    lock (_lock)
                    {
                        _assistant.Use((string)data["model"], (string)data["thinking"]);
                        // We remember one choice for each AI.
                        var choices = GetModelChoices();
                        choices[Settings.Default.AiChatAssistant] = data;
                        Settings.Default.AiChatModels = choices.ToString(Formatting.None);
                        Settings.Default.Save();
                        SendToSidebar("models", DescribeModels());
                    }
                    request.PostSucceeded();
                }
            );
            // POST to start a conversation, dropping the one that there is.
            RegisterForAi(
                "start",
                request =>
                {
                    StartConversation();
                    request.PostSucceeded();
                }
            );
            // On the UI thread because it saves the page that is open, and describes it.
            RegisterForAi("send", HandleSend, onUiThread: true);
            Register(
                "stop",
                request =>
                {
                    Stop();
                    request.PostSucceeded();
                }
            );
            RegisterForAi("answerPermission", HandleAnswerPermission);
            // On the UI thread because it saves the page that is open.
            RegisterForAi("undo", HandleUndo, onUiThread: true);
        }

        // How long an AI that the person stopped may keep its books locked.
        internal static TimeSpan TimeToStop = TimeSpan.FromSeconds(10);

        /// <summary>
        /// Stop what the AI is doing. The books that it has locked are free when it says that it has
        /// stopped (see OnTurnEnded), but we do not wait for that forever.
        /// </summary>
        internal void Stop()
        {
            string chatId;
            lock (_lock)
            {
                _waiting.Clear();
                // What it asked is off the table, and it may wait for the answer.
                foreach (var message in _messages.Where(m => m.answer == "asking").ToList())
                    AnswerPermission(message, false);
                _bookLocks.WorkingChatId = null;
                chatId = ChatId;
                _assistant?.Interrupt();
            }
            Task.Delay(TimeToStop)
                .ContinueWith(_ =>
                {
                    // Otherwise the person has asked for something else in the meantime.
                    if (_bookLocks.WorkingChatId == null)
                        _bookLocks.ReleaseAllOf(chatId);
                });
        }

        /// <summary>
        /// Names this conversation to BookLocks. The AI's program gets it too (see AiAssistant.Start).
        /// </summary>
        private string ChatId => Path.GetFileName(_workFolder ?? "none");

        /// <summary>The AI is not at work anymore, so give the person their books back.</summary>
        private void EndLocks()
        {
            _bookLocks.WorkingChatId = null;
            _bookLocks.ReleaseAllOf(ChatId);
        }

        private void HandleConversation(ApiRequest request)
        {
            lock (_lock)
                request.ReplyWithJson(
                    new
                    {
                        assistant = Settings.Default.AiChatAssistant,
                        status = _status,
                        messages = _messages,
                        usage = _usage,
                        models = DescribeModels(),
                        // Then the sidebar says that it does not work there yet. Bloom cannot
                        // read a changed book again in a Team Collection (see
                        // external/update-book), so its next save could undo the AI's work.
                        inTeamCollection = _collectionModel.IsEditableCollectionATeamCollection,
                    }
                );
        }

        /// <summary>The models that the person can choose from, and the one in use.</summary>
        private JObject DescribeModels() =>
            new JObject
            {
                ["models"] = JArray.FromObject(_models),
                ["model"] = _assistant?.Model,
                ["thinking"] = _assistant?.Thinking,
            };

        /// <summary>What the person chose for each AI, by its id: { model, thinking }.</summary>
        private static JObject GetModelChoices()
        {
            var choices = Settings.Default.AiChatModels;
            return string.IsNullOrEmpty(choices) ? new JObject() : JObject.Parse(choices);
        }

        /// <summary>Start the AI that the person chose, and send it the words that name the guide.</summary>
        private void StartConversation()
        {
            // The sidebar offers this only with a subscription that includes it.
            if (
                !FeatureStatus
                    .GetFeatureStatus(_collectionSettings.Subscription, FeatureName.AiChat)
                    .Enabled
            )
                throw new ApplicationException("The AI chat requires a subscription.");
            lock (_lock)
            {
                _assistant?.Dispose();
                EndLocks();
                _messages.Clear();
                _latestReply = null;
                _waiting.Clear();
                _noteForAi = "";
                _workFolder = Path.Combine(
                    Path.GetTempPath(),
                    "BloomAiChat",
                    Guid.NewGuid().ToString("N").Substring(0, 8)
                );
                Directory.CreateDirectory(_workFolder);
                Directory.CreateDirectory(SnapshotTool.StoresFolder);
                SendToSidebar("conversationStarted", new JObject());
                SetStatus("starting");

                var id = Settings.Default.AiChatAssistant;
                var assistant =
                    id == "codex"
                        ? (AiAssistant)new CodexAssistant(this)
                        : new ClaudeAssistant(this);
                if (GetModelChoices()[id] is JObject choice)
                    assistant.Use((string)choice["model"], (string)choice["thinking"]);
                _assistant = assistant;
                SetModels(new List<AiModel>());
                var workFolder = _workFolder;
                Task.Run(() =>
                {
                    try
                    {
                        var latestSnapshot = GetLatestSnapshot(
                            SnapshotTool.List(_collectionSettings.FolderPath)
                        );
                        lock (_lock)
                            _latestSnapshot = latestSnapshot;
                        assistant.Start(
                            AiAssistantFinder.FindProgram(id),
                            _collectionSettings.FolderPath,
                            workFolder
                        );
                        assistant.Send(
                            ConnectMyAi.GetWordsForSidebar(
                                _collectionSettings.FolderPath,
                                workFolder
                            ),
                            new List<string>()
                        );
                    }
                    catch (Exception e)
                    {
                        Logger.WriteError("AI chat could not start " + id, e);
                        OnExited(assistant, e.Message);
                    }
                });
            }
        }

        private static int GetLatestSnapshot(List<JObject> snapshots) =>
            snapshots.Any() ? (int)snapshots.Last()["snapshot"] : 0;

        private void HandleSend(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            // What the person just typed on the page must be in the file, where the AI will look, and
            // is lost when Bloom reads the book again after the AI has changed it.
            // The reply says whether we took the message, so that the sidebar can keep it if not.
            if (!SavePageBefore("your message was not sent"))
            {
                request.ReplyWithBoolean(false);
                return;
            }
            var text = (string)data["text"];
            var showing = _whatBloomShows.DescribeForAi();
            lock (_lock)
            {
                var images = data["images"].Values<string>().Select(SavePastedImage).ToList();
                AddOrUpdate(
                    new AiChatMessage
                    {
                        id = Guid.NewGuid().ToString(),
                        kind = "person",
                        text = text,
                        images = images,
                    }
                );
                _waiting.Enqueue((showing + "\n\n" + text, images));
                if (_status == "idle")
                    SendNextWaiting();
            }
            request.ReplyWithBoolean(true);
        }

        /// <summary>Save a picture that the person pasted, and return its path.</summary>
        /// <param name="dataUrl">such as data:image/png;base64,...</param>
        private string SavePastedImage(string dataUrl)
        {
            var comma = dataUrl.IndexOf(',');
            var extension = dataUrl.Substring(0, comma).Split('/', ';')[1];
            var path = Path.Combine(_workFolder, $"pasted-{Guid.NewGuid():N}.{extension}");
            RobustFile.WriteAllBytes(path, Convert.FromBase64String(dataUrl.Substring(comma + 1)));
            return path;
        }

        /// <summary>Give the AI the next thing that the person said. Call it inside the lock.</summary>
        private void SendNextWaiting()
        {
            if (!_waiting.TryDequeue(out var next))
                return;
            SetStatus("working");
            _bookLocks.WorkingChatId = ChatId;
            _latestReply = null;
            _assistant.Send(_noteForAi + next.text, next.images);
            _noteForAi = "";
        }

        private void HandleAnswerPermission(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var allow = (bool)data["allow"];
            lock (_lock)
                AnswerPermission(_messages.Single(m => m.id == (string)data["id"]), allow);
            request.PostSucceeded();
        }

        /// <summary>Tell the AI whether it may do what it asked. Call it inside the lock.</summary>
        private void AnswerPermission(AiChatMessage message, bool allow)
        {
            message.answer = allow ? "allowed" : "refused";
            AddOrUpdate(message);
            _assistant.AnswerPermission(message.id, allow);
        }

        private void HandleUndo(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var overwrite = (bool)data["overwriteLaterEdits"];
            // If the person typed something since, the tool can only see it in the file.
            if (!SavePageBefore("nothing was undone"))
            {
                request.PostSucceeded();
                return;
            }
            AiChatMessage message;
            string undoBefore;
            string statusBefore;
            lock (_lock)
            {
                // The sidebar does not offer it then, but the AI can have started in this moment.
                if (_status != "idle" && _status != "off")
                {
                    request.PostSucceeded();
                    return;
                }
                statusBefore = _status;
                SetStatus("undoing");
                message = _messages.Single(m => m.id == (string)data["id"]);
                undoBefore = message.undo;
                SetUndo(message, "undoing");
            }
            request.PostSucceeded();
            Task.Run(() =>
            {
                try
                {
                    Undo(message, overwrite);
                }
                catch (Exception e)
                {
                    Logger.WriteError("AI chat could not undo", e);
                    lock (_lock)
                    {
                        SetUndo(message, undoBefore);
                        ShowProblem(e.Message);
                    }
                }
                lock (_lock)
                {
                    // Otherwise the AI has stopped, or the person has started another conversation.
                    if (_status != "undoing")
                        return;
                    SetStatus(statusBefore);
                    if (statusBefore == "idle")
                        SendNextWaiting();
                }
            });
        }

        /// <summary>
        /// Save the page that is open. If that fails, say in the chat what we did not do because of it, and
        /// return false.
        /// </summary>
        private bool SavePageBefore(string whatWeDidNotDo)
        {
            if (_editingModel.SaveCurrentPageAndBook())
                return true;
            lock (_lock)
                ShowProblem($"Bloom could not save the page that is open, so {whatWeDidNotDo}.");
            return false;
        }

        /// <summary>
        /// Change how far the undoing of a message's work is. Does nothing if the person has started
        /// another conversation in the meantime.
        /// </summary>
        private void SetUndo(AiChatMessage message, string undo)
        {
            message.undo = undo;
            if (_messages.Contains(message))
                AddOrUpdate(message);
        }

        /// <summary>Put the books back as they were before the work that a message reported.</summary>
        private void Undo(AiChatMessage message, bool overwriteLaterEdits)
        {
            var result = SnapshotTool.Restore(
                _collectionSettings.FolderPath,
                message.SnapshotBefore,
                overwriteLaterEdits
            );
            if ((bool?)result["refused"] == true)
            {
                lock (_lock)
                    SetUndo(message, "changedSince");
                return;
            }
            var bookFolders = result["restored"]
                .Select(b => Path.Combine(_collectionSettings.FolderPath, (string)b["book"]))
                .ToList();
            SnapshotTool.Refresh(
                bookFolders.Where(f => RobustFile.Exists(Path.Combine(f, "meta.json"))).ToList()
            );
            // A book that the AI had made is gone now, so there is nothing to refresh but the list.
            if (bookFolders.Any(f => !Directory.Exists(f)))
                Shell
                    .GetShellOrOtherOpenForm()
                    .Invoke((Action)(() => _collectionModel.ReloadEditableCollection()));
            var latestSnapshot = GetLatestSnapshot(
                SnapshotTool.List(_collectionSettings.FolderPath)
            );
            lock (_lock)
            {
                _latestSnapshot = latestSnapshot;
                SetUndo(message, "undone");
                _noteForAi =
                    "[The person pressed Undo, and Bloom has put the books back as they were "
                    + $"before the work that you reported with \"{message.text}\"]\n";
            }
        }

        /// <summary>
        /// Do something with what an assistant tells us, unless another conversation has started since.
        /// </summary>
        private void IfCurrent(AiAssistant from, Action action)
        {
            lock (_lock)
            {
                if (from == _assistant)
                    action();
            }
        }

        /// <inheritdoc />
        public void OnText(AiAssistant from, string textId, string textSoFar)
        {
            IfCurrent(
                from,
                () =>
                {
                    _latestReply = new AiChatMessage
                    {
                        id = textId,
                        kind = "assistant",
                        text = textSoFar,
                    };
                    AddOrUpdate(_latestReply);
                }
            );
        }

        /// <inheritdoc />
        public void OnPermissionNeeded(
            AiAssistant from,
            string permissionId,
            string whatItWantsToDo,
            string details
        )
        {
            IfCurrent(
                from,
                () =>
                    AddOrUpdate(
                        new AiChatMessage
                        {
                            id = permissionId,
                            kind = "permission",
                            text = whatItWantsToDo,
                            details = details,
                            answer = "asking",
                        }
                    )
            );
        }

        /// <inheritdoc />
        public void OnTurnEnded(AiAssistant from, string problem) =>
            EndTurn(from, problem, SnapshotTool.List(_collectionSettings.FolderPath));

        /// <summary>
        /// Offer to undo what the AI did, give the person their books back, and go on with what they said
        /// in the meantime.
        /// </summary>
        /// <param name="snapshots">all of the collection's, from SnapshotTool.List</param>
        internal void EndTurn(AiAssistant from, string problem, List<JObject> snapshots)
        {
            IfCurrent(
                from,
                () =>
                {
                    if (problem != null)
                        ShowProblem(problem);
                    OfferUndo(snapshots);
                    EndLocks();
                    SetStatus("idle");
                    _assistant.AskForUsage();
                    SendNextWaiting();
                }
            );
        }

        /// <summary>
        /// If the AI recorded finished work since we last looked, let the person undo it from the last
        /// thing that the AI said. The AI does not have to tell us which of its replies reports a
        /// change, because the snapshot tool knows.
        /// </summary>
        internal void OfferUndo(List<JObject> snapshots)
        {
            var newOnes = snapshots.Where(s => (int)s["snapshot"] > _latestSnapshot).ToList();
            _latestSnapshot = GetLatestSnapshot(snapshots);
            // The person asked the AI in words to put things back, so what an earlier button would
            // put back may be gone already.
            if (newOnes.Any(s => (string)s["kind"] == "restored"))
            {
                foreach (
                    var message in _messages
                        .Where(m => m.undo != null && m.undo != "undone")
                        .ToList()
                )
                {
                    SetUndo(message, null);
                }
                return;
            }
            var firstDone = newOnes.FirstOrDefault(s =>
                (string)s["kind"] == "done" && (int)s["booksChanged"] > 0
            );
            if (firstDone == null)
                return;
            // When the person pressed Stop, the AI may have changed something and not said so. An earlier
            // reply must not get this button, since it reports something else.
            var report =
                _latestReply
                ?? new AiChatMessage
                {
                    id = Guid.NewGuid().ToString(),
                    kind = "assistant",
                    text = "I stopped, but I had already changed something.",
                };
            AddOrUpdate(report);
            report.SnapshotBefore = (int)firstDone["snapshot"] - 1;
            SetUndo(report, "available");
        }

        /// <inheritdoc />
        public void OnModels(AiAssistant from, List<AiModel> models) =>
            IfCurrent(from, () => SetModels(models));

        private void SetModels(List<AiModel> models)
        {
            _models = models;
            SendToSidebar("models", DescribeModels());
        }

        /// <inheritdoc />
        public void OnUsage(AiAssistant from, List<AiUsageLimit> limits) =>
            IfCurrent(from, () => SetUsage(limits));

        private void SetUsage(List<AiUsageLimit> limits)
        {
            _usage = limits;
            SendToSidebar("usage", new JObject { ["usage"] = JArray.FromObject(limits) });
        }

        /// <inheritdoc />
        public void OnExited(AiAssistant from, string problem)
        {
            IfCurrent(
                from,
                () =>
                {
                    ShowProblem(problem);
                    EndLocks();
                    SetStatus("off");
                }
            );
        }

        private void ShowProblem(string problem) =>
            AddOrUpdate(
                new AiChatMessage
                {
                    id = Guid.NewGuid().ToString(),
                    kind = "problem",
                    text = problem,
                }
            );

        /// <summary>
        /// Show a message in the sidebar, in place of the one with the same id if there is one.
        /// </summary>
        private void AddOrUpdate(AiChatMessage message)
        {
            var index = _messages.FindIndex(m => m.id == message.id);
            if (index < 0)
                _messages.Add(message);
            else
                _messages[index] = message;
            SendToSidebar("message", new JObject { ["message"] = JObject.FromObject(message) });
        }

        private void SetStatus(string status)
        {
            _status = status;
            SendToSidebar("status", new JObject { ["status"] = status });
        }

        private void SendToSidebar(string eventId, JObject data) =>
            _webSocketServer.SendBundle(kWebsocketContext, eventId, data);

        /// <summary>End the conversation, and stop the AI program.</summary>
        public void Dispose()
        {
            lock (_lock)
                _assistant?.Dispose();
        }
    }
}
