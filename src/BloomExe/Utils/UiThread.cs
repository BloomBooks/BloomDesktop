using System;

namespace Bloom.Utils
{
    /// <summary>
    /// Where code finds the <see cref="IUiThread"/> for Bloom's main UI thread.
    /// </summary>
    /// <remarks>
    /// Most code that needs the UI thread is static or far from the dependency container, so this is a
    /// static holder rather than a registered service. Program.Main sets it to a
    /// <see cref="WinFormsUiThread"/> on the main thread before anything can subscribe to Idle, and
    /// sets it back to a <see cref="NoUiThread"/> when the main message loop has ended. Console
    /// commands, unit tests and the time after shutdown get a <see cref="NoUiThread"/>, which runs
    /// everything inline on the calling thread.
    /// </remarks>
    public static class UiThread
    {
        private static volatile IUiThread _current = new NoUiThread();

        /// <summary>
        /// The UI thread that Bloom's code should use. Read it at the moment of the call rather than
        /// keeping it, because Program replaces it as the main message loop starts and ends.
        /// </summary>
        public static IUiThread Current
        {
            get => _current;
            set => _current = value ?? throw new ArgumentNullException(nameof(value));
        }

        /// <summary>
        /// Run <paramref name="action"/> on the UI thread the next time it is idle, once only: add an
        /// Idle handler to <paramref name="uiThread"/> that removes itself and then runs the action.
        /// Safe to call from any thread.
        /// </summary>
        public static void DoOnceOnIdle(this IUiThread uiThread, Action action)
        {
            void HandleIdle(object sender, EventArgs args)
            {
                uiThread.Idle -= HandleIdle;
                action();
            }

            uiThread.Idle += HandleIdle;
        }

        /// <summary>
        /// Make <paramref name="uiThread"/> the current one until the returned object is disposed,
        /// which puts back the one that was current before. For tests, typically with a
        /// <see cref="NoUiThread"/> whose Idle and timers the test fires by hand.
        /// </summary>
        internal static IDisposable ReplaceForTests(IUiThread uiThread)
        {
            var previous = Current;
            Current = uiThread;
            return new Restorer(previous);
        }

        /// <summary>
        /// Puts back the UI thread that <see cref="ReplaceForTests"/> replaced.
        /// </summary>
        private sealed class Restorer : IDisposable
        {
            private readonly IUiThread _previous;

            /// <summary>
            /// Remember the UI thread to put back.
            /// </summary>
            public Restorer(IUiThread previous)
            {
                _previous = previous;
            }

            /// <summary>
            /// Put back the UI thread that was current before.
            /// </summary>
            public void Dispose()
            {
                Current = _previous;
            }
        }
    }
}
