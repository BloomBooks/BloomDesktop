using System;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.FreezeDoctor;
using Bloom.Publish.Video;
using Bloom.web;
using Bloom.web.controllers;
using Bloom.Workspace;
using SIL.Progress;
using SIL.Reporting;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// Lets another program have Bloom process a book (external/process-book), and says when Bloom may
    /// not do that.
    /// </summary>
    public class ProcessBookApi
    {
        private readonly ExternalApi _externalApi;
        private readonly CollectionModel _collectionModel;
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly BookServer _bookServer;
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
        //
        // An "apply" of external/ai-images (see AiImagesApi) sets and clears it in the same way.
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
        }

        // Called by autofac, which creates the one instance and registers it with the server.
        public ProcessBookApi(
            ExternalApi externalApi,
            CollectionModel collectionModel,
            WorkspaceTabSelection tabSelection,
            BookServer bookServer,
            BookLocks bookLocks
        )
        {
            _externalApi = externalApi;
            _collectionModel = collectionModel;
            _tabSelection = tabSelection;
            _bookServer = bookServer;
            _bookLocks = bookLocks;
        }

        /// <summary>Register the endpoints.</summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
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

                var whyNot =
                    WhyNotProcessLockedBook(_bookLocks, folderPath, id, (string)data["chat"])
                    ?? WhyNotProcessBookNow(folderPath, id);
                if (whyNot != null)
                {
                    request.Failed(whyNot);
                    return;
                }

                if (_externalApi.RefuseIfTeamCollection(request, "external/process-book"))
                    return;
                if (
                    !string.IsNullOrEmpty(folderPath)
                    && CollectionChooserApi.IsBookInTeamCollection(folderPath)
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
        /// Why process-book must not process this book, if another AI than the caller's has it locked, or null. That AI may
        /// have written half of its change. The caller has us read the book again afterwards, which would end the lock.
        /// </summary>
        /// <param name="chatId">see BookLock</param>
        internal static string WhyNotProcessLockedBook(
            BookLocks bookLocks,
            string folderPath,
            string id,
            string chatId
        )
        {
            // By the folder, because a copy of a locked book can have the same id.
            if (!string.IsNullOrEmpty(folderPath))
                id = bookLocks.All.FirstOrDefault(l => AreSameFolder(l.FolderPath, folderPath))?.Id;
            return id != null && bookLocks.IsLockedByAnother(id, null, chatId)
                ? "Another AI is changing this book at this moment. Leave it alone, and tell the person."
                : null;
        }

        /// <summary>
        /// Why process-book must not process this book now, in words that an AI can pass on to the
        /// person, or null if it may. Call this on the UI thread. See the other WhyNotProcessBookNow.
        /// </summary>
        internal string WhyNotProcessBookNow(string folderPath, string id)
        {
            var selected = _collectionModel.GetSelectedBookOrNull();
            var isSelectedBook =
                selected != null
                && (
                    string.IsNullOrEmpty(folderPath)
                        ? selected.ID == id
                        : AreSameFolder(selected.FolderPath, folderPath)
                );
            return WhyNotProcessBookNow(
                _tabSelection.ActiveTab,
                isSelectedBook,
                OtherWork,
                Shell.GetShellOrNull()?.NavigationLocked == true
                    || BookProcessor.IsPageLayoutUpdateUnderway(selected)
            );
        }

        /// <summary>Whether we are changing the files of some book for another program.</summary>
        internal bool IsFinishingABook
        {
            get => _processBookInProgress;
            set => _processBookInProgress = value;
        }

        /// <summary>
        /// What Bloom is publishing, uploading or downloading (e.g. "making an ePUB"), or null if nothing.
        /// </summary>
        /// <remarks>Recording a video is not a LongOperation (see RecordVideoWindow).</remarks>
        internal static string OtherWork
        {
            get
            {
                var activity = FreezeDoctorSupport.StatedActivity;
                return
                    FreezeDoctorSupport.LongOperationDepth > 0
                    || activity == RecordVideoWindow.RecordingActivity
                    ? activity
                    : null;
            }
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
                    + "But if you have already changed the book's files, Bloom would save its older copy over your changes when the person leaves the Edit tab. "
                    + "If you locked the book (external/lock-book) before you changed it, use external/update-book now. If you did not, lock it first, make your changes again in the files as they are then, and use external/update-book.";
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
        internal static T BehindProgressDialog<T>(Func<IProgress, T> work)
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
        ///
        /// UiThread.Current outlives Bloom's main window, and runs the action on the calling thread
        /// once Bloom's message loop has ended. So when the action's turn comes, this throws instead
        /// of running it if the collection has closed or if the main window is gone.
        /// </summary>
        /// <param name="projectClosings">BloomApiHandler.ProjectClosingCount from when the caller began
        /// its work, for work that must not go on in a collection that opened since. If null, only a
        /// collection that closes after this call counts.</param>
        /// <exception cref="InvalidOperationException">The collection has closed, or the main window is
        /// gone.</exception>
        internal static void InvokeOnUiThread(Action action, int? projectClosings = null)
        {
            BloomApiHandler.InvokeUnlessCollectionClosedSince(
                projectClosings ?? BloomApiHandler.ProjectClosingCount,
                () =>
                {
                    var shell = Shell.GetShellOrNull();
                    if (shell == null || shell.IsDisposed)
                        throw new InvalidOperationException(
                            "Bloom did not finish this, because its main window is gone."
                        );
                    action();
                }
            );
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
                        bookErrors = result.BookErrors,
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
            string idIfSelected = null;
            InvokeOnUiThread(() =>
            {
                var selectedBeforeProcessing = _collectionModel.GetSelectedBookOrNull();
                if (AreSameFolder(selectedBeforeProcessing?.FolderPath, folderPath))
                    idIfSelected = selectedBeforeProcessing.ID;
            });

            var bookInfo = new BookInfo(folderPath, true, new AlwaysEditSaveContext());
            var result = ProcessFreshBook(bookInfo, fitImageTextSplits, progress);

            // If the folder we just rewrote is the book currently open in the Edit tab, the live
            // EditingModel still holds the pre-processed in-memory DOM; the next time the user leaves the
            // Edit tab, OnTabAboutToChange would Save() it and silently overwrite what we just wrote.
            // Discard those in-memory edits and reload from disk, then refresh the collection's view of
            // it. This mirrors ProcessBookById. It only reconciles in-memory UI state, so a failure
            // here is logged but does NOT turn the job into a failure (the disk output is already correct).
            if (idIfSelected != null)
            {
                try
                {
                    // These reconcile live editor/collection state and touch WinForms, so they must
                    // run on the UI thread even though this job runs on a background thread.
                    InvokeOnUiThread(() =>
                        _externalApi.ReadBookAgain(idIfSelected, keepPlace: false)
                    );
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
            var pageCount = BookProcessor.ProcessBook(book, fitImageTextSplits, progress);
            return new ProcessBookResult
            {
                Processed = pageCount,
                // Saving may have renamed the folder to match the book's title, so report the final
                // location the client should read its output from.
                BookFolderPath = book.FolderPath,
                HtmPath = book.GetPathHtmlFile(),
                // ProcessBook processes no pages when the book has errors, and does not throw.
                BookErrors = pageCount == 0 ? book.CheckForErrors() : null,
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

            // The collection's BookInfo refuses to save a locked book, but the AI that locked it may have
            // us process it, as it may by path.
            if (_bookLocks.IsLocked(id))
                bookInfo = new BookInfo(bookInfo.FolderPath, true, new AlwaysEditSaveContext());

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
                    if (_collectionModel.GetSelectedBookOrNull()?.ID == id)
                        _externalApi.ReadBookAgain(id, keepPlace: false);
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
    }
}
