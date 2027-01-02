using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Windows.Forms;
using Bloom.web;
using Bloom.web.controllers;
using Sentry;
using SIL.Reporting;
using SIL.Windows.Forms.Progress;

namespace Bloom
{
    // NB: these must have the exactly the same symbols
    public enum ModalIf
    {
        None,
        Alpha,
        Beta,
        All,
    }

    public enum PassiveIf
    {
        None,
        Alpha,
        Beta,
        All,
    }

    /// <summary>
    /// Provides a way to note a problem in the log and, depending on channel, notify the user.
    /// </summary>
    public class NonFatalProblem
    {
        // Guard against reentrant calls (e.g. ShowToast → SendBundle → ReportConnectionError → Report)
        // which cause infinite mutual recursion leading to a StackOverflowException.
        [ThreadStatic]
        private static bool s_isReporting;

        /// <summary>
        /// Always log, possibly inform the user, possibly throw the exception
        /// </summary>
        /// <param name="modalThreshold">Will show a modal dialog if the channel is this or lower</param>
        /// <param name="passiveThreshold">Will toast if channel is this or lower (and didn't modal) and shortUserLevelMessage is defined.</param>
        /// <param name="shortUserLevelMessage">Simple message that fits in small toast notification</param>
        /// <param name="moreDetails">Info adds information about the problem, which we get if they report the problem</param>
        /// <param name="exception"></param>
        /// <param name="showSendReport">Set to 'false' to eliminate yellow screens and "Report" links on toasts</param>
        public static void Report(
            ModalIf modalThreshold,
            PassiveIf passiveThreshold,
            string shortUserLevelMessage = null,
            string moreDetails = null,
            Exception exception = null,
            bool showSendReport = true,
            bool isShortMessagePreEncoded = false,
            bool skipSentryReport = false,
            bool showRequestDetails = false,
            string[] additionalFilesToInclude = null
        )
        {
            var originalException = exception;
            s_expectedByUnitTest?.ProblemWasReported();

            var channel = ApplicationUpdateSupport.ChannelName.ToLowerInvariant();

            try
            {
                shortUserLevelMessage = shortUserLevelMessage ?? "";
                var fullDetailedMessage = shortUserLevelMessage;
                if (!string.IsNullOrEmpty(moreDetails))
                    fullDetailedMessage =
                        fullDetailedMessage + System.Environment.NewLine + moreDetails;

                if (exception == null)
                {
                    //the code below is simpler if we always have an exception, even this thing that gives
                    //us the stacktrace we would otherwise be missing. Note, you might be tempted to throw
                    //and then catch an exception instead, but for some reason the resulting stack trace
                    //would contain only this method.
                    exception = new ApplicationException(new StackTrace().ToString());
                }

                if (Program.RunningUnitTests)
                {
                    //It's not clear to me what we can do that works for all unit test scenarios...
                    //We can imagine those for which throwing an exception at this point would be helpful,
                    //but there are others in which say, not finding a file is expected. Either way,
                    //the rest of the test should fail if the problem is real, so doing anything here
                    //would just be a help, not really necessary for getting the test to fail.
                    //So, for now I'm going to just go with doing nothing in general.
                    // We'll save a little information so we can write specific "this does not report a problem"
                    // tests.
                    LastNonFatalProblemReported = fullDetailedMessage;
                    return;
                }

                if (!skipSentryReport)
                {
                    if (originalException != null)
                        ReportSentryOnly(originalException, fullDetailedMessage);
                    else
                        ReportSentryOnly(shortUserLevelMessage, fullDetailedMessage);
                }

                //if this isn't going modal even for devs, it's just background noise and we don't want the
                //thousands of exceptions we were getting as with BL-3280
                if (modalThreshold != ModalIf.None)
                {
                    BloomAnalytics.ReportException(exception);
                }

                Logger.WriteError("NonFatalProblem: " + fullDetailedMessage, exception);

                //just convert from PassiveIf to ModalIf so that we don't have to duplicate code
                var passive = (ModalIf)ModalIf.Parse(typeof(ModalIf), passiveThreshold.ToString());
                var formForSynchronizing = Shell.GetShellOrOtherOpenForm();
                // This comes before the e2e branch below, so that what that branch marks as a
                // would-be dialog is what a person would really have seen as one.
                if (formForSynchronizing is ProgressDialog)
                {
                    // Targetting ProgressDialog doesn't work so well for toasts, since the dialog tends
                    // to disappear immediately and the user never sees the toast.
                    modalThreshold = passive;
                }

                if (Program.RunningE2eTests)
                {
                    // During an e2e/visual-regression run there is no human to dismiss a dialog, so a
                    // modal (or even a toast) here would hang the whole test run. The problem is
                    // already logged above. Write it to stderr instead, where the e2e fixture
                    // (launchBloom.ts) reads it, then return without showing any UI. The marker
                    // says whether a person on this channel would have seen a dialog, and the
                    // fixture fails a test that leaves such a problem untaken.
                    Console.Error.WriteLine(
                        E2eProblemLine(
                            WouldShowDialog(modalThreshold, channel),
                            fullDetailedMessage,
                            originalException
                        )
                    );
                    return;
                }

                // A Bloom that is quitting because its browser died still saves, which can find a
                // problem; with no person using it, nobody would close the dialog.
                var isQuittingUnwatched = Program.IsUsedByNoPerson && ProgramExit.ExitCode != 0;
                if (Program.RunningInConsoleMode || isQuittingUnwatched)
                {
                    // This is "nonfatal", so report as best we can (standard error) and keep going...
                    Console.Error.WriteLine($"Nonfatal problem: {fullDetailedMessage}");
                    return;
                }

                if (WouldShowDialog(modalThreshold, channel))
                {
                    try
                    {
                        if (showSendReport && !FatalExceptionHandler.UseFallback)
                        {
                            // N.B.: We should be more careful than ever about when we want 'showSendReport' to be 'true',
                            // since this new "nonfatal" UI doesn't have a "Cancel" button.
                            ProblemReportApi.ShowProblemDialog(
                                Form.ActiveForm,
                                exception,
                                fullDetailedMessage,
                                "nonfatal",
                                shortUserLevelMessage,
                                isShortMessagePreEncoded,
                                additionalFilesToInclude
                            );
                        }
                        else
                        {
                            ShowProblemInMessageBox(fullDetailedMessage, formForSynchronizing);
                        }
                    }
                    catch (Exception ex)
                    {
                        Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(ex);
                        //if we're running when the UI is already shut down, the above is going to throw.
                        //At least if we're running in a debugger, we'll stop here:
                        throw new ApplicationException(
                            fullDetailedMessage + "Error trying to report normally."
                        );
                    }
                    return;
                }

                if (
                    !string.IsNullOrEmpty(shortUserLevelMessage)
                    && Matches(passive).Any(s => channel.Contains(s))
                    && !s_isReporting
                )
                {
                    s_isReporting = true;
                    try
                    {
                        ShowToast(
                            shortUserLevelMessage,
                            exception,
                            fullDetailedMessage,
                            showSendReport,
                            showRequestDetails
                        );
                    }
                    finally
                    {
                        s_isReporting = false;
                    }
                }
            }
            catch (Exception errorWhileReporting)
            {
                // Don't annoy developers for expected error if the internet is not available.
                if (
                    errorWhileReporting.Message.StartsWith(
                        "Bloom could not retrieve the URL",
                        StringComparison.Ordinal
                    ) && Bloom.web.UrlLookup.FastInternetAvailable
                )
                {
                    Debug.Fail("error in nonfatalError reporting");
                }
                if (channel.Contains("developer") || channel.Contains("alpha"))
                    ErrorReport.NotifyUserOfProblem(
                        errorWhileReporting,
                        "Error while reporting non fatal error"
                    );
            }
        }

