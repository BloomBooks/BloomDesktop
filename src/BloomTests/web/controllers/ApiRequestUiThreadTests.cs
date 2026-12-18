using System;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.Utils;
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

        private static PretendRequestInfo MakeRequestInfo()
        {
            return new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/uiThreadTest"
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
