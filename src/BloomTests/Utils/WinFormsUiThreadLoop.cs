using System;
using System.Threading;
using System.Windows.Forms;
using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.Utils
{
    /// <summary>
    /// An STA thread running a WinForms message loop, with a WinFormsUiThread made on it. Once the
    /// loop ends the thread disposes the WinFormsUiThread, as Program.EndUiThread does.
    /// </summary>
    internal sealed class WinFormsUiThreadLoop : IDisposable
    {
        /// <summary>
        /// How long any wait may take before the test gives up and fails. Only a deadline: every
        /// wait ends as soon as its condition holds.
        /// </summary>
        public static readonly TimeSpan kDeadline = TimeSpan.FromSeconds(10);

        /// <summary>
        /// How long to wait for a task that should already have completed, once nothing more can
        /// run on the UI thread, before calling it pending for good. Only a deadline.
        /// </summary>
        public static readonly TimeSpan kPendingDeadline = TimeSpan.FromSeconds(3);

        private readonly Thread _thread;
        private ApplicationContext _loop;
        private volatile bool _disposeReturned;
        private volatile bool _exitRequested;
        private int _offUiThread;

        /// <summary>The UI thread object under test.</summary>
        public WinFormsUiThread Ui { get; private set; }

        /// <summary>The managed id of the thread running the loop.</summary>
        public int UiThreadId { get; private set; }

        /// <summary>True once the UI thread's call to Dispose has returned.</summary>
        public bool DisposeReturned => _disposeReturned;

        /// <summary>True once <see cref="ExitLoopOnUiThread"/> has been called.</summary>
        public bool ExitRequested => _exitRequested;

        /// <summary>
        /// What the UI thread's call to WinFormsUiThread.Dispose threw, if anything. Caught so that
        /// it fails the test instead of taking the test host down.
        /// </summary>
        public volatile Exception DisposeException;

        /// <summary>
        /// How many times <see cref="NoteWhetherOnUiThread"/> was called off the UI thread.
        /// </summary>
        public int OffUiThreadCount => Volatile.Read(ref _offUiThread);

        /// <summary>
        /// Start the loop's thread and wait until the UI thread object exists.
        /// </summary>
        public WinFormsUiThreadLoop()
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
                Name = "WinFormsUiThreadLoop UI thread",
            };
            _thread.SetApartmentState(ApartmentState.STA);
            _thread.Start();
            if (!ready.Wait(kDeadline))
                Assert.Fail("The test's UI thread did not start.");
        }

        /// <summary>
        /// Count the call in <see cref="OffUiThreadCount"/> if it is not on the UI thread. Call it
        /// from code that must run on the UI thread.
        /// </summary>
        public void NoteWhetherOnUiThread()
        {
            if (Environment.CurrentManagedThreadId != UiThreadId)
                Interlocked.Increment(ref _offUiThread);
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
        /// End the loop if it is still running, and wait for the thread to dispose the UI thread
        /// object and end.
        /// </summary>
        public void EndLoop()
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

        /// <summary>
        /// End the loop if a test has not already done so.
        /// </summary>
        public void Dispose()
        {
            EndLoop();
        }

        /// <summary>
        /// Give the UI thread an empty piece of work, wait for it to run, and repeat, until
        /// <paramref name="done"/> is set. Each time the UI thread's queue empties again it raises
        /// Idle. Returns false if <paramref name="done"/> is still not set at the deadline.
        /// </summary>
        public bool PumpUntil(ManualResetEventSlim done)
        {
            var deadline = DateTime.UtcNow + kDeadline;
            while (!done.IsSet)
            {
                if (DateTime.UtcNow > deadline)
                    return false;
                Ui.Invoke(() => { });
                done.Wait(TimeSpan.FromMilliseconds(20));
            }
            return true;
        }

        /// <summary>
        /// Wait until the UI thread has raised Idle at least <paramref name="howMany"/> more times,
        /// giving it work each time so that its queue fills and empties again.
        /// </summary>
        public void WaitForIdleEvents(int howMany)
        {
            var seen = 0;
            var enough = new ManualResetEventSlim();
            EventHandler counter = (sender, args) =>
            {
                if (++seen >= howMany)
                    enough.Set();
            };
            Ui.Invoke(() => Ui.Idle += counter);
            Assert.That(PumpUntil(enough), Is.True, "Idle stopped being raised");
            Ui.Invoke(() => Ui.Idle -= counter);
        }

        /// <summary>
        /// Once the UI thread has run everything queued so far, wait for a new timer with the given
        /// interval to tick <paramref name="howMany"/> times.
        /// </summary>
        public void WaitForClockTicks(int interval, int howMany)
        {
            // Everything queued ahead of this has run once it returns.
            Ui.Invoke(() => { });
            var clockTicks = 0;
            var clockDone = new ManualResetEventSlim();
            using var clock = Ui.CreateTimer();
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
    }
}
