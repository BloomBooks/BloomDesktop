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
            var uiThread = new RecordingUiThread { IsOnUiThread = callerIsOnUiThread };
            var handlerRuns = 0;
            var handlerRanInsideInvoke = false;
            var registration = new EndpointRegistration
            {
                HandleOnUIThread = handleOnUiThread,
                Handler = request =>
                {
                    handlerRuns++;
                    handlerRanInsideInvoke = uiThread.InsideInvokeAsync;
                    request.PostSucceeded();
                },
            };
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            using (UiThread.ReplaceForTests(uiThread))
            {
                await ApiRequest.RunHandler(registration, apiRequest);
            }

            Assert.That(handlerRuns, Is.EqualTo(1), "the handler should have run exactly once");
            Assert.That(
                uiThread.InvokeAsyncCount,
                Is.EqualTo(expectedInvokes),
                "wrong number of calls to UiThread.Current.InvokeAsync"
            );
            Assert.That(
                handlerRanInsideInvoke,
                Is.EqualTo(expectedInvokes == 1),
                "the handler should run inside the InvokeAsync exactly when it is invoked"
            );
            Assert.That(apiRequest.HasFailed, Is.False, "the request should not have failed");
            Assert.That(info.ReplyContents, Is.EqualTo("OK"));
        }

        /// <summary>
        /// When the UI thread has shut down (Bloom is closing), the task from InvokeAsync fails with
        /// ObjectDisposedException. The request then fails without throwing.
        /// </summary>
        [Test]
        public async Task RunHandler_UiThreadShutDown_FailsTheRequestQuietly()
        {
            var uiThread = new RecordingUiThread
            {
                IsOnUiThread = false,
                ThrowObjectDisposed = true,
            };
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
                Assert.DoesNotThrowAsync(() => ApiRequest.RunHandler(registration, apiRequest));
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
                Is.EqualTo("Shell disposed during API request handling")
            );
        }

        /// <summary>
        /// An exception from a handler that ran through InvokeAsync reaches the caller, with the url
        /// added, rather than being lost in the InvokeAsync.
        /// </summary>
        [Test]
        public void RunHandler_InvokedHandlerThrows_ExceptionReachesCallerWithUrl()
        {
            var uiThread = new RecordingUiThread { IsOnUiThread = false };
            var registration = new EndpointRegistration
            {
                HandleOnUIThread = true,
                Handler = request => throw new InvalidOperationException("handler failed"),
            };
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            InvalidOperationException thrown;
            using (UiThread.ReplaceForTests(uiThread))
            {
                thrown = Assert.ThrowsAsync<InvalidOperationException>(() =>
                    ApiRequest.RunHandler(registration, apiRequest)
                );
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

            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    uiThread.HeldCount,
                    Is.EqualTo(1),
                    "SANITY: the handler should be queued"
                );
                Assert.That(running.IsCompleted, Is.False, "SANITY: the request should be waiting");

                new BloomApiHandler(new BookSelection()).ClearProjectLevelHandlers();
                uiThread.RunHeld();

                Assert.That(
                    running.Wait(TimeSpan.FromSeconds(10)),
                    Is.True,
                    "the request should finish once the UI thread has got to it"
                );
                Assert.That(
                    running.IsCompletedSuccessfully,
                    Is.True,
                    "the request must fail quietly, not throw"
                );
            }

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

            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    uiThread.HeldCount,
                    Is.EqualTo(1),
                    "SANITY: the handler should be queued"
                );
                Assert.That(
                    handlerRan,
                    Is.False,
                    "SANITY: the handler should wait for the UI thread"
                );

                uiThread.RunHeld();

                Assert.That(running.Wait(TimeSpan.FromSeconds(10)), Is.True);
                Assert.That(running.IsCompletedSuccessfully, Is.True, "the request threw");
            }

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
            var apiHandler = new BloomApiHandler(new BookSelection());
            apiHandler.RegisterEndpointHandler("app/level", request => { }, true);
            apiHandler.RecordApplicationLevelHandlers();
            apiHandler.ClearProjectLevelHandlers();
            var info = MakeRequestInfo();
            var apiRequest = new ApiRequest(info, null, null);

            using (UiThread.ReplaceForTests(uiThread))
            {
                var running = ApiRequest.RunHandler(registration, apiRequest);
                Assert.That(
                    uiThread.HeldCount,
                    Is.EqualTo(1),
                    "SANITY: the handler should be queued"
                );
                uiThread.RunHeld();
                Assert.That(running.Wait(TimeSpan.FromSeconds(10)), Is.True);
                Assert.That(running.IsCompletedSuccessfully, Is.True, "the request threw");
            }

            Assert.That(
                handlerRan,
                Is.True,
                "a collection that closed before the request was accepted must not stop it"
            );
            Assert.That(apiRequest.HasFailed, Is.False, "the request should not have failed");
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

        /// <summary>
        /// An IUiThread that starts InvokeAsync's function inline (or fails the task, as a shut-down
        /// UI thread does), says whatever the test sets about which thread the caller is on, and
        /// counts the calls to InvokeAsync. Only InvokeAsync is expected; anything else fails the test.
        /// </summary>
        private class RecordingUiThread : IUiThread
        {
            public bool IsOnUiThread { get; set; }
            public bool ThrowObjectDisposed { get; set; }
            public int InvokeAsyncCount { get; private set; }
            public bool InsideInvokeAsync { get; private set; }

            public void Invoke(Action action)
            {
                Assert.Fail("ApiRequest should not call Invoke");
            }

            public T Invoke<T>(Func<T> func)
            {
                Assert.Fail("ApiRequest should not call Invoke");
                return default;
            }

            public Task InvokeAsync(Func<Task> func)
            {
                InvokeAsyncCount++;
                if (ThrowObjectDisposed)
                    return Task.FromException(new ObjectDisposedException("the UI thread"));
                InsideInvokeAsync = true;
                try
                {
                    return func();
                }
                finally
                {
                    InsideInvokeAsync = false;
                }
            }

            public Task<T> InvokeAsync<T>(Func<Task<T>> func)
            {
                Assert.Fail("ApiRequest should not call InvokeAsync<T>");
                return null;
            }

            public void BeginInvoke(Action action)
            {
                Assert.Fail("ApiRequest should not call BeginInvoke");
            }

            public event EventHandler Idle
            {
                add => Assert.Fail("ApiRequest should not use Idle");
                remove => Assert.Fail("ApiRequest should not use Idle");
            }

            public IUiTimer CreateTimer()
            {
                Assert.Fail("ApiRequest should not make a timer");
                return null;
            }
        }
    }
}
