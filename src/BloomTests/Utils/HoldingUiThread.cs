using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.Utils
{
    /// <summary>
    /// An IUiThread for tests of work that waits for a busy UI thread. Its caller is never on the UI
    /// thread, and it holds the work given to InvokeAsync and BeginInvoke until the test calls
    /// <see cref="RunHeld"/>, so that a test can change things (dispose a control, close a
    /// collection) while the work waits. Timers come from <see cref="Timers"/>, a
    /// <see cref="NoUiThread"/>, which ticks them only when a test asks. Invoke and Idle fail the
    /// test, because nothing that uses this is expected to call them.
    /// </summary>
    internal class HoldingUiThread : IUiThread
    {
        private readonly List<Action> _held = new List<Action>();

        public bool IsOnUiThread => false;

        /// <summary>Makes and keeps the timers that <see cref="CreateTimer"/> hands out.</summary>
        public NoUiThread Timers { get; } = new NoUiThread();

        /// <summary>How many pieces of work are waiting.</summary>
        public int HeldCount => _held.Count;

        /// <summary>Run every piece of held work, on the calling thread, in the order it was queued.</summary>
        public void RunHeld()
        {
            var work = _held.ToList();
            _held.Clear();
            foreach (var action in work)
                action();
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
        /// Hold the function. The returned task completes when <see cref="RunHeld"/> has run the
        /// function and the function's own task has completed, and fails if that task fails.
        /// </summary>
        public Task InvokeAsync(Func<Task> func)
        {
            var done = new TaskCompletionSource<bool>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            _held.Add(() =>
            {
                Task task;
                try
                {
                    task = func();
                }
                catch (Exception e)
                {
                    task = Task.FromException(e);
                }
                task.ContinueWith(t =>
                {
                    if (t.IsFaulted)
                        done.SetException(t.Exception.InnerExceptions);
                    else
                        done.SetResult(true);
                });
            });
            return done.Task;
        }

        public Task<T> InvokeAsync<T>(Func<Task<T>> func)
        {
            Assert.Fail("HoldingUiThread does not expect InvokeAsync<T>");
            return null;
        }

        /// <summary>Hold the action.</summary>
        public void BeginInvoke(Action action)
        {
            _held.Add(action);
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
