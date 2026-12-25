using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.ErrorReporter;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.web.controllers;
using BloomTemp;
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

        /// <summary>
        /// For the answer to a request: "happy" or "sad" when the person has said so, "offered" when they
        /// can. Otherwise null.
        /// </summary>
        public string feedback;

        /// <summary>For kind "permission": what exactly it would do, such as a command.</summary>
        public string details;

        /// <summary>For kind "permission": "asking", "allowed" or "refused".</summary>
        public string answer;

        /// <summary>The snapshot that was the latest one before the work that this reports.</summary>
        [JsonIgnore]
        public int SnapshotBefore;

        /// <summary>The request that this answers, if there is feedback or undo.</summary>
        [JsonIgnore]
        public AiWork Work;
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
        private readonly BookLockApi _bookLockApi;
        private readonly BookSelection _bookSelection;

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
        // Here, text is what the AI gets, which is more than what the person typed.
        private readonly Queue<(string text, string typed, List<string> images)> _waiting =
            new Queue<(string text, string typed, List<string> images)>();
        private string _workFolder;

        // True while we end one conversation in order to start another, which takes a second when the AI was
        // at work.
        private bool _isChangingConversation;

        // Whether the person stopped the AI's present or latest work.
        private bool _wasStopped;

        // The names of the folders of the books that the person had open while the AI was at work. A change
        // to one of these can be theirs, unless it was locked.
        private readonly HashSet<string> _booksOpenedMeanwhile = new HashSet<string>(
            StringComparer.OrdinalIgnoreCase
        );
        private int _latestSnapshot;

        // Which AI has the person's latest request in this conversation. Null before the first one.
        private AiWork _work;

        // See AiWork.ConversationId.
        private string _conversationId = Guid.NewGuid().ToString();

        // All of the requests in this conversation, for the developers. See AiTranscriptSender.
        private readonly List<AiWork> _requests = new List<AiWork>();

        // Whether that AI is still at work on it.
        private bool _isRequestUnderway;

        // What the AI has reported about it. See AiChatAnalytics.RemoveHelpedReport.
        private string _helped;

        // The ids of the AIs that nobody was signed in to when we last heard.
        private readonly HashSet<string> _signedOut = new HashSet<string>();

        // Tests replace these five, which need the whole of Bloom or an AI's work on the disk.
        internal Action<string, Dictionary<string, string>> Track = (name, properties) =>
            BloomAnalytics.Track(name, properties, AiChatAnalytics.RequestTextProperties);
        internal Func<bool> SaveOpenPage;
        internal Func<AiChatMessage, bool, bool> PutBooksBack;
        internal Action<string, string[]> ShowProblemReport = ShowProblemReportDialog;
        internal Action<EndedConversation> SendTranscript = conversation =>
            AiTranscriptSender.Default.Send(conversation);

        // Something that happened outside of the conversation, to tell the AI with the next message.
        private string _noteForAi = "";

        // Called by autofac, which creates the one instance and registers it with the server.
        public AiChatApi(
            CollectionSettings collectionSettings,
            CollectionModel collectionModel,
            EditingModel editingModel,
            WhatBloomShows whatBloomShows,
            BloomWebSocketServer webSocketServer,
            BookLocks bookLocks,
            BookLockApi bookLockApi,
            BookSelection bookSelection
        )
        {
            _bookLocks = bookLocks;
            _bookLocks.MustStop += StopIfCurrent;
            _bookLockApi = bookLockApi;
            _bookSelection = bookSelection;
            _bookSelection.SelectionChanged += NoteOpenBook;
            _collectionSettings = collectionSettings;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _whatBloomShows = whatBloomShows;
            _webSocketServer = webSocketServer;
            SaveOpenPage = () => _editingModel.SaveCurrentPageAndBook();
            PutBooksBack = PutBooksBackAsTheyWere;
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
            // POST when the person opens the sidebar, but not when it appears by itself.
            Register("opened", HandleOpened);
            // GET which AI programs are on this computer. This takes a second or two.
            Register(
                "assistants",
                request =>
                {
                    var assistants = new[] { "claude", "codex" }
                        .AsParallel()
                        .AsOrdered()
                        .Select(AiAssistantFinder.Find)
                        .ToArray();
                    lock (_lock)
                        foreach (var assistant in assistants)
                            NoteSignedIn(assistant.id, assistant.signedIn);
                    request.ReplyWithJson(assistants);
                }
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
            // GET or POST whether the developers get each conversation when it ends. See
            // AiTranscriptSender.
            Register(
                "sendTranscripts",
                request =>
                {
                    if (request.HttpMethod == HttpMethods.Get)
                    {
                        request.ReplyWithBoolean(Settings.Default.SendAiTranscripts);
                        return;
                    }
                    Settings.Default.SendAiTranscripts = request.RequiredPostBooleanAsJson();
                    Settings.Default.Save();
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
            // POST {id, feeling} when the person says that they are "happy" or "sad" about an answer.
            Register("feedback", HandleFeedback);
            // POST the id of an answer, to send the developers a problem report about it.
            Register("reportProblem", HandleReportProblem);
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
                _wasStopped = true;
                chatId = ChatId;
                _assistant?.Interrupt();
            }
            Task.Delay(TimeToStop)
                .ContinueWith(_ =>
                {
                    // Otherwise the person has asked for something else in the meantime, or the AI has
                    // stopped.
                    if (
                        _bookLocks.WorkingChatId != null
                        || _bookLocks.All.All(l => l.ChatId != chatId)
                    )
                        return;
                    var snapshots = RecordWork(out var unfinished);
                    lock (_lock)
                    {
                        if (chatId == ChatId)
                            OfferUndo(snapshots, unfinished);
                    }
                    _bookLocks.ReleaseAllOf(chatId);
                });
        }

        /// <summary>Stop the AI, if it is the one of this conversation.</summary>
        private void StopIfCurrent(string chatId)
        {
            if (chatId == ChatId)
                Stop();
        }

        /// <summary>Remember which book the person has open. See _booksOpenedMeanwhile.</summary>
        private void NoteOpenBook(object sender, BookSelectionChangedEventArgs args)
        {
            var folder = _bookSelection.CurrentSelection?.FolderPath;
            if (folder == null)
                return;
            lock (_booksOpenedMeanwhile)
                _booksOpenedMeanwhile.Add(Path.GetFileName(folder));
        }

        /// <summary>
        /// Every snapshot of the collection (see SnapshotTool.List), after recording what the AI has
        /// changed since the copy that it took and has not recorded itself. That is how a change that it
        /// did not finish can be undone. Call it while the AI's books are still locked, and outside of
        /// _lock, since it takes a second.
        /// </summary>
        /// <param name="unfinished">the names of the folders of those books</param>
        private List<JObject> RecordWork(out List<string> unfinished)
        {
            unfinished = new List<string>();
            // One at a time, because Stop and the end of the turn can come together.
            lock (_recordingLock)
            {
                var snapshots = new List<JObject>();
                try
                {
                    snapshots = SnapshotTool.List(_collectionSettings.FolderPath);
                    // Without a new copy we would compare with one from before the person's latest edits.
                    if (GetLatestSnapshot(snapshots) <= _latestSnapshot)
                        return snapshots;
                    unfinished = SnapshotTool.RecordUnfinishedWork(
                        _collectionSettings.FolderPath,
                        IsChangeOfAi
                    );
                    if (unfinished.Any())
                        snapshots = SnapshotTool.List(_collectionSettings.FolderPath);
                }
                catch (Exception e)
                {
                    // The turn must end all the same.
                    Logger.WriteError("AI chat could not record what the AI left unfinished", e);
                }
                return snapshots;
            }
        }

        private readonly object _recordingLock = new object();

        /// <summary>
        /// Whether a change that was made to a book while the AI was at work can only be the AI's: nobody
        /// else can change a book that it has locked, nor one that the person did not open.
        /// </summary>
        /// <param name="folderName">the name of the book's folder</param>
        internal bool IsChangeOfAi(string folderName)
        {
            if (
                _bookLocks.All.Any(l =>
                    l.ChatId == ChatId
                    && string.Equals(
                        Path.GetFileName(l.FolderPath),
                        folderName,
                        StringComparison.OrdinalIgnoreCase
                    )
                )
            )
                return true;
            lock (_booksOpenedMeanwhile)
                return !_booksOpenedMeanwhile.Contains(folderName);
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

        /// <summary>Tell analytics that the person opened the sidebar.</summary>
        private void HandleOpened(ApiRequest request)
        {
            var chosen = Settings.Default.AiChatAssistant;
            lock (_lock)
                Track(
                    AiChatAnalytics.kOpenEvent,
                    AiChatAnalytics.GetOpenProperties(
                        chosen,
                        AiChatAnalytics.DescribeReadiness(
                            _collectionModel.IsEditableCollectionATeamCollection,
                            SubscriptionIncludesAiChat,
                            _status,
                            chosen,
                            id => AiAssistantFinder.FindProgram(id) != null,
                            _signedOut
                        ),
                        _collectionSettings.Subscription
                    )
                );
            request.PostSucceeded();
        }

        private bool SubscriptionIncludesAiChat =>
            FeatureStatus
                .GetFeatureStatus(_collectionSettings.Subscription, FeatureName.AiChat)
                .Enabled;

        /// <summary>Remember whether somebody is signed in to an AI. Call it inside the lock.</summary>
        private void NoteSignedIn(string id, bool signedIn)
        {
            if (signedIn)
                _signedOut.Remove(id);
            else
                _signedOut.Add(id);
        }

        /// <summary>
        /// Describe for analytics a request to the AI in use, while it has the model that it has now.
        /// </summary>
        private AiWork DescribeRequest(string typed = "", int pictureCount = 0) =>
            new AiWork(
                _assistant,
                AiChatAnalytics.GetAppName(Settings.Default.AiChatAssistant),
                _models.FirstOrDefault(m => m.id == _assistant?.Model)?.exactId
                    ?? _assistant?.Model,
                _conversationId,
                typed,
                pictureCount
            );

        /// <summary>
        /// Tell analytics how the person's request ended, if there is one that has not ended. Call it
        /// inside the lock.
        /// </summary>
        /// <param name="outcome">"finished" or "failed". It counts as "stopped" if the person did that.</param>
        /// <param name="problemCategory">see AiChatAnalytics.GetRequestProperties</param>
        private void ReportEndOfRequest(string outcome, string problemCategory = null)
        {
            if (!_isRequestUnderway)
                return;
            _isRequestUnderway = false;
            Track(
                AiChatAnalytics.kRequestEvent,
                AiChatAnalytics.GetRequestProperties(
                    _wasStopped ? "stopped" : outcome,
                    problemCategory,
                    _helped,
                    _work,
                    _collectionSettings.Subscription
                )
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
            if (!SubscriptionIncludesAiChat)
                throw new ApplicationException("The AI chat requires a subscription.");
            bool wasWorking;
            lock (_lock)
            {
                // The person clicked twice.
                if (_isChangingConversation)
                    return;
                _isChangingConversation = true;
                wasWorking = _status == "working";
                // From now on, nothing is sent to the old AI.
                SetStatus("starting");
                _bookLocks.WorkingChatId = null;
                _assistant?.Dispose();
                // Nothing that it still says counts.
                _assistant = null;
            }
            // The books are still locked, so what has changed in them is the AI's.
            var unfinished = new List<string>();
            var snapshots = wasWorking ? RecordWork(out unfinished) : new List<JObject>();
            lock (_lock)
            {
                _isChangingConversation = false;
                LeaveConversation(snapshots, unfinished);
                _workFolder = Path.Combine(
                    Path.GetTempPath(),
                    "BloomAiChat",
                    Guid.NewGuid().ToString("N").Substring(0, 8)
                );
                Directory.CreateDirectory(_workFolder);
                Directory.CreateDirectory(SnapshotTool.StoresFolder);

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

        /// <summary>
        /// Forget the conversation that there is, and give the person their books back. If its AI was in
        /// the middle of a change, the next conversation begins with a message that offers to undo that.
        /// Call it inside the lock.
        /// </summary>
        /// <param name="snapshots">from RecordWork, or empty if the AI was not at work</param>
        /// <param name="unfinished">see RecordWork</param>
        internal void LeaveConversation(List<JObject> snapshots, List<string> unfinished)
        {
            EndLocks();
            SendTranscriptOfConversation();
            _messages.Clear();
            _latestReply = null;
            _waiting.Clear();
            _noteForAi = "";
            SendToSidebar("conversationStarted", new JObject());
            _wasStopped = true;
            ReportEndOfRequest("stopped");
            OfferUndo(snapshots, unfinished);
            _work = null;
            _conversationId = Guid.NewGuid().ToString();
        }

        /// <summary>
        /// Let the developers have the conversation, if the person has turned that on. Call it inside the
        /// lock when the conversation ends, before the messages go.
        /// </summary>
        private void SendTranscriptOfConversation()
        {
            // Without a request there is only the greeting.
            if (_requests.Any())
                SendTranscript(
                    new EndedConversation
                    {
                        conversationId = _conversationId,
                        sessionFile = _requests.Last().FindSessionFile(),
                        messages = _messages.ToList(),
                        record = new JObject
                        {
                            ["bloomVersion"] = Shell.GetShortVersionInfo(),
                            ["conversationId"] = _conversationId,
                            ["requests"] = new JArray(
                                _requests.Select(r => new JObject
                                {
                                    ["requestId"] = r.RequestId,
                                    ["aiApp"] = r.App,
                                    ["model"] = r.Model,
                                    ["feeling"] = r.Feeling,
                                })
                            ),
                        },
                    }
                );
            _requests.Clear();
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
                _waiting.Enqueue((showing + "\n\n" + text, text, images));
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
            _wasStopped = false;
            lock (_booksOpenedMeanwhile)
                _booksOpenedMeanwhile.Clear();
            NoteOpenBook(this, null);
            _bookLocks.WorkingChatId = ChatId;
            _latestReply = null;
            _work = DescribeRequest(next.typed, next.images.Count);
            _requests.Add(_work);
            _isRequestUnderway = true;
            _helped = null;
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
            // It is null for a moment while the person starts another conversation.
            _assistant?.AnswerPermission(message.id, allow);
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

        private void HandleFeedback(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var feeling = (string)data["feeling"];
            if (feeling != "happy" && feeling != "sad")
                throw new ArgumentException("not a feeling that we know");
            lock (_lock)
            {
                var message = _messages.Single(m => m.id == (string)data["id"]);
                // The person can change their mind, and then the later event counts.
                if (message.feedback != feeling)
                {
                    message.feedback = feeling;
                    message.Work.Feeling = feeling;
                    AddOrUpdate(message);
                    Track(
                        AiChatAnalytics.kFeedbackEvent,
                        AiChatAnalytics.GetFeedbackProperties(
                            feeling,
                            message.Work,
                            _collectionSettings.Subscription
                        )
                    );
                }
            }
            request.PostSucceeded();
        }

        // More than any transcript so far, and few enough for a slow connection.
        private const long kMaxBytesOfTranscript = 20 * 1024 * 1024;

        private void HandleReportProblem(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            AiWork work;
            List<AiChatMessage> messages;
            AiAssistant assistant;
            lock (_lock)
            {
                work = _messages.Single(m => m.id == (string)data["id"]).Work;
                messages = _messages.ToList();
                assistant = _assistant;
            }
            request.PostSucceeded();
            // Not on the UI thread, because the pictures of a long conversation take some seconds.
            Task.Run(() =>
            {
                using var folder = new TemporaryFolder("BloomAiTranscript" + Guid.NewGuid());
                var files = new string[0];
                try
                {
                    files = AiTranscript.MakeFiles(
                        assistant?.FindSessionFile(),
                        messages,
                        folder.FolderPath,
                        kMaxBytesOfTranscript
                    );
                }
                catch (Exception e)
                {
                    // What the person has to say matters more.
                    Logger.WriteError(
                        "AI chat could not add the transcript to a problem report",
                        e
                    );
                }
                // These connect the report to the analytics events.
                ShowProblemReport(
                    $"AI Helper request {work.RequestId} in conversation {work.ConversationId}",
                    files
                );
            });
        }

        /// <summary>
        /// Let the person describe what went wrong and send it, and return when they are done.
        /// </summary>
        /// <param name="files">what goes with the report</param>
        private static void ShowProblemReportDialog(string details, string[] files) =>
            Shell
                .GetShellOrOtherOpenForm()
                .Invoke(
                    (Action)(
                        () =>
                            ProblemReportApi.ShowProblemDialog(
                                null,
                                null,
                                details,
                                ProblemLevel.kUser,
                                "Feedback about the AI Helper",
                                additionalPathsToInclude: files
                            )
                    )
                );

        /// <summary>
        /// Save the page that is open. If that fails, say in the chat what we did not do because of it, and
        /// return false.
        /// </summary>
        private bool SavePageBefore(string whatWeDidNotDo)
        {
            if (SaveOpenPage())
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

        /// <summary>Undo the work that a message reported, unless the person must say yes first.</summary>
        private void Undo(AiChatMessage message, bool overwriteLaterEdits)
        {
            if (!PutBooksBack(message, overwriteLaterEdits))
            {
                lock (_lock)
                    SetUndo(message, "changedSince");
                return;
            }
            lock (_lock)
            {
                SetUndo(message, "undone");
                Track(
                    AiChatAnalytics.kUndoEvent,
                    AiChatAnalytics.GetPropertiesOfWork(
                        message.Work,
                        _collectionSettings.Subscription
                    )
                );
                _noteForAi =
                    "[The person pressed Undo, and Bloom has put the books back as they were "
                    + $"before the work that you reported with \"{message.text}\"]\n";
            }
        }

        /// <summary>
        /// Put the books back as they were before the work that a message reported. Returns false, and
        /// changes nothing, if the person changed one of them since, unless
        /// <paramref name="overwriteLaterEdits"/> is true.
        /// </summary>
        private bool PutBooksBackAsTheyWere(AiChatMessage message, bool overwriteLaterEdits)
        {
            // Returns the books' folders, or null if the person changed one of them since.
            List<string> Restore(bool dryRun)
            {
                var result = SnapshotTool.Restore(
                    _collectionSettings.FolderPath,
                    message.SnapshotBefore,
                    overwriteLaterEdits,
                    dryRun
                );
                if ((bool?)result["refused"] == true)
                    return null;
                return result["restored"]
                    .Select(b => Path.Combine(_collectionSettings.FolderPath, (string)b["book"]))
                    .ToList();
            }
            List<string> ThatExist(List<string> folders) =>
                folders.Where(f => RobustFile.Exists(Path.Combine(f, "meta.json"))).ToList();

            var bookFolders = Restore(dryRun: true);
            if (bookFolders != null)
            {
                _bookLocks.WorkingChatId = BookLocks.kUndo;
                try
                {
                    LockForUndo(ThatExist(bookFolders));
                    // Locking saves what the person typed in this moment, so it can refuse now.
                    bookFolders = Restore(dryRun: false);
                    if (bookFolders != null)
                        SnapshotTool.Refresh(ThatExist(bookFolders));
                }
                finally
                {
                    _bookLocks.WorkingChatId = null;
                    // Refresh has ended the locks, unless something went wrong.
                    _bookLocks.ReleaseAllOf(BookLocks.kUndo);
                }
            }
            if (bookFolders == null)
                return false;
            // A book that the AI had made is gone now, so there is nothing to refresh but the list.
            if (bookFolders.Any(f => !Directory.Exists(f)))
                Shell
                    .GetShellOrOtherOpenForm()
                    .Invoke((Action)(() => _collectionModel.ReloadEditableCollection()));
            var latestSnapshot = GetLatestSnapshot(
                SnapshotTool.List(_collectionSettings.FolderPath)
            );
            lock (_lock)
                _latestSnapshot = latestSnapshot;
            return true;
        }

        /// <summary>
        /// Lock the books that we are about to put back. Bloom can be busy for a moment, such as when it
        /// has just shown a page again, so we try for a while.
        /// </summary>
        private void LockForUndo(List<string> bookFolders)
        {
            var giveUpAt = DateTime.Now.AddSeconds(10);
            while (true)
            {
                string whyNot = null;
                Shell
                    .GetShellOrOtherOpenForm()
                    .Invoke(
                        (Action)(
                            () =>
                                whyNot = _bookLockApi.LockBooks(
                                    bookFolders,
                                    BookLocks.kUndo,
                                    null,
                                    out _
                                )
                        )
                    );
                if (whyNot == null)
                    return;
                if (DateTime.Now > giveUpAt)
                    throw new ApplicationException(
                        "Nothing was undone, because Bloom is busy with something else, such as a dialog that is open. Try again when that is finished."
                    );
                Thread.Sleep(500);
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
                    var text = AiChatAnalytics.RemoveHelpedReport(textSoFar, out var helped);
                    _helped = helped ?? _helped;
                    // The AI can send that line by itself.
                    if (text == "")
                        return;
                    _latestReply = new AiChatMessage
                    {
                        id = textId,
                        kind = "assistant",
                        text = text,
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
        public void OnTurnEnded(AiAssistant from, string problem)
        {
            if (from != _assistant)
                return;
            var snapshots = RecordWork(out var unfinished);
            EndTurn(from, problem, snapshots, unfinished);
        }

        /// <summary>
        /// Offer to undo what the AI did, give the person their books back, and go on with what they said
        /// in the meantime.
        /// </summary>
        /// <param name="snapshots">all of the collection's, from RecordWork</param>
        /// <param name="unfinished">see RecordWork</param>
        internal void EndTurn(
            AiAssistant from,
            string problem,
            List<JObject> snapshots,
            List<string> unfinished
        )
        {
            IfCurrent(
                from,
                () =>
                {
                    if (problem != null)
                        ShowProblem(problem);
                    var category =
                        problem == null ? null : AiChatAnalytics.CategorizeProblem(problem);
                    NoteSignedIn(Settings.Default.AiChatAssistant, category != "not-signed-in");
                    if (
                        _isRequestUnderway
                        && problem == null
                        && !_wasStopped
                        && _latestReply != null
                    )
                    {
                        _latestReply.feedback = "offered";
                        _latestReply.Work = _work;
                        AddOrUpdate(_latestReply);
                    }
                    ReportEndOfRequest(problem == null ? "finished" : "failed", category);
                    OfferUndo(snapshots, unfinished);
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
        /// <param name="unfinished">the books that the AI changed without recording it</param>
        internal void OfferUndo(List<JObject> snapshots, List<string> unfinished)
        {
            if (!snapshots.Any())
                return;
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
            // When the person pressed Stop, the AI may have changed something and not said so. What it did
            // say must not get this button, since it reports something else, such as what it was about
            // to do.
            var report = _wasStopped ? null : _latestReply;
            report ??= new AiChatMessage
            {
                id = Guid.NewGuid().ToString(),
                kind = "assistant",
                text = unfinished.Any()
                    ? $"I stopped before I was done, so {DescribeBooks(unfinished)} only part of the change."
                    : "I stopped, but I had already changed something.",
            };
            AddOrUpdate(report);
            report.SnapshotBefore = (int)firstDone["snapshot"] - 1;
            report.Work = _work ?? DescribeRequest();
            SetUndo(report, "available");
        }

        /// <summary>The start of a sentence about what these books have.</summary>
        private static string DescribeBooks(List<string> names) =>
            names.Count == 1 ? $"\"{names[0]}\" has" : $"{names.Count} books have";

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
            if (from != _assistant)
                return;
            var snapshots = RecordWork(out var unfinished);
            EndChat(from, problem, snapshots, unfinished);
        }

        /// <summary>
        /// Offer to undo what the AI did before its program ended, and give the person their books back.
        /// The parameters are those of EndTurn.
        /// </summary>
        internal void EndChat(
            AiAssistant from,
            string problem,
            List<JObject> snapshots,
            List<string> unfinished
        )
        {
            IfCurrent(
                from,
                () =>
                {
                    ShowProblem(problem);
                    ReportEndOfRequest("failed", "program-ended");
                    _wasStopped = true;
                    OfferUndo(snapshots, unfinished);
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
            _bookLocks.MustStop -= StopIfCurrent;
            _bookSelection.SelectionChanged -= NoteOpenBook;
            lock (_lock)
            {
                _assistant?.Dispose();
                // The person closed the collection.
                _wasStopped = true;
                ReportEndOfRequest("stopped");
                SendTranscriptOfConversation();
            }
        }
    }
}
