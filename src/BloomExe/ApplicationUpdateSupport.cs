using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Properties;
using Bloom.web;
using L10NSharp;
using SIL.IO;
using SIL.PlatformUtilities;
using SIL.Reporting;
#if !__MonoCS__
using Bloom.ErrorReporter;
using Velopack;
#endif

namespace Bloom
{
    /// <summary>
    /// This class contains code to work with the Velopack package to handle automatic updating of
    /// Bloom to new versions. The key methods are called from WorkspaceView when Bloom is first idle or
    /// when the user requests an update.
    /// </summary>
    static class ApplicationUpdateSupport
    {
#if !__MonoCS__
        internal static IUpdateManager _bloomUpdateManager;
        private static UpdateInfo _newVersion;
#endif

        /// <summary>
        /// The environment variable that an e2e run sets to "1" to make the update code, and only
        /// the update code, treat a developer build as if it were on a release channel. See
        /// <see cref="UpdateCodeActsAsReleaseChannelForTests"/>.
        /// </summary>
        internal const string kActAsReleaseChannelVariable = "BLOOM_E2E_UPDATES_AS_RELEASE";

        /// <summary>
        /// The environment variable that names the <see cref="FakeUpdateScenario"/> an e2e run
        /// wants in place of the real update server. See <see cref="UpdateSource"/>.
        /// </summary>
        internal const string kFakeUpdatesVariable = "BLOOM_E2E_FAKE_UPDATES";

        private static IUpdateSource _updateSourceForUnitTests;

        /// <summary>
        /// Where the update code looks for updates. Normally Velopack and bloomlibrary.org. An e2e
        /// run gets a <see cref="FakeUpdateSource"/> by naming its scenario in
        /// BLOOM_E2E_FAKE_UPDATES, which Bloom reads only under --e2e, so nothing in a user's
        /// environment can turn the real updates off. A unit test sets one directly.
        /// </summary>
        internal static IUpdateSource UpdateSource
        {
            get
            {
                if (_updateSourceForUnitTests != null)
                    return _updateSourceForUnitTests;
                if (Program.RunningE2eTests)
                {
                    var scenario = Environment.GetEnvironmentVariable(kFakeUpdatesVariable);
                    if (!string.IsNullOrEmpty(scenario))
                        return FakeUpdateSource.FromName(scenario);
                }
                return new VelopackUpdateSource();
            }
        }

        /// <summary>
        /// Put <paramref name="source"/> in place of the real update server, and forget everything
        /// an earlier attempt left behind, so each unit test starts as Bloom does. Null puts the
        /// real server back.
        /// </summary>
        internal static void ResetForUnitTests(IUpdateSource source)
        {
            _updateSourceForUnitTests = source;
            _status = UploadStatus.NothingKnown;
            _updateException = null;
            _bloomUpdateManager = null;
            _newVersion = null;
            _lastDownloadPercent = 0;
            if (_installUpdateOnExit != null)
            {
                Application.ApplicationExit -= _installUpdateOnExit;
                _installUpdateOnExit = null;
            }
            _restartingAfterToastClicked = false;
        }

        /// <summary>
        /// True when an e2e run asked the update code to act as if this Bloom were on a release
        /// channel, so a test of the update code can run from a developer build. Read only under
        /// --e2e, so a user's environment cannot turn it on. It changes nothing but
        /// <see cref="WhyThisBloomCannotUpdateItself"/>: <see cref="IsDev"/> also decides whether
        /// problems are reported to Sentry and how the servers and React controls behave, and a
        /// test run must keep the developer build's behavior there.
        /// </summary>
        internal static bool UpdateCodeActsAsReleaseChannelForTests =>
            Program.RunningE2eTests
            && Environment.GetEnvironmentVariable(kActAsReleaseChannelVariable) == "1";

        /// <summary>
        /// Why this Bloom cannot update itself, in the words that the user is shown, or null when
        /// it can. Every way into the update code asks this first: Check for Updates, the timer that
        /// checks a minute after a collection opens, and the minimum-version dialog.
        /// (WorkspaceView also refuses for an all-users install -- SharedByAllUsers -- but we no
        /// longer ship one, so that is not here.)
        /// </summary>
        internal static string WhyThisBloomCannotUpdateItself()
        {
            if (Debugger.IsAttached)
                return "Sorry, you cannot check for updates from the debugger.";
            // A developer build has no channel to update from.
            if (IsDev && !UpdateCodeActsAsReleaseChannelForTests)
                return "Checking for updates is disabled on developer builds. No relevant channel.";
            return null;
        }

