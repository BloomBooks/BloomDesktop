using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.Utils
{
    /// <summary>
    /// An IUiThread for tests of work that waits for a busy UI thread. It holds the work given to
    /// Invoke, InvokeAsync and BeginInvoke until the test calls <see cref="RunHeld"/>, so that a test can
    /// change things (dispose a control, close a collection) while the work waits, or until the
    /// test calls <see cref="ShutDown"/>. Because Invoke makes its caller wait, code that calls it
    /// must run on another thread than the test's. Its caller is off the UI thread unless the test sets
    /// <see cref="IsOnUiThread"/>. Timers come from <see cref="Timers"/>, a
    /// <see cref="FakeUiThread"/>, which ticks them only when a test asks. Idle and
    /// InvokeAsync&lt;T&gt; fail the test, because nothing that uses this is expected to call them.
    /// </summary>
    internal class HoldingUiThread : IUiThread
    {
        /// <summary>
        /// A piece of held work: what <see cref="RunHeld"/> does with it, and, for Invoke
        /// and InvokeAsync work, how <see cref="ShutDown"/> fails it (null for BeginInvoke work).
        /// Lock the list to use it, because work can come from any thread.
        /// </summary>
        private readonly List<(Action run, Action<Exception> fail)> _held =
            new List<(Action run, Action<Exception> fail)>();

        /// <summary>Starts InvokeAsync's functions inline when they are released.</summary>
        private static readonly NoUiThread s_inline = new NoUiThread();

        /// <summary>
        /// What the code under test is told about whether its caller is on the UI thread. False
        /// unless the test sets it.
        /// </summary>
        public bool IsOnUiThread { get; set; }

        /// <summary>Makes and keeps the timers that <see cref="CreateTimer"/> hands out.</summary>
        public FakeUiThread Timers { get; } = new FakeUiThread();

        /// <summary>How many pieces of work are waiting.</summary>
        public int HeldCount
        {
            get
            {
                lock (_held)
                    return _held.Count;
            }
        }

        /// <summary>
        /// How many times InvokeAsync has been called. <see cref="RunHeld"/> and
        /// <see cref="ShutDown"/> do not reset it.
        /// </summary>
        public int InvokeAsyncCount { get; private set; }

        /// <summary>Run every piece of held work, on the calling thread, in the order it was queued.</summary>
        public void RunHeld()
        {
            foreach (var item in TakeHeld())
                item.run();
        }

        /// <summary>
        /// Shut down as <see cref="WinFormsUiThread"/>'s Dispose does: every held Invoke call and
        /// InvokeAsync task fails with ObjectDisposedException without its function running, and
        /// held BeginInvoke work is dropped.
        /// </summary>
        public void ShutDown()
        {
            foreach (var item in TakeHeld())
                item.fail?.Invoke(new ObjectDisposedException("the UI thread"));
        }

        /// <summary>Empty the list of held work, and return what was in it.</summary>
        private List<(Action run, Action<Exception> fail)> TakeHeld()
        {
            lock (_held)
            {
                var work = _held.ToList();
                _held.Clear();
                return work;
            }
        }

        /// <summary>Add to the held work.</summary>
        private void Hold(Action run, Action<Exception> fail)
        {
            lock (_held)
                _held.Add((run, fail));
        }

        /// <summary>
        /// Hold the action, and make the caller wait until <see cref="RunHeld"/> has run it or
        /// <see cref="ShutDown"/> has failed it. What the action throws reaches the caller. If
        /// <see cref="IsOnUiThread"/> is set, the action runs at once.
        /// </summary>
        public void Invoke(Action action)
        {
            Invoke(() =>
            {
                action();
                return true;
            });
        }

        /// <summary>The same as the other Invoke, for a function that has a result.</summary>
        public T Invoke<T>(Func<T> func)
        {
            if (IsOnUiThread)
                return func();
            var result = new TaskCompletionSource<T>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            Hold(
                () =>
                {
                    try
                    {
                        result.SetResult(func());
                    }
                    catch (Exception e)
                    {
                        result.SetException(e);
                    }
                },
                result.SetException
            );
            return result.Task.GetAwaiter().GetResult();
        }

        /// <summary>
        /// Hold the function. The returned task takes on the outcome of the function's own task
        /// once <see cref="RunHeld"/> has started the function, or fails with
        /// ObjectDisposedException if <see cref="ShutDown"/> comes first.
        /// </summary>
        public Task InvokeAsync(Func<Task> func)
        {
            InvokeAsyncCount++;
            var start = new TaskCompletionSource<Task>();
            Hold(() => start.SetResult(s_inline.InvokeAsync(func)), start.SetException);
            return start.Task.Unwrap();
        }

        /// <summary>Fails the test: nothing that uses this is expected to call it.</summary>
        public Task<T> InvokeAsync<T>(Func<Task<T>> func)
        {
            Assert.Fail("HoldingUiThread does not expect InvokeAsync<T>");
            return null;
        }

        /// <summary>Hold the action.</summary>
        public void BeginInvoke(Action action)
        {
            Hold(action, null);
        }

        public event EventHandler Idle
        {
            add => Assert.Fail("HoldingUiThread does not expect Idle");
            remove => Assert.Fail("HoldingUiThread does not expect Idle");
        }

        /// <summary>A timer from <see cref="Timers"/>.</summary>
        public IUiTimer CreateTimer()
        {
            return Timers.CreateTimer();
        }
    }
}
