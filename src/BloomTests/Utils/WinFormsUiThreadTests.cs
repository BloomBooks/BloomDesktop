using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.ToPalaso;
using Bloom.Utils;
using NUnit.Framework;
using SIL.Reflection;

namespace BloomTests.Utils
{
    /// <summary>
    /// Tests of WinFormsUiThread against a real WinForms message loop, which each test runs on an STA
    /// thread of its own. The test's own thread plays the part of a worker thread.
    /// </summary>
    [TestFixture]
    public class WinFormsUiThreadTests
    {
        // How long any wait may take before the test gives up and fails. Only a deadline: every wait
        // ends as soon as its condition holds.
        private static readonly TimeSpan kDeadline = TimeSpan.FromSeconds(10);

        private UiThreadHarness _harness;

        [SetUp]
        public void SetUp()
        {
            _harness = new UiThreadHarness();
        }

        [TearDown]
        public void TearDown()
        {
            _harness.Dispose();
        }

        [Test]
        public void IsOnUiThread_TrueOnlyOnTheLoopsThread()
        {
            var ui = _harness.Ui;
            Assert.That(ui.IsOnUiThread, Is.False, "the test's thread is not the UI thread");
            Assert.That(ui.Invoke(() => ui.IsOnUiThread), Is.True);
        }

        [Test]
        public void Invoke_FromWorkerThread_RunsOnUiThreadAndReturnsResult()
        {
            var ui = _harness.Ui;
            Assert.That(
                Environment.CurrentManagedThreadId,
                Is.Not.EqualTo(_harness.UiThreadId),
                "Sanity check: the test must call from a thread other than the UI thread."
            );

            var threadThatRan = -1;
            ui.Invoke(() => threadThatRan = Environment.CurrentManagedThreadId);
            var result = ui.Invoke(() => Environment.CurrentManagedThreadId * 10 + 7);

            Assert.That(threadThatRan, Is.EqualTo(_harness.UiThreadId));
            Assert.That(result, Is.EqualTo(_harness.UiThreadId * 10 + 7));
        }

        [Test]
        public void Invoke_ActionThrows_ExceptionReachesCallerWithItsStackTrace()
        {
            var ui = _harness.Ui;
            var exception = Assert.Throws<InvalidOperationException>(() =>
                ui.Invoke(ThrowOnPurpose)
            );
            Assert.That(exception.Message, Is.EqualTo("thrown on purpose"));
            Assert.That(
                exception.StackTrace,
                Does.Contain(nameof(ThrowOnPurpose)),
                "the stack trace should still show where the exception was thrown"
            );

            var fromFunc = Assert.Throws<InvalidOperationException>(() =>
                ui.Invoke<int>(() => throw new InvalidOperationException("from a func"))
            );
            Assert.That(fromFunc.Message, Is.EqualTo("from a func"));
        }

        private static void ThrowOnPurpose()
        {
            throw new InvalidOperationException("thrown on purpose");
        }

        [Test]
        public void Invoke_OnUiThread_RunsInlineAheadOfQueuedWork()
        {
            var ui = _harness.Ui;
            var order = new List<string>();
            var queuedRan = new ManualResetEventSlim();
            ui.Invoke(() =>
            {
                ui.BeginInvoke(() =>
                {
                    order.Add("queued");
                    queuedRan.Set();
                });
                var threadThatRan = -1;
                ui.Invoke(() =>
                {
                    threadThatRan = Environment.CurrentManagedThreadId;
                    order.Add("invoked");
                });
                Assert.That(order, Is.EqualTo(new[] { "invoked" }), "Invoke runs at once");
                Assert.That(threadThatRan, Is.EqualTo(_harness.UiThreadId));
            });
            Assert.That(queuedRan.Wait(kDeadline), Is.True, "the queued action never ran");
            Assert.That(order, Is.EqualTo(new[] { "invoked", "queued" }));
        }

        [Test]
        public void BeginInvoke_FromUiThread_RunsOnlyAfterCallerReturns()
        {
            var ui = _harness.Ui;
            var order = new List<string>();
            var queuedRan = new ManualResetEventSlim();
            ui.Invoke(() =>
            {
                ui.BeginInvoke(() =>
                {
                    order.Add("queued");
                    queuedRan.Set();
                });
                order.Add("caller finished");
            });
            Assert.That(queuedRan.Wait(kDeadline), Is.True, "the queued action never ran");
            Assert.That(order, Is.EqualTo(new[] { "caller finished", "queued" }));
        }

