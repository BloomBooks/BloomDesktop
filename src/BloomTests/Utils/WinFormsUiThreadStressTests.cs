using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Utils;
using NUnit.Framework;
using SIL.Reflection;

namespace BloomTests.Utils
{
    /// <summary>
    /// Tests of WinFormsUiThread under load: many worker threads at once, and the UI thread shutting
    /// down while they are busy. Each test runs a real WinForms message loop on an STA thread of its
    /// own, and asserts properties that must hold however the threads interleave.
    /// </summary>
    [TestFixture]
    public class WinFormsUiThreadStressTests
    {
        // How long any wait may take before the test gives up and fails. Only a deadline: every wait
        // ends as soon as its condition holds.
        private static readonly TimeSpan kDeadline = TimeSpan.FromSeconds(10);

        // How long to wait for a task that should already have completed, once nothing more can run
        // on the UI thread, before calling it pending for good. Only a deadline.
        private static readonly TimeSpan kPendingDeadline = TimeSpan.FromSeconds(3);

        private const int kWorkers = 8;

        /// <summary>
        /// Eight workers each make several hundred Invoke calls while another thread feeds the UI
        /// thread BeginInvoke work and a timer ticks there. Every call must run exactly once, on the
        /// UI thread, and return its own value.
        /// </summary>
        [Test]
        public void Invoke_ManyWorkersWhileUiThreadIsBusy_EveryCallRunsOnceOnUiThreadWithItsOwnValue()
        {
            const int callsPerWorker = 400;
            using var loop = new StressUiLoop();
            var ui = loop.Ui;
            // Written only on the UI thread.
            var runs = new int[kWorkers, callsPerWorker];
            var offUiThread = 0;
            var wrongValues = new ConcurrentQueue<string>();
            var workerFailures = new ConcurrentQueue<Exception>();

            var ticked = new ManualResetEventSlim();
            using var timer = ui.CreateTimer();
            timer.Interval = 1;
            timer.Tick += (sender, args) =>
            {
                if (Environment.CurrentManagedThreadId != loop.UiThreadId)
                    Interlocked.Increment(ref offUiThread);
                ticked.Set();
            };
            timer.Start();

            var stopFeeding = new ManualResetEventSlim();
            var beginInvokesQueued = 0;
            var beginInvokesRun = 0; // only on the UI thread
            var feeder = StartThread(
                "BeginInvoke feeder",
                workerFailures,
                () =>
                {
                    while (!stopFeeding.IsSet)
                    {
                        beginInvokesQueued++;
                        ui.BeginInvoke(() =>
                        {
                            if (Environment.CurrentManagedThreadId != loop.UiThreadId)
                                Interlocked.Increment(ref offUiThread);
                            beginInvokesRun++;
                        });
                        // Keep the queue from growing without bound.
                        if (beginInvokesQueued % 32 == 0)
                            ui.Invoke(() => { });
                    }
                }
            );

            var go = new ManualResetEventSlim();
            var workers = Enumerable
                .Range(0, kWorkers)
                .Select(w =>
                    StartThread(
                        $"worker {w}",
                        workerFailures,
                        () =>
                        {
                            go.Wait();
                            for (var i = 0; i < callsPerWorker; i++)
                            {
                                var call = i;
                                var value = ui.Invoke(() =>
                                {
                                    if (Environment.CurrentManagedThreadId != loop.UiThreadId)
                                        Interlocked.Increment(ref offUiThread);
                                    runs[w, call]++;
                                    return ExpectedValue(w, call);
                                });
                                if (value != ExpectedValue(w, call))
                                    wrongValues.Enqueue(
                                        $"worker {w} call {call} got {value}, expected {ExpectedValue(w, call)}"
                                    );
                            }
                        }
                    )
                )
                .ToArray();
            go.Set();

            JoinAll(workers, "a worker never finished its Invoke calls");
            stopFeeding.Set();
            JoinAll(new[] { feeder }, "the BeginInvoke feeder never stopped");
            Assert.That(workerFailures, Is.Empty, "a worker or the feeder threw");

            // Everything queued ahead of this has run once it returns.
            ui.Invoke(() => { });
            Assert.That(
                ui.Invoke(() => beginInvokesRun),
                Is.EqualTo(beginInvokesQueued),
                "every BeginInvoke action should have run exactly once"
            );
            Assert.That(wrongValues, Is.Empty, "a call returned a value that was not its own");
            var notOnce = new List<string>();
            var total = 0;
            for (var w = 0; w < kWorkers; w++)
            for (var i = 0; i < callsPerWorker; i++)
            {
                total += runs[w, i];
                if (runs[w, i] != 1)
                    notOnce.Add($"worker {w} call {i} ran {runs[w, i]} times");
            }
            Assert.That(notOnce, Is.Empty, "each action should run exactly once");
            Assert.That(
                total,
                Is.EqualTo(kWorkers * callsPerWorker),
                "total number of actions run"
            );
            Assert.That(ticked.Wait(kDeadline), Is.True, "the timer never ticked");
            Assert.That(
                Volatile.Read(ref offUiThread),
                Is.EqualTo(0),
                "every action and tick should run on the UI thread"
            );
        }

        /// <summary>
        /// Workers call Invoke in a loop while the UI thread, after some number of actions, ends its
        /// message loop and disposes the WinFormsUiThread as Program.EndUiThread does. Every worker
        /// must come out of Invoke; each call either returned its value with its action run exactly
        /// once, or threw ObjectDisposedException with its action never run; and no action runs once
        /// Dispose has returned. The scenario is repeated so that the shutdown lands at different
        /// points.
        /// </summary>
        [Test]
        public void Invoke_UiThreadShutsDownUnderLoad_EveryCallRunsOnceOrFailsWithoutRunning()
        {
            for (var iteration = 0; iteration < 50; iteration++)
                RunInvokeShutdownScenario(iteration);
        }

