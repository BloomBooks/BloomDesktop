using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Bloom.AiChat;
using Bloom.AiImages;
using Bloom.Api;
using Bloom.Book;
using Bloom.CLI;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.FreezeDoctor;
using Bloom.SubscriptionAndFeatures;
using Bloom.TeamCollection;
using Bloom.web;
using Bloom.WebLibraryIntegration;
using Bloom.Workspace;
using SIL.Progress;
using SIL.Reporting;

namespace Bloom.web.controllers
{
    /// <summary>
    /// API functions which are called from outside of Bloom
    /// </summary>
    public class ExternalApi
    {
        private BloomLibraryBookApiClient _bloomLibraryBookApiClient;
        private readonly CollectionModel _collectionModel;
        private readonly EditingModel _editingModel;
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly BookServer _bookServer;
        private readonly CollectionSettings _collectionSettings;
        private readonly AvatarCache _avatarCache;
        private readonly BookLocks _bookLocks;

        // Re-entrancy guard for process-book. A process-book request is validated and dispatched on
        // the UI thread (HandleProcessBook), which sets this flag true, kicks off the heavy work on a
        // background thread (see the Task.Run in HandleProcessBook), and returns immediately. We
        // reject a second process-book that arrives while one is still running. The job status this API
        // exposes is a single most-recent-job model (see the status endpoint below), so a second
        // overlapping run would have nowhere to report itself and would leave callers watching the
        // wrong job; on top of that the user is blocked behind the opaque busy overlay for the whole
        // 20-30s, so a second concurrent browser-driven pass buys nothing and just contends for CPU.
        //
        // The UI thread is the only writer of 'true', and it reads the flag (to reject overlaps) and
        // then sets it with no message pumping in between, so that check-then-set is atomic against
        // UI-thread re-entrancy. The background job clears the flag to false when it finishes. Because
        // that clear happens on the background thread while the UI thread reads the flag, it is marked
        // volatile so the UI thread reliably sees the cleared value rather than caching a stale 'true'
        // (which would wrongly reject every later process-book). A full lock isn't needed because the
        // only cross-thread write is that release to false.
        private volatile bool _processBookInProgress;

        // The progress dialog that shows process-book runs, and the websocket context it listens on.
        // Its own context, not BrowserProgressDialog's "progress", so that a run here and an Update
        // Book the user started never touch each other's dialog. Keep in step with
        // kBloomBridgeProgressDialogId and kBloomBridgeProgressContext in SimpleProgressDialog.tsx.
        private const string kProgressDialogId = "bloomBridge";
        private const string kProgressContext = "externalProcessing";

        // The most recent (or in-progress) external/process-book job. process-book replies
        // immediately with a jobId and runs the heavy work asynchronously on the UI thread; the
        // client then polls external/process-book-status until State is "done" or "failed". This
        // replaces a single long-held HTTP response — which a stale/dropped keep-alive socket could
        // silently swallow, leaving the client hung in "Converting…" forever — with a pollable
        // terminal state the client can read with short, retryable requests, so it learns precisely
        // when processing finished. Guarded by _processBookJobLock: the UI thread writes it while
        // server worker threads read it for the status endpoint.
        private readonly object _processBookJobLock = new object();
        private ProcessBookJob _processBookJob;

        private class ProcessBookJob
        {
            public string JobId;
            public string State; // "running" | "done" | "failed"
            public string Error;

            // The page that the job failed on, or null if it did not fail or not on a page.
            public PageIdentity FailedPage;

            // Empty until the job is done.
            public ProcessBookResult Result = new ProcessBookResult();
        }

        private class ProcessBookResult
        {
            public int Processed;
            public string BookFolderPath;
            public string HtmPath;

            // Errors in the book that kept Bloom from processing its pages, or null.
            public string BookErrors;
            public List<PageTextFit> TextFitProblems = new List<PageTextFit>();
        }

        // Called by autofac, which creates the one instance and registers it with the server.
        public ExternalApi(
            BloomLibraryBookApiClient bloomLibraryBookApiClient,
            CollectionModel collectionModel,
            EditingModel editingModel,
            WorkspaceTabSelection tabSelection,
            BookServer bookServer,
            CollectionSettings collectionSettings,
            AvatarCache avatarCache,
            BookLocks bookLocks
        )
        {
            _bookLocks = bookLocks;
            _bloomLibraryBookApiClient = bloomLibraryBookApiClient;
            _collectionModel = collectionModel;
            _editingModel = editingModel;
            _tabSelection = tabSelection;
            _bookServer = bookServer;
            _collectionSettings = collectionSettings;
            _avatarCache = avatarCache;
        }

        /// <summary>
        /// BloomBridge is not supported on Team Collections. Operating on a TC safely would require
        /// honoring checkout state, preserving each book's TeamCollection.status file, and telling the
        /// TC about renames (and recording them in history) — none of which the external write
        /// endpoints do. Rather than silently corrupt a shared collection, the mutating endpoints
        /// (add/update/process-book) fail fast when the open collection is a Team Collection. Returns
        /// true (and fails the request) if we refused; false if it is safe to proceed.
        /// </summary>
        private bool RefuseIfTeamCollection(ApiRequest request, string endpoint)
        {
            if (_collectionModel.IsEditableCollectionATeamCollection)
            {
                request.Failed(
                    endpoint
                        + " is not supported on Team Collections. BloomBridge can only be used with a "
                        + "regular (non-Team) collection."
                );
                return true;
            }
            return false;
        }

