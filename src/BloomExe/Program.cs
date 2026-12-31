using System;
using System.Collections.Generic;
using System.Configuration;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Runtime.ExceptionServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.CLI;
using Bloom.Collection;
using Bloom.Collection.BloomPack;
using Bloom.CollectionChoosing;
using Bloom.ErrorReporter;
using Bloom.FreezeDoctor;
using Bloom.ImageProcessing;
using Bloom.MiscUI;
using Bloom.Properties;
using Bloom.Registration;
using Bloom.SafeXml;
using Bloom.TeamCollection;
using Bloom.ToPalaso;
using Bloom.Utils;
using Bloom.web;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using BloomFreezeDoctor.Protocol;
using BloomTemp;
using CommandLine;
using L10NSharp;
using L10NSharp.Windows.Forms;
using Newtonsoft.Json.Linq;
using Sentry;
using SIL.Core.Desktop.i18n;
using SIL.IO;
using SIL.Reporting;
using SIL.Windows.Forms.Miscellaneous;
using SIL.Windows.Forms.Registration;
using SIL.Windows.Forms.Reporting;
using SIL.Windows.Forms.UniqueToken;
using SIL.WritingSystems;

namespace Bloom
{
    static class Win32Imports
    {
        // Use DllImport to import the Win32 MessageBox function.  This is used for a fatal crash message on Windows.
        [System.Runtime.InteropServices.DllImport(
            "user32.dll",
            CharSet = System.Runtime.InteropServices.CharSet.Unicode
        )]
        public static extern int MessageBox(IntPtr hWnd, String text, String caption, uint type);
    }

    static class Program
    {
        private const string _mutexId = "bloom";

        //static HttpListener listener = new HttpListener();

        /// <summary>
        /// We have one project open at a time, and this helps us bootstrap the project and
        /// properly dispose of various things when the project is closed.
        /// </summary>
        private static ProjectContext _projectContext;
        private static int _uiThreadId;
        private static ApplicationContainer _applicationContainer;

        // When switching collections from inside the app, we need to fully close the current Shell and
        // dispose the current ProjectContext before starting to open the next collection.
        private static string _collectionPathToOpenAfterCurrentProjectClosed;

        public static bool StartUpWithFirstOrNewVersionBehavior;

        static string _originalPreload; // saves LD_PRELOAD environment variable for restarting Bloom
#if PerProjectMutex
        private static Mutex _oneInstancePerProjectMutex;
#else
        // Some splash screen management variables were moved from here to StartupScreenManager.
        // Not sure what should be done about them if we ever turn on PerProjectMutex.
#endif
        internal static string PathToBookDownloadedAtStartup { get; set; }

        private static bool _supressRegistrationDialog = false;

#if !__MonoCS__
        [System.Runtime.InteropServices.DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int pid);
#endif

        /// <summary>
        /// The UI language of the system when the program starts
        /// </summary>
        internal static CultureInfo UserInterfaceCulture = CultureInfo.CurrentUICulture;

        public static bool RunningOnUiThread => Thread.CurrentThread.ManagedThreadId == _uiThreadId;

        // Background threads creating thumbnails need to be canceled if the project window
        // closes down, which shuts down the BloomServer.
        // See https://silbloom.myjetbrains.com/youtrack/issue/BL-6214.
        public static CancellationTokenSource BloomThreadCancelService;

        public static SynchronizationContext MainContext { get; private set; }

        // The UI thread object that UiThread.Current holds while the main message loop can run.
        private static WinFormsUiThread _winFormsUiThread;

        /// <summary>
        /// Once the main message loop has ended, send UI-thread work inline again (as UiThread.Current
        /// does when there is no UI) and stop the WinForms UI thread object, so that nothing waits for a
        /// loop that will not run again. Call on the main thread. Safe to call more than once.
        /// </summary>
        private static void EndUiThread()
        {
            if (_winFormsUiThread == null)
                return;
            UiThread.Current = new NoUiThread();
            _winFormsUiThread.Dispose();
            _winFormsUiThread = null;
        }

        internal static int? StartupVitePort { get; private set; }
        internal static string StartupLabel { get; private set; }
        internal static bool StartupAutomation { get; private set; }

        // --dont-disturb: something other than the person at the keyboard is driving this Bloom
        // (an agent, or the e2e and visual-regression suites on a developer's machine), so no
        // window it opens may take the foreground or the keyboard. Separate from --automation,
        // which ./go.sh passes to every developer Bloom: a developer testing by hand wants the
        // ordinary behavior, and so does a test run on CI, where nobody else is at the screen.
        // Bloom's own windows honor it (Shell, SplashScreen, ReactDialog, the WinForms dialogs
        // through ShowWithoutActivation, and Extensions.BringToFrontNow); native Windows dialogs,
        // such as a file picker or a MessageBox, are activated by Windows regardless.
        internal static bool StartupDontDisturb { get; private set; }

        // Experimental features an e2e run asked for, passed as
        // --experimental-features <comma-separated tokens>, or null when none were asked for.
        // Only accepted together with --e2e; see ExperimentalFeatures.TokensOfEnabledFeatures.
        internal static string StartupExperimentalFeatures { get; private set; }

        // Control port of the dev launcher (scripts/watchBloomExe.mjs) that started
        // this Bloom, passed as --launcher-port. When present, DevLauncher watches for
        // pending C# changes and offers a dev-only toast that asks the launcher to
        // rebuild and relaunch us.
        internal static int? StartupLauncherPort { get; private set; }

        // The folder --user-settings-folder asked Bloom to keep its user settings in, or null
        // when none was named. BloomSettingsProvider is what acts on it; this copy is only for
        // reporting what was requested.
        internal static string StartupUserSettingsFolder { get; private set; }

        // The name --log-name gave this Bloom's log, or null when none was named. Bloom then logs
        // to %TEMP%\SIL\Bloom\<name>-<its process id>_Log.txt instead of the Log.txt that every
        // Bloom on the machine shares. The process id keeps each Bloom of one run to a file of its
        // own: the copy that finishes a collection rename starts while its parent still holds the
        // parent's log open, and the parent rewrites that file as it shuts down.
        internal static string StartupLogName { get; private set; }

        internal static string StartupRequestedPortSummary =>
            string.Join(
                ", ",
                new[]
                {
                    StartupAutomation ? "automation=true" : null,
                    StartupDontDisturb ? "dontDisturb=true" : null,
                    StartupVitePort.HasValue ? $"vitePort={StartupVitePort.Value}" : null,
                    StartupLauncherPort.HasValue
                        ? $"launcherPort={StartupLauncherPort.Value}"
                        : null,
                    StartupUserSettingsFolder != null
                        ? $"userSettingsFolder={StartupUserSettingsFolder}"
                        : null,
                }.Where(value => value != null)
            );