        /// <summary>
        /// Workers queue work with BeginInvoke while the UI thread ends its loop at once and is
        /// disposed. As the loop is torn down WinForms destroys the hidden control's window; a worker
        /// whose BeginInvoke is part way through must not make WinForms create a new window for the
        /// control on the worker's own thread, and Dispose on the UI thread must not throw. Repeated
        /// many times, since the window for the race is narrow.
        /// </summary>
        [Test]
        public void BeginInvoke_FromWorkersWhileLoopIsTornDown_HiddenWindowIsNeverMadeOffTheUiThread()
        {
            for (var iteration = 0; iteration < 200; iteration++)
            {
                var scenario = $"iteration {iteration}";
                var loop = new StressUiLoop();
                try
                {
                    var ui = loop.Ui;
                    var control = (Control)ReflectionHelper.GetField(ui, "_marshalingControl");
                    Assert.That(control, Is.Not.Null, "SANITY: the hidden control was not found");
                    var madeOnThreads = new ConcurrentQueue<int>();
                    ui.Invoke(() =>
                        control.HandleCreated += (sender, args) =>
                            madeOnThreads.Enqueue(Environment.CurrentManagedThreadId)
                    );
                    var failures = new ConcurrentQueue<Exception>();
                    var go = new ManualResetEventSlim();
                    var workers = Enumerable
                        .Range(0, kWorkers)
                        .Select(w =>
                            StartThread(
                                $"worker {w}",
                                failures,
                                () =>
                                {
                                    var callsAfterExit = new Random(iteration * 31 + w).Next(40);
                                    go.Wait();
                                    try
                                    {
                                        for (var i = 1; ; i++)
                                        {
                                            if (loop.ExitRequested && callsAfterExit-- <= 0)
                                                WaitForLoopToEnd(loop, scenario);
                                            ui.BeginInvoke(() => { });
                                            // Keep the queue from growing without bound.
                                            if (i % 8 == 0)
                                                ui.Invoke(() => { });
                                        }
                                    }
                                    catch (ObjectDisposedException) { }
                                }
                            )
                        )
                        .ToArray();
                    ui.BeginInvoke(loop.ExitLoopOnUiThread);
                    go.Set();
                    JoinAll(workers, $"{scenario}: a worker never got ObjectDisposedException");
                    Assert.That(
                        loop.Join(kDeadline),
                        Is.True,
                        $"{scenario}: the UI thread did not end"
                    );
                    Assert.That(failures, Is.Empty, $"{scenario}: a worker threw");
                    Assert.That(
                        loop.DisposeException,
                        Is.Null,
                        $"{scenario}: WinFormsUiThread.Dispose threw on the UI thread"
                    );
                    Assert.That(
                        madeOnThreads,
                        Is.All.EqualTo(loop.UiThreadId),
                        $"{scenario}: the hidden control's window was made on a worker thread (UI thread is {loop.UiThreadId})"
                    );
                }
                finally
                {
                    loop.Dispose();
                }
            }
        }

        /// <summary>
        /// Called by a worker once the loop has been asked to end and the worker has made its share of
        /// further calls. The loop only takes the quit message that ExitThread posts once its queue is
        /// empty, so workers that never pause would keep it running; each worker therefore stops after
        /// a different number of further calls, and waits here for the loop to end before its next call,
        /// which must then fail.
        /// </summary>
        private static void WaitForLoopToEnd(StressUiLoop loop, string scenario)
        {
            if (!loop.Join(kDeadline))
                throw new TimeoutException(
                    $"{scenario}: the loop did not end once the workers stopped calling"
                );
        }