        private static void ShowProblemInMessageBox(
            string fullDetailedMessage,
            Form formForSynchronizing
        )
        {
            if (formForSynchronizing == null)
            {
                var uiControl = FatalExceptionHandler.ControlOnUIThread;
                if (uiControl == null || uiControl.IsDisposed)
                    return; // can't safely show a dialog

                if (FatalExceptionHandler.InvokeRequired)
                {
                    uiControl.BeginInvoke(
                        new Action(() =>
                        {
                            ShowProblemInMessageBox(fullDetailedMessage, null);
                        })
                    );
                    return;
                }

                MessageBox.Show(fullDetailedMessage, string.Empty, MessageBoxButtons.OK);
                return;
            }

            if (formForSynchronizing.InvokeRequired)
            {
                formForSynchronizing.BeginInvoke(
                    new Action(() =>
                    {
                        ShowProblemInMessageBox(fullDetailedMessage, formForSynchronizing);
                    })
                );
                return;
            }
            // We don't want any notification (MessageBox or toast) targetting a ProgressDialog,
            // since the dialog seems to disappear quickly and leave us hanging... and not able to show.
            // We'll keep the form if it's not a ProgressDialog in order to center our message properly.
            if (formForSynchronizing is ProgressDialog)
            {
                MessageBox.Show(fullDetailedMessage, string.Empty, MessageBoxButtons.OK);
            }
            else
            {
                MessageBox.Show(
                    formForSynchronizing,
                    fullDetailedMessage,
                    string.Empty,
                    MessageBoxButtons.OK
                );
            }
        }

