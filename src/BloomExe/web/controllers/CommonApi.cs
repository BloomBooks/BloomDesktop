using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.MiscUI;
using Bloom.TeamCollection;
using Bloom.Utils;
using Bloom.web;
using Bloom.Workspace;
using L10NSharp;
using Newtonsoft.Json;
using SIL.PlatformUtilities;
using SIL.Reporting;
using SIL.Windows.Forms.Miscellaneous;
using Timer = System.Windows.Forms.Timer;

namespace Bloom.web.controllers
{
    /// <summary>
    /// API functions common to various areas of Bloom's HTML UI.
    /// </summary>
    public class CommonApi
    {
        private readonly BookSelection _bookSelection;

        public EditingModel Model { get; set; }

        // Needed so we can implement CheckForUpdates. Set by the WorkspaceView in its constructor, since
        // Autofac was not able to pass us one.
        public static WorkspaceView WorkspaceView { get; set; }

        // The collection settings of the currently-open project, or null if no project is open.
        // CommonApi is an application-level handler (created before any project is open and reused
        // across projects), so it must NOT take CollectionSettings as a constructor dependency.
        // Instead the project scope sets this when it opens a collection (see ProjectContext).
        public static CollectionSettings CurrentCollectionSettings { get; set; }

        // Says which workspace tab the currently-open project is showing, or null if no project is
        // open. Set by the project scope for the same reason as CurrentCollectionSettings.
        public static WorkspaceTabSelection CurrentTabSelection { get; set; }

        // The handler we are registered with, so that common/instanceInfo can list the external/
        // endpoints this Bloom has.
        private BloomApiHandler _apiHandler;