        /// <summary>
        /// Handle external/login, which bloomlibrary.org posts to after the user signs in there:
        /// record the login in the client, which also saves it in the user's settings.
        /// </summary>
        /// <param name="avatarCache">where to register the user's picture, or null if this Bloom
        /// will not show it (the "login" command)</param>
        internal static void HandleLogin(
            ApiRequest request,
            BloomLibraryBookApiClient bloomLibraryBookApiClient,
            AvatarCache avatarCache
        )
        {
            if (request.HttpMethod == HttpMethods.Post)
            {
                var requestData = DynamicJson.Parse(request.RequiredPostJson());
                string token = requestData.sessionToken;
                string email = requestData.email;
                string userId = requestData.userId;
                // photoUrl (the user's Google/Firebase profile picture) is OPTIONAL and read
                // defensively: the website and desktop deploy independently, so an older blorg
                // build will not send this field at all. A missing/null value is normal and
                // simply means "no picture" (the avatar falls back to Gravatar/initials). Only
                // THIS field gets this lenient treatment; the others keep the fail-fast behavior.
                //
                // Accept either casing. Firebase's own user property is `photoURL` (capital URL)
                // while our other fields are camelCase, so a website build that forwards
                // `user.photoURL` verbatim is an easy and likely mismatch. Tolerating both spellings
                // (checking IsDefined, which is case-sensitive, for each) means the nicer avatar
                // lights up regardless of which the website happens to send.
                string photoUrl = null;
                if (requestData.IsDefined("photoUrl"))
                    photoUrl = (string)requestData.photoUrl;
                else if (requestData.IsDefined("photoURL"))
                    photoUrl = (string)requestData.photoURL;
                //Debug.WriteLine("Got login data " + email + " with token " + token + " and id " + userId);

                // Register the logged-in user's profile picture (if any) in the person-keyed
                // avatar cache BEFORE SetLoginData, because SetLoginData broadcasts the new login
                // state, which prompts the front end to request the avatar. Registering first
                // guarantees that request resolves to the Google photo rather than racing ahead
                // and caching Gravatar. When photoUrl is absent/empty this is a no-op and the
                // avatar falls back to Gravatar/initials.
                if (!string.IsNullOrEmpty(photoUrl) && avatarCache != null)
                {
                    avatarCache.SetKnownPhotoUrl(AvatarCache.Md5OfEmail(email), photoUrl);
                }

                bloomLibraryBookApiClient.SetLoginData(
                    email,
                    userId,
                    token,
                    BookUpload.Destination
                );

                request.PostSucceeded();

                Shell.ComeToFront();
            }
            else if (request.HttpMethod == HttpMethods.Options)
            {
                // blorg will send an OPTIONS request; if we don't respond successfully, things go badly.
                request.PostSucceeded();
            }
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler.RegisterEndpointHandler(
                "external/login",
                request => HandleLogin(request, _bloomLibraryBookApiClient, _avatarCache),
                false
            );

            // This is called from outside Bloom (e.g. bloomlibrary.org) to bring the Bloom window to the front.
            apiHandler.RegisterEndpointHandler(
                "external/bringToFront",
                request =>
                {
                    if (request.HttpMethod == HttpMethods.Post)
                    {
                        request.PostSucceeded();

                        Shell.ComeToFront();
                    }
                    else if (request.HttpMethod == HttpMethods.Options)
                    {
                        // blorg will send an OPTIONS request; if we don't respond successfully, things go badly.
                        request.PostSucceeded();
                    }
                },
                false
            );

            // Called by an external utility (e.g. BloomBridge) after it has written or
            // overwritten a book folder in this collection on disk. We make the running Bloom show the
            // current state of that book: a brand-new book is added to the collection list; a re-imported
            // existing book has its display refreshed. If the re-imported book happens to be the one open
            // in the Edit tab, we throw away any unsaved edits and reload it from disk.
            // With keepPlace: true, for a small change to a book that the user is working on, we then
            // go back to the page that was open, and show no toast. This also ends the lock that an AI
            // put on the book with external/lock-book (see BookLocks).
            //
            // This must run on the UI thread because it can reload the Edit tab's view.
            apiHandler.RegisterEndpointHandler(
                "external/update-book",
                HandleUpdateBook,
                handleOnUiThread: true
            );

            // Called by an external utility to make the running Bloom select a particular book in the
            // collection (the one whose 'id' is supplied). This changes the current selection just as if
            // the user had clicked the book in the collection list.
            //
            // We only honor this when the Collection tab is active. Changing the selection while the user
            // is mid-edit would silently discard their unsaved page edits (EditingModel.OnBookSelectionChanged
            // clears _havePageToSave and tears down the live editor) and could leave the Edit tab in a bad
            // state. So if we're not on the Collection tab, we ignore the request rather than risk havoc.
            //
            // This must run on the UI thread because changing the selection updates the UI.
            apiHandler.RegisterEndpointHandler(
                "external/select-book",
                HandleSelectBook,
                handleOnUiThread: true
            );

            // Called by an external utility (e.g. BloomBridge's "keep this book" flow) to
            // copy a book folder from an arbitrary location on disk into the open collection and select
            // it. The source folder need NOT be in the collection; it is copied in (the source is left
            // untouched), the collection list is reloaded so the new book appears, and it becomes the
            // current selection. The reply includes the new book's 'id' so the caller can later target
            // it with external/select-book or external/update-book.
            //
            // Like external/select-book this reloads the collection and changes the selection, so we only
            // honor it while the Collection tab is active (otherwise we'd risk discarding the user's
            // unsaved edits). This must run on the UI thread because it updates the UI.
            apiHandler.RegisterEndpointHandler(
                "external/add-book",
                HandleAddBook,
                handleOnUiThread: true
            );

            // Called by an external utility (e.g. BloomBridge) to run the full "make it
            // right" pass on a book in this collection (the one whose 'id' is supplied): bring it
            // structurally up to date, then process every page off-screen in a real browser the same
            // way visiting each page in the Edit tab does, and save it to disk. This is the step that
            // applies the browser-only fix-ups (image sizing, canvas-element layout, etc.) that raw
            // generated HTML is missing. The call blocks until processing is complete.
            //
            // handleOnUiThread applies to the DISPATCH only, and not because of the browser: the heavy
            // work runs on a background thread, and the browser it drives lives on the OffScreenBrowser's
            // own thread (see the Task.Run in HandleProcessBook). The dispatch needs the UI thread because
            // it reads UI-owned _bookSelection/_collectionModel state, and because its check-then-set of
            // the re-entrancy flag is only atomic while nothing pumps in between.
            //
            // requiresSync: false is essential here. The off-screen editable page this handler loads
            // makes its own /bloom/api/* calls during bootstrap (image/info to size images, bubble
            // languages, etc.). If we held the global API sync lock for the whole ~20-30s run, those
            // dependent requests (which also default to requiresSync) would block behind us while we
            // block waiting for them to complete the page — a deadlock. We don't need the global lock
            // anyway: process-book is already serialized against itself by _processBookInProgress, and
            // the user is blocked behind the modal progress dialog for the duration, so there is no
            // competing user-driven API traffic to race with.
            apiHandler.RegisterEndpointHandler(
                "external/process-book",
                HandleProcessBook,
                handleOnUiThread: true,
                requiresSync: false
            );

            // Poll the status of the most recent external/process-book job (see HandleProcessBook).
            // Read-only, so it does not need the UI thread — and crucially it MUST answer on a server
            // worker thread while the UI thread is busy processing a book, so the client can watch for
            // completion mid-run. requiresSync: false for the same reason process-book uses it: while a
            // book processes, the off-screen WebView2's own /bloom/api/* bootstrap calls hold the global
            // sync lock, and a status poll must not queue behind them — it only reads an in-memory field
            // under its own lock. Returns { state: "unknown" | "running" | "done" | "failed", ... }.
            apiHandler.RegisterEndpointHandler(
                "external/process-book-status",
                HandleProcessBookStatus,
                handleOnUiThread: false,
                requiresSync: false
            );

            // Called by an external utility (e.g. BloomBridge) to discover which languages
            // the open collection is set up for, so it can tag the book content it generates correctly.
            // Returns the collection's L1/L2/L3 language tags; L3Code is null when the collection has no
            // third language. This is read-only, so it does not need the UI thread.
            apiHandler.RegisterEndpointHandler(
                "external/collection-languages",
                HandleCollectionLanguages,
                handleOnUiThread: false
            );

            // GET the words that the user pastes into their own AI so that it can work on the books in
            // this collection (see ConnectMyAi). The AI Helper sidebar copies them, and connect-my-ai's
            // bloom.mjs prints them. This needs the same subscription as the sidebar.
            apiHandler.RegisterEndpointHandler(
                "external/connect-my-ai",
                request =>
                    HandleConnectMyAi(
                        request,
                        _collectionSettings,
                        _collectionModel.IsEditableCollectionATeamCollection
                    ),
                handleOnUiThread: false,
                requiresSync: false
            );

            // POST {path} to find out which pages and languages of a book a reader would get if it were
            // published now. The book need not be in the open collection, but must be in some
            // collection, whose settings apply. The reply comes when the check is done, after several
            // seconds. The book is not changed, and the user can go on working.
            apiHandler.RegisterAsyncEndpointHandler(
                "external/check-book",
                HandleCheckBook,
                handleOnUiThread: false,
                requiresSync: false
            );

            // POST an AiImagesRequest to have the AI Image Editor's tools work on a book's pictures
            // without its window. Answers with a jobId. external/ai-images-status then gives
            // {state: "running" | "done" | "unknown", progress: "3/12", reply}, where the reply is an
            // AiImagesReply. On the UI thread, because "apply" depends on what the UI has open.
            apiHandler.RegisterEndpointHandler(
                "external/ai-images",
                HandleAiImages,
                handleOnUiThread: true,
                requiresSync: false
            );
            apiHandler.RegisterEndpointHandler(
                "external/ai-images-status",
                request =>
                {
                    var job = _aiImagesJob;
                    request.ReplyWithJson(
                        job != null && job.Id == request.GetParamOrNull("jobId")
                            ? job.Status
                            : new { state = "unknown" }
                    );
                },
                handleOnUiThread: false,
                requiresSync: false
            );
        }