        internal enum BloomUpdateMessageVerbosity
        {
            Quiet,
            Verbose,
        }

        enum UploadStatus
        {
            // First call this session, or previous call(s) completed and found no updates
            // Transition to LookingForUpdates when we start looking
            NothingKnown,

            // gathering information
            // Transition to
            // - NothingKnown if we find no updates
            // - FoundUpdates if we find updates and autoupdate is off
            // - Downloading if we find updates and autoupdate is on
            LookingForUpdates,

            // We found updates, and autoupdate is off, so we are waiting for the user to say
            // whether to download and install them.
            // Transition to Downloading if the user agrees to go ahead.
            FoundUpdates,

            // Doing the download.
            // Transition to DownloadedWaitingForRestart when done.
            Downloading,

            // We have downloaded the updates and are waiting for the user to quit or restart Bloom
            // Never leaves this state until Bloom quits, at which point we install the new version.
            // If the user clicked a Restart toast, Bloom will restart automatically after the install.
            DownloadedWaitingForRestart,

            // something went wrong. We don't allow more tries this session.
            Failed,
        }

        static UploadStatus _status = UploadStatus.NothingKnown;
        private static Exception _updateException;

        /// <summary>
        /// True while a check for updates, or the download one led to, is still running. Bloom
        /// starts a check of its own a minute after a collection opens, so someone can ask for an
        /// upgrade while one is already under way; the minimum-version dialog waits this out
        /// rather than being told Bloom is busy (BL-16690).
        /// </summary>
        internal static bool IsBusyCheckingOrDownloading =>
            _status == UploadStatus.LookingForUpdates || _status == UploadStatus.Downloading;

        /// <summary>
        /// How far along the current download is, for the same dialog to show real progress while
        /// it waits: the wait can be twenty minutes on the connections where it happens at all, and
        /// a bar sitting at 0% that whole time reads as a hang. Gated on the status so a finished
        /// or cancelled download's last value cannot show up in a later attempt.
        /// </summary>
        internal static int CurrentDownloadPercent =>
            _status == UploadStatus.Downloading ? _lastDownloadPercent : 0;

        private static int _lastDownloadPercent;

        /// <summary>
        /// Set once we have arranged to install a downloaded update as Bloom exits. We must only do
        /// that once: applying the same update twice is how an upgrade fails, or restarts Bloom when
        /// nobody asked it to. Kept so that ResetForUnitTests can take it off Application.ApplicationExit:
        /// in a process with no main message loop, such as a test run, WinForms raises that event when
        /// a worker thread's message loop ends (see ApplicationContainer).
        /// </summary>
        private static EventHandler _installUpdateOnExit;

        // These three are all "this should not happen" cases, so we have never localized them.
        // They are constants only because each is said twice: once to the user, and once to the
        // caller through UpdateReporter.Finished, so that a caller which has to repeat it says
        // exactly what we said.
        internal const string kRestartToTryAgainMessage =
            "Restart Bloom to try checking for updates again";
        private const string kUnableToCheckMessage =
            "Bloom was unable to check for updates. Restart to try again.";
        internal const string kUnableToDownloadMessage =
            "Bloom was unable to download and install updates. Restart to try again.";

