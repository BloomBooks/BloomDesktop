using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Windows.Forms;
using Bloom.Utils;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.MiscUI
{
    /// <summary>
    /// This class is responsible for various dialogs we sometimes show at startup
    /// and other tasks we do early on but after the system is at least briefly idle.
    /// Some of these are also done when switching collections. In fact, it can be used
    /// any time we want several things to be done at idle time in a specified order.
    /// Currently manages
    /// - Splash screen
    /// - Notifying the 'fast splash screen' program typically used to launch Bloom
    ///   that it is no longer needed.
    /// - Dialog asking user to register
    /// - Dialog asking whether to auto-update
    /// - TeamCollection sync progress dialog (partly)
    /// - Several stages of 'idle' work to initialize LibraryListView (the book icons
    ///   in the collection tab)
    /// Complications:
    /// - TC progress dialog can't be postponed (at least without major rework after
    /// it completes)
    /// - Splash screen must be hidden before any other dialog shows (typically under it).
    /// The splash screen is shown as early as possible and until we are done with
    /// these idle tasks or a minimum time elapses (whichever comes second) or
    /// until we want to show some other UI that it would interfere with.
    ///
    /// </summary>
    public class StartupScreenManager
    {
        // The main collection of actions, to be done one at a time roughly in priority order
        // when the system is idle. (Currently, we only distinguish high and low priorities.)
        private static List<StartupAction> _startupActions = new List<StartupAction>();

        // The one, if any, that we are doing now. (Its action is currently invoked but
        // has not yet returned.)
        private static StartupAction _current;

        private static DateTime _earliestWeShouldCloseTheSplashScreen;
        private static SplashScreen _splashForm;

        private static Action _doWhenSplashScreenShouldClose;

        public static void StartManaging()
        {
            _earliestWeShouldCloseTheSplashScreen = DateTime.Now.AddSeconds(3);
            _splashForm = SplashScreen.CreateAndShow(); //warning: this does an ApplicationEvents()

            // Bloom is usually launched by a tiny EXE that displays a splash screen faster
            // than Bloom itself possibly could. As soon as we have our real splash screen up,
            // we want to take the next opportunity to get rid of it.
            AddStartupAction(() => CloseFastSplashScreen());
            UiThread.Current.Idle += DoStartupAction;
        }

        /// <summary>
        /// The specified action should be done when the system is idle and any previous
        /// tasks added have completed (subject to priority)
        /// </summary>
        /// <param name="task">The thing to do</param>
        /// <param name="shouldHideSplashScreen">If true, the splash screen will be hidden
        /// before starting the task, typically because it runs a dialog itself</param>
        /// <param name="lowPriority">Tasks where this is true are postponed until all
        /// tasks where it is false have completed, even if the higher priority tasks
        /// were added later.</param>
        /// <param name="needsToRun"> If not null, the task will run from zero to many times,
        /// until needsToRun returns false, before any subsequent tasks.</param>
        /// <returns></returns>
        public static IStartupAction AddStartupAction(
            Action task,
            bool shouldHideSplashScreen = false,
            bool lowPriority = false,
            Func<bool> needsToRun = null,
            string waitForMilestone = null,
            int maxTickWaitForMilestone = 0
        )
        {
            var startupAction = new StartupAction()
            {
                Priority = lowPriority ? StartupActionPriority.low : StartupActionPriority.high,
                ShouldHideSplashScreen = shouldHideSplashScreen,
                Task = task,
                NeedsToRun = needsToRun,
                WaitForMilestone = waitForMilestone,
                TickWaitForMilestone = maxTickWaitForMilestone,
            };
            _startupActions.Add(startupAction);
            EnableProcessing();
            return startupAction;
        }

        private static HashSet<string> _milestones = new HashSet<string>();
        private static readonly object _milestoneLock = new object();

        public static void StartupMilestoneReached(string what)
        {
            lock (_milestoneLock)
            {
                _milestones.Add(what);
                EnsureDependentMilestonesAreSet();
            }
        }

        public static void ClearStartupMilestone(string what)
        {
            lock (_milestoneLock)
            {
                _milestones.Remove(what);
                if (what == "teamSyncCompleted" || what == "collectionButtonsDrawn")
                    _milestones.Remove("startupBookSelectionReady");
            }
        }

        private static void EnsureDependentMilestonesAreSet()
        {
            if (
                _milestones.Contains("teamSyncCompleted")
                && _milestones.Contains("collectionButtonsDrawn")
            )
            {
                _milestones.Add("startupBookSelectionReady");
            }
        }

        public static bool StartupMilestoneHasBeenReached(string what)
        {
            lock (_milestoneLock)
            {
                return _milestones.Contains(what);
            }
        }

        /// <summary>
        /// The specified action (typically, closing a progress dialog) should be done
        /// when the system would otherwise have closed the splash screen (which
        /// typically was closed to make way for the progress dialog).
        /// This action may therefore be performed when all startup tasks complete
        /// and the standard delay has passed, or it may be performed sooner if
        /// we are about to start another task that requires the splash screen to
        /// be closed.
        /// </summary>
        public static void DoWhenSplashScreenShouldClose(Action doWhat)
        {
            if (
                _startupActions.FirstOrDefault(a => a.Enabled) == null
                && DateTime.Now > _earliestWeShouldCloseTheSplashScreen
            )
            {
                doWhat(); // already at the point where we would normally close it, just do immediately
            }
            else
            {
                Debug.Assert(
                    _doWhenSplashScreenShouldClose == null,
                    "can't handle more than one action to do when splash screen would close"
                );
                _doWhenSplashScreenShouldClose = doWhat; // save to do when the time for closing comes.
            }
        }

        // This is for one thing the Program's Main method wants to do when the splash
        // screen is closed. I'd rather it was just one of the actions, but we don't
        // normally close the splash screen until there are no actions left, and it
        // would take another priority setting to make it the very last...this special
        // case is less trouble.
        // It is NOT done when the splash screen is forcibly hidden to make way
        // for another window (since the current usage is to try to get Bloom's main
        // window front and focused).
        public static Action DoLastOfAllAfterClosingSplashScreen;

        /// <summary>
        /// True while that one-shot is still waiting to run, that is, while we are still in
        /// first-time startup and something is already going to bring the main window to the front
        /// when the splash screen closes. False once it has been consumed, which is the case every
        /// later time we open a collection (the user switching collections, or a reopen after a UI
        /// language or Collection Settings change). Callers who need the main window in front use
        /// this to decide whether they have to do it themselves. See BL-16784.
        /// Note that HideSplashScreenForDialog deliberately does not consume the one-shot, so this
        /// stays true through the startup path that shows the collection chooser.
        /// </summary>
        public static bool WillBringMainWindowToFrontWhenSplashCloses =>
            DoLastOfAllAfterClosingSplashScreen != null;

        /// <summary>
        /// Where it all happens. This method, invoked as a handler of UiThread.Current.Idle,
        /// picks one of _startupActions to run next, if one is not already running.
        /// They are done in the order added, except that high priority ones go first.
        /// If there are none, and the minimum time has expired, it closes the splash screen.
        /// </summary>
        /// <remarks>
        /// Internal rather than private only so that a test can drive one step of the queue without an
        /// idle event; see StartupScreenManagerTests.
        /// </remarks>
        internal static void DoStartupAction(object sender, EventArgs e)
        {
            if (_current != null)
            {
                // got Idle event while startup action in progress. Wait till it finishes.
                return;
            }

            // Everything below is guarded, not just the task invocation: hiding the splash screen and
            // running the "do this when the splash screen closes" action can throw too (both touch
            // forms that may already be disposed), and a throw from any of it would leave the queue
            // wedged just the same. See HandleStartupActionFailure. (BL-16678)
            try
            {
                PickAndRunNextStartupAction();
            }
            catch (Exception error)
            {
                HandleStartupActionFailure(error);
            }
        }

        /// <summary>
        /// The body of DoStartupAction: choose the next action that should run and run it, or close the
        /// splash screen and stand down when there are none left.
        /// </summary>
        private static void PickAndRunNextStartupAction()
        {
            _current = _startupActions.FirstOrDefault(a =>
                a.Enabled && a.Priority == StartupActionPriority.high
            );
            if (_current == null)
                _current = _startupActions.FirstOrDefault(a => a.Enabled);
            if (_current == null)
            {
                if (DateTime.Now > _earliestWeShouldCloseTheSplashScreen)
                {
                    // Stand down first. If closing the splash screen throws, we still want to be out of
                    // the idle queue: otherwise we would come straight back here on the next idle event
                    // and throw again, forever. (BL-16678)
                    UiThread.Current.Idle -= DoStartupAction;
                    CloseSplashScreen();
                }
                return;
            }

            if (
                _current.WaitForMilestone != null
                && !StartupMilestoneHasBeenReached(_current.WaitForMilestone)
            )
            {
                // If the caller has specified a possible delay, we'll wait that long before giving up
                // on the milestone.
                if (_current.TickWaitForMilestone > 0)
                {
                    _current.TickWaitForMilestone--;
                    _current = null; // nothing in progress we need to wait for
                    return; // we'll try again on another idle event
                }
                // Otherwise (or in addition), we'll give up on the milestone after a fixed time relative
                // to when the splash screen can be closed.
                if (DateTime.Now < _earliestWeShouldCloseTheSplashScreen.Add(new TimeSpan(0, 0, 5)))
                {
                    _current = null; // nothing in progress we need to wait for
                    return; // we'll try again on another idle event
                }
                else
                {
                    Logger.WriteEvent(
                        "Failed to get to startup milestone "
                            + _current.WaitForMilestone
                            + " after five seconds"
                    );
                    // And go ahead with the task, so we're not stuck forever.
                    // (Currently, waiting is just to help things happen in the optimum order for performance.)
                }
            }

            if (_current.ShouldHideSplashScreen)
            {
                bool tryAgainLater = false;
                if (_splashForm != null)
                {
                    _splashForm.Hide();
                    _splashForm = null; // it's gone, not needed again
                    tryAgainLater = true;
                }

                if (_doWhenSplashScreenShouldClose != null)
                {
                    _doWhenSplashScreenShouldClose();
                    _doWhenSplashScreenShouldClose = null;
                    tryAgainLater = true;
                }

                // The problem we ran into is that one one machine (but not another) was
                // that the TC progress dialog (which is a ReactDialog) was still showing when the next ReactDialog
                // (Do you want to auto update?) was being shown. This only happened because the TC progress dialog
                // sometimes has to stay open even after it is done, so we let other things continue.
                // In the previous code here, we do try to wait for the TC dialog to close first, but on Hatton's
                // machine somehow that didn't work... it lead to setting the ReactDialog Current when it wasn't null.
                // We considered a more principled approach of having ReactDialogs take a key so that multiple can be
                // open at the same time-- they have to tell us which key to use when they call "close". But the complexity
                // there just felt like it wasn't warranted.
                // So we have a bit of a hack here to work around that; if the topmost screen is not the shell,
                // then either some dialog is open, or Bloom itself is not the active app. The latter case
                // means that we effectively pause if there is a dialog waiting to be shown, which will come up
                // when you activate Bloom. We've decided to try and live with that for what we think is a corner case.
                if (Form.ActiveForm != null && !(Form.ActiveForm is Shell))
                {
                    tryAgainLater = true;
                }

                if (tryAgainLater)
                {
                    // Ok, now we've hidden whatever was in the way...but we might
                    // still be executing from the event loop of a modal dialog
                    // that we're trying to get rid of. Safest to wait until the system
                    // is idle one more time, when we'll find the same event, but
                    // nothing needing to be closed.
                    _current = null;
                    return;
                }
            }

            if (_current.NeedsToRun != null)
            {
                if (_current.NeedsToRun())
                {
                    _current.Task();
                    _current = null; // NOT done, but will be found again.
                    return;
                }
                else
                {
                    ConsiderCurrentTaskDone();
                    return;
                }
            }

            _current.Task();
            ConsiderCurrentTaskDone();
        }

        /// <summary>
        /// A startup action threw. Report it, and above all get it out of the queue so the rest of
        /// startup can go on.
        /// </summary>
        /// <remarks>
        /// This is not about hiding the error -- we report it as loudly as we can -- it is about not
        /// letting it wedge startup. DoStartupAction runs from UiThread.Current.Idle and returns immediately
        /// while _current is set, so an exception used to leave the queue dead for the rest of the run:
        /// the splash screen never closed, no later action ever ran (including the one that offers the
        /// Open/Create Collections dialog when a collection won't open), nothing went on to call
        /// ProgramExit.Exit() so not even its 20-second force-quit net was armed, and Main's finally
        /// never released the single-instance token. The user was left with an invisible Bloom they
        /// could neither see nor quit, and the next launch was turned away with "Bloom is already
        /// running". See BL-16678.
        /// </remarks>
        private static void HandleStartupActionFailure(Exception error)
        {
            // First, unwedge the queue. Do this before reporting, which shows a dialog and could throw
            // in its own right.
            ConsiderCurrentTaskDone();

            Logger.WriteError("A Bloom startup action failed", error);
            NonFatalProblem.Report(
                ModalIf.All,
                PassiveIf.None,
                "Bloom had a problem while starting up.",
                null,
                error
            );
        }

        /// <summary>
        /// Get the splash screen out of the way of a dialog we are about to show, without doing the
        /// things that belong to startup actually being over. In particular
        /// DoLastOfAllAfterClosingSplashScreen brings the main window to the front, which is both
        /// wrong here (there may not be one yet) and wasteful, since it is a one-shot: consuming it
        /// now means the main window doesn't come to the front when it finally does open.
        /// This does the same thing DoStartupAction does for a task with ShouldHideSplashScreen.
        /// </summary>
        public static void HideSplashScreenForDialog()
        {
            if (_splashForm != null)
            {
                _splashForm.Hide();
                _splashForm = null; // it's gone, not needed again
            }

            if (_doWhenSplashScreenShouldClose != null)
            {
                _doWhenSplashScreenShouldClose();
                _doWhenSplashScreenShouldClose = null;
            }
        }

        public static void PutSplashAbove(Form aboveThis)
        {
            if (_splashForm != null)
            {
                _splashForm.StayAboveThisWindow(aboveThis);
            }
        }

        /// <summary>
        /// Treat the current task as done, so we can start another. Typically this is
        /// called when its task() returns, but in one case we want to keep a dialog
        /// launched by the task showing (the Team Collection sync progress dialog)
        /// while other tasks continue. Since idle events happen while running the
        /// dialog, we can go on with the next task as long as we know the one for which
        /// the progress dialog was launched is complete.
        /// </summary>
        /// <summary>
        /// Forget every queued action and any action in progress. For tests: this queue is static, so a
        /// fixture that adds actions must clear them rather than running them out, which would execute
        /// whatever another fixture had left queued (and close the splash screen) at an arbitrary point
        /// in the run.
        /// </summary>
        internal static void ClearQueueForTests()
        {
            _startupActions.Clear();
            _current = null;
            UiThread.Current.Idle -= DoStartupAction;
        }

        public static void ConsiderCurrentTaskDone()
        {
            if (_current == null)
                return;
            _startupActions.Remove(_current);
            _current = null;
        }

        /// <summary>
        /// If Bloom was launched by a fast splash screen program, signal it to close.
        /// </summary>
        private static void CloseFastSplashScreen()
        {
            if (SIL.PlatformUtilities.Platform.IsLinux)
            {
                RobustFile.Delete("/tmp/BloomLaunching.now"); // (okay if file doesn't exist)
            }
            else if (SIL.PlatformUtilities.Platform.IsWindows)
            {
                // signal the native process (that launched us) to close the splash screen
                // (okay if there's nobody there to receive the signal)
                using (
                    var closeSplashEvent = new EventWaitHandle(
                        false,
                        EventResetMode.ManualReset,
                        "CloseSquirrelSplashScreenEvent"
                    )
                )
                {
                    closeSplashEvent.Set();
                }
            }
        }

        public static void CloseSplashScreen()
        {
            if (_splashForm == null || !_splashForm.IsDisposed)
            {
                // We just want to skip the following steps if _splashForm is there but disposed, as this will cause errors.
                // They should behave properly if _splashForm is null.
                _splashForm?.FadeAndClose(); //it's going to hang around while it fades,
                _doWhenSplashScreenShouldClose?.Invoke();
                DoLastOfAllAfterClosingSplashScreen?.Invoke();
            }

            _splashForm = null;
            _doWhenSplashScreenShouldClose = null; // Do these actions only once.
            DoLastOfAllAfterClosingSplashScreen = null;
        }

        public static void EnableProcessing()
        {
            UiThread.Current.Idle += DoStartupAction;
        }

        enum StartupActionPriority
        {
            high,
            low,
        }

        /// <summary>
        /// One item in our queue. (Since the class is private, the only members
        /// available outside StartupScreenManager are those in IStartupAction.)
        /// </summary>
        private class StartupAction : IStartupAction
        {
            public Action Task;

            // when non-null, Task needs to run, possibly repeatedly, as long as
            // NeedsToRun returns true.
            public Func<bool> NeedsToRun;

            public bool Enabled
            {
                get => _enabled;
                set
                {
                    _enabled = value;
                    // In case we ran out of tasks and shut down, we need to get going again.
                    // (It's OK if this task is already done. We'll just run one cycle, find no
                    // tasks, and shut down again.)
                    StartupScreenManager.EnableProcessing();
                }
            }

            public StartupActionPriority Priority;
            public bool ShouldHideSplashScreen;

            // If this is set, event handling should pause if the specified event has not occurred.
            public string WaitForMilestone;

            // If this is set, event handling should allow up to the specified number of ticks for
            // the milestone to be reached.
            public int TickWaitForMilestone;
            private bool _enabled = true;
        }
    }

    public interface IStartupAction
    {
        bool Enabled { get; set; }
    }
}