        // The latest job of external/ai-images, or null. Only the UI thread sets it.
        private volatile AiImagesJob _aiImagesJob;

        /// <summary>Stop making pictures for the AI of this conversation, which the person has stopped.</summary>
        internal void StopAiImagesFor(string chatId) => _aiImagesJob?.StopIfFor(chatId);

        /// <summary>
        /// Whether a request comes from an AI that the person has stopped. It can have been on its way then.
        /// </summary>
        internal static bool IsOfStoppedAi(AiImagesRequest request) =>
            BookLocks.Current?.MayLock(request.Chat) == false;

        /// <summary>
        /// Answer external/ai-images. See AiImageRuns for why "apply" happens in this Bloom and the
        /// other actions do not.
        /// </summary>
        private void HandleAiImages(ApiRequest request)
        {
            if (_aiImagesJob?.IsRunning == true)
            {
                request.Failed(
                    "external/ai-images is still working on an earlier request. Try again when that is done."
                );
                return;
            }
            var aiRequest = Newtonsoft.Json.JsonConvert.DeserializeObject<AiImagesRequest>(
                request.RequiredPostJson()
            );
            if (IsOfStoppedAi(aiRequest))
            {
                request.Failed(HttpStatusCode.Forbidden, BookLockApi.kStopped);
                return;
            }
            var job = new AiImagesJob(aiRequest.Chat);
            _aiImagesJob = job;
            if (aiRequest.Action != "apply")
                job.Start(() => job.RunCommand(aiRequest));
            else
            {
                var refusal = WhyNotApplyAiImagesNow(aiRequest);
                // Holds off external/process-book, as our progress dialog holds off the user.
                if (refusal == null)
                    _processBookInProgress = true;
                job.Start(() =>
                    refusal == null ? Task.FromResult(ApplyAiImages(aiRequest)) : throw refusal
                );
            }
            request.ReplyWithJson(job.Status);
        }

        /// <summary>
        /// Why we must not put pictures into this book now, or null if we may. Call this on the UI thread.
        /// </summary>
        private AiImageRuns.RefusedException WhyNotApplyAiImagesNow(AiImagesRequest aiRequest)
        {
            try
            {
                AiImageRuns.CheckBookFolder(aiRequest);
            }
            catch (AiImageRuns.RefusedException e)
            {
                return e;
            }
            var folderPath = aiRequest.BookFolder;
            if (_processBookInProgress)
                return new AiImageRuns.RefusedException(
                    "Bloom is busy finishing a book. Try again when it has finished."
                );
            var isOpenForEditing =
                _tabSelection.ActiveTab == WorkspaceTab.edit
                && AreSameFolder(_collectionModel.GetSelectedBookOrNull()?.FolderPath, folderPath);
            if (isOpenForEditing && !_bookLocks.IsLocked(folderPath))
                return new AiImageRuns.RefusedException(
                    "This book is open in Bloom's Edit tab, and Bloom would save its older copy over the pictures. Lock the book first (external/lock-book), then try again.",
                    reason: "needs-lock"
                );
            // Bloom saves nothing to a locked book, so it does not matter that the Edit tab has it open.
            var whyNot = WhyNotProcessBookNow(isOpenForEditing ? null : folderPath, null);
            return whyNot == null
                ? null
                : new AiImageRuns.RefusedException(whyNot, personMustAct: true);
        }