        [Test]
        public void BeginInvoke_FromWorkerThread_RunsOnUiThread()
        {
            var ui = _harness.Ui;
            var threadThatRan = -1;
            var ran = new ManualResetEventSlim();
            ui.BeginInvoke(() =>
            {
                threadThatRan = Environment.CurrentManagedThreadId;
                ran.Set();
            });
            Assert.That(ran.Wait(kDeadline), Is.True, "the queued action never ran");
            Assert.That(threadThatRan, Is.EqualTo(_harness.UiThreadId));
        }

        [Test]
        public void Idle_HandlerAddedAndRemovedFromWorkerThread_RunsOnUiThread()
        {
            var ui = _harness.Ui;
            var threadThatRan = -1;
            var count = 0;
            var ran = new ManualResetEventSlim();
            EventHandler handler = (sender, args) =>
            {
                threadThatRan = Environment.CurrentManagedThreadId;
                Interlocked.Increment(ref count);
                ran.Set();
            };

            ui.Idle += handler;
            Assert.That(ran.Wait(kDeadline), Is.True, "the Idle handler never ran");
            Assert.That(threadThatRan, Is.EqualTo(_harness.UiThreadId));

            ui.Idle -= handler;
            // The removal is queued; once this Invoke has run, the removal ahead of it has too.
            ui.Invoke(() => { });
            var countAfterRemoval = Volatile.Read(ref count);
            WaitForIdleEvents(3);
            Assert.That(
                Volatile.Read(ref count),
                Is.EqualTo(countAfterRemoval),
                "a removed handler must not run again"
            );
        }

        [Test]
        public void DoOnceOnIdle_FromWorkerThread_RunsOnceOnUiThread()
        {
            var ui = _harness.Ui;
            var count = 0;
            var threadThatRan = -1;
            var ran = new ManualResetEventSlim();
            ui.DoOnceOnIdle(() =>
            {
                threadThatRan = Environment.CurrentManagedThreadId;
                Interlocked.Increment(ref count);
                ran.Set();
            });
            Assert.That(ran.Wait(kDeadline), Is.True, "the action never ran");

            WaitForIdleEvents(3);

            Assert.That(Volatile.Read(ref count), Is.EqualTo(1));
            Assert.That(threadThatRan, Is.EqualTo(_harness.UiThreadId));
        }

        [Test]
        public void Timer_StartedFromWorkerThread_TicksOnUiThreadAndStops()
        {
            var ui = _harness.Ui;
            var ticks = 0;
            var tickThreads = new List<int>();
            var stopped = new ManualResetEventSlim();
            object tickSender = null;
            using var timer = ui.CreateTimer();
            timer.Interval = 10;
            timer.Tick += (sender, args) =>
            {
                tickThreads.Add(Environment.CurrentManagedThreadId);
                tickSender = sender;
                if (++ticks == 2)
                {
                    timer.Stop();
                    stopped.Set();
                }
            };
            Assert.That(timer.Enabled, Is.False, "a new timer starts stopped");

            timer.Start();

            Assert.That(timer.Enabled, Is.True);
            Assert.That(stopped.Wait(kDeadline), Is.True, "the timer never ticked twice");
            Assert.That(timer.Enabled, Is.False);
            Assert.That(tickSender, Is.SameAs(timer), "the sender of Tick should be the IUiTimer");

            AssertTimerDoesNotTick(timer, () => ticks, ticksSoFar: 2);
            Assert.That(
                ui.Invoke(() => tickThreads.TrueForAll(id => id == _harness.UiThreadId)),
                Is.True,
                "every tick should be on the UI thread"
            );
        }

        [Test]
        public void Timer_StartFromWorkerThread_ReturnsWhileUiThreadIsBlocked()
        {
            var ui = _harness.Ui;
            var ticked = new ManualResetEventSlim();
            var tickThread = -1;
            using var timer = ui.CreateTimer();
            timer.Tick += (sender, args) =>
            {
                tickThread = Environment.CurrentManagedThreadId;
                timer.Stop();
                ticked.Set();
            };
            using (new UiThreadBlocker(ui))
            {
                // Run the calls on a thread of their own, so that if they wait for the blocked UI
                // thread the test fails at the deadline instead of hanging.
                var calls = Task.Run(() =>
                {
                    timer.Interval = 10;
                    timer.Start();
                });
                Assert.That(
                    calls.Wait(kDeadline),
                    Is.True,
                    "setting Interval and calling Start from a worker waited for the UI thread"
                );
                Assert.That(timer.Enabled, Is.True, "Enabled should report the requested state");
                Assert.That(timer.Interval, Is.EqualTo(10));
                Assert.That(
                    ticked.IsSet,
                    Is.False,
                    "nothing can tick while the UI thread is blocked"
                );
            }

            Assert.That(ticked.Wait(kDeadline), Is.True, "the timer never ticked once released");
            Assert.That(tickThread, Is.EqualTo(_harness.UiThreadId));
        }