        /// <summary>
        /// See if any updates are available and if approved, download them. Once they are ready a notification
        /// pops up and the user can restart Bloom to run the new version. (Or if you don't, they will get installed
        /// when Bloom quits.)
        /// </summary>
        /// <param name="verbosity">Quiet if we are called from a timer; verbose if the user requested the check.</param>
        /// <param name="restartBloom">An action that is executed if the user clicks the toast that suggests
        /// a restart. This is the responsibility of the caller (the workspace view). It
        /// just shuts down Bloom; the update and restart are managed automatically by Velopack.</param>
        /// <param name="reporter">Where to say what is happening, and where to report the outcome.
        /// Toasts, if not given, which is the normal case.</param>
        /// <param name="userHasAlreadyAgreedToUpdate">Skip the "updates are available, do you want
        /// them?" step: the user has said yes somewhere else, so asking again would be odd.</param>
        internal static async void CheckForAVelopackUpdate(
            BloomUpdateMessageVerbosity verbosity,
            Action restartBloom,
            UpdateReporter reporter = null,
            bool userHasAlreadyAgreedToUpdate = false
        )
        {
            reporter = reporter ?? new ToastUpdateReporter();
            // In Bloom 6.3, we updated to DotNet 8. So at this point, there's no reason to check OS versions;
            // This Velopack-based update code only runs in 6.3, and 6.3 (at least by the time we release a beta)
            // only runs on an OS that is at least 10; in fact, it has to be quite a recent 10. But that check
            // needs to be in the old Squirrel code in 6.2, to prevent updating to 6.3 at all. If we're in 6.3,
            // we don't currently need to check OS version.
            // I'm keeping the old code to remember the last state of things for version checking. Sometime, 6.3
            // might need to check that someone has at least Windows 12 before updating to 7.0 or 8.0!
            // Earlier code just gave up without any message if the OS was too old.
            // The code here is written to display the "you are up to date" message, with the thought that
            // the user is as up-to-date as they can be on this OS. But that may not be true; we have no
            // way to know whether they are at the latest version for their OS. If JohnH agrees with my
            // idea that we should always say something when the user asks to check for updates, it should
            // be something like, "Bloom cannot automatically update to the latest version because your
            // operating system is too old to run it." It would be nice if we knew whether they have the
            // latest version for their OS, nicer still if we could update to it, but neither is currently
            // possible. Conceivably we could have a click action that opens Bloom's downloads page at the
            // section about latest version for each OS.

            // Here is the old code and earlier comment.
            // In early 2023, MS stopped updating WebView2 for Windows 7, 8, and 8.1. So for 5.4, we would like to "just get the latest 5.4".
            // But at the moment, we aren't investing in that. We're just stranding these users at whatever 5.4 version they have.
            // The other checks are for paranoia. We should not be calling this in those cases.
            //if (
            //    Environment.OSVersion.Version.Major < 10
            //    || InstallerSupport.SharedByAllUsers()
            //    || IsDev
            //)
            //{
            //    ShowToastForUpToDate(verbosity);
            //    return;
            //}

#if !__MonoCS__
            switch (_status)
            {
                case UploadStatus.NothingKnown:
                    // The rest of this method looks for them and deals with the results
                    break;
                case UploadStatus.Failed:
                    // Hopefully we don't get into this state.
                    ReportFailure(reporter, kRestartToTryAgainMessage);
                    return;
                case UploadStatus.LookingForUpdates:
                    // We don't need this message if the caller is the timer (presumably AFTER the user already
                    // asked us to check).
                    if (verbosity == BloomUpdateMessageVerbosity.Verbose)
                    {
                        reporter.Say(AlreadyCheckingMessage());
                    }

                    reporter.Finished(UpdateAttemptOutcome.Failed, null, AlreadyCheckingMessage());
                    return;
                // Conceivably the appropriate toast is still up. Very likely in the last case, since that
                // one doesn't go away. But it's harmless to show it again, and maybe the new animation will
                // help the user notice it.
                case UploadStatus.FoundUpdates:
                    // Unless the user has already said yes elsewhere, in which case asking again by
                    // toast would be strange -- go straight to downloading what we found.
                    if (userHasAlreadyAgreedToUpdate)
                    {
                        DownloadAndApplyUpdates(restartBloom, reporter);
                        return;
                    }
                    OfferFoundUpdates(reporter, restartBloom);
                    reporter.Finished(UpdateAttemptOutcome.Offered, null, null);
                    return;
                case UploadStatus.Downloading:
                    reporter.Say(DownloadingMessage());
                    reporter.Finished(UpdateAttemptOutcome.Failed, null, AlreadyCheckingMessage());
                    return;
                case UploadStatus.DownloadedWaitingForRestart:
                    OfferRestartToApplyDownload(
                        reporter,
                        _newVersion.TargetFullRelease.Version.ToString(),
                        restartBloom
                    );
                    // Already downloaded and already arranged to install on exit, so as far as the
                    // caller is concerned this is a success: quitting will install it.
                    reporter.Finished(
                        UpdateAttemptOutcome.Downloaded,
                        _newVersion?.TargetFullRelease?.Version?.ToString(),
                        null
                    );
                    return;
            }

            try
            {
                // We do not yet know of any updates. See if there are any.
                // (Conceivably, we could have found updates, but an even newer version has been
                // released since we checked. But if
                // we support checking again, we have to deal with the possibility that we already
                // downloaded updates for the version we found out about before. A very complicated
                // bit of code gets even more so. I decided that if we've detected a new version,
                // we won't actually look again during this run.)

                if (!GetUpdateUrl(verbosity, reporter, out var updateUrl))
                {
                    // Overwhelmingly the reason we can't work out where to look is that we can't
                    // reach the server.
                    reporter.Finished(UpdateAttemptOutcome.Failed, null, CannotConnectMessage());
                    return; // we can stay in NothingKnown state, allow user to try again.
                }

                // Now we're starting stuff we don't want to overlap with other update efforts.
                // Thus the other states all display a message and return above.
                _status = UploadStatus.LookingForUpdates;

                var options = new UpdateOptions
                {
                    // this number is arbitrary. We just want to speed up alpha (and maybe beta?) channel updates.
                    MaximumDeltasBeforeFallback = 2,
                };
                _bloomUpdateManager = UpdateSource.MakeUpdateManager(updateUrl, options);
                _newVersion = await _bloomUpdateManager.CheckForUpdatesAsync();
                if (_newVersion == null)
                {
                    if (verbosity == BloomUpdateMessageVerbosity.Verbose)
                    {
                        // Only say this if the user manually initiated the check.
                        reporter.Say(UpToDateMessage());
                    }
                    _bloomUpdateManager = null; // no updates, so no need to keep this object around
                    _status = UploadStatus.NothingKnown; // allows user to try again
                    reporter.Finished(UpdateAttemptOutcome.NothingNewer, null, null);
                    return;
                }

                // There are updates available. If the user is not installing updates automatically,
                // ask whether to download them -- unless they have already said yes somewhere else.
                if (!Settings.Default.AutoUpdate && !userHasAlreadyAgreedToUpdate)
                {
                    _status = UploadStatus.FoundUpdates;
                    OfferFoundUpdates(reporter, restartBloom);
                    reporter.Finished(UpdateAttemptOutcome.Offered, null, null);
                    return;
                }
            }
            catch (Exception e)
            {
                // Hopefully this is very rare. But we do want some indication of a problem if we
                // can't get updates.
                // Review: should we go straight to "NotifyUserOfProblem" if verbosity
                // is verbose (i.e., called by Check for Updates user action)?
                ReportFailure(reporter, kUnableToCheckMessage, e);
                return;
            }

            // If autoupdate is true, we just go ahead and download the updates.
            DownloadAndApplyUpdates(restartBloom, reporter);
#endif
        }

