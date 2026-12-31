using System;
using System.Threading.Tasks;

namespace Bloom.Utils
{
    /// <summary>
    /// The <see cref="IUiThread"/> for when no UI thread is running: unit tests, console commands,
    /// and the time before and after the main message loop. Every thread counts as the UI thread, so
    /// Invoke and BeginInvoke run their work inline on the calling thread. Idle is never raised, and
    /// timers never tick.
    /// </summary>
    public class NoUiThread : IUiThread
    {
        /// <summary>
        /// Always true: with no UI thread, work for it runs on whatever thread asks.
        /// </summary>
        public bool IsOnUiThread => true;

        /// <summary>
        /// Run the action inline.
        /// </summary>
        public void Invoke(Action action)
        {
            action();
        }

        /// <summary>
        /// Run the function inline and return its result.
        /// </summary>
        public T Invoke<T>(Func<T> func)
        {
            return func();
        }

        /// <summary>
        /// Start the function inline and return its task. Its awaits resume wherever the calling
        /// thread's own context sends them, since there is no UI thread to send them to.
        /// </summary>
        public Task InvokeAsync(Func<Task> func)
        {
            try
            {
                return func();
            }
            catch (Exception e)
            {
                return Task.FromException(e);
            }
        }

        /// <summary>
        /// Start the function inline and return its task, as <see cref="InvokeAsync(Func{Task})"/>
        /// does.
        /// </summary>
        public Task<T> InvokeAsync<T>(Func<Task<T>> func)
        {
            try
            {
                return func();
            }
            catch (Exception e)
            {
                return Task.FromException<T>(e);
            }
        }

        /// <summary>
        /// Run the action inline: there is no message loop to queue it on.
        /// </summary>
        public void BeginInvoke(Action action)
        {
            action();
        }

        /// <summary>
        /// Never raised: there is no message loop whose queue could empty. So handlers are not kept.
        /// </summary>
        public virtual event EventHandler Idle
        {
            add { }
            remove { }
        }

        /// <summary>
        /// Make a timer that never ticks.
        /// </summary>
        public virtual IUiTimer CreateTimer()
        {
            return new NoUiTimer();
        }
    }

    /// <summary>
    /// The timer that <see cref="NoUiThread.CreateTimer"/> makes. It keeps its settings but never
    /// ticks.
    /// </summary>
    public class NoUiTimer : IUiTimer
    {
        private int _interval = 100;
        private bool _enabled;
        private bool _disposeCalled;

        /// <summary>
        /// Milliseconds between ticks. 100 to start with, as for the WinForms Timer.
        /// </summary>
        public int Interval
        {
            get => _interval;
            set
            {
                if (value < 1)
                    throw new ArgumentOutOfRangeException(
                        nameof(value),
                        value,
                        "The interval must be greater than zero."
                    );
                _interval = value;
            }
        }

        /// <summary>
        /// True between Start and Stop. Once Dispose has been called it is false, and setting it
        /// to true does nothing.
        /// </summary>
        public bool Enabled
        {
            get => _enabled;
            set => _enabled = value && !_disposeCalled;
        }

        /// <summary>
        /// Never raised, so handlers are not kept.
        /// </summary>
        public virtual event EventHandler Tick
        {
            add { }
            remove { }
        }

        /// <summary>
        /// Start the timer.
        /// </summary>
        public void Start()
        {
            Enabled = true;
        }

        /// <summary>
        /// Stop the timer.
        /// </summary>
        public void Stop()
        {
            Enabled = false;
        }

        /// <summary>
        /// Stop the timer for good.
        /// </summary>
        public virtual void Dispose()
        {
            _disposeCalled = true;
            Enabled = false;
        }
    }
}