        /// <summary>
        /// One run of the shutdown scenario for Invoke; <paramref name="iteration"/> picks how many
        /// actions run before the UI thread ends its loop.
        /// </summary>
        private static void RunInvokeShutdownScenario(int iteration)
        {
            var stopAfter = 1 + iteration * 37 % 500;
            var scenario = $"iteration {iteration}, loop ends after {stopAfter} actions";
            var loop = new StressUiLoop();
            try
            {
                var ui = loop.Ui;
                var actionsRun = 0; // only on the UI thread
                var lateRuns = 0;
                var offUiThread = 0;
                var calls = Enumerable.Range(0, kWorkers).Select(_ => new List<Call>()).ToArray();
                var unexpected = new ConcurrentQueue<string>();
                var failures = new ConcurrentQueue<Exception>();

                using var timer = ui.CreateTimer();
                timer.Interval = 1;
                timer.Tick += (sender, args) => { };
                timer.Start();

                var go = new ManualResetEventSlim();
                var feeder = StartThread(
                    "BeginInvoke feeder",
                    failures,
                    () =>
                    {
                        var queuedAfterExit = new Random(iteration * 31 + kWorkers).Next(200);
                        go.Wait();
                        var queued = 0;
                        try
                        {
                            while (true)
                            {
                                if (loop.ExitRequested && queuedAfterExit-- <= 0)
                                    WaitForLoopToEnd(loop, scenario);
                                ui.BeginInvoke(() =>
                                {
                                    if (loop.DisposeReturned)
                                        Interlocked.Increment(ref lateRuns);
                                });
                                if (++queued % 32 == 0)
                                    ui.Invoke(() => { });
                            }
                        }
                        catch (ObjectDisposedException) { }
                    }
                );
                var workers = Enumerable
                    .Range(0, kWorkers)
                    .Select(w =>
                        StartThread(
                            $"worker {w}",
                            failures,
                            () =>
                            {
                                var callsAfterExit = new Random(iteration * 31 + w).Next(40);
                                go.Wait();
                                for (var i = 0; ; i++)
                                {
                                    if (loop.ExitRequested && callsAfterExit-- <= 0)
                                        WaitForLoopToEnd(loop, scenario);
                                    var call = new Call { Expected = ExpectedValue(w, i) };
                                    calls[w].Add(call);
                                    try
                                    {
                                        call.Returned = ui.Invoke(() =>
                                        {
                                            if (loop.DisposeReturned)
                                                Interlocked.Increment(ref lateRuns);
                                            if (
                                                Environment.CurrentManagedThreadId
                                                != loop.UiThreadId
                                            )
                                                Interlocked.Increment(ref offUiThread);
                                            call.Runs++;
                                            if (++actionsRun == stopAfter)
                                                loop.ExitLoopOnUiThread();
                                            return call.Expected;
                                        });
                                        call.Outcome = CallOutcome.Returned;
                                    }
                                    catch (ObjectDisposedException)
                                    {
                                        call.Outcome = CallOutcome.Disposed;
                                        return;
                                    }
                                    catch (Exception e)
                                    {
                                        call.Outcome = CallOutcome.OtherException;
                                        unexpected.Enqueue(
                                            $"worker {w} call {i} threw {e.GetType().Name}: {e.Message}"
                                        );
                                        return;
                                    }
                                }
                            }
                        )
                    )
                    .ToArray();
                go.Set();

                JoinAll(
                    workers,
                    $"{scenario}: a worker was left waiting in Invoke after the UI thread shut down"
                );
                JoinAll(new[] { feeder }, $"{scenario}: the BeginInvoke feeder never stopped");
                Assert.That(
                    loop.Join(kDeadline),
                    Is.True,
                    $"{scenario}: the UI thread did not end"
                );
                Assert.That(
                    loop.DisposeException,
                    Is.Null,
                    $"{scenario}: WinFormsUiThread.Dispose threw on the UI thread"
                );
                Assert.That(loop.DisposeReturned, Is.True, $"SANITY ({scenario}): Dispose ran");
                Assert.That(failures, Is.Empty, $"{scenario}: a thread threw");
                Assert.That(unexpected, Is.Empty, $"{scenario}: Invoke threw something unexpected");

                var problems = new List<string>();
                var returned = 0;
                for (var w = 0; w < kWorkers; w++)
                {
                    var workerCalls = calls[w];
                    for (var i = 0; i < workerCalls.Count; i++)
                    {
                        var call = workerCalls[i];
                        if (call.Outcome == CallOutcome.Returned)
                        {
                            returned++;
                            if (call.Runs != 1)
                                problems.Add(
                                    $"worker {w} call {i} returned but its action ran {call.Runs} times"
                                );
                            if (call.Returned != call.Expected)
                                problems.Add(
                                    $"worker {w} call {i} returned {call.Returned}, not {call.Expected}"
                                );
                        }
                        else if (call.Outcome == CallOutcome.Disposed)
                        {
                            if (call.Runs != 0)
                                problems.Add(
                                    $"worker {w} call {i} threw ObjectDisposedException but its action ran {call.Runs} times"
                                );
                            if (i != workerCalls.Count - 1)
                                problems.Add(
                                    $"SANITY: worker {w} went on after ObjectDisposedException"
                                );
                        }
                    }
                    Assert.That(
                        workerCalls.Last().Outcome,
                        Is.EqualTo(CallOutcome.Disposed),
                        $"SANITY ({scenario}): worker {w} should have stopped on ObjectDisposedException"
                    );
                }
                Assert.That(problems, Is.Empty, scenario);
                Assert.That(
                    returned,
                    Is.GreaterThanOrEqualTo(stopAfter),
                    $"SANITY ({scenario}): at least the actions before the loop ended returned"
                );
                Assert.That(
                    lateRuns,
                    Is.EqualTo(0),
                    $"{scenario}: an action ran after Dispose returned"
                );
                Assert.That(
                    offUiThread,
                    Is.EqualTo(0),
                    $"{scenario}: an action ran off the UI thread"
                );
                Assert.DoesNotThrow(
                    timer.Dispose,
                    $"{scenario}: disposing a timer after the UI thread shut down"
                );
            }
            finally
            {
                loop.Dispose();
            }
        }