        private static async void DownloadAndApplyUpdates(
            Action restartBloom,
            UpdateReporter reporter
        )
        {
#if !__MonoCS__
            // One download at a time. The switch in CheckForAVelopackUpdate guards the way in, but
            // not this method, which the "Update Now" toast also calls straight from its click. A
            // toast left on screen from an earlier check plus the upgrade dialog -- which skips the
            // asking step -- can now both arrive here, and two DownloadUpdatesAsync calls on one
            // UpdateManager is not something we want to find out about in the field.
            if (_status == UploadStatus.DownloadedWaitingForRestart)
            {
                // Not a failure: it is already downloaded and already arranged to install when
                // Bloom exits. Telling the caller otherwise would send someone who asked to be
                // upgraded away to pick another collection, when the new Bloom is sitting ready.
                reporter.Finished(
                    UpdateAttemptOutcome.Downloaded,
                    _newVersion?.TargetFullRelease?.Version?.ToString(),
                    null
                );
                return;
            }
            if (_status == UploadStatus.Downloading)
            {
                reporter.Say(DownloadingMessage());
                reporter.Finished(UpdateAttemptOutcome.Failed, null, AlreadyCheckingMessage());
                return;
            }

            try
            {
                _status = UploadStatus.Downloading;
                _lastDownloadPercent = 0;
                reporter.Say(DownloadingMessage());

                await _bloomUpdateManager.DownloadUpdatesAsync(
                    _newVersion,
                    percent =>
                    {
                        _lastDownloadPercent = percent;
                        reporter.Percent(percent);
                    },
                    reporter.CancellationToken
                );

                // The transfer can finish in the very instant the user cancels, in which case the
                // await returns normally rather than throwing, and everything below would go on to
                // arrange an install they had just said no to. Checking here is what makes Cancel
                // mean it even in that sliver: the bits may be on disk, but no exit handler is
                // registered, so nothing installs.
                if (reporter.CancellationToken.IsCancellationRequested)
                {
                    _status = UploadStatus.NothingKnown;
                    reporter.Finished(UpdateAttemptOutcome.Cancelled, null, null);
                    return;
                }

                _status = UploadStatus.DownloadedWaitingForRestart;
                OfferRestartToApplyDownload(
                    reporter,
                    _newVersion.TargetFullRelease.Version.ToString(),
                    restartBloom
                );

                // When we exit, apply the updates. (If autoupdate is false, this is still appropriate,
                // because the user responded to the message about updates available by clicking "Update Now",
                // so we're just completing something already approved).
                // Only ever register one exit handler, however many times we come through here:
                // applying the same update twice is how an upgrade fails or restarts Bloom when
                // nobody asked it to.
                if (_installUpdateOnExit != null)
                {
                    reporter.Finished(
                        UpdateAttemptOutcome.Downloaded,
                        _newVersion?.TargetFullRelease?.Version?.ToString(),
                        null
                    );
                    return;
                }
                _installUpdateOnExit = (sender, args) => InstallDownloadedUpdateOnExit();
                Application.ApplicationExit += _installUpdateOnExit;

                reporter.Finished(
                    UpdateAttemptOutcome.Downloaded,
                    _newVersion?.TargetFullRelease?.Version?.ToString(),
                    null
                );
            }
            catch (OperationCanceledException)
            {
                // The user pressed Cancel, so Velopack abandoned the transfer. Leave no trace: no
                // exit handler was registered (we never got that far), nothing is downloaded, and
                // putting the status back to NothingKnown means a later attempt this session starts
                // cleanly rather than being told an update is already in progress.
                _status = UploadStatus.NothingKnown;
                reporter.Finished(UpdateAttemptOutcome.Cancelled, null, null);
            }
            catch (Exception e)
            {
                // Hopefully this is very rare. But it's dangerous not to catch all exceptions in an
                // async void method, according to a VS popup.
                ReportFailure(reporter, kUnableToDownloadMessage, e);
            }
#endif
        }

