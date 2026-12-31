using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.ErrorReporter;
using Bloom.ExternalPrograms;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.ToPalaso;
using Bloom.Utils;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using Bloom.Workspace;
using BloomTemp;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>Whether the Assistant is set up, and what is missing if not. See AiChatApi.GetReadiness.</summary>
    public class AssistantReadiness
    {
        /// <summary>See AssistantPrograms.</summary>
        public bool hasHelperPrograms;

        /// <summary>
        /// Whether the person has chosen an AI, and its program and the folder of its account are on this computer. Only
        /// the program itself can tell whether they are still signed in.
        /// </summary>
        public bool hasAi;

        /// <summary>Whether the person can chat. While this is false, the sidebar shows only the settings.</summary>
        public bool isSetUp => hasHelperPrograms && hasAi;

        /// <summary>How much there is to download for the helper programs, such as "37 MB".</summary>
        public string downloadSize;

        /// <summary>How far the download is, or why it did not work. Null when neither.</summary>
        public AiSetupState helperProgramsSetup;
    }

    /// <summary>
    /// The sidebar in which a person talks with their own AI about the books of the open collection.
    /// It runs an AI program that is already on the computer (see AiAssistant), and gives it the
    /// same words that the person could paste into any AI (AssistantSkills), so all that the AI knows about
    /// Bloom and about how to behave is in assistant-skills, which those words name.
    ///
    /// The person pays for all that the AI reads, so nothing goes to a model until they ask for something. Bloom's words
    /// go with their first request.
    ///
    /// The conversation is kept here, not in the browser, so that it survives when the page reloads. It is also in a file
    /// (see SavedAiChat), so that the person can go back to it at any time.
    ///
    /// This is an experimental feature. While it is off, nothing here does anything.
    /// </summary>
    public class AiChatApi : IAiAssistantListener, IDisposable
    {
        private const string kWebsocketContext = "aiChat";
        private readonly CollectionSettings _collectionSettings;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly BloomUIState _uiState;
        private readonly BookLocks _bookLocks;
        private readonly AiBookChanges _bookChanges;
        private readonly SelectedTabChangedEvent _selectedTabChangedEvent;

        // Protects everything below, except _bookChanges. The methods that send something to the sidebar expect their caller to
        // hold it.
        private readonly object _lock = new object();
        private AiAssistant _assistant;

        // That of the conversation, also when _assistant is gone already.
        private AiProgram _program;

        // Has a lock of its own.
        private readonly AiSetup _setup = new AiSetup();

        internal AiBookChanges BookChangesForTests => _bookChanges;

        internal AiAssistant AssistantForTests
        {
            set
            {
                _assistant = value;
                _program = value.Program;
            }
        }

        internal string StatusForTests
        {
            set => _status = value;
        }

        internal string WorkFolderForTests
        {
            set => _workFolder = value;
        }

        private readonly List<AiChatMessage> _messages = new List<AiChatMessage>();

        // "off" before the conversation, "starting" until the AI's program can take a message, then "idle", "working", or
        // "undoing" (when we put books back, so the AI must not change them).
        private string _status = "off";

        // What _status was before "undoing", and will be again.
        private string _statusBeforeUndo;

        // What the person can choose from, once the AI has told us.
        private List<AiModel> _models = new List<AiModel>();

        // How much of the person's AI plan is used, as of the end of the AI's latest work.
        private List<AiUsageLimit> _usage = new List<AiUsageLimit>();

        // What to do with the answers to AskForUsage, by the number of the question.
        private readonly Dictionary<int, Action<List<AiUsageLimit>>> _whenUsageComes =
            new Dictionary<int, Action<List<AiUsageLimit>>>();
        private int _lastUsageQuestion;

        // How much of the plan was used just before the AI began the request that it has now. Null if we do not know.
        private List<AiUsageLimit> _usageBefore;

        // What an answer tells after this time can include work that began after we asked.
        internal TimeSpan TimeForUsage = TimeSpan.FromSeconds(5);

        // What is left of the person's money on OpenRouter, as of the same time. Null for any other AI.
        private OpenRouterCredit _credit;

        // Records how the AI does the request that it has now, or null.
        private AiHowRecorder _how;

        // Tests replace this.
        internal Func<DateTime> GetTime = () => DateTime.UtcNow;

        // The latest thing that the AI has said since we last sent it something, or null.
        private AiChatMessage _latestReply;

        // The latest thing that the person said and the AI got.
        private AiChatMessage _latestSent;

        // What the person said while the AI was still busy with something else.
        // Here, text is what the AI gets, which is more than what the person typed. The sidebar shows the message already.
        // bookId is the book that was open in the Edit tab, or null.
        private readonly Queue<(string text, AiChatMessage message, string bookId)> _waiting =
            new Queue<(string text, AiChatMessage message, string bookId)>();
        private string _workFolder;
        private readonly AssistantToolJobs _assistantTools = new AssistantToolJobs();

        // True while we end one conversation in order to start another, which takes a second when the AI was
        // at work.
        private bool _isChangingConversation;

        // Whether the person asked for another conversation while Bloom was undoing something. It starts after that, because
        // an AI must not work on books that Bloom is putting back.
        private bool _mustStartAfterUndo;

        // How many times an AI has stopped working, by itself or not. Stop tells by this whether the work that it stopped has ended.
        private int _endsOfWork;

        private bool _isDisposed;

        // Whether the person stopped the AI's present or latest work.
        private bool _wasStopped;

        // What the person has asked for in this conversation.
        private AiRequestLog _requests = new AiRequestLog();

        // The ids of the AIs that nobody was signed in to when we last heard.
        private readonly HashSet<string> _signedOut = new HashSet<string>();

        // What each AI program has told us about itself, or is about to, by its id. Protected by itself and not by _lock.
        private readonly Dictionary<string, Task<AiAssistantInfo>> _descriptions =
            new Dictionary<string, Task<AiAssistantInfo>>();

        // Why the person must choose an AI again, or null.
        private string _notice;

        // What the person said and no AI got, because they had to choose again: { id, text, images }, or null. The
        // sidebar puts it back into the box for messages, once for each id. It is also what the person has typed and not sent,
        // which the sidebar tells us, so that it is there again after a restart.
        private JObject _unsent;

        // The model that the person chose some time ago, and that we do not offer anymore. Null when they know that.
        private string _replacedModel;

        // Tests replace these, which need the whole of Bloom or an AI's work on the disk.
        internal Action<string, Dictionary<string, string>> Track = (name, properties) =>
            BloomAnalytics.Track(name, properties, AiChatAnalytics.RequestTextProperties);
        internal Action<string, string, JObject> Send;
        internal Func<bool> SaveOpenPage;
        internal Func<AiProgram, Task<AiAssistantInfo>> Describe = program => program.Describe();
        internal Func<AiProgram, string> FindExe = program => program.FindExe();
        internal AssistantPrograms HelperPrograms = AssistantPrograms.Default;
        internal Func<AiProgram, IAiAssistantListener, AiAssistant> CreateAssistant = (
            program,
            listener
        ) => program.CreateAssistant(listener);

        /// <summary>Takes the id of the conversation. See AiImagesApi.StopFor.</summary>
        internal Action<string> StopPictures;

        /// <summary>The title of the book with this id, or null if it is not in the collection.</summary>
        internal Func<string, string> GetBookTitle;

        /// <summary>See AiBookChanges.PutBack: takes the message that offers it, and overwriteLaterEdits.</summary>
        internal Func<AiChatMessage, bool, bool> PutBooksBack;
        internal Func<string, string> ChooseFileToSave = suggestedPath =>
            MiscUtils.GetOutputFilePathOutsideCollectionFolder(suggestedPath, "Web page|*.html");
        internal Action<string> ShowInFolder = ProcessExtra.ShowFileInExplorerInFront;
        internal Action<string, string[]> ShowProblemReport = ShowProblemReportDialog;
        internal Action<EndedConversation> SendTranscript = conversation =>
            AiTranscriptSender.Default.Send(conversation);

        private AiIntroduction _introduction;

        // What the AI called this chat, or null.
        private string _name;

        // When the person last asked for something in this chat.
        private DateTime _lastUsed;

        // See SavedAiChat.books.
        private HashSet<string> _books = new HashSet<string>();

        // Those of _books that the latest request is about. Empty if the person asked in the Collection tab and the AI neither
        // changed nor made a book.
        private readonly HashSet<string> _booksOfLatest = new HashSet<string>();

        // The chat that Bloom left by itself for this new one, because the person opened another book: { id, name, bookTitle },
        // where bookTitle is null unless that chat was about one book. Otherwise null. The sidebar offers to go back to it.
        private JObject _previousChat;

        // Where the chat was before Bloom switched to this collection to correct a book, or null. The panel can offer to go
        // back there.
        private EarlierCollection _cameFrom;

        // The chat for which Bloom is about to open another collection, or null. The AiChatApi of that collection takes it.
        private static ChatAfterSwitch _afterSwitch;

        // Tests replace these two, which need Bloom Library and the whole of Bloom.
        internal Func<BookToCorrect, (string collection, string bookFolder)> DownloadToCorrect =
            book => book.Download();

        /// <summary>Takes the settings file of a collection, and the folder of the book to select there.</summary>
        internal Action<string, string> OpenCollection = OpenCollectionInBloom;

        // Ends an upload when the collection closes.
        private readonly CancellationTokenSource _closing = new CancellationTokenSource();

        // Tests replace these two, which need the whole of Bloom and Bloom Library.

        /// <summary>Takes the folder of a book. See BookToUpload.Upload.</summary>
        internal Func<string, UploadResult> UploadBook;

        /// <summary>See BloomLibraryBookApiClient.SaveLogin.</summary>
        internal Func<string> SaveLogin;

        // The id of the book for which Bloom last chose a chat, see ShowChatForBook.
        private string _bookOfLatestChoice;

        // Something that happened outside of the conversation, to tell the AI with the next message. We keep it until the AI
        // has answered, because a message that the person stops may not have reached the AI.
        private string _noteForAi = "";

        // Called by autofac, which creates the one instance and registers it with the server.
        public AiChatApi(
            CollectionSettings collectionSettings,
            CollectionModel collectionModel,
            EditingModel editingModel,
            BloomUIState uiState,
            BloomWebSocketServer webSocketServer,
            BookLocks bookLocks,
            BookLockApi bookLockApi,
            AiImagesApi aiImagesApi,
            BloomLibraryBookApiClient bloomLibraryBookApiClient,
            BookSelection bookSelection,
            SelectedTabChangedEvent selectedTabChangedEvent
        )
        {
            _bookLocks = bookLocks;
            _bookLocks.MustStop += StopIfCurrent;
            _bookLocks.Changed += NoteBookOfAi;
            _selectedTabChangedEvent = selectedTabChangedEvent;
            _selectedTabChangedEvent.Subscribe(OnTabChanged);
            _bookChanges = new AiBookChanges(
                collectionSettings,
                collectionModel,
                bookLocks,
                bookLockApi,
                bookSelection
            );
            _collectionSettings = collectionSettings;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _uiState = uiState;
            Send = webSocketServer.SendBundle;
            SaveOpenPage = () => _editingModel.SaveCurrentPageAndBook();
            StopPictures = chatId => aiImagesApi.StopFor(chatId);
            // Tests have none.
            if (aiImagesApi != null)
                aiImagesApi.PicturesMade = NotePicturesMade;
            SaveLogin = () => bloomLibraryBookApiClient.SaveLogin();
            UploadBook = folder =>
                _bookChanges.UploadLocked(
                    folder,
                    lockedFolder => BookToUpload.Upload(lockedFolder, SaveLogin(), _closing.Token)
                );
            GetBookTitle = id =>
                _collectionModel.TheOneEditableCollection.GetBookInfoById(id)?.Title;
            _setup.Changed = HandleSetupChanged;
            _setup.SignedIn = UseAfterSigningIn;
            ServiceKeyStore.KeyChanged += HandleKeyChanged;
            PutBooksBack = (message, overwriteLaterEdits) =>
                _bookChanges.PutBack(message.ChatId, message.SnapshotBefore, overwriteLaterEdits);
        }

        /// <summary>
        /// Find out whether the Assistant is set up. This is the only place that decides it, and it looks each time at what is
        /// on this computer, because that can change without Bloom.
        /// </summary>
        internal AssistantReadiness GetReadiness()
        {
            var program = ChosenProgram;
            return new AssistantReadiness
            {
                hasHelperPrograms = HelperPrograms.AreInstalled,
                hasAi =
                    program != null && FindExe(program) != null && program.ChosenAccount != null,
                downloadSize = DescribeSize(HelperPrograms.DownloadSize),
                helperProgramsSetup = _setup.GetState(AiSetup.kHelperPrograms),
            };
        }

        // Not through SendToSidebar, since this has nothing to do with the conversation.
        private void SendReadiness() =>
            Send(kWebsocketContext, "readiness", JObject.FromObject(GetReadiness()));

        /// <summary>
        /// Tell the sidebar how far we are with what the person started on the card of an AI, or with the helper programs.
        /// </summary>
        /// <param name="state">null when it has ended</param>
        internal void HandleSetupChanged(string id, AiSetupState state)
        {
            if (id == AiSetup.kHelperPrograms)
            {
                SendReadiness();
                return;
            }
            // Now it can have a program or an account that it did not have.
            if (state == null)
            {
                ForgetDescriptions(AiProgram.Get(id).IdsOfAisWithSameProgram);
                SendReadiness();
            }
            SendSetupToSidebar(id, state);
        }

        /// <summary>
        /// The person enters or removes the key for OpenRouter in the settings of the collection, or in the AI Image
        /// Editor. Then the card of OpenRouter must show it.
        /// </summary>
        private void HandleKeyChanged(string keyName)
        {
            if (keyName != ServiceKeyStore.kOpenRouterName)
                return;
            const string kId = "openrouter";
            ForgetDescriptions(new[] { kId });
            SendSetupToSidebar(kId, null);
        }

        private void SendSetupToSidebar(string id, AiSetupState state) =>
            // Not through SendToSidebar, since this has nothing to do with the conversation.
            Send(
                kWebsocketContext,
                "setup",
                new JObject
                {
                    ["id"] = id,
                    ["setup"] = state == null ? null : JObject.FromObject(state),
                }
            );

        /// <summary>Register the endpoints that the sidebar uses.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // Not asked for each request, because the sidebar still talks to us while the collection closes
            // after the person has turned the feature off.
            var isTurnedOn = IsTurnedOn;
            if (isTurnedOn && RobustFile.Exists(UnsentFile))
            {
                try
                {
                    _unsent = JToken.Parse(RobustFile.ReadAllText(UnsentFile)) as JObject;
                }
                catch (JsonException e)
                {
                    // Bloom or Windows was cut off while it wrote.
                    Logger.WriteEvent("AI chat could not read the unsent text: {0}", e.GetType());
                }
            }
            // None of these needs the API lock, and an AI at work calls the API itself.
            void Register(string name, EndpointHandler handler, bool onUiThread = false)
            {
                var registration = apiHandler.RegisterEndpointHandler(
                    "aiChat/" + name,
                    request =>
                    {
                        if (isTurnedOn)
                            handler(request);
                        else
                            request.Failed(
                                HttpStatusCode.Forbidden,
                                "The Assistant is turned off."
                            );
                    },
                    onUiThread,
                    requiresSync: false
                );
                // Another web page must not be able to tell the person's AI what to do on this computer, and a command that
                // the AI runs must not be able to give the AI a permission.
                registration.OnlyForBloomsPages = true;
                // It can hold what the person typed.
                registration.PostIsPrivate = true;
            }

            // For everything that starts an AI or tells it to do something.
            void RegisterForAi(string name, EndpointHandler handler, bool onUiThread = false) =>
                Register(
                    name,
                    request =>
                    {
                        if (_collectionModel.IsEditableCollectionATeamCollection)
                            request.Failed(
                                HttpStatusCode.Forbidden,
                                "The Assistant does not work with Team Collections yet."
                            );
                        else
                            handler(request);
                    },
                    onUiThread
                );

            // GET the whole conversation, for a sidebar that has just appeared.
            Register("conversation", HandleConversation);
            // POST when the person opens the sidebar.
            Register("opened", HandleOpened);
            // GET ?again=... which AI programs are on this computer. To find out takes a second or two, so we remember it,
            // and reply with that. If "again" is true, we also ask anew about those that we remember. If a program that we
            // know nothing about takes longer, we reply without it (see AiAssistantInfo.whyUnknown). We send the event
            // "described" when a program that we did not wait for has answered, so that the sidebar can ask again.
            Register(
                "assistants",
                request =>
                {
                    if (request.GetParamOrNull("again") == "true")
                        AskProgramsAgain();
                    var programs = DescribePrograms();
                    lock (_lock)
                        foreach (var program in programs.Where(p => p.whyUnknown == null))
                            NoteSignedIn(program.id, program.accounts.Any());
                    foreach (var program in programs)
                        program.setup = _setup.GetState(program.id);
                    request.ReplyWithJson(programs);
                }
            );
            // POST the id of an AI to install its program ("helperPrograms" for AssistantPrograms), or {assistant, account} to have the person sign in, in
            // place of that account if there is one. These return at once, and the "setup" event tells how it goes. After
            // signing in, the conversation is with that AI. For OpenRouter, whose key the person enters in the settings of the
            // collection, "signIn" is for after that.
            RegisterForAi(
                "install",
                request =>
                {
                    _setup.Install(request.RequiredPostString());
                    request.PostSucceeded();
                }
            );
            RegisterForAi(
                "signIn",
                request =>
                {
                    var data = JObject.Parse(request.RequiredPostJson());
                    _setup.SignIn((string)data["assistant"], (string)data["account"]);
                    request.PostSucceeded();
                }
            );
            // POST the id of an AI to stop what one of those two does.
            Register(
                "cancelSetup",
                request =>
                {
                    _setup.Cancel(request.RequiredPostString());
                    request.PostSucceeded();
                }
            );
            // POST {assistant, account}: the AI to use from now on, and the id of one of its accounts. Starts a new
            // conversation with it.
            RegisterForAi(
                "choose",
                request =>
                {
                    var data = JObject.Parse(request.RequiredPostJson());
                    Choose((string)data["assistant"], (string)data["account"]);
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
                        SaveModelChoice(_program.Id, data);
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
            // GET the chats of this collection, the latest first: [{id, name, lastUsed}].
            Register(
                "chats",
                request =>
                    request.ReplyWithJson(
                        FindSavedChats()
                            .Select(c => new
                            {
                                id = Path.GetFileName(c.Folder),
                                c.name,
                                lastUsed = new DateTimeOffset(c.lastUsed).ToUnixTimeMilliseconds(),
                            })
                    )
            );
            // POST {id} to go back to a chat. Without an id, it is the one that we have, or else the latest, or else a new one.
            RegisterForAi("openChat", HandleOpenChat);
            // POST {id, text, images}: what the person has typed and not sent. See _unsent.
            Register(
                "unsent",
                request =>
                {
                    var data = JObject.Parse(request.RequiredPostJson());
                    lock (_lock)
                        SetUnsent(data);
                    request.PostSucceeded();
                }
            );
            // GET whether the panel must open by itself, because Bloom has switched to this collection for a chat.
            Register("mustOpen", request => request.ReplyWithBoolean(IsAfterSwitch));
            // POST {address}, that of the page of a book on Bloom Library, to get the book into a new collection and go on with
            // the chat there. Replies, when Bloom has got the book, whether it is about to switch. If not, the chat says why.
            RegisterForAi("correctBook", HandleCorrectBook);
            // POST to switch back to the collection that this chat was in before correctBook.
            RegisterForAi("returnToCollection", HandleReturnToCollection);
            // GET what the person agrees to by uploading a book: a list of sentences.
            Register(
                "uploadAgreements",
                request => request.ReplyWithJson(CommandLineBookUploader.Agreements)
            );
            // POST {folder}, that of a book of this collection, to upload it to Bloom Library. Replies when that is over. The
            // chat says how it went, and the AI goes on by itself.
            RegisterForAi("uploadBook", HandleUploadBook);
            // POST to start a new conversation.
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
            // GET ?which=... how much space some snapshots take: {size}, in the person's own format, or null if there are
            // none. See SnapshotTool.GetSize.
            Register(
                "snapshotStorage",
                request =>
                {
                    var which = request.RequiredParam("which");
                    // The settings ask for this when they open. An earlier Bloom can have quit before it was done.
                    if (which == "all")
                        SnapshotTool.FinishDeleting();
                    var size = SnapshotTool.GetSize(which, _collectionSettings.FolderPath);
                    request.ReplyWithJson(new { size = DescribeSize(size) });
                }
            );
            // POST ?which=...
            Register("deleteSnapshots", HandleDeleteSnapshots);
            // POST {id, feeling} when the person says that they are "happy" or "sad" about an answer.
            Register("feedback", HandleFeedback);
            // POST the id of an answer, to send the developers a problem report about it.
            Register("reportProblem", HandleReportProblem);
            // POST {messageId, picture}: what the page in the Edit tab looks like at the end of the round that this message ended.
            // Replies {pagePicture}, the file where it is now, or null if the person has gone to another chat since then.
            Register("recordTranscriptPage", HandleRecordTranscriptPage);
            // POST {html}: the chat as a web page, which the sidebar has made. The person says where to save it. On the UI
            // thread because of that dialog.
            Register("saveTranscript", HandleSaveTranscript, onUiThread: true);
            _assistantTools.RegisterWithApiHandler(apiHandler);
        }

        // How long an AI that the person stopped may keep its books locked.
        internal static TimeSpan TimeToStop = TimeSpan.FromSeconds(10);

        // Tests replace it.
        internal Func<Task> WaitForStop = () => Task.Delay(TimeToStop);

        /// <summary>
        /// Stop what the AI is doing. The books that it has locked are free when it says that it has
        /// stopped (see OnTurnEnded). If it does not stop in time, we end its program.
        /// </summary>
        /// <returns>when we have seen to that, only for tests</returns>
        internal Task Stop()
        {
            string chatId;
            AiAssistant assistant;
            int endsBefore;
            bool wasWorking;
            lock (_lock)
            {
                wasWorking = _status == "working";
                _waiting.Clear();
                // What it asked is off the table, and it may wait for the answer.
                foreach (var message in _messages.Where(m => m.answer == "asking").ToList())
                    AnswerPermission(message, false);
                _bookLocks.WorkingChatId = null;
                _assistantTools.StopAll();
                _wasStopped = true;
                chatId = ChatId;
                StopPictures(chatId);
                assistant = _assistant;
                endsBefore = _endsOfWork;
                assistant?.Interrupt();
            }
            return WaitForStop()
                .ContinueWith(_ =>
                {
                    lock (_lock)
                    {
                        // Otherwise the AI has stopped, or it had no work and has nothing that the person needs back.
                        if (
                            _endsOfWork != endsBefore
                            || (!wasWorking && _bookLocks.All.All(l => l.ChatId != chatId))
                        )
                            return;
                        // It may still be changing the books, so it must end before the person gets them back.
                        assistant.Dispose();
                    }
                    OnExited(
                        assistant,
                        "The AI did not stop when you asked, so Bloom ended it. You can start it again to go on."
                    );
                });
        }

        /// <summary>Stop the AI, if it is the one of this conversation.</summary>
        private void StopIfCurrent(string chatId)
        {
            if (chatId == ChatId)
                Stop();
        }

        /// <summary>
        /// Names this conversation to BookLocks. The AI's program gets it too (see AiAssistant.Start).
        /// </summary>
        private string ChatId => Path.GetFileName(_workFolder ?? "none");

        /// <summary>The AI is not at work anymore, so give the person their books back.</summary>
        private void EndLocks()
        {
            _endsOfWork++;
            var made = _bookChanges.FindBooksMade(ChatId);
            _books.UnionWith(made);
            _booksOfLatest.UnionWith(made);
            _bookLocks.WorkingChatId = null;
            _assistantTools.StopAll();
            _bookLocks.ReleaseAllOf(ChatId);
            _bookChanges.NoteEndOfWork();
        }

        private void HandleConversation(ApiRequest request)
        {
            lock (_lock)
                request.ReplyWithJson(
                    new
                    {
                        assistant = Settings.Default.AiChatAssistant,
                        account = ChosenProgram?.ChosenAccount,
                        readiness = GetReadiness(),
                        notice = _notice,
                        unsent = _unsent,
                        status = _status,
                        name = ChatName,
                        previousChat = _previousChat,
                        returnTo = NameOfEarlierCollection,
                        messages = _messages,
                        usage = _usage,
                        credit = _credit,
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
                            id => AiProgram.Get(id).FindExe() != null,
                            _signedOut,
                            FindAisWithoutGoodModel()
                        ),
                        _collectionSettings.Subscription
                    )
                );
            request.PostSucceeded();
        }

        /// <summary>Use another AI, or another account, and start a conversation with it.</summary>
        private void Choose(string id, string account)
        {
            AiProgram.Get(id).ChosenAccount = account;
            Settings.Default.AiChatAssistant = id;
            Settings.Default.Save();
            // What we have is about the other one.
            lock (_lock)
            {
                _notice = null;
                SetUsage(new List<AiUsageLimit>());
                SetCredit(null);
            }
            StartConversation();
        }

        /// <summary>
        /// The person has signed in to an AI from its card, so they want to use it. But if another is at work,
        /// signing in must not stop that.
        /// </summary>
        internal void UseAfterSigningIn(string id, string account)
        {
            lock (_lock)
            {
                NoteSignedIn(id, true);
                if (_status == "working" || _status == "undoing")
                    return;
            }
            Choose(id, account);
        }

        private bool SubscriptionIncludesAiChat =>
            FeatureStatus
                .GetFeatureStatus(_collectionSettings.Subscription, FeatureName.AiAssistant)
                .Enabled;

        /// <summary>Whether the person has turned on this experimental feature.</summary>
        internal static bool IsTurnedOn =>
            ExperimentalFeatures.IsFeatureEnabled(ExperimentalFeatures.kAssistant);

        /// <summary>Remember whether somebody is signed in to an AI. Call it inside the lock.</summary>
        private void NoteSignedIn(string id, bool signedIn)
        {
            if (signedIn)
                _signedOut.Remove(id);
            else
                _signedOut.Add(id);
        }

        /// <summary>
        /// An AI says that nobody is signed in to it, whatever we knew. Call it inside the lock.
        /// </summary>
        private void NoteNotSignedIn(AiProgram program)
        {
            NoteSignedIn(program.Id, false);
            ForgetDescriptions(new[] { program.Id });
        }

        /// <summary>
        /// What we know about an AI program and its accounts. Asks the program if we have not done that yet.
        /// </summary>
        private Task<AiAssistantInfo> GetDescription(AiProgram program, out bool isNew)
        {
            lock (_descriptions)
            {
                isNew = false;
                if (
                    !_descriptions.TryGetValue(program.Id, out var description)
                    || description.IsFaulted
                )
                {
                    isNew = true;
                    _descriptions[program.Id] = description = Task.Run(() => Describe(program));
                }
                return description;
            }
        }

        /// <summary>
        /// Ask anew about the AI programs that have told us about themselves, because the person can have installed one or
        /// signed in without Bloom. What we know stays in place until the new answer comes, and then we send the event
        /// "described".
        /// </summary>
        private void AskProgramsAgain()
        {
            lock (_descriptions)
                foreach (var program in AiProgram.All)
                {
                    // One that has not answered yet is being asked already.
                    if (
                        !_descriptions.TryGetValue(program.Id, out var known)
                        || !known.IsCompletedSuccessfully
                    )
                        continue;
                    var answer = Task.Run(() => Describe(program));
                    TellSidebarWhenDescribed(
                        answer.ContinueWith(_ =>
                        {
                            lock (_descriptions)
                                // Unless something else has changed what we know in the meantime.
                                if (
                                    answer.IsCompletedSuccessfully
                                    && _descriptions.GetValueOrDefault(program.Id) == known
                                )
                                    _descriptions[program.Id] = answer;
                        })
                    );
                }
        }

        // The descriptions that the sidebar waits for the event about. Also protected by _descriptions.
        private readonly HashSet<Task> _awaitedDescriptions = new HashSet<Task>();

        // How long the sidebar waits for an AI program that is slow to say who is signed in.
        internal TimeSpan TimeToWaitForDescriptions = TimeSpan.FromSeconds(4);

        /// <summary>
        /// What we know about all the AI programs, waiting a short time for those that we begin to ask now. See
        /// "assistants".
        /// </summary>
        private AiAssistantInfo[] DescribePrograms()
        {
            var all = AiProgram
                .All.Select(program =>
                    (program, description: GetDescription(program, out var isNew), isNew)
                )
                .ToArray();
            Task.WhenAny(
                    Task.WhenAll(all.Where(one => one.isNew).Select(one => one.description)),
                    Task.Delay(TimeToWaitForDescriptions)
                )
                .Wait();
            return all.Select(one =>
                {
                    if (one.description.IsCompleted)
                        return one.description.GetAwaiter().GetResult();
                    TellSidebarWhenDescribed(one.description);
                    var info = one.program.DescribeWithoutAccounts();
                    info.whyUnknown = "checking";
                    return info;
                })
                .ToArray();
        }

        /// <summary>Send the sidebar one event when a program has answered, however often it asks until then.</summary>
        private void TellSidebarWhenDescribed(Task description)
        {
            lock (_descriptions)
                if (!_awaitedDescriptions.Add(description))
                    return;
            description.ContinueWith(_ =>
            {
                lock (_descriptions)
                    _awaitedDescriptions.Remove(description);
                // Not through SendToSidebar, since this has nothing to do with the conversation.
                Send(kWebsocketContext, "described", new JObject());
            });
        }

        /// <summary>Something can have changed about these AIs, so ask their programs the next time.</summary>
        private void ForgetDescriptions(IEnumerable<string> ids)
        {
            lock (_descriptions)
                foreach (var id in ids)
                    _descriptions.Remove(id);
        }

        /// <summary>What we know now about the AI programs, without asking them.</summary>
        private List<AiAssistantInfo> KnownDescriptions
        {
            get
            {
                lock (_descriptions)
                    return _descriptions
                        .Values.Where(d => d.IsCompletedSuccessfully)
                        .Select(d => d.Result)
                        .ToList();
            }
        }

        /// <summary>The AIs of which we know that no account has a good model.</summary>
        private HashSet<string> FindAisWithoutGoodModel() =>
            KnownDescriptions
                .Where(d => d.accounts.Any() && d.accounts.All(a => !a.offersGoodModel))
                .Select(d => d.id)
                .ToHashSet();

        /// <summary>
        /// Describe for analytics a request to the AI in use, while it has the model that it has now.
        /// </summary>
        private AiWork DescribeRequest(string typed = "", int pictureCount = 0) =>
            new AiWork(
                _assistant,
                _program.AnalyticsName,
                _models.FirstOrDefault(m => m.id == _assistant?.Model)?.exactId
                    ?? _assistant?.Model,
                _requests.ConversationId,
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
            var properties = _requests.End(
                _wasStopped ? "stopped" : outcome,
                problemCategory,
                _collectionSettings.Subscription
            );
            // The person can have turned the Assistant off, which closes the collection.
            if (properties != null && IsTurnedOn)
                Track(AiChatAnalytics.kRequestEvent, properties);
        }

        /// <summary>The program of the AI in use, or null before the person has chosen one.</summary>
        private static AiProgram ChosenProgram =>
            string.IsNullOrEmpty(Settings.Default.AiChatAssistant)
                ? null
                : AiProgram.Get(Settings.Default.AiChatAssistant);

        /// <summary>The models that the person can choose from, and the one in use.</summary>
        private JObject DescribeModels() =>
            new JObject
            {
                // The one of this conversation. In an old chat, it can be another than the person uses now.
                ["assistant"] = _program?.Id,
                ["assistantName"] = _program?.Name,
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

        /// <summary>
        /// Have an assistant that has not started use the model that the person chose for this AI, if they did, and
        /// if it is good enough. Call it inside the lock.
        /// </summary>
        internal void UseSavedModel(string id, AiAssistant assistant)
        {
            _replacedModel = null;
            if (GetModelChoices()[id] is not JObject choice)
                return;
            var model = (string)choice["model"];
            if (AiProgram.Get(id).IsWeak(model))
            {
                _replacedModel = model;
                // So that we say it only once.
                SaveModelChoice(id, null);
            }
            else
                assistant.Use(model, (string)choice["thinking"]);
        }

        /// <summary>
        /// Remember what the person chose for an AI: { model, thinking }, or null to forget it.
        /// </summary>
        private static void SaveModelChoice(string id, JObject choice)
        {
            var choices = GetModelChoices();
            if (choice == null)
                choices.Remove(id);
            else
                choices[id] = choice;
            Settings.Default.AiChatModels = choices.ToString(Formatting.None);
            Settings.Default.Save();
        }

        /// <summary>
        /// Start the program of the AI that the person chose. That costs them nothing, because the AI gets no message before
        /// they ask for something. It tells us which models there are, and whether they are signed in.
        /// </summary>
        /// <param name="saved">The chat to go on with, or null for a new one. Its own AI goes on with it, if that is still here.
        /// If that has lost the conversation, or another AI has to go on, it gets the text of the chat.</param>
        /// <param name="previousChat">see _previousChat</param>
        internal void StartConversation(SavedAiChat saved = null, JObject previousChat = null)
        {
            // The sidebar offers this only with a subscription that includes it.
            if (!SubscriptionIncludesAiChat)
                throw new ApplicationException("The AI chat requires a subscription.");
            bool wasWorking;
            lock (_lock)
            {
                // The person clicked twice, or has closed the collection.
                if (_isChangingConversation || _isDisposed)
                    return;
                if (_status == "undoing")
                {
                    _mustStartAfterUndo = true;
                    return;
                }
                _isChangingConversation = true;
                // The AI had ended before it got what waits. The same chat goes on with that (see LeaveConversation).
                if (_status == "off" && saved?.Folder != _workFolder)
                    GiveBackWhatWaits();
                wasWorking = _status == "working";
                // From now on, nothing is sent to the old AI.
                SetStatus("starting");
                _bookLocks.WorkingChatId = null;
                _assistant?.Dispose();
                // Nothing that it still says counts.
                _assistant = null;
                StopPictures(ChatId);
            }
            // The books are still locked, so what has changed in them is the AI's.
            var unfinished = new List<string>();
            var snapshots = wasWorking
                ? _bookChanges.RecordWork(ChatId, out unfinished)
                : new List<JObject>();
            lock (_lock)
            {
                _isChangingConversation = false;
                if (_isDisposed)
                    return;
                var program = FindProgramOf(saved);
                var account = program == null ? null : saved.account;
                var canGoOn =
                    program != null
                    && saved.sessionId != null
                    // The programs keep a conversation for the folder that it is about.
                    && saved.collectionFolder == _collectionSettings.FolderPath
                    && program.HasConversation(account, saved.sessionId);
                program ??= ChosenProgram;
                account ??= program.ChosenAccount;
                if (account == null)
                {
                    HavePersonChooseAgain(
                        $"Bloom cannot find the {program.Name} account that you chose anymore. Please choose again.",
                        snapshots,
                        unfinished
                    );
                    return;
                }
                LeaveConversation(snapshots, unfinished, saved, previousChat);
                if (canGoOn)
                    _noteForAi =
                        $"[I have opened this chat again after some time. Bloom now runs at {BloomServer.ServerUrl}, and the books can have changed since.]\n";
                else if (saved != null)
                {
                    _introduction = AiIntroduction.Needed;
                    _noteForAi =
                        "[This chat has begun already, but you do not have what was said. Here it is:\n"
                        + AiTranscript.DescribeConversation(saved.messages)
                        + "\nThat was the chat so far.]\n";
                }
                _workFolder =
                    saved?.Folder
                    ?? Path.Combine(WorkFolders, Guid.NewGuid().ToString("N").Substring(0, 8));
                Directory.CreateDirectory(_workFolder);
                if (saved == null)
                    DeleteOldChats();

                var assistant = CreateAssistant(program, this);
                assistant.Account = account;
                assistant.SessionId = canGoOn ? saved.sessionId : null;
                UseSavedModel(program.Id, assistant);
                _assistant = assistant;
                if (program != _program)
                {
                    // What we have is about the other one.
                    SetUsage(new List<AiUsageLimit>());
                    SetCredit(null);
                }
                _program = program;
                SetModels(new List<AiModel>());
                // It counts as used from now on, so another Bloom does not delete it. See AiChatCleanup.
                SaveChat();
                if (!HelperPrograms.AreInstalled)
                {
                    // The person chose another AI in the settings. The sidebar opens this chat when the programs are here.
                    SetStatus("off");
                    return;
                }
                var workFolder = _workFolder;
                var chatId = ChatId;
                Task.Run(() =>
                {
                    try
                    {
                        var snapshotsNow = _bookChanges.SkipToNow(chatId);
                        IfCurrent(assistant, () => TakeAwayUndoOfDeletedSnapshots(snapshotsNow));
                        assistant.Start(
                            FindExe(program),
                            _collectionSettings.FolderPath,
                            workFolder
                        );
                    }
                    catch (Exception e)
                    {
                        Logger.WriteError("AI chat could not start " + program.Id, e);
                        OnExited(assistant, e.Message);
                    }
                });
            }
        }

        /// <summary>
        /// Holds the folder of each conversation, with its SavedAiChat, the pictures that the person pasted and what the AI
        /// put there. AiChatCleanup deletes old ones. Tests replace this.
        /// </summary>
        /// <remarks>Whatever is directly in the temp folder and begins with "bloom" goes when Bloom quits (TempFile.NamePrefix in
        /// Program.cs), so this must not be there.</remarks>
        internal static string WorkFolders = Path.Combine(
            Path.GetTempPath(),
            "SIL",
            "Bloom",
            "AssistantChats"
        );

        /// <summary>
        /// Holds the pictures of pages that we take for a saved transcript, in a folder for each conversation. They are not in
        /// the conversation's own folder because the AI is told to work there, and looking at them would cost the person
        /// tokens. Tests replace this.
        /// </summary>
        internal static string TranscriptPageFolders = Path.Combine(
            Path.GetTempPath(),
            "SIL",
            "Bloom",
            "AssistantTranscriptPages"
        );

        /// <summary>Make room for the new chat, without making the person wait.</summary>
        private void DeleteOldChats()
        {
            var (chats, pages) = (WorkFolders, TranscriptPageFolders);
            bool IsOpen(string id)
            {
                lock (_lock)
                    // The sidebar offers to go back to the previous one.
                    return id == ChatId || id == (string)_previousChat?["id"];
            }
            DeletingOldChats = Task.Run(() =>
            {
                try
                {
                    AiChatCleanup.DeleteOld(chats, pages, IsOpen, DateTime.UtcNow);
                }
                catch (Exception e)
                {
                    // Such as an AI that deletes its files while we measure them. The next new chat tries again.
                    Logger.WriteError("AI chat could not delete old chats", e);
                }
            });
        }

        /// <summary>When DeleteOldChats is done. Only for tests.</summary>
        internal Task DeletingOldChats { get; private set; }

        private List<SavedAiChat> FindSavedChats() =>
            SavedAiChat.FindAll(
                WorkFolders,
                _collectionSettings.CollectionId,
                _collectionSettings.FolderPath
            );

        private void HandleOpenChat(ApiRequest request)
        {
            var id = (string)JObject.Parse(request.RequiredPostJson())["id"];
            string openChat;
            JObject previousChat;
            lock (_lock)
            {
                openChat = _workFolder;
                // Starting the same chat again keeps the way back.
                previousChat = id == null ? _previousChat : null;
                // It is open already, and its AI has not stopped.
                if ((id ?? ChatId) == ChatId && _status != "off")
                {
                    request.PostSucceeded();
                    return;
                }
            }
            var folder = id == null ? openChat : Path.Combine(WorkFolders, id);
            if (folder == null && IsAfterSwitch)
                OpenChatAfterSwitch();
            else if (folder == null)
                OpenLatestChat();
            else
                StartConversation(SavedAiChat.Load(folder), previousChat);
            request.PostSucceeded();
        }

        /// <summary>What the person sees as the name of _cameFrom. Null if that is null, or gone.</summary>
        private string NameOfEarlierCollection =>
            RobustFile.Exists(_cameFrom?.settingsFile)
                ? Path.GetFileNameWithoutExtension(_cameFrom.settingsFile)
                : null;

        /// <summary>Get a book from Bloom Library, and switch to its new collection. See "correctBook".</summary>
        private void HandleCorrectBook(ApiRequest request)
        {
            var address = (string)JObject.Parse(request.RequiredPostJson())["address"];
            lock (_lock)
                // The AI must not begin with something else while we get the book.
                if (!BeginUndoing())
                {
                    request.ReplyWithBoolean(false);
                    return;
                }
            string collection;
            string bookFolder;
            try
            {
                var book =
                    BookToCorrect.FromAddress(address)
                    ?? throw new ApplicationException(
                        $"{address} is not the page of a book on Bloom Library."
                    );
                (collection, bookFolder) = DownloadToCorrect(book);
            }
            catch (Exception e)
            {
                Logger.WriteError("AI chat could not get a book from Bloom Library", e);
                lock (_lock)
                {
                    ShowProblem($"Bloom could not get the book. {e.Message}");
                    _noteForAi +=
                        $"[Bloom could not get the book from Bloom Library, so I am still in the same collection: {e.Message}]\n";
                }
                EndUndoing();
                request.ReplyWithBoolean(false);
                return;
            }
            lock (_lock)
            {
                // The person has closed the collection in the meantime.
                if (_isDisposed)
                {
                    request.ReplyWithBoolean(false);
                    return;
                }
                // When they correct one book after another, the way back leads to where they began.
                _cameFrom ??= new EarlierCollection
                {
                    settingsFile = _collectionSettings.SettingsFilePath,
                    bookFolder = Settings.Default.CurrentBookPath,
                };
                // They have the right to use the Assistant here, and the new collection is only for this job.
                FeatureStatus.AssistantMayCorrectBooks = true;
            }
            request.ReplyWithBoolean(true);
            SwitchTo(collection, bookFolder, bookFolder);
        }

        /// <summary>Upload a book, and tell the person and the AI how it went. See "uploadBook".</summary>
        private void HandleUploadBook(ApiRequest request)
        {
            var asked = (string)JObject.Parse(request.RequiredPostJson())["folder"];
            lock (_lock)
                // The AI must not begin with something else meanwhile.
                if (!BeginUndoing())
                {
                    request.ReplyWithBoolean(false);
                    return;
                }
            UploadResult result;
            try
            {
                var folder =
                    BookToUpload.FindFolder(asked, _collectionSettings.FolderPath)
                    ?? throw new ApplicationException(
                        $"The book was not uploaded. {asked} is not a book of the collection that is open."
                    );
                if (SaveLogin() == null)
                    throw new ApplicationException(
                        "The book was not uploaded, because nobody is signed in to Bloom Library."
                    );
                result = UploadBook(folder);
            }
            catch (Exception e)
            {
                Logger.WriteError("AI chat could not upload a book", e);
                result = new UploadResult(null, e.Message);
            }
            lock (_lock)
                if (!_isDisposed)
                    ReportUpload(result);
            EndUndoing();
            request.ReplyWithBoolean(result.Address != null);
        }

        /// <summary>
        /// Say in the chat how an upload went. The AI gets that too when it can go on. Call it inside the lock.
        /// </summary>
        private void ReportUpload(UploadResult result)
        {
            var isDone = result.Address != null;
            var message = new AiChatMessage
            {
                id = Guid.NewGuid().ToString(),
                kind = isDone ? "note" : "problem",
                text = isDone
                    ? $"The book is on Bloom Library now: {result.Address}"
                    : result.Problem,
            };
            _lastUsed = DateTime.UtcNow;
            AddOrUpdate(message);
            var whatHappened = isDone
                ? "and Bloom has uploaded the book."
                : "but the book was not uploaded.";
            var details = result.Details == "" ? "" : $"\nAll that Bloom said:\n{result.Details}\n";
            _waiting.Enqueue(
                (
                    $"[I clicked \"Upload to Bloom Library\", {whatHappened} The panel has told me this: {message.text}{details} Go on now.]",
                    message,
                    _uiState.BookIdInEditTab
                )
            );
        }

        /// <summary>Go back to _cameFrom. See "returnToCollection".</summary>
        private void HandleReturnToCollection(ApiRequest request)
        {
            EarlierCollection earlier;
            lock (_lock)
            {
                earlier = NameOfEarlierCollection == null ? null : _cameFrom;
                if (earlier != null && !BeginUndoing())
                    earlier = null;
            }
            request.PostSucceeded();
            if (earlier != null)
                SwitchTo(earlier.settingsFile, earlier.bookFolder, null);
        }

        /// <summary>
        /// Have Bloom close this collection, open another, and show this chat there. When this AiChatApi is disposed, it
        /// saves the chat.
        /// </summary>
        /// <param name="bookToSelect">its folder</param>
        /// <param name="bookToCorrect">see ChatAfterSwitch</param>
        private void SwitchTo(string collection, string bookToSelect, string bookToCorrect)
        {
            _afterSwitch = new ChatAfterSwitch(
                Path.GetDirectoryName(collection),
                _workFolder,
                bookToCorrect
            );
            OpenCollection(collection, bookToSelect);
        }

        /// <summary>See OpenCollection.</summary>
        private static void OpenCollectionInBloom(string collection, string bookFolder)
        {
            Program.PathToBookDownloadedAtStartup = bookFolder;
            Shell
                .GetShellOrOtherOpenForm()
                .BeginInvoke(() => WorkspaceView.Current.OpenSpecificCollection(collection));
        }

        // Whether Bloom has opened this collection for a chat that does not show yet.
        private bool IsAfterSwitch =>
            _afterSwitch != null && _afterSwitch.CollectionFolder == _collectionSettings.FolderPath;

        /// <summary>
        /// Show the chat for which Bloom has switched to this collection. If that was to correct a book, the AI goes on by
        /// itself.
        /// </summary>
        private void OpenChatAfterSwitch()
        {
            var (_, chatFolder, bookFolder) = _afterSwitch;
            _afterSwitch = null;
            var saved = SavedAiChat.Load(chatFolder);
            // The snapshots that Undo would put back are in the collection where the chat was.
            foreach (var message in saved.messages.Where(m => m.undo != "undone"))
                message.undo = null;
            if (bookFolder == null)
                saved.cameFrom = null;
            StartConversation(saved);
            if (bookFolder == null)
                return;
            lock (_lock)
            {
                // The account is gone, so the person has to choose again.
                if (_status == "off")
                    return;
                _lastUsed = DateTime.UtcNow;
                var bookId = BookMetaData.FromFolder(bookFolder).Id;
                _books.Add(bookId);
                var message = new AiChatMessage
                {
                    id = Guid.NewGuid().ToString(),
                    kind = "note",
                    text =
                        "Bloom has opened the book in a collection of its own. The chat goes on here.",
                };
                AddOrUpdate(message);
                _waiting.Enqueue(
                    (
                        $"[I clicked \"Switch and continue\". Bloom has got the book from Bloom Library and switched to its new collection, {_collectionSettings.FolderPath}. The book is in {bookFolder}. Go on now with what I asked.]",
                        message,
                        bookId
                    )
                );
                if (_status == "idle")
                    SendNextWaiting();
            }
        }

        /// <summary>
        /// Open the chat that the person used last. But if they have a book open, it must fit that, as in ShowChatForBook.
        /// </summary>
        private void OpenLatestChat()
        {
            var chats = FindSavedChats();
            var latest = chats.FirstOrDefault();
            var bookId = _uiState.BookIdInEditTab;
            if (latest == null || bookId == null || HasUnsent)
            {
                StartConversation(latest);
                return;
            }
            lock (_lock)
                _bookOfLatestChoice = bookId;
            StartChatForBook(
                SavedAiChat.ChooseForBook(bookId, latest, chats, DateTime.Now),
                latest
            );
        }

        private void OnTabChanged(TabChangedDetails details)
        {
            if (_uiState.BookIdInEditTab is { } bookId)
                ShowChatForBook(bookId);
        }

        /// <summary>
        /// The person has opened a book in the Edit tab, so show the chat that fits it (see SavedAiChat.ChooseForBook). While
        /// the AI is at work or the person has typed something, the chat stays, until the next time that they open a book.
        /// </summary>
        /// <returns>when that is done, only for tests</returns>
        internal Task ShowChatForBook(string bookId)
        {
            if (!GetReadiness().isSetUp)
                return Task.CompletedTask;
            // Not on the UI thread, because it reads all the chats.
            return Task.Run(() =>
            {
                var saved = FindSavedChats();
                // All of the rest, so that nothing that the person sends comes between the choice and the start.
                lock (_lock)
                {
                    // They only come back to it, perhaps after they chose another chat than ours.
                    if (bookId == _bookOfLatestChoice)
                        return;
                    _bookOfLatestChoice = null;
                    // Nobody has said anything in it. If the person asked for this new chat, it stays.
                    if (ChatName == null && _previousChat == null)
                        return;
                    // An AI that waits for a permission is at work too.
                    if (_status == "working" || _status == "undoing" || _waiting.Any() || HasUnsent)
                        return;
                    _bookOfLatestChoice = bookId;
                    var current = DescribeChat();
                    var chat = SavedAiChat.ChooseForBook(bookId, current, saved, DateTime.Now);
                    var isNew = current.name == null;
                    if (chat == current || (chat == null && isNew))
                        return;
                    StartChatForBook(chat, current);
                }
            });
        }

        /// <summary>
        /// Start the chat that ChooseForBook chose. A new one offers the way back to <paramref name="previous"/>.
        /// </summary>
        private void StartChatForBook(SavedAiChat chosen, SavedAiChat previous) =>
            StartConversation(chosen, chosen == null ? DescribePreviousChat(previous) : null);

        /// <summary>See _previousChat.</summary>
        private JObject DescribePreviousChat(SavedAiChat chat) =>
            new JObject
            {
                ["id"] = Path.GetFileName(chat.Folder),
                ["name"] = chat.name,
                ["bookTitle"] = chat.books.Count == 1 ? GetBookTitle(chat.books.Single()) : null,
            };

        /// <summary>
        /// The AI has locked a book in order to change it, so this chat is about that book too, and the person sees what the
        /// AI is doing. (The lock of a book can also have ended.)
        /// </summary>
        private void NoteBookOfAi(string bookId)
        {
            lock (_lock)
            {
                var locked = _bookLocks.All.Where(l => l.ChatId == ChatId).ToList();
                if (locked.All(l => l.Id != bookId))
                    return;
                ShowActivity(
                    locked.Count == 1
                        ? $"Changing {GetBookTitle(bookId) ?? "your book"}"
                        : $"Changing {locked.Count} books"
                );
                _booksOfLatest.Add(bookId);
                if (_books.Add(bookId))
                    SaveChat();
            }
        }

        /// <summary>The program of a saved chat, or null if there is no such chat, or if the program or the account is gone.</summary>
        private AiProgram FindProgramOf(SavedAiChat chat)
        {
            if (chat == null)
                return null;
            var program = AiProgram.Get(chat.assistant);
            return FindExe(program) != null && program.GetAccountFolders().Contains(chat.account)
                ? program
                : null;
        }

        /// <summary>What the person sees as the name of this chat. Null before they have said something.</summary>
        private string ChatName =>
            _name ?? _messages.FirstOrDefault(m => m.kind == "person")?.text.Split('\n')[0];

        /// <summary>Keep the chat for later, if the person has said something in it. Call it inside the lock.</summary>
        private void SaveChat()
        {
            // There is no assistant for a moment while the person goes to another chat, and then this one is saved already.
            if (_isDisposed || _workFolder == null || _assistant == null || ChatName == null)
                return;
            DescribeChat().Save();
        }

        /// <summary>The chat that is open. Call it inside the lock.</summary>
        private SavedAiChat DescribeChat() =>
            new SavedAiChat
            {
                Folder = _workFolder,
                collectionId = _collectionSettings.CollectionId,
                collectionFolder = _collectionSettings.FolderPath,
                name = ChatName,
                lastUsed = _lastUsed,
                books = _books,
                cameFrom = _cameFrom,
                assistant = _program?.Id,
                account = _assistant?.Account,
                sessionId = _assistant?.SessionId,
                introduction = _introduction,
                requests = _requests,
                messages = _messages,
            };

        // Holds _unsent. There is one for each collection, also when two have folders with the same name in different places.
        private string UnsentFile =>
            Path.Combine(
                WorkFolders,
                "unsent in "
                    + Path.GetFileName(_collectionSettings.FolderPath)
                    + " "
                    + Convert.ToHexString(
                        SHA256.HashData(
                            Encoding.UTF8.GetBytes(
                                _collectionSettings.FolderPath?.ToLowerInvariant() ?? ""
                            )
                        ),
                        0,
                        4
                    )
                    + ".json"
            );

        // Whether the person has typed or pasted something and not sent it. The sidebar tells us half a second later.
        private bool HasUnsent =>
            _unsent != null
            && (!string.IsNullOrWhiteSpace((string)_unsent["text"]) || _unsent["images"].Any());

        /// <summary>Change _unsent, also in its file. Call it inside the lock.</summary>
        private void SetUnsent(JObject unsent)
        {
            _unsent = unsent;
            Directory.CreateDirectory(WorkFolders);
            RobustFile.WriteAllText(UnsentFile, unsent?.ToString() ?? "null");
        }

        /// <summary>
        /// Forget the conversation that there is, and give the person their books back. If its AI was in
        /// the middle of a change, the next conversation begins with a message that offers to undo that.
        /// Call it inside the lock.
        /// </summary>
        /// <param name="snapshots">from RecordWork, or empty if the AI was not at work</param>
        /// <param name="unfinished">see RecordWork</param>
        /// <param name="next">the chat to show now, or null for a new one</param>
        /// <param name="previousChat">see _previousChat</param>
        internal void LeaveConversation(
            List<JObject> snapshots,
            List<string> unfinished,
            SavedAiChat next = null,
            JObject previousChat = null
        )
        {
            EndLocks();
            SendTranscriptOfConversation();
            _messages.Clear();
            if (next != null)
                _messages.AddRange(next.messages);
            _name = next?.name;
            _lastUsed = next?.lastUsed ?? default;
            _books = next?.books ?? new HashSet<string>();
            _cameFrom = next?.cameFrom;
            _previousChat = previousChat;
            _latestReply = null;
            _how = null;
            _whenUsageComes.Clear();
            // When the AI has ended, the person starts the same chat again, which still shows what they said.
            if (next == null || next.Folder != _workFolder)
                _waiting.Clear();
            _noteForAi = "";
            SendToSidebar(
                "conversationStarted",
                new JObject
                {
                    ["assistant"] = Settings.Default.AiChatAssistant,
                    ["account"] = ChosenProgram?.ChosenAccount,
                    ["notice"] = _notice,
                    ["unsent"] = _unsent,
                    ["name"] = ChatName,
                    ["previousChat"] = _previousChat,
                    ["returnTo"] = NameOfEarlierCollection,
                    ["messages"] = JArray.FromObject(_messages),
                }
            );
            // The person can have chosen an AI, or have to choose again.
            SendReadiness();
            _wasStopped = true;
            ReportEndOfRequest("stopped");
            OfferUndo(snapshots, unfinished);
            _requests = next?.requests ?? new AiRequestLog();
            _introduction = next?.introduction ?? AiIntroduction.Needed;
        }

        /// <summary>
        /// Let the developers have the conversation, if the person has turned that on. Call it inside the
        /// lock when the conversation ends, before the messages go.
        /// </summary>
        private void SendTranscriptOfConversation()
        {
            var conversation = _requests.Describe(_messages);
            if (conversation != null)
                SendTranscript(conversation);
        }

        private void HandleSend(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            if (!GetReadiness().isSetUp)
            {
                // The sidebar goes to the settings, and keeps the message.
                SendReadiness();
                request.ReplyWithBoolean(false);
                return;
            }
            // What the person just typed on the page must be in the file, where the AI will look, and
            // is lost when Bloom reads the book again after the AI has changed it.
            // The reply says whether we took the message, so that the sidebar can keep it if not.
            if (!SavePageBefore("your message was not sent"))
            {
                request.ReplyWithBoolean(false);
                return;
            }
            var text = (string)data["text"];
            var showing = _uiState.DescribeForAi();
            lock (_lock)
            {
                // The present conversation is about to end, and the next has not begun. Or the AI had stopped before the
                // person pressed Undo, and they have to start a new conversation.
                if (
                    _isChangingConversation
                    || _mustStartAfterUndo
                    || (_status == "undoing" && _statusBeforeUndo == "off")
                )
                {
                    request.ReplyWithBoolean(false);
                    return;
                }
                var images = data["images"]
                    .Values<string>()
                    .Select(image => SavePicture(image, _workFolder, "pasted"))
                    .ToList();
                _lastUsed = DateTime.UtcNow;
                var bookId = _uiState.BookIdInEditTab;
                if (bookId != null)
                    _books.Add(bookId);
                var message = new AiChatMessage
                {
                    id = Guid.NewGuid().ToString(),
                    kind = "person",
                    text = text,
                    images = images,
                };
                AddOrUpdate(message);
                _waiting.Enqueue((showing + "\n\n" + text, message, bookId));
                if ((bool?)data["keepUnsent"] != true)
                    SetUnsent(null);
                if (_status == "idle")
                    SendNextWaiting();
            }
            request.ReplyWithBoolean(true);
        }

        /// <summary>Save a picture that the sidebar sent, and return its path.</summary>
        /// <param name="dataUrl">such as data:image/png;base64,...</param>
        /// <param name="kind">what the name of the file begins with</param>
        private static string SavePicture(string dataUrl, string folder, string kind)
        {
            var comma = dataUrl.IndexOf(',');
            var extension = dataUrl.Substring(0, comma).Split('/', ';')[1];
            // Windows or the person can have cleaned up the temp folder.
            Directory.CreateDirectory(folder);
            var path = Path.Combine(folder, $"{kind}-{Guid.NewGuid():N}.{extension}");
            RobustFile.WriteAllBytes(path, Convert.FromBase64String(dataUrl.Substring(comma + 1)));
            return path;
        }

        /// <summary>The reverse of SavePicture.</summary>
        private static string ReadPastedImage(string path) =>
            $"data:image/{Path.GetExtension(path).TrimStart('.')};base64,"
            + Convert.ToBase64String(RobustFile.ReadAllBytes(path));

        /// <summary>Give the AI the next thing that the person said. Call it inside the lock.</summary>
        private void SendNextWaiting()
        {
            if (!_waiting.TryDequeue(out var next))
                return;
            SetStatus("working");
            _wasStopped = false;
            _bookChanges.NoteStartOfWork();
            _bookLocks.WorkingChatId = ChatId;
            _assistantTools.Allow(_workFolder, _collectionSettings.FolderPath);
            _latestReply = null;
            _latestSent = next.message;
            _booksOfLatest.Clear();
            if (next.bookId != null)
                _booksOfLatest.Add(next.bookId);
            _requests.Begin(
                DescribeRequest(
                    // Not what Bloom itself said, such as why it could not upload a book. See AiChatAnalytics.
                    next.message.kind == "person"
                        ? next.message.text
                        : "",
                    next.message.images.Count
                )
            );
            _how = new AiHowRecorder(
                new AiTotals
                {
                    ai = _program.Name,
                    model = _models.Find(m => m.id == _assistant.Model)?.NameWithVersion,
                    thinking = _assistant.Thinking,
                },
                GetTime
            );
            AskForUsageBefore(_requests.Latest);
            _assistant.Send(Introduce() + _noteForAi + next.text, next.message.images);
        }

        /// <summary>
        /// Find out how much of the plan is used as this request begins. The person can have used it elsewhere since the last
        /// answer. The AI does not wait for that, so the answer counts only if the AI has hardly done anything yet.
        /// Call it inside the lock.
        /// </summary>
        private void AskForUsageBefore(AiWork request)
        {
            _usageBefore = null;
            AskForUsage(
                (limits, time) =>
                {
                    if (
                        time < TimeForUsage
                        && request == _requests.Latest
                        && _requests.IsRequestUnderway
                        && _latestReply == null
                    )
                        _usageBefore = limits;
                }
            );
        }

        /// <summary>
        /// Find out how much of the plan is used when a request has ended, and show with its answer how much that request took.
        /// Call it inside the lock.
        /// </summary>
        private void AskForUsageAfter(AiWork request, AiChatMessage answer)
        {
            var before = _usageBefore;
            if (before == null)
            {
                _assistant.AskForUsage();
                return;
            }
            AskForUsage(
                (limits, time) =>
                {
                    // The AI can be at work on what the person said in the meantime.
                    if (time >= TimeForUsage && request != _requests.Latest)
                        return;
                    answer.usedOfWeek = AiUsageLimit.DescribeUseOfWeek(before, limits);
                    if (answer.usedOfWeek != null)
                        AddOrUpdate(answer);
                }
            );
        }

        /// <param name="whenItComes">gets the answer, inside the lock, and the time that it took</param>
        private void AskForUsage(Action<List<AiUsageLimit>, TimeSpan> whenItComes)
        {
            var time = Stopwatch.StartNew();
            _whenUsageComes[++_lastUsageQuestion] = limits => whenItComes(limits, time.Elapsed);
            _assistant.AskForUsage(_lastUsageQuestion);
        }

        /// <summary>What Bloom has to say to the AI before the next request, so that it reads assistant-skills.</summary>
        private string Introduce()
        {
            switch (_introduction)
            {
                case AiIntroduction.Needed:
                    return AssistantSkills.GetWordsForSidebar(
                            _collectionSettings.FolderPath,
                            _workFolder
                        ) + "\n\n";
                case AiIntroduction.Given:
                    return "[You did not finish what the person asked before. If you have not read Bloom's instructions yet, read them before you go on.]\n";
                default:
                    return "";
            }
        }

        private void HandleAnswerPermission(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            var allow = (bool)data["allow"];
            lock (_lock)
            {
                // It can be answered already, or gone, such as when the person has just pressed Stop.
                var message = _messages.FirstOrDefault(m =>
                    m.id == (string)data["id"] && m.answer == "asking"
                );
                if (message != null)
                    AnswerPermission(message, allow);
            }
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
            lock (_lock)
            {
                // The sidebar does not offer it then, but the AI can have started in this moment.
                if (!BeginUndoing())
                {
                    request.PostSucceeded();
                    return;
                }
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
                EndUndoing();
            });
        }

        /// <summary>
        /// Keep the AI from working until EndUndoing, because we are about to change what it works with. Returns false if
        /// that is not possible now. Call it inside the lock.
        /// </summary>
        private bool BeginUndoing()
        {
            if (_status != "idle" && _status != "off")
                return false;
            _statusBeforeUndo = _status;
            SetStatus("undoing");
            return true;
        }

        /// <summary>Go on with what the person asked for in the meantime. Call it outside of the lock.</summary>
        private void EndUndoing()
        {
            bool mustStart;
            lock (_lock)
            {
                mustStart = _mustStartAfterUndo;
                _mustStartAfterUndo = false;
                // Otherwise the AI has stopped.
                if (_status == "undoing")
                {
                    SetStatus(_statusBeforeUndo);
                    if (_status == "idle" && !mustStart)
                        SendNextWaiting();
                }
            }
            if (mustStart)
                StartConversation();
        }

        /// <summary>Such as "1.2 GB", as the person writes numbers. Null for nothing.</summary>
        internal static string DescribeSize(long bytes)
        {
            const double kMegabyte = 1024 * 1024;
            var megabytes = bytes / kMegabyte;
            if (bytes == 0)
                return null;
            if (megabytes < 1)
                return "less than 1 MB";
            return megabytes < 1000
                ? megabytes.ToString("N0", UserCulture.Current) + " MB"
                : (megabytes / 1024).ToString("N1", UserCulture.Current) + " GB";
        }

        private void HandleDeleteSnapshots(ApiRequest request)
        {
            var which = request.RequiredParam("which");
            bool mayDelete;
            lock (_lock)
                // Any AI that has a book locked relies on the snapshot that it made before.
                mayDelete = !_bookLocks.All.Any() && BeginUndoing();
            if (mayDelete)
            {
                try
                {
                    SnapshotTool.Delete(which, _collectionSettings.FolderPath);
                    SnapshotTool.FinishDeleting();
                    if (which != "deleted" && !_bookChanges.StillHasSnapshots(ChatId))
                        lock (_lock)
                        {
                            TakeUndoButtonsAway();
                            if (_introduction != AiIntroduction.Needed)
                                _noteForAi +=
                                    "[The person has deleted all the snapshots that you saved of this collection. Nothing from before this can be undone. Save a new snapshot before your next change.]\n";
                        }
                }
                finally
                {
                    EndUndoing();
                }
            }
            request.PostSucceeded();
        }

        /// <summary>Keep a picture of the page with the message that ended a round. See AiChatMessage.pagePicture.</summary>
        private void HandleRecordTranscriptPage(ApiRequest request)
        {
            var data = JObject.Parse(request.RequiredPostJson());
            AiChatMessage message;
            lock (_lock)
            {
                message = _messages.FirstOrDefault(m => m.id == (string)data["messageId"]);
                if (message != null)
                {
                    var folder = Path.Combine(TranscriptPageFolders, ChatId);
                    message.pagePicture = SavePicture((string)data["picture"], folder, "page");
                    AddOrUpdate(message);
                }
            }
            request.ReplyWithJson(new { message?.pagePicture });
        }

        /// <summary>Save the chat, as the sidebar has written it down, where the person wants it, and show them the file.</summary>
        private void HandleSaveTranscript(ApiRequest request)
        {
            var html = (string)JObject.Parse(request.RequiredPostJson())["html"];
            string name;
            lock (_lock)
                name = ChatName;
            var path = ChooseFileToSave(
                Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                    BookStorage.SanitizeNameForFileSystem(name) + ".html"
                )
            );
            // Null if the person cancelled.
            if (path != null)
            {
                RobustFile.WriteAllText(path, html, Encoding.UTF8);
                ShowInFolder(path);
            }
            request.PostSucceeded();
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
            string sessionFile;
            List<AiChatMessage> messages;
            lock (_lock)
            {
                work = _messages.Single(m => m.id == (string)data["id"]).Work;
                sessionFile = work.FindSessionFile() ?? _assistant?.FindSessionFile();
                messages = _messages.ToList();
            }
            request.PostSucceeded();
            // Not on the UI thread, because the pictures of a long conversation take some seconds.
            Task.Run(() =>
            {
                using var folder = new TemporaryFolder("BloomAiTranscript" + Guid.NewGuid());
                var files = new string[0];
                // These connect the report to the analytics events.
                var details =
                    $"Assistant request {work.RequestId} in conversation {work.ConversationId}";
                try
                {
                    files = AiTranscript.MakeFiles(
                        sessionFile,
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
                    details += $"\nThe transcript is missing: {e.Message}";
                }
                ShowProblemReport(details, files);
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
                                "Feedback about the Assistant",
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
                // Otherwise an earlier AI did that work, and this one knows nothing of it.
                if (message.Work.ConversationId == _requests.ConversationId)
                    _noteForAi +=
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
        public void OnReady(AiAssistant from) =>
            IfCurrent(
                from,
                () =>
                {
                    if (_status != "starting")
                        return;
                    SetStatus("idle");
                    from.AskForUsage();
                    SendNextWaiting();
                }
            );

        /// <inheritdoc />
        public void OnText(AiAssistant from, string textId, string textSoFar)
        {
            IfCurrent(
                from,
                () =>
                {
                    if (_introduction == AiIntroduction.Needed)
                        _introduction = AiIntroduction.Given;
                    _noteForAi = "";
                    var text = AiChatAnalytics.RemoveLinesForBloom(
                        textSoFar,
                        out var helped,
                        out var name
                    );
                    if (helped != null)
                        _requests.NoteHelped(helped);
                    _name = name ?? _name;
                    // The AI can send those lines by themselves.
                    if (text == "")
                        return;
                    var previous = _latestReply;
                    _latestReply = new AiChatMessage
                    {
                        id = textId,
                        kind = "assistant",
                        text = text,
                        how = _how?.GetForText(textId),
                    };
                    // Only now do we know all that the AI did after it. (To send each step as it happens would take away
                    // what the sidebar shows beside the dots.)
                    if (previous?.how != null && previous.id != textId)
                        AddOrUpdate(previous);
                    ShowGrowingText(_latestReply);
                }
            );
        }

        /// <inheritdoc />
        public void OnStep(AiAssistant from, string stepId, AiStep step) =>
            IfCurrent(from, () => _how?.BeginStep(stepId, step));

        /// <inheritdoc />
        public void OnStepEnded(AiAssistant from, string stepId) =>
            IfCurrent(from, () => _how?.EndStep(stepId));

        /// <inheritdoc />
        public void OnTokens(AiAssistant from, long tokensIn, long tokensOut) =>
            IfCurrent(from, () => _how?.SetTokens(tokensIn, tokensOut));

        /// <summary>The AI Image Editor has made pictures for the AI of a chat. See AiImagesApi.PicturesMade.</summary>
        internal void NotePicturesMade(string chatId, string model, double cost)
        {
            lock (_lock)
                if (chatId == ChatId)
                    _how?.AddPictures(new AiMadePictures { model = model, cost = cost });
        }

        /// <summary>
        /// The AI has stopped working, so show with the latest thing that it said how it did all of it. Call it inside the lock.
        /// </summary>
        private void EndHow()
        {
            _how?.End();
            _how = null;
            if (_latestReply?.how != null)
                AddOrUpdate(_latestReply);
        }

        /// <inheritdoc />
        public void OnActivity(AiAssistant from, string words) =>
            IfCurrent(from, () => ShowActivity(words));

        /// <summary>
        /// Show for a moment, beside the dots, what the AI is doing. This is no part of the chat, so nothing keeps it. Call it
        /// inside the lock.
        /// </summary>
        private void ShowActivity(string words) =>
            SendToSidebar("activity", new JObject { ["words"] = words });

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
        public void OnTurnEnded(AiAssistant from, string problem, string category = null)
        {
            if (from != _assistant)
                return;
            var snapshots = _bookChanges.RecordWork(ChatId, out var unfinished);
            EndTurn(from, problem, snapshots, unfinished, category);
        }

        /// <summary>
        /// Offer to undo what the AI did, give the person their books back, and go on with what they said
        /// in the meantime.
        /// </summary>
        /// <param name="snapshots">all of the collection's, from RecordWork</param>
        /// <param name="unfinished">see RecordWork</param>
        /// <param name="category">see OnTurnEnded</param>
        internal void EndTurn(
            AiAssistant from,
            string problem,
            List<JObject> snapshots,
            List<string> unfinished,
            string category = null
        )
        {
            IfCurrent(
                from,
                () =>
                {
                    EndHow();
                    if (problem != null)
                    {
                        ShowProblem(problem);
                        category ??= AiChatAnalytics.CategorizeProblem(problem);
                    }
                    if (category == "not-signed-in")
                        NoteNotSignedIn(from.Program);
                    else
                        NoteSignedIn(from.Program.Id, true);
                    if (problem == null && !_wasStopped)
                    {
                        _introduction = AiIntroduction.Read;
                        _noteForAi = "";
                    }
                    var isAnswered =
                        _requests.IsRequestUnderway
                        && problem == null
                        && !_wasStopped
                        && _latestReply != null;
                    var answer = _latestReply;
                    if (isAnswered)
                    {
                        _latestReply.feedback = "offered";
                        _latestReply.Work = _requests.Latest;
                        AddOrUpdate(_latestReply);
                    }
                    ReportEndOfRequest(problem == null ? "finished" : "failed", category);
                    // What it did say reports something else, such as what it was about to do.
                    if (problem != null)
                        _latestReply = null;
                    OfferUndo(snapshots, unfinished);
                    EndLocks();
                    SetStatus("idle");
                    if (isAnswered)
                        AskForUsageAfter(_requests.Latest, answer);
                    else
                        _assistant.AskForUsage();
                    // Not what the person said during the round, which waits, or which the AI never gets if they pressed Stop.
                    var lastOfRound = _messages.LastOrDefault(m =>
                        m.kind != "person" || m == _latestSent
                    );
                    // The person can have opened another book while the AI worked.
                    var isAboutBookInEditTab =
                        !_booksOfLatest.Any() || _booksOfLatest.Contains(_uiState.BookIdInEditTab);
                    if (lastOfRound != null && isAboutBookInEditTab)
                        SendToSidebar("roundEnded", new JObject { ["messageId"] = lastOfRound.id });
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
            var newOnes = _bookChanges.TakeNew(snapshots);
            // The person asked the AI in words to put things back, so what an earlier button would
            // put back may be gone already. What the AI did after that can still be undone.
            var lastRestored = newOnes.FindLastIndex(s => (string)s["kind"] == "restored");
            if (lastRestored >= 0)
            {
                TakeUndoButtonsAway();
                newOnes = newOnes.Skip(lastRestored + 1).ToList();
            }
            var firstDone = newOnes.FirstOrDefault(s =>
                (string)s["kind"] == "done" && (int)s["booksChanged"] > 0
            );
            if (firstDone == null)
                return;
            if (_bookChanges.AnotherAiWorked)
            {
                // Any of these buttons would put back this work too, and with it the other AI's.
                TakeUndoButtonsAway();
                return;
            }
            // When the person pressed Stop, the AI may have changed something and not said so. What it did
            // say must not get this button, since it reports something else, such as what it was about
            // to do.
            var report = _wasStopped ? null : _latestReply;
            report ??= new AiChatMessage
            {
                id = Guid.NewGuid().ToString(),
                kind = "assistant",
                text = unfinished.Any()
                    ? $"I stopped before I was done, so {NameBooks(unfinished)} {(unfinished.Count == 1 ? "has" : "have")} only part of the change."
                    : "I stopped, but I had already changed something.",
            };
            report.SnapshotBefore = (int)firstDone["snapshot"] - 1;
            report.ChatId = ChatId;
            report.Work = _requests.Latest ?? DescribeRequest();
            report.undo = "available";
            AddOrUpdate(report);
        }

        private void TakeUndoButtonsAway(Func<AiChatMessage, bool> fromWhich = null)
        {
            foreach (
                var message in _messages
                    .Where(m =>
                        m.undo != null && m.undo != "undone" && fromWhich?.Invoke(m) != false
                    )
                    .ToList()
            )
                SetUndo(message, null);
        }

        /// <summary>Of a chat that the person has opened again, the snapshots can be gone.</summary>
        /// <param name="snapshots">all of the collection's, as SnapshotTool.List has them for this chat</param>
        private void TakeAwayUndoOfDeletedSnapshots(List<JObject> snapshots) =>
            TakeUndoButtonsAway(m =>
                m.ChatId == ChatId
                && !snapshots.Any(s =>
                    // The numbers begin with 1 again after the person has deleted them all, so it must also be of this chat.
                    (int)s["snapshot"]
                        == m.SnapshotBefore + 1
                    && (bool?)s["byOther"] != true
                )
            );

        /// <summary>What to call these books at the start of a sentence.</summary>
        private static string NameBooks(List<string> names) =>
            names.Count == 1 ? $"\"{names[0]}\"" : $"{names.Count} books";

        /// <inheritdoc />
        public void OnModels(AiAssistant from, List<AiModel> models) =>
            IfCurrent(
                from,
                () =>
                {
                    SetModels(models);
                    if (_replacedModel == null)
                        return;
                    var newOne = models.FirstOrDefault(m => m.id == from.Model)?.name ?? from.Model;
                    AddOrUpdate(
                        new AiChatMessage
                        {
                            id = Guid.NewGuid().ToString(),
                            kind = "note",
                            text =
                                $"The model that you chose, {_replacedModel}, is not good enough for working on books. Bloom now uses {newOne}.",
                        }
                    );
                    _replacedModel = null;
                }
            );

        /// <inheritdoc />
        public void OnNoGoodModel(AiAssistant from) =>
            IfCurrent(
                from,
                () =>
                {
                    from.Dispose();
                    _assistant = null;
                    // An old chat goes on with its own AI, which need not be the one that the person chose.
                    var program = from.Program;
                    // Then the settings show the account as one that cannot be used.
                    foreach (
                        var account in KnownDescriptions
                            .Where(d => d.id == program.Id)
                            .SelectMany(d => d.accounts)
                            .Where(a => a.id == from.Account)
                    )
                        account.offersGoodModel = false;
                    HavePersonChooseAgain(
                        $"Bloom cannot use the {program.Name} account that you chose, because its models are not good enough for working on books. Please choose another.",
                        new List<JObject>(),
                        new List<string>()
                    );
                }
            );

        /// <summary>
        /// End the conversation, and have the sidebar show the choice of AIs, because we cannot use the account that the
        /// person chose. They get back what no AI has got. Call it inside the lock.
        /// </summary>
        /// <param name="why">for the person</param>
        /// <param name="snapshots">see LeaveConversation</param>
        /// <param name="unfinished">see LeaveConversation</param>
        private void HavePersonChooseAgain(
            string why,
            List<JObject> snapshots,
            List<string> unfinished
        )
        {
            _notice = why;
            GiveBackWhatWaits();
            Settings.Default.AiChatAssistant = "";
            Settings.Default.Save();
            LeaveConversation(snapshots, unfinished);
            SetModels(new List<AiModel>());
            SetStatus("off");
        }

        /// <summary>
        /// Have the box for messages show again what the person said and no AI got. Call it inside the lock.
        /// </summary>
        private void GiveBackWhatWaits()
        {
            if (!_waiting.Any())
                return;
            SetUnsent(
                new JObject
                {
                    ["id"] = Guid.NewGuid().ToString(),
                    ["text"] = string.Join("\n\n", _waiting.Select(w => w.message.text)),
                    ["images"] = new JArray(
                        _waiting.SelectMany(w => w.message.images).Select(ReadPastedImage)
                    ),
                }
            );
            _waiting.Clear();
        }

        private void SetModels(List<AiModel> models)
        {
            _models = models;
            SendToSidebar("models", DescribeModels());
        }

        /// <inheritdoc />
        public void OnUsage(AiAssistant from, List<AiUsageLimit> limits, int question = 0) =>
            IfCurrent(
                from,
                () =>
                {
                    SetUsage(limits);
                    if (_whenUsageComes.Remove(question, out var whenItComes))
                        whenItComes(limits);
                }
            );

        /// <inheritdoc />
        public void OnCredit(AiAssistant from, OpenRouterCredit credit) =>
            IfCurrent(from, () => SetCredit(credit));

        private void SetCredit(OpenRouterCredit credit)
        {
            _credit = credit;
            SendToSidebar(
                "credit",
                new JObject { ["credit"] = credit == null ? null : JObject.FromObject(credit) }
            );
        }

        private void SetUsage(List<AiUsageLimit> limits)
        {
            _usage = limits;
            SendToSidebar("usage", new JObject { ["usage"] = JArray.FromObject(limits) });
        }

        /// <inheritdoc />
        public void OnExited(AiAssistant from, string problem, string category = null)
        {
            if (from != _assistant)
                return;
            var snapshots = _bookChanges.RecordWork(ChatId, out var unfinished);
            EndChat(from, problem, snapshots, unfinished, category);
        }

        /// <summary>
        /// Offer to undo what the AI did before its program ended, and give the person their books back.
        /// The parameters are those of EndTurn.
        /// </summary>
        internal void EndChat(
            AiAssistant from,
            string problem,
            List<JObject> snapshots,
            List<string> unfinished,
            string category = null
        )
        {
            IfCurrent(
                from,
                () =>
                {
                    EndHow();
                    ShowProblem(problem);
                    if ((category ?? AiChatAnalytics.CategorizeProblem(problem)) == "not-signed-in")
                        NoteNotSignedIn(from.Program);
                    ReportEndOfRequest("failed", "program-ended");
                    // What it did say reports something else, such as what it was about to do.
                    _latestReply = null;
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
            Keep(message);
            SaveChat();
            SendMessageToSidebar(message);
        }

        /// <summary>Put a message in the list, in place of the one with the same id if there is one.</summary>
        private void Keep(AiChatMessage message)
        {
            var index = _messages.FindIndex(m => m.id == message.id);
            if (index < 0)
                _messages.Add(message);
            else
                _messages[index] = message;
        }

        private void SetStatus(string status)
        {
            _status = status;
            SaveChat();
            SendToSidebar("status", new JObject { ["status"] = status, ["name"] = ChatName });
        }

        // An answer arrives in hundreds of pieces, and each time the sidebar gets all of the text so far, so
        // it gets the text only this often.
        private static readonly TimeSpan kTimeBetweenTexts = TimeSpan.FromMilliseconds(100);

        // The latest state of a text that the sidebar is to get when that time is over, or null.
        private AiChatMessage _textToSend;

        /// <summary>Show something that the AI is in the middle of saying.</summary>
        private void ShowGrowingText(AiChatMessage message)
        {
            Keep(message);
            var isWaiting = _textToSend != null;
            _textToSend = message;
            if (!isWaiting)
                Task.Delay(kTimeBetweenTexts)
                    .ContinueWith(_ =>
                    {
                        lock (_lock)
                            SendTextThatWaits();
                    });
        }

        private void SendTextThatWaits()
        {
            var message = _textToSend;
            _textToSend = null;
            if (message != null)
                SendMessageToSidebar(message);
        }

        private void SendMessageToSidebar(AiChatMessage message) =>
            SendToSidebar("message", new JObject { ["message"] = JObject.FromObject(message) });

        private void SendToSidebar(string eventId, JObject data)
        {
            // It must get everything in the order in which it happened.
            SendTextThatWaits();
            Send(kWebsocketContext, eventId, data);
        }

        /// <summary>End the conversation, and stop the AI program.</summary>
        public void Dispose()
        {
            _bookLocks.MustStop -= StopIfCurrent;
            _bookLocks.Changed -= NoteBookOfAi;
            _selectedTabChangedEvent.Unsubscribe(OnTabChanged);
            ServiceKeyStore.KeyChanged -= HandleKeyChanged;
            _setup.Dispose();
            _closing.Cancel();
            StopPictures(ChatId);
            _assistantTools.Dispose();
            _bookChanges.Dispose();
            lock (_lock)
            {
                SaveChat();
                _isDisposed = true;
                _assistant?.Dispose();
                // The person closed the collection.
                ReportEndOfRequest("stopped");
                SendTranscriptOfConversation();
                _requests = new AiRequestLog();
            }
        }
    }
}
