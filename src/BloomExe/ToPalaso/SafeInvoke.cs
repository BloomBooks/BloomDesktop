using System;
using System.Diagnostics;
using System.Windows.Forms;
using Bloom.Utils;
using SIL.Code;

namespace Bloom.ToPalaso
{
    class SafeInvoke
    {
        /// <summary>
        /// Run an action on the UI thread, provided the control it concerns is still alive there.
        /// </summary>
        /// <remarks>
        /// The work reaches the UI thread through <see cref="UiThread.Current"/>; the control is only
        /// checked, never invoked on. It is checked on the calling thread and again on the UI thread
        /// just before the action runs, because it may be disposed in between. A control that is
        /// disposed, or has no window handle yet (the situation of BL-2918), when this is called
        /// counts as something going wrong. Work that was queued (from another thread, without
        /// <paramref name="forceSynchronous"/>) for a control that is gone by the time the UI thread
        /// gets to it is dropped, with a line in the log, as work queued on a control's own window
        /// is when the window is destroyed. Callers queue refreshes of controls that the user can
        /// close at any moment, so that is a normal event and not an error.
        /// </remarks>
        /// <param name="nameForErrorReporting">Names the work in error messages and the log.</param>
        /// <param name="control">The control the action concerns. Null throws ArgumentNullException,
        /// whatever <paramref name="throwIfAnythingGoesWrong"/> says.</param>
        /// <param name="forceSynchronous">From another thread, wait for the action to run rather than
        /// queueing it and returning. On the UI thread the action always runs inline.</param>
        /// <param name="throwIfAnythingGoesWrong">When false, an exception from the checks or from the
        /// action is logged, and fails a debug build's assertion, instead of being thrown. When the
        /// action was queued, a thrown exception goes to the UI thread's unhandled-exception
        /// handling.</param>
        /// <param name="action">The work to do on the UI thread.</param>
        public static void Invoke(
            string nameForErrorReporting,
            Control control,
            bool forceSynchronous,
            bool throwIfAnythingGoesWrong,
            Action action
        )
        {
            Guard.AgainstNull(control, nameForErrorReporting); // throw this one regardless of the throwIfAnythingGoesWrong

            //mostly following http://stackoverflow.com/a/809186/723299
            RunUnderErrorPolicy(
                throwIfAnythingGoesWrong,
                () =>
                {
                    if (control.IsDisposed)
                    {
                        throw new ObjectDisposedException(
                            "Control is already disposed. (" + nameForErrorReporting + ")"
                        );
                    }
                    var uiThread = UiThread.Current;
                    if (!uiThread.IsOnUiThread)
                    {
                        if (forceSynchronous)
                        {
                            uiThread.Invoke(
                                delegate
                                {
                                    Invoke(
                                        nameForErrorReporting,
                                        control,
                                        forceSynchronous,
                                        throwIfAnythingGoesWrong,
                                        action
                                    );
                                }
                            );
                        }
                        else
                        {
                            if (!control.IsHandleCreated)
                                throw MakeCalledBeforeControlCreatedException(
                                    nameForErrorReporting
                                );
                            uiThread.BeginInvoke(() =>
                                RunQueuedWork(
                                    nameForErrorReporting,
                                    control,
                                    throwIfAnythingGoesWrong,
                                    action
                                )
                            );
                        }
                    }
                    else
                    {
                        if (!control.IsHandleCreated)
                        {
                            //This situation happened in BL-2918, prompting the introduction of this safeinvoke
                            throw MakeCalledBeforeControlCreatedException(nameForErrorReporting);

                            //note, resist the temptation to work around this by just making the handle be created with something like
                            //var unused = control.Handle
                            //I've read a rumour that this can create the handle "on the wrong thread".
                            //At a minimum, we would need to investigate the truth of that before using it here.
                        }
                        action();
                    }
                }
            );
        }

        /// <summary>
        /// Run <paramref name="work"/>, and throw an exception from it if
        /// <paramref name="throwIfAnythingGoesWrong"/> is true; otherwise log the exception and fail
        /// a debug build's assertion.
        /// </summary>
        private static void RunUnderErrorPolicy(bool throwIfAnythingGoesWrong, Action work)
        {
            try
            {
                work();
            }
            catch (Exception error)
            {
                if (throwIfAnythingGoesWrong)
                    throw;
                ReportSwallowedError(error);
            }
        }

        /// <summary>
        /// Run work that <see cref="Invoke"/> queued for the UI thread, now that the UI thread has
        /// got to it. If the control has been disposed or lost its window handle since the work was
        /// queued, the work is dropped and the log says so; nothing is thrown or reported, because
        /// the control the work was for no longer exists, which is not an error of the caller's.
        /// An exception from the action itself is thrown or swallowed according to
        /// <paramref name="throwIfAnythingGoesWrong"/>.
        /// </summary>
        private static void RunQueuedWork(
            string nameForErrorReporting,
            Control control,
            bool throwIfAnythingGoesWrong,
            Action action
        )
        {
            if (control.IsDisposed || !control.IsHandleCreated)
            {
                SIL.Reporting.Logger.WriteEvent(
                    "SafeInvoke dropped queued work for "
                        + nameForErrorReporting
                        + " because its control was gone by the time the UI thread got to it"
                );
                return;
            }
            RunUnderErrorPolicy(throwIfAnythingGoesWrong, action);
        }

        /// <summary>
        /// The error for work that concerns a control whose window handle does not exist yet.
        /// </summary>
        private static ApplicationException MakeCalledBeforeControlCreatedException(
            string nameForErrorReporting
        )
        {
            return new ApplicationException(
                "SafeInvoke.Invoke apparently called before control created ("
                    + nameForErrorReporting
                    + ")"
            );
        }

        /// <summary>
        /// Log an error that the caller asked not to have thrown, and fail a debug build's assertion
        /// so that a developer sees it.
        /// </summary>
        private static void ReportSwallowedError(Exception error)
        {
            Debug.Fail("This error would be swallowed in release version: " + error.Message);
            SIL.Reporting.Logger.WriteEvent("**** " + error.Message);
        }

        /// <summary>
        /// This version just makes it clear that the call is permissive, won't bother the user
        /// if something goes wrong, which is appropriate for
        /// many background-->foreground ui tasks, like refreshing.
        /// </summary>
        public static void InvokeIfPossible(
            string nameForErrorReporting,
            Control control,
            bool forceSynchronous,
            Action action
        )
        {
            Invoke(nameForErrorReporting, control, forceSynchronous, false, action);
        }
    }
}