        /// <summary>
        /// Eight workers each start many async functions through InvokeAsync. Each function awaits
        /// either Task.Yield or a task that another thread completes. Every returned task must
        /// complete with its own value, and the code before and after each await must run on the UI
        /// thread.
        /// </summary>
        [Test]
        public void InvokeAsync_ManyWorkers_EveryContinuationOnUiThreadAndEveryTaskCompletes()
        {
            const int callsPerWorker = 150;
            using var loop = new StressUiLoop();
            var ui = loop.Ui;
            var failures = new ConcurrentQueue<Exception>();
            using var completer = new Completer();
            var asyncCalls = Enumerable
                .Range(0, kWorkers)
                .Select(_ => new List<AsyncCall>())
                .ToArray();

            var go = new ManualResetEventSlim();
            var workers = Enumerable
                .Range(0, kWorkers)
                .Select(w =>
                    StartThread(
                        $"worker {w}",
                        failures,
                        () =>
                        {
                            go.Wait();
                            for (var i = 0; i < callsPerWorker; i++)
                            {
                                var call = new AsyncCall
                                {
                                    Expected = ExpectedValue(w, i),
                                    UseYield = i % 2 == 0,
                                };
                                call.Task = ui.InvokeAsync(() => call.Run(completer, null));
                                asyncCalls[w].Add(call);
                            }
                        }
                    )
                )
                .ToArray();
            go.Set();
            JoinAll(workers, "a worker never finished its InvokeAsync calls");
            Assert.That(failures, Is.Empty, "a worker threw");

            var all = asyncCalls.SelectMany(c => c).ToList();
            Assert.That(all.Count, Is.EqualTo(kWorkers * callsPerWorker), "SANITY: calls made");
            Assert.That(
                Task.WaitAll(all.Select(c => (Task)c.Task).ToArray(), kDeadline),
                Is.True,
                $"{all.Count(c => !c.Task.IsCompleted)} of {all.Count} tasks never completed"
            );
            var problems = new List<string>();
            foreach (var call in all)
            {
                if (call.Task.Status != TaskStatus.RanToCompletion)
                    problems.Add($"{call.Expected}: task ended {call.Task.Status}");
                else if (call.Task.Result != call.Expected)
                    problems.Add($"{call.Expected}: task returned {call.Task.Result}");
                if (call.Starts != 1 || call.Continues != 1)
                    problems.Add(
                        $"{call.Expected}: started {call.Starts} times, continued {call.Continues} times"
                    );
                if (call.StartThread != loop.UiThreadId || call.ContinueThread != loop.UiThreadId)
                    problems.Add(
                        $"{call.Expected}: started on thread {call.StartThread}, continued on {call.ContinueThread}, UI thread is {loop.UiThreadId}"
                    );
            }
            Assert.That(problems, Is.Empty);
        }

        /// <summary>
        /// A function started by InvokeAsync is suspended in an await when the UI thread ends its
        /// loop and is disposed. With <paramref name="awaitYield"/> its continuation is already queued
        /// when the loop ends; otherwise the task it awaits is completed by another thread once the
        /// UI thread has shut down. Either way the task that InvokeAsync returned must complete,
        /// successfully or with ObjectDisposedException, since nothing more can run on the UI thread.
        /// </summary>
        [TestCase(true)]
        [TestCase(false)]
        public void InvokeAsync_UiThreadShutsDownWhileFunctionAwaits_TaskStillCompletes(
            bool awaitYield
        )
        {
            using var loop = new StressUiLoop();
            var ui = loop.Ui;
            var continued = false;
            var awaited = new TaskCompletionSource<bool>();
            var task = ui.InvokeAsync(async () =>
            {
                loop.ExitLoopOnUiThread();
                if (awaitYield)
                    await Task.Yield();
                else
                    await awaited.Task;
                continued = true;
            });
            Assert.That(loop.Join(kDeadline), Is.True, "the UI thread did not end");
            Assert.That(loop.DisposeReturned, Is.True, "SANITY: the UI thread object was disposed");
            Assert.That(
                continued,
                Is.False,
                "SANITY: the function was still suspended at shutdown"
            );
            awaited.SetResult(true);

            Assert.That(
                ((IAsyncResult)task).AsyncWaitHandle.WaitOne(kPendingDeadline),
                Is.True,
                $"the task that InvokeAsync returned is still {task.Status} after the UI thread shut down; whoever awaits it waits forever (continued: {continued})"
            );
            if (task.IsFaulted)
                Assert.That(task.Exception.InnerException, Is.TypeOf<ObjectDisposedException>());
        }

        /// <summary>
        /// Workers call InvokeAsync in a loop, each function awaiting Task.Yield or a task that
        /// another thread completes, while the UI thread, after some number of functions have
        /// started, ends its loop and is disposed. Every task returned must complete: successfully,
        /// with its own value and with its code before and after the await run once on the UI
        /// thread, or with ObjectDisposedException and its code after the await never run. None may
        /// be left pending. Repeated so that the shutdown lands at different points.
        /// </summary>
        [Test]
        public void InvokeAsync_UiThreadShutsDownUnderLoad_EveryTaskCompletes()
        {
            for (var iteration = 0; iteration < 20; iteration++)
                RunInvokeAsyncShutdownScenario(iteration);
        }