        [Test]
        public void Timer_StartThenStopFromWorkerThread_LeavesItStopped()
        {
            var ui = _harness.Ui;
            var ticks = 0;
            using var timer = ui.CreateTimer();
            timer.Interval = 10;
            timer.Tick += (sender, args) => ticks++;
            // Block the UI thread so that both calls are still in its queue when it next runs.
            using (new UiThreadBlocker(ui))
            {
                timer.Start();
                timer.Stop();
                Assert.That(timer.Enabled, Is.False);
            }

            AssertTimerDoesNotTick(timer, () => ticks);
        }

        [Test]
        public void Timer_StopOnUiThreadAfterQueuedStartFromWorker_LeavesItStopped()
        {
            var ui = _harness.Ui;
            var ticks = 0;
            using var timer = ui.CreateTimer();
            timer.Interval = 10;
            timer.Tick += (sender, args) => ticks++;
            // The UI thread's Stop runs at once, ahead of the Start that is waiting in its queue.
            using (new UiThreadBlocker(ui, whenReleased: () => timer.Stop()))
            {
                timer.Start();
                Assert.That(timer.Enabled, Is.True, "Sanity check: Start was requested.");
            }

            AssertTimerDoesNotTick(timer, () => ticks);
            Assert.That(timer.Enabled, Is.False, "the Stop on the UI thread came last");
        }

        [Test]
        public void Timer_DisposedOnUiThreadAfterQueuedStartFromWorker_NeverTicks()
        {
            var ui = _harness.Ui;
            var ticks = 0;
            var timer = ui.CreateTimer();
            timer.Interval = 10;
            timer.Tick += (sender, args) => ticks++;
            // The UI thread disposes the timer at once, ahead of the Start that is waiting in its
            // queue. That Start must not bring the disposed timer back to life.
            using (new UiThreadBlocker(ui, whenReleased: () => timer.Dispose()))
            {
                timer.Start();
                Assert.That(timer.Enabled, Is.True, "Sanity check: Start was requested.");
            }

            AssertTimerDoesNotTick(timer, () => ticks);
            Assert.That(timer.Enabled, Is.False, "a disposed timer is not running");
        }

        /// <summary>
        /// Once Dispose has been called, Start and setting Enabled do nothing: Enabled stays false,
        /// and the timer never ticks.
        /// </summary>
        [Test]
        public void Timer_StartAfterDispose_EnabledStaysFalseAndItNeverTicks()
        {
            var ui = _harness.Ui;
            var ticks = 0;
            var timer = ui.CreateTimer();
            timer.Interval = 10;
            timer.Tick += (sender, args) => ticks++;
            timer.Dispose();
            Assert.That(timer.Enabled, Is.False, "SANITY: a disposed timer is stopped");

            timer.Start();
            timer.Enabled = true;

            Assert.That(timer.Enabled, Is.False, "Start after Dispose must leave Enabled false");
            AssertTimerDoesNotTick(timer, () => ticks);
        }

        /// <summary>
        /// Once the hidden control's window has gone, as it does while the message loop is torn down,
        /// a worker thread must not be able to make a new one for it: WinForms reads Control.Handle
        /// while posting work, and a window made on the worker would take work that never runs.
        /// </summary>
        [Test]
        [Apartment(ApartmentState.STA)]
        public void HiddenWindowDestroyed_WorkerCannotMakeANewOne()
        {
            // The test's own (STA) thread is the UI thread here.
            using var ui = new WinFormsUiThread();
            var control = (Control)ReflectionHelper.GetField(ui, "_marshalingControl");
            Assert.That(control, Is.Not.Null, "SANITY: the hidden control was not found");
            ReflectionHelper.CallMethodWithThrow(control, "DestroyHandle");
            Assert.That(
                control.IsHandleCreated,
                Is.False,
                "SANITY: the hidden control's window should be gone"
            );

            Exception thrown = null;
            var worker = new Thread(() =>
            {
                try
                {
                    _ = control.Handle;
                }
                catch (Exception e)
                {
                    thrown = e;
                }
            });
            worker.Start();
            Assert.That(worker.Join(kDeadline), Is.True, "the worker did not finish");

            Assert.That(thrown, Is.TypeOf<ObjectDisposedException>(), "reading Handle on a worker");
            Assert.That(control.IsHandleCreated, Is.False, "a window was made on the worker");
        }

