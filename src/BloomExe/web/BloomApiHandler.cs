// Copyright (c) 2018 SIL International
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
//
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Utils;

namespace Bloom.Api
{
    /// <summary>
    /// This class handles the API (non-file) requests to the Bloom localhost HTTP server.
    /// Most of the API requests are handled by separate classes that register API calls
    /// with this class.  There are a couple of older API requests that are handled directly
    /// in this class's ProcessRequestAsync method (i18n/ and directoryWatcher/).
    ///
    /// This class also handles thread synchronization for those API requests that need it.
    /// </summary>
    public class BloomApiHandler
    {
        // This one can really be used as a dictionary, because the keys match exactly, not just as a prefix.
        private Dictionary<string, BaseEndpointRegistration> _exactEndpointRegistrations =
            new Dictionary<string, BaseEndpointRegistration>();

        private readonly object _endpointRegistrationsLock = new object();

        // Endpoints that are registered by the application container rather than the project context
        // and so should not get cleared when we switch project context
        private HashSet<string> _applicationLevelRegistrationKeys = new HashSet<string>();

        // Special lock for making thumbnails. See discussion at the one point of usage.
        private readonly SemaphoreSlim ThumbnailsAndPreviewsSyncObj = new SemaphoreSlim(1, 1);

        // We use two different locks to synchronize access to API requests.
        // This allows certain methods to run concurrently.
        private readonly SemaphoreSlim I18NLock = new SemaphoreSlim(1, 1); // used to synchronize access to I18N methods
        private readonly SemaphoreSlim SyncObj = new SemaphoreSlim(1, 1); // used to synchronize access to various other methods
        private readonly BookSelection _bookSelection;

        public CollectionSettings CurrentCollectionSettings { get; private set; }

        public BloomApiHandler(BookSelection bookSelection)
        {
            _bookSelection = bookSelection;
        }

        /// <summary>
        /// Only used in BloomServer.SetCollectionSettingsDuringInitialization. See comment there.
        /// </summary>
        /// <param name="collectionSettings"></param>
        public void SetCollectionSettingsDuringInitialization(CollectionSettings collectionSettings)
        {
            CurrentCollectionSettings = collectionSettings;
        }

        /// <summary>
        /// Run <paramref name="action"/> on the UI thread's next idle turn, after the current API
        /// request has returned and released the global API sync lock, instead of right now.
        /// </summary>
        /// <remarks>
        /// A handler registered to run on the UI thread may hold the sync lock. Work that needs
        /// the UI thread and makes its own sync-locked API calls must not run inside it:
        /// BookProcessor.ProcessBook, for one, drives off-screen editing pages that call the API as
        /// they load (image sizing, language tips, etc.), and those calls would block behind the
        /// handler. Deferring with BeginInvoke lets the handler return and release the lock first.
        /// The same goes for an action that starts from another thread, such as a progress dialog
        /// reporting itself closed, and has to touch the UI. When there is no UI thread (e.g.
        /// under test) the action runs inline.
        /// If the collection closes between this call and the moment the queued action comes up,
        /// the action does not run: it would work on a project that has been disposed.
        /// </remarks>
        public static void RunOffTheApiLock(Action action)
        {
            var projectClosings = ProjectClosingCount;
            UiThread.Current.BeginInvoke(() =>
            {
                if (CollectionClosedSince(projectClosings))
                {
                    SIL.Reporting.Logger.WriteEvent(
                        "RunOffTheApiLock skipped an action because the collection closed before it could run"
                    );
                    return;
                }
                action();
            });
        }

        /// <summary>
        /// Run <paramref name="action"/> on the UI thread and wait for it to finish, unless a
        /// collection has closed since <paramref name="projectClosings"/> was read from
        /// <see cref="ProjectClosingCount"/>. In that case the action does not run, because it would
        /// work on a project that has been disposed, and this method throws. The count is compared
        /// when the action's turn comes, so a collection that closes while the caller waits for the
        /// UI thread counts too. An exception that the action throws reaches the caller.
        /// </summary>
        /// <exception cref="InvalidOperationException">A collection has closed since.</exception>
        internal static void InvokeUnlessCollectionClosedSince(int projectClosings, Action action)
        {
            UiThread.Current.Invoke(() =>
            {
                if (CollectionClosedSince(projectClosings))
                    throw new InvalidOperationException(
                        "Bloom did not finish this, because the collection was closed."
                    );
                action();
            });
        }

