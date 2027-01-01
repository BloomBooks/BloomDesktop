using System;
using System.Threading.Tasks;

namespace Bloom.Utils
{
    /// <summary>
    /// The thread that runs Bloom's main message loop, and the way to get work onto it. Code reaches
    /// the current one through <see cref="UiThread.Current"/>. This is only for the main UI thread: a
    /// control that lives on some other thread (OffScreenBrowser's, for one) is still invoked directly.
    /// </summary>
    public interface IUiThread
    {
        /// <summary>
        /// True when the calling thread is the UI thread, so work for the UI thread can run right here.
        /// </summary>
        bool IsOnUiThread { get; }

        /// <summary>
        /// Run <paramref name="action"/> on the UI thread and wait for it to finish. On the UI thread
        /// it runs inline, at once. An exception that the action throws reaches the caller.
        /// </summary>
        /// <exception cref="ObjectDisposedException">The UI thread shut down before the action ran.</exception>
        void Invoke(Action action);

        /// <summary>
        /// Run <paramref name="func"/> on the UI thread, wait for it to finish, and return its result.
        /// On the UI thread it runs inline, at once. An exception that the function throws reaches
        /// the caller.
        /// </summary>
        /// <exception cref="ObjectDisposedException">The UI thread shut down before the function ran.</exception>
        T Invoke<T>(Func<T> func);

        /// <summary>
        /// Start the asynchronous function <paramref name="func"/> on the UI thread (inline, at once,
        /// when the caller is already on it) and return a task that completes when the function's
        /// task does. The code after each <c>await</c> inside the function also runs on the UI thread.
        /// The call may wait while the function runs up to its first <c>await</c> that does not
        /// complete at once. The returned task always completes: with the function's result or
        /// exception when the function finishes, or with an <see cref="ObjectDisposedException"/>
        /// when the UI thread shuts down before the function could start or before it finished
        /// (code after an <c>await</c> that has not run by then never runs). These exceptions come
        /// back as the returned task's exception and are never thrown by this method itself, so a
        /// caller that awaits the task inside a <c>try</c> catches them there. A caller that awaits
        /// the task resumes where its own context sends it, not on the UI thread on that account.
        /// </summary>
        Task InvokeAsync(Func<Task> func);

        /// <summary>
        /// The same as <see cref="InvokeAsync(Func{Task})"/>, for a function whose task has a result,
        /// which the returned task carries.
        /// </summary>
        Task<T> InvokeAsync<T>(Func<Task<T>> func);

        /// <summary>
        /// Queue <paramref name="action"/> to run on the UI thread and return at once. Where a message
        /// loop is running and the call is made on the UI thread, the action still waits in the queue:
        /// it runs after the caller returns to the message loop, never before this method returns.
        /// Where there is no message loop to queue it on (see <see cref="NoUiThread"/>), the action
        /// runs inline, before this method returns. An exception that the action throws goes to the
        /// UI thread's unhandled-exception handling, not to the caller.
        /// </summary>
        /// <exception cref="ObjectDisposedException">The UI thread has shut down.</exception>
        void BeginInvoke(Action action);

        /// <summary>
        /// Raised on the UI thread each time its message queue empties. Adding or removing a handler is
        /// safe from any thread, and the handler always runs on the UI thread. A handler added or
        /// removed from another thread is added or removed when the UI thread next processes its
        /// queue, in the order the calls were made.
        /// </summary>
        event EventHandler Idle;

        /// <summary>
        /// Make a timer whose Tick is raised on the UI thread. It starts stopped.
        /// </summary>
        IUiTimer CreateTimer();
    }

    /// <summary>
    /// A timer that raises <see cref="Tick"/> on the UI thread, made by
    /// <see cref="IUiThread.CreateTimer"/>. Like the WinForms Timer, a tick only happens while the UI
    /// thread is processing messages, and ticks do not pile up while it is busy.
    /// A timer may be used from any thread, but one timer must not be started and stopped from
    /// different threads. On the UI thread a change takes effect at once, while from another thread it
    /// is queued on the UI thread and the call returns without waiting for it, so a worker never
    /// blocks on a busy UI thread. The changes that one thread makes take effect in the order it made
    /// them, but a Stop on the UI thread overtakes a worker's Start that is still in the queue, and the
    /// timer then runs. Dispose is the exception: whichever thread calls it, a disposed timer does not
    /// start again. A Tick handler may also stop its timer, provided that no worker starts it again.
    /// The getters return the values last set, by any thread, whether or not a queued change has taken
    /// effect yet; so a worker can see Enabled false just after its own Stop and the timer can still
    /// tick until the UI thread gets to the change.
    /// </summary>
    public interface IUiTimer : IDisposable
    {
        /// <summary>
        /// Milliseconds between ticks. Must be greater than zero. Setting a different value on a
        /// running timer restarts the wait for the next tick.
        /// </summary>
        /// <exception cref="ArgumentOutOfRangeException">The value set is zero or less.</exception>
        int Interval { get; set; }

        /// <summary>
        /// True from Start until Stop or Dispose: the value last set, by Start, Stop or this setter.
        /// Setting it is the same as calling Start or Stop. Once Dispose has been called it is false,
        /// and Start does nothing.
        /// </summary>
        bool Enabled { get; set; }

        /// <summary>
        /// Raised on the UI thread each time the interval passes while the timer is running. The
        /// sender is this timer.
        /// </summary>
        event EventHandler Tick;

        /// <summary>
        /// Start the timer. Starting a timer that is already running does nothing; to restart the wait
        /// for the next tick, call Stop and then Start.
        /// </summary>
        void Start();

        /// <summary>
        /// Stop the timer.
        /// </summary>
        void Stop();
    }
}
