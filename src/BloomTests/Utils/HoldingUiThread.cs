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
    /// InvokeAsync and BeginInvoke until the test calls <see cref="RunHeld"/>, so that a test can
    /// change things (dispose a control, close a collection) while the work waits, or until the
    /// test calls <see cref="ShutDown"/>. Its caller is off the UI thread unless the test sets
    /// <see cref="IsOnUiThread"/>. Timers come from <see cref="Timers"/>, a
    /// <see cref="NoUiThread"/>, which ticks them only when a test asks. Invoke and Idle fail the
    /// test, because nothing that uses this is expected to call them.
    /// </summary>
    internal class HoldingUiThread : IUiThread
    {
        /// <summary>
        /// A piece of held work: what <see cref="RunHeld"/> does with it, and, for InvokeAsync
        /// work, how <see cref="ShutDown"/> fails its task (null for BeginInvoke work).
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
        public NoUiThread Timers { get; } = new NoUiThread();

        /// <summary>How many pieces of work are waiting.</summary>
        public int HeldCount => _held.Count;

        /// <summary>
        /// How many times InvokeAsync has been called. <see cref="RunHeld"/> and
        /// <see cref="ShutDown"/> do not reset it.
        /// </summary>
        public int InvokeAsyncCount { get; private set; }

        /// <summary>Run every piece of held work, on the calling thread, in the order it was queued.</summary>
        public void RunHeld()
        {
            var work = _held.ToList();
            _held.Clear();
            foreach (var item in work)
                item.run();
        }

        /// <summary>
        /// Shut down as <see cref="WinFormsUiThread"/>'s Dispose does: every held InvokeAsync task
        /// fails with ObjectDisposedException without its function running, and held BeginInvoke
        /// work is dropped.
        /// </summary>
        public void ShutDown()
        {
            var work = _held.ToList();
            _held.Clear();
            foreach (var item in work)
                item.fail?.Invoke(new ObjectDisposedException("the UI thread"));
        }

        public void Invoke(Action action)
        {
            Assert.Fail("HoldingUiThread does not expect Invoke");
        }

        public T Invoke<T>(Func<T> func)
        {
            Assert.Fail("HoldingUiThread does not expect Invoke");
            return default;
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
            _held.Add((() => start.SetResult(s_inline.InvokeAsync(func)), start.SetException));
            return start.Task.Unwrap();
        }

        public Task<T> InvokeAsync<T>(Func<Task<T>> func)
        {
            Assert.Fail("HoldingUiThread does not expect InvokeAsync<T>");
            return null;
        }

        /// <summary>Hold the action.</summary>
        public void BeginInvoke(Action action)
        {
            _held.Add((action, null));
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
