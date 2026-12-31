using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.Utils;
using BloomTests.Utils;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// Tests of how ApiRequest.RunHandler gets an endpoint's handler onto the UI thread through
    /// UiThread.Current.
    /// </summary>
    [TestFixture]
    public class ApiRequestUiThreadTests
    {
        private BloomServer _server;

        [SetUp]
        public void Setup()
        {
            // InvokeWithErrorHandling reports the block on BloomServer's one instance. It never listens.
            _server = new BloomServer(new BookSelection());
        }

        [TearDown]
        public void TearDown()
        {
            RetiredTestServers.Retire(_server);
            _server = null;
        }

        /// <summary>
        /// RunHandler waits for the UI thread only for an endpoint that wants the UI thread, called
        /// from some other thread; otherwise the handler runs at once on the calling thread.
        /// </summary>
        [TestCase(
            true,
            false,
            1,
            TestName = "UI-thread endpoint, called off the UI thread: invoked"
        )]
        [TestCase(
            true,
            true,
            0,
            TestName = "UI-thread endpoint, called on the UI thread: run directly"
        )]
        [TestCase(
            false,
            false,
            0,
            TestName = "Any-thread endpoint, called off the UI thread: run directly"
        )]
        public async Task RunHandler_InvokesOnlyWhenTheEndpointWantsTheUiThreadAndCallerIsElsewhere(
            bool handleOnUiThread,
            bool callerIsOnUiThread,
            int expectedInvokes
        )
        {
            var uiThread = new HoldingUiThread { IsOnUiThread = callerIsOnUiThread };
            var handlerRuns = 0;
            var registration = new EndpointRegistration
            {
                HandleOnUIThread = handleOnUiThread,
                Handler = request =>
                {
                    handlerRuns++;
                    request.PostSucceeded();
                },
            };
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    handlerRuns,
                    Is.EqualTo(expectedInvokes == 1 ? 0 : 1),
                    "the handler should wait for the UI thread exactly when it is invoked"
                );
                uiThread.RunHeld();
                await running;
            }

            Assert.That(handlerRuns, Is.EqualTo(1), "the handler should have run exactly once");
            Assert.That(
                uiThread.InvokeAsyncCount,
                Is.EqualTo(expectedInvokes),
                "wrong number of calls to UiThread.Current.InvokeAsync"
            );
            Assert.That(apiRequest.HasFailed, Is.False, "the request should not have failed");
            Assert.That(info.ReplyContents, Is.EqualTo("OK"));
        }

        /// <summary>
        /// When the UI thread has shut down (Bloom is closing), the task from InvokeAsync fails with
        /// ObjectDisposedException. The request then fails without throwing.
        /// </summary>
        [Test]
        public void RunHandler_UiThreadShutDown_FailsTheRequestQuietly()
        {
            var uiThread = new HoldingUiThread();
            var handlerRan = false;
            var registration = new EndpointRegistration
            {
                HandleOnUIThread = true,
                Handler = request =>
                {
                    handlerRan = true;
                    request.PostSucceeded();
                },
            };
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);
            Assert.That(apiRequest.HasFailed, Is.False, "SANITY: a new request has not failed");

            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    uiThread.HeldCount,
                    Is.EqualTo(1),
                    "SANITY: the handler should be queued"
                );
                uiThread.ShutDown();
                Assert.DoesNotThrowAsync(() => running);
            }

            Assert.That(
                uiThread.InvokeAsyncCount,
                Is.EqualTo(1),
                "the handler should have been invoked"
            );
            Assert.That(handlerRan, Is.False, "the handler cannot run once the UI thread is gone");
            Assert.That(apiRequest.HasFailed, Is.True, "the request should have failed");
            Assert.That(
                info.StatusDescription,
                Is.EqualTo("The UI thread shut down during API request handling")
            );
        }

        /// <summary>
        /// An exception from a handler that ran through InvokeAsync reaches the caller, with the url
        /// added, rather than being lost in the InvokeAsync.
        /// </summary>
        [Test]
        public void RunHandler_InvokedHandlerThrows_ExceptionReachesCallerWithUrl()
        {
            var uiThread = new HoldingUiThread();
            var handlerRan = false;
            var registration = new EndpointRegistration
            {
                HandleOnUIThread = true,
                Handler = request =>
                {
                    handlerRan = true;
                    throw new InvalidOperationException("handler failed");
                },
            };
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            InvalidOperationException thrown;
            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    handlerRan,
                    Is.False,
                    "SANITY: the handler should wait for the UI thread"
                );
                uiThread.RunHeld();
                Assert.That(handlerRan, Is.True, "the handler should run on the UI thread");
                thrown = Assert.ThrowsAsync<InvalidOperationException>(() => running);
            }

            Assert.That(
                uiThread.InvokeAsyncCount,
                Is.EqualTo(1),
                "the handler should have been invoked"
            );
            Assert.That(thrown.Message, Is.EqualTo("handler failed"));
            Assert.That(thrown.Data["Raw Url"], Is.EqualTo(info.RawUrl));
        }

        /// <summary>
        /// A UI-thread request that is waiting for the UI thread when its collection closes fails,
        /// quietly, when the UI thread gets to it, instead of running its handler against the closed
        /// project.
        /// </summary>
        [Test]
        public void RunHandler_CollectionClosesWhileWaitingForUiThread_FailsWithoutRunningHandler()
        {
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            var handlerRan = RunRequestHeldForUiThread(
                apiRequest,
                () => new BloomApiHandler(new BookSelection()).ClearProjectLevelHandlers()
            );

            Assert.That(
                handlerRan,
                Is.False,
                "the handler must not run after its collection closed"
            );
            Assert.That(apiRequest.HasFailed, Is.True, "the request should have failed");
            Assert.That(info.StatusCode, Is.EqualTo(503), "the reply should be a failure");
            Assert.That(
                info.StatusDescription,
                Is.EqualTo("The collection closed before this API request could be handled")
            );
        }

        /// <summary>
        /// The same as the test above without the collection closing: the handler runs. This shows
        /// that the check is not one that always fails.
        /// </summary>
        [Test]
        public void RunHandler_NoCollectionClosesWhileWaitingForUiThread_RunsHandler()
        {
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            var handlerRan = RunRequestHeldForUiThread(apiRequest, () => { });

            Assert.That(handlerRan, Is.True, "the handler should run when no collection closed");
            Assert.That(apiRequest.HasFailed, Is.False, "the request should not have failed");
            Assert.That(info.ReplyContents, Is.EqualTo("OK"));
        }

        /// <summary>
        /// A request accepted after a collection closed (as an application-level endpoint can be,
        /// while the next collection opens) runs: only the closings after it was accepted count.
        /// </summary>
        [Test]
        public void RunHandler_RequestAcceptedAfterCollectionClosed_RunsHandler()
        {
            new BloomApiHandler(new BookSelection()).ClearProjectLevelHandlers();
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            var handlerRan = RunRequestHeldForUiThread(apiRequest, () => { });

            Assert.That(
                handlerRan,
                Is.True,
                "a collection that closed before the request was accepted must not stop it"
            );
            Assert.That(apiRequest.HasFailed, Is.False, "the request should not have failed");
        }

        /// <summary>
        /// Run <paramref name="apiRequest"/> through RunHandler, for an endpoint that wants the UI
        /// thread, with a <see cref="HoldingUiThread"/> that holds the handler; call
        /// <paramref name="whileWaiting"/> while it is held, then let the UI thread get to it and
        /// wait for the request to finish, which it must do without throwing. Returns whether the
        /// endpoint's handler (which replies "OK") ran.
        /// </summary>
        private static bool RunRequestHeldForUiThread(ApiRequest apiRequest, Action whileWaiting)
        {
            var uiThread = new HoldingUiThread();
            var handlerRan = false;
            var registration = new EndpointRegistration
            {
                HandleOnUIThread = true,
                Handler = request =>
                {
                    handlerRan = true;
                    request.PostSucceeded();
                },
            };

            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    uiThread.HeldCount,
                    Is.EqualTo(1),
                    "SANITY: the handler should be queued"
                );
                Assert.That(running.IsCompleted, Is.False, "SANITY: the request should be waiting");
                Assert.That(
                    handlerRan,
                    Is.False,
                    "SANITY: the handler should wait for the UI thread"
                );

                whileWaiting();
                uiThread.RunHeld();

                Assert.That(
                    running.Wait(TimeSpan.FromSeconds(10)),
                    Is.True,
                    "the request should finish once the UI thread has got to it"
                );
                Assert.That(
                    running.IsCompletedSuccessfully,
                    Is.True,
                    "the request threw; a request fails quietly or not at all"
                );
            }
            return handlerRan;
        }

        /// <summary>
        /// BloomApiHandler.ProcessRequestAsync reads the count of collection closings when it looks up
        /// the endpoint, not when the request finally gets the API lock, and hands that to the
        /// request. Under unit tests ApiRequest.Handle runs the handler directly rather than through
        /// RunHandler, so this test checks the value the request carries; the tests above check what
        /// RunHandler does with it.
        /// </summary>
        [Test]
        public void ProcessRequestAsync_CollectionClosesWhileWaitingForApiLock_RequestCarriesCountFromLookup()
        {
            var apiHandler = new BloomApiHandler(new BookSelection());
            var releaseBlocker = new TaskCompletionSource<bool>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            apiHandler.RegisterAsyncEndpointHandler(
                "test/blocker",
                async request =>
                {
                    await releaseBlocker.Task;
                    request.PostSucceeded();
                },
                false
            );
            int? recordedCount = null;
            apiHandler.RegisterEndpointHandler(
                "test/recorder",
                request =>
                {
                    recordedCount = request.ProjectClosingsWhenAccepted;
                    request.PostSucceeded();
                },
                false
            );

            // The blocker takes the main API lock and keeps it until released.
            var blocker = apiHandler.ProcessRequestAsync(
                MakeRequestInfo("test/blocker"),
                "api/test/blocker"
            );
            Assert.That(blocker.IsCompleted, Is.False, "SANITY: the blocker should hold the lock");

            var countAtLookup = BloomApiHandler.ProjectClosingCount;
            var recorder = Task.Run(() =>
                apiHandler.ProcessRequestAsync(
                    MakeRequestInfo("test/recorder"),
                    "api/test/recorder"
                )
            );
            Assert.That(
                SpinWait.SpinUntil(
                    () => IsWaitingForMainApiLock("api/test/recorder"),
                    TimeSpan.FromSeconds(10)
                ),
                Is.True,
                "the recorder request never started waiting for the main API lock"
            );

            apiHandler.ClearProjectLevelHandlers();
            Assert.That(
                BloomApiHandler.ProjectClosingCount,
                Is.Not.EqualTo(countAtLookup),
                "SANITY: clearing the project-level handlers should count as a collection closing"
            );
            releaseBlocker.SetResult(true);

            Assert.That(
                Task.WaitAll(new Task[] { blocker, recorder }, TimeSpan.FromSeconds(10)),
                Is.True,
                "both requests should finish once the blocker is released"
            );
            Assert.That(recordedCount, Is.Not.Null, "the recorder's handler never ran");
            Assert.That(
                recordedCount,
                Is.EqualTo(countAtLookup),
                "the request should carry the count from when its endpoint was looked up"
            );
        }

        /// <summary>
        /// An action passed to RunOffTheApiLock before a collection closes does not run when the UI
        /// thread gets to it; one passed after the closing does.
        /// </summary>
        [Test]
        public void RunOffTheApiLock_CollectionClosesBeforeActionComesUp_SkipsOnlyTheEarlierAction()
        {
            var uiThread = new HoldingUiThread();
            var ranBefore = false;
            var ranAfter = false;
            using (UiThread.ReplaceForTests(uiThread))
            {
                BloomApiHandler.RunOffTheApiLock(() => ranBefore = true);
                new BloomApiHandler(new BookSelection()).ClearProjectLevelHandlers();
                BloomApiHandler.RunOffTheApiLock(() => ranAfter = true);
                Assert.That(
                    uiThread.HeldCount,
                    Is.EqualTo(2),
                    "SANITY: both actions should be queued"
                );
                Assert.That(
                    ranBefore || ranAfter,
                    Is.False,
                    "SANITY: nothing should run until released"
                );

                uiThread.RunHeld();
            }

            Assert.That(
                ranBefore,
                Is.False,
                "an action queued before the collection closed must not run after it"
            );
            Assert.That(ranAfter, Is.True, "an action queued after the closing should run");
        }

        /// <summary>
        /// An action that a background thread passes to InvokeUnlessCollectionClosedSince runs when
        /// the UI thread gets to it, unless the collection closes while it waits: then it does not
        /// run, and the caller gets an exception.
        /// </summary>
        [TestCase(true)]
        [TestCase(false)]
        public void InvokeUnlessCollectionClosedSince_RunsTheActionOnlyIfNoCollectionClosesMeanwhile(
            bool closes
        )
        {
            var uiThread = new HoldingUiThread();
            var ran = false;
            using (UiThread.ReplaceForTests(uiThread))
            {
                var projectClosings = BloomApiHandler.ProjectClosingCount;
                var caller = Task.Run(() =>
                    BloomApiHandler.InvokeUnlessCollectionClosedSince(
                        projectClosings,
                        () => ran = true
                    )
                );
                Assert.That(
                    SpinWait.SpinUntil(() => uiThread.HeldCount == 1, TimeSpan.FromSeconds(10)),
                    Is.True,
                    "SANITY: the action should be waiting for the UI thread"
                );
                Assert.That(ran, Is.False, "SANITY: nothing should run until released");

                if (closes)
                    new BloomApiHandler(new BookSelection()).ClearProjectLevelHandlers();
                uiThread.RunHeld();

                AsyncTestDelegate waitForCaller = () => caller.WaitAsync(TimeSpan.FromSeconds(10));
                if (closes)
                    Assert.ThrowsAsync<InvalidOperationException>(waitForCaller);
                else
                    Assert.DoesNotThrowAsync(waitForCaller);
            }
            Assert.That(ran, Is.EqualTo(!closes));
        }

        /// <summary>
        /// True if the request for <paramref name="urlPath"/> is, as the Freeze Doctor's tracker
        /// records it, waiting for the main API lock.
        /// </summary>
        private static bool IsWaitingForMainApiLock(string urlPath)
        {
            // A negative threshold lists every request in flight, however new.
            return Bloom
                .FreezeDoctor.ApiActivityTracker.DescribeStuckRequests(
                    TimeSpan.FromMilliseconds(-1)
                )
                .Any(line =>
                    line.StartsWith(urlPath + " ", StringComparison.Ordinal)
                    && line.Contains("waiting for the main API lock")
                );
        }

        private static PretendRequestInfo MakeRequestInfo(string endpoint = "uiThreadTest")
        {
            return new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/" + endpoint
            );
        }
    }
}
