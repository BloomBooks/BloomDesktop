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
        /// disposed, or has no window handle yet (the situation of BL-2918), counts as something going
        /// wrong.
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
            try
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
                    var delgate = (Action)
                        delegate
                        {
                            Invoke(
                                nameForErrorReporting,
                                control,
                                forceSynchronous,
                                throwIfAnythingGoesWrong,
                                action
                            );
                        };
                    if (forceSynchronous)
                    {
                        uiThread.Invoke(delgate);
                    }
                    else
                    {
                        uiThread.BeginInvoke(delgate);
                    }
                }
                else
                {
                    if (!control.IsHandleCreated)
                    {
                        //This situation happened in BL-2918, prompting the introduction of this safeinvoke
                        throw new ApplicationException(
                            "SafeInvoke.Invoke apparently called before control created ("
                                + nameForErrorReporting
                                + ")"
                        );

                        //note, resist the temptation to work around this by just making the handle be created with something like
                        //var unused = control.Handle
                        //I've read a rumour that this can create the handle "on the wrong thread".
                        //At a minimum, we would need to investigate the truth of that before using it here.
                    }
                    action();
                }
            }
            catch (Exception error)
            {
                if (throwIfAnythingGoesWrong)
                    throw;
                else
                {
                    Debug.Fail(
                        "This error would be swallowed in release version: " + error.Message
                    );
                    SIL.Reporting.Logger.WriteEvent("**** " + error.Message);
                }
            }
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