        // How many times the project-level handlers have been cleared, that is, how many times a
        // collection has closed. Shared by all instances: the closing that matters is the one of
        // the project that the queued work belongs to, whichever handler cleared it. It lives here
        // because it has to change under the same lock as the handler table, so that an endpoint
        // lookup never pairs an old project's handler with the new count.
        private static int s_projectClosings;

        /// <summary>
        /// How many times a collection has closed (project-level handlers cleared) since Bloom
        /// started. Work queued for the UI thread records it when it is accepted and compares it
        /// when it comes up, so that work belonging to a collection that has closed since is
        /// dropped rather than run against a disposed project.
        /// </summary>
        internal static int ProjectClosingCount => Volatile.Read(ref s_projectClosings);

        /// <summary>
        /// True if a collection has closed since <paramref name="closings"/> was read from
        /// <see cref="ProjectClosingCount"/>.
        /// </summary>
        internal static bool CollectionClosedSince(int closings) => closings != ProjectClosingCount;

        /// <summary>
        /// Mark all already-registered handlers as application-level handlers.
        /// </summary>
        public void RecordApplicationLevelHandlers()
        {
            lock (_endpointRegistrationsLock)
            {
                _applicationLevelRegistrationKeys = new HashSet<string>(
                    _exactEndpointRegistrations.Keys
                );
            }
        }

        /// <summary>
        /// True if any handler registered by a project context is still registered. Used to check that
        /// a project that failed to open really did take its handlers with it: if it did not, the next
        /// project re-registers the same patterns and RegisterEndpointHandler throws. See BL-16678.
        /// </summary>
        internal bool HasProjectLevelHandlers
        {
            get
            {
                lock (_endpointRegistrationsLock)
                {
                    return _exactEndpointRegistrations.Keys.Any(key =>
                        !_applicationLevelRegistrationKeys.Contains(key)
                    );
                }
            }
        }

        /// <summary>
        /// The names of the endpoints now registered whose names start with <paramref name="prefix"/>
        /// (lower case, e.g. "external/"), sorted.
        /// </summary>
        internal string[] GetRegisteredEndpoints(string prefix)
        {
            lock (_endpointRegistrationsLock)
            {
                return _exactEndpointRegistrations
                    .Keys.Where(key => key.StartsWith(prefix, StringComparison.Ordinal))
                    .OrderBy(key => key, StringComparer.Ordinal)
                    .ToArray();
            }
        }

        /// <summary>
        /// Clear all handlers that were not marked as application level handlers
        /// </summary>
        public void ClearProjectLevelHandlers()
        {
            lock (_endpointRegistrationsLock)
            {
                foreach (var key in _exactEndpointRegistrations.Keys.ToList())
                {
                    if (!_applicationLevelRegistrationKeys.Contains(key))
                    {
                        _exactEndpointRegistrations.Remove(key);
                    }
                }
                Interlocked.Increment(ref s_projectClosings);
            }
        }

        /// <summary>
        /// Clear every handler, application-level ones included. Counts as a collection closing
        /// (see <see cref="ProjectClosingCount"/>).
        /// </summary>
        public void ClearEndpointHandlers()
        {
            lock (_endpointRegistrationsLock)
            {
                _exactEndpointRegistrations.Clear();
                Interlocked.Increment(ref s_projectClosings);
            }
        }