        /// <summary>
        /// What Bloom does as it exits once an update has been downloaded: hand the update to the
        /// update manager to install, unless the "Restart Bloom to Update" toast already did.
        /// </summary>
        internal static void InstallDownloadedUpdateOnExit()
        {
            // Write a file so that if the update fails (e.g., a running process prevents it),
            // we can detect it on the next launch and warn the user. A manager that installs nothing
            // (a test's fake) gets no file, which would only make the next launch warn that the
            // update failed.
            if (_bloomUpdateManager.InstallsUpdates)
                WriteUpdateAttemptFile(_newVersion.TargetFullRelease.Version.ToString());
            if (!_restartingAfterToastClicked)
            {
                // If the user clicked the toast, we already made the call to WaitExitThenApplyUpdates,
                // with arguments that WILL show a progress bar and restart Bloom.
                // If that didn't happen, we call it now with different args, so that the updates are applied
                // (but Bloom will not restart automatically).
                _bloomUpdateManager.WaitExitThenApplyUpdates(null, silent: true, restart: false);
            }
        }

        /// <summary>
        /// Say that the attempt has failed, and remember that it has: having got here we are not
        /// confident of being in a state where it is safe to try again this session.
        /// </summary>
        private static void ReportFailure(
            UpdateReporter reporter,
            string message,
            Exception e = null
        )
        {
            _status = UploadStatus.Failed;
            if (e != null)
                _updateException = e;
            // _updateException rather than e, deliberately. The one caller that passes no exception
            // is the "restart Bloom to try again" case, which only happens BECAUSE an earlier
            // attempt failed -- so the exception already on file is exactly the one a problem
            // report should carry.
            reporter.SayProblem(message, _updateException);
            reporter.Finished(UpdateAttemptOutcome.Failed, null, message);
        }

        // ------------------------------------------------------------------------------------
        // The words. Each of these is worked out once, here, and then given to whichever
        // UpdateReporter is in use, so that the toast route and the progress-dialog route say the
        // same thing without either knowing about the other.
        // ------------------------------------------------------------------------------------

        private static string UpToDateMessage() =>
            LocalizationManager.GetString("CollectionTab.UpToDate", "Your Bloom is up to date.");