        /// <summary>
        /// Put results into a book, and have the UI show the book as it now is. Runs on a background
        /// thread, like RunProcessBookJob.
        /// </summary>
        private AiImagesReply ApplyAiImages(AiImagesRequest aiRequest)
        {
            try
            {
                return BehindProgressDialog(_ =>
                {
                    AiImagesReply reply;
                    string bookId;
                    // As in ProcessFreshBook.
                    using (
                        BloomFileLocator.OverrideForScope(
                            BloomFileLocator.sTheMostRecentBloomFileLocator
                        )
                    )
                    {
                        var book = _bookServer.GetBookFromBookInfo(
                            new BookInfo(aiRequest.BookFolder, true, new AlwaysEditSaveContext())
                        );
                        bookId = book.ID;
                        reply = AiImageRuns.Apply(
                            book,
                            aiRequest.Results,
                            aiRequest.ReplaceChanged
                        );
                    }
                    // The AI that locked a book has us read it again when it has finished with it.
                    if (!_bookLocks.IsLocked(aiRequest.BookFolder))
                        InvokeOnUiThread(() => ReadBooksAgain(new[] { bookId }, keepPlace: true));
                    return reply;
                });
            }
            finally
            {
                _processBookInProgress = false;
            }
        }

        /// <summary>
        /// Answer external/connect-my-ai, or say, to an AI or a person, that it needs a subscription or
        /// does not work in a Team Collection.
        /// </summary>
        internal static void HandleConnectMyAi(
            ApiRequest request,
            CollectionSettings settings,
            bool inTeamCollection
        )
        {
            // The AI Helper sidebar is off there for the same reason (see AiChatApi).
            if (inTeamCollection)
            {
                request.Failed(
                    "Using your own AI with Bloom does not work with Team Collections yet, and the collection that is open in Bloom is a Team Collection. An AI must not change the books in it, because Bloom could save its older copy of a book over the AI's work. A person can open a collection that is not a Team Collection, and use their AI there."
                );
                return;
            }
            var feature = FeatureStatus.GetFeatureStatus(settings.Subscription, FeatureName.AiChat);
            if (feature.Enabled)
                request.ReplyWithJson(
                    new { words = ConnectMyAi.GetWordsToPaste(settings.FolderPath) }
                );
            else
                request.Failed(
                    $"Using your own AI with Bloom needs a Bloom subscription of the {feature.SubscriptionTier} tier or higher, and this collection does not have one. A person can enter a subscription code in Bloom, under Settings."
                );
        }

        /// <summary>
        /// Answer external/check-book by running this same Bloom with its checkBook command, which says
        /// why that is not done here.
        /// </summary>
        private static async Task HandleCheckBook(ApiRequest request)
        {
            var path = (string)
                Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson())["path"];
            if (!System.IO.Directory.Exists(path))
            {
                request.Failed("external/check-book: there is no such folder as " + path);
                return;
            }
            var result = await ChildBloom.Run("checkBook", path.TrimEnd('\\', '/'));
            if (string.IsNullOrWhiteSpace(result.Output))
                request.Failed("external/check-book: " + result.Failure);
            else
                request.ReplyWithJson(result.Output);
        }

        private void HandleCollectionLanguages(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }

            // Language1/Language2 are always present; Language3 is optional.
            request.ReplyWithJson(
                new
                {
                    L1Code = _collectionSettings.Language1?.Tag,
                    L2Code = _collectionSettings.Language2?.Tag,
                    L3Code = string.IsNullOrEmpty(_collectionSettings.Language3?.Tag)
                        ? null
                        : _collectionSettings.Language3.Tag,
                }
            );
        }

        private void HandleProcessBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/process-book only supports POST");
                return;
            }

            // Reject a process-book that arrives while one is already running (see field comment).
            // BloomBridge sends these sequentially so in practice this never trips, but it makes the
            // re-entrancy contract explicit and keeps the single-job status model honest if it ever does.
            if (_processBookInProgress)
            {
                request.Failed(
                    "Bloom is busy finishing another book. Try again when it has finished."
                );
                return;
            }

            string id = null;
            string folderPath = null;
            bool fitImageTextSplits = false;
            try
            {
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                id = (string)data["id"];
                folderPath = (string)data["path"];
                // Optional: auto-fit simple single-image/single-text origami pages (currently both
                // image-above-text and image-left-of-text; grow the image pane to fill the space the
                // text doesn't need). Defaults to false.
                fitImageTextSplits = (bool?)data["fitImageTextSplits"] ?? false;
                if (string.IsNullOrEmpty(id) && string.IsNullOrEmpty(folderPath))
                {
                    request.Failed(
                        "external/process-book requires a book 'path' (preferred) or 'id'"
                    );
                    return;
                }

                var whyNot = WhyNotProcessBookNow(folderPath, id);
                if (whyNot != null)
                {
                    request.Failed(whyNot);
                    return;
                }

                if (RefuseIfTeamCollection(request, "external/process-book"))
                    return;
                if (
                    !string.IsNullOrEmpty(folderPath)
                    && TeamCollectionManager.IsBookFolderInTeamCollection(folderPath)
                )
                {
                    request.Failed(
                        "external/process-book cannot change this book, because its folder is in a Team Collection"
                    );
                    return;
                }
            }
            catch (Exception e)
            {
                // A failure validating/parsing the request (before any work started). Report it the
                // old synchronous way — there is no job to poll yet.
                Logger.WriteError(
                    "external/process-book failed to start for book " + (folderPath ?? id),
                    e
                );
                request.Failed("external/process-book failed: " + e.Message);
                return;
            }

            // We must NOT do the heavy work here: holding the HTTP response open for the whole ~20-30s run
            // is exactly what leaves the client hung if the connection is dropped (e.g. a stale keep-alive
            // socket). Instead reply immediately with a jobId and run the work on a background thread; the
            // client polls external/process-book-status for the outcome. _processBookInProgress stays true for
            // the whole async run, so the re-entrancy guard still rejects an overlapping process-book.
            var shell = Shell.GetShellOrNull();
            if (shell == null || shell.IsDisposed)
            {
                request.Failed("external/process-book: Bloom has no main window to process on.");
                return;
            }

            var jobId = Guid.NewGuid().ToString("N");
            _processBookInProgress = true;
            lock (_processBookJobLock)
            {
                _processBookJob = new ProcessBookJob { JobId = jobId, State = "running" };
            }
            request.ReplyWithJson(new { jobId, state = "running" });

            // Run on a background thread, NOT the UI thread: ProcessBook drives its WebView2 on the
            // OffScreenBrowser's own thread and just blocks on it, so keeping this off the UI thread leaves
            // the UI free to show the progress dialog and stay responsive for the whole run.
            // The parts of the job that touch WinForms (the editor/collection refresh) are marshaled
            // back to the UI thread via InvokeOnUiThread.
            _ = System.Threading.Tasks.Task.Run(() =>
                RunProcessBookJob(jobId, folderPath, id, fitImageTextSplits)
            );
        }

        /// <summary>
        /// Why process-book must not process this book now, in words that an AI can pass on to the
        /// person, or null if it may. Call this on the UI thread. See the other WhyNotProcessBookNow.
        /// </summary>
        private string WhyNotProcessBookNow(string folderPath, string id)
        {
            var selected = _collectionModel.GetSelectedBookOrNull();
            var isSelectedBook =
                selected != null
                && (
                    string.IsNullOrEmpty(folderPath)
                        ? selected.ID == id
                        : AreSameFolder(selected.FolderPath, folderPath)
                );
            var otherWork =
                FreezeDoctorSupport.LongOperationDepth > 0
                    ? FreezeDoctorSupport.StatedActivity
                    : null;
            return WhyNotProcessBookNow(
                _tabSelection.ActiveTab,
                isSelectedBook,
                otherWork,
                Shell.GetShellOrNull()?.NavigationLocked == true
                    || BookProcessor.IsPageLayoutUpdateUnderway(selected)
            );
        }

        /// <summary>
        /// Processing rewrites a book's files, so it must not touch a book that another part of Bloom
        /// holds in memory:
        ///
        /// - The Edit tab saves its own copy of the selected book as the user leaves a page.
        /// - The Publish tab has read the selected book, and saves its publish settings.
        /// - On the Collection tab, nothing is waiting to be saved, and afterward we have Bloom read the
        ///   selected book again.
        ///
        /// Any other book is safe from any tab, unless Bloom is publishing. A BloomPUB or an ePUB is
        /// made with BloomFileLocator.sTheMostRecentBloomFileLocator pointing at a temporary copy of the
        /// book. Reading another book moves that, and then BloomServer looks for each book's files in the
        /// folder of the other. The progress dialog keeps the user from starting any of this, or from
        /// opening the book, while we work.
        /// </summary>
        /// <param name="otherWork">what Bloom is publishing, uploading or downloading (e.g. "making an
        /// ePUB"), or null if nothing</param>
        /// <param name="busy">whether something else has made Bloom wait for it</param>
        internal static string WhyNotProcessBookNow(
            WorkspaceTab tab,
            bool isSelectedBook,
            string otherWork,
            bool busy
        )
        {
            if (isSelectedBook && tab == WorkspaceTab.edit)
                return "This book is open in Bloom's Edit tab. Ask the person to click Bloom's Collection tab, then try again. "
                    + "If you have already changed the book's files, first use external/update-book, or Bloom will save its older copy over your changes when the person leaves the Edit tab.";
            if (isSelectedBook && tab == WorkspaceTab.publish)
                return "This book is open in Bloom's Publish tab. Ask the person to click Bloom's Collection tab, then try again.";
            if (otherWork != null)
                return $"Bloom is busy {otherWork}. Try again when it has finished.";
            if (busy)
                return "Bloom is busy with something that must finish first, such as an upload, or a dialog that is waiting for the person. Try again when it has finished.";
            return null;
        }

        /// <summary>
        /// Runs the heavy process-book work on a background thread (dispatched from HandleProcessBook after
        /// that request's reply has already been sent), then records the outcome on _processBookJob for the
        /// client to poll via external/process-book-status. Never throws to the caller (it is a fire-and-forget
        /// background task); any failure is captured as the job's "failed" state.
        /// </summary>
        private void RunProcessBookJob(
            string jobId,
            string folderPath,
            string id,
            bool fitImageTextSplits
        )
        {
            try
            {
                var result = BehindProgressDialog(progress =>
                    !string.IsNullOrEmpty(folderPath)
                        ? ProcessBookByPath(folderPath, fitImageTextSplits, progress)
                        : ProcessBookById(id, fitImageTextSplits, progress)
                );
                lock (_processBookJobLock)
                {
                    if (_processBookJob?.JobId == jobId)
                    {
                        _processBookJob.State = "done";
                        _processBookJob.Result = result;
                    }
                }
            }
            catch (Exception e)
            {
                Logger.WriteError("external/process-book failed for book " + (folderPath ?? id), e);
                lock (_processBookJobLock)
                {
                    if (_processBookJob?.JobId == jobId)
                    {
                        _processBookJob.State = "failed";
                        _processBookJob.Error = e.Message;
                        _processBookJob.FailedPage = (e as PageProcessingException)?.Page;
                    }
                }
            }
            finally
            {
                _processBookInProgress = false;
            }
        }

        /// <summary>
        /// Do some work on a book for another program while a dialog keeps the user from touching the
        /// books: the same dialog, with its percent bar, as Update Book. The work only ever tells the
        /// dialog things and never waits for it, so what the caller gets does not depend on it. In
        /// particular this does not go through BrowserProgressDialog, which waits for the dialog to say
        /// it is ready, and on a failure keeps it open until someone clicks Close; nobody may be
        /// watching a BloomBridge run.
        /// </summary>
        /// <param name="work">gets the dialog's progress, or null if there is no dialog</param>
        private static T BehindProgressDialog<T>(Func<IProgress, T> work)
        {
            var socketServer = BloomWebSocketServer.Instance;
            if (socketServer == null)
                return work(null);
            // Opening the dialog is inside this try so that an exception anywhere after we open it still
            // runs the finally and closes it. (Closing it when the open never arrived is a harmless
            // no-op.)
            try
            {
                var props = BookProcessor.MakeUpdateBookProgressProps();
                dynamic props1 = props;
                props1.which = kProgressDialogId;
                // Intentionally NOT localized, like the add-book/update-book toasts: this is an
                // operator-facing message shown only while another program (BloomBridge, or a
                // person's AI) has Bloom process a book.
                props1.message = "Bloom is finishing a book for another program. Please wait…";
                socketServer.SendBundle(kProgressContext, "open-progress", props);
                return work(
                    new WebProgressAdapter(new WebSocketProgress(socketServer, kProgressContext))
                );
            }
            finally
            {
                socketServer.SendBundle(kProgressContext, "close-progress", new DynamicJson());
            }
        }

        /// <summary>
        /// Run <paramref name="action"/> on the UI thread and wait for it to finish. The process-book
        /// job runs on a background thread (see the Task.Run in HandleProcessBook) so the heavy
        /// BookProcessor.ProcessBook() work doesn't freeze the UI, but the surrounding reconciliation
        /// of live editor/collection state (ReloadCurrentBookDiscardingEdits / ReloadEditableCollection
        /// / UpdateThumbnailAsync) touches WinForms and so must happen on the UI thread. We use the
        /// synchronous Invoke (not BeginInvoke) so the refresh has completed before we report the job
        /// "done" and so its ordering relative to the rest of the job is preserved.
        /// </summary>
        private void InvokeOnUiThread(Action action)
        {
            var shell = Shell.GetShellOrNull();
            if (shell == null || shell.IsDisposed)
                throw new InvalidOperationException(
                    "external/process-book: cannot refresh the UI because Bloom's main window is gone."
                );
            if (shell.InvokeRequired)
                shell.Invoke(action);
            else
                action();
        }

        /// <summary>
        /// Report the state of the most recent process-book job. The client polls this (with short,
        /// independent requests) until State is a terminal "done"/"failed", rather than waiting on one
        /// long-held process-book response. An optional jobId query param scopes the answer to a
        /// specific job: if it doesn't match the current job we report "unknown" so a stale poll can't
        /// misread a newer job's result.
        /// </summary>
        private void HandleProcessBookStatus(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }

            var jobId = request.GetParamOrNull("jobId");
            lock (_processBookJobLock)
            {
                if (
                    _processBookJob == null
                    || (!string.IsNullOrEmpty(jobId) && _processBookJob.JobId != jobId)
                )
                {
                    request.ReplyWithJson(new { state = "unknown" });
                    return;
                }
                var result = _processBookJob.Result;
                request.ReplyWithJson(
                    new
                    {
                        jobId = _processBookJob.JobId,
                        state = _processBookJob.State,
                        processed = result.Processed,
                        bookFolderPath = result.BookFolderPath,
                        htmPath = result.HtmPath,
                        error = _processBookJob.Error,
                        failedPage = _processBookJob.FailedPage,
                        bookErrors = result.BookErrors,
                        pagesWhereTextDoesNotFit = PageTextFit.WhereTextDoesNotFit(
                            result.TextFitProblems
                        ),
                        pagesNotChecked = PageTextFit.NotChecked(result.TextFitProblems),
                    }
                );
            }
        }

        /// <summary>
        /// Process a book given the path to its folder, which need NOT be a member of the open
        /// collection. The book is processed in place (the fixed-up .htm is written back to the same
        /// folder) using the running project's CollectionSettings (xmatter/branding/languages), and
        /// nothing is added to the open collection. This is what BloomBridge uses, so its staging
        /// books no longer have to be copied into the collection just to be processed.
        /// </summary>
        private ProcessBookResult ProcessBookByPath(
            string folderPath,
            bool fitImageTextSplits,
            IProgress progress
        )
        {
            if (
                !System.IO.Directory.Exists(folderPath)
                || !SIL.IO.RobustFile.Exists(System.IO.Path.Combine(folderPath, "meta.json"))
            )
            {
                throw new ApplicationException(
                    "external/process-book could not find a book folder (with meta.json) at "
                        + folderPath
                );
            }

            // Normally the path points at an off-screen staging folder that is NOT the selected book,
            // so there's no live editor state to reconcile. But a caller could hand us the folder of the
            // book currently open in the Edit tab; capture that now (before processing, which may rename
            // the folder) so we can reload the editor afterward and not let it clobber what we wrote.
            // isInEditableCollection:true + AlwaysEditSaveContext makes Book.IsSaveable true
            // (Book.IsSaveable => IsInEditableCollection && BookInfo.IsSaveable), matching the semantics
            // of the old flow where the book was first copied into the editable collection.
            // Whether we're about to reprocess the book currently open in the editor. Read the
            // _collectionModel/_bookSelection state on the UI thread that owns it; this job otherwise
            // runs on a background thread (only the heavy BookProcessor.ProcessBook() call below runs
            // off the UI thread).
            var processingSelectedBook = false;
            InvokeOnUiThread(() =>
            {
                var selectedBeforeProcessing = _collectionModel.GetSelectedBookOrNull();
                processingSelectedBook =
                    selectedBeforeProcessing != null
                    && AreSameFolder(selectedBeforeProcessing.FolderPath, folderPath);
            });

            var bookInfo = new BookInfo(folderPath, true, new AlwaysEditSaveContext());
            var result = ProcessFreshBook(bookInfo, fitImageTextSplits, progress);

            // If the folder we just rewrote is the book currently open in the Edit tab, the live
            // EditingModel still holds the pre-processed in-memory DOM; the next time the user leaves the
            // Edit tab, OnTabAboutToChange would Save() it and silently overwrite what we just wrote.
            // Discard those in-memory edits and reload from disk, then refresh the collection's view of
            // it. This mirrors ProcessBookById. It only reconciles in-memory UI state, so a failure
            // here is logged but does NOT turn the job into a failure (the disk output is already correct).
            if (processingSelectedBook)
            {
                try
                {
                    // These reconcile live editor/collection state and touch WinForms, so they must
                    // run on the UI thread even though this job runs on a background thread.
                    InvokeOnUiThread(() =>
                    {
                        _editingModel.ReloadCurrentBookDiscardingEdits();
                        _collectionModel.ReloadEditableCollection();
                    });
                }
                catch (Exception e)
                {
                    Logger.WriteError(
                        "external/process-book: book at "
                            + folderPath
                            + " was processed and saved, but the in-memory UI refresh afterward failed",
                        e
                    );
                }
            }

            return result;
        }

        /// <summary>
        /// Read a book from disk, process it, and say what happened.
        /// </summary>
        private ProcessBookResult ProcessFreshBook(
            BookInfo bookInfo,
            bool fitImageTextSplits,
            IProgress progress
        )
        {
            // Reading a book has BloomServer look for files in that book's folder from then on. When we
            // finish, have it look again in the folder of the book that the user has open.
            using var _ = BloomFileLocator.OverrideForScope(
                BloomFileLocator.sTheMostRecentBloomFileLocator
            );
            var book = _bookServer.GetBookFromBookInfo(bookInfo);
            var textFitProblems = new List<PageTextFit>();
            var pageCount = BookProcessor.ProcessBook(
                book,
                fitImageTextSplits,
                progress,
                textFitProblems
            );
            return new ProcessBookResult
            {
                Processed = pageCount,
                // Saving may have renamed the folder to match the book's title, so report the final
                // location the client should read its output from.
                BookFolderPath = book.FolderPath,
                HtmPath = book.GetPathHtmlFile(),
                // ProcessBook processes no pages when the book has errors, and does not throw.
                BookErrors = pageCount == 0 ? book.CheckForErrors() : null,
                TextFitProblems = textFitProblems,
            };
        }

        /// <summary>
        /// True if the two paths refer to the same folder on disk (normalized, trailing separators and
        /// case ignored — Windows file systems are case-insensitive). Used to tell whether a path-based
        /// process-book is targeting the book currently open in the Edit tab.
        /// </summary>
        internal static bool AreSameFolder(string a, string b)
        {
            if (string.IsNullOrEmpty(a) || string.IsNullOrEmpty(b))
                return false;
            return string.Equals(
                System
                    .IO.Path.GetFullPath(a)
                    .TrimEnd(
                        System.IO.Path.DirectorySeparatorChar,
                        System.IO.Path.AltDirectorySeparatorChar
                    ),
                System
                    .IO.Path.GetFullPath(b)
                    .TrimEnd(
                        System.IO.Path.DirectorySeparatorChar,
                        System.IO.Path.AltDirectorySeparatorChar
                    ),
                StringComparison.OrdinalIgnoreCase
            );
        }

        /// <summary>
        /// Legacy flow: process a book that is a member of the open editable collection, found by its
        /// bookInstanceId.
        /// </summary>
        private ProcessBookResult ProcessBookById(
            string id,
            bool fitImageTextSplits,
            IProgress progress
        )
        {
            // Look up the book's BookInfo in the editable collection. Read _collectionModel's collection
            // state on the UI thread that owns it; this job otherwise runs on a background thread (only the
            // heavy BookProcessor.ProcessBook() call below runs off the UI thread).
            string collectionPath = null;
            BookInfo bookInfo = null;
            InvokeOnUiThread(() =>
            {
                collectionPath = _collectionModel.TheOneEditableCollection.PathToDirectory;
                bookInfo = _collectionModel.BookInfoFromCollectionAndId(collectionPath, id);
            });
            if (bookInfo == null)
            {
                // The book may have just been written to disk and our in-memory collection cache
                // doesn't know about it yet. Rescan from disk and look again before giving up.
                // ReloadEditableCollection touches WinForms state, so (along with the re-lookup that
                // depends on the reloaded collection) it must run on the UI thread even though this
                // job runs on a background thread.
                InvokeOnUiThread(() =>
                {
                    _collectionModel.ReloadEditableCollection();
                    bookInfo = _collectionModel.BookInfoFromCollectionAndId(collectionPath, id);
                });
            }
            if (bookInfo == null)
            {
                throw new ApplicationException(
                    "external/process-book could not find a book with id " + id
                );
            }

            // Process a fresh Book read from disk rather than any in-memory selection, so we
            // don't disturb the state of the currently-selected book object.
            var result = ProcessFreshBook(bookInfo, fitImageTextSplits, progress);

            // The book is now processed and saved on disk: the operation the caller asked for has
            // succeeded. Everything below only reconciles in-memory UI state, so wrap it so a refresh
            // failure is logged but does NOT fail the job — otherwise we'd report failure for a book
            // whose output is already correct on disk, and the caller would discard it.
            try
            {
                // If we just rewrote the book that is currently selected, the in-memory selection now
                // disagrees with disk (we processed a separate Book instance). Discard the stale in-memory
                // copy and reload it from disk so a later trip through the Edit tab can't clobber what we
                // just wrote, then refresh the collection's view of it (list metadata + thumbnail). This
                // mirrors how external/update-book handles re-import of the selected book.
                // All of this reconciles live editor/collection state and touches WinForms, so it must
                // run on the UI thread even though this job runs on a background thread.
                InvokeOnUiThread(() =>
                {
                    var selected = _collectionModel.GetSelectedBookOrNull();
                    if (selected != null && selected.ID == id)
                    {
                        _editingModel.ReloadCurrentBookDiscardingEdits();
                        _collectionModel.ReloadEditableCollection();
                        var refreshedInfo = _collectionModel.BookInfoFromCollectionAndId(
                            collectionPath,
                            id
                        );
                        if (refreshedInfo != null)
                            _collectionModel.UpdateThumbnailAsync(
                                _collectionModel.GetBookFromBookInfo(refreshedInfo)
                            );
                    }
                });
            }
            catch (Exception e)
            {
                Logger.WriteError(
                    "external/process-book: book "
                        + id
                        + " was processed and saved, but the in-memory UI refresh afterward failed",
                    e
                );
            }

            return result;
        }

        private void HandleAddBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/add-book only supports POST");
                return;
            }

            string folderPath = null;
            try
            {
                // Parse with Newtonsoft rather than Bloom's DynamicJson because the body contains a
                // Windows path, and DynamicJson's JSON->XML conversion chokes on the backslashes.
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                folderPath = (string)data["path"];
                if (string.IsNullOrEmpty(folderPath))
                {
                    request.Failed("external/add-book requires a book 'path'");
                    return;
                }

                // Adding a book reloads the collection and changes the current selection, which would
                // discard the user's unsaved edits if they were mid-edit. Only do it from the Collection
                // tab, matching external/select-book.
                if (_tabSelection.ActiveTab != WorkspaceTab.collection)
                {
                    request.Failed(
                        "external/add-book is only allowed while the Collection tab is active"
                    );
                    return;
                }

                if (RefuseIfTeamCollection(request, "external/add-book"))
                    return;

                var newBook = _collectionModel.AddBookFromFolder(folderPath);
                if (newBook == null)
                {
                    request.Failed(
                        "external/add-book copied the book but could not locate it in the collection afterward"
                    );
                    return;
                }

                // Intentionally NOT localized: operator-facing notification driven by an external tool.
                var timestamp = DateTime.Now.ToString("h:mm:ss tt");
                ToastService.ShowToast(
                    text: $"Added book \"{newBook.Title}\" ({timestamp})",
                    durationSeconds: 180
                );

                // Report the new book's id and final on-disk location so the caller can target it later.
                request.ReplyWithJson(
                    new
                    {
                        id = newBook.ID,
                        bookFolderPath = newBook.FolderPath,
                        htmPath = newBook.GetPathHtmlFile(),
                    }
                );
            }
            catch (Exception e)
            {
                Logger.WriteError("external/add-book failed for path " + folderPath, e);
                request.Failed("external/add-book failed: " + e.Message);
            }
        }

        private void HandleSelectBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the other external endpoints do).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/select-book only supports POST");
                return;
            }

            string id = null;
            try
            {
                // Parse with Newtonsoft rather than Bloom's DynamicJson for consistency with updateBook
                // (DynamicJson's JSON->XML conversion can choke on Windows paths and other content).
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                id = (string)data["id"];
                if (string.IsNullOrEmpty(id))
                {
                    request.Failed("external/select-book requires a book 'id'");
                    return;
                }

                // Only change the selection when the Collection tab is active. If the user is editing
                // or publishing, quietly ignore the request rather than discard their work or disrupt
                // their current tab. We still report success so the caller isn't treated as an error.
                if (_tabSelection.ActiveTab != WorkspaceTab.collection)
                {
                    Logger.WriteEvent(
                        "external/select-book ignored for book id "
                            + id
                            + " because the Collection tab is not active (ActiveTab="
                            + _tabSelection.ActiveTab
                            + ")"
                    );
                    request.PostSucceeded();
                    return;
                }

                var editableCollection = _collectionModel.TheOneEditableCollection;
                var collectionPath = editableCollection.PathToDirectory;
                var bookInfo = _collectionModel.BookInfoFromCollectionAndId(collectionPath, id);
                if (bookInfo == null)
                {
                    request.Failed("external/select-book could not find a book with id " + id);
                    return;
                }

                _collectionModel.SelectBook(_collectionModel.GetBookFromBookInfo(bookInfo));

                request.PostSucceeded();
            }
            catch (Exception e)
            {
                Logger.WriteError("external/select-book failed for book id " + id, e);
                request.Failed("external/select-book failed: " + e.Message);
            }
        }

        // bloom.mjs looks for the first words.
        private const string kTakenBackMessage =
            "The person took this book back while you were working on it, and may have changed it since. Bloom did not read it again, and it will save its own copy over your change. Ask the person whether you should go on with this book. If they say yes, lock it again, look at the book as it is then, and make your change again.";

        /// <summary>
        /// Have Bloom show the present state on the disk of some books in the open collection. Call it on
        /// the UI thread.
        /// </summary>
        /// <param name="keepPlace">whether to go back to the page that is open in the Edit tab, if it is of
        /// one of these books</param>
        internal void ReadBooksAgain(IReadOnlyCollection<string> ids, bool keepPlace)
        {
            string pageToReturnTo = null;
            // Look at the selected book even if the collection does not know the book: when the
            // folder of the selected book has been renamed, the collection may have lost it.
            var selected = _collectionModel.GetSelectedBookOrNull();
            if (selected != null && ids.Contains(selected.ID))
            {
                // It's the book currently open in the Edit tab. Discard any unsaved edits to it
                // and reload it from disk. We do NOT touch the editor for any other book, so a
                // user editing an unrelated book never loses work.
                // When the Edit tab is live, this leaves it for the Collection tab.
                if (keepPlace && _tabSelection.ActiveTab == WorkspaceTab.edit)
                    pageToReturnTo = _editingModel.CurrentPage?.Id;
                _editingModel.ReloadCurrentBookDiscardingEdits();
            }
            // Re-read the collection so the list (titles, sort order) reflects the new content, and
            // a new book shows up in it.
            _collectionModel.ReloadEditableCollection();
            // To make a thumbnail means to read the book, which would take too long for hundreds of
            // books. So of several, only the one that the person is looking at gets a new one.
            var needsThumbnail = ids.Count == 1 ? ids.Single() : selected?.ID;
            var bookInfo = ids.Contains(needsThumbnail)
                ? _collectionModel.BookInfoFromCollectionAndId(
                    _collectionModel.TheOneEditableCollection.PathToDirectory,
                    needsThumbnail
                )
                : null;
            // GetBookFromBookInfo returns the current selection (already reloaded above) when this
            // is the selected book, otherwise a fresh Book read from disk; either way the thumbnail
            // reflects the new content.
            if (bookInfo != null)
                _collectionModel.UpdateThumbnailAsync(
                    _collectionModel.GetBookFromBookInfo(bookInfo)
                );

            if (pageToReturnTo != null)
                _editingModel.ReturnToPageAfterReload(pageToReturnTo);
        }

        private void HandleUpdateBook(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Options)
            {
                // Allow a CORS preflight request to succeed (as the login endpoint does).
                request.PostSucceeded();
                return;
            }
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("external/update-book only supports POST");
                return;
            }

            string id = null;
            try
            {
                // Note: we parse with Newtonsoft rather than Bloom's DynamicJson because the body
                // typically contains a Windows folderPath, and DynamicJson's JSON->XML conversion
                // throws on the backslashes in such paths.
                var data = Newtonsoft.Json.Linq.JObject.Parse(request.RequiredPostJson());
                id = (string)data["id"];
                if (string.IsNullOrEmpty(id))
                {
                    request.Failed("external/update-book requires a book 'id'");
                    return;
                }

                if (RefuseIfTeamCollection(request, "external/update-book"))
                    return;

                var keepPlace = (bool?)data["keepPlace"] ?? false;
                var editableCollection = _collectionModel.TheOneEditableCollection;
                var collectionPath = editableCollection.PathToDirectory;
                var added =
                    _collectionModel.BookInfoFromCollectionAndId(collectionPath, id) == null;

                // Only an AI asks for keepPlace. BloomBridge means to replace the book.
                if (keepPlace && _bookLocks.WasTakenBack(id))
                {
                    request.Failed(kTakenBackMessage);
                    return;
                }
                // Before we read the book, because a locked book is not brought up to date.
                _bookLocks.ReleaseToReadAgain(id);
                ReadBooksAgain(new[] { id }, keepPlace);
                var bookInfo = _collectionModel.BookInfoFromCollectionAndId(collectionPath, id);

                if (bookInfo == null)
                {
                    // Even after reloading the collection we cannot find a book with this id on disk.
                    // The update did not land, so report failure rather than a false-positive
                    // "Added/Updated" notification that would hide the real problem from the caller.
                    request.Failed("external/update-book could not find a book with id " + id);
                    return;
                }

                string title = bookInfo.Title ?? bookInfo.QuickTitleUserDisplay ?? "";
                if (keepPlace)
                {
                    request.PostSucceeded();
                    return;
                }

                // Intentionally NOT localized: this is a developer/operator-facing notification driven by
                // an external automation tool. We include a timestamp and keep the toast up for a few
                // minutes so the user can see, after the fact, that (and when) an external update landed.
                var timestamp = DateTime.Now.ToString("h:mm:ss tt");
                var verb = added ? "Added" : "Updated";
                var message = $"{verb} book \"{title}\" ({timestamp})";
                ToastService.ShowToast(text: message, durationSeconds: 180);

                request.PostSucceeded();
            }
            catch (Exception e)
            {
                Logger.WriteError("external/update-book failed for book id " + id, e);
                request.Failed("external/update-book failed: " + e.Message);
            }
        }
    }
}