        /// <summary>
        /// Register some code that should be executed when a client (i.e. javascript) does an HTTP api call
        /// with a particular bloom/api URL.
        /// </summary>
        /// <param name="pattern">Simple string identifying the API that this can handle.
        /// This must match what comes after the "...bloom/api/" of the URL(not counting any params, i.e., anything after the ?)</param>
        /// <param name="handler">The method to call</param>
        /// <param name="handleOnUiThread">If true, the current thread will suspend until the UI thread can be used to call the method.
        /// This deliberately no longer has a default. It's something that should be thought about.
        /// Making it true can kill performance if you don't need it (BL-3452), and complicates exception handling and problem reporting (BL-4679).
        /// There's also danger of deadlock if something in the UI thread is somehow waiting for this request to complete.
        /// But, beware of race conditions or anything that manipulates UI controls if you make it false.</param>
        /// <param name="requiresSync">True if the handler wants the server to ensure no other thread is doing an api
        /// call while this one is running. This is our default behavior, ensuring that no API request can interfere with any
        /// other in any unexpected way...essentially all Bloom's data is safe from race conditions arising from
        /// server threads manipulating things on background threads. However, it makes it impossible for a new
        /// api call to interrupt a previous one. For example, when one api call is creating an epub preview
        /// and we get a new one saying we need to abort that (because one of the property buttons has changed),
        /// the epub that is being generated is obsolete and we want the new api call to go ahead so it can set a flag
        /// to abort the one in progress. To avoid race conditions, api calls that set requiresSync false should be kept small
        /// and simple and be very careful about touching objects that other API calls might interact with.</param>
        /// <remarks>This method name was previously used for the method now called RegisterEndpointLegacy,
        /// in which the pattern argument is regex-matched against the part of the URL between /bloom/api/ and the ?.
        /// That was very inefficient and should be used only where necessary. However, remember that this
        /// updated API can only be called if the pattern (prefixed by /bloom/api/) matches the entire localPath.</remarks>
        public EndpointRegistration RegisterEndpointHandler(
            string pattern,
            EndpointHandler handler,
            bool handleOnUiThread,
            bool requiresSync = true
        )
        {
            var registration = new EndpointRegistration()
            {
                Handler = handler,
                HandleOnUIThread = handleOnUiThread,
                RequiresSync = requiresSync,
                MeasurementLabel = pattern, // can be overridden... this is just a default
            };
            lock (_endpointRegistrationsLock)
            {
                _exactEndpointRegistrations.Add(
                    pattern.ToLowerInvariant().Trim(new char[] { '/' }),
                    registration
                );
            }
            return registration; // return it so the caller can say  RegisterEndpointHandler().Measurable();
        }

        public BaseEndpointRegistration RegisterAsyncEndpointHandler(
            string pattern,
            Func<ApiRequest, Task> handler,
            bool handleOnUiThread,
            bool requiresSync = true
        )
        {
            var registration = new AsyncEndpointRegistration()
            {
                Handler = handler,
                HandleOnUIThread = handleOnUiThread,
                RequiresSync = requiresSync,
                MeasurementLabel = pattern, // can be overridden... this is just a default
            };
            lock (_endpointRegistrationsLock)
            {
                _exactEndpointRegistrations.Add(
                    pattern.ToLowerInvariant().Trim(new char[] { '/' }),
                    registration
                );
            }
            return registration; // return it so the caller can say  RegisterEndpointHandler().Measurable();
        }

        /// <param name="pattern">in lower case, without slashes at the ends</param>
        internal BaseEndpointRegistration GetRegistrationForTests(string pattern)
        {
            lock (_endpointRegistrationsLock)
                return _exactEndpointRegistrations[pattern];
        }

        /// <summary>
        /// Handle simple boolean reads/writes where the 'pattern' is exactly equal to the localPath of the URI to be handled
        /// (after removing the initial /bloom/api/, which should be in the URI but not in the pattern here).
        /// </summary>
        public void RegisterBooleanEndpointHandler(
            string pattern,
            Func<ApiRequest, bool> readAction,
            Action<ApiRequest, bool> writeAction,
            bool handleOnUiThread,
            bool requiresSync = true
        )
        {
            RegisterEndpointHandler(
                pattern,
                request =>
                {
                    if (request.HttpMethod == HttpMethods.Get)
                    {
                        request.ReplyWithBoolean(readAction(request));
                    }
                    else // post
                    {
                        writeAction(request, request.RequiredPostBooleanAsJson());
                        request.PostSucceeded();
                    }
                },
                handleOnUiThread,
                requiresSync
            );
        }