        /// <summary>
        /// One run of the shutdown scenario for InvokeAsync; <paramref name="iteration"/> picks how
        /// many functions start before the UI thread ends its loop.
        /// </summary>
        private static void RunInvokeAsyncShutdownScenario(int iteration)
        {
            var stopAfter = 1 + iteration * 37 % 300;
            var scenario = $"iteration {iteration}, loop ends after {stopAfter} functions start";
            var loop = new StressUiLoop();
            var completer = new Completer();
            try
            {
                var ui = loop.Ui;
                var started = 0; // only on the UI thread
                var failures = new ConcurrentQueue<Exception>();
                var asyncCalls = Enumerable
                    .Range(0, kWorkers)
                    .Select(_ => new List<AsyncCall>())
                    .ToArray();
                Action onStart = () =>
                {
                    if (++started == stopAfter)
                        loop.ExitLoopOnUiThread();
                };
                var go = new ManualResetEventSlim();
                var workers = Enumerable
                    .Range(0, kWorkers)
                    .Select(w =>
                        StartThread(
                            $"worker {w}",
                            failures,
                            () =>
                            {
                                var callsAfterExit = new Random(iteration * 31 + w).Next(40);
                                go.Wait();
                                for (var i = 0; ; i++)
                                {
                                    if (loop.ExitRequested && callsAfterExit-- <= 0)
                                        WaitForLoopToEnd(loop, scenario);
                                    var call = new AsyncCall
                                    {
                                        Expected = ExpectedValue(w, i),
                                        UseYield = (i + w) % 2 == 0,
                                    };
                                    asyncCalls[w].Add(call);
                                    call.Task = ui.InvokeAsync(() => call.Run(completer, onStart));
                                    if (
                                        call.Task.IsFaulted
                                        && call.Task.Exception.InnerException
                                            is ObjectDisposedException
                                    )
                                        return;
                                }
                            }
                        )
                    )
                    .ToArray();
                go.Set();
                JoinAll(workers, $"{scenario}: a worker was left waiting in InvokeAsync");
                Assert.That(
                    loop.Join(kDeadline),
                    Is.True,
                    $"{scenario}: the UI thread did not end"
                );
                Assert.That(
                    loop.DisposeException,
                    Is.Null,
                    $"{scenario}: WinFormsUiThread.Dispose threw on the UI thread"
                );
                Assert.That(failures, Is.Empty, $"{scenario}: a worker threw");
                // Complete every task that a function still awaits, now that the UI thread is gone.
                completer.Dispose();

                var all = asyncCalls.SelectMany(c => c).ToList();
                Task.WaitAll(
                    all.Select(c => c.Task.ContinueWith(_ => { })).ToArray(),
                    kPendingDeadline
                );
                var pending = all.Where(c => !c.Task.IsCompleted).ToList();
                Assert.That(
                    pending.Count,
                    Is.EqualTo(0),
                    $"{scenario}: {pending.Count} of {all.Count} tasks never completed after the UI thread shut down ({pending.Count(c => c.UseYield)} awaiting Task.Yield, {pending.Count(c => !c.UseYield)} awaiting a task completed by another thread; {pending.Count(c => c.Starts == 1)} had started)"
                );
                var problems = new List<string>();
                foreach (var call in all)
                {
                    if (call.Task.Status == TaskStatus.RanToCompletion)
                    {
                        if (call.Task.Result != call.Expected)
                            problems.Add($"{call.Expected}: task returned {call.Task.Result}");
                        if (call.Starts != 1 || call.Continues != 1)
                            problems.Add(
                                $"{call.Expected}: completed, but started {call.Starts} times and continued {call.Continues} times"
                            );
                        if (
                            call.StartThread != loop.UiThreadId
                            || call.ContinueThread != loop.UiThreadId
                        )
                            problems.Add(
                                $"{call.Expected}: started on thread {call.StartThread}, continued on {call.ContinueThread}, UI thread is {loop.UiThreadId}"
                            );
                    }
                    else if (call.Task.IsFaulted)
                    {
                        if (!(call.Task.Exception.InnerException is ObjectDisposedException))
                            problems.Add(
                                $"{call.Expected}: failed with {call.Task.Exception.InnerException}"
                            );
                        if (call.Continues != 0)
                            problems.Add(
                                $"{call.Expected}: failed, but its code after the await ran"
                            );
                    }
                    else
                        problems.Add($"{call.Expected}: task ended {call.Task.Status}");
                }
                Assert.That(problems, Is.Empty, scenario);
            }
            finally
            {
                completer.Dispose();
                loop.Dispose();
            }
        }