        /// <summary>
        /// Sends a report to Sentry only (no log, no toast, etc.).
        /// Does not send to Sentry if ApplicationUpdateSupport.IsDev is true.
        /// Fails silently (unless throwOnException is true).
        /// </summary>
        /// <param name="exception">The exception to report to Sentry</param>
        /// <param name="message">An optional message to send with the exception to provide more context</param>
        /// <param name="throwOnException">If true, will rethrow any exception which occurs while reporting to Sentry.</param>
        /// <param name="configureScope">If supplied, gets a chance to add tags, extras, or a fingerprint to
        /// this one report. Note that <paramref name="message"/> becomes a breadcrumb, which Sentry neither
        /// indexes for searching nor uses when grouping events into issues; so when you need to be able to
        /// find these reports, or to keep them from being lumped in with superficially similar ones, set a
        /// tag or a fingerprint here instead of relying on the message.</param>
        /// <remarks>Note, some previous Sentry reports were adding the message as a fullDetailedMessage tag, but when we refactored
        /// to create this method, we decided to standardize on the more versatile breadcrumbs approach.</remarks>
        public static void ReportSentryOnly(
            Exception exception,
            string message = null,
            bool throwOnException = false,
            Action<Scope> configureScope = null
        )
        {
            if (ApplicationUpdateSupport.IsDev)
            {
                Debug.WriteLine(
                    "Developer, we though you might want to know that ReportSentryOnly() was called. Ignore if you like."
                );
                Debug.Indent();
                Debug.WriteLine(exception);
                Debug.Unindent();
                return;
            }
            try
            {
                if (configureScope == null)
                {
                    if (!string.IsNullOrWhiteSpace(message))
                        SentrySdk.AddBreadcrumb(message);
                    SentrySdk.CaptureException(exception);
                }
                else
                {
                    // WithScope gives us a temporary scope, so whatever the caller sets applies to
                    // this event alone rather than leaking onto everything reported afterwards.
                    // UPGRADE WARNING: this depends on Sentry 3.x semantics, where WithScope pushes
                    // a scope that the CaptureException inside the callback then picks up. Sentry
                    // 4.x deprecated WithScope in favour of CaptureException(exception, scope => ...).
                    // If you upgrade, port this too: otherwise the tags and fingerprints callers set
                    // here would silently stop being applied, and nothing would tell you - the
                    // callers' own unit tests configure a Scope directly and would still pass, while
                    // in production the events would quietly go back to being indistinguishable.
                    SentrySdk.WithScope(scope =>
                    {
                        configureScope(scope);
                        if (!string.IsNullOrWhiteSpace(message))
                            SentrySdk.AddBreadcrumb(message);
                        SentrySdk.CaptureException(exception);
                    });
                }
            }
            catch (Exception err)
            {
                // will only "do something" if we're testing reporting and have thus turned off checking for dev
                Debug.Fail(err.Message);

                if (throwOnException)
                    throw;
            }
        }

        /// <summary>
        /// Sends a report to Sentry only (no log, no toast, etc.).
        /// Does not send to Sentry if ApplicationUpdateSupport.IsDev is true.
        /// Fails silently.
        /// </summary>
        /// <param name="message">The message to send with the report</param>
        /// <param name="fullDetailedMessage">An optional message which can be added to the Sentry report</param>
        public static void ReportSentryOnly(string message, string fullDetailedMessage = null)
        {
            if (ApplicationUpdateSupport.IsDev)
            {
                Debug.WriteLine(
                    "Developer, we though you might want to know that ReportSentryOnly() was called. Ignore if you like."
                );
                Debug.Indent();
                Debug.WriteLine(message);
                Debug.WriteLine(fullDetailedMessage);
                Debug.Unindent();
                return;
            }
            try
            {
                var evt = new SentryEvent { Message = message };
                if (!string.IsNullOrWhiteSpace(fullDetailedMessage))
                    evt.SetExtra("fullDetailedMessage", fullDetailedMessage);
                evt.SetExtra("stackTrace", new StackTrace().ToString());
                SentrySdk.CaptureEvent(evt);
            }
            catch (Exception err)
            {
                // will only "do something" if we're testing reporting and have thus turned off checking for dev
                Debug.Fail(err.Message);
            }
        }