        /// <summary>
        /// Same as RegisterEndpointHandler, but for Endpoints that may be called by other endpoint handlers which are synchronous.
        /// If so, sets RequiresSync to false (because it would deadlock if a synchronous handler spawned off another synchronous handler)
        /// The caller should make sure that this endpoint handler can operate correctly without exclusive access to the lock!
        /// </summary>
        /// <param name="pattern">Simple string to match APIs that this can handle.
        /// This must match what comes after the ".../api/" of the URL (before any ? params)</param>
        /// <param name="handler">The method to call</param>
        /// <param name="handleOnUiThread">If true, the current thread will suspend until the UI thread can be used to call the method.
        /// This deliberately no longer has a default. It's something that should be thought about.
        /// Making it true can kill performance if you don't need it (BL-3452), and complicates exception handling and problem reporting (BL-4679).
        /// There's also danger of deadlock if something in the UI thread is somehow waiting for this request to complete.
        /// But, beware of race conditions or anything that manipulates UI controls if you make it false.</param>
        public void RegisterEndpointHandlerUsedByOthers(
            string pattern,
            EndpointHandler handler,
            bool handleOnUiThread
        )
        {
            lock (_endpointRegistrationsLock)
            {
                _exactEndpointRegistrations[pattern.ToLowerInvariant().Trim(new char[] { '/' })] =
                    new EndpointRegistration()
                    {
                        Handler = handler,
                        HandleOnUIThread = handleOnUiThread,
                        RequiresSync = false,
                    };
            }
        }

        /// <summary>
        /// Handle enum reads/writes (pattern must be an exact match)
        /// </summary>
        public void RegisterEnumEndpointHandler<T>(
            string pattern,
            Func<ApiRequest, T> readAction,
            Action<ApiRequest, T> writeAction,
            bool handleOnUiThread,
            bool requiresSync = true
        )
        {
            Debug.Assert(
                typeof(T).IsEnum,
                "Type passed to RegisterEnumEndpointHandler is not an Enum."
            );
            RegisterEndpointHandler(
                pattern,
                request =>
                {
                    if (request.HttpMethod == HttpMethods.Get)
                    {
                        request.ReplyWithEnum(readAction(request));
                    }
                    else // post
                    {
                        if (writeAction == null)
                        {
                            throw new ApplicationException(
                                $"Endpoint {pattern} is read only but received a post"
                            );
                        }
                        writeAction(request, request.RequiredPostEnumAsJson<T>());
                        request.PostSucceeded();
                    }
                },
                handleOnUiThread,
                requiresSync
            );
        }

        public const string ApiPrefix = "api/";

        // Every path should return false or send a response.
        // Otherwise we can get a timeout error as the browser waits for a response.
        //
        // NOTE: this method gets called on different threads!
        public async Task<bool> ProcessRequestAsync(IRequestInfo info, string localPath)
        {
            UserCulture.CheckProcessCultureIsInvariant();
            var localPathLc = localPath.ToLowerInvariant();
            if (localPathLc.StartsWith(ApiPrefix, StringComparison.InvariantCulture))
            {
                var endpointPath = localPath
                    .Substring(3)
                    .ToLowerInvariant()
                    .Trim(new char[] { '/' });
                BaseEndpointRegistration epRegistration;
                int exactCount,
                    appLevelCount,
                    projectClosings;
                lock (_endpointRegistrationsLock)
                {
                    _exactEndpointRegistrations.TryGetValue(endpointPath, out epRegistration);
                    exactCount = _exactEndpointRegistrations.Count;
                    appLevelCount = _applicationLevelRegistrationKeys.Count;
                    // Read here, with the lookup, and not later: the request may now wait a long
                    // time for the API lock, and a collection that closes meanwhile must count as
                    // closing after the request was accepted.
                    projectClosings = ProjectClosingCount;
                }

                if (epRegistration != null)
                {
                    return await ProcessRequestAsync(
                        epRegistration,
                        info,
                        localPathLc,
                        projectClosings
                    );
                }
                if (exactCount <= appLevelCount)
                {
                    // There is some history (BL-15716) of a request...specifically api/edit/pageControls/cleanup... (now removed in BL-15934)
                    // being sent during shutdown or while restarting, and not being found.
                    // We hope to have made this unlikely or impossible, but just in case,
                    // handle such failures gracefully. We don't launch browsers before registering handlers,
                    // so if there are no project-level registrations, it's likely some sort of cleanup,
                    // and if we're lucky, it can be ignored. At least, that seems more helpful
                    // than reporting it as a missing file. In fact, if without these registrations,
                    // I don't think our normal error reporting will work properly. Seems best to just do nothing.
                    // This may at least allow the application to exit cleanly.
                    // We will log the problem in case that helps later diagnosis.
                    SIL.Reporting.Logger.WriteEvent(
                        $"BloomServer received API request {info.RawUrl} when no endpoints were registered"
                    );
                    info.WriteError(404, $"Server could not process {localPath}");
                    return true; // we sort of handled it.
                }
                if (ShouldReportMissingApiEndpoint(endpointPath))
                {
                    // otherwise it's a programmer error we want to know about.
                    ReportMissingApiEndpoint(info, localPath);
                }
                // If the user continues from there, we need to pretend to have handled
                // the request. Otherwise the caller will keep trying to handle it in
                // other ways.
                info.WriteError(404, "API endpoint not found");
                return true;
            }
            return false;
        }