        /// <summary>
        /// Several workers call Start, Stop and set Interval on shared timers while they tick. Each
        /// timer must end as the last call made on it left it: ticking after a last Start, silent
        /// after a last Stop. Then workers dispose the timers while others still call Start on them;
        /// once a Dispose has been applied on the UI thread, the timer must never tick again.
        /// </summary>
        [Test]
        public void Timers_ManyWorkersStartStopAndDispose_EachEndsAsItsLastCallLeftIt()
        {
            const int timerCount = 6;
            const int opsPerWorker = 300;
            const int maxInterval = 15;
            using var loop = new StressUiLoop();
            var ui = loop.Ui;
            var failures = new ConcurrentQueue<Exception>();
            var offUiThread = 0;
            var timers = Enumerable
                .Range(0, timerCount)
                .Select(k =>
                {
                    var t = new TimerUnderTest { Timer = ui.CreateTimer() };
                    t.Timer.Tick += (sender, args) =>
                    {
                        if (Environment.CurrentManagedThreadId != loop.UiThreadId)
                            Interlocked.Increment(ref offUiThread);
                        t.Ticks++;
                        if (t.DisposeApplied)
                            t.TicksAfterDispose++;
                        t.Ticked.Set();
                    };
                    return t;
                })
                .ToArray();

            // Phase one: Start, Stop and Interval from every worker on every timer.
            var go = new ManualResetEventSlim();
            var workers = Enumerable
                .Range(0, kWorkers)
                .Select(w =>
                    StartThread(
                        $"worker {w}",
                        failures,
                        () =>
                        {
                            var random = new Random(w);
                            go.Wait();
                            for (var i = 0; i < opsPerWorker; i++)
                            {
                                var t = timers[random.Next(timerCount)];
                                var op = random.Next(3);
                                // The lock makes "the last call made" well defined; the UI thread
                                // applies the queued calls, and ticks, while other workers go on.
                                lock (t.Lock)
                                {
                                    switch (op)
                                    {
                                        case 0:
                                            t.Timer.Start();
                                            t.LastCallWasStart = true;
                                            break;
                                        case 1:
                                            t.Timer.Stop();
                                            t.LastCallWasStart = false;
                                            break;
                                        default:
                                            var interval = 1 + random.Next(maxInterval);
                                            t.Timer.Interval = interval;
                                            t.LastInterval = interval;
                                            break;
                                    }
                                }
                            }
                        }
                    )
                )
                .ToArray();
            go.Set();
            JoinAll(workers, "a worker never finished changing the timers");
            Assert.That(failures, Is.Empty, "a worker threw");

            // Everything queued ahead of this has run once it returns.
            ui.Invoke(() =>
            {
                foreach (var t in timers)
                    t.Ticked.Reset();
            });
            for (var k = 0; k < timerCount; k++)
            {
                var t = timers[k];
                var underlying = (System.Windows.Forms.Timer)
                    ReflectionHelper.GetField(t.Timer, "_timer");
                Assert.That(underlying, Is.Not.Null, "SANITY: the WinForms Timer was not found");
                Assert.That(
                    t.Timer.Enabled,
                    Is.EqualTo(t.LastCallWasStart),
                    $"timer {k}: Enabled should report the last call"
                );
                Assert.That(
                    ui.Invoke(() => underlying.Enabled),
                    Is.EqualTo(t.LastCallWasStart),
                    $"timer {k}: the WinForms timer should be as the last call left it"
                );
                if (t.LastInterval != 0)
                    Assert.That(
                        ui.Invoke(() => underlying.Interval),
                        Is.EqualTo(t.LastInterval),
                        $"timer {k}: the WinForms timer should have the interval last set"
                    );
            }
            Assert.That(
                timers.Count(t => t.LastCallWasStart),
                Is.InRange(1, timerCount - 1),
                "SANITY: some timers should end started and some stopped"
            );
            var ticksAfterLastCall = ui.Invoke(() => timers.Select(t => t.Ticks).ToArray());
            for (var k = 0; k < timerCount; k++)
                if (timers[k].LastCallWasStart)
                    Assert.That(
                        timers[k].Ticked.Wait(kDeadline),
                        Is.True,
                        $"timer {k}: its last call was Start, but it never ticked"
                    );
            WaitForClockTicks(ui, maxInterval * 3, 3);
            var ticksNow = ui.Invoke(() => timers.Select(t => t.Ticks).ToArray());
            for (var k = 0; k < timerCount; k++)
                if (!timers[k].LastCallWasStart)
                    Assert.That(
                        ticksNow[k],
                        Is.EqualTo(ticksAfterLastCall[k]),
                        $"timer {k}: its last call was Stop, but it ticked"
                    );

            // Phase two: each timer is disposed by one worker while the others keep starting it.
            var disposer = Enumerable.Range(0, timerCount).Select(k => k % kWorkers).ToArray();
            var go2 = new ManualResetEventSlim();
            workers = Enumerable
                .Range(0, kWorkers)
                .Select(w =>
                    StartThread(
                        $"worker {w}",
                        failures,
                        () =>
                        {
                            var random = new Random(100 + w);
                            go2.Wait();
                            var disposeAt = Enumerable
                                .Range(0, timerCount)
                                .Where(k => disposer[k] == w)
                                .ToDictionary(k => k, k => random.Next(opsPerWorker));
                            for (var i = 0; i < opsPerWorker; i++)
                            {
                                foreach (var pair in disposeAt.Where(p => p.Value == i).ToList())
                                {
                                    var toDispose = timers[pair.Key];
                                    toDispose.Timer.Dispose();
                                    // The queue is first in, first out, so the Dispose ahead of
                                    // this has been applied once it runs.
                                    ui.Invoke(() => toDispose.DisposeApplied = true);
                                }
                                var t = timers[random.Next(timerCount)];
                                if (random.Next(4) == 0)
                                    t.Timer.Interval = 1 + random.Next(maxInterval);
                                else
                                    t.Timer.Start();
                            }
                        }
                    )
                )
                .ToArray();
            go2.Set();
            JoinAll(workers, "a worker never finished disposing the timers");
            Assert.That(failures, Is.Empty, "a worker threw while timers were disposed");
            Assert.That(
                ui.Invoke(() => timers.All(t => t.DisposeApplied)),
                Is.True,
                "SANITY: every timer was disposed"
            );
            Assert.That(
                timers.Select(t => t.Timer.Enabled),
                Is.All.False,
                "a disposed timer must report stopped, even after later calls to Start"
            );
            WaitForClockTicks(ui, maxInterval * 3, 3);
            var afterDispose = ui.Invoke(() => timers.Select(t => t.TicksAfterDispose).ToArray());
            Assert.That(
                afterDispose,
                Is.All.EqualTo(0),
                "a timer ticked after its Dispose was applied on the UI thread"
            );
            Assert.That(
                Volatile.Read(ref offUiThread),
                Is.EqualTo(0),
                "every tick should be on the UI thread"
            );
        }