        /// <summary>
        /// A debounce on a worker thread (EditingModel's developer file watcher, for one) calls Stop
        /// and then Start to restart the wait for the next tick. With both calls queued, the UI
        /// thread must apply both, in order: the WinForms Timer underneath is stopped and then
        /// started again, which is what restarts its wait. Applying only the state last requested
        /// would leave it running all along, with no restart.
        /// </summary>
        [Test]
        public void Timer_StopThenStartFromWorkerThread_StopsAndRestartsTheUnderlyingTimer()
        {
            var ui = _harness.Ui;
            using var timer = ui.CreateTimer();
            timer.Interval = 60000;
            timer.Start();
            var underlying = (System.Windows.Forms.Timer)ReflectionHelper.GetField(timer, "_timer");
            Assert.That(underlying, Is.Not.Null, "SANITY: the WinForms Timer was not found");
            Assert.That(
                ui.Invoke(() => underlying.Enabled),
                Is.True,
                "SANITY: the timer is running before the restart"
            );

            var seenBetween = true;
            var seenAfter = false;
            using (new UiThreadBlocker(ui))
            {
                // Each probe is queued right behind the call before it, so it sees the timer as that
                // call left it.
                timer.Stop();
                ui.BeginInvoke(() => seenBetween = underlying.Enabled);
                timer.Start();
                ui.BeginInvoke(() => seenAfter = underlying.Enabled);
            }
            // Everything queued ahead of this has run once it returns.
            ui.Invoke(() => { });

            Assert.That(seenBetween, Is.False, "the queued Stop did not stop the timer");
            Assert.That(seenAfter, Is.True, "the queued Start did not start it again");
            Assert.That(timer.Enabled, Is.True);
        }

        [Test]
        public void InvokeAsync_FromWorkerThread_StartsAndContinuesOnUiThread()
        {
            var ui = _harness.Ui;
            Assert.That(
                Environment.CurrentManagedThreadId,
                Is.Not.EqualTo(_harness.UiThreadId),
                "Sanity check: the test must call from a thread other than the UI thread."
            );
            var function = new ThreadRecordingFunction();

            var task = ui.InvokeAsync(function.Run);
            function.CompleteAwaitedTaskFromThisThread(ui);

            Assert.That(task.Wait(kDeadline), Is.True, "the function never finished");
            Assert.That(
                function.Threads,
                Is.EqualTo(new[] { _harness.UiThreadId, _harness.UiThreadId, _harness.UiThreadId }),
                "the function and the code after each await should run on the UI thread"
            );
        }

        /// <summary>
        /// An async function for InvokeAsync that records the thread it is on as it starts, after an
        /// <c>await Task.Yield()</c>, and after awaiting a task that the test completes from its own
        /// thread.
        /// </summary>
        private sealed class ThreadRecordingFunction
        {
            private readonly ManualResetEventSlim _waiting = new ManualResetEventSlim();
            private readonly TaskCompletionSource<bool> _completedElsewhere =
                new TaskCompletionSource<bool>();

            /// <summary>The threads, in order. Read it only once Run's task has completed.</summary>
            public readonly List<int> Threads = new List<int>();

            /// <summary>The function to pass to InvokeAsync.</summary>
            public async Task Run()
            {
                Threads.Add(Environment.CurrentManagedThreadId);
                await Task.Yield();
                Threads.Add(Environment.CurrentManagedThreadId);
                _waiting.Set();
                await _completedElsewhere.Task;
                Threads.Add(Environment.CurrentManagedThreadId);
            }

            /// <summary>
            /// Once Run is suspended in its second await, complete the task it is waiting for, on
            /// the calling thread, which must not be <paramref name="ui"/>'s thread.
            /// </summary>
            public void CompleteAwaitedTaskFromThisThread(IUiThread ui)
            {
                Assert.That(
                    _waiting.Wait(kDeadline),
                    Is.True,
                    "the function never reached its second await"
                );
                // Run set _waiting just before that await, on the UI thread, so the UI thread can
                // only run this once Run has suspended there and returned to the message loop.
                ui.Invoke(() => { });
                _completedElsewhere.SetResult(true);
            }
        }