        // Endpoints that programs other than Bloom call.
        internal const string kExternalPrefix = "external/";

        private static bool ShouldReportMissingApiEndpoint(string endpointPath)
        {
            // There are older books out in the wild in which the src for branding images included
            // this endpoint. We now handle getting branding images differently.
            // Note that this will eventually result in a 404. That's ok because
            // the docs in the wild have `onerror="this.style.display='none'"`,
            // so we don't get the missing image indicator in the preview. See BL-16300.
            if (endpointPath == "branding/image")
                return false;
            // An outside program may be guessing, or written for another version of Bloom, or early
            // (these endpoints exist only while a collection is open), so this is no bug in Bloom.
            return !endpointPath.StartsWith(kExternalPrefix, StringComparison.Ordinal);
        }

        private static void ReportMissingApiEndpoint(IRequestInfo info, string localPath)
        {
            // Not localized: a missing endpoint is a bug in Bloom, so this message is for the
            // developers who receive the problem report.
            var userMsg = "Cannot Find API Endpoint";
            var detailMsg = String.Format(
                "Server could not find an API endpoint for {0}. LocalPath was {1}. Method was {2}.{3}",
                info.RawUrl,
                localPath,
                info.HttpMethod,
                Environment.NewLine
            );
            NonFatalProblem.Report(ModalIf.Beta, PassiveIf.All, userMsg, detailMsg);
        }

        /// <summary>
        /// Handle a request whose endpoint has been found, noting it for the Freeze Doctor while it
        /// runs. <paramref name="projectClosings"/> is <see cref="ProjectClosingCount"/> as it was
        /// when the endpoint was looked up.
        /// </summary>
        private async Task<bool> ProcessRequestAsync(
            BaseEndpointRegistration endpointRegistration,
            IRequestInfo info,
            string localPathLc,
            int projectClosings
        )
        {
            if (endpointRegistration.OnlyForBloomsPages && !PagePass.IsFromBloomsPage(info))
            {
                info.WriteError(403, "Only Bloom's own pages may ask for this.");
                return true;
            }
            // Note this request while it runs, so that a Freeze Doctor report can say what Bloom was
            // actually doing when it stopped responding. Instrumented HERE rather than at the outer
            // dispatch because this is where the work — and the waiting on the sync locks in the method below —
            // actually happens, which is where a hung request sits. The tracker is deliberately incapable
            // of failing a request; see its class comment.
            using (var activity = FreezeDoctor.ApiActivityTracker.Begin(localPathLc))
            {
                return await ProcessRequestInnerAsync(
                    endpointRegistration,
                    info,
                    localPathLc,
                    activity,
                    projectClosings
                );
            }
        }