        // Called by autofac, which creates the one instance and registers it with the server.
        public CommonApi(BookSelection bookSelection)
        {
            _bookSelection = bookSelection;
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            _apiHandler = apiHandler;
            apiHandler.RegisterEndpointHandler("uiLanguages", HandleUiLanguages, false); // App
            apiHandler.RegisterEndpointHandler("currentUiLanguage", HandleCurrentUiLanguage, false); // App
            apiHandler.RegisterEndpointHandler("bubbleLanguages", HandleBubbleLanguages, false); // Move to EditingViewApi
            apiHandler.RegisterEndpointHandler("common/error", HandleJavascriptError, false); // Common
            apiHandler.RegisterEndpointHandler(
                "common/preliminaryError",
                HandlePreliminaryJavascriptError,
                false
            ); // Common
            apiHandler.RegisterEndpointHandler(
                "common/saveChangesAndRethinkPageEvent",
                RethinkPageAndReloadIt,
                true
            ); // Move to EditingViewApi

            apiHandler.RegisterEndpointHandler(
                "common/canModifyCurrentBook",
                HandleCanModifyCurrentBook,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "common/hasPreserveCoverColor",
                HandleHasPreserveCoverColor,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "common/showSettingsDialog",
                HandleShowSettingsDialog,
                true
            ); // Common
            apiHandler.RegisterEndpointHandler("common/logger/writeEvent", HandleLogEvent, false);
            apiHandler.RegisterEndpointHandler(
                "common/problemWithBookMessage",
                request =>
                {
                    request.ReplyWithText(
                        CommonMessages.GetProblemWithBookMessage(
                            Path.GetFileName(_bookSelection.CurrentSelection?.FolderPath)
                        )
                    );
                },
                false
            );
            apiHandler.RegisterEndpointHandler(
                "common/clickHereForHelp",
                request =>
                {
                    // No decoding here: ApiRequest.Parameters comes from
                    // RequestInfo.GetQueryParameters(), i.e. HttpUtility.ParseQueryString, which
                    // has already decoded the value once. Decoding again turned a path that
                    // genuinely contains a '%' ("photo%41.bloom") into a different one
                    // ("photoA.bloom"). (BL-16669)
                    var problemFilePath = request.RequiredParam("problem");
                    request.ReplyWithText(
                        CommonMessages.GetPleaseClickHereForHelpMessage(problemFilePath)
                    );
                },
                false
            );
            // Used when something in JS land wants to copy text to or from the clipboard. For POST, the text to be put on the
            // clipboard is passed as the 'text' property of a JSON requestData.
            // Somehow the get version of this fires while initializing a page (probably hooking up CkEditor, an unwanted
            // invocation of the code that decides whether to enable the paste hyperlink button). This causes a deadlock
            // unless we make this endpoint requiresSync:false. I think this is safe as it doesn't interact with any other
            // Bloom objects.
            apiHandler.RegisterEndpointHandler(
                "common/clipboardText",
                request =>
                {
                    if (request.HttpMethod == HttpMethods.Get)
                    {
                        string result = ""; // initial value is not used, delegate will set it.
                        Program.MainContext.Send(
                            o =>
                            {
                                try
                                {
                                    result = BloomClipboard.GetText();
                                }
                                catch (Exception e)
                                {
                                    // Need to make sure to handle exceptions.
                                    // If the worker thread dies with an unhandled exception,
                                    // it causes the whole program to immediately crash without opportunity for error reporting
                                    // A clipboard failure is not worth a modal problem-report dialog: whatever the
                                    // cause, all the user can do is try again (BL-16459). So we just toast, which
                                    // still offers a "Report" link and still tells Sentry.
                                    NonFatalProblem.Report(
                                        ModalIf.None,
                                        PassiveIf.All,
                                        LocalizationManager.GetDynamicString(
                                            "BloomLowPriority",
                                            "EditTab.PasteTextFailed",
                                            "Bloom was not able to paste."
                                        ),
                                        exception: e
                                    );
                                }
                            },
                            null
                        );
                        request.ReplyWithText(result);
                    }
                    else
                    {
                        // post
                        var requestData = DynamicJson.Parse(request.RequiredPostJson());
                        string content = requestData.text;
                        if (!string.IsNullOrEmpty(content))
                        {
                            Program.MainContext.Post(
                                o =>
                                {
                                    try
                                    {
                                        BloomClipboard.SetText(content);
                                    }
                                    catch (Exception e)
                                    {
                                        // Need to make sure to handle exceptions.
                                        // If the worker thread dies with an unhandled exception,
                                        // it causes the whole program to immediately crash without opportunity for error reporting
                                        // A clipboard failure is not worth a modal problem-report dialog: whatever the
                                        // cause, all the user can do is try again (BL-16459). So we just toast, which
                                        // still offers a "Report" link and still tells Sentry.
                                        NonFatalProblem.Report(
                                            ModalIf.None,
                                            PassiveIf.All,
                                            LocalizationManager.GetDynamicString(
                                                "BloomLowPriority",
                                                "EditTab.CopyTextFailed",
                                                "Bloom was not able to copy that."
                                            ),
                                            exception: e
                                        );
                                    }
                                },
                                null
                            );
                        }
                        request.PostSucceeded();
                    }
                },
                false,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "common/clipboardDataForTest",
                HandleSetClipboardDataForTest,
                false,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "common/checkForUpdates",
                request =>
                {
                    WorkspaceView.CheckForUpdates();
                    request.PostSucceeded();
                },
                false
            );
            apiHandler.RegisterEndpointHandler(
                "common/channel",
                request =>
                {
                    request.ReplyWithText(ApplicationUpdateSupport.ChannelName);
                },
                false,
                false
            );
            // Without requiresSync, so that a program can still find out what this Bloom is and is doing
            // while a long API call holds the lock. It only reads.
            apiHandler.RegisterEndpointHandler(
                "common/instanceInfo",
                HandleInstanceInfo,
                false,
                requiresSync: false
            );
            // This is useful for debugging TypeScript code, especially on Linux.  I wouldn't necessarily expect
            // to see it used anywhere in code that gets submitted and merged.
            apiHandler.RegisterEndpointHandler(
                "common/debugMessage",
                request =>
                {
                    var message = request.RequiredPostString();
                    Debug.WriteLine("FROM JS: " + message);
                    request.PostSucceeded();
                },
                false
            );

            // At this point we open dialogs from c# code; if we opened dialogs from javascript, we wouldn't need this
            // api to do it. We just need a way to close a c#-opened dialog from javascript (e.g. the Close button of the dialog).
            //
            // This must set requiresSync:false because the API call which opened the dialog may already have
            // the lock in which case we would be deadlocked.
            // ErrorReport.NotifyUserOfProblem is a particularly problematic case. We tried to come up with some
            // other solutions for that including opening the dialog on Application.Idle. But the dialog needs
            // to give a real-time result so callers can know what do with button presses. Since some of those
            // callers are in libpalaso, we can't just ignore the result and handle the actions ourselves.
            apiHandler.RegisterEndpointHandler(
                "common/closeReactDialog",
                request =>
                {
                    ReactDialog.CloseCurrentModal(request.GetPostStringOrNull());
                    request.PostSucceeded();
                },
                true,
                requiresSync: false
            );

            // TODO: move to the new App API (BL-9635)
            apiHandler.RegisterEndpointHandler(
                "common/reloadCollection",
                HandleReloadCollection,
                true
            );
        }