        /// <summary>
        /// Workers add handlers to Idle and remove them again while the loop runs and other workers
        /// do the same. Each handler added is called, on the UI thread; once its removal has been
        /// applied on the UI thread it is never called again.
        /// </summary>
        [Test]
        public void Idle_ManyWorkersAddAndRemoveHandlers_RemovedHandlerIsNeverCalledAgain()
        {
            const int cyclesPerWorker = 40;
            using var loop = new StressUiLoop();
            var ui = loop.Ui;
            var failures = new ConcurrentQueue<Exception>();
            var offUiThread = 0;
            var handlers = Enumerable
                .Range(0, kWorkers)
                .Select(_ => new List<IdleHandlerUnderTest>())
                .ToArray();
            var go = new ManualResetEventSlim();
            var workers = Enumerable
                .Range(0, kWorkers)
                .Select(w =>
                    StartThread(
                        $"worker {w}",
                        failures,
                        () =>
                        {
                            go.Wait();
                            for (var i = 0; i < cyclesPerWorker; i++)
                            {
                                var h = new IdleHandlerUnderTest { WaitedForCall = i % 4 == 0 };
                                handlers[w].Add(h);
                                EventHandler handler = (sender, args) =>
                                {
                                    if (Environment.CurrentManagedThreadId != loop.UiThreadId)
                                        Interlocked.Increment(ref offUiThread);
                                    h.Calls++;
                                    if (h.RemovalApplied)
                                        h.CallsAfterRemoval++;
                                    h.Called.Set();
                                };
                                ui.Idle += handler;
                                if (h.WaitedForCall)
                                {
                                    var deadline = DateTime.UtcNow + kDeadline;
                                    // Give the UI thread work, so that its queue empties again and
                                    // it raises Idle; stop as soon as the handler has been called.
                                    while (!h.Called.IsSet)
                                    {
                                        if (DateTime.UtcNow > deadline)
                                            throw new TimeoutException(
                                                $"worker {w} cycle {i}: the added Idle handler was never called"
                                            );
                                        ui.Invoke(() => { });
                                        h.Called.Wait(TimeSpan.FromMilliseconds(20));
                                    }
                                }
                                ui.Idle -= handler;
                                // The removal is queued; once this has run, so has the removal.
                                ui.Invoke(() => h.RemovalApplied = true);
                            }
                        }
                    )
                )
                .ToArray();
            go.Set();
            JoinAll(workers, "a worker never finished adding and removing Idle handlers");
            Assert.That(failures, Is.Empty, "a worker threw");

            WaitForIdleEvents(ui, 5);
            var all = handlers.SelectMany(h => h).ToList();
            Assert.That(
                all.Count,
                Is.EqualTo(kWorkers * cyclesPerWorker),
                "SANITY: handlers added"
            );
            Assert.That(
                ui.Invoke(() => all.Where(h => h.CallsAfterRemoval > 0).Count()),
                Is.EqualTo(0),
                "a handler was called after its removal had been applied"
            );
            Assert.That(
                all.Where(h => h.WaitedForCall).All(h => h.Called.IsSet),
                Is.True,
                "SANITY: every handler waited for was called"
            );
            Assert.That(
                Volatile.Read(ref offUiThread),
                Is.EqualTo(0),
                "every call should be on the UI thread"
            );
        }

        /// <summary>
        /// The value that call <paramref name="call"/> of worker <paramref name="worker"/> returns.
        /// </summary>
        private static int ExpectedValue(int worker, int call)
        {
            return worker * 1_000_000 + call;
        }

        /// <summary>
        /// Start a background thread that runs <paramref name="body"/> and puts any exception it
        /// throws in <paramref name="failures"/>.
        /// </summary>
        private static Thread StartThread(
            string name,
            ConcurrentQueue<Exception> failures,
            Action body
        )
        {
            var thread = new Thread(() =>
            {
                try
                {
                    body();
                }
                catch (Exception e)
                {
                    failures.Enqueue(e);
                }
            })
            {
                IsBackground = true,
                Name = "WinFormsUiThreadStressTests " + name,
            };
            thread.Start();
            return thread;
        }

        /// <summary>
        /// Wait for every thread to end, failing with <paramref name="message"/> and the names of
        /// those still running if any is still running at the deadline.
        /// </summary>
        private static void JoinAll(IEnumerable<Thread> threads, string message)
        {
            var deadline = DateTime.UtcNow + kDeadline;
            var stuck = new List<string>();
            foreach (var thread in threads)
            {
                var left = deadline - DateTime.UtcNow;
                if (!thread.Join(left < TimeSpan.Zero ? TimeSpan.Zero : left))
                    stuck.Add(thread.Name);
            }
            Assert.That(stuck, Is.Empty, message);
        }

        /// <summary>
        /// Once the UI thread has run everything queued so far, wait for a new timer with the given
        /// interval to tick <paramref name="howMany"/> times.
        /// </summary>
        private static void WaitForClockTicks(IUiThread ui, int interval, int howMany)
        {
            // Everything queued ahead of this has run once it returns.
            ui.Invoke(() => { });
            var clockTicks = 0;
            var clockDone = new ManualResetEventSlim();
            using var clock = ui.CreateTimer();
            clock.Interval = interval;
            clock.Tick += (sender, args) =>
            {
                if (++clockTicks == howMany)
                {
                    clock.Stop();
                    clockDone.Set();
                }
            };
            clock.Start();
            Assert.That(clockDone.Wait(kDeadline), Is.True, "the clock timer never ticked enough");
        }

