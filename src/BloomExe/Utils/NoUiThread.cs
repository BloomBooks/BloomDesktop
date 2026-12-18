using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace Bloom.Utils
{
    /// <summary>
    /// The <see cref="IUiThread"/> for when no UI thread is running: unit tests, console commands,
    /// and the time before and after the main message loop. Every thread counts as the UI thread, so
    /// Invoke and BeginInvoke run their work inline on the calling thread. Nothing raises Idle or
    /// ticks a timer on its own; a test does that with <see cref="RaiseIdle"/> and
    /// <see cref="TickEnabledTimers"/>.
    /// </summary>
    public class NoUiThread : IUiThread
    {
        private readonly object _lock = new object();
        private EventHandler _idle;
        private readonly List<NoUiTimer> _timers = new List<NoUiTimer>();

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
        /// Raised only by <see cref="RaiseIdle"/>.
        /// </summary>
        public event EventHandler Idle
        {
            add
            {
                lock (_lock)
                    _idle += value;
            }
            remove
            {
                lock (_lock)
                    _idle -= value;
            }
        }

        /// <summary>
        /// Raise Idle once, on the calling thread, as a message loop would when its queue empties.
        /// Handlers added or removed by a handler take effect from the next call.
        /// </summary>
        public void RaiseIdle()
        {
            EventHandler handlers;
            lock (_lock)
                handlers = _idle;
            handlers?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>
        /// True while any handler is attached to Idle.
        /// </summary>
        public bool HasIdleHandlers
        {
            get
            {
                lock (_lock)
                    return _idle != null;
            }
        }

        /// <summary>
        /// Make a timer that ticks only when <see cref="TickEnabledTimers"/> is called.
        /// </summary>
        public IUiTimer CreateTimer()
        {
            var timer = new NoUiTimer(this);
            lock (_lock)
                _timers.Add(timer);
            return timer;
        }

        /// <summary>
        /// The timers made by this object that have not been disposed.
        /// </summary>
        public IReadOnlyList<NoUiTimer> Timers
        {
            get
            {
                lock (_lock)
                    return _timers.ToList();
            }
        }

        /// <summary>
        /// Raise Tick once on every timer that is running, on the calling thread, as if each one's
        /// interval had passed.
        /// </summary>
        public void TickEnabledTimers()
        {
            foreach (var timer in Timers.Where(t => t.Enabled))
                timer.RaiseTick();
        }

        /// <summary>
        /// Forget a timer that has been disposed.
        /// </summary>
        internal void RemoveTimer(NoUiTimer timer)
        {
            lock (_lock)
                _timers.Remove(timer);
        }
    }

    /// <summary>
    /// The timer that <see cref="NoUiThread.CreateTimer"/> makes. It keeps its settings but never
    /// ticks on its own.
    /// </summary>
    public class NoUiTimer : IUiTimer
    {
        private readonly NoUiThread _owner;
        private int _interval = 100;
        private bool _enabled;
        private bool _disposeCalled;

        /// <summary>
        /// Make a stopped timer belonging to <paramref name="owner"/>.
        /// </summary>
        internal NoUiTimer(NoUiThread owner)
        {
            _owner = owner;
        }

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
        /// Raised by <see cref="RaiseTick"/>.
        /// </summary>
        public event EventHandler Tick;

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
        /// Raise Tick once on the calling thread, whether or not the timer is running, unless it has
        /// been disposed: a disposed timer never ticks.
        /// </summary>
        public void RaiseTick()
        {
            if (_disposeCalled)
                return;
            Tick?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>
        /// Stop the timer for good and remove it from its owner's list.
        /// </summary>
        public void Dispose()
        {
            _disposeCalled = true;
            Enabled = false;
            _owner.RemoveTimer(this);
        }
    }
}
