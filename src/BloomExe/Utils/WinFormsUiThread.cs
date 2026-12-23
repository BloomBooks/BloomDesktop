using System;
using System.Collections.Generic;
using System.Runtime.ExceptionServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Bloom.Utils
{
    /// <summary>
    /// The <see cref="IUiThread"/> for the WinForms message loop of the thread that creates it.
    /// </summary>
    /// <remarks>
    /// Work gets onto the UI thread through a hidden control of our own, created on that thread, rather
    /// than through Program.MainContext or one of the open forms:
    /// - Program.MainContext is only set by a startup action once Application.Run is pumping, but Idle
    ///   handlers are added, and the splash screen and collection chooser run, well before that.
    /// - Console mode deliberately leaves Program.MainContext unset (see Program.RunConsoleCommandLoop),
    ///   and code keyed off it changes behavior, so this class must not depend on it or set it.
    /// - An open form can close, and be disposed, at any moment; this control lives until
    ///   <see cref="Dispose"/>, which Program calls once the main message loop has ended.
    /// Creating the control does not install a WindowsFormsSynchronizationContext on the thread, so making
    /// this object changes nothing about where an await resumes.
    /// </remarks>
    public sealed class WinFormsUiThread : IUiThread, IDisposable
    {
        private readonly int _uiThreadId;
        private readonly MarshalingControl _marshalingControl;

        // Set once the UI thread has stopped running queued work, so that a thread waiting in Invoke
        // gives up rather than waiting forever for a message loop that has ended.
        private readonly ManualResetEvent _shutDown = new ManualResetEvent(false);
        private volatile bool _disposed;

        // For each task that InvokeAsync returned whose function was still suspended in an await
        // when it started, and that has not completed yet, the action that completes it once the UI
        // thread has shut down: with the function's own outcome when the function has finished,
        // otherwise with ObjectDisposedException. Dispose runs them all, so that no caller awaits a
        // function whose remaining code can no longer run. Entries are added only on the UI thread,
        // where Dispose also runs, but removed on any thread, so the set is guarded by _pendingLock.
        private readonly object _pendingLock = new object();
        private readonly HashSet<Action> _completeOnShutDown = new HashSet<Action>();

        /// <summary>
        /// Make the UI thread object for the calling thread, which must be the one that runs (or will
        /// run) the WinForms message loop. Work queued before that loop starts runs once it does.
        /// </summary>
        public WinFormsUiThread()
        {
            _uiThreadId = Environment.CurrentManagedThreadId;
            var previousAutoInstall = WindowsFormsSynchronizationContext.AutoInstall;
            WindowsFormsSynchronizationContext.AutoInstall = false;
            try
            {
                _marshalingControl = new MarshalingControl(_uiThreadId) { Visible = false };
                // Reading Handle creates the window, on this thread, which is what makes BeginInvoke
                // deliver to this thread.
                _ = _marshalingControl.Handle;
            }
            finally
            {
                WindowsFormsSynchronizationContext.AutoInstall = previousAutoInstall;
            }
        }

        /// <inheritdoc />
        public bool IsOnUiThread => Environment.CurrentManagedThreadId == _uiThreadId;

        /// <inheritdoc />
        public void Invoke(Action action)
        {
            if (IsOnUiThread)
            {
                action();
                return;
            }
            RunOnUiThreadAndWait(action);
        }

        /// <inheritdoc />
        public T Invoke<T>(Func<T> func)
        {
            if (IsOnUiThread)
                return func();
            T result = default;
            RunOnUiThreadAndWait(() => result = func());
            return result;
        }

        /// <inheritdoc />
        /// <remarks>
        /// What keeps the function's continuations on the UI thread is the
        /// WindowsFormsSynchronizationContext that is current while the function starts: each await
        /// captures it and posts its continuation back through it. WinForms installs one on a thread
        /// as its message loop starts, as a Control is made, and when the thread runs a callback
        /// queued by BeginInvoke and finds no context current. (It does all three only while
        /// WindowsFormsSynchronizationContext.AutoInstall is on, as Bloom leaves it.) So a function
        /// started from another thread, which runs in such a callback, has one, even before
        /// Application.Run, as while the splash screen pumps with DoEvents; and so does each of its
        /// continuations, which arrive the same way. A function started inline on the UI thread
        /// before any of that has happened would have none, so
        /// <see cref="StartWithUiContext"/> supplies one while the function starts.
        ///
        /// A continuation that the function has queued on the UI thread is dropped, unrun, when the
        /// message loop is torn down, so the function's own task would then never complete. The task
        /// returned here is therefore a separate one, which takes the function's outcome once the
        /// function has finished (whether or not Dispose has run since), and fails with
        /// ObjectDisposedException when Dispose runs while the function has not started or not
        /// finished.
        /// </remarks>
        public Task InvokeAsync(Func<Task> func)
        {
            return InvokeAsyncCore<object>(func, _ => null);
        }

        /// <inheritdoc />
        /// <remarks>
        /// See <see cref="InvokeAsync(Func{Task})"/> for what keeps continuations on the UI thread,
        /// and why the returned task is not the function's own.
        /// </remarks>
        public Task<T> InvokeAsync<T>(Func<Task<T>> func)
        {
            return InvokeAsyncCore(func, task => ((Task<T>)task).Result);
        }

        /// <summary>
        /// Start <paramref name="func"/> on the UI thread and return a task that completes with its
        /// outcome (read from its finished task by <paramref name="getResult"/>), or fails with
        /// ObjectDisposedException if this object is disposed before the function has finished.
        /// The returned task runs its continuations asynchronously, so completing it never runs the
        /// awaiting caller's code on the thread that completes it (which may be the UI thread, or
        /// this object's Dispose).
        /// </summary>
        private Task<TResult> InvokeAsyncCore<TResult>(
            Func<Task> func,
            Func<Task, TResult> getResult
        )
        {
            var completion = new TaskCompletionSource<TResult>(
                TaskCreationOptions.RunContinuationsAsynchronously
            );
            // Once the UI thread has shut down the function does not run, even when called on that
            // thread, where Invoke would still run it inline.
            if (_disposed)
            {
                completion.SetException(MakeShutDownException());
                return completion.Task;
            }
            Action<Task> copyOutcome = finished =>
            {
                if (finished.IsFaulted)
                    completion.TrySetException(finished.Exception.InnerExceptions);
                else if (finished.IsCanceled)
                    completion.TrySetCanceled();
                else
                    completion.TrySetResult(getResult(finished));
            };
            // Set on the UI thread when the function is still suspended in an await as its start
            // returns; read here only after Invoke has returned.
            Action completeOnShutDown = null;
            Task started;
            try
            {
                // A function that throws, or that finishes as it starts, needs no entry for Dispose:
                // its exception or its completed task comes back from Invoke, since Invoke treats
                // work that ran as done even if the UI thread shuts down before this thread wakes.
                started = Invoke(() =>
                {
                    var task = StartWithUiContext(func);
                    if (!task.IsCompleted)
                    {
                        // Run by Dispose. A function that has finished by then keeps its own
                        // outcome, even when this thread has not yet woken up to attach the
                        // continuation below; any other fails with ObjectDisposedException.
                        completeOnShutDown = () =>
                        {
                            if (task.IsCompleted)
                                copyOutcome(task);
                            else
                                completion.TrySetException(MakeShutDownException());
                        };
                        CompleteOnShutDown(completeOnShutDown);
                    }
                    return task;
                });
            }
            catch (Exception e)
            {
                completion.TrySetException(e);
                return completion.Task;
            }
            // Runs on the thread that completes the function's task, or at once when it is
            // already complete; it needs nothing from the UI thread.
            started.ContinueWith(
                finished =>
                {
                    if (completeOnShutDown != null)
                        Unregister(completeOnShutDown);
                    copyOutcome(finished);
                },
                CancellationToken.None,
                TaskContinuationOptions.ExecuteSynchronously,
                TaskScheduler.Default
            );
            return completion.Task;
        }

        /// <summary>
        /// Have Dispose run <paramref name="complete"/>, or run it at once if Dispose already has.
        /// Call it on the UI thread, where Dispose also runs, so the two cannot interleave.
        /// </summary>
        private void CompleteOnShutDown(Action complete)
        {
            lock (_pendingLock)
            {
                if (!_disposed)
                {
                    _completeOnShutDown.Add(complete);
                    return;
                }
            }
            complete();
        }

        /// <summary>
        /// Forget a task that InvokeAsync returned, because it has completed.
        /// </summary>
        private void Unregister(Action completeOnShutDown)
        {
            lock (_pendingLock)
                _completeOnShutDown.Remove(completeOnShutDown);
        }

        /// <summary>
        /// Call <paramref name="func"/>, which runs up to its first incomplete await, with a
        /// WindowsFormsSynchronizationContext current, so that its awaits resume on this thread.
        /// Call it on the UI thread. When the thread already has one current, it is left alone;
        /// otherwise one is current only for this call, so where other code's awaits resume is
        /// unchanged.
        /// </summary>
        private static Task StartWithUiContext(Func<Task> func)
        {
            var previous = SynchronizationContext.Current;
            if (previous is WindowsFormsSynchronizationContext)
                return func();
            SynchronizationContext.SetSynchronizationContext(
                new WindowsFormsSynchronizationContext()
            );
            try
            {
                return func();
            }
            finally
            {
                SynchronizationContext.SetSynchronizationContext(previous);
            }
        }

        /// <inheritdoc />
        public void BeginInvoke(Action action)
        {
            Post(action);
        }

        /// <inheritdoc />
        /// <remarks>
        /// WinForms keeps Application.Idle per thread, so a handler is always attached to it on the UI
        /// thread: directly when the caller is on the UI thread, and through the queue otherwise.
        /// </remarks>
        public event EventHandler Idle
        {
            add
            {
                if (IsOnUiThread)
                    Application.Idle += value;
                else
                    Post(() => Application.Idle += value);
            }
            remove
            {
                if (IsOnUiThread)
                    Application.Idle -= value;
                else
                    Post(() => Application.Idle -= value);
            }
        }

        /// <inheritdoc />
        public IUiTimer CreateTimer()
        {
            return new WinFormsUiTimer(this);
        }

        /// <summary>
        /// Stop delivering work to the UI thread. Call it on the UI thread, once its message loop has
        /// ended. A thread waiting in Invoke then gets an ObjectDisposedException, as do later calls to
        /// Invoke and BeginInvoke from other threads. Every task from InvokeAsync that has not
        /// completed completes now: with its function's outcome when the function has finished, and
        /// otherwise with an ObjectDisposedException.
        /// </summary>
        public void Dispose()
        {
            if (_disposed)
                return;
            _disposed = true;
            // Not disposed: a thread still in WaitAny may be holding it.
            _shutDown.Set();
            List<Action> stillPending;
            lock (_pendingLock)
            {
                stillPending = new List<Action>(_completeOnShutDown);
                _completeOnShutDown.Clear();
            }
            foreach (var complete in stillPending)
                complete();
            _marshalingControl.Dispose();
        }

        /// <summary>
        /// Queue the action on the UI thread, then wait for it to run there or for the UI thread to
        /// shut down. Rethrows, with its original stack trace, any exception the action threw.
        /// </summary>
        private void RunOnUiThreadAndWait(Action action)
        {
            ExceptionDispatchInfo failure = null;
            var ran = false;
            var pending = Post(() =>
            {
                try
                {
                    action();
                }
                catch (Exception e)
                {
                    failure = ExceptionDispatchInfo.Capture(e);
                }
                finally
                {
                    Volatile.Write(ref ran, true);
                }
            });
            WaitHandle.WaitAny(new[] { pending.AsyncWaitHandle, _shutDown });
            // The pending handle alone does not show that the action ran: disposing the hidden control
            // completes every queued call without running it. So ask whether it ran. Work that
            // finished just as the thread shut down still counts as done.
            if (!Volatile.Read(ref ran))
                throw MakeShutDownException();
            failure?.Throw();
        }

        /// <summary>
        /// Queue the action on the UI thread through the hidden control.
        /// </summary>
        private IAsyncResult Post(Action action)
        {
            if (_disposed)
                throw MakeShutDownException();
            try
            {
                return _marshalingControl.BeginInvoke(action);
            }
            // The control's window goes when the thread's message loop is torn down, which can be a
            // moment before Program calls Dispose.
            catch (InvalidOperationException)
                when (_disposed || !_marshalingControl.IsHandleCreated)
            {
                throw MakeShutDownException();
            }
        }

        /// <summary>
        /// The exception for work that can no longer reach the UI thread.
        /// </summary>
        private static ObjectDisposedException MakeShutDownException()
        {
            return new ObjectDisposedException(
                nameof(WinFormsUiThread),
                "The UI thread has shut down, so work can no longer be run on it."
            );
        }

        /// <summary>
        /// The hidden control that work is queued through. Its window may only be made on the UI
        /// thread.
        /// </summary>
        /// <remarks>
        /// WinForms destroys the window as the message loop is torn down. A BeginInvoke from another
        /// thread that is part way through at that moment checks that the window exists and then reads
        /// Control.Handle to post its message, and reading Handle makes a new window, on the calling
        /// thread, when there is none. Such a window would receive work that no one ever runs, and the
        /// UI thread's Dispose of the control throws while it is being made. Refusing here makes that
        /// BeginInvoke throw ObjectDisposedException instead; the entry WinForms had already queued
        /// for it is never run, since no window is left to deliver it.
        /// </remarks>
        private sealed class MarshalingControl : Control
        {
            private readonly int _uiThreadId;

            /// <summary>
            /// Make the control for the UI thread with managed id <paramref name="uiThreadId"/>.
            /// </summary>
            public MarshalingControl(int uiThreadId)
            {
                _uiThreadId = uiThreadId;
            }

            /// <summary>
            /// Make the window, on the UI thread only.
            /// </summary>
            /// <exception cref="ObjectDisposedException">Called on any other thread.</exception>
            protected override void CreateHandle()
            {
                if (Environment.CurrentManagedThreadId != _uiThreadId)
                    throw MakeShutDownException();
                base.CreateHandle();
            }
        }

        /// <summary>
        /// A WinForms Timer that is always started, stopped and disposed on the UI thread, so that it
        /// ticks there.
        /// </summary>
        /// <remarks>
        /// A WinForms Timer ticks on the thread that starts it, so one started from a worker thread would
        /// never tick. This wrapper changes the timer on the UI thread: at once when the caller is on
        /// it, and otherwise by queuing the change there without waiting for it. Waiting could deadlock,
        /// because the UI thread may itself be waiting for the worker (an API call, for one).
        /// The getters return the values that callers last set, even while a change from another thread
        /// is still in the queue.
        /// </remarks>
        private sealed class WinFormsUiTimer : IUiTimer
        {
            private readonly WinFormsUiThread _owner;
            private readonly System.Windows.Forms.Timer _timer = new System.Windows.Forms.Timer();

            // Guards the fields below, which callers on any thread read and write.
            private readonly object _lock = new object();
            private int _interval;
            private bool _enabled;

            // True once Dispose has been called, on any thread; from then on Enabled stays false.
            private bool _disposeCalled;

            // Every change of Interval or Enabled gets the next number, and the UI thread records the
            // number of the last change of each property that it applied. A queued change does nothing
            // if a later change of the same property has already been applied (one made directly on
            // the UI thread overtakes those still in the queue), so the timer ends up as the last
            // caller asked. Only the UI thread writes the two "applied" fields.
            private long _lastChange;
            private long _lastIntervalChangeApplied;
            private long _lastEnabledChangeApplied;

            // True once the WinForms timer has been disposed. A change that a worker queued before
            // the UI thread disposed the timer arrives afterwards and must not touch it. Only read
            // and written where the timer itself is: on the UI thread, or after it has shut down.
            private bool _timerDisposed;

            /// <summary>
            /// Make a stopped timer whose ticks are delivered on <paramref name="owner"/>'s thread.
            /// </summary>
            public WinFormsUiTimer(WinFormsUiThread owner)
            {
                _owner = owner;
                _interval = _timer.Interval;
                _timer.Tick += (sender, args) => Tick?.Invoke(this, args);
            }

            /// <inheritdoc />
            public int Interval
            {
                get
                {
                    lock (_lock)
                        return _interval;
                }
                set
                {
                    if (value <= 0)
                        throw new ArgumentOutOfRangeException(
                            nameof(value),
                            value,
                            "The interval must be greater than zero."
                        );
                    var onUiThread = _owner.IsOnUiThread;
                    long change;
                    lock (_lock)
                    {
                        _interval = value;
                        change = ++_lastChange;
                    }
                    if (onUiThread)
                    {
                        if (_timerDisposed)
                            return;
                        _lastIntervalChangeApplied = change;
                        _timer.Interval = value;
                        return;
                    }
                    _owner.BeginInvoke(() =>
                    {
                        if (_timerDisposed || change < _lastIntervalChangeApplied)
                            return;
                        _lastIntervalChangeApplied = change;
                        _timer.Interval = value;
                    });
                }
            }

            /// <inheritdoc />
            public bool Enabled
            {
                get
                {
                    lock (_lock)
                        return _enabled;
                }
                set => SetEnabled(value);
            }

            /// <inheritdoc />
            public event EventHandler Tick;

            /// <inheritdoc />
            public void Start()
            {
                SetEnabled(true);
            }

            /// <inheritdoc />
            public void Stop()
            {
                SetEnabled(false);
            }

            /// <summary>
            /// Start or stop the timer: at once on the UI thread, and through the UI thread's queue from
            /// any other thread.
            /// </summary>
            private void SetEnabled(bool value)
            {
                var onUiThread = _owner.IsOnUiThread;
                long change;
                lock (_lock)
                {
                    // A disposed timer stays stopped, and says so.
                    if (_disposeCalled)
                        return;
                    _enabled = value;
                    change = ++_lastChange;
                }
                if (onUiThread)
                {
                    _lastEnabledChangeApplied = change;
                    _timer.Enabled = value;
                    return;
                }
                _owner.BeginInvoke(() =>
                {
                    if (_timerDisposed || change < _lastEnabledChangeApplied)
                        return;
                    _lastEnabledChangeApplied = change;
                    _timer.Enabled = value;
                });
            }

            /// <summary>
            /// Stop the timer and release its window: at once on the UI thread, and through the UI
            /// thread's queue from any other thread, after any changes already queued. After the UI
            /// thread has shut down this runs on the calling thread, since nothing can tick any more.
            /// A change that is still in the queue when the timer is disposed does nothing.
            /// </summary>
            public void Dispose()
            {
                lock (_lock)
                {
                    _enabled = false;
                    _disposeCalled = true;
                }
                if (_owner._disposed || _owner.IsOnUiThread)
                {
                    DisposeTimer();
                    return;
                }
                try
                {
                    _owner.BeginInvoke(DisposeTimer);
                }
                // The UI thread shut down after the check above.
                catch (ObjectDisposedException)
                {
                    DisposeTimer();
                }
            }

            /// <summary>
            /// Dispose the WinForms timer and mark it so that later changes leave it alone.
            /// </summary>
            private void DisposeTimer()
            {
                _timerDisposed = true;
                _timer.Dispose();
            }
        }
    }
}