        /// <summary>
        /// A caller with no synchronization context (a server thread, for one) that awaits
        /// InvokeAsync resumes on the thread pool, not on the UI thread where the function finished.
        /// </summary>
        [Test]
        public void InvokeAsync_AwaitedWhereThereIsNoContext_CallerDoesNotResumeOnUiThread()
        {
            var ui = _harness.Ui;
            var resumedOn = Task.Run(async () =>
            {
                Assert.That(SynchronizationContext.Current, Is.Null, "SANITY: no context here");
                await ui.InvokeAsync(async () => await Task.Yield());
                return Environment.CurrentManagedThreadId;
            });
            Assert.That(resumedOn.Wait(kDeadline), Is.True, "the caller never resumed");
            Assert.That(
                resumedOn.Result,
                Is.Not.EqualTo(_harness.UiThreadId),
                "the awaiting caller's code moved onto the UI thread"
            );
        }

        [Test]
        public void InvokeAsync_ResultAndExceptionComeBackThroughTheTask()
        {
            var ui = _harness.Ui;
            var withResult = ui.InvokeAsync(async () =>
            {
                await Task.Yield();
                return Environment.CurrentManagedThreadId;
            });
            Assert.That(withResult.Wait(kDeadline), Is.True, "the function never finished");
            Assert.That(withResult.Result, Is.EqualTo(_harness.UiThreadId));

            var afterAwait = ui.InvokeAsync(async () =>
            {
                await Task.Yield();
                throw new InvalidOperationException("after an await");
            });
            var fromTask = Assert.Throws<AggregateException>(() => afterAwait.Wait(kDeadline));
            Assert.That(fromTask.InnerException, Is.TypeOf<InvalidOperationException>());
            Assert.That(fromTask.InnerException.Message, Is.EqualTo("after an await"));

            // A function that is not async throws before it has a task to return.
            Func<Task<int>> throwsAtOnce = () => throw new InvalidOperationException("at once");
            Task<int> beforeAwait = null;
            Assert.DoesNotThrow(
                () => beforeAwait = ui.InvokeAsync(throwsAtOnce),
                "the exception should come back through the task, not from InvokeAsync itself"
            );
            var fromSync = Assert.Throws<AggregateException>(() => beforeAwait.Wait(kDeadline));
            Assert.That(fromSync.InnerException.Message, Is.EqualTo("at once"));
        }

        [Test]
        public void InvokeAsync_OnUiThread_StartsInlineAheadOfQueuedWork()
        {
            var ui = _harness.Ui;
            var order = new List<string>();
            var task = ui.Invoke(() =>
            {
                ui.BeginInvoke(() => order.Add("queued"));
                var started = ui.InvokeAsync(async () =>
                {
                    order.Add("started");
                    await Task.Yield();
                    order.Add("continued");
                });
                order.Add("InvokeAsync returned");
                return started;
            });

            Assert.That(task.Wait(kDeadline), Is.True, "the function never finished");
            // Everything queued ahead of this has run once it returns.
            ui.Invoke(() => { });
            Assert.That(
                ui.Invoke(() => order.GetRange(0, 2)),
                Is.EqualTo(new[] { "started", "InvokeAsync returned" }),
                "the function should start at once, before InvokeAsync returns"
            );
            Assert.That(
                ui.Invoke(() => order),
                Is.EquivalentTo(new[] { "started", "InvokeAsync returned", "queued", "continued" })
            );
        }

        [Test]
        public void InvokeAsync_AfterDispose_TaskFailsWithObjectDisposed()
        {
            var ui = _harness.Ui;
            _harness.EndLoop();
            var ran = false;

            Task task = null;
            Assert.DoesNotThrow(
                () =>
                    task = ui.InvokeAsync(() =>
                    {
                        ran = true;
                        return Task.CompletedTask;
                    }),
                "the failure should come back through the task, not from InvokeAsync itself"
            );

            var thrown = Assert.Throws<AggregateException>(() => task.Wait(kDeadline));
            Assert.That(thrown.InnerException, Is.TypeOf<ObjectDisposedException>());
            Assert.That(ran, Is.False, "the function cannot run once the UI thread has shut down");
        }

