using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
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
        /// For a report of finished work that the person can undo: "available", "undone", or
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

        // Protects everything below.
        private readonly object _lock = new object();
        private AiAssistant _assistant;
        private readonly List<AiChatMessage> _messages = new List<AiChatMessage>();

        // "off" before the conversation, "starting" until the AI has read the guide and greeted the
        // person, then "working" or "idle".
        private string _status = "off";

        // What the person can choose from, once the AI has told us.
        private List<AiModel> _models = new List<AiModel>();

        // How much of the person's AI plan is used, as of the end of the AI's latest work.
        private List<AiUsageLimit> _usage = new List<AiUsageLimit>();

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
            BloomWebSocketServer webSocketServer
        )
        {
            _collectionSettings = collectionSettings;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _whatBloomShows = whatBloomShows;
            _webSocketServer = webSocketServer;
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // None of these needs the API lock, and an AI at work calls the API itself.
            void Register(string name, EndpointHandler handler, bool onUiThread = false) =>
                apiHandler.RegisterEndpointHandler(
                    "aiChat/" + name,
                    handler,
                    onUiThread,
                    requiresSync: false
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
            Register(
                "signIn",
                request =>
                {
                    AiAssistantFinder.StartSigningIn(
                        AiAssistantFinder.Find(request.RequiredPostString())
                    );
                    request.PostSucceeded();
                }
            );
            // POST the id of the AI to use from now on. Starts a new conversation with it.
            Register(
                "choose",
                request =>
                {
                    Settings.Default.AiChatAssistant = request.RequiredPostString();
                    Settings.Default.Save();
                    // What we have is about the other AI.
                    OnUsage(new List<AiUsageLimit>());
                    StartConversation();
                    request.PostSucceeded();
                }
            );
            // POST the model to use, and how much it should think, from the next message on.
            Register(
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
            Register(
                "start",
                request =>
                {
                    StartConversation();
                    request.PostSucceeded();
                }
            );
            // On the UI thread because it saves the page that is open, and describes it.
            Register("send", HandleSend, onUiThread: true);
            Register(
                "stop",
                request =>
                {
                    lock (_lock)
                    {
                        _waiting.Clear();
                        _assistant?.Interrupt();
                    }
                    request.PostSucceeded();
                }
            );
            Register("answerPermission", HandleAnswerPermission);
            // On the UI thread because it saves the page that is open.
            Register("undo", HandleUndo, onUiThread: true);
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
                _messages.Clear();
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
                OnModels(new List<AiModel>());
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
                            AiAssistantFinder.Find(id).exePath,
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
                        OnExited(e.Message);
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
            _editingModel.SaveCurrentPageAndBook();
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
            request.PostSucceeded();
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
            _assistant.Send(_noteForAi + next.text, next.images);
            _noteForAi = "";
        }

        private void HandleAnswerPermission(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var allow = (bool)data["allow"];
            lock (_lock)
            {
                var message = _messages.Single(m => m.id == (string)data["id"]);
                message.answer = allow ? "allowed" : "refused";
                AddOrUpdate(message);
                _assistant.AnswerPermission(message.id, allow);
            }
            request.PostSucceeded();
        }

        private void HandleUndo(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var overwrite = (bool)data["overwriteLaterEdits"];
            // If the person typed something since, the tool can only see it in the file.
            _editingModel.SaveCurrentPageAndBook();
            request.PostSucceeded();
            Task.Run(() =>
            {
                try
                {
                    Undo((string)data["id"], overwrite);
                }
                catch (Exception e)
                {
                    Logger.WriteError("AI chat could not undo", e);
                    ShowProblem(e.Message);
                }
            });
        }

        /// <summary>Put the books back as they were before the work that a message reported.</summary>
        private void Undo(string messageId, bool overwriteLaterEdits)
        {
            AiChatMessage message;
            lock (_lock)
                message = _messages.Single(m => m.id == messageId);
            var result = SnapshotTool.Restore(
                _collectionSettings.FolderPath,
                message.SnapshotBefore,
                overwriteLaterEdits
            );
            if (
                (bool?)result["refused"] == true
                && !SnapshotTool.DidPersonChange(
                    _collectionSettings.FolderPath,
                    message.SnapshotBefore,
                    result["inTheWay"].Select(b => (string)b["book"]).ToHashSet()
                )
            )
                result = SnapshotTool.Restore(
                    _collectionSettings.FolderPath,
                    message.SnapshotBefore,
                    overwriteLaterEdits: true
                );
            if ((bool?)result["refused"] == true)
            {
                lock (_lock)
                {
                    message.undo = "changedSince";
                    AddOrUpdate(message);
                }
                return;
            }
            var bookFolders = result["restored"]
                .Select(b => Path.Combine(_collectionSettings.FolderPath, (string)b["book"]))
                .ToList();
            SnapshotTool.Refresh(
                bookFolders.Where(f => RobustFile.Exists(Path.Combine(f, "meta.json")))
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
                message.undo = "undone";
                AddOrUpdate(message);
                _noteForAi =
                    "[The person pressed Undo, and Bloom has put the books back as they were "
                    + $"before the work that you reported with \"{message.text}\"]\n";
            }
        }

        public void OnText(string textId, string textSoFar)
        {
            lock (_lock)
                AddOrUpdate(
                    new AiChatMessage
                    {
                        id = textId,
                        kind = "assistant",
                        text = textSoFar,
                    }
                );
        }

        public void OnPermissionNeeded(string permissionId, string whatItWantsToDo, string details)
        {
            lock (_lock)
                AddOrUpdate(
                    new AiChatMessage
                    {
                        id = permissionId,
                        kind = "permission",
                        text = whatItWantsToDo,
                        details = details,
                        answer = "asking",
                    }
                );
        }

        public void OnTurnEnded(string problem)
        {
            var snapshots = SnapshotTool.List(_collectionSettings.FolderPath);
            lock (_lock)
            {
                if (problem != null)
                    ShowProblem(problem);
                OfferUndo(snapshots);
                SetStatus("idle");
                _assistant.AskForUsage();
                SendNextWaiting();
            }
        }

        /// <summary>
        /// If the AI recorded finished work since we last looked, let the person undo it from the last
        /// thing that the AI said. The AI does not have to tell us which of its replies reports a
        /// change, because the snapshot tool knows.
        /// </summary>
        private void OfferUndo(List<JObject> snapshots)
        {
            var newOnes = snapshots.Where(s => (int)s["snapshot"] > _latestSnapshot).ToList();
            _latestSnapshot = GetLatestSnapshot(snapshots);
            // The person asked the AI in words to put things back, so what an earlier button would
            // put back may be gone already.
            if (newOnes.Any(s => (string)s["kind"] == "restored"))
            {
                foreach (var message in _messages.Where(m => m.undo != null && m.undo != "undone"))
                {
                    message.undo = null;
                    AddOrUpdate(message);
                }
                return;
            }
            var firstDone = newOnes.FirstOrDefault(s =>
                (string)s["kind"] == "done" && (int)s["booksChanged"] > 0
            );
            var report = _messages.LastOrDefault(m => m.kind == "assistant");
            if (firstDone == null || report == null)
                return;
            report.SnapshotBefore = (int)firstDone["snapshot"] - 1;
            report.undo = "available";
            AddOrUpdate(report);
        }

        public void OnModels(List<AiModel> models)
        {
            lock (_lock)
            {
                _models = models;
                SendToSidebar("models", DescribeModels());
            }
        }

        public void OnUsage(List<AiUsageLimit> limits)
        {
            lock (_lock)
            {
                _usage = limits;
                SendToSidebar("usage", new JObject { ["usage"] = JArray.FromObject(limits) });
            }
        }

        public void OnExited(string problem)
        {
            lock (_lock)
            {
                ShowProblem(problem);
                SetStatus("off");
            }
        }

        private void ShowProblem(string problem)
        {
            lock (_lock)
                AddOrUpdate(
                    new AiChatMessage
                    {
                        id = Guid.NewGuid().ToString(),
                        kind = "problem",
                        text = problem,
                    }
                );
        }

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

        public void Dispose()
        {
            lock (_lock)
                _assistant?.Dispose();
        }
    }
}