        /// <summary>
        /// Describe this running Bloom to a program outside it: which version and process it is, its
        /// ports, and what the user has open. Every Bloom answers this one, so what a newer Bloom adds
        /// belongs here, where a program can see that a field is missing, rather than in a new endpoint,
        /// since most Blooms answer a call to an endpoint they lack by showing the user a problem.
        /// </summary>
        private void HandleInstanceInfo(ApiRequest request)
        {
            if (request.HttpMethod != HttpMethods.Get)
                throw new ArgumentException("common/instanceInfo only supports GET");

            // Give automation one stable discovery payload for the running Bloom instance instead of making
            // scripts scrape window titles, ports, or process command lines.
            var executablePath = Application.ExecutablePath;
            var cdpPort = Bloom.WebView2Browser.RemoteDebuggingPort;
            int? vitePort = ReactControl.TryGetActiveViteDevPort(out var activeVitePort)
                ? activeVitePort
                : null;
            // Read each of these once: this is not the UI thread, so they can change as we go.
            var collection = CurrentCollectionSettings;
            var whatBloomShows = AiChat.WhatBloomShows.Current;
            var activeTab = CurrentTabSelection?.ActiveTab;
            var selectedBookFolder = _bookSelection.CurrentSelection?.FolderPath;
            request.ReplyWithJson(
                new
                {
                    instanceKind = "running-bloom",
                    version = Shell.GetShortVersionInfo(),
                    channel = ApplicationUpdateSupport.ChannelName,
                    // Which external/ endpoints this Bloom has. Empty until a collection is open.
                    externalEndpoints = _apiHandler.GetRegisteredEndpoints(
                        BloomApiHandler.kExternalPrefix
                    ),
                    activeTab = activeTab?.ToString(),
                    isTeamCollection = TeamCollectionManager.IsTeamCollectionFolder(
                        collection?.FolderPath
                    ),
                    selectedBookFolder,
                    // While this is true, Bloom has its own copy of that book's pages and will save it
                    // over a change made to the files.
                    selectedBookIsOpenInEditTab = activeTab == WorkspaceTab.edit
                        && selectedBookFolder != null,
                    // The id of the page that is open in the Edit tab, and the tool that the Publish
                    // tab is showing; null when that tab is not active.
                    openPageId = whatBloomShows?.PageId,
                    publishTool = whatBloomShows?.PublishTool,
                    processId = Process.GetCurrentProcess().Id,
                    executablePath,
                    executableDirectory = Path.GetDirectoryName(executablePath),
                    httpPort = BloomServer.portForHttp,
                    webSocketPort = BloomServer.WebSocketPort,
                    // The folder of the editable collection this instance has open. An external tool that
                    // has written/updated a book folder can find the right Bloom (when several are running)
                    // by matching the parent of its book folder against this path.
                    editableCollectionFolder = collection?.FolderPath,
                    collectionName = collection?.CollectionName,
                    serverUrl = BloomServer.ServerUrl,
                    serverUrlWithBloomPrefix = BloomServer.ServerUrlWithBloomPrefixEndingInSlash,
                    workspaceTabsUrl = BloomServer.ServerUrlWithBloomPrefixEndingInSlash
                        + "api/workspace/tabs",
                    cdpPort,
                    vitePort,
                    cdpOrigin = cdpPort.HasValue ? $"http://localhost:{cdpPort.Value}" : null,
                    // Control port of the dev launcher that started us (null when not
                    // launched via go.sh); see .claude/skills/run-bloom.
                    launcherControlPort = Program.StartupLauncherPort,
                    // True when this Bloom was launched with --e2e. The workspace shell reads
                    // this to decide whether to show the end-to-end step caption; nothing about
                    // that caption exists in a normal run.
                    runningE2eTests = Program.RunningE2eTests,
                    // Where this instance keeps its user settings (user.config): the folder
                    // --user-settings-folder named, or the usual per-version one. The e2e launch
                    // fixture checks this to be sure the Bloom it started is not sharing settings
                    // with anyone; see BloomSettingsProvider.
                    userSettingsFolder = BloomSettingsProvider.GetUserSettingsFolder(),
                }
            );
        }