        private static void ShowToast(
            string shortUserLevelMessage,
            Exception exception,
            string fullDetailedMessage,
            bool showSendReport = true,
            bool showDetailsOnRequest = false
        )
        {
            ToastAction action = null;
            if (showSendReport)
            {
                action = new ToastAction
                {
                    Label = "Report",
                    L10nId = "ErrorReport.Report",
                    Callback = () =>
                    {
                        var formForSynchronizing = Shell.GetShellOrOtherOpenForm();
                        ProblemReportApi.ShowProblemDialog(
                            formForSynchronizing,
                            exception,
                            fullDetailedMessage,
                            "nonfatal",
                            shortUserLevelMessage
                        );
                    },
                };
            }
            else if (showDetailsOnRequest)
            {
                action = new ToastAction
                {
                    Label = "Details",
                    L10nId = "ErrorReport.Details",
                    Callback = () =>
                    {
                        ErrorReport.NotifyUserOfProblem(
                            new ShowAlwaysPolicy(),
                            null,
                            default(ErrorResult),
                            "{0}",
                            // NotifyDialog renders the message as HTML, so each line needs a <br>
                            // to show on its own line (BL-16915). Splitting on both characters
                            // also handles Linux newlines on Windows (and vice-versa).
                            string.Join(
                                "<br>",
                                fullDetailedMessage.Split(
                                    new[] { '\r', '\n' },
                                    StringSplitOptions.RemoveEmptyEntries
                                )
                            )
                        );
                    },
                };
            }

            ToastService.ShowToast(
                ToastType.Warning,
                text: shortUserLevelMessage,
                durationSeconds: 15,
                action: action
            );
        }

        /// <summary>
        /// What Report writes to stderr under --e2e, before the message, for a problem that a person
        /// would not have seen as a dialog. The e2e fixture (launchBloom.ts) looks for it.
        /// </summary>
        internal const string kE2eMarker = "Nonfatal problem (e2e): ";

        /// <summary>
        /// What Report writes to stderr under --e2e, before the message, for a problem that a person
        /// on this channel would have seen as a dialog. The e2e fixture fails a test that does not
        /// take such a problem itself.
        /// </summary>
        internal const string kE2eDialogMarker = "Nonfatal problem (e2e, would show a dialog): ";

        /// <summary>
        /// The one line that Report writes to stderr under --e2e: the marker, then the message and
        /// its details, then the exception that Report was given (its type, message and stack
        /// trace, with any inner exceptions), each of their lines joined to the next by " | ".
        /// The fixture reads only the marker's line, so everything that says what went wrong must
        /// be on it: otherwise a failure in a nightly run cannot say what threw.
        /// </summary>
        internal static string E2eProblemLine(
            bool wouldShowDialog,
            string fullDetailedMessage,
            Exception exception
        )
        {
            var text =
                exception == null ? fullDetailedMessage : fullDetailedMessage + "\n" + exception;
            var lines = text.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            return (wouldShowDialog ? kE2eDialogMarker : kE2eMarker) + string.Join(" | ", lines);
        }

        /// <summary>
        /// Whether a problem reported with this modal threshold shows a dialog on the named channel
        /// (compared lowercase, as Report does).
        /// </summary>
        internal static bool WouldShowDialog(ModalIf modalThreshold, string channel)
        {
            var lowerChannel = channel.ToLowerInvariant();
            return Matches(modalThreshold).Any(s => lowerChannel.Contains(s));
        }

        private static IEnumerable<string> Matches(ModalIf threshold)
        {
            switch (threshold)
            {
                case ModalIf.All:
                    return new string[]
                    {
                        "", /*will match anything*/
                    };
                case ModalIf.Beta:
                    return new string[] { "developer", "alpha", "beta" };
                case ModalIf.Alpha:
                    return new string[] { "developer", "alpha" };
                default:
                    return new string[] { };
            }
        }

        private static ExpectedByUnitTest s_expectedByUnitTest = null;
        public static string LastNonFatalProblemReported = null; // just for unit tests

        /// <summary>
        /// use this in unit tests to cleanly check that a message would have been shown.
        /// E.g.  using (new NonFatalProblem.ExpectedByUnitTest()) {...}
        /// </summary>
        public class ExpectedByUnitTest : IDisposable
        {
            private bool _reported;

            public ExpectedByUnitTest()
            {
                s_expectedByUnitTest?.Dispose();
                s_expectedByUnitTest = this;
            }

            internal void ProblemWasReported()
            {
                _reported = true;
            }

            public void Dispose()
            {
                s_expectedByUnitTest = null;
                if (!_reported)
                    throw new Exception("NonFatalProblem was expected but wasn't generated.");
            }
        }
    }
}