        /// <summary>
        /// Take whichever API lock the request needs, if any, and handle the request.
        /// <paramref name="projectClosings"/> goes to the request; see
        /// <see cref="ProjectClosingCount"/>.
        /// </summary>
        private async Task<bool> ProcessRequestInnerAsync(
            BaseEndpointRegistration endpointRegistration,
            IRequestInfo info,
            string localPathLc,
            FreezeDoctor.ApiActivityTracker.ApiActivityScope activity,
            int projectClosings
        )
        {
            if (endpointRegistration.RequiresSync)
            {
                // A single synchronization object won't do, because when processing a request to create a thumbnail or update a preview,
                // we have to load the HTML page the thumbnail is based on, or other HTML pages (like one used to figure what's
                // visible in a preview). If the page content somehow includes
                // an api request (api/branding/image is one example), that request will deadlock if the
                // api/pageTemplateThumbnail request already has the main lock.
                // Another case is the Bloom Reader preview, where the whole UI is rebuilt at the same time as the preview.
                // This leads to multiple api requests racing with the preview one, and it was possible for all
                // the server threads to be processing these and waiting for SyncObject while the updatePreview
                // request held the lock...and the request for the page that would free the lock was sitting in
                // the queue, waiting for a thread.
                // To the best of my knowledge, there's no shared data between the thumbnailing and preview processes and any
                // other api requests, so it seems safe to have one lock that prevents working on multiple
                // thumbnails/previews at the same time, and one that prevents working on other api requests at the same time.
                var syncOn = SyncObj;
                // Named as well as chosen, purely so a Freeze Doctor report can say WHICH lock a stuck
                // request is waiting on. Three requests waiting on the lock a fourth is holding is the
                // signature of an API deadlock, and it is invisible otherwise: the blocked-thread count
                // does not distinguish the locks, and Windows' wait-chain analysis cannot see a
                // SemaphoreSlim at all.
                var syncName = "the main API lock";
                if (
                    localPathLc.StartsWith(
                        "api/pagetemplatethumbnail",
                        StringComparison.InvariantCulture
                    )
                    || localPathLc == "api/publish/bloompub/thumbnail"
                    || localPathLc == "api/publish/bloompub/updatepreview"
                    || localPathLc == "api/publish/epub/updatepreview"
                )
                {
                    syncOn = ThumbnailsAndPreviewsSyncObj;
                    syncName = "the thumbnail/preview lock";
                }
                else if (localPathLc.StartsWith("api/i18n/", StringComparison.Ordinal))
                {
                    syncOn = I18NLock;
                    syncName = "the i18n lock";
                }

                // We report the thread as blocked around ACQUIRING the lock -- not around holding it, since
                // once we have it we are working rather than waiting.
                // SemaphoreSlim is used instead of Monitor so we can safely await while the lock is held.
                // See BL-15586.
                bool lockAcquired = false;
                try
                {
                    // Try to acquire lock
                    activity.NoteWaitingForLock(syncName);
                    using (BloomServer._theOneInstance.ReportThreadBlocking())
                    {
                        syncOn.Wait();
                        lockAcquired = true;
                    }
                    activity.NoteHoldingLock(syncName);

                    // Lock has been acquired.
                    await ApiRequest.Handle(
                        endpointRegistration,
                        info,
                        CurrentCollectionSettings,
                        _bookSelection.CurrentSelection,
                        projectClosings
                    );

                    // Even if ApiRequest.Handle() fails, return true to indicate that the request was processed and there
                    // is no further need for the caller to continue trying to process the request as a filename.
                    // See https://issues.bloomlibrary.org/youtrack/issue/BL-6763.
                    return true;
                }
                finally
                {
                    if (lockAcquired)
                        syncOn.Release();
                }
            }
            else
            {
                // Up to api's that request no sync to do things right!
                await ApiRequest.Handle(
                    endpointRegistration,
                    info,
                    CurrentCollectionSettings,
                    _bookSelection.CurrentSelection,
                    projectClosings
                );
                // Even if ApiRequest.Handle() fails, return true to indicate that the request was processed and there
                // is no further need for the caller to continue trying to process the request as a filename.
                // See https://issues.bloomlibrary.org/youtrack/issue/BL-6763.
                return true;
            }
        }
    }
}