        /// <summary>
        /// Whether any modifications to the current book may currently be saved.
        /// This is used by many things that don't otherwise need to know about Team Collections,
        /// so I decided the API call belongs here; however, TeamCollection must be involved
        /// in the answer, so the actual implementation is in TeamCollectionApi.
        /// </summary>
        /// <param name="request"></param>
        private void HandleCanModifyCurrentBook(ApiRequest request)
        {
            request.ReplyWithBoolean(request.CurrentBook?.IsSaveable ?? false);
        }

        /// <summary>
        /// The 2 Comic templates and the Video template insist on black cover color. They also have a meta tag
        /// that tells Bloom to preserve that cover color. This method lets js-land find out about that tag so that
        /// color pickers won't let the user change that color and so they'll know what color the cover is (black).
        /// </summary>
        private void HandleHasPreserveCoverColor(ApiRequest request)
        {
            request.ReplyWithBoolean(
                request.CurrentBook.OurHtmlDom.HasMetaElement("preserveCoverColor")
            );
        }

        public Action ReloadProjectAction { get; set; }

        private class ClipboardDataForTestRequest
        {
            public List<ClipboardDataForTestItem> Items { get; set; }
            public string MimeType { get; set; }
            public string Text { get; set; }
            public string Base64 { get; set; }
        }

        private class ClipboardDataForTestItem
        {
            public string MimeType { get; set; }
            public string Text { get; set; }
            public string Base64 { get; set; }
        }

        private void HandleSetClipboardDataForTest(ApiRequest request)
        {
            if (request.HttpMethod != HttpMethods.Post)
            {
                request.Failed("Clipboard data endpoint only supports POST.");
                return;
            }

            var requestData = request.RequiredPostObject<ClipboardDataForTestRequest>();
            var clipboardItems = NormalizeClipboardDataForTestItems(requestData);
            if (clipboardItems.Count == 0)
            {
                request.Failed("No clipboard data was provided.");
                return;
            }

            Exception setClipboardException = null;
            Program.MainContext.Send(
                _ =>
                {
                    try
                    {
                        SetClipboardDataForTest(clipboardItems);
                    }
                    catch (Exception e)
                    {
                        setClipboardException = e;
                    }
                },
                null
            );

            if (setClipboardException != null)
            {
                request.Failed("Failed to set clipboard data: " + setClipboardException.Message);
                return;
            }

            request.PostSucceeded();
        }

        private static List<ClipboardDataForTestItem> NormalizeClipboardDataForTestItems(
            ClipboardDataForTestRequest requestData
        )
        {
            var result = requestData?.Items ?? new List<ClipboardDataForTestItem>();
            if (result.Count > 0)
            {
                return result;
            }

            if (
                requestData != null
                && (
                    !string.IsNullOrWhiteSpace(requestData.MimeType)
                    || requestData.Text != null
                    || !string.IsNullOrWhiteSpace(requestData.Base64)
                )
            )
            {
                result.Add(
                    new ClipboardDataForTestItem
                    {
                        MimeType = requestData.MimeType,
                        Text = requestData.Text,
                        Base64 = requestData.Base64,
                    }
                );
            }

            return result;
        }