        [STAThread]
        static int Main(string[] args1)
        {
            // First, before anything can capture the culture: the process runs invariant, and the
            // user's regional format is kept in UserCulture.Current (BL-16981).
            UserCulture.UseInvariantCulture();
            // AttachConsole(-1);	// Enable this to allow Console.Out.WriteLine to be viewable (must run Bloom from terminal, AFAIK)
            _ownsSingleInstanceToken = false;
            _uiThreadId = Thread.CurrentThread.ManagedThreadId;
            // Configure TempFile to create temp files with a "bloom" prefix so we can
            // catch stuff we make that doesn't get cleaned up properly, including in our
            // final call to CleanupTempFolder. Also prevents our temp files competing with
            // other programs for 64K available default temp file names.
            TempFile.NamePrefix = "bloom";

            // Parse our own startup arguments before anything reads Settings.Default:
            // --user-settings-folder decides where the settings live (the parser hands it to
            // BloomSettingsProvider), and a settings provider fixes its location when it is
            // constructed, which happens the first time a setting is read. The parser also comes
            // before the logger starts, because --log-name decides where the log goes; so the
            // parser must not write to the log.
            var args = ParseStartupPortArguments(args1, out var startupPortErrorMessage);
            // A rejected command line may have left a name that was never checked.
            if (StartupLogName == null || startupPortErrorMessage != null)
                Logger.Init();
            else
                Logger.Init(StartupLogName + "-" + Environment.ProcessId);
            BloomAssertListener.Install();
            if (startupPortErrorMessage != null)
            {
                // A rejected launch touches no settings, its own or anyone else's, so the error is
                // reported before anything reads Settings.Default. CheckForCorruptUserConfig and
                // SetUpLocalization below both do, and a rejected launch owns no settings folder
                // (the parser hands one to BloomSettingsProvider only for an accepted command
                // line), so they would read, and might repair, the shared profile of whoever is
                // running Bloom. Only what a message box needs is set up.
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                MessageBox.Show(
                    startupPortErrorMessage,
                    "Bloom",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            CheckForCorruptUserConfig();
            // Tell any Freeze Doctor already running that a Bloom has started, as early in Main as it can
            // go, so it adopts us at once instead of at its next five-second sweep. Everything before this
            // is time in which a hang or a crash cannot be doctored, because Bloom only asks for a dump if
            // a Doctor is already watching; announced from where the Doctor is launched, much further
            // down, it would arrive after the sweep had found us anyway.
            //
            // Not any earlier than this, though: it reads a setting, and CheckForCorruptUserConfig above is
            // what makes reading one safe.
            DoctorLauncher.AnnounceToAnyDoctor();
            // Ensure that the registration information is loaded early before Team Collection
            // needs it.
            Registration.Registration.Default.EnsureLoaded();

            // This needs to be done before we create any WebView2s, so they will inherit
            // our DPI awareness and render fonts better.
            // Even though BloomExe.csproj sets ApplicationHighDpiMode=PerMonitorV2,
            // that alone was not sufficient in Bloom's custom startup path. One likely
            // reason is that Bloom does not use the standard generated WinForms startup
            // initialization path that newer templates rely on. In testing, Bloom and
            // its root WebView2 still came up as only System DPI aware until we made
            // the explicit WinForms call here.
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);

            // Initializing localization can pop up a dialog if the system language
            // is not one of our supported languages. The following calls must be done
            // before any UI windows are displayed, so we do them here before we call
            // SetUpLocalization().  See BL-13708.
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            // The next line preserves the appearance from before we changed to .NET 8.
            // This includes the dialog sizes because WinForms scaling is based on the default font,
            // which changed in .NET 8.  See BL-15518.
            Application.SetDefaultFont(new System.Drawing.Font("Microsoft Sans Serif", 8.25f));

            // We use crowdin for localizing, and they require a directory per language setup.
            LocalizationManager.UseLanguageCodeFolders = true;
            // We want only good localizations in Bloom.
            // REVIEW: should the setting be used only for alpha and beta?
            LocalizationManager.ReturnOnlyApprovedStrings = !Settings
                .Default
                .ShowUnapprovedLocalizations;
            // We want to do this very early. It needs to happen before anything tries to get localized strings.
            // For example, it should be before we try to get the unique token (BL-13268).
            // Another goal is for it to happen before this method breaks off into various paths, so that
            // every startup path calls it.
            SetUpLocalization();

            // Old comment: Firefox60 uses Gtk3, so we need to as well.  (BL-10469)
            // Aug 2023, we've moved away from GeckoFx/Firefox to wv2, but I don't know if this is still needed or not...
            // Steve says he thinks Gtk3 is still better but that it likely only matters for Linux,
            // which for now is not supported in 5.5+.
            GraphicsManager.GtkVersionInUse = GraphicsManager.GtkVersion.Gtk3;

#if DEBUG
            //MessageBox.Show("Attach debugger now");
#endif
            // Bloom has several command line scenarios, without a coherent system for them.
            // The following is how we will do things from now on, and things can be moved
            // into this as time allows. See CommandLineOptions.cs.
            // The command itself runs inside RunConsoleCommandLoop, which gives this thread a real
            // message loop; see that method for why that matters so much to WebView2.
            if (
                args.Length > 0
                && new[]
                {
                    "--help",
                    "hydrate",
                    "upload",
                    "login",
                    "download",
                    "getfonts",
                    "changeLayout",
                    "createArtifacts",
                    "processBook",
                    "aiImages",
                    "spreadsheetExport",
                    // The spreadsheetImport verb is commented out; see SpreadsheetImportCommand.cs.
                    // "spreadsheetImport",
                    "sendFontAnalytics",
                }.Contains(args[0])
            ) //restrict using the commandline parser to cases were it should work
            {
#if !__MonoCS__
                AttachConsole(-1);
#endif

                RunningInConsoleMode = true;

                var exitCode = RunConsoleCommandLoop(() => ParseAndDispatchConsoleCommand(args));
                WebView2Browser.CleanupWebView2UserFolders();
                return exitCode;
            }

            // From here on this thread is the UI thread. Set before anything can add an Idle handler:
            // the splash screen, the collection chooser and StartupScreenManager all do so before
            // Application.Run starts.
            _winFormsUiThread = new WinFormsUiThread();
            UiThread.Current = _winFormsUiThread;

            if (!ValidateStartupVitePort(out var startupViteErrorMessage))
            {
                MessageBox.Show(
                    startupViteErrorMessage,
                    "Bloom",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            try
            {
                if (SIL.PlatformUtilities.Platform.IsWindows)
                {
                    OldVersionCheck();
                }

                // In early 2023, MS stopped updating WebView2 for Windows 7, 8, and 8.1.
                if (Environment.OSVersion.Version.Major < 10)
                {
                    using (_applicationContainer = new ApplicationContainer())
                    {
                        var msg = LocalizationManager.GetString(
                            "ErrorReport.Pre10WindowsNotSupported",
                            "We are sorry, but your version of Windows is no longer supported by Microsoft. This version of Bloom requires Windows 10 or greater. As a result, you will need to install Bloom version 5.4. Bloom will now open a web page where you can download Bloom 5.4."
                        );
                        MessageBox.Show(msg, "Bloom");
                        SIL.Program.Process.SafeStart(
                            UrlLookup.LookupUrl(UrlType.LastVersionForPreWindows10, null)
                        );
                        return 1;
                    }
                }

                if (IsWebviewMissingOrTooOld())
                    return 1;

                //bring in settings from any previous version
                if (Settings.Default.NeedUpgrade)
                {
                    //see http://stackoverflow.com/questions/3498561/net-applicationsettingsbase-should-i-call-upgrade-every-time-i-load
                    // (BloomSettingsProvider decides what, if anything, there is to bring in.)
                    Settings.Default.Upgrade();
                    Settings.Default.Reload();
                    Settings.Default.NeedUpgrade = false;
                    Settings.Default.MaximizeWindow = true; // this is needed to force this to be written to the file, where a user can find it to modify it by hand (our video maker)
                    Settings.Default.Save();

                    StartUpWithFirstOrNewVersionBehavior = true;

                    // The announcement at the top of Main read RunFreezeDoctor before this migration, so on
                    // the first run of a new version it saw the default (off) and stayed silent. Now that the
                    // user's real value is in, tell a running Doctor again; a repeat is harmless.
                    DoctorLauncher.AnnounceToAnyDoctor();
                }
                // Migrate from old monolithic experimental features setting.
                ExperimentalFeatures.MigrateFromOldSettings();

                NormalizeWorkingDirectory();

                if (!InstallerSupport.HandleVelopackStartup(args)) // may exit program itself
                    return 0; // or may conclude that we need to abort starting up.

                // Needs to be AFTER HandleVelopackStartup, because that can happen when the program is launched by Update rather than
                // by the user.
                if (!Settings.Default.LicenseAccepted)
                {
                    if (RunningE2eTests)
                    {
                        // e2e / visual-regression runs (--e2e) launch Bloom with a collection
                        // argument and no human to click Accept. Showing the modal LicenseDialog
                        // would block startup forever (Bloom never opens the collection or starts
                        // its server), so treat the license as accepted and proceed. Mirrors the
                        // debugger-prompt skip below.
                        Settings.Default.LicenseAccepted = true;
                        Settings.Default.Save();
                    }
                    else
                    {
                        using (LegacyDpiDialogLauncher.EnterLegacyDpiScope())
                        using (var dlg = new LicenseDialog("license.htm"))
                            if (dlg.ShowDialog() != DialogResult.OK)
                                return 1;
                        Settings.Default.LicenseAccepted = true;
                        Settings.Default.Save();
                    }
                }

                ReportStartupProblemIfAnE2eTestAsked();

#if DEBUG
                if (args.Length > 0)
                {
                    if (IsLocalizationHarvestingLaunch(args))
                        LocalizationManager.IgnoreExistingEnglishTranslationFiles = true;
                    // Commented out because it fired for ANY argument, not just the URL case it was
                    // meant for. A Debug Bloom launched on a collection path then blocked forever on
                    // a modal dialog, which no script or external tool can get past (and which looks
                    // like a hang: alive, no window, no server). Uncomment if you need to attach
                    // before Bloom interprets its arguments.
                    //else
                    //    // This allows us to debug things like  interpreting a URL.
                    //    MessageBox.Show("Attach debugger now");
                }
                var harvest = Environment.GetEnvironmentVariable("HARVEST_FOR_LOCALIZATION");
                if (
                    !String.IsNullOrWhiteSpace(harvest)
                    && (harvest.ToLowerInvariant() == "on" || harvest.ToLowerInvariant() == "yes")
                )
                    LocalizationManager.IgnoreExistingEnglishTranslationFiles = true;
#endif

                using (InitializeAnalytics())
                {
                    // do not show the registration dialog if bloom was started for a special purpose
                    if (args.Length > 0)
                        _supressRegistrationDialog = true;

                    if (
                        args.Length == 1
                        && args[0]
                            .ToLowerInvariant()
                            .EndsWith(".bloompack", StringComparison.Ordinal)
                    )
                    {
                        SetUpErrorHandling();
                        using (_applicationContainer = new ApplicationContainer())
                        {
                            var path = args[0];
                            // This allows local links to bloom packs.
                            if (
                                path.ToLowerInvariant()
                                    .StartsWith("bloom://", StringComparison.Ordinal)
                            )
                            {
                                path = path.Substring("bloom://".Length);
                                if (!RobustFile.Exists(path))
                                {
                                    path = FileLocationUtilities.GetFileDistributedWithApplication(
                                        true,
                                        path
                                    );
                                    if (!RobustFile.Exists(path))
                                        return 1;
                                }
                            }
                            using (var dlg = new BloomPackInstallDialog(path))
                            {
                                dlg.ShowDialog();
                                if (dlg.ExitWithoutRunningBloom)
                                    return 1;
                            }
                        }
                        // Continue with normal startup now we unpacked the bloompack.
                        // Various other things will misinterpret the .bloompack argument if we leave it in args.
                        args = new string[] { };
                    }

                    if (FolderTeamCollection.IsJoinTeamCollectionFile(args))
                    {
                        SetUpErrorHandling();
                        string newCollection = null;
                        var missingTcPieces = FolderTeamCollection.MissingTcPieces(args[0]);
                        if (!string.IsNullOrEmpty(missingTcPieces))
                        {
                            if (missingTcPieces.StartsWith("book folder", StringComparison.Ordinal))
                            {
                                ErrorReport.NotifyUserOfProblem(
                                    "You opened a file meant to help you join a Team Collection, but Bloom was not able to find a Team Collection folder for you to join. Please ask your colleague for help in getting a complete Team Collection folder synchronized *to your computer*. Then, inside that folder, open the \"joinCollection\" file."
                                );
                            }
                            else
                            {
                                ErrorReport.NotifyUserOfProblem(
                                    "Some part of the Team Collection you tried to join is missing from your computer. Please ask your colleague for help in getting a *complete* Team Collection folder synchronized to your computer. Then, inside that folder, open the \"joinCollection\" file again."
                                );
                            }

                            return 1;
                        }

                        // When we're spinning up a fake local collection in "projectName", we don't want
                        // any chance of copying FROM there to the repo.
                        TeamCollectionManager.ForceNextSyncToLocal = true;
                        // Since the New Team Collection dialog is an HTML/Typescript one, we need to spin up
                        // quite a lot of stuff so it can use a BloomServer to get localization information
                        // and otherwise communicate with the C# side of things. But we can't wait to do this
                        // until all this stuff is spun up normally, because it gets spun up for a specific
                        // collection, and we're in the process of creating the collection. In fact, we need
                        // to make a fake version of the collection in a temp folder that we can pretend to
                        // be editing in order to make a ProjectContext. We do manage to avoid building at
                        // least some of the unnecessary objects by passing justEnoughForHtmlDialog true.
                        using (_applicationContainer = new ApplicationContainer())
                        {
                            using (var fakeProjectFolder = new TemporaryFolder("projectName"))
                            {
                                var fakeCollectionPath =
                                    FolderTeamCollection.SetupMinimumLocalCollectionFilesForRepo(
                                        Path.GetDirectoryName(args[0]),
                                        fakeProjectFolder.FolderPath
                                    );
                                if (fakeCollectionPath != null)
                                {
                                    using (
                                        var projectContext =
                                            _applicationContainer.CreateProjectContext(
                                                fakeCollectionPath,
                                                true
                                            )
                                    )
                                    {
                                        if (!UniqueToken.AcquireTokenQuietly(_mutexId))
                                        {
                                            var msg = LocalizationManager.GetString(
                                                "TeamCollection.QuitOtherBloom",
                                                "Please close Bloom before joining a Team Collection"
                                            );
                                            BloomMessageBox.ShowInfo(msg);
                                            return 1;
                                        }

                                        _ownsSingleInstanceToken = true;

                                        if (
                                            projectContext.TeamCollectionManager.CurrentCollection
                                            == null
                                        )
                                        {
                                            if (
                                                projectContext
                                                    .TeamCollectionManager
                                                    .CurrentCollectionEvenIfDisconnected != null
                                            )
                                            {
                                                var msg = LocalizationManager.GetString(
                                                    "TeamCollection.ConnectToJoin",
                                                    "Bloom cannot currently join this collection."
                                                );
                                                // This is a bit of a kludge, but when we make a disconnected collection it's pretty
                                                // consistently true that the last message just says "you'll be disconnected till you fix this",
                                                // but the previous one actually says what's wrong. So we'll reuse this in this (hopefully)
                                                // rare case.
                                                var messages =
                                                    projectContext.TeamCollectionManager.CurrentCollectionEvenIfDisconnected.MessageLog.GetProgressMessages();
                                                if (
                                                    messages.Length > 1
                                                    && messages[messages.Length - 2].progressKind
                                                        == "Error"
                                                )
                                                {
                                                    msg +=
                                                        Environment.NewLine
                                                        + messages[messages.Length - 2].message;
                                                }

                                                ErrorReport.NotifyUserOfProblem(msg);
                                            }

                                            return 1; // something went wrong processing it, hopefully already reported.
                                        }

                                        newCollection =
                                            FolderTeamCollection.ShowJoinCollectionTeamDialog(
                                                args[0],
                                                projectContext.TeamCollectionManager
                                            );
                                    }
                                }
                            }
                        }

                        if (newCollection == null) // user canceled, or catastrophic problem already reported
                            return 1;

                        args = new string[] { }; // continue to open, but without args.

                        // Put the new TC's local collection into our MRU list so it will be the one we open.

                        // Usually guaranteed to exist by ApplicationContainer, but we haven't created that yet.
                        // (This might be redundant now we create one above for showing the dialog.)
                        if (Settings.Default.MruProjects == null)
                        {
                            Settings.Default.MruProjects = new MostRecentPathsList();
                        }

                        // The Save() below covers both this and the list we may just have created.
                        Settings.Default.MruProjects.AddNewPath(newCollection);
                        Settings.Default.Save();

                        // and now we need to get the lock as usual before going on to load the new collection.
                        if (!UniqueToken.AcquireToken(_mutexId, "Bloom"))
                            return 1;
                        _ownsSingleInstanceToken = true;
                    }
                    else if (IsBloomBookOrder(args))
                    {
                        bool forEdit = HandleDownload(args[0]);

                        if (UniqueToken.AcquireTokenQuietly(_mutexId))
                        {
                            // No other instance is running, so start normally and show the downloaded book.
                            _ownsSingleInstanceToken = true;
                        }
                        else if (!forEdit)
                        {
                            // Another instance is running. For a normal download to "books from bloom library", this
                            // instance has served its purpose and can exit right away. If we've created a new collection
                            // for editing the book we downloaded, we will open it now even though we don't have the token.
                            // That means this process is intentionally running without the single-instance cleanup responsibilities.
                            return 0;
                        }
                    }
                    else
                    {
                        if (StartupAutomation)
                        {
                            // Automation startup is the intentional multi-instance path.
                            // We accept shared-state conflicts here, but we still must not claim the single-instance token.
                            // Without token ownership, this process must skip the global Bloom temp cleanup on exit.
                            Logger.WriteEvent(
                                $"Bypassing Bloom's single-instance token because automation startup was requested. {StartupRequestedPortSummary}"
                            );
                        }
                        else if ((Control.ModifierKeys & Keys.Control) == Keys.Control)
                        {
                            // Control is held down, so allow an additional instance to run without taking the token.
                            if (UniqueToken.AcquireTokenQuietly(_mutexId))
                            {
                                _ownsSingleInstanceToken = true;
                            }
                        }
                        else if (UniqueToken.AcquireToken(_mutexId, "Bloom"))
                        {
                            // No other instance is running. We own the token and should release it on quitting.
                            _ownsSingleInstanceToken = true;
                        }
                        else
                        {
                            // We're trying to run an additional instance. This is not allowed except for a few special cases,
                            // such as (temporarily) when downloading a book from BloomLibrary, or when ctrl is held down. We'll just quit now.
                            // (UniqueToken.AcquireToken will have already notified the user of this situation.)
                            return 1;
                        }
                    }
                    if (IsInstallerLaunch(args))
                    {
                        // Start the splash screen early for installer launches to reassure
                        // user while localization and other one-time setup is happening.  For
                        // installer launches, no more dialogs should be popping up after this.
                        // See https://issues.bloomlibrary.org/youtrack/issue/BL-12085.
                        StartupScreenManager.StartManaging();
                    }
                    OldVersionCheck();

                    SetUpErrorHandling();

                    using (_applicationContainer = new ApplicationContainer())
                    {
                        InstallerSupport.MakeBloomRegistryEntries(args);
                        BookDownloadSupport.TryEnsureDownloadFolderExists();

                        if (
                            args.Length == 1
                            && !IsInstallerLaunch(args)
                            && !IsLocalizationHarvestingLaunch(args)
                            && !IsBloomBookOrder(args)
                        )
                        {
                            // Might be a double-click on a .bloomCollection file.  We'll open it after running some checks.
                            var argPath = args[0];

                            // See BL-10012. Windows File explorer will give us an 8.3 path with ".BLO" at the end, so we must convert
                            // before looking for .bloomCollection.
                            var path = Utils.LongPathAware.GetLongPath(argPath);

                            if (
                                path.ToLowerInvariant()
                                    .EndsWith(@".bloomproblembook", StringComparison.Ordinal)
                            )
                            {
                                Settings.Default.MruProjects.AddNewPath(
                                    ProblemReportApi.UnpackProblemBook(path)
                                );
                            }
                            else if (
                                path.ToLowerInvariant()
                                    .EndsWith(@".bloomcollection", StringComparison.Ordinal)
                            )
                            {
                                // See BL-10012. We'll die eventually, might as well nip this in the bud.
                                if (Utils.LongPathAware.GetExceedsMaxPath(path))
                                {
                                    var pathForWantOfAClosure = path;
                                    StartupScreenManager.AddStartupAction(() =>
                                        Utils.LongPathAware.ReportLongPath(pathForWantOfAClosure)
                                    );
                                    // go forwards as if we weren't given an explicit collection to open (except we're showing a report about what happened)
                                    // (That is, if the collection path is too long to open successfully, we don't add it to MruProjects, so will start up
                                    // as if the user just double-clicked Bloom itself.)
                                }
                                else
                                {
                                    if (Utils.MiscUtils.ReportIfInvalidCollection(path))
                                        return 1;
                                    Settings.Default.MruProjects.AddNewPath(path);
                                }
                            }
                        }

                        if (args.Length > 0 && args[0] == "--rename")
                        {
                            try
                            {
                                // Using Windows File Explorer to open a file causes the Current Directory to be set to the directory we want to
                                // rename, and that prevents the rename. Since we don't even use Current Directory in Bloom, just change it to temp.
                                // See BL-11004
                                Directory.SetCurrentDirectory(Path.GetTempPath());
                                // The Bloom that asked for the rename passes its process id last.
                                // Wait for it to exit, so it no longer holds files in the folder.
                                // An ordinary launch already waits for it on the single-instance
                                // token, but an automation run (the e2e suite) skips the token.
                                if (
                                    args.Length > 3
                                    && int.TryParse(
                                        args[3],
                                        NumberStyles.None,
                                        CultureInfo.InvariantCulture,
                                        out var renamingBloomPid
                                    )
                                )
                                    WaitForProcessToExit(renamingBloomPid);
                                var pathToNewCollection = CollectionSettings.RenameCollection(
                                    args[1],
                                    args[2]
                                );
                                //MessageBox.Show("Your collection has been renamed.");
                                Settings.Default.MruProjects.AddNewPath(pathToNewCollection);
                            }
                            catch (ApplicationException error)
                            {
                                SIL.Reporting.ErrorReport.NotifyUserOfProblem(error, error.Message);
                                Environment.Exit(-1);
                            }
                            catch (Exception error)
                            {
                                SIL.Reporting.ErrorReport.NotifyUserOfProblem(
                                    error,
                                    "Bloom could not finish renaming your collection folder. Restart your computer and try again."
                                );
                                Environment.Exit(-1);
                            }
                        }

                        if (!BloomIntegrityChecker.CheckIntegrity())
                        {
                            Environment.Exit(-1);
                        }

                        // With a collection to open, opening it checks its folder and, if Bloom
                        // can't write there, reports that and offers the collection chooser
                        // (BL-16728). Exiting here would deny the user that choice, so only check
                        // Documents, where a new collection would go, when there is none.
                        if (
                            string.IsNullOrEmpty(Settings.Default.MruProjects.Latest)
                            && !FolderWriteCheck.CanWriteToDocuments()
                        )
                        {
                            Environment.Exit(-1);
                        }

                        LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
                        // TODO-WV2: Can we set the browser language for WV2?  Do we need to?

                        // Kick off getting all the font metadata for fonts currently installed in the system.
                        // This can take several seconds on slow machines with lots of fonts installed, so we
                        // run it in the background once at startup.  (The results are cached automatically.)
                        System.Threading.Tasks.Task.Run(() =>
                            FontProcessing.FontsApi.GetAllFontMetadata()
                        );

                        // This has served its purpose on Linux, and with Geckofx60 it interferes with CommandLineRunner.
                        _originalPreload = Environment.GetEnvironmentVariable("LD_PRELOAD");
                        Environment.SetEnvironmentVariable("LD_PRELOAD", null);

                        Run(args);
                    }
                }
            }
            finally
            {
                // Covers the ways out of Main that never reach the end of Run.
                EndUiThread();
                // Check memory one final time for the benefit of developers.  The user won't see anything.
                //Bloom.Utils.MemoryManagement.CheckMemory(true, "Bloom finished and exiting", false);
                ReleaseBloomToken();

                _sentry?.Dispose();
                // Safe whether or not we own the token: it only removes publish staging folders
                // that no running Bloom is using.
                Bloom.Publish.PublishStaging.DeleteAbandonedFolders();
                // In a debug build we want to be able to see if we're leaving garbage around. (Note: this doesn't seem to be working.)
#if !Debug
                // We should not clean up garbage if we didn't get the token.
                // - we might delete something in use by the instance that has the token
                // - we would delete the token itself (since _mutexid and NamePrefix happen to be the same),
                // allowing a later duplicate process to start normally.
                if (_ownsSingleInstanceToken)
                    TempFile.CleanupTempFolder();
#endif
            }
            Settings.Default.FirstTimeRun = false;
            Settings.Default.Save();
            return 0;
        }

        /// <summary>
        /// Normally only used as Main() cleans up on exit.
        /// Also in forced shutdown on timeout.
        /// </summary>
        public static void ReleaseBloomToken()
        {
            if (_ownsSingleInstanceToken)
                UniqueToken.ReleaseToken();
        }

        internal static string[] ParseStartupPortArguments(string[] args, out string errorMessage)
        {
            errorMessage = null;
            StartupVitePort = null;
            StartupLabel = null;
            StartupAutomation = false;
            StartupDontDisturb = false;
            StartupLauncherPort = null;
            StartupUserSettingsFolder = null;
            BloomSettingsProvider.SetUserSettingsFolder(null);
            RunningE2eTests = false;
            StartupExperimentalFeatures = null;
            StartupLogName = null;

            // Collected here and handed to BloomSettingsProvider only once the whole command line
            // has been accepted, so a rejected launch never owns a settings folder: Main reports
            // the error before anything reads settings, and there is nothing to undo here.
            string userSettingsFolder = null;
            var remainingArgs = new List<string>();

            for (var i = 0; i < args.Length; i++)
            {
                if (
                    TryHandleStartupPortArgument(
                        args,
                        ref i,
                        "--vite-port",
                        () => StartupVitePort,
                        value => StartupVitePort = value,
                        out errorMessage
                    )
                    || TryHandleStartupPortArgument(
                        args,
                        ref i,
                        "--launcher-port",
                        () => StartupLauncherPort,
                        value => StartupLauncherPort = value,
                        out errorMessage
                    )
                    || TryHandleStartupStringArgument(
                        args,
                        ref i,
                        "--label",
                        () => StartupLabel,
                        value =>
                            StartupLabel = string.IsNullOrWhiteSpace(value) ? null : value.Trim(),
                        out errorMessage
                    )
                    || TryHandleStartupFlagArgument(
                        args,
                        ref i,
                        "--automation",
                        () => StartupAutomation,
                        value => StartupAutomation = value,
                        out errorMessage
                    )
                    || TryHandleStartupFlagArgument(
                        args,
                        ref i,
                        "--dont-disturb",
                        () => StartupDontDisturb,
                        value => StartupDontDisturb = value,
                        out errorMessage
                    )
                    || TryHandleStartupFlagArgument(
                        args,
                        ref i,
                        "--e2e",
                        () => RunningE2eTests,
                        value => RunningE2eTests = value,
                        out errorMessage
                    )
                    || TryHandleStartupStringArgument(
                        args,
                        ref i,
                        "--experimental-features",
                        () => StartupExperimentalFeatures,
                        value => StartupExperimentalFeatures = value,
                        out errorMessage
                    )
                    || TryHandleUserSettingsFolderArgument(
                        args,
                        ref i,
                        ref userSettingsFolder,
                        out errorMessage
                    )
                    || TryHandleStartupStringArgument(
                        args,
                        ref i,
                        "--log-name",
                        () => StartupLogName,
                        value => StartupLogName = value,
                        out errorMessage
                    )
                )
                {
                    if (errorMessage != null)
                        return Array.Empty<string>();

                    continue;
                }

                remainingArgs.Add(args[i]);
            }

            // Refuse rather than ignore: a run that asks for a feature and does not get it fails
            // in some far-away place, looking like a broken feature instead of a bad command line.
            if (StartupExperimentalFeatures != null && !RunningE2eTests)
            {
                errorMessage = "Bloom only accepts --experimental-features together with --e2e.";
                return Array.Empty<string>();
            }

            // The name becomes part of a file name in the shared log folder, so it may not name
            // another folder or another Bloom's file.
            if (StartupLogName != null && !Regex.IsMatch(StartupLogName, "^[A-Za-z0-9_-]+$"))
            {
                errorMessage =
                    $"Bloom cannot use \"{StartupLogName}\" as the --log-name: it may hold only letters, digits, '-' and '_'.";
                return Array.Empty<string>();
            }

            StartupUserSettingsFolder = userSettingsFolder;
            BloomSettingsProvider.SetUserSettingsFolder(userSettingsFolder);
            return remainingArgs.ToArray();
        }

        /// <summary>
        /// Handle --user-settings-folder: the folder to keep user.config in, which the caller
        /// hands to BloomSettingsProvider. Stored as a full path, because Bloom changes its
        /// working directory during startup (NormalizeWorkingDirectory) and a relative path would
        /// otherwise point somewhere else by the time the settings are saved.
        /// </summary>
        private static bool TryHandleUserSettingsFolderArgument(
            string[] args,
            ref int index,
            ref string folder,
            out string errorMessage
        )
        {
            const string optionName = "--user-settings-folder";
            if (
                !TryParseStartupStringArgument(
                    args,
                    ref index,
                    optionName,
                    out var value,
                    out errorMessage
                )
            )
            {
                return false;
            }

            if (errorMessage != null)
                return true;

            if (folder != null)
            {
                errorMessage = $"Bloom only accepts one {optionName} argument.";
                return true;
            }

            try
            {
                folder = Path.GetFullPath(value);
            }
            catch (Exception e)
                when (e is ArgumentException
                    || e is NotSupportedException
                    || e is System.IO.PathTooLongException
                )
            {
                errorMessage = $"Bloom cannot use \"{value}\" as the {optionName}: {e.Message}";
            }
            return true;
        }

        private static bool TryHandleStartupFlagArgument(
            string[] args,
            ref int index,
            string optionName,
            Func<bool> getValue,
            Action<bool> setValue,
            out string errorMessage
        )
        {
            errorMessage = null;

            if (!TryParseStartupFlagArgument(args, ref index, optionName))
                return false;

            if (getValue())
            {
                errorMessage = $"Bloom only accepts one {optionName} argument.";
                return true;
            }

            setValue(true);
            return true;
        }

        private static bool TryHandleStartupPortArgument(
            string[] args,
            ref int index,
            string optionName,
            Func<int?> getValue,
            Action<int> setValue,
            out string errorMessage
        )
        {
            errorMessage = null;

            if (
                !TryParseStartupPortArgument(
                    args,
                    ref index,
                    optionName,
                    out var port,
                    out errorMessage
                )
            )
            {
                return false;
            }

            if (errorMessage != null)
                return true;

            if (getValue().HasValue)
            {
                errorMessage = $"Bloom only accepts one {optionName} argument.";
                return true;
            }

            setValue(port);
            return true;
        }

        private static bool TryHandleStartupStringArgument(
            string[] args,
            ref int index,
            string optionName,
            Func<string> getValue,
            Action<string> setValue,
            out string errorMessage
        )
        {
            errorMessage = null;

            if (
                !TryParseStartupStringArgument(
                    args,
                    ref index,
                    optionName,
                    out var value,
                    out errorMessage
                )
            )
            {
                return false;
            }

            if (errorMessage != null)
                return true;

            if (getValue() != null)
            {
                errorMessage = $"Bloom only accepts one {optionName} argument.";
                return true;
            }

            setValue(value);
            return true;
        }

        private static bool TryParseStartupStringArgument(
            string[] args,
            ref int index,
            string optionName,
            out string value,
            out string errorMessage
        )
        {
            value = null;
            errorMessage = null;
            var current = args[index];

            if (current == optionName)
            {
                if (index + 1 >= args.Length)
                {
                    errorMessage = $"Bloom requires a value after {optionName}.";
                    return true;
                }

                value = args[index + 1];
                if (ValueLooksLikeOption(value))
                {
                    errorMessage = $"Bloom requires a value after {optionName}.";
                    return true;
                }

                index++;
                return true;
            }

            if (current.StartsWith(optionName + "=", StringComparison.Ordinal))
            {
                value = current.Substring(optionName.Length + 1);
                if (ValueLooksLikeOption(value))
                    errorMessage = $"Bloom requires a value after {optionName}.";

                return true;
            }

            return false;
        }

        private static bool TryParseStartupFlagArgument(
            string[] args,
            ref int index,
            string optionName
        )
        {
            var current = args[index];
            return current == optionName;
        }

        private static bool ValueLooksLikeOption(string value)
        {
            return value.StartsWith("--", StringComparison.Ordinal);
        }

        private static bool TryParseStartupPortArgument(
            string[] args,
            ref int index,
            string optionName,
            out int port,
            out string errorMessage
        )
        {
            port = 0;
            errorMessage = null;
            var current = args[index];
            string value = null;

            if (current == optionName)
            {
                if (index + 1 >= args.Length)
                {
                    errorMessage = $"Bloom requires a numeric value after {optionName}.";
                    return true;
                }

                value = args[++index];
            }
            else if (current.StartsWith(optionName + "=", StringComparison.Ordinal))
            {
                value = current.Substring(optionName.Length + 1);
            }
            else
            {
                return false;
            }

            if (
                !int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out port)
                || port < 1
                || port > 65535
            )
            {
                errorMessage = $"Bloom requires {optionName} to be an integer from 1 to 65535.";
            }

            return true;
        }

        private static bool ValidateStartupVitePort(out string errorMessage)
        {
            errorMessage = null;

            if (!StartupVitePort.HasValue)
                return true;

            if (ReactControl.IsViteDevServerRunning(StartupVitePort.Value))
                return true;

            errorMessage =
                $"Bloom was started with --vite-port {StartupVitePort.Value}, but no Vite dev server was reachable at {ReactControl.GetViteDevOrigin(StartupVitePort.Value)}/@vite/client.";
            return false;
        }

        private static bool IsWebviewMissingOrTooOld()
        {
            string version;
            bool missingOrAntique = !WebView2Browser.GetIsWebView2NewEnough(out version);
            if (missingOrAntique)
            {
                using (_applicationContainer = new ApplicationContainer())
                {
                    var msgBldr = new StringBuilder();
                    var msgFmt1 = LocalizationManager.GetString(
                        "Webview.MissingOrTooOld",
                        "Bloom depends on Microsoft WebView2 Evergreen, at least version {0}. We will now send you to a webpage that will help you add this to your computer."
                    );
                    msgBldr.AppendFormat(msgFmt1, WebView2Browser.kMinimumWebView2Version);
                    msgBldr.AppendLine();
                    if (version == WebView2Browser.kWebView2NotInstalled)
                    {
                        msgBldr.Append(
                            LocalizationManager.GetString(
                                "Webview.NotInstalled",
                                "(Currently not installed)"
                            )
                        );
                    }
                    else
                    {
                        var msgFmt2 = LocalizationManager.GetString(
                            "Webview.CurrentVersion",
                            "(Currently {0})"
                        );
                        msgBldr.AppendFormat(msgFmt2, version);
                    }
                    MessageBox.Show(msgBldr.ToString());
                    // The new process showing a website should use the current culture, so we don't need to worry about that.
                    // We don't wait for this to finish, so we don't use the CommandLineRunner methods.
                    ProcessExtra.SafeStartInFront("https://docs.bloomlibrary.org/webview2");
                }
            }
            return missingOrAntique;
        }

        /// <summary>
        /// Runs one console-mode command to completion on this thread, driving a real Windows Forms
        /// message loop while it runs, and returns the exit code the command produced.
        /// </summary>
        /// <remarks>
        /// Console mode used to wait for the command with
        /// "while (!mainTask.IsCompleted) Application.DoEvents();". The comment there explained that Main
        /// was deliberately left synchronous so that there would be a Windows Forms synchronization
        /// context, and so that an await started on this thread would resume on this thread — which
        /// WebView2 depends on. The trouble is that the wait loop defeated exactly that:
        /// Application.DoEvents(), when it is the OUTERMOST message loop, uninstalls the
        /// WindowsFormsSynchronizationContext and leaves a plain base SynchronizationContext, whose Post
        /// queues to the thread pool. (Nested inside Application.Run it does not, which is why the
        /// desktop app never had this problem.) So from the first await that actually yielded, console
        /// work moved to MTA thread-pool threads — where a WebView2 cannot even be created, because
        /// CoreWebView2Environment.CreateAsync needs an STA thread and throws RPC_E_CHANGED_MODE. That is
        /// what made bulk upload fail from the second book onwards (BL-16767).
        ///
        /// Running a genuine loop instead makes the original intent true: the command's awaits resume on
        /// this STA thread, which is pumping messages, so a browser created here can finish initializing
        /// and can be used for the whole run.
        ///
        /// ⚠ The flip side, and the one thing to know before adding console code: because awaits now
        /// come back to this thread, **sync-over-async on this thread can deadlock**, where under the old
        /// DoEvents wait it could not. If a console verb blocks on a Task (<c>.Result</c>,
        /// <c>.Wait()</c>, <c>GetAwaiter().GetResult()</c>) and that Task can only complete by running a
        /// continuation posted back to this context, nothing will ever run it. The blocking calls on the
        /// existing console paths were checked and are safe: they wait either on library tasks that use
        /// <c>ConfigureAwait(false)</c> internally (the AWS SDK, HttpClient), or on work owned by another
        /// thread (OffScreenBrowser completes its own), and <see cref="Bloom.Utils.AsyncUtil"/> pins its
        /// work to <c>TaskScheduler.Default</c> for exactly this reason. New code that blocks on one of
        /// Bloom's own async methods is the case to avoid — await it, or route it through AsyncUtil.
        /// </remarks>
        /// <param name="startCommand">
        /// Starts the command and returns its Task. It is invoked from inside the message loop, not
        /// before it, because an await captures whatever synchronization context is current at the moment
        /// it suspends — starting the command any earlier would be too late for its first await.
        /// </param>
        internal static int RunConsoleCommandLoop(Func<Task<int>> startCommand)
        {
            var syncContext = new WindowsFormsSynchronizationContext();
            SynchronizationContext.SetSynchronizationContext(syncContext);
            // Deliberately NOT assigned to Program.MainContext. That property means "the app's UI
            // thread", and code keyed off it (RabProjectService, CommonApi, ToastService) behaves
            // differently when it is set; RabProjectService in particular has a null branch precisely
            // for the case where there is no UI. Publishing this context there would silently change
            // those paths in console mode, which is no part of what this loop is for.

            var appContext = new ApplicationContext();
            Task<int> commandTask = null;
            Exception startupError = null;

            // Post rather than call: this body runs once Application.Run below is pumping.
            syncContext.Post(
                _ =>
                {
                    try
                    {
                        commandTask = startCommand();
                    }
                    catch (Exception e)
                    {
                        // The command threw before it could return a Task, so nothing will ever complete
                        // it. End the loop ourselves and rethrow below, on the caller's stack.
                        startupError = e;
                        appContext.ExitThread();
                        return;
                    }
                    // Stop pumping as soon as the command finishes. Scheduling the continuation onto this
                    // same context keeps ExitThread on the thread that is running the loop.
                    commandTask.ContinueWith(
                        _2 => appContext.ExitThread(),
                        TaskScheduler.FromCurrentSynchronizationContext()
                    );
                },
                null
            );

            Application.Run(appContext);

            if (startupError != null)
                ExceptionDispatchInfo.Capture(startupError).Throw();
            // Normally the loop ended *because* the task completed, so reading Result below neither
            // blocks nor deadlocks. But if something else ended the loop (a stray Application.Exit
            // from inside a command, say), Result would block this thread forever. A console tool that
            // hangs is the worst thing this method could do, so say what happened instead.
            if (commandTask == null || !commandTask.IsCompleted)
                throw new ApplicationException(
                    "The console message loop ended before the command finished, so its exit code is"
                        + " unavailable. Something other than the command ending stopped the loop."
                );
            // As before, a command that failed surfaces its exception from this line.
            return commandTask.Result;
        }

        /// <summary>
        /// Parses the command line and starts the matching console command, returning its Task.
        /// Called by <see cref="RunConsoleCommandLoop"/> from inside the message loop.
        /// </summary>
        private static Task<int> ParseAndDispatchConsoleCommand(string[] args)
        {
            return CommandLine
                .Parser.Default.ParseArguments(
                    args,
                    new[]
                    {
                        typeof(HydrateParameters),
                        typeof(UploadParameters),
                        typeof(LoginParameters),
                        typeof(DownloadBookOptions),
                        typeof(GetUsedFontsParameters),
                        typeof(ChangeLayoutParameters),
                        typeof(CreateArtifactsParameters),
                        typeof(ProcessBookParameters),
                        typeof(AiImagesParameters),
                        typeof(SendFontAnalyticsParameters),
                        typeof(SpreadsheetExportParameters),
                        // typeof(SpreadsheetImportParameters),
                    }
                )
                .MapResult(
                    (HydrateParameters opts) => HydrateBookCommand.Handle(opts),
                    (UploadParameters opts) => HandleUpload(opts),
                    (LoginParameters opts) => LoginCommand.Handle(opts),
                    (DownloadBookOptions opts) => DownloadBookCommand.HandleSilentDownload(opts),
                    (GetUsedFontsParameters opts) => GetUsedFontsCommand.Handle(opts),
                    (ChangeLayoutParameters opts) => ChangeLayoutCommand.Handle(opts),
                    (CreateArtifactsParameters opts) => CreateArtifactsCommand.Handle(opts),
                    (ProcessBookParameters opts) => ProcessBookCommand.Handle(opts),
                    (AiImagesParameters opts) => HandleAiImages(opts),
                    (SendFontAnalyticsParameters opts) => SendFontAnalyticsCommand.Handle(opts),
                    (SpreadsheetExportParameters opts) => SpreadsheetExportCommand.Handle(opts),
                    // We don't have a way to get the CollectionSettings object for the Import process.
                    // This means that if we use this CLI version, care should be taken to update the book,
                    // so the pages get the correct "side" classes (side-left, side-right). (BL-10884)
                    // (SpreadsheetImportParameters opts) => SpreadsheetImportCommand.Handle(opts),
                    async errors =>
                    {
                        var code = 0;
                        foreach (var error in errors)
                        {
                            if (
                                !(error is HelpVerbRequestedError) && !(error is HelpRequestedError)
                            )
                            {
                                // All of the errors have already been reported in English text. This would just add
                                // a cryptic class name to the output, possibly in the middle of a line in the usage
                                // message displayed as a result of the errors.
                                // Console.WriteLine(error.ToString());
                                code = 1;
                            }
                        }

                        return code;
                    }
                );
        }

        static async Task<int> HandleUpload(UploadParameters opts)
        {
            using (InitializeAnalytics())
            {
                return await UploadCommand.Handle(opts);
            }
        }

        /// <summary>
        /// With analytics, because the AI Image Editor reports a run without its window just as it
        /// reports one in it.
        /// </summary>
        private static async Task<int> HandleAiImages(AiImagesParameters opts)
        {
            using (InitializeAnalytics())
            {
                return await AiImagesCommand.Handle(opts);
            }
        }

        /// <summary>
        /// Sets up different analytics channels depending on Debug or not.
        /// Also determines whether or not Registration should occur.
        /// </summary>
        /// <returns></returns>
        private static DesktopAnalytics.Analytics InitializeAnalytics()
        {
            // Ensures that registration settings for all channels of Bloom are stored in a common place,
            // so the user is not asked to register each independently.
            RegistrationSettingsProvider.SetProductName("Bloom");

            Dictionary<string, string> propertiesThatGoWithEveryEvent =
                ErrorReport.GetStandardProperties();
            propertiesThatGoWithEveryEvent.Remove("MachineName");
            propertiesThatGoWithEveryEvent.Remove("UserName");
            propertiesThatGoWithEveryEvent.Remove("UserDomainName");
            propertiesThatGoWithEveryEvent.Add("channel", ApplicationUpdateSupport.ChannelName);

            DesktopAnalytics.Analytics.UrlThatReturnsExternalIpAddress = "http://icanhazip.com";

#if DEBUG
            _supressRegistrationDialog = true;
            return new DesktopAnalytics.Analytics(
                "rw21mh2piu",
                RegistrationManager.GetAnalyticsUserInfo(),
                propertiesThatGoWithEveryEvent,
                allowTracking: false, // change to true if you want to test sending
                retainPii: true,
                clientType: DesktopAnalytics.ClientType.Segment,
                host: "https://analytics.bloomlibrary.org"
            );
#else
            var feedbackSetting = System.Environment.GetEnvironmentVariable("FEEDBACK");

            //default is to allow tracking
            var allowTracking = IsFeedbackOn();
            _supressRegistrationDialog = _supressRegistrationDialog || !allowTracking;

            return new DesktopAnalytics.Analytics(
                "c8ndqrrl7f0twbf2s6cv",
                RegistrationManager.GetAnalyticsUserInfo(),
                propertiesThatGoWithEveryEvent,
                allowTracking,
                retainPii: true,
                clientType: DesktopAnalytics.ClientType.Segment,
                host: "https://analytics.bloomlibrary.org"
            );
#endif
        }

        private static bool IsFeedbackOn()
        {
            var feedbackSetting = System.Environment.GetEnvironmentVariable("FEEDBACK");

            //default is to allow feedback/tracking
            var isFeedbackOn =
                string.IsNullOrEmpty(feedbackSetting)
                || feedbackSetting.ToLowerInvariant() == "yes"
                || feedbackSetting.ToLowerInvariant() == "true"
                || feedbackSetting.ToLowerInvariant() == "on";

            return isFeedbackOn;
        }

#if DEBUG
        private static bool _harvestFinalized;
        private static object _harvestLock = new object();
#endif

        /// <summary>
        /// When exiting, finish any processing needed for harvesting strings for localization.
        /// </summary>
        /// <remarks>
        /// The lock and boolean check are to prevent this from being executed more than once
        /// as the program is shutting down.  Somehow this was being called twice before these
        /// checks were added.
        /// </remarks>
        public static void FinishLocalizationHarvesting()
        {
#if DEBUG
            lock (_harvestLock)
            {
                if (LocalizationManager.IgnoreExistingEnglishTranslationFiles && !_harvestFinalized)
                {
                    var installedStringFileFolder =
                        FileLocationUtilities.GetDirectoryDistributedWithApplication(
                            true,
                            "localization"
                        );
                    LocalizationManager.MergeExistingEnglishTranslationFileIntoNew(
                        installedStringFileFolder,
                        "Bloom"
                    );
                    LocalizationManager.MergeExistingEnglishTranslationFileIntoNew(
                        installedStringFileFolder,
                        "Palaso"
                    );
                }
                _harvestFinalized = true;
            }
#endif
        }

        /// <summary>
        /// This routine handles the download requests which come as an order URL from BloomLibrary.
        /// Enhance: it's unfortunate that we have two command-line methods of downloading a book. However, they have
        /// rather different requirements:
        ///   - this one displays a progress UI, the other doesn't.
        ///   - this one must extract the URL from a bloom: url (which the library must produce with urlencoding),
        ///			for the other, it's more convenient to pass an unencoded url
        ///   - worse, this version typically goes on to fully launch Bloom; the other always shuts the program down
        ///			when done. Thus, this version is much more tightly connected to the normal startup code.
        /// Note that we can't easily change the exact command line that this version deals with, because
        /// Bloom library generates that command line, and if we change what it generates, everyone running an
        /// older Bloom will be in trouble.
        /// Most of the core implementation of the download process is common.
        /// </summary>
        private static bool HandleDownload(string bookOrderUrl)
        {
            // We will start up just enough to download the book. This avoids the code that normally tries to keep only a single instance running.
            // There is probably a pathological case here where we are overwriting an existing template just as the main instance is trying to
            // do something with it. The time interval would be very short, because download uses a temp folder until it has the whole thing
            // and then copies (or more commonly moves) it over in one step, and making a book from a template involves a similarly short
            // step of copying the template to the new book. Hopefully users have (or will soon learn) enough sense not to
            // try to use a template while in the middle of downloading a new version.
            SetUpErrorHandling();
            bool forEdit = false;
            using (_applicationContainer = new ApplicationContainer())
            {
                //JT please review: is this needed? InstallerSupport.MakeBloomRegistryEntries(args);
                BookDownloadSupport.TryEnsureDownloadFolderExists();
                LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
                var downloader = new BookDownload(ProjectContext.CreateBloomS3Client());
                downloader.HandleBloomBookOrder(bookOrderUrl);
                PathToBookDownloadedAtStartup = downloader.LastBookDownloadedPath;
                if (downloader.PathToCollectionCreatedForLastDownload != null)
                {
                    Settings.Default.MruProjects.AddNewPath(
                        downloader.PathToCollectionCreatedForLastDownload
                    );
                    Settings.Default.Save();
                    forEdit = true;
                }
                // BL-2143: Don't show download complete message if download was not successful
                // Also, if we're about to open a new collection (BL-13036), I don't think we need a message...
                // it will be obvious we succeeded, and there is nothing to say about finding
                // the book because it's the only one. If we do want a message in that case,
                // it needs rewording.
                if (!string.IsNullOrEmpty(PathToBookDownloadedAtStartup) && !forEdit)
                {
                    var caption = LocalizationManager.GetString(
                        "Download.CompletedCaption",
                        "Download complete"
                    );
                    var message = LocalizationManager.GetString(
                        "Download.Completed",
                        @"Your download ({0}) is complete. You can see it in the 'Books from BloomLibrary.org' section of your Collections."
                    );
                    message = string.Format(
                        message,
                        Path.GetFileName(PathToBookDownloadedAtStartup)
                    );
                    MessageBox.Show(message, caption);
                }
            }

            return forEdit;
        }

        public static string BloomExePath => Application.ExecutablePath;

        /// <summary>
        /// BL-16230 - Bloom taskbar shortcuts were getting stuck with a stale "Start-in" value (from Squirrel days) which
        /// was giving Bloom a bad CWD. Bloom wouldn't load properly unless I manually went in and deleted the stale
        /// "Start in" value. I never pinned down exactly where in the code things were going wrong, but hopefully this will guard against it.
        ///
        /// Ensure Bloom does not inherit a stale shell working directory from a shortcut from when we were using Squirrel.
        /// This keeps BrowserRoot-relative paths anchored to the installed app instead
        /// of whatever obsolete Start In value the shell supplied.
        /// </summary>
        private static void NormalizeWorkingDirectory()
        {
            var executableFolder = Path.GetDirectoryName(BloomExePath);
            if (
                !string.Equals(
                    Directory.GetCurrentDirectory(),
                    executableFolder,
                    StringComparison.OrdinalIgnoreCase
                )
            )
            {
                Directory.SetCurrentDirectory(executableFolder);
            }
        }

        /// <summary>
        /// The command-line options this Bloom was started with that a copy it starts of itself
        /// (RestartBloom) must be given again, or "" when there are none. An ordinary Bloom has
        /// none. A Bloom given --user-settings-folder always keeps it, so the copy reads the same
        /// user.config and registration rather than the user's own, and a Bloom given --log-name
        /// always keeps it, so the copy writes a log of its own too. An automation run (an agent's
        /// or a test's Bloom) also keeps the rest of what makes its session its own: without
        /// these, the copy that finishes a collection rename would take the developer's foreground
        /// and collide with the developer's own Bloom.
        /// Only an e2e run also keeps --vite-port and its e2e options: a Bloom from ./go.sh, which
        /// has --automation but not --e2e, has a launcher that stops its Vite server when it exits,
        /// so a copy given --vite-port would load nothing. --launcher-port is never forwarded, for
        /// the same reason: the dev launcher does not own a Bloom that started itself.
        /// </summary>
        internal static string StartupArgumentsToForward()
        {
            var forwarded = new List<string>();
            var settingsFolderArgument = BloomSettingsProvider.CommandLineArgumentsForChildBloom;
            if (settingsFolderArgument != "")
                forwarded.Add(settingsFolderArgument);
            // Whoever named the log wants every Bloom of the run to write one of its own.
            if (StartupLogName != null)
                forwarded.Add("--log-name " + QuoteArgument(StartupLogName));
            if (!StartupAutomation && !RunningE2eTests)
                return string.Join(" ", forwarded);
            if (StartupAutomation)
                forwarded.Add("--automation");
            if (StartupDontDisturb)
                forwarded.Add("--dont-disturb");
            if (StartupLabel != null)
                forwarded.Add("--label " + QuoteArgument(StartupLabel));
            if (RunningE2eTests)
            {
                forwarded.Add("--e2e");
                if (StartupVitePort != null)
                    forwarded.Add(
                        "--vite-port "
                            + StartupVitePort.Value.ToString(CultureInfo.InvariantCulture)
                    );
                if (StartupExperimentalFeatures != null)
                    forwarded.Add(
                        "--experimental-features " + QuoteArgument(StartupExperimentalFeatures)
                    );
            }
            return string.Join(" ", forwarded);
        }

        /// <summary>
        /// One command-line argument, quoted so Windows hands it back unchanged however it ends
        /// and whatever quotes it contains: backslashes are doubled where they come before a quote
        /// (an escaped one, or the closing one), and each quote is escaped.
        /// </summary>
        internal static string QuoteArgument(string value)
        {
            var quoted = new StringBuilder("\"");
            var pendingBackslashes = 0;
            foreach (var c in value)
            {
                if (c == '\\')
                {
                    pendingBackslashes++;
                    continue;
                }
                if (c == '"')
                    quoted.Append('\\', pendingBackslashes * 2 + 1);
                else
                    quoted.Append('\\', pendingBackslashes);
                pendingBackslashes = 0;
                quoted.Append(c);
            }
            quoted.Append('\\', pendingBackslashes * 2);
            return quoted.Append('"').ToString();
        }

        /// <summary>
        /// Wait (up to 30 seconds) for the process with this id to exit. Returns at once when no
        /// such process is running. This is only a courtesy before renaming a collection folder,
        /// so it never throws: by the time we look, Windows may have given the id to some other
        /// process, perhaps one we may not even inspect, and that must not stop the rename.
        /// </summary>
        private static void WaitForProcessToExit(int processId)
        {
            try
            {
                using var process = Process.GetProcessById(processId);
                if (!process.WaitForExit(30000))
                    Logger.WriteEvent(
                        $"Timed out waiting for process {processId} to exit before renaming the collection."
                    );
            }
            catch (ArgumentException)
            {
                // It has already exited.
            }
            catch (Exception e)
            {
                Logger.WriteEvent(
                    $"Could not wait for process {processId} to exit before renaming the collection: {e.Message}"
                );
            }
        }

        public static void RestartBloom(bool hardExit, string args = null)
        {
            try
            {
                // A Bloom that ./go.sh launched cannot restart itself: the launcher owns the
                // Vite dev server and the process tree, and it stops the whole stack when
                // Bloom exits.  So we ask the launcher to do the restart instead.
                if (args == null && AskDevLauncherToRestartBloom())
                    return;
                // After the caller's own arguments, so a --rename stays first.
                var forwarded = StartupArgumentsToForward();
                if (forwarded.Length > 0)
                    args = string.IsNullOrEmpty(args) ? forwarded : args + " " + forwarded;
                var program = BloomExePath;
                if (SIL.PlatformUtilities.Platform.IsLinux)
                {
                    // This is needed until the day comes (if it ever does) when we can use the
                    // system mono on Linux.
                    program = "/opt/mono5-sil/bin/mono";
                    if (args == null)
                        args = "\"" + BloomExePath + "\"";
                    else
                        args = "\"" + BloomExePath + "\" " + args;
                    if (_originalPreload != null)
                        Environment.SetEnvironmentVariable("LD_PRELOAD", _originalPreload);
                }
                if (args == null)
                    Process.Start(program);
                else
                    Process.Start(program, args);

                //give some time for that process.start to finish starting the new instance, which will see
                //we have a mutex and wait for us to die.

                Thread.Sleep(2000);
                if (hardExit || _projectContext?.ProjectWindow == null)
                {
                    ProgramExit.Exit();
                }
                else
                {
                    _projectContext.ProjectWindow.Close();
                }
            }
            catch (Exception e)
            {
                ErrorReport.NotifyUserOfProblem(e, "Bloom encountered a problem while restarting.");
            }
        }

        /// <summary>
        /// If ./go.sh launched this Bloom, tells its launcher to restart Bloom, and returns
        /// true.  The launcher rebuilds, relaunches Bloom, and closes this instance itself.
        /// Returns false for an installed Bloom, and when the launcher does not answer.
        /// </summary>
        /// <remarks>
        /// The launcher writes output/bloom-launcher.json beside the folder that holds
        /// Bloom.exe.  That file can be stale, so we ask the control API for its status
        /// before we trust it.  See scripts/watchBloomExeControl.mjs.
        ///
        /// The launcher answers before it does the work, so a launcher that accepts and then
        /// fails leaves this Bloom running.  Whatever the caller saved is still saved, so the
        /// next start of Bloom uses it.
        /// </remarks>
        private static bool AskDevLauncherToRestartBloom()
        {
            var exeFolder = Path.GetDirectoryName(BloomExePath);
            if (string.IsNullOrEmpty(exeFolder))
                return false;
            // Bloom.exe is at <repo>/output/Debug/AnyCPU/Bloom.exe, the launcher file at
            // <repo>/output/bloom-launcher.json.
            var launcherFile = Path.GetFullPath(
                Path.Combine(exeFolder, "..", "..", "bloom-launcher.json")
            );
            if (!RobustFile.Exists(launcherFile))
                return false;
            try
            {
                var record = JObject.Parse(RobustFile.ReadAllText(launcherFile));
                var controlUrl = record["controlUrl"]?.ToString();
                if (string.IsNullOrEmpty(controlUrl))
                    return false;
                var ourProcessId = Process.GetCurrentProcess().Id;
                // Task.Run keeps this off the user interface thread, which the caller may be on.
                var launcherAccepted = Task.Run(async () =>
                {
                    using (var client = new HttpClient { Timeout = TimeSpan.FromSeconds(3) })
                    {
                        // The file survives a hard kill of the launcher, so this probe is
                        // the only trustworthy sign that somebody is listening.
                        var response = await client.GetAsync(controlUrl.TrimEnd('/') + "/status");
                        if (!response.IsSuccessStatusCode)
                            return false;
                        var status = JObject.Parse(await response.Content.ReadAsStringAsync());
                        // The launcher restarts the Bloom that it started.  If that is some
                        // other Bloom, asking would close that one and leave this one running.
                        if ((int?)status["bloomProcessId"] != ourProcessId)
                            return false;
                        var restart = await client.PostAsync(
                            controlUrl.TrimEnd('/') + "/restart",
                            new StringContent("")
                        );
                        return restart.IsSuccessStatusCode;
                    }
                }).Result;
                if (!launcherAccepted)
                    return false;
                Logger.WriteEvent("Asked the dev launcher to restart Bloom.");
                return true;
            }
            catch (Exception e)
            {
                Logger.WriteEvent("Could not ask the dev launcher to restart Bloom: " + e.Message);
                return false;
            }
        }

        private static bool IsInstallerLaunch(string[] args)
        {
            return args.Length > 0
                && args[0].ToLowerInvariant().StartsWith("--veloapp-", StringComparison.Ordinal);
        }

        private static bool IsLocalizationHarvestingLaunch(string[] args)
        {
            return args.Length == 1
                && args[0].StartsWith("--ha", StringComparison.Ordinal)
                && "--harvest-for-localization".StartsWith(args[0], StringComparison.Ordinal);
        }

        // I think this does something like the Wix element
        // <ProgId Id='Bloom.BloomCollectionFile' Description='BloomPack file' >
        //   <Extension Id='BloomCollectionFile' ContentType='application/bloom'>
        //	   <!-- I know application/bloom looks weird, but it copies MSword docs -->
        //	   <Verb Id='open' Command='Open' TargetFile ='Bloom.exe' Argument='"%1"' />
        //   </Extension>
        // </ProgId>
        // (But I'm not completely sure all these come from that)

        internal static void SetProjectContext(ProjectContext projectContext)
        {
            _projectContext = projectContext;
        }

        private static void Run(string[] args)
        {
            if (!IsInstallerLaunch(args))
                StartupScreenManager.StartManaging();

            Settings.Default.Save();

            // Note: MainContext needs to be set from WinForms land (Application.Run() from System.Windows.Forms), not from here.
            StartupScreenManager.AddStartupAction(() =>
                MainContext = SynchronizationContext.Current
            );
            StartupScreenManager.AddStartupAction(() =>
                StartUpShellBasedOnMostRecentUsedIfPossible()
            );
            StartupScreenManager.DoLastOfAllAfterClosingSplashScreen = () =>
            {
                if (_projectContext != null && _projectContext.ProjectWindow != null)
                {
                    var shell = _projectContext.ProjectWindow as Shell;
                    if (shell != null)
                    {
                        UiThread.Current.Invoke(shell.FinishPuttingShellInFront);
                    }
                }
            };
            StartupScreenManager.AddStartupAction(
                () =>
                {
                    CheckRegistration();
                },
                shouldHideSplashScreen: RegistrationManager.ShouldWeShowRegistrationDialog(),
                lowPriority: true
            );

            // Crashes if initialized twice, and there's at least once case when joining a TC
            // where we can come here twice.
            WritingSystem.EnsureSldrInitialized();

            // Publish our health for the Freeze Doctor. Started here, just before the message loop,
            // because the UI heartbeat is a WinForms timer: it only ticks while messages are being pumped,
            // which is exactly what makes its silence meaningful.
            FreezeDoctorSupport.Start();
            // And start the Doctor itself if the user has switched it on, since a diagnostic tool is no use
            // unless it is already running when the trouble starts.
            DoctorLauncher.LaunchIfWanted();
            // Deliberate breakage for testing the Doctor, and inert unless BLOOM_SIMULATE_FREEZE is set
            // AND this is a developer build.
            FreezeSimulator.ArmIfRequested(ApplicationUpdateSupport.ChannelName);

            try
            {
                Application.Run();
            }
            catch (System.Reflection.TargetInvocationException bad)
            {
                if (bad.InnerException is System.AccessViolationException)
                    Logger.WriteError(
                        "Exception caught at outermost level of Bloom: ",
                        bad.InnerException
                    );
                else
                    Logger.WriteError("Exception caught at outermost level of Bloom:", bad);
                var exceptMsg = "TargetInvocationException";
                try
                {
                    NonFatalProblem.ReportSentryOnly(bad, throwOnException: true);
                }
                catch (Exception e)
                {
                    exceptMsg += $" (Sentry report failed: {e})";
                }
                // Ask a watching Freeze Doctor to dump us while we still exist.
                FreezeDoctorSupport.RequestDumpBeforeDying();
                ShowUserEmergencyShutdownMessage(bad);
                System.Environment.FailFast(exceptMsg);
            }
            catch (System.AccessViolationException nasty)
            {
                Logger.WriteError("Exception caught at outermost level of Bloom: ", nasty);
                var exceptMsg = "AccessViolationException";
                try
                {
                    NonFatalProblem.ReportSentryOnly(nasty, throwOnException: true);
                }
                catch (Exception e)
                {
                    exceptMsg += $" (Sentry report failed: {e})";
                }
                FreezeDoctorSupport.RequestDumpBeforeDying();
                ShowUserEmergencyShutdownMessage(nasty);
                System.Environment.FailFast(exceptMsg);
            }
            finally
            {
                EndUiThread();
                if (FileMeddlerManager.IsMeddling)
                    FileMeddlerManager.Stop();
                WebView2Browser.CleanupWebView2UserFolders();
            }

            // From here on we mark how far shutdown has got, so that a Bloom which dies part way through
            // can say WHERE it stopped rather than only that it did.
            FreezeDoctorSupport.SetShutdownPhase(BloomShutdownPhase.MessageLoopReturned);

            try
            {
                Settings.Default.Save();
            }
            catch (ArgumentException e)
            {
                if (
                    MiscUtils.ContainsSurrogatePairs(Settings.Default.CurrentBookPath)
                    && e.Message.Contains("surrogate")
                )
                {
                    Settings.Default.CurrentBookPath = "";
                    Settings.Default.Save();
                }
            }

            FreezeDoctorSupport.SetShutdownPhase(BloomShutdownPhase.SettingsSaved);
            Sldr.Cleanup();
            Logger.WriteMinorEvent("shutting down logger, about to dispose project context");
            // Force the log file to include the minor events.  I don't know why this isn't the default. (BL-16290)
            var logText = Logger.LogText;
            var logPath = Logger.LogPath;
            Logger.ShutDown();
            if (string.IsNullOrWhiteSpace(logPath))
                logPath = Path.Combine(Path.GetTempPath(), "SIL", "Bloom", "Log.txt");
            Directory.CreateDirectory(Path.GetDirectoryName(logPath));
            RobustFile.WriteAllText(logPath, logText);
            FreezeDoctorSupport.SetShutdownPhase(BloomShutdownPhase.LogWritten);

            if (_projectContext != null)
                _projectContext.Dispose();
            FreezeDoctorSupport.SetShutdownPhase(BloomShutdownPhase.ProjectContextDisposed);
        }

        /// <summary>
        /// Show the user an emergency shutdown message.  The application event loop is almost
        /// certainly dead when this method is called, so write out a text file and start another
        /// process to show it to the user using the default program for opening .txt files.
        /// </summary>
        private static void ShowUserEmergencyShutdownMessage(Exception nasty)
        {
            StartupScreenManager.CloseSplashScreen();
            if (SIL.PlatformUtilities.Platform.IsWindows)
            {
                try
                {
                    Win32Imports.MessageBox(
                        new IntPtr(0),
                        "Something unusual happened and Bloom needs to quit.  A report has been sent to the Bloom Team.\r\nIf this keeps happening to you, please write to issues@BloomLibrary.org.\r\n\r\n"
                            + nasty.Message,
                        "Bloom Crash",
                        0
                    );
                    return;
                }
                catch
                {
                    // nothing we can do if Win32Imports.MessageBox throws: try the fallback approach
                    // of writing a text file and opening it in a different process.
                }
            }
            string tempFileName = TempFile.WithExtension(".txt").Path;
            using (var writer = RobustFile.CreateText(tempFileName))
            {
                writer.WriteLine(
                    "Something unusual happened and Bloom needs to quit.  A report has been sent to the Bloom Team."
                );
                writer.WriteLine(
                    "If this keeps happening to you, please write to issues@BloomLibrary.org."
                );
                writer.WriteLine();
                writer.WriteLine(nasty.Message);
                writer.Flush();
                writer.Close();
            }
            ProcessExtra.SafeStartInFront(tempFileName);
        }

        private static bool IsBloomBookOrder(string[] args)
        {
            return args.Length == 1
                && !args[0]
                    .ToLowerInvariant()
                    .EndsWith(".bloomcollection", StringComparison.Ordinal)
                && !args[0]
                    .ToLowerInvariant()
                    .EndsWith(".bloomproblembook", StringComparison.Ordinal)
                && !IsInstallerLaunch(args);
        }

        private static void CheckRegistration()
        {
            if (RegistrationManager.ShouldWeShowRegistrationDialog() && !_supressRegistrationDialog)
                RegistrationManager.ShowRegistrationDialog(_projectContext.ProjectWindow);
        }

#if PerProjectMutex

        //NB: initially, you could have multiple blooms, if they were different projects.
        //however, then we switched to the embedded http image server, which had a fixed
        //port. That has now been fixed, however in the meantime we switched to using a
        //differnt mutex approach (UniqueToken), so this code would need some updating.

        private static bool GrabTokenForThisProject(string pathToProject)
        {
            //ok, here's how this complex method works...
            //First, we try to get the mutex quickly and quitely.
            //If that fails, we put up a dialog and wait a number of seconds,
            //while we wait for the mutex to come free.

            string mutexId = "bloom";
            //			string mutexId = pathToProject;
            //			mutexId = mutexId.Replace(Path.DirectorySeparatorChar, '-');
            //			mutexId = mutexId.Replace(Path.VolumeSeparatorChar, '-');
            bool mutexAcquired = false;
            try
            {
                _oneInstancePerProjectMutex = Mutex.OpenExisting(mutexId);
                mutexAcquired = _oneInstancePerProjectMutex.WaitOne(
                    TimeSpan.FromMilliseconds(1 * 1000),
                    false
                );
            }
            catch (WaitHandleCannotBeOpenedException e) //doesn't exist, we're the first.
            {
                _oneInstancePerProjectMutex = new Mutex(true, mutexId, out mutexAcquired);
                mutexAcquired = true;
            }
            catch (AbandonedMutexException e)
            {
                //that's ok, we'll get it below
            }

            using (var dlg = new SimpleMessageDialog("Waiting for other Bloom to finish..."))
            {
                dlg.TopMost = true;
                dlg.Show();
                try
                {
                    _oneInstancePerProjectMutex = Mutex.OpenExisting(mutexId);
                    mutexAcquired = _oneInstancePerProjectMutex.WaitOne(
                        TimeSpan.FromMilliseconds(10 * 1000),
                        false
                    );
                }
                catch (AbandonedMutexException e)
                {
                    _oneInstancePerProjectMutex = new Mutex(true, mutexId, out mutexAcquired);
                    mutexAcquired = true;
                }
                catch (Exception e)
                {
                    ErrorReport.NotifyUserOfProblem(
                        e,
                        "There was a problem starting Bloom which might require that you restart your computer."
                    );
                }
            }

            if (!mutexAcquired) // cannot acquire?
            {
                _oneInstancePerProjectMutex = null;
                ErrorReport.NotifyUserOfProblem(
                    "Another copy of Bloom is already open with "
                        + pathToProject
                        + ". If you cannot find that Bloom, restart your computer."
                );
                return false;
            }
            return true;
        }

        public static void ReleaseMutexForThisProject()
        {
            if (_oneInstancePerProjectMutex != null)
            {
                _oneInstancePerProjectMutex.ReleaseMutex();
                _oneInstancePerProjectMutex = null;
            }
        }
#endif

        /// ------------------------------------------------------------------------------------
        private static void StartUpShellBasedOnMostRecentUsedIfPossible()
        {
            var opened = false;
            try
            {
                opened = TryOpenMostRecentlyUsedCollection();
            }
            catch (Exception error)
            {
                // OpenProjectWindow reports and returns false for anything that goes wrong while
                // actually opening, so reaching here means something around it threw. Report it, but
                // carry on to the chooser below: if we let this out, we would never get there, and a
                // startup action that throws leaves Bloom running with no window at all. (BL-16678)
                Logger.WriteError("Error opening the most recently used collection", error);
                NonFatalProblem.Report(
                    ModalIf.All,
                    PassiveIf.None,
                    "Bloom had a problem opening the collection you were last using.",
                    null,
                    error
                );
            }

            if (!opened)
            {
                // Rather than just adding it to the idle queue, we make sure it doesn't overlap with any other startup idle tasks
                // and that the splash screen will be closed to make way for it.
                StartupScreenManager.AddStartupAction(
                    () => ChooseACollectionOrQuit(),
                    shouldHideSplashScreen: true
                );
            }
        }

        /// <summary>
        /// Offer the collection chooser, and if even that fails, quit.
        /// </summary>
        /// <remarks>
        /// Use this wherever the chooser is our recovery from not having a collection open, as opposed
        /// to the user asking for it while a collection is open. On those paths there is no Shell: if
        /// showing the chooser throws, the exception goes to FatalExceptionHandler, which during startup
        /// is in fallback mode and so shows a message and lets the application carry on -- carrying on
        /// with no window and no way to quit, holding the single-instance token so that the next launch
        /// is turned away with "Bloom is already running". Quitting is a poor outcome, but it is a much
        /// better one than that, and ProgramExit arms the force-quit net in case shutdown is stuck too.
        /// (BL-16678)
        /// </remarks>
        private static void ChooseACollectionOrQuit()
        {
            try
            {
                ChooseACollection();
            }
            catch (System.IO.PathTooLongException error)
            {
                // ChooseACollection raises this on purpose when the collection the user picked has too
                // long a path, so that we can say so specifically instead of blaming the chooser. Do
                // that report here rather than letting it out: the tailored one lives in
                // ProblemReportApi, which is not in play on these paths (no project, so we are still on
                // the WinForms fallback reporter), and an exception let out of here reaches
                // FatalExceptionHandler, which in fallback mode shows a message and lets Bloom carry on
                // -- windowless, which is the very thing this method exists to prevent. (BL-16678)
                Logger.WriteError("A collection was chosen whose path is too long", error);
                LongPathAware.ReportLongPath(error);
                ProgramExit.Exit();
            }
            catch (Exception error)
            {
                Logger.WriteError("Error offering the collection chooser", error);
                NonFatalProblem.Report(
                    ModalIf.All,
                    PassiveIf.None,
                    "Bloom was not able to show you the list of collections, and has to quit.",
                    null,
                    error
                );
                ProgramExit.Exit();
            }
        }

        /// <summary>
        /// Open the collection the user was last in, if we have a usable one remembered.
        /// </summary>
        /// <returns>true if a project window is now open</returns>
        private static bool TryOpenMostRecentlyUsedCollection()
        {
            var path = Settings.Default.MruProjects.Latest;

            if (!string.IsNullOrEmpty(path))
            {
                // Catch case where the last collection was so long that windows gave us a 8.3 version which will eventually
                // fail. Just fail right now, don't bother to have a conversation with the user about it.
                // This might be impossible in real life, I'm not sure. Part of BL-10012.
                if (path.EndsWith(".BLO", StringComparison.Ordinal))
                {
                    Settings.Default.MruProjects.RemovePath(path);
                    path = null;
                }
                else
                {
                    // The null check matters: once we have removed the last entry, Latest returns null,
                    // and IsInvalidCollectionToEdit would then throw on it. (BL-16678)
                    while (path != null && Utils.MiscUtils.IsInvalidCollectionToEdit(path))
                    {
                        // Somehow...from a previous version?...we have an invalid file in our MRU list.
                        Settings.Default.MruProjects.RemovePath(path);
                        path = Settings.Default.MruProjects.Latest;
                    }
                }
            }

            return path != null && OpenProjectWindow(path);
        }

        /// ------------------------------------------------------------------------------------
        private static bool OpenProjectWindow(string collectionPath)
        {
            Debug.Assert(_projectContext == null);

            try
            {
                //// See BL-10012.
                // GetFullPath: a collection name ending in a period or space leaves us with a
                // path whose folder part doesn't literally exist, which breaks the FileSystemWatchers
                // that TeamCollection and BookCollection set up on the collection folder. See BL-16679.
                var path = MiscUtils.GetFullPath(
                    Bloom.Utils.LongPathAware.GetLongPath(collectionPath)
                );
                if (Utils.LongPathAware.GetExceedsMaxPath(path))
                {
                    Utils.LongPathAware.ReportLongPath(path);
                    return false;
                }

                // The collection may declare a minimum Bloom version. Check that before we go to the
                // trouble of building a ProjectContext around it. This is the one place all the ways
                // of opening a collection funnel through, and each caller responds to a false return
                // by putting up the collection chooser, which is one of the two choices we offer the
                // user here. See BL-16690.
                //
                // Deliberately, this gates only the interactive ways of opening a collection. The
                // command-line commands and BulkUploader build a ProjectContext directly and so are
                // not stopped by a minimum version. We decided to leave it that way: those tools have
                // no user to read a dialog or choose another collection, and failing an overnight
                // upload job is its own kind of damage. If the flag ever needs to protect the files
                // themselves rather than warn a person, this is the decision to revisit.
                if (MinimumBloomVersionCheck.IsThisBloomTooOld(path, out var minimumBloomVersion))
                {
                    ReactDialog.GetReadyToShowBeforeACollectionIsOpen();
                    if (
                        MinimumBloomVersionCheck.ReportCollectionNeedsNewerBloom(
                            Path.GetFileNameWithoutExtension(path),
                            minimumBloomVersion
                        )
                    )
                    {
                        // The user chose to upgrade: a newer Bloom has been downloaded and we have
                        // asked Bloom to quit so it can be installed. Claim success, not because we
                        // opened anything, but so that no caller puts up the collection chooser
                        // while we are shutting down -- that would start a fresh modal message loop
                        // and could keep Bloom alive.
                        //
                        // NOTE for anyone adding a caller: this is the one path where we return true
                        // with _projectContext still null. It suits today's callers, which only use
                        // the result to decide whether to offer the chooser (and recording this
                        // collection as most-recently-used is right, since the upgraded Bloom should
                        // reopen it). A caller that goes on to use _projectContext would need a
                        // three-way result -- opened / refused / quitting -- instead of this bool.
                        return true;
                    }
                    return false;
                }

                //NB: initially, you could have multiple blooms, if they were different projects.
                //however, then we switched to the embedded http image server, which can't share
                //a port. So we could fix that (get different ports), but for now, I'm just going
                //to lock it down to a single bloom
                /*					if (!GrabTokenForThisProject(projectPath))
                                    {
                                        return false;
                                    }
                                */
                _projectContext = _applicationContainer.CreateProjectContext(path);
                _projectContext.ProjectWindow.Closed += HandleProjectWindowClosed;
                _projectContext.ProjectWindow.Activated += HandleProjectWindowActivated;
#if DEBUG
                CheckLinuxFileAssociations();
#endif
                _projectContext.ProjectWindow.Show();

                StartupScreenManager.PutSplashAbove(_projectContext.ProjectWindow);

                // At first startup, closing the splash screen brings the main window to the front, and
                // doing it here as well would put the main window on top of the dialogs that startup
                // puts up. But every later time we open a collection -- above all when the user switches
                // collections -- there is no splash screen and nothing else that will do it, and the new
                // Shell has only Show()'s implicit activation to rely on. Windows refuses that once
                // another application (Chrome, say) took the foreground as our previous window closed,
                // and Bloom comes up invisible behind it. BL-16784.
                if (!StartupScreenManager.WillBringMainWindowToFrontWhenSplashCloses)
                    (_projectContext.ProjectWindow as Shell)?.FinishPuttingShellInFront();

                if (BloomThreadCancelService != null)
                    BloomThreadCancelService.Dispose();
                BloomThreadCancelService = new CancellationTokenSource();

                // We have a collection open, so no lock-out is in progress any more. Without this,
                // a user locked out of collection A who moved to B and later came back to A would
                // find that A could never lock them out again this session. See BL-16690.
                MinimumBloomVersionCheck.NoteCollectionOpened();

                return true;
            }
            catch (Exception e)
            {
                HandleErrorOpeningProjectWindow(e, collectionPath);
            }

            return false;
        }

        private static void HandleProjectWindowActivated(object sender, EventArgs e)
        {
            _projectContext.ProjectWindow.Activated -= HandleProjectWindowActivated;

            // Sometimes after closing the splash screen the project window
            // looses focus, so do this.
            _projectContext.ProjectWindow.Activate();
        }

        /// ------------------------------------------------------------------------------------
        private static void HandleErrorOpeningProjectWindow(Exception error, string projectPath)
        {
            // The finally matters. This block only runs when the failure came *after* the
            // ProjectContext was built (the constructor's own failures never assign _projectContext,
            // and clean up after themselves), and closing a half-working window or disposing a
            // half-working project can throw in its own right. If that took out the two lines below it,
            // we would be left with the failed project's API handlers still registered and a stale
            // _projectContext -- so the next collection would hit the duplicate-key failure this whole
            // change is about, and trip the Debug.Assert in OpenProjectWindow on the way. (BL-16678)
            try
            {
                if (_projectContext != null)
                {
                    if (_projectContext.ProjectWindow != null)
                    {
                        _projectContext.ProjectWindow.Closed -= HandleProjectWindowClosed;
                        _projectContext.ProjectWindow.Close();
                    }

                    _projectContext.Dispose();
                }
            }
            catch (Exception teardownError)
            {
                Logger.WriteError(
                    "Error shutting down a project that failed to open",
                    teardownError
                );
            }
            finally
            {
                _projectContext = null;
                EnsureNoProjectStateSurvivesAFailedOpen();
            }

            try
            {
                ReportErrorOpeningProjectWindow(error, projectPath);
            }
            catch (Exception reportingError)
            {
                // Reporting runs inside OpenProjectWindow's catch, and its callers depend on
                // OpenProjectWindow returning false to put up the collection chooser. If a failure to
                // report escaped from here, it would take that recovery with it and leave Bloom running
                // with no window and no way to quit. The user has already lost the collection they asked
                // for; don't also cost them the way back in. (BL-16678)
                Logger.WriteError("Error reporting a failure to open a collection", reportingError);
            }
        }

        /// <summary>
        /// Make sure nothing the failed project left on application-level objects can spoil the next
        /// collection the user picks.
        /// </summary>
        /// <remarks>
        /// ProjectContext.Dispose does this for itself, but only as far as it gets: if its own teardown
        /// throws part way, the constructor logs that and carries on, and the API endpoint handlers the
        /// failed project registered are still there. The next collection then re-registers the same
        /// patterns and dies on a duplicate key ("An item with the same key has already been added.
        /// Key: audio/startrecord"), so one bad collection cost the user every later one until they
        /// restarted Bloom. This is the one place that knows we have failed and are about to offer
        /// another collection, so make it certain here. It is cheap and idempotent. (BL-16678)
        /// </remarks>
        private static void EnsureNoProjectStateSurvivesAFailedOpen()
        {
            try
            {
                var server = _applicationContainer?.BloomServer;
                Debug.Assert(
                    server?.ApiHandler.HasProjectLevelHandlers != true,
                    "ProjectContext.Dispose should already have removed the failed project's API endpoint handlers (BL-16678)"
                );
                ProjectContext.ReleaseApplicationLevelProjectState(
                    server,
                    _applicationContainer?.BookSelection,
                    _applicationContainer?.BookRenamedEvent
                );
            }
            catch (Exception e)
            {
                // Same reasoning as the caller's guard: getting back to the collection chooser matters
                // more than this cleanup succeeding.
                Logger.WriteError(
                    "Error clearing state left by a collection that failed to open",
                    e
                );
            }
        }

        private static void ReportErrorOpeningProjectWindow(Exception error, string projectPath)
        {
            // FileException is a Bloom exception to capture the filepath. We want to report the inner, original exception.
            Exception originalError = FileException.UnwrapIfFileException(error);
            string errorFilePath = FileException.GetFilePathIfPresent(error);
            // We want to skip over exceptions thrown by Autofac.
            originalError = MiscUtils.UnwrapUntilInterestingException(originalError);
            // The FileException is usually inside the Autofac wrappers, not outside them
            // (CollectionSettings is built by the project container), so look again now that
            // they are gone. Without this the report says only "FileException" and the cause,
            // which FileException deliberately keeps out of InnerException, is lost. (BL-16802)
            if (originalError is FileException fileError)
            {
                errorFilePath = errorFilePath ?? fileError.FilePath;
                originalError = fileError.OriginalException ?? originalError;
            }
            Logger.WriteError(
                $"*** Error loading collection {Path.GetFileNameWithoutExtension(projectPath)}, on filepath: {errorFilePath}",
                originalError
            );

            if (RunningE2eTests)
            {
                // No human is present during an e2e run to dismiss the dialog below, and each
                // occurrence would file an error report. Put the cause where the test harness
                // captures Bloom's output, then quit: without a collection the only thing left
                // would be the collection chooser, which the harness cannot drive either, and a
                // Bloom that exits before serving the collection is what fails the test. (BL-16802)
                Console.Error.WriteLine(
                    $"Error loading collection (e2e): {errorFilePath}{Environment.NewLine}{originalError}"
                );
                Environment.Exit(1);
            }

            // We know what is wrong and what the user can do about it; a generic "problem loading"
            // report would only hide that. (BL-16728)
            if (originalError is CollectionFolderNotWritableException notWritable)
            {
                FolderWriteCheck.ReportProblem(notWritable);
                return;
            }

            // Normally, NotifyUserOfProblem would take an exception and do this special-exception processing for us.
            // But in this case, we don't pass the exception to NotifyUserOfProblem because we may subsequently end up
            // calling SendReportWithoutUI. Therefore, we must check for the special exception independently.
            if (OneDriveUtils.CheckForAndHandleOneDriveExceptions(error))
            {
                return;
            }

            ErrorResult reportPressedResult = ErrorResult.Yes;
            // NB: I added the email to this directly because, at least on my machine, the old error report dialog had become unworkable
            // because, presumably, I haven't set things up properly with gmail.
            string errorMessage =
                $"Bloom had a problem loading the {Path.GetFileNameWithoutExtension(projectPath)} collection. Click the Report button or just email us at issues@bloomlibrary.org, and we'll help you get things fixed up.";
            var result = SIL.Reporting.ErrorReport.NotifyUserOfProblem(
                new SIL.Reporting.ShowAlwaysPolicy(),
                "Report",
                reportPressedResult,
                errorMessage
            );

            // User clicked the report button.
            if (result == reportPressedResult)
            {
                var userEmail = Bloom.Registration.Registration.Default.Email;
                if (!String.IsNullOrWhiteSpace(userEmail))
                {
                    // Just send the report in for them.
                    // Include the .bloomCollection file (projectPath)
                    _applicationContainer.ProblemReportApi.SendReportWithoutUI(
                        ProblemLevel.kNonFatal,
                        originalError,
                        errorMessage,
                        "",
                        new[] { projectPath }
                    );
                }
                else
                {
                    // No email... just fallback to the WinFormsErrorReporter, which will allow the user to email us.
                    // Unfortunately, we won't be able to automatically get the .bloomCollection file from that.
                    SIL.Reporting.ErrorReport.ReportNonFatalExceptionWithMessage(
                        originalError,
                        errorMessage
                    );
                }
            }
        }

        /// <summary>
        /// Launches the Collection chooser UI and opens the selected collection.
        /// </summary>
        /// <param name="formToClose">If provided, this form will be closed after choosing a
        /// collection and before opening it. Currently, this is used to close the Shell at the proper
        /// time when switching collectons.</param>
        /// <returns>true if we switched collections. (However, in this case we may exit the application, so the
        /// caller shouldn't do anything unnecessary.)</returns>
        /// <summary>
        /// The collection path chosen by the user via the React collection chooser dialog at
        /// startup (before any project is loaded). Set by CollectionChooserApi and read here
        /// after the ReactDialog closes.
        /// </summary>
        internal static string CollectionChosenAtStartup { get; set; }

        public static bool ChooseACollection()
        {
            // We normally start listening when setting up the project context. However, this
            // method may run at startup before we have a chosen project.
            _applicationContainer.BloomServer.EnsureListening();

            while (true)
            {
                CollectionChosenAtStartup = null;
                string closeSource;
                var dialogTitle = LocalizationManager.GetString(
                    "OpenCreateNewCollectionsDialog.OpenAndCreateWindowTitle",
                    "Open/Create Collections"
                );
                using (var dlg = new ReactDialog("collectionChooserBundle", null, dialogTitle))
                {
                    dlg.SetScaledSize(700, 500);
                    dlg.StartPosition = FormStartPosition.CenterScreen;
                    dlg.ShowInTaskbar = true;
                    // An automation run puts this dialog where BLOOM_AUTOMATION_MONITOR says,
                    // as it does the main window and the splash screen (see
                    // AutomationWindowPlacement); CenterScreen would put it on whichever monitor
                    // the mouse is on.
                    var placement = AutomationWindowPlacement.GetChoice();
                    if (placement == AutomationWindowPlacement.Choice.OffEveryMonitor)
                    {
                        dlg.StartPosition = FormStartPosition.Manual;
                        var offScreenArea = AutomationWindowPlacement.GetBoundsOffEveryMonitor();
                        dlg.Location = new System.Drawing.Point(
                            offScreenArea.Left,
                            offScreenArea.Top
                        );
                        dlg.ShowInTaskbar = false;
                    }
                    else if (placement == AutomationWindowPlacement.Choice.OnTheChosenMonitor)
                    {
                        dlg.CenterWithin(AutomationWindowPlacement.GetChosenMonitor().WorkingArea);
                    }
                    // With no owner window to hand it the foreground, this opens behind
                    // whatever the user launched Bloom from (Windows Explorer, say) -- notably
                    // when the minimum-version gate's "Open a Different Collection" brings us
                    // here at startup -- and also when we reopen it programmatically after a
                    // language change. See BL-16690. (Under --dont-disturb it stays where it
                    // opens; see BringToFrontNow.)
                    dlg.BringToFrontWhenShown();
                    dlg.ShowDialog();
                    closeSource = dlg.CloseSource;
                }

                // Language was changed: reopen the dialog so all strings re-fetch in the new language.
                if (closeSource == "languageChanged")
                    continue;

                var selectedPath = CollectionChosenAtStartup;

                if (selectedPath == null)
                {
                    ProgramExit.Exit();
                    return false;
                }

                try
                {
                    if (OpenCollection(selectedPath))
                        return true;
                }
                catch (Exception error)
                {
                    if (LongPathAware.ShouldConvertToPathTooLongException(error, out string path))
                        throw new Utils.PathTooLongException(path);
                    throw;
                }
                // If OpenCollection failed, loop to show the dialog again
            }
        }

        private static bool OpenCollection(string path)
        {
            if (OpenProjectWindow(path))
            {
                // Note that OpenProjectWindow also reports success when the user chose to upgrade
                // rather than open anything. Recording the collection is right in that case too: an
                // upgrade has been downloaded and will be installed as Bloom closes, so the next
                // Bloom to start really can open this collection, and landing straight back in it is
                // exactly what the user was trying to do.
                //
                // Remember the collection by the path that really exists on disk, so that a path saved
                // by an older Bloom with trailing periods or spaces on the folder name heals rather
                // than being handed back to us on every launch. See BL-16679.
                var pathAsOnDisk = MiscUtils.GetFullPath(path);
                if (pathAsOnDisk != path)
                {
                    // The list matches paths as exact strings, so without this the old spelling stays
                    // in it and the collection is listed twice in the Open/Create Collections dialog.
                    Settings.Default.MruProjects.RemovePath(path);
                }
                Settings.Default.MruProjects.AddNewPath(pathAsOnDisk);
                Settings.Default.Save();
                return true;
            }
            return false;
        }

        /// <summary>
        /// Switches directly to the specified collection without showing the chooser dialog.
        /// Used by the React-based collection chooser. Closes the current Shell and reopens
        /// with the selected collection, exactly as the old dialog did on confirmation.
        /// </summary>
        public static void SwitchToCollection(string path, Shell formToClose)
        {
            _collectionPathToOpenAfterCurrentProjectClosed = path;
            formToClose.UserWantsToOpenADifferentProject = true;
            formToClose.Close();
        }

        /// <summary>
        /// Closes the current collection's window and puts up the collection chooser, as if the
        /// user had chosen Open/Create Collection but without a destination collection chosen yet.
        /// Used when the open collection can no longer stay open -- a Team Collection minimum
        /// Bloom version we don't meet arrived mid-session (BL-16690). Cancelling the chooser
        /// exits Bloom (see ChooseACollection), which preserves the rule that staying in the
        /// locked-out collection is not an option.
        /// </summary>
        public static void CloseCurrentCollectionAndChooseAnother(Shell formToClose)
        {
            // No chosen path: OpenCollectionChosenInDialog reads null as "show the chooser".
            _collectionPathToOpenAfterCurrentProjectClosed = null;
            formToClose.UserWantsToOpenADifferentProject = true;
            formToClose.Close();
        }

        /// ------------------------------------------------------------------------------------
        static void HandleProjectWindowClosed(object sender, EventArgs e)
        {
            BloomThreadCancelService.Cancel();

            _projectContext.Dispose();
            _projectContext = null;

            if (((Shell)sender).UserWantsToOpenADifferentProject)
            {
                // On this path, we have already shown the collection chooser,
                // and we are closing the Shell just to open it again with the selected collection.
                // See ChooseACollection().
                // (AI suggests that using BeginInvoke might be more reliable, but we're closing
                // all the controls we could invoke on. There shouldn't be anything competing
                // for idle time.)
                UiThread.Current.DoOnceOnIdle(OpenCollectionChosenInDialog);
                return;
            }
            else if (((Shell)sender).UserWantsToOpeReopenProject)
            {
                UiThread.Current.DoOnceOnIdle(ReopenProject);
            }
            else if (((Shell)sender).QuitForVersionUpdate)
            {
                ProgramExit.Exit();
            }
            else
            {
                ProgramExit.Exit();
            }
        }

        private static void ReopenProject()
        {
            if (!OpenCollection(Settings.Default.MruProjects.Latest))
            {
                // Fall back to letting the user choose again, exactly as OpenCollectionChosenInDialog
                // does. We get here from a UI language change or from the Collection Settings dialog,
                // and HandleProjectWindowClosed has already closed the Shell and disposed the project.
                // Without this, a reopen that fails leaves Application.Run() with no window, and since
                // nothing goes on to call ProgramExit.Exit(), not even its 20-second force-quit net is
                // armed: Bloom sits there invisibly holding the single-instance token, so the next
                // launch is turned away with "Bloom is already running". (BL-16678)
                ChooseACollectionOrQuit();
            }
        }

        private static void OpenCollectionChosenInDialog()
        {
            var pathToOpen = _collectionPathToOpenAfterCurrentProjectClosed;
            _collectionPathToOpenAfterCurrentProjectClosed = null;
            // pathToOpen is null when CloseCurrentCollectionAndChooseAnother closed the shell:
            // no collection has been chosen yet, so go straight to the chooser.
            if (string.IsNullOrEmpty(pathToOpen) || !OpenCollection(pathToOpen))
            {
                // If opening failed, fall back to letting the user choose again. (The Shell was closed
                // before we got here, so if even the chooser fails we have to quit rather than leave
                // Bloom running with no window. See ChooseACollectionOrQuit. BL-16678)
                ChooseACollectionOrQuit();
            }
        }

        public static void SetUpLocalization()
        {
            // Offer the pseudo-locale ("Pseudo-English") in the UI language menu on developer, alpha
            // and internal channels only. It is an internationalization-testing tool, not a translation:
            // see BL-16748 and OfferPseudoLocalizationForI18nTesting below. Note that this gates
            // only whether the locale is *offered*; L10NSharp will pseudolocalize lookups for
            // qps-ploc whenever that is the current UI language, which is why GetDesiredUiLanguage
            // also refuses a stored qps-ploc on channels where we don't offer it.
            LocalizationManager.OfferPseudoLocalization = OfferPseudoLocalizationForI18nTesting;

            ILocalizationManager lm;
            var installedStringFileFolder =
                FileLocationUtilities.GetDirectoryDistributedWithApplication(true, "localization");
            var productVersion = Application.ProductVersion;
            if (Program.RunningUnitTests)
                productVersion = "1.2.3"; // Prevent invalid product version from being used in unit tests.
            if (installedStringFileFolder == null)
            {
                // nb do NOT try to localize this...it's a shame, but the problem we're reporting is that the localization data is missing!
                var msg =
                    @"Bloom seems to be missing some of the files it needs to run. Please uninstall Bloom, then install it again. If that's doesn't fix things, please contact us by clicking the ""Details"" button below, and we'd be glad to help.";
                ErrorReport.NotifyUserOfProblem(
                    new ApplicationException("Missing localization directory"),
                    msg
                );
                // If the user insists on continuing after that, start up using the built-in English.
                // We need an LM, and it needs some folder of tmx files, though it can be empty. So make a fake one.
                // Ideally we would dispose this at some point, but I don't know when we safely can. Normally this should never happen,
                // so I'm not very worried.
                var fakeLocalDir = new TemporaryFolder("Bloom fake localization").FolderPath;
                lm = LocalizationManagerWinforms.Create(
                    "en",
                    "Bloom",
                    "Bloom",
                    productVersion,
                    fakeLocalDir,
                    "SIL/Bloom",
                    Resources.BloomIcon,
                    //the parameters that follow are namespace beginnings:
                    new string[] { "Bloom" }
                );
                return;
            }

            try
            {
                // If the user has not set the interface language, try to use the system language if we can.
                // (See http://issues.bloomlibrary.org/youtrack/issue/BL-4393.)
                var desiredLanguage = GetDesiredUiLanguage(installedStringFileFolder);
                lm = CreateLocalizationManager(
                    desiredLanguage,
                    "Bloom",
                    "Bloom",
                    installedStringFileFolder,
                    productVersion,
                    //the parameters that follow are namespace beginnings:
                    "Bloom"
                );

                //We had a case where someone translated stuff into another language, and sent in their tmx. But their tmx had soaked up a bunch of string
                //from their various templates, which were not Bloom standard templates. So then someone else sitting down to localize bloom would be
                //faced with a bunch of string that made no sense to them, because they don't have those templates.
                //So for now, we only soak up new strings if it's a developer, and hope that the Commit process will be enough for them to realize "oh no, I
                //don't want to check that stuff in".

#if DEBUG
                lm.CollectUpNewStringsDiscoveredDynamically = true;
#else
                lm.CollectUpNewStringsDiscoveredDynamically = false;
#endif

                var uiLanguage = LocalizationManager.UILanguageId; //just feeding this into subsequent creates prevents asking the user twice if the language of their os isn't one we have a tmx for
                if (uiLanguage != desiredLanguage)
                    Settings.Default.UserInterfaceLanguageSetExplicitly = true;

                SIL.Localizer.Default = new L10NSharpLocalizer();

                CreateLocalizationManager(
                    uiLanguage,
                    "Palaso",
                    "Palaso", /*review: this is just bloom's version*/
                    installedStringFileFolder,
                    productVersion,
                    "SIL"
                );

                CreateLocalizationManager(
                    uiLanguage,
                    "BloomMediumPriority",
                    "BloomMediumPriority",
                    installedStringFileFolder,
                    productVersion,
                    "Bloom"
                );

                CreateLocalizationManager(
                    uiLanguage,
                    "BloomLowPriority",
                    "BloomLowPriority",
                    installedStringFileFolder,
                    productVersion,
                    "Bloom"
                );

                Settings.Default.UserInterfaceLanguage = LocalizationManager.UILanguageId;
                // Deliberately NOT saved here, unlike the other settings this branch made save
                // promptly. This runs on every startup path, and very early: before Main sets
                // RunningInConsoleMode and dispatches the command-line verbs, so saving would make
                // `bloom upload`, `hydrate` and friends rewrite the user's settings file - a smaller
                // version of the very problem BL-16660 is about - and would risk failing an
                // unattended run at startup. It is also before Main migrates the previous version's
                // settings, whose Reload() would discard whatever we wrote anyway.
                // Nothing is lost: this is a value derived at startup, not a user's choice, and
                // GetDesiredUiLanguage derives it again next launch. When the user actually picks a
                // language, WorkspaceView.ApplyUiLanguageChange saves both settings immediately.

                // Per BL-6449, these two languages should try Spanish before English if a localization is missing.
                // (If they ever get localized enough to show up in our list.)
                // The full names are Mam and K'iche'.
                if (
                    LocalizationManager.UILanguageId == "mam"
                    || LocalizationManager.UILanguageId == "quc"
                )
                {
                    LocalizationManager.FallbackLanguageIds = new[] { "es", "en" };
                }
            }
            catch (Exception error)
            {
                //handle http://jira.palaso.org/issues/browse/BL-213
                if (GetRunningBloomProcessCount() > 1)
                {
                    ErrorReport.NotifyUserOfProblem(
                        "Whoops. There is another copy of Bloom already running while Bloom was trying to set up L10NSharp."
                    );
                    Environment.FailFast("Bloom couldn't set up localization");
                }

                if (error.Message.Contains("Bloom.en.tmx"))
                {
                    ErrorReport.NotifyUserOfProblem(
                        error,
                        "Sorry. Bloom is trying to set up your machine to use this new version, but something went wrong getting at the file it needs. If you restart your computer, all will be well."
                    );

                    Environment.FailFast("Bloom couldn't set up localization");
                }

                //otherwise, we don't know what caused it.
                throw;
            }
        }

        /// <summary>
        /// Create the L10NSharp localization manager appId (or get it, when it exists) in the UI
        /// language uiLanguageId. Every Bloom of a user shares the folder where L10NSharp keeps its
        /// writable .xlf files (%LOCALAPPDATA%\SIL\Bloom\localizations), and another Bloom may be
        /// rewriting one of them for a moment, since several may run at once (--automation, as the
        /// e2e tests do). So this waits for the file rather than failing to start. (BL-17383)
        /// A try that failed registered no manager, so trying again is safe.
        /// </summary>
        private static ILocalizationManager CreateLocalizationManager(
            string uiLanguageId,
            string appId,
            string appName,
            string installedStringFileFolder,
            string productVersion,
            params string[] namespaceBeginnings
        )
        {
            return RobustFileIO.RetryWhileFileInUse(
                () =>
                    LocalizationManagerWinforms.Create(
                        uiLanguageId,
                        appId,
                        appName,
                        productVersion,
                        installedStringFileFolder,
                        "SIL/Bloom",
                        Resources.BloomIcon,
                        namespaceBeginnings
                    ),
                TimeSpan.FromSeconds(10),
                $"the {appId} localization files",
                IsLocalizationFileInUseError
            );
        }

        /// <summary>
        /// True if e, which LocalizationManagerWinforms.Create threw, may mean that a localization
        /// file was in use. L10NSharp wraps a failed read in an error of its own, and replaces a
        /// failed save with a new IOException that keeps only the original message, so that one
        /// is recognized by how L10NSharp's XliffLocalizedStringCache starts its message.
        /// </summary>
        public static bool IsLocalizationFileInUseError(Exception e)
        {
            return RobustFileIO.IsOrWrapsFileInUseError(e)
                || (
                    e is IOException
                    && e.Message.StartsWith(
                        "Failed to save localization changes",
                        StringComparison.Ordinal
                    )
                );
        }

        /// <summary>
        /// Whether we offer the "Pseudo-English" pseudo-locale (qps-ploc) as a UI language.
        /// It exists so that we (and testers) can spot internationalization problems: every
        /// string that goes through localization comes back visibly transformed, so anything
        /// still showing as plain English is hard-coded. That is a developer/tester tool, so we
        /// offer it only where developers and testers are: see OffersPseudoLocalizationOnChannel.
        /// See BL-16748.
        /// </summary>
        public static bool OfferPseudoLocalizationForI18nTesting =>
            OffersPseudoLocalizationOnChannel(ApplicationUpdateSupport.ChannelName);

        /// <summary>
        /// Whether a build on the named channel offers the pseudo-locale: the developer and alpha
        /// channels, plus the staff-only internal ones (BetaInternal and ReleaseInternal), since
        /// most of our systematic testing happens on those. Never the public Beta or Release.
        /// </summary>
        internal static bool OffersPseudoLocalizationOnChannel(string channelName)
        {
            var channel = channelName.ToLowerInvariant();
            return channel.Contains("developer")
                || channel.Contains("alpha")
                || channel.Contains("unstable")
                || channel.Contains("internal");
        }

        /// <summary>
        /// Derive the desired UI language from the stored value, or from matching the OS value against
        /// the available localizations if nothing has been explicitly stored yet.
        /// </summary>
        /// <remarks>
        /// See http://issues.bloomlibrary.org/youtrack/issue/BL-4393.
        /// </remarks>
        private static string GetDesiredUiLanguage(string installedStringFileFolder)
        {
            var desiredLanguage = Settings.Default.UserInterfaceLanguage;
            // A build that does not offer the pseudo-locale can still find qps-ploc stored: a
            // developer build shares a settings folder with the Release channel, as neither is
            // stamped with a channel name (installed Alpha and Beta each get their own). Lookups
            // for qps-ploc would still work, so fall back to English rather than leave anyone with
            // a mangled UI and no menu entry to escape it. Only a developer's machine can reach
            // that state, so it is not worth chasing further than this. See BL-16748.
            if (
                desiredLanguage == LocalizationManager.PseudoLocalizationLanguageId
                && !OfferPseudoLocalizationForI18nTesting
            )
            {
                // SetUpLocalization stores whatever we return back into the setting.
                return "en";
            }
            if (
                String.IsNullOrEmpty(desiredLanguage)
                || !Settings.Default.UserInterfaceLanguageSetExplicitly
            )
            {
                // Nothing has been explicitly selected by the user yet, so try to get a localization for the system language.
                // First try for an exact match, or failing that a localization with the same language.
                // (This is motivated by the Chinese localization which currently specifies zh-CN. LM might eventually
                // support multiple variants for a single language like zh-CN or zh-Hans, at which point both might be in the
                // list and we'd want the best match. In the meantime we want zh-Hans to find zh-CN. See BL-3691.)
                string localeMatchingLanguage = null;
                foreach (var subdir in Directory.EnumerateDirectories(installedStringFileFolder))
                {
                    // The LocalizationManager has not been initialized yet when this method is called.
                    // (Indeed, the output of this method is used to initialize the LocalizationManager!)
                    // So we need to scan the disk ourselves to see what is available.  Unfortunately, the
                    // subdirectory names in the given folder are not sufficient because some localizations
                    // are more specific than the directory name.  For example, Spanish uses "es" for the
                    // subdirectory name, but the actual language tags inside the files are "es-ES".
                    // (Perhaps matching against the subdirectory name would be sufficient, but maybe
                    // someday a case will arise where the country/script name is significant in some but
                    // not all cases.)
                    var dirTag = Path.GetFileName(subdir);
                    if (IsSameActualLanguage(dirTag, UserInterfaceCulture.IetfLanguageTag))
                    {
                        var xliffPath = Path.Combine(subdir, "Bloom.xlf");
                        if (RobustFile.Exists(xliffPath))
                        {
                            var doc = SafeXmlDocument.Create();
                            doc.Load(xliffPath);
                            var fileNode = doc.DocumentElement.SelectSingleNodeHonoringDefaultNS(
                                "/xliff/file"
                            );
                            if (fileNode != null)
                            {
                                var target = fileNode.GetOptionalStringAttribute(
                                    "target-language",
                                    null
                                );
                                if (!string.IsNullOrEmpty(target))
                                {
                                    if (target == UserInterfaceCulture.IetfLanguageTag)
                                        return target;
                                    // We don't have an exact match, but we do have a match that should work.  Remember
                                    // it, but hold out (fading) hope for an exact match and don't quit the loop.
                                    if (localeMatchingLanguage == null)
                                        localeMatchingLanguage = target;
                                }
                            }
                        }
                    }
                }
                // No exact match; did we find one that is at least the right language? If so use that.
                if (localeMatchingLanguage != null)
                    return localeMatchingLanguage;
                // If exact matches fail, return the base language tag.  If that doesn't match in the LM.Create method,
                // then L10NSharp will prompt the user to select one of the available localizations.
                return UserInterfaceCulture.TwoLetterISOLanguageName;
            }
            return desiredLanguage;
        }

        /// <summary>
        /// Test whether two language codes refer to the same language, ignoring any country, script, or variant tagging.
        /// </summary>
        private static bool IsSameActualLanguage(string code1, string code2)
        {
            if (code1 == code2)
                return true;
            if (string.IsNullOrEmpty(code1) || string.IsNullOrEmpty(code2))
                return false;
            var codeTags1 = code1.Split('-');
            var codeTags2 = code2.Split('-');
            return (codeTags1[0] == codeTags2[0]);
        }

        private static bool _errorHandlingHasBeenSetUp;
        private static IDisposable _sentry;

        // Only the token owner may release it and run Bloom's global temp cleanup on exit.
        private static bool _ownsSingleInstanceToken;

        /// <summary>
        /// Whether this Bloom holds the single-instance token, which the channels deliberately share, so
        /// that at most one Bloom is normally running. Published in the Doctor's session file: it is what
        /// tells the Doctor which running Bloom is actually standing in the way of a restart, as against
        /// the ones that bypassed the token (an --automation run) or never took it (a Ctrl-held launch
        /// that was not first).
        /// </summary>
        internal static bool OwnsSingleInstanceToken => _ownsSingleInstanceToken;

        /// <summary>
        /// Decides whether a Sentry event is the benign "unobserved Task socket/IO abort" noise
        /// that we want to drop rather than report. Used by the BeforeSend filter installed in
        /// SetUpErrorHandling.
        ///
        /// Background: the Sentry .NET SDK auto-subscribes to TaskScheduler.UnobservedTaskException.
        /// Fleck (our WebSocket library, see BloomWebSocketServer) does fire-and-forget socket.Send()
        /// calls whose faulted Tasks are never observed; when a socket aborts (mostly at app shutdown)
        /// the finalizer thread surfaces a benign SocketException/IOException and Sentry reports it.
        /// An earlier IsAvailable-check mitigation (BL-11124) did not stop it, so tens of thousands of
        /// these events accumulated with zero user impact (Sentry BLOOM-DESKTOP-EQ4 / -E4J / -E9K).
        ///
        /// We drop ONLY this exact pattern - an event carrying the UnobservedTaskException mechanism
        /// whose exception chain contains a benign socket/IO abort type - so genuine unobserved-Task
        /// bugs are still reported. The decision is carried by exception TYPE plus the mechanism, never
        /// by message text: the message ("The I/O operation has been aborted...") is localized by the
        /// user's OS language, which is why it showed up as several separate Sentry issues.
        /// </summary>
        internal static bool IsBenignUnobservedTaskSocketNoise(SentryEvent sentryEvent)
        {
            var exceptions = sentryEvent.SentryExceptions?.ToList();
            if (exceptions == null || exceptions.Count == 0)
                return false;

            // Must have come through the TaskScheduler.UnobservedTaskException integration.
            // Any (not All) is required here: Sentry attaches the mechanism only to the outer
            // AggregateException wrapper, never to the inner exceptions in the chain, so
            // requiring it on every entry would mean the filter never matched anything.
            var isUnobservedTask = exceptions.Any(e =>
                e.Mechanism?.Type == "UnobservedTaskException"
            );
            if (!isUnobservedTask)
                return false;

            // ...and the underlying fault must be a benign socket/IO abort (match on type, not
            // text). At least one benign abort must be present, and nothing else may be in the
            // chain except the AggregateException wrapper the unobserved-Task path adds: an
            // AggregateException can aggregate several faults, and if a real bug is mixed in
            // with the socket noise we still want the report.
            if (!exceptions.Any(e => IsBenignSocketAbortExceptionType(e.Type)))
                return false;
            return exceptions.All(e =>
                e.Type == "System.AggregateException" || IsBenignSocketAbortExceptionType(e.Type)
            );
        }

        /// <summary>
        /// True for the exception types that represent a benign socket/IO abort or cancellation
        /// (as opposed to something we would actually want to know about). Matched by full type
        /// name so it is independent of the OS-localized exception message.
        /// </summary>
        private static bool IsBenignSocketAbortExceptionType(string exceptionTypeName)
        {
            switch (exceptionTypeName)
            {
                // The observed noise is a SocketException, but the abort surfaces from the socket
                // stack as an IOException just as often (an IOException frequently wraps the
                // SocketException), and a shutdown race can instead cancel the send. All three are
                // benign teardown outcomes of an *unobserved* fire-and-forget socket.Send(); this
                // predicate only ever runs for events already carrying the UnobservedTaskException
                // mechanism (see IsBenignUnobservedTaskSocketNoise), which is what keeps it from
                // suppressing these same types when they arrive through a normal, observed path.
                // The trade-off is accepted deliberately: an unobserved-Task IOException/cancellation
                // is treated as noise here rather than reported.
                case "System.Net.Sockets.SocketException":
                case "System.IO.IOException":
                case "System.OperationCanceledException":
                case "System.Threading.Tasks.TaskCanceledException":
                    return true;
                default:
                    return false;
            }
        }

        /// ------------------------------------------------------------------------------------
        internal static void SetUpErrorHandling()
        {
            if (_errorHandlingHasBeenSetUp)
                return;

            if (!ApplicationUpdateSupport.IsDev && !Program.RunningUnitTests)
            {
                try
                {
                    _sentry = SentrySdk.Init(options =>
                    {
                        options.Dsn =
                            "https://bba22972ad6b4c2ab03a056f549cc23d@o1009031.ingest.sentry.io/5983534";
                        // Screen out the benign unobserved-Task socket/IO abort noise
                        // (Sentry BLOOM-DESKTOP-EQ4/E4J/E9K). See IsBenignUnobservedTaskSocketNoise.
                        options.BeforeSend = sentryEvent =>
                        {
                            if (IsBenignUnobservedTaskSocketNoise(sentryEvent))
                                return null;
                            // Antivirus folder protection is behind many file access errors.
                            // Only once known, so sending an event never waits for Windows.
                            var antivirus = FileAccessDiagnostics.AntivirusSummaryIfKnown;
                            if (antivirus != null)
                                sentryEvent.SetExtra("antivirus", antivirus);
                            return sentryEvent;
                        };
                    });
                    SentrySdk.ConfigureScope(scope =>
                    {
                        scope.SetExtra("channel", ApplicationUpdateSupport.ChannelName);
                        scope.SetExtra("version", ErrorReport.VersionNumberString);
                        scope.User = new User
                        {
                            Email = Bloom.Registration.Registration.Default.Email,
                            Username =
                                Bloom.Registration.Registration.Default.FirstName
                                + " "
                                + Bloom.Registration.Registration.Default.Surname,
                        };
                        scope.User.Other.Add(
                            "Organization",
                            Bloom.Registration.Registration.Default.Organization
                        );
                    });
                }
                catch (Exception err)
                {
                    Debug.Fail(err.Message);
                }
            }

            var orderedReporters = new IBloomErrorReporter[]
            {
                SentryErrorReporter.Instance,
                HtmlErrorReporter.Instance,
            };
            var htmlAndSentryReporter = new CompositeErrorReporter(
                orderedReporters,
                primaryReporter: HtmlErrorReporter.Instance
            );
            ErrorReport.SetErrorReporter(htmlAndSentryReporter);

            var msgTemplate =
                @"If you don't care who reads your bug report, you can skip this notice.

When you submit a crash report or other issue, the contents of your email go in our issue tracking system, ""YouTrack"", which is available via the web at {0}. This is the normal way to handle issues in an open-source project.

Our issue-tracking system is searchable by anyone. Search engines (like Google) should not search it, so someone searching with Google should not see your report, but we can't promise this for all search engines.

Anyone looking specifically at our issue tracking system can read what you sent us. So if you have something private to say, please send it to one of the developers privately with a note that you don't want the issue in our issue tracking system. If need be, we'll make some kind of sanitized place-holder for your issue so that we don't lose it.
";
            // To save startup time, we'll initially set the privacy notice based on our fallback version of this URL,
            // then get the real one in the background (which will also make other URLs available faster when needed).
            string issueTrackingUrl = UrlLookup.LookupUrl(
                UrlType.IssueTrackingSystem,
                acceptFinalUrl: (realUrl) =>
                {
                    ExceptionReportingDialog.PrivacyNotice = string.Format(msgTemplate, realUrl);
                }
            );

            ExceptionReportingDialog.PrivacyNotice = string.Format(msgTemplate, issueTrackingUrl);
            SIL.Reporting.ErrorReport.EmailAddress = "issues@bloomlibrary.org";
            SIL.Reporting.ErrorReport.AddStandardProperties();
            // with Velopack, the file's dates only reflect when they were installed, so we override this version thing which
            // normally would include a bogus "Apparently Built On" date:
            var versionNumber = Program.RunningUnitTests
                ? "Current build" // for some reason VersionNumberString throws when running unit tests, so just use this.
                : ErrorReport.VersionNumberString;
            ErrorReport.Properties["Version"] =
                versionNumber + " " + ApplicationUpdateSupport.ChannelName;
            SIL.Reporting.ExceptionHandler.Init(new FatalExceptionHandler());

            ExceptionHandler.AddDelegate((w, e) => BloomAnalytics.ReportException(e.Exception));
            if (!ApplicationUpdateSupport.IsDev)
            {
                ExceptionHandler.AddDelegate(
                    (w, e) =>
                    {
                        NonFatalProblem.ReportSentryOnly(e.Exception);
                    }
                );
            }
            _errorHandlingHasBeenSetUp = true;
        }

        public static void OldVersionCheck()
        {
            return;
        }

        /// <summary>
        /// Creates mime types and file associations on developer machine
        /// </summary>
        private static void CheckLinuxFileAssociations()
        {
            if (!SIL.PlatformUtilities.Platform.IsLinux)
                return;

            // on Linux, Environment.SpecialFolder.LocalApplicationData defaults to ~/.local/share
            var shareDir = Environment.GetFolderPath(
                Environment.SpecialFolder.LocalApplicationData
            );
            var mimeDir = Path.Combine(shareDir, "mime", "packages"); // check for mime-type files in ~/.local/share/mime/packages
            var imageDir = Path.Combine(shareDir, "icons", "hicolor", "48x48", "apps"); // check for mime-type icons in ~/.local/share/icons/hicolor/48x48/apps

            // make sure target directories exist
            if (!Directory.Exists(mimeDir))
                Directory.CreateDirectory(mimeDir);

            if (!Directory.Exists(imageDir))
                Directory.CreateDirectory(imageDir);

            // list of files to copy
            var updateNeeded = false;
            var filesToCheck = new System.Collections.Generic.Dictionary<string, string>
            {
                {
                    "bloom-collection.sharedmimeinfo",
                    Path.Combine(mimeDir, "application-bloom-collection.xml")
                },
                {
                    "bloom-collection.png",
                    Path.Combine(imageDir, "application-bloom-collection.png")
                },
            }; // Dictionary<sourceFileName, destinationFullFileName>

            // check each file now
            var sourceDir = FileLocationUtilities.DirectoryOfApplicationOrSolution;
            foreach (var entry in filesToCheck)
            {
                var destFile = entry.Value;
                if (!RobustFile.Exists(destFile))
                {
                    var sourceFile = Path.Combine(sourceDir, "debian", entry.Key);
                    if (RobustFile.Exists(sourceFile))
                    {
                        updateNeeded = true;
                        RobustFile.Copy(sourceFile, destFile);
                    }
                }
            }

            if (!updateNeeded)
                return;

            // if there were changes, notify the system
            // The new process isn't affected by the culture, and chains to additional processes
            // that aren't affected by the culture setting.  Since we use events to chain the
            // processes, we can't use the CommandLineRunner methods.
            var proc = new Process
            {
                StartInfo =
                {
                    FileName = "update-desktop-database",
                    Arguments = Path.Combine(shareDir, "applications"),
                    UseShellExecute = false,
                },
                EnableRaisingEvents = true, // so we can run another process when this one finishes
            };

            // after the desktop database is updated, update the mime database
            proc.Exited += (sender, eventArgs) =>
            {
                var proc2 = new Process
                {
                    StartInfo =
                    {
                        FileName = "update-mime-database",
                        Arguments = Path.Combine(shareDir, "mime"),
                        UseShellExecute = false,
                    },
                    EnableRaisingEvents = true, // so we can run another process when this one finishes
                };

                // after the mime database is updated, set the file association
                proc2.Exited += (sender2, eventArgs2) =>
                {
                    var proc3 = new Process
                    {
                        StartInfo =
                        {
                            FileName = "xdg-mime",
                            Arguments = "default bloom.desktop application/bloom-collection",
                            UseShellExecute = false,
                        },
                    };

                    Debug.Print("Setting file association");
                    proc3.Start();
                };

                Debug.Print("Executing update-mime-database");
                proc2.Start();
            };

            Debug.Print("Executing update-desktop-database");
            proc.Start();
        }

        /// <summary>
        /// Getting the count of running Bloom instances takes extra steps on Linux.
        /// </summary>
        /// <returns>The number of running Bloom instances</returns>
        public static int GetRunningBloomProcessCount()
        {
            if (SIL.PlatformUtilities.Platform.IsWindows)
            {
                // This is your count on Windows.
                return Process.GetProcesses().Count(p => IsBloomProcess(p));
                ;
            }
            // On Linux, the process name is usually "mono-sgen" or something similar, but not all processes
            // with this name are instances of Bloom.
            var processes = Process.GetProcesses().Where(p => IsMonoProcess(p));
            // DO NOT change this foreach loop into a LINQ expression. It takes longer to complete if you do.
            var bloomProcessCount = 0;
            foreach (var p in processes)
            {
                try
                {
                    if (p.Modules.Cast<ProcessModule>().Any(m => m.ModuleName == "Bloom.exe"))
                        ++bloomProcessCount;
                }
                catch (System.InvalidOperationException) { }
            }
            return bloomProcessCount;
        }

        public static bool IsBloomProcess(Process process)
        {
            try
            {
                var name = process.ProcessName.ToLowerInvariant();
                // The second test prevents counting the Bloom.vshost.exe process which Visual Studio and similar tools
                // create to speed up launching the program in debug mode. It's only useful for developers.
                return name.Contains("bloom")
                    && !name.Contains("vshost")
                    && !name.Contains("bloomharvester");
            }
            catch (System.InvalidOperationException)
            {
                // process is already exited?
                return false;
            }
        }

        public static bool IsMonoProcess(Process process)
        {
            try
            {
                return process
                    .ProcessName.ToLowerInvariant()
                    .StartsWith("mono", StringComparison.Ordinal);
            }
            catch (System.InvalidOperationException)
            {
                // process is already exited?
                return false;
            }
        }

        public static BloomFileLocator OptimizedFileLocator
        {
            get { return _projectContext.OptimizedFileLocator; }
        }

        private static void CheckForCorruptUserConfig()
        {
            //First check the user.config we get through using the palaso stuff.  This is the one in a folder with a name like Bloom/3.5.0.0
            // (or the folder --user-settings-folder named; BloomSettingsProvider knows which).
            var palasoSettings = new BloomSettingsProvider();
            palasoSettings.Initialize(null, null);
            var error = palasoSettings.CheckForErrorsInSettingsFile();
            if (error != null)
            {
                //Note: this is probably too early to do anything more complicated that writing to a log...
                //Enhance: we might be able to do a MessageBox.Show(), but it would be better to save this error
                //and inform the user later when the UI can interact with them.
                Logger.WriteEvent("error reading palaso user config: " + error.Message);
                Logger.WriteEvent("Should self-heal");
            }

            //Now check the plain .net user.config we also use (sigh). This is the one in a folder with a name like Bloom.exe_Url_avygitvf1lws5lpjrmoh5j0ggsx4tkj0

            //roughly from http://stackoverflow.com/questions/9572243/what-causes-user-config-to-empty-and-how-do-i-restore-without-restarting
            try
            {
                ConfigurationManager.OpenExeConfiguration(
                    ConfigurationUserLevel.PerUserRoamingAndLocal
                );
            }
            catch (ConfigurationErrorsException ex)
            {
                Logger.WriteEvent("Cannot open user config file " + ex.Filename);
                Logger.WriteEvent(ex.Message);

                if (RobustFile.Exists(ex.Filename))
                {
                    Logger.WriteEvent(
                        "Config file content:\n{0}",
                        RobustFile.ReadAllText(ex.Filename)
                    );
                    Logger.WriteEvent("Deleting " + ex.Filename);
                    RobustFile.Delete(ex.Filename);
                    Properties.Settings.Default.Upgrade();
                    // Properties.Settings.Default.Reload();
                    // you could optionally restart the app instead
                }
                else
                {
                    Logger.WriteEvent("Config file {0} does not exist", ex.Filename);
                }
            }
        }

        private static bool? _runningUnitTests;
        public static bool RunningUnitTests
        {
            get
            {
                if (_runningUnitTests.HasValue)
                    return _runningUnitTests.Value;

                // In .NET 8, Assembly.GetEntryAssembly() doesn't reliably return null for unit tests.
                // Check if any test framework assemblies are loaded
                var assemblies = AppDomain.CurrentDomain.GetAssemblies();
                foreach (var assembly in assemblies)
                {
                    var name = assembly.FullName;
                    if (
                        name != null
                        && (
                            name.StartsWith("BloomTests", StringComparison.OrdinalIgnoreCase)
                            // Quite the hack... but with the switch to .NET 8, we started having to explicitly look for BloomTests above.
                            // And when running unit tests from harvester, it was thus failing to detect that we were running unit tests.
                            || name.StartsWith(
                                "BloomHarvesterTests",
                                StringComparison.OrdinalIgnoreCase
                            )
                        )
                    )
                    {
                        _runningUnitTests = true;
                        return true;
                    }
                }
                _runningUnitTests = false;
                return false;
            }
        }

        // Set to true when Bloom is running one of the command line verbs, e.g. hydrate or createArtifacts
        public static bool RunningInConsoleMode { get; set; }

        // Should be set to true if this is being called by Harvester, false otherwise.
        public static bool RunningHarvesterMode { get; set; }

        /// <summary>
        /// True when there is no human at the keyboard to dismiss a dialog: a command-line verb,
        /// including the child Bloom that `upload` starts for a bulk upload. Code that would
        /// otherwise show modal UI must report the problem some other way (typically stderr) and
        /// return, because a modal here blocks the process forever -- no failure, no exit code,
        /// just a hang (BL-16869).
        /// </summary>
        /// <remarks>
        /// Deliberately NOT including RunningE2eTests, even though NonFatalProblem.Report treats
        /// the two alike. The e2e suite's problemDialogWatcher fixture
        /// (src/BloomE2E/fixtures/problemDialogWatcher.ts) finds the problem dialog among the CDP
        /// page targets, scrapes the exception from behind its "Learn More" link, and fails the
        /// test with it. Suppressing the dialog under --e2e would take that away and let tests go
        /// green through exceptions they currently catch. Nothing is lost by excluding it: the
        /// bulk-upload child that BL-16869 is about runs the `upload` verb, so it is in console
        /// mode regardless.
        /// </remarks>
        public static bool RunningNonInteractive => RunningInConsoleMode;

        // True while the visual-regression / e2e suite (see src/BloomVisualRegressionTests) is
        // driving Bloom. Set by the --e2e command-line flag, which the suite passes when it launches
        // its own dedicated Bloom. In this mode we suppress modal error dialogs so that a problem
        // surfaces as a failed API call / logged error and fails the test, instead of popping a
        // dialog nobody can dismiss and hanging the whole run. See NonFatalProblem.Report,
        // FatalExceptionHandler, and BloomAssertListener (which does the same for Debug.Assert).
        public static bool RunningE2eTests { get; set; }

        /// <summary>The variable that <see cref="ReportStartupProblemIfAnE2eTestAsked"/> reads.</summary>
        private const string kReportStartupProblemVariable = "BLOOM_E2E_REPORT_STARTUP_PROBLEM";

        /// <summary>
        /// Under --e2e, reports a problem that a person would see as a dialog when the test that
        /// launched Bloom set <see cref="kReportStartupProblemVariable"/> to 1, so that the e2e
        /// fixture's startup check can be tested (would-be-dialog-startup.spec.ts). Bloom reads the
        /// variable only under --e2e, so nothing in a user's environment can make it report one.
        /// </summary>
        private static void ReportStartupProblemIfAnE2eTestAsked()
        {
            if (
                !RunningE2eTests
                || Environment.GetEnvironmentVariable(kReportStartupProblemVariable) != "1"
            )
                return;
            NonFatalProblem.Report(
                ModalIf.All,
                PassiveIf.None,
                "Test of a problem reported while Bloom starts.",
                skipSentryReport: true
            );
        }

        // Show UI for development and testing which isn't shown to the user.
        // e.g. the gfx/wv2 labels and the experimental feature checkbox for wv2.
        // We may end up switching this on based on an environment variable.
        public static bool ShowDevelopmentOnlyUI
        {
            get { return ApplicationUpdateSupport.IsDevOrAlpha; }
        }
    }
}
