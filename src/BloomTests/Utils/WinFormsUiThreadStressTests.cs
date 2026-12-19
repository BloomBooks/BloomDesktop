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
using static BloomTests.Utils.WinFormsUiThreadLoop;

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
            using var loop = new WinFormsUiThreadLoop();
            var ui = loop.Ui;
            // Written only on the UI thread.
            var runs = new int[kWorkers, callsPerWorker];
            var wrongValues = new ConcurrentQueue<string>();
            var workerFailures = new ConcurrentQueue<Exception>();

            var ticked = new ManualResetEventSlim();
            using var timer = ui.CreateTimer();
            timer.Interval = 1;
            timer.Tick += (sender, args) =>
            {
                loop.NoteWhetherOnUiThread();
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
                            loop.NoteWhetherOnUiThread();
                            beginInvokesRun++;
                        });
                        // Keep the queue from growing without bound.
                        if (beginInvokesQueued % 32 == 0)
                            ui.Invoke(() => { });
                    }
                }
            );

            var workers = StartWorkers(
                workerFailures,
                w =>
                {
                    for (var i = 0; i < callsPerWorker; i++)
                    {
                        var call = i;
                        var value = ui.Invoke(() =>
                        {
                            loop.NoteWhetherOnUiThread();
                            runs[w, call]++;
                            return ExpectedValue(w, call);
                        });
                        if (value != ExpectedValue(w, call))
                            wrongValues.Enqueue(
                                $"worker {w} call {call} got {value}, expected {ExpectedValue(w, call)}"
                            );
                    }
                }
            );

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
            for (var w = 0; w < kWorkers; w++)
            for (var i = 0; i < callsPerWorker; i++)
            {
                if (runs[w, i] != 1)
                    notOnce.Add($"worker {w} call {i} ran {runs[w, i]} times");
            }
            Assert.That(notOnce, Is.Empty, "each action should run exactly once");
            Assert.That(ticked.Wait(kDeadline), Is.True, "the timer never ticked");
            Assert.That(
                loop.OffUiThreadCount,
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
                var loop = new WinFormsUiThreadLoop();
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
                    var workers = StartWorkers(
                        failures,
                        w =>
                        {
                            var beforeCall = MakeWaitForLoopEndAfterExit(
                                loop,
                                iteration * 31 + w,
                                40,
                                scenario
                            );
                            try
                            {
                                for (var i = 1; ; i++)
                                {
                                    beforeCall();
                                    ui.BeginInvoke(() => { });
                                    // Keep the queue from growing without bound.
                                    if (i % 8 == 0)
                                        ui.Invoke(() => { });
                                }
                            }
                            catch (ObjectDisposedException) { }
                        },
                        justBeforeRelease: () => ui.BeginInvoke(loop.ExitLoopOnUiThread)
                    );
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
        /// Make the action that a worker runs before each of its calls while the loop may be ending.
        /// The loop only takes the quit message that ExitThread posts once its queue is empty, so
        /// workers that never pause would keep it running. Once the loop has been asked to end, the
        /// action therefore lets a number of further calls through (fewer than
        /// <paramref name="maxCallsAfterExit"/>, chosen at random from <paramref name="seed"/>, so
        /// that each worker stops at a different point), and then waits for the loop to end, after
        /// which the worker's next call must fail.
        /// </summary>
        private static Action MakeWaitForLoopEndAfterExit(
            WinFormsUiThreadLoop loop,
            int seed,
            int maxCallsAfterExit,
            string scenario
        )
        {
            var callsAfterExit = new Random(seed).Next(maxCallsAfterExit);
            return () =>
            {
                if (loop.ExitRequested && callsAfterExit-- <= 0 && !loop.Join(kDeadline))
                    throw new TimeoutException(
                        $"{scenario}: the loop did not end once the workers stopped calling"
                    );
            };
        }

        /// <summary>
        /// One run of the shutdown scenario for Invoke; <paramref name="iteration"/> picks how many
        /// actions run before the UI thread ends its loop.
        /// </summary>
        private static void RunInvokeShutdownScenario(int iteration)
        {
            var stopAfter = 1 + iteration * 37 % 500;
            var scenario = $"iteration {iteration}, loop ends after {stopAfter} actions";
            var loop = new WinFormsUiThreadLoop();
            try
            {
                var ui = loop.Ui;
                var actionsRun = 0; // only on the UI thread
                var lateRuns = 0;
                var calls = Enumerable.Range(0, kWorkers).Select(_ => new List<Call>()).ToArray();
                var failures = new ConcurrentQueue<Exception>();

                using var timer = ui.CreateTimer();
                timer.Interval = 1;
                timer.Tick += (sender, args) => { };
                timer.Start();

                var feeder = StartThread(
                    "BeginInvoke feeder",
                    failures,
                    () =>
                    {
                        var beforeCall = MakeWaitForLoopEndAfterExit(
                            loop,
                            iteration * 31 + kWorkers,
                            200,
                            scenario
                        );
                        var queued = 0;
                        try
                        {
                            while (true)
                            {
                                beforeCall();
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
                // A worker stops on ObjectDisposedException; anything else it throws goes to
                // failures.
                var workers = StartWorkers(
                    failures,
                    w =>
                    {
                        var beforeCall = MakeWaitForLoopEndAfterExit(
                            loop,
                            iteration * 31 + w,
                            40,
                            scenario
                        );
                        for (var i = 0; ; i++)
                        {
                            beforeCall();
                            var call = new Call { Expected = ExpectedValue(w, i) };
                            calls[w].Add(call);
                            try
                            {
                                call.Returned = ui.Invoke(() =>
                                {
                                    if (loop.DisposeReturned)
                                        Interlocked.Increment(ref lateRuns);
                                    loop.NoteWhetherOnUiThread();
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
                        }
                    }
                );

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
                        else if (call.Runs != 0)
                            problems.Add(
                                $"worker {w} call {i} threw ObjectDisposedException but its action ran {call.Runs} times"
                            );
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
                    loop.OffUiThreadCount,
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
            using var loop = new WinFormsUiThreadLoop();
            var ui = loop.Ui;
            var failures = new ConcurrentQueue<Exception>();
            using var completer = new Completer();
            var asyncCalls = Enumerable
                .Range(0, kWorkers)
                .Select(_ => new List<AsyncCall>())
                .ToArray();

            var workers = StartWorkers(
                failures,
                w =>
                {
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
            );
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
        /// A function that InvokeAsync starts finishes without awaiting anything, and as it finishes
        /// asks the loop to end, so that Dispose runs on the UI thread while the worker that called
        /// InvokeAsync is still waking up from its wait. Whenever the function finished, the returned
        /// task must carry the function's own outcome (its result, or the exception that it returns
        /// in its task or throws before it has one), never ObjectDisposedException. Repeated many
        /// times, since which comes first varies from run to run.
        /// </summary>
        [TestCase(FunctionEnding.ReturnsResult)]
        [TestCase(FunctionEnding.ReturnsFailedTask)]
        [TestCase(FunctionEnding.Throws)]
        public void InvokeAsync_FunctionFinishesJustBeforeShutdown_TaskKeepsTheFunctionsOutcome(
            FunctionEnding ending
        )
        {
            const int repeats = 200;
            var problems = new List<string>();
            var finishedCount = 0;
            for (var iteration = 0; iteration < repeats; iteration++)
                RunFunctionFinishesJustBeforeShutdown(
                    iteration,
                    ending,
                    // In every other run the worker and the UI thread share one processor, the UI
                    // thread at a higher priority, so the UI thread goes on to end its loop and
                    // Dispose before the worker wakes. In the others the two run freely.
                    shareOneProcessor: iteration % 2 == 0,
                    problems,
                    ref finishedCount
                );
            Assert.That(finishedCount, Is.EqualTo(repeats), "SANITY: the function ran every time");
            Assert.That(
                problems,
                Is.Empty,
                $"{problems.Count} of {repeats} finished functions lost their outcome"
            );
        }

        /// <summary>
        /// One run of <see cref="InvokeAsync_FunctionFinishesJustBeforeShutdown_TaskKeepsTheFunctionsOutcome"/>:
        /// add to <paramref name="problems"/> anything wrong with the task, and count the run in
        /// <paramref name="finishedCount"/> if the function finished.
        /// </summary>
        private static void RunFunctionFinishesJustBeforeShutdown(
            int iteration,
            FunctionEnding ending,
            bool shareOneProcessor,
            List<string> problems,
            ref int finishedCount
        )
        {
            var loop = new WinFormsUiThreadLoop();
            try
            {
                var finished = false;
                Task<int> task = null;
                var worker = new Thread(() =>
                {
                    if (shareOneProcessor)
                        RunOnFirstProcessorOnly();
                    task = loop.Ui.InvokeAsync(() =>
                    {
                        if (shareOneProcessor)
                        {
                            RunOnFirstProcessorOnly();
                            Thread.CurrentThread.Priority = ThreadPriority.Highest;
                        }
                        finished = true;
                        loop.ExitLoopOnUiThread();
                        switch (ending)
                        {
                            case FunctionEnding.ReturnsResult:
                                return Task.FromResult(42);
                            case FunctionEnding.ReturnsFailedTask:
                                return Task.FromException<int>(
                                    new InvalidOperationException("from the function")
                                );
                            default:
                                throw new InvalidOperationException("from the function");
                        }
                    });
                })
                {
                    IsBackground = true,
                    Priority = shareOneProcessor ? ThreadPriority.Lowest : ThreadPriority.Normal,
                    Name = "WinFormsUiThreadStressTests low-priority worker",
                };
                worker.Start();
                Assert.That(
                    worker.Join(kDeadline),
                    Is.True,
                    $"iteration {iteration}: the worker never came back from InvokeAsync"
                );
                Assert.That(
                    ((IAsyncResult)task).AsyncWaitHandle.WaitOne(kDeadline),
                    Is.True,
                    $"iteration {iteration}: the task never completed"
                );
                Assert.That(
                    loop.Join(kDeadline),
                    Is.True,
                    $"iteration {iteration}: the UI thread did not end"
                );
                if (!finished)
                {
                    problems.Add($"SANITY iteration {iteration}: the function never ran");
                    return;
                }
                finishedCount++;
                if (ending != FunctionEnding.ReturnsResult)
                {
                    var inner = task.Exception?.InnerException;
                    if (inner?.Message != "from the function")
                        problems.Add(
                            $"iteration {iteration}: task ended {task.Status} with {inner?.GetType().Name ?? "no exception"}, not the function's own exception"
                        );
                }
                else if (task.Status != TaskStatus.RanToCompletion)
                    problems.Add(
                        $"iteration {iteration}: task ended {task.Status} with {task.Exception?.InnerException?.GetType().Name}, not the function's result"
                    );
                else if (task.Result != 42)
                    problems.Add($"iteration {iteration}: task returned {task.Result}, not 42");
            }
            finally
            {
                loop.Dispose();
            }
        }

        /// <summary>How the function in the test above ends.</summary>
        public enum FunctionEnding
        {
            ReturnsResult,
            ReturnsFailedTask,
            Throws,
        }

        /// <summary>
        /// Let the calling thread run on the first processor only, for the rest of its life. Only for
        /// threads that the test made and that end with it.
        /// </summary>
        private static void RunOnFirstProcessorOnly()
        {
            if (SetThreadAffinityMask(GetCurrentThread(), (UIntPtr)1) == UIntPtr.Zero)
                throw new System.ComponentModel.Win32Exception();
        }

        [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
        private static extern UIntPtr SetThreadAffinityMask(IntPtr thread, UIntPtr mask);

        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        private static extern IntPtr GetCurrentThread();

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
            using var loop = new WinFormsUiThreadLoop();
            using var completer = new Completer();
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
            var workers = StartWorkers(
                failures,
                w =>
                {
                    var beforeCall = MakeWaitForLoopEndAfterExit(
                        loop,
                        iteration * 31 + w,
                        40,
                        scenario
                    );
                    for (var i = 0; ; i++)
                    {
                        beforeCall();
                        var call = new AsyncCall
                        {
                            Expected = ExpectedValue(w, i),
                            UseYield = (i + w) % 2 == 0,
                        };
                        asyncCalls[w].Add(call);
                        call.Task = ui.InvokeAsync(() => call.Run(completer, onStart));
                        if (
                            call.Task.IsFaulted
                            && call.Task.Exception.InnerException is ObjectDisposedException
                        )
                            return;
                    }
                }
            );
            JoinAll(workers, $"{scenario}: a worker was left waiting in InvokeAsync");
            Assert.That(loop.Join(kDeadline), Is.True, $"{scenario}: the UI thread did not end");
            Assert.That(
                loop.DisposeException,
                Is.Null,
                $"{scenario}: WinFormsUiThread.Dispose threw on the UI thread"
            );
            Assert.That(failures, Is.Empty, $"{scenario}: a worker threw");
            // Complete every task that a function still awaits, now that the UI thread is gone.
            completer.CompleteEverything();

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
                        problems.Add($"{call.Expected}: failed, but its code after the await ran");
                }
                else
                    problems.Add($"{call.Expected}: task ended {call.Task.Status}");
            }
            Assert.That(problems, Is.Empty, scenario);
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
            using var loop = new WinFormsUiThreadLoop();
            var ui = loop.Ui;
            var failures = new ConcurrentQueue<Exception>();
            var timers = Enumerable
                .Range(0, timerCount)
                .Select(k =>
                {
                    var t = new TimerUnderTest { Timer = ui.CreateTimer() };
                    t.Timer.Tick += (sender, args) =>
                    {
                        loop.NoteWhetherOnUiThread();
                        t.Ticks++;
                        if (t.DisposeApplied)
                            t.TicksAfterDispose++;
                        t.Ticked.Set();
                    };
                    return t;
                })
                .ToArray();

            // Phase one: Start, Stop and Interval from every worker on every timer.
            var workers = StartWorkers(
                failures,
                w =>
                {
                    var random = new Random(w);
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
            );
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
            loop.WaitForClockTicks(maxInterval * 3, 3);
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
            workers = StartWorkers(
                failures,
                w =>
                {
                    var random = new Random(100 + w);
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
            );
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
            loop.WaitForClockTicks(maxInterval * 3, 3);
            var afterDispose = ui.Invoke(() => timers.Select(t => t.TicksAfterDispose).ToArray());
            Assert.That(
                afterDispose,
                Is.All.EqualTo(0),
                "a timer ticked after its Dispose was applied on the UI thread"
            );
            Assert.That(
                loop.OffUiThreadCount,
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
            using var loop = new WinFormsUiThreadLoop();
            var ui = loop.Ui;
            var failures = new ConcurrentQueue<Exception>();
            var handlers = Enumerable
                .Range(0, kWorkers)
                .Select(_ => new List<IdleHandlerUnderTest>())
                .ToArray();
            var workers = StartWorkers(
                failures,
                w =>
                {
                    for (var i = 0; i < cyclesPerWorker; i++)
                    {
                        var h = new IdleHandlerUnderTest { WaitedForCall = i % 4 == 0 };
                        handlers[w].Add(h);
                        EventHandler handler = (sender, args) =>
                        {
                            loop.NoteWhetherOnUiThread();
                            h.Calls++;
                            if (h.RemovalApplied)
                                h.CallsAfterRemoval++;
                            h.Called.Set();
                        };
                        ui.Idle += handler;
                        if (h.WaitedForCall && !loop.PumpUntil(h.Called))
                            throw new TimeoutException(
                                $"worker {w} cycle {i}: the added Idle handler was never called"
                            );
                        ui.Idle -= handler;
                        // The removal is queued; once this has run, so has the removal.
                        ui.Invoke(() => h.RemovalApplied = true);
                    }
                }
            );
            JoinAll(workers, "a worker never finished adding and removing Idle handlers");
            Assert.That(failures, Is.Empty, "a worker threw");

            loop.WaitForIdleEvents(5);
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
                loop.OffUiThreadCount,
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
        /// Start <see cref="kWorkers"/> background threads, named "worker 0" and so on, and release
        /// them together once all have started, after running <paramref name="justBeforeRelease"/>
        /// if given. Each runs <paramref name="body"/> with its own number, and puts any exception
        /// it throws in <paramref name="failures"/>.
        /// </summary>
        private static Thread[] StartWorkers(
            ConcurrentQueue<Exception> failures,
            Action<int> body,
            Action justBeforeRelease = null
        )
        {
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
                            body(w);
                        }
                    )
                )
                .ToArray();
            justBeforeRelease?.Invoke();
            go.Set();
            return workers;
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

        /// <summary>How an Invoke call ended.</summary>
        private enum CallOutcome
        {
            Returned,
            Disposed,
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
            /// Complete every task handed out so far and stop the thread. Does nothing if that has
            /// already been done.
            /// </summary>
            public void CompleteEverything()
            {
                if (_pending.IsAddingCompleted)
                    return;
                _pending.CompleteAdding();
                if (!_thread.Join(kDeadline))
                    Assert.Fail("The completer thread did not finish.");
            }

            /// <summary>
            /// Complete every task handed out so far and stop the thread, if a test has not already
            /// done so.
            /// </summary>
            public void Dispose()
            {
                CompleteEverything();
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
    }
}