        private static void SetClipboardDataForTest(
            IReadOnlyCollection<ClipboardDataForTestItem> clipboardItems
        )
        {
            var dataObject = new DataObject();
            var imagesToDispose = new List<Image>();
            var hasAnyData = false;
            try
            {
                foreach (var item in clipboardItems)
                {
                    var mimeType = item.MimeType;
                    if (string.IsNullOrWhiteSpace(mimeType))
                    {
                        if (item.Text != null)
                        {
                            mimeType = "text/plain";
                        }
                        else
                        {
                            throw new ApplicationException("Clipboard item is missing a mimeType.");
                        }
                    }

                    mimeType = mimeType.Trim();

                    if (mimeType.StartsWith("text/", StringComparison.OrdinalIgnoreCase))
                    {
                        var text = item.Text ?? string.Empty;
                        dataObject.SetData(mimeType, text);
                        dataObject.SetText(text, TextDataFormat.UnicodeText);
                        hasAnyData = true;
                        continue;
                    }

                    if (!string.IsNullOrWhiteSpace(item.Base64))
                    {
                        var bytes = Convert.FromBase64String(item.Base64);
                        dataObject.SetData(mimeType, bytes);
                        hasAnyData = true;

                        if (
                            mimeType.Equals("image/png", StringComparison.OrdinalIgnoreCase)
                            || mimeType.Equals("image/jpeg", StringComparison.OrdinalIgnoreCase)
                            || mimeType.Equals("image/jpg", StringComparison.OrdinalIgnoreCase)
                        )
                        {
                            using (var imageStream = new MemoryStream(bytes))
                            using (var decodedImage = Image.FromStream(imageStream))
                            {
                                var bitmap = new Bitmap(decodedImage);
                                imagesToDispose.Add(bitmap);
                                dataObject.SetImage(bitmap);
                            }
                        }

                        continue;
                    }

                    if (item.Text != null)
                    {
                        dataObject.SetData(mimeType, item.Text);
                        hasAnyData = true;
                        continue;
                    }

                    throw new ApplicationException(
                        "Clipboard item must provide either text or base64 data."
                    );
                }

                if (!hasAnyData)
                {
                    throw new ApplicationException("No clipboard data could be set.");
                }

                // This endpoint sets the Windows clipboard itself, whatever BloomClipboard would do.
#pragma warning disable RS0030
                Clipboard.SetDataObject(dataObject, true, 10, 50);
#pragma warning restore RS0030
            }
            finally
            {
                foreach (var image in imagesToDispose)
                {
                    image.Dispose();
                }
            }
        }

        private void HandleReloadCollection(ApiRequest request)
        {
            // Does nothing if there is no current dialog.
            ReactDialog.CloseAllReactDialogs();

            // On Linux, the main window doesn't close if we invoke ReloadProjectAction immediately here.
            // Waiting for Idle processing allows the underlying dialog to actually close before its parent
            // tries to close.  Without this slight delay on Linux, the user has to manually close the main
            // window before the program reopens and reloads the collection.
            Application.Idle += ReloadOnIdle;
            request.PostSucceeded();
        }

        private void ReloadOnIdle(object sender, EventArgs e)
        {
            Application.Idle -= ReloadOnIdle;
            ReloadProjectAction?.Invoke();
        }

        /// <summary>
        /// Handle showing the settings dialog, opening it on the page named by "tab". The links in
        /// the comic book templates' ReadMe files use this; subscription badges open the dialog in
        /// the browser directly.
        /// </summary>
        /// <remarks>
        /// This is here instead of CollectionSettingsApi because we have easier access to
        /// showing the dialog via the WorkspaceView object.
        /// </remarks>
        private void HandleShowSettingsDialog(ApiRequest request)
        {
            WorkspaceView.OpenSettingsDialog(request.Parameters["tab"]);
            request.PostSucceeded();
        }

        private void HandleLogEvent(ApiRequest request)
        {
            var message = request.RequiredPostString();
            Logger.WriteEvent(message);
            request.PostSucceeded();
        }