        /// <summary>
        /// Wait until the UI thread has raised Idle at least <paramref name="howMany"/> more times,
        /// giving it work each time so that its queue fills and empties again.
        /// </summary>
        private static void WaitForIdleEvents(IUiThread ui, int howMany)
        {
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

        /// <summary>How an Invoke call ended.</summary>
        private enum CallOutcome
        {
            NotFinished,
            Returned,
            Disposed,
            OtherException,
        }

        /// <summary>
        /// One Invoke call made by a worker. Runs is written only on the UI thread; read it once that
        /// thread has ended.
        /// </summary>
        private sealed class Call
        {
            public int Expected;
            public int Returned;
            public int Runs;
            public CallOutcome Outcome;
        }

        /// <summary>
        /// One InvokeAsync call made by a worker, and the async function it passed.
        /// </summary>
        private sealed class AsyncCall
        {
            public int Expected;
            public bool UseYield;
            public Task<int> Task;
            public volatile int Starts;
            public volatile int Continues;
            public volatile int StartThread = -1;
            public volatile int ContinueThread = -1;

            /// <summary>
            /// The function: record the thread, await Task.Yield or a task that
            /// <paramref name="completer"/> completes from its own thread, record the thread again.
            /// <paramref name="onStart"/>, if given, runs as the function starts.
            /// </summary>
            public async Task<int> Run(Completer completer, Action onStart)
            {
                StartThread = Environment.CurrentManagedThreadId;
                Starts++;
                onStart?.Invoke();
                if (UseYield)
                    await System.Threading.Tasks.Task.Yield();
                else
                    await completer.Next();
                ContinueThread = Environment.CurrentManagedThreadId;
                Continues++;
                return Expected;
            }
        }

        /// <summary>
        /// A thread that completes, in order, each task handed out by <see cref="Next"/>.
        /// </summary>
        private sealed class Completer : IDisposable
        {
            private readonly BlockingCollection<TaskCompletionSource<bool>> _pending =
                new BlockingCollection<TaskCompletionSource<bool>>();
            private readonly Thread _thread;

            /// <summary>Start the completing thread.</summary>
            public Completer()
            {
                _thread = new Thread(() =>
                {
                    foreach (var source in _pending.GetConsumingEnumerable())
                        source.SetResult(true);
                })
                {
                    IsBackground = true,
                    Name = "WinFormsUiThreadStressTests completer",
                };
                _thread.Start();
            }

            /// <summary>A task that the completing thread will complete.</summary>
            public Task Next()
            {
                var source = new TaskCompletionSource<bool>();
                _pending.Add(source);
                return source.Task;
            }

            /// <summary>
            /// Complete every task handed out so far and stop the thread.
            /// </summary>
            public void Dispose()
            {
                if (!_pending.IsAddingCompleted)
                    _pending.CompleteAdding();
                if (!_thread.Join(kDeadline))
                    Assert.Fail("The completer thread did not finish.");
            }
        }

        /// <summary>
        /// A timer that workers share, and what the test knows about it.
        /// </summary>
        private sealed class TimerUnderTest
        {
            public IUiTimer Timer;
            public readonly object Lock = new object();
            public bool LastCallWasStart;
            public int LastInterval;
            public readonly ManualResetEventSlim Ticked = new ManualResetEventSlim();

            // Only on the UI thread.
            public int Ticks;
            public bool DisposeApplied;
            public int TicksAfterDispose;
        }

        /// <summary>
        /// An Idle handler added by a worker, and what happened to it. Calls and the flags are
        /// written only on the UI thread.
        /// </summary>
        private sealed class IdleHandlerUnderTest
        {
            public bool WaitedForCall;
            public int Calls;
            public int CallsAfterRemoval;
            public bool RemovalApplied;
            public readonly ManualResetEventSlim Called = new ManualResetEventSlim();
        }

        /// <summary>
        /// An STA thread running a WinForms message loop, with a WinFormsUiThread made on it. Once the
        /// loop ends the thread disposes the WinFormsUiThread, as Program.EndUiThread does.
        /// </summary>
        private sealed class StressUiLoop : IDisposable
        {
            private readonly Thread _thread;
            private ApplicationContext _loop;
            private volatile bool _disposeReturned;

            /// <summary>The UI thread object under test.</summary>
            public WinFormsUiThread Ui { get; private set; }

            /// <summary>The managed id of the thread running the loop.</summary>
            public int UiThreadId { get; private set; }

            /// <summary>True once the UI thread's call to Dispose has returned.</summary>
            public bool DisposeReturned => _disposeReturned;

            private volatile bool _exitRequested;

            /// <summary>True once <see cref="ExitLoopOnUiThread"/> has been called.</summary>
            public bool ExitRequested => _exitRequested;

            /// <summary>
            /// What the UI thread's call to WinFormsUiThread.Dispose threw, if anything. Caught so that
            /// it fails the test instead of taking the test host down.
            /// </summary>
            public volatile Exception DisposeException;

            /// <summary>
            /// Start the loop's thread and wait until the UI thread object exists.
            /// </summary>
            public StressUiLoop()
            {
                var ready = new ManualResetEventSlim();
                _thread = new Thread(() =>
                {
                    Ui = new WinFormsUiThread();
                    UiThreadId = Environment.CurrentManagedThreadId;
                    _loop = new ApplicationContext();
                    ready.Set();
                    Application.Run(_loop);
                    // As Program.EndUiThread does once the main loop has ended.
                    try
                    {
                        Ui.Dispose();
                    }
                    catch (Exception e)
                    {
                        DisposeException = e;
                    }
                    _disposeReturned = true;
                })
                {
                    IsBackground = true,
                    Name = "WinFormsUiThreadStressTests UI thread",
                };
                _thread.SetApartmentState(ApartmentState.STA);
                _thread.Start();
                if (!ready.Wait(kDeadline))
                    Assert.Fail("The test's UI thread did not start.");
            }

            /// <summary>
            /// End the message loop once the current message has been handled. Call it on the UI
            /// thread.
            /// </summary>
            public void ExitLoopOnUiThread()
            {
                _exitRequested = true;
                _loop.ExitThread();
            }

            /// <summary>
            /// Wait for the loop's thread to end, which it does once it has disposed the UI thread
            /// object.
            /// </summary>
            public bool Join(TimeSpan timeout)
            {
                return _thread.Join(timeout);
            }

            /// <summary>
            /// End the loop if it is still running, and wait for the thread to end.
            /// </summary>
            public void Dispose()
            {
                if (!_thread.IsAlive)
                    return;
                try
                {
                    Ui.BeginInvoke(() => _loop.ExitThread());
                }
                catch (ObjectDisposedException)
                {
                    // The loop has already ended.
                }
                if (!_thread.Join(kDeadline))
                    Assert.Fail("The test's UI thread did not end.");
            }
        }
    }
}