        /// <summary>
        /// Before Application.Run, as while the splash screen pumps with DoEvents, no
        /// WindowsFormsSynchronizationContext need be current on the UI thread. The code after each
        /// await must still come back to the UI thread, both for a function started from a worker
        /// and for one started inline on the UI thread while no context is current.
        /// </summary>
        [Test]
        public void InvokeAsync_UiThreadPumpedOnlyByDoEvents_ContinuesOnUiThread()
        {
            WinFormsUiThread ui = null;
            var uiThreadId = -1;
            SynchronizationContext contextAtStart = null;
            SynchronizationContext contextAfterInlineCall = null;
            var inlineFunction = new ThreadRecordingFunction();
            Task inlineTask = null;
            var ready = new ManualResetEventSlim();
            var stop = new ManualResetEventSlim();
            Exception loopException = null;
            var thread = new Thread(() =>
            {
                try
                {
                    ui = new WinFormsUiThread();
                    uiThreadId = Environment.CurrentManagedThreadId;
                    contextAtStart = SynchronizationContext.Current;
                    inlineTask = ui.InvokeAsync(inlineFunction.Run);
                    contextAfterInlineCall = SynchronizationContext.Current;
                    ready.Set();
                    while (!stop.IsSet)
                    {
                        Application.DoEvents();
                        Thread.Yield();
                    }
                    ui.Dispose();
                }
                catch (Exception e)
                {
                    loopException = e;
                    ready.Set();
                }
            })
            {
                IsBackground = true,
                Name = "WinFormsUiThreadTests DoEvents thread",
            };
            thread.SetApartmentState(ApartmentState.STA);
            thread.Start();
            try
            {
                Assert.That(ready.Wait(kDeadline), Is.True, "the UI thread never started");
                Assert.That(loopException, Is.Null, "the UI thread failed to start");
                Assert.That(
                    contextAtStart,
                    Is.Null,
                    "SANITY: no synchronization context should be current before anything pumps"
                );
                Assert.That(
                    contextAfterInlineCall,
                    Is.Null,
                    "InvokeAsync should leave the thread's synchronization context as it found it"
                );

                inlineFunction.CompleteAwaitedTaskFromThisThread(ui);
                var workerFunction = new ThreadRecordingFunction();
                var fromWorker = ui.InvokeAsync(workerFunction.Run);
                workerFunction.CompleteAwaitedTaskFromThisThread(ui);

                Assert.That(
                    inlineTask.Wait(kDeadline),
                    Is.True,
                    "the inline function never finished"
                );
                Assert.That(
                    fromWorker.Wait(kDeadline),
                    Is.True,
                    "the worker's function never finished"
                );
                var expected = new[] { uiThreadId, uiThreadId, uiThreadId };
                Assert.That(inlineFunction.Threads, Is.EqualTo(expected), "started inline");
                Assert.That(workerFunction.Threads, Is.EqualTo(expected), "started from a worker");
            }
            finally
            {
                stop.Set();
                Assert.That(thread.Join(kDeadline), Is.True, "the UI thread did not end");
            }
            Assert.That(loopException, Is.Null, "the UI thread's loop failed");
        }

        /// <summary>
        /// Once the UI thread has run everything queued so far, check that <paramref name="timer"/>
        /// does not tick while a second timer, with three times its interval, ticks three times:
        /// <paramref name="ticks"/>, read on the UI thread, must still be <paramref name="ticksSoFar"/>.
        /// </summary>
        private void AssertTimerDoesNotTick(IUiTimer timer, Func<int> ticks, int ticksSoFar = 0)
        {
            var ui = _harness.Ui;
            // Everything queued ahead of this has run once it returns.
            ui.Invoke(() => { });
            var clockTicks = 0;
            var clockDone = new ManualResetEventSlim();
            using var clock = ui.CreateTimer();
            clock.Interval = timer.Interval * 3;
            clock.Tick += (sender, args) =>
            {
                if (++clockTicks == 3)
                {
                    clock.Stop();
                    clockDone.Set();
                }
            };
            clock.Start();
            Assert.That(clockDone.Wait(kDeadline), Is.True, "the second timer never ticked");
            Assert.That(ui.Invoke(ticks), Is.EqualTo(ticksSoFar), "the stopped timer ticked");
        }

        [Test]
        public void AfterDispose_InvokeAndBeginInvokeFromWorkerThrowObjectDisposed()
        {
            var ui = _harness.Ui;
            _harness.EndLoop();

            Assert.Throws<ObjectDisposedException>(() => ui.Invoke(() => { }));
            Assert.Throws<ObjectDisposedException>(() => ui.BeginInvoke(() => { }));
        }

        /// <summary>
        /// A worker waiting in Invoke when the UI thread is disposed gets ObjectDisposedException and
        /// no result, even though disposing the hidden control completes the queued call without
        /// running it. Here the test's own (STA) thread is the UI thread, and it never pumps, so the
        /// worker's call stays queued until Dispose.
        /// </summary>
        [Test]
        [Apartment(ApartmentState.STA)]
        [Repeat(20)]
        public void Dispose_WhileWorkerWaitsInInvoke_WorkerGetsObjectDisposedAndNoResult()
        {
            var ui = new WinFormsUiThread();
            var blocked = StartWorkerBlockedInInvoke(ui);

            ui.Dispose();

            Assert.That(
                blocked.Worker.Join(kDeadline),
                Is.True,
                "the worker is still waiting in Invoke"
            );
            Assert.That(
                blocked.ActionRan,
                Is.False,
                "SANITY: the UI thread never pumped, so nothing ran"
            );
            Assert.That(
                blocked.WorkerException,
                Is.TypeOf<ObjectDisposedException>(),
                "the worker should learn that the UI thread shut down"
            );
            Assert.That(
                blocked.GotResult,
                Is.False,
                "Invoke returned a result although its function never ran"
            );
        }