        /// <summary>
        /// Open the folder containing the specified file and select it.
        /// </summary>
        /// <param name="filePath"></param>
        private static void SelectFileInExplorer(string filePath)
        {
            try
            {
                ToPalaso.ProcessExtra.ShowFileInExplorerInFront(
                    filePath.Replace("/", Path.DirectorySeparatorChar.ToString())
                );
            }
            catch (System.Runtime.InteropServices.COMException e)
            {
                SIL.Reporting.ErrorReport.NotifyUserOfProblem(
                    e,
                    $"Bloom had a problem asking your operating system to show {filePath}. Sorry!"
                );
            }
            var folderName = Path.GetFileName(Path.GetDirectoryName(filePath));
            BringFolderToFrontInLinux(folderName);
        }

        /// <summary>
        /// Make sure the specified folder (typically one we just opened an explorer on)
        /// is brought to the front in Linux (BL-673). This is automatic in Windows.
        /// </summary>
        /// <param name="folderName"></param>
        public static void BringFolderToFrontInLinux(string folderName)
        {
            if (Platform.IsLinux)
            {
                // allow the external process to execute
                Thread.Sleep(100);

                // if the system has wmctrl installed, use it to bring the folder to the front
                // This process is not affected by the current culture, so we don't need to adjust it.
                // We don't wait for this to finish, so we don't use the CommandLineRunner methods.
                Process.Start(
                    new ProcessStartInfo()
                    {
                        FileName = "wmctrl",
                        Arguments = "-a \"" + folderName + "\"",
                        UseShellExecute = false,
                        ErrorDialog = false, // do not show a message if not successful
                    }
                );
            }
        }

        private void RethinkPageAndReloadIt(ApiRequest request)
        {
            Model.SavePageAndReloadIt(request);
        }

        /// <summary>
        /// Returns json with property languages, an array of objects (one for each UI language Bloom knows about)
        /// each having label (what to show in a menu) and tag (the language code).
        /// Used in language select control in hint bubbles tab of text box properties dialog
        /// brought up from cog control in origami mode.
        /// </summary>
        /// <param name="request"></param>
        public void HandleUiLanguages(ApiRequest request)
        {
            lock (request)
            {
                var langs = new List<object>();
                foreach (var code in L10NSharp.LocalizationManager.GetAvailableLocalizedLanguages())
                {
                    // The hints the user writes in this dialog are stored in the book, so the
                    // pseudo-locale (a UI-testing device, not a language anyone writes in) has
                    // no business being offered here. See BL-16748.
                    if (code == LocalizationManager.PseudoLocalizationLanguageId)
                        continue;
                    var langItem = WorkspaceView.CreateLanguageItem(code);
                    langs.Add(new { label = langItem.MenuText, tag = code });
                }
                request.ReplyWithJson(JsonConvert.SerializeObject(new { languages = langs }));
            }
        }

        /// <summary>
        /// Returns a simple string with the current UI lanuage
        /// </summary>
        /// <param name="request"></param>
        public void HandleCurrentUiLanguage(ApiRequest request)
        {
            lock (request)
            {
                request.ReplyWithText(L10NSharp.LocalizationManager.UILanguageId);
            }
        }

        public void HandleBubbleLanguages(ApiRequest request)
        {
            lock (request)
            {
                var bubbleLangs = new List<string>();
                bubbleLangs.Add(LocalizationManager.UILanguageId);
                // CurrentSelection can be null when no book is selected, e.g. when an off-screen
                // editable page (external/process-book) loads and requests bubble languages while
                // the book it is processing is not the selected book. Fall back to just the major
                // languages in that case rather than crashing.
                var currentBook = _bookSelection.CurrentSelection;
                if (currentBook?.BookData != null)
                {
                    bubbleLangs.Add(currentBook.BookData.MetadataLanguage1Tag);
                    if (currentBook.Language2Tag != null)
                        bubbleLangs.Add(currentBook.Language2Tag);
                    if (currentBook.Language3Tag != null)
                        bubbleLangs.Add(currentBook.Language3Tag);
                }
                bubbleLangs.AddRange(new[] { "en", "fr", "sp", "ko", "zh-Hans" });
                // If we don't have a hint in the UI language or any major language, it's still
                // possible the page was made just for this langauge and has a hint in that language.
                // Not sure whether this should be before or after the list above.
                // Definitely wants to be after UILangage, otherwise we get the surprising result
                // that in a French collection these hints stay French even when all the rest of the
                // UI changes to English.
                if (currentBook?.BookData?.Language1 != null)
                    bubbleLangs.Add(currentBook.BookData.Language1.Tag);
                // if it isn't available in any of those we'll arbitrarily take the first one.
                request.ReplyWithJson(JsonConvert.SerializeObject(new { langs = bubbleLangs }));
            }
        }