        // Internal so the minimum-version dialog can say the same (already translated) thing
        // while it waits out a check another caller started.
        internal static string AlreadyCheckingMessage() =>
            LocalizationManager.GetString(
                "CollectionTab.UpdateCheckInProgress",
                "Bloom is already working on checking for updates."
            );

        private static string CannotConnectMessage() =>
            LocalizationManager.GetString(
                "CollectionTab.UnableToCheckForUpdate",
                "Could not connect to the server to check for an update. Are you connected to the internet?",
                "Shown when Bloom tries to check for an update but can't, for example because it can't connect to the internet, or a problems with our server, etc."
            );

        private static string UpdatesAvailableMessage() =>
            LocalizationManager.GetString(
                "CollectionTab.UpdatesAvailable",
                "A new version of Bloom is available."
            );

        private static string DownloadingMessage()
        {
            // Velopack may use a more sophisticated algorithm to decide which to download,
            // but this should be good enough to give the user an idea.
            var fullSize = _newVersion.TargetFullRelease.Size;
            var deltasSize = _newVersion.DeltasToTarget.Sum(d => d.Size);
            // With no deltas to add up we have to quote the full release, or we claim the download
            // is 0K. That is what happened for every full download, and Bloom asks for a full one
            // whenever the user is more than MaximumDeltasBeforeFallback builds behind -- so an
            // ordinary two-releases-behind user saw "(0K)". It only ever flashed past in a
            // five-second toast before; now it is what they read while they wait.
            var downloadSize =
                _newVersion.DeltasToTarget.Length == 0 ? fullSize : Math.Min(deltasSize, fullSize);
            return DownloadingMessage(
                _newVersion.TargetFullRelease.Version.ToString(),
                downloadSize / 1024
            );
        }

        private static string DownloadingMessage(string version, long sizeInK) =>
            String.Format(
                LocalizationManager.GetString(
                    "CollectionTab.Updating",
                    "Downloading update to {0} ({1}K)"
                ),
                version,
                sizeInK
            );

        private static string DownloadedMessage(string version) =>
            String.Format(
                LocalizationManager.GetString(
                    "CollectionTab.UpdateInstalled",
                    "Update for {0} is ready",
                    "Appears after Bloom has downloaded a program update in the background and is ready to switch the user to it the next time they run Bloom."
                ),
                version
            );

        // ------------------------------------------------------------------------------------
        // The two things we say that come with something for the user to click.
        // ------------------------------------------------------------------------------------

        private static void OfferFoundUpdates(UpdateReporter reporter, Action restartBloom)
        {
            reporter.OfferToDownload(
                UpdatesAvailableMessage(),
                LocalizationManager.GetString("CollectionTab.UpdateNow", "Update Now"),
                () => DownloadAndApplyUpdates(restartBloom, reporter)
            );
        }

        private static bool _restartingAfterToastClicked = false;

        private static void OfferRestartToApplyDownload(
            UpdateReporter reporter,
            string version,
            Action restartBloom
        )
        {
            reporter.OfferToRestart(
                DownloadedMessage(version),
                LocalizationManager.GetString(
                    "CollectionTab.RestartToUpdate",
                    "Restart Bloom to Update",
                    "Restart the Bloom program, not Windows"
                ),
                () =>
                {
                    ArrangeToApplyUpdateAndRestart();
                    restartBloom();
                }
            );
        }

        /// <summary>
        /// Hand the downloaded update to Velopack the way the "Restart Bloom to Update" toast does:
        /// with the arguments that show Velopack's own progress bar while it installs and then bring
        /// Bloom back by itself. The caller shuts Bloom down straight afterwards.
        ///
        /// The alternative, which the exit handler uses, applies the update quietly and does NOT
        /// relaunch. That is right when the user was quitting anyway and wrong when they have just
        /// asked to be upgraded, because it leaves them looking at a closed program having to start
        /// it again themselves.
        /// </summary>
        internal static void ArrangeToApplyUpdateAndRestart()
        {
#if !__MonoCS__
            // Only once. On the mid-session path both routes to this exist at the same time -- the
            // restart toast the workspace can show, and the upgrade dialog -- and handing the same
            // update to Velopack twice is how an install fails or Bloom relaunches when nobody
            // asked it to.
            if (_restartingAfterToastClicked)
                return;
            _restartingAfterToastClicked = true;
            _bloomUpdateManager?.WaitExitThenApplyUpdates(null, silent: false, restart: true);
            Logger.WriteMinorEvent("shutting Bloom down in order to apply updates");
#endif
        }