        /// <summary>
        /// The hidden control's window can go, as the message loop is torn down, a moment before
        /// Dispose. That completes the queued call without running it; a worker waiting in Invoke
        /// must then get ObjectDisposedException and no result rather than default(T).
        /// </summary>
        [Test]
        [Apartment(ApartmentState.STA)]
        [Repeat(20)]
        public void WindowDestroyedWhileWorkerWaitsInInvoke_WorkerGetsObjectDisposedAndNoResult()
        {
            var ui = new WinFormsUiThread();
            var blocked = StartWorkerBlockedInInvoke(ui);

            // What tearing down the message loop does to the hidden control's window.
            var control = (Control)ReflectionHelper.GetField(ui, "_marshalingControl");
            Assert.That(control, Is.Not.Null, "SANITY: the hidden control was not found");
            // CallMethodWithThrow, unlike CallMethod, reports a method it could not call.
            ReflectionHelper.CallMethodWithThrow(control, "DestroyHandle");
            Assert.That(
                control.IsHandleCreated,
                Is.False,
                "SANITY: the hidden control's window should be gone"
            );

            var workerFinished = blocked.Worker.Join(kDeadline);
            ui.Dispose();
            Assert.That(
                workerFinished || blocked.Worker.Join(kDeadline),
                Is.True,
                "the worker is stuck"
            );
            Assert.That(
                blocked.ActionRan,
                Is.False,
                "SANITY: the UI thread never pumped, so nothing ran"
            );
            Assert.That(
                blocked.GotResult,
                Is.False,
                "Invoke returned a result although its function never ran"
            );
            Assert.That(
                blocked.WorkerException,
                Is.TypeOf<ObjectDisposedException>(),
                "the worker should learn that the UI thread shut down"
            );
        }

        /// <summary>
        /// A worker thread that called Invoke on a UI thread, and what came of the call.
        /// </summary>
        private sealed class WorkerInInvoke
        {
            public Thread Worker;
            public volatile bool ActionRan;
            public volatile bool GotResult;
            public volatile Exception WorkerException;
        }

        /// <summary>
        /// Start a worker thread that calls <paramref name="ui"/>.Invoke with a function returning
        /// 42, and return once the worker is blocked inside that call. The caller's thread must be
        /// <paramref name="ui"/>'s thread and must not pump, so the call stays queued.
        /// </summary>
        private static WorkerInInvoke StartWorkerBlockedInInvoke(WinFormsUiThread ui)
        {
            var result = new WorkerInInvoke();
            var aboutToInvoke = new ManualResetEventSlim(false);
            result.Worker = new Thread(() =>
            {
                try
                {
                    aboutToInvoke.Set();
                    ui.Invoke<int>(() =>
                    {
                        result.ActionRan = true;
                        return 42;
                    });
                    result.GotResult = true;
                }
                catch (Exception e)
                {
                    result.WorkerException = e;
                }
            });
            result.Worker.IsBackground = true;
            result.Worker.Start();

            Assert.That(
                aboutToInvoke.Wait(kDeadline),
                Is.True,
                "the worker never got as far as calling Invoke"
            );
            var deadline = DateTime.UtcNow + kDeadline;
            while ((result.Worker.ThreadState & ThreadState.WaitSleepJoin) == 0)
            {
                Assert.That(
                    DateTime.UtcNow,
                    Is.LessThan(deadline),
                    "the worker never blocked inside Invoke"
                );
                Thread.Yield();
            }
            return result;
        }