        public void HandleJavascriptError(ApiRequest request)
        {
            lock (lockJsError)
            {
                preliminaryJavascriptError = null; // got a real report.
            }
            lock (request)
            {
                ReportJavascriptError(request.RequiredPostJson());
                request.PostSucceeded();
            }
        }

        private static void ReportJavascriptError(string detailsJson)
        {
            string detailsMessage;
            string detailsStack;
            try
            {
                var details = DynamicJson.Parse(detailsJson);
                detailsMessage = details.message;
                detailsStack = details.stack;
            }
            catch (Exception e)
            {
                // Somehow a problem here seems to kill Bloom. So in desperation we catch everything.
                detailsMessage = "Javascript error reporting failed: " + e.Message;
                detailsStack = detailsJson;
            }

            var ex = new ApplicationException(detailsMessage + Environment.NewLine + detailsStack);
            // For now unimportant JS errors are still quite common, sadly. Per BL-4301, we don't want
            // more than a toast, even for developers.
            // It would seem logical that we should consider Browser.SuppressJavaScriptErrors here,
            // but somehow none are being reported while making an epub preview, which was its main
            // purpose. So I'm leaving that out until we know we need it.
            NonFatalProblem.Report(
                ModalIf.None,
                PassiveIf.Alpha,
                "A JavaScript error occurred",
                detailsMessage,
                ex
            );
        }

        object lockJsError = new object();
        private string preliminaryJavascriptError;
        private Timer jsErrorTimer;

        // This api receives javascript errors with stack dumps that have not been converted to source.
        // Javascript code will then attempt to convert them and report using HandleJavascriptError.
        // In case that fails, after 200ms we will make the report using the unconverted stack.
        public void HandlePreliminaryJavascriptError(ApiRequest request)
        {
            lock (request)
            {
                lock (lockJsError)
                {
                    if (preliminaryJavascriptError != null)
                    {
                        // If we get more than one of these without a real report, the first is most likely to be useful, I think.
                        // This also avoids ever having more than one timer running.
                        request.PostSucceeded();
                        return;
                    }
                    preliminaryJavascriptError = request.RequiredPostJson();
                }

                var form = Application.OpenForms.Cast<Form>().LastOrDefault();
                // If we don't have an active Bloom form, discard this report and clear it,
                // so that future preliminary reports are not blocked indefinitely.
                // This is likely to happen when we are reloading the collection.
                if (form == null || form.IsDisposed)
                {
                    lock (lockJsError)
                    {
                        preliminaryJavascriptError = null;
                    }
                    request.PostSucceeded();
                    return;
                }

                form.BeginInvoke(
                    (Action)(
                        () =>
                        {
                            // Arrange to report the error if we don't get a better report of it in 200ms.
                            jsErrorTimer?.Stop(); // probably redundant
                            jsErrorTimer?.Dispose(); // left over from previous report that had follow-up?
                            jsErrorTimer = new Timer { Interval = 200 };
                            jsErrorTimer.Tick += (sender, args) =>
                            {
                                jsErrorTimer.Stop(); // probably redundant?
                                // not well documented but found some evidence this is OK inside event handler.
                                jsErrorTimer.Dispose();
                                jsErrorTimer = null;

                                dynamic temp;
                                lock (lockJsError)
                                {
                                    temp = preliminaryJavascriptError;
                                    preliminaryJavascriptError = null;
                                }

                                if (temp != null)
                                {
                                    ReportJavascriptError(temp);
                                }
                            };
                            jsErrorTimer.Start();
                        }
                    )
                );
                request.PostSucceeded();
            }
        }
    }
}