        // returns true if we should proceed with the update check.
        private static bool GetUpdateUrl(
            BloomUpdateMessageVerbosity verbosity,
            UpdateReporter reporter,
            out string updateUrl
        )
        {
            // For local testing, uncomment and adjust the following line.
            // Note that you need an absolute path; when testing an installed Bloom, even installed by a
            // locally-built installer, we are not running in output/debug or output/release, so there
            // is no automatic way to find output/installer/result.
            //updateUrl = "C:\\github\\BloomDesktop\\output\\installer\\result";
            //return true;
            updateUrl = null; // default for when we return true

            // Mostly, we're willing to use a cached value for this URL. But if verbosity is Verbose,
            // which means the user has asked us to check for updates and we're going to report even
            // if there is nothing to update, we need to know whether we are online NOW. I'm not sure what
            // Velopack will do if it can't access its URL, but it probably wouldn't be anything we'd like.
            // (Under the debugger, the update source gives the folder where we build installers.)
            var result = UpdateSource.LookupUpdateUrl(
                verbosity == BloomUpdateMessageVerbosity.Verbose
            );

            if (result.Error != null || string.IsNullOrEmpty(result.URL))
            {
                // no need to tell them we can't connect, if they didn't explicitly ask us to look for an update
                if (verbosity != BloomUpdateMessageVerbosity.Verbose)
                    return false;

                // but if they did, try and give them a hint about what went wrong
                if (result.IsConnectivityError)
                {
                    reporter.SayWarning(CannotConnectMessage());
                }
                else if (result.Error == null || string.IsNullOrWhiteSpace(result.Error.Message))
                {
                    SIL.Reporting.ErrorReport.NotifyUserOfProblem(
                        "Bloom failed to find if there is an update available, for some unknown reason."
                    );
                }
                else
                {
                    reporter.SayWarning(result.Error.Message);
                }

                return false;
            }

            updateUrl = result.URL;
            return true;
        }

        /// <summary>
        /// Gets the path to the file we write when Bloom is about to exit for a Velopack update.
        /// The channel name is included so that parallel installations on different channels
        /// (e.g. Alpha and Release) do not interfere with each other.
        /// </summary>
        internal static string UpdateAttemptFilePath
        {
            get
            {
                // Sanitize the channel name so it is safe to use in a file name.
                var safeChannel = Regex.Replace(ChannelName, @"[^A-Za-z0-9\-]", "-");
                var fileName = $"pending-velopack-update-{safeChannel}.txt";
                return Path.Combine(ProjectContext.GetBloomAppDataFolder(), fileName);
            }
        }

        /// <summary>
        /// Writes a file recording the current and target versions when Bloom is about to exit
        /// for a Velopack update. If the update fails, CheckForFailedUpdate() will detect it on
        /// the next launch and notify the user.
        /// </summary>
        private static void WriteUpdateAttemptFile(string targetVersion)
        {
            try
            {
                var fromVersion = Shell.GetShortVersionInfo();
                RobustFile.WriteAllText(
                    UpdateAttemptFilePath,
                    fromVersion + Environment.NewLine + targetVersion
                );
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not write Velopack update attempt file", e);
            }
        }

        /// <summary>
        /// Called at startup to check whether a previous Velopack update attempt failed (e.g.,
        /// because a running process prevented it). If so, sends an analytics event and shows a
        /// warning toast.
        /// </summary>
        internal static void CheckForFailedUpdate()
        {
#if !__MonoCS__
            var filePath = UpdateAttemptFilePath;
            if (!RobustFile.Exists(filePath))
                return;

            string fromVersion = null;
            string targetVersion = null;
            try
            {
                var lines = RobustFile.ReadAllLines(filePath);
                if (lines.Length >= 2)
                {
                    fromVersion = lines[0].Trim();
                    targetVersion = lines[1].Trim();
                }
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not read Velopack update attempt file", e);
            }

            // Always delete the file — whether the update succeeded or not we only want to
            // check once per recorded attempt.
            try
            {
                RobustFile.Delete(filePath);
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not delete Velopack update attempt file", e);
            }

            if (fromVersion == null || targetVersion == null)
                return;

            // Check whether we have successfully updated to at least the expected version.
            var currentVersion = Shell.GetShortVersionInfo();
            if (
                Version.TryParse(currentVersion, out var current)
                && Version.TryParse(targetVersion, out var target)
                && current >= target
            )
            {
                // Update succeeded; nothing to report.
                return;
            }

            var sentryMessage =
                "Velopack update failed: from "
                + fromVersion
                + " to "
                + targetVersion
                + "; running version "
                + currentVersion;
            NonFatalProblem.ReportSentryOnly(sentryMessage);

            var msg = String.Format(
                LocalizationManager.GetString(
                    "CollectionTab.VelopackUpdateFailed",
                    "Bloom failed to update from version {0} to version {1}. If this continues to happen, try restarting your computer. If it still happens, please Report a Problem."
                ),
                fromVersion,
                targetVersion
            );
            ToastService.ShowToast(ToastType.Warning, text: msg, durationSeconds: 20);
#endif
        }

