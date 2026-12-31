using System;
using System.Collections.Generic;
using System.Linq;
using Bloom.Utils;

namespace BloomTests.Utils
{
    /// <summary>
    /// A <see cref="NoUiThread"/> on which a test raises Idle and ticks the timers by hand, with
    /// <see cref="RaiseIdle"/> and <see cref="TickEnabledTimers"/>.
    /// </summary>
    internal class FakeUiThread : NoUiThread
    {
        private readonly object _lock = new object();
        private EventHandler _idle;
        private readonly List<FakeUiTimer> _timers = new List<FakeUiTimer>();

        /// <summary>
        /// Raised only by <see cref="RaiseIdle"/>.
        /// </summary>
        public override event EventHandler Idle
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
        public override IUiTimer CreateTimer()
        {
            var timer = new FakeUiTimer(this);
            lock (_lock)
                _timers.Add(timer);
            return timer;
        }

        /// <summary>
        /// The timers made by this object that have not been disposed.
        /// </summary>
        public IReadOnlyList<FakeUiTimer> Timers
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
        internal void RemoveTimer(FakeUiTimer timer)
        {
            lock (_lock)
                _timers.Remove(timer);
        }
    }

    /// <summary>
    /// The timer that <see cref="FakeUiThread.CreateTimer"/> makes.
    /// </summary>
    internal class FakeUiTimer : NoUiTimer
    {
        private readonly FakeUiThread _owner;

        /// <summary>
        /// Make a stopped timer belonging to <paramref name="owner"/>.
        /// </summary>
        public FakeUiTimer(FakeUiThread owner)
        {
            _owner = owner;
        }

        /// <summary>
        /// Raised only by <see cref="RaiseTick"/>.
        /// </summary>
        public override event EventHandler Tick;

        /// <summary>
        /// Raise Tick once on the calling thread.
        /// </summary>
        public void RaiseTick()
        {
            Tick?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>
        /// Stop the timer for good and remove it from its owner's list.
        /// </summary>
        public override void Dispose()
        {
            base.Dispose();
            _owner.RemoveTimer(this);
        }
    }
}