        [Test]
        public void SafeInvoke_FromWorkerThread_RunsOnUiThreadWhileControlIsAlive()
        {
            var ui = _harness.Ui;
            var control = ui.Invoke(() =>
            {
                var c = new Control();
                c.CreateControl();
                return c;
            });
            Assert.That(
                ui.Invoke(() => control.IsHandleCreated),
                Is.True,
                "Sanity check: the control needs a handle, or SafeInvoke refuses it."
            );
            var threadThatRan = -1;

            using (UiThread.ReplaceForTests(ui))
            {
                SafeInvoke.Invoke(
                    "test",
                    control,
                    true,
                    true,
                    () => threadThatRan = Environment.CurrentManagedThreadId
                );

                Assert.That(threadThatRan, Is.EqualTo(_harness.UiThreadId));

                ui.Invoke(control.Dispose);
                var ranAfterDispose = false;
                Assert.Throws<ObjectDisposedException>(() =>
                    SafeInvoke.Invoke("test", control, true, true, () => ranAfterDispose = true)
                );
                Assert.That(ranAfterDispose, Is.False);
            }
        }

        /// <summary>
        /// Wait until the UI thread has raised Idle at least <paramref name="howMany"/> more times,
        /// giving it work each time so that its queue fills and empties again.
        /// </summary>
        private void WaitForIdleEvents(int howMany)
        {
            var ui = _harness.Ui;
            var seen = 0;
            var enough = new ManualResetEventSlim();
            EventHandler counter = (sender, args) =>
            {
                if (++seen >= howMany)
                    enough.Set();
            };
            ui.Invoke(() => ui.Idle += counter);
            var deadline = DateTime.UtcNow + kDeadline;
            while (!enough.IsSet)
            {
                Assert.That(DateTime.UtcNow, Is.LessThan(deadline), "Idle stopped being raised");
                ui.Invoke(() => { });
                enough.Wait(TimeSpan.FromMilliseconds(50));
            }
            ui.Invoke(() => ui.Idle -= counter);
        }

        /// <summary>
        /// Keeps the UI thread busy from construction until Dispose, so that calls made meanwhile
        /// from other threads wait in its queue. The constructor returns once the UI thread is
        /// blocked.
        /// </summary>
        private sealed class UiThreadBlocker : IDisposable
        {
            private readonly ManualResetEventSlim _release = new ManualResetEventSlim();

            /// <summary>
            /// Queue the blocking action on <paramref name="ui"/> and wait until it is running.
            /// <paramref name="whenReleased"/>, if given, runs on the UI thread as soon as Dispose
            /// releases it, ahead of everything queued in the meantime.
            /// </summary>
            public UiThreadBlocker(IUiThread ui, Action whenReleased = null)
            {
                var blocking = new ManualResetEventSlim();
                ui.BeginInvoke(() =>
                {
                    blocking.Set();
                    _release.Wait();
                    whenReleased?.Invoke();
                });
                if (!blocking.Wait(kDeadline))
                {
                    _release.Set();
                    Assert.Fail("Sanity check: the UI thread never started the blocking action.");
                }
            }

            /// <summary>
            /// Let the UI thread go on.
            /// </summary>
            public void Dispose()
            {
                _release.Set();
            }
        }

        /// <summary>
        /// An STA thread running a WinForms message loop, with a WinFormsUiThread made on it.
        /// </summary>
        private sealed class UiThreadHarness : IDisposable
        {
            private readonly Thread _thread;
            private ApplicationContext _loop;

            /// <summary>The UI thread object under test.</summary>
            public WinFormsUiThread Ui { get; private set; }

            /// <summary>The managed id of the thread running the loop.</summary>
            public int UiThreadId { get; private set; }

            /// <summary>
            /// Start the loop's thread and wait until the UI thread object exists.
            /// </summary>
            public UiThreadHarness()
            {
                var ready = new ManualResetEventSlim();
                _thread = new Thread(() =>
                {
                    Ui = new WinFormsUiThread();
                    UiThreadId = Environment.CurrentManagedThreadId;
                    _loop = new ApplicationContext();
                    ready.Set();
                    Application.Run(_loop);
                    // As Program does once its main loop has ended.
                    Ui.Dispose();
                })
                {
                    IsBackground = true,
                    Name = "WinFormsUiThreadTests UI thread",
                };
                _thread.SetApartmentState(ApartmentState.STA);
                _thread.Start();
                if (!ready.Wait(kDeadline))
                    Assert.Fail("The test's UI thread did not start.");
            }

            /// <summary>
            /// End the message loop and wait for the thread to dispose the UI thread object.
            /// </summary>
            public void EndLoop()
            {
                if (!_thread.IsAlive)
                    return;
                Ui.BeginInvoke(() => _loop.ExitThread());
                if (!_thread.Join(kDeadline))
                    Assert.Fail("The test's UI thread did not end.");
            }

            /// <summary>
            /// End the loop if a test has not already done so.
            /// </summary>
            public void Dispose()
            {
                EndLoop();
            }
        }
    }
}