        internal static void DebugShowToastScenario(string scenario, Action restartBloom = null)
        {
            restartBloom ??= () => { };
            var reporter = new ToastUpdateReporter();

            switch (scenario)
            {
                case "looking":
                    reporter.Say(AlreadyCheckingMessage());
                    return;
                case "upToDate":
                    reporter.Say(UpToDateMessage());
                    return;
                case "foundUpdates":
                    OfferFoundUpdates(reporter, restartBloom);
                    return;
                case "downloading":
                    reporter.Say(DownloadingMessage("9.9.9", 123));
                    return;
                case "downloadedWaitingForRestart":
                    OfferRestartToApplyDownload(reporter, "9.9.9", restartBloom);
                    return;
                case "error":
                    reporter.SayProblem(
                        kUnableToDownloadMessage,
                        new ApplicationException("Debug update error")
                    );
                    return;
                case "failure":
                    reporter.SayWarning(CannotConnectMessage());
                    return;
                default:
                    throw new ArgumentException(
                        $"Unknown update toast debug scenario '{scenario}'"
                    );
            }
        }

        internal const string kChannelNameForUnitTests = "TestChannel";

        public static bool IsDevOrAlpha
        {
            get
            {
                var channel = ApplicationUpdateSupport.ChannelName.ToLowerInvariant();
                return channel.Contains("developer")
                    || channel.Contains("alpha")
                    || channel.Contains("unstable");
            }
        }
        public static bool IsDev
        {
            get
            {
                var channel = ApplicationUpdateSupport.ChannelName.ToLowerInvariant();
                return channel.Contains("developer");
            }
        }
        public static string ChannelName
        {
            get
            {
                if (Program.RunningUnitTests)
                    return kChannelNameForUnitTests;

                var path = Assembly
                    .GetEntryAssembly()
                    .ManifestModule.FullyQualifiedName.Replace('\\', '/');
                // Use a very specific channel name on developer machines based on build configuration.
                if (
                    path.Contains("/output/Debug/")
                    && path.EndsWith("/Bloom.dll", StringComparison.Ordinal)
                )
                    return "Developer/Debug"; // verifies this code is running on a developer machine.
                if (
                    path.Contains("/output/Release/")
                    && path.EndsWith("/Bloom.dll", StringComparison.Ordinal)
                )
                    return "Developer/Release"; // verifies this code is running on a developer machine.
                if (Platform.IsUnix)
                {
                    // The specific directories where the program is installed reflect
                    // the status ("channel") of the program on Linux.
                    if (path.Contains("/bloom-desktop-alpha/"))
                        return "Alpha";
                    if (path.Contains("/bloom-desktop-beta/"))
                        return "Beta";
                    // The next two have never existed yet, but maybe someday we'll want to use them.
                    if (path.Contains("/bloom-desktop-betainternal/"))
                        return "BetaInternal";
                    if (path.Contains("/bloom-desktop-internal/"))
                        return "ReleaseInternal";
                    return "Release";
                }
                // If path contains /BloomX/current/, then X is the channel name.
                // Note that the path is to the Bloom.dll, not to the Bloom{channel}.exe.
                // Also note that the Release will just have "/Bloom/current/"
                var match = Regex.Match(path, @"/Bloom([^/]*)/current/", RegexOptions.IgnoreCase);
                if (match.Success)
                {
                    var channelName = match.Groups[1].Value;
                    if (!string.IsNullOrEmpty(channelName))
                        return channelName.Replace("-arm64", "");
                }
                return "Release";
            }
        }
    }
}
