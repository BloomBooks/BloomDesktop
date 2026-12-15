using System;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.MiscUI;
using Bloom.SubscriptionAndFeatures;
using Bloom.Utils;
using SIL.IO;
using SIL.Progress;

namespace Bloom.web.controllers
{
    /// <summary>
    /// A collection of endpoints that exist ONLY to support end-to-end / visual-regression
    /// testing (see src/BloomVisualRegressionTests). They deliberately let a test do things that
    /// no real user should be able to do, so they are registered ONLY when Bloom is launched in
    /// e2e test mode (the --e2e flag; see Program.RunningE2eTests and ProjectContext). A normal run
    /// never exposes them, in any build configuration. (These used to be compiled into DEBUG builds
    /// only, but CI runs the e2e suite against Release builds, so the guard is now at runtime.)
    /// </summary>
    public class E2eTestingApi
    {
        public const string kApiUrlPart = "e2e/";

        private readonly CollectionSettings _collectionSettings;
        private readonly BookSelection _bookSelection;
        private readonly PublishApi _publishApi;
        private readonly CollectionModel _collectionModel;
        private readonly PageTemplatesApi _pageTemplatesApi;
        private readonly SourceCollectionsList _sourceCollectionsList;
        private readonly EditingModel _editingModel;
        private readonly AccountApi _accountApi;

        public E2eTestingApi(
            CollectionSettings collectionSettings,
            BookSelection bookSelection,
            PublishApi publishApi,
            CollectionModel collectionModel,
            PageTemplatesApi pageTemplatesApi,
            SourceCollectionsList sourceCollectionsList,
            EditingModel editingModel,
            AccountApi accountApi
        )
        {
            _collectionSettings = collectionSettings;
            _bookSelection = bookSelection;
            _publishApi = publishApi;
            _collectionModel = collectionModel;
            _pageTemplatesApi = pageTemplatesApi;
            _sourceCollectionsList = sourceCollectionsList;
            _editingModel = editingModel;
            _accountApi = accountApi;
        }

        /// <summary>
        /// Register the test-only endpoints. Called from ProjectContext only in e2e test mode.
        /// </summary>
        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            // POST body is a branding name/descriptor, e.g. "Default", "Local-Community",
            // or an enterprise descriptor like "UEEP[Uzbek]". In production, branding flows
            // from the (checksum-validated) subscription code and cannot be set directly; this
            // endpoint lets tests force a branding so they can screenshot each one.
            // Must run on the UI thread because bringing the book up to date shows a dialog.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "setBranding",
                HandleSetBranding,
                true
            );

            // POST body is an appearance theme name, e.g. "default", "edge-to-edge" (see the
            // files in src/content/appearanceThemes). Lets tests screenshot each theme. Must run
            // on the UI thread because bringing the book up to date shows a dialog.
            apiHandler.RegisterEndpointHandler(kApiUrlPart + "setTheme", HandleSetTheme, true);

            // POST (no body needed). Stages the currently selected book as a BloomPUB exactly as
            // the Publish:BloomPub preview does, and replies with the localhost URL of the staged
            // book's .htm file. A test then loads that URL in bloom-player to screenshot how the
            // book looks in the player (which can differ from the edit/preview rendering even when
            // the source book is identical, because it renders the staged output). The test must
            // first put Bloom into the publish tab (POST workspace/selectTab {tab:"publish"}).
            // handleOnUiThread is false to match the production publish/bloompub/updatePreview
            // endpoint: staging must NOT run on the UI thread because its page checks drive an
            // off-thread OffScreenBrowser and would otherwise risk a UI-thread deadlock.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "makeBloomPubPreview",
                HandleMakeBloomPubPreview,
                false
            );

            // GET returns true once the editable collection is loaded and its books are
            // enumerable. Switching to the collection tab reloads its webview, and during that
            // window the collection list is momentarily unavailable; selecting a book then throws
            // (NullReferenceException -> 503) and pops an error box. A test that switches back to
            // the collection tab (e.g. to select the next book) polls this first so it selects
            // only once the collection is ready. Read-only; safe to call off the UI thread.
            apiHandler.RegisterBooleanEndpointHandler(
                kApiUrlPart + "isCollectionReady",
                request => IsCollectionReady(),
                null, // read only
                false // does not need the UI thread
            );

            // GET returns true once the Edit tab has finished loading the page it shows and is
            // editing it. While the Edit tab is still navigating to a page, it silently ignores any
            // command that begins with saving the page (duplicate, delete, jump to another page),
            // and a test that sends one in that window sees nothing happen. There is no signal in
            // the UI for this, so a test polls this before such a command. Read-only.
            apiHandler.RegisterBooleanEndpointHandler(
                kApiUrlPart + "isEditingPage",
                request => _editingModel.StateMachine.Editing,
                null, // read only
                false // does not need the UI thread
            );

            // GET returns true while the page layout update is running on the book in the Edit
            // tab, or is due to start (EditingModel.IsPageLayoutUpdateUnderwayOrDue). In a book
            // from an older Bloom, the Edit tab shows a page as usual, and only then runs the
            // update, which empties the editor and refuses page clicks, so a test that acts on the
            // page in between loses its action. Needs the UI thread, which is the one that changes
            // the book this reads. Read-only.
            apiHandler.RegisterBooleanEndpointHandler(
                kApiUrlPart + "isPageLayoutUpdateUnderwayOrDue",
                request => _editingModel.IsPageLayoutUpdateUnderwayOrDue,
                null, // read only
                true
            );

            // GET ?text=... returns true once the content the browser last sent for the page being
            // edited (its snapshot; see PageSnapshot) contains that text. Every save takes the page
            // from that snapshot, which the browser sends a moment after typing settles, so a test
            // that types and then leaves the page waits on this rather than on a fixed delay: it
            // stands for the moment a person takes before moving on. Read-only.
            apiHandler.RegisterBooleanEndpointHandler(
                kApiUrlPart + "pageSnapshotIncludes",
                request =>
                    _editingModel
                        .GetCurrentPageSnapshotForTests()
                        ?.Contains(request.RequiredParam("text"), StringComparison.Ordinal)
                    ?? false,
                null, // read only
                false // does not need the UI thread
            );

            // GET returns the selected book's pages as JSON: id, caption, and whether the page is
            // front or back matter. A test needs page ids to navigate (editView/jumpToPage takes
            // one), and the page-list thumbnails do not expose which pages are xmatter, so without
            // this a test has to guess from thumbnail markup.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "pages",
                HandleGetPages,
                false // does not need the UI thread
            );

            // GET returns the pages the Add Page dialog would offer for the selected book: the
            // path of its template book, and the id and label of each template page. A test needs
            // these to call the production "addPage" endpoint, and the dialog itself reads them
            // out of the template book's HTML, so there is no other way to ask for them.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "templatePages",
                HandleGetTemplatePages,
                false // does not need the UI thread
            );

            // GET returns the URL of the workspace root document Bloom drives, or an empty string
            // before that browser exists. A run has more than one document carrying the workspace
            // root's markup, so the top bar's test id alone does not identify the right one, and a
            // test that attaches to the wrong one is silently broken: its own typing and clicking
            // work, while every page Bloom loads goes somewhere it cannot see. Compare on the file
            // name, which is unique per document; the rest of the URL is escaped differently by
            // Bloom and by the debugging protocol. Needs the UI thread to read the browser.
            apiHandler.RegisterEndpointHandler(kApiUrlPart + "shellUrl", HandleGetShellUrl, true);

            // GET returns what the Edit tab is doing, as
            // {state, pageId, visible, pageLoadAnnouncements}. A test must not ask that tab to
            // change pages while it is still loading one, and a page announces itself more than
            // once, so the Editing state can show before the page has finished arriving. The DOM
            // cannot tell a test any of this, because the frame still holds the page from before
            // the tab switch, so the count of announcements is how a test knows the last one has
            // been and gone. Off
            // the UI thread on purpose: this reads three fields, and a test asks for them exactly
            // when the UI thread is busy.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "editState",
                HandleGetEditState,
                false // does not need the UI thread
            );

            // POST {"email": ...}: which Bloom Library login state Bloom should REPORT. A test
            // needs this because the real login lives in machine-wide settings shared with the
            // developer's own Bloom: signing out for real would sign the developer out, and
            // signing in needs an external browser and real credentials. Only the report changes,
            // so a test can check that the upload screen offers Upload only to a signed-in user;
            // an actual upload still needs a real login. It runs off the UI thread like the rest
            // of the login state's plumbing (see AccountApi's own broadcasts).
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "loginState",
                HandleSetLoginState,
                false // does not need the UI thread
            );

            // There is deliberately no endpoint here for setting the collection's subscription
            // tier. Several parts of Bloom keep the Subscription object they were handed at
            // startup (FeatureStatusApi is one), so a tier replaced later is invisible to them,
            // and a test that set it that way would still find tier-gated features hidden. A test
            // that needs a tier launches the collection with a real subscription code in its
            // .bloomCollection instead; see kEnterpriseSubscriptionCode in BloomE2E.

            // POST body is the full path of a file or folder, and it makes the NEXT file or folder
            // chooser Bloom would open answer with that path instead of showing a native dialog,
            // which hangs a run (see AUTOMATION-DEBT.md, "Native OS dialogs hang automation").
            // Every one of Bloom's choosers goes through BloomOpenFileDialog or
            // BloomFolderChooser, and both consume the same armed path, so this covers choosing a
            // video, an image file, a spreadsheet, a reader file or a folder alike. The Save As
            // dialog of MiscUtils.GetOutputFilePathOutsideCollectionFolder (a Bloom Pack, a PDF,
            // an ePUB, a BloomPUB) takes it too. Arming the
            // answer rather than short-circuiting the feature means the test still drives the real
            // UI and Bloom still runs all of its post-dialog code: for a video, the copy into the
            // book folder, the ffmpeg re-encode, the progress dialog and the update of the video
            // container. Off the UI thread: it only stores a string.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "nextFileToChoose",
                HandleSetNextFileToChoose,
                false // does not need the UI thread
            );

            // POST true (JSON) makes ProcessExtra.SafeStartInFront and ShowFileInExplorerInFront
            // record what they were asked to open (a log in the program that opens .txt files, a
            // Bloom Pack in File Explorer) instead of opening another program's window, which a
            // test cannot see and which takes the foreground; POST false opens them again as
            // usual. Either drops what was recorded. GET replies with the calls recorded since
            // recording was turned on or since the last GET, and clears them, as JSON:
            // [{kind, target}], kind being "start" or "showInExplorer". Off the UI thread: it only
            // reads or replaces a list.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "recordProgramStarts",
                HandleRecordProgramStarts,
                false // does not need the UI thread
            );

            // GET e2e/clipboard: what Bloom's clipboard holds. POST: replace it. Under --e2e,
            // BloomClipboard and the page's utils/bloomClipboard.ts use an in-memory clipboard
            // instead of the Windows one, so this is how a test copies something for Bloom to
            // paste, and how it sees what a copy in Bloom produced. Off the UI thread: it only
            // reads or stores an object.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "clipboard",
                HandleClipboard,
                false // does not need the UI thread
            );

            // POST body is the name of a FakeUpdateScenario ("upToDate", "updateAvailable",
            // "cannotConnect", "downloadFails"). From then on the update code asks that fake
            // update server, just as when Bloom starts with BLOOM_E2E_FAKE_UPDATES set to it, so a
            // test can change what the network does while Bloom runs: going back online after a
            // check that could not connect, for example. Off the UI thread: it only sets a
            // variable.
            apiHandler.RegisterEndpointHandler(
                kApiUrlPart + "fakeUpdates",
                HandleSetFakeUpdates,
                false // does not need the UI thread
            );
        }

        /// <summary>
        /// POST e2e/fakeUpdates (see the registration above). ApplicationUpdateSupport.UpdateSource
        /// reads the variable at every check, so the new scenario holds from the next check on. A
        /// name that is not a scenario fails the request rather than reaching the real server.
        /// </summary>
        private void HandleSetFakeUpdates(ApiRequest request)
        {
            var scenario = request.RequiredPostString();
            FakeUpdateSource.FromName(scenario); // throws for a name that is not a scenario
            Environment.SetEnvironmentVariable(
                ApplicationUpdateSupport.kFakeUpdatesVariable,
                scenario
            );
            request.PostSucceeded();
        }

        /// <summary>
        /// GET or POST e2e/clipboard (see the registration above). The JSON has the fields text,
        /// html, picturePath and files, each of them null when the clipboard does not hold that
        /// form; a POST replaces all of them.
        /// </summary>
        private void HandleClipboard(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Post)
            {
                BloomClipboard.SetE2eContents(
                    request.RequiredPostObject<BloomClipboard.E2eContents>()
                );
                request.PostSucceeded();
                return;
            }
            var contents = BloomClipboard.GetE2eContents();
            request.ReplyWithJson(
                new
                {
                    text = contents.Text,
                    html = contents.Html,
                    picturePath = contents.PicturePath,
                    files = contents.Files,
                }
            );
        }

        /// <summary>
        /// GET or POST e2e/recordProgramStarts (see the registration above).
        /// </summary>
        private void HandleRecordProgramStarts(ApiRequest request)
        {
            if (request.HttpMethod == HttpMethods.Post)
            {
                ToPalaso.ProcessExtra.SetRecordingStartsInE2eTests(
                    request.RequiredPostBooleanAsJson()
                );
                request.PostSucceeded();
                return;
            }
            request.ReplyWithJson(
                ToPalaso
                    .ProcessExtra.TakeRecordedStartsInE2eTests()
                    .Select(s => new { kind = s.Kind, target = s.Target })
                    .ToArray()
            );
        }

        /// <summary>
        /// POST e2e/nextFileToChoose: answer the next file or folder chooser with this path rather
        /// than opening a dialog (see the registration above).
        /// </summary>
        private void HandleSetNextFileToChoose(ApiRequest request)
        {
            MiscUI.BloomOpenFileDialog.SetNextPathToChooseInE2eTests(request.RequiredPostString());
            request.PostSucceeded();
        }

        /// <summary>
        /// Reply with what the Edit tab is doing (see the registration above). Before the first
        /// book is selected there is no EditingModel, which reads as NoPage.
        /// </summary>
        private void HandleGetEditState(ApiRequest request)
        {
            var model = Bloom.Edit.EditingModel.ModelForE2eTests;
            // The UI thread can change these fields between one read and the next, so keep
            // pageLoadAnnouncements last. A count read after the state can only be the same or
            // higher, which makes a test see the count still rising and wait again. Read first, it
            // could pair a stale count with a settled state, and a test would stop waiting too
            // soon.
            request.ReplyWithJson(
                new
                {
                    state = (model?.EditTabState ?? State.NoPage).ToString(),
                    pageId = model?.EditTabStatePageId ?? "",
                    visible = model?.Visible ?? false,
                    pageLoadAnnouncements = model?.PageLoadAnnouncements ?? 0,
                }
            );
        }

        /// <summary>
        /// Reply with the URL of the workspace root document Bloom drives (see the registration
        /// above), or an empty string if the main browser is not up yet.
        /// </summary>
        private void HandleGetShellUrl(ApiRequest request)
        {
            request.ReplyWithText(Workspace.WorkspaceView.MainBrowserForE2eTests?.Url ?? "");
        }

        /// <summary>
        /// What POST e2e/loginState takes: the email to report as signed in, the empty string to
        /// report as signed out, or null (an absent member) to stop pretending altogether and
        /// report the real login again. The three have to be distinguishable, so this is JSON
        /// rather than a bare string, in which "signed out" and "no pretense" would both be empty.
        /// </summary>
        private class E2eLoginState
        {
            public string Email { get; set; }
        }

        /// <summary>
        /// POST e2e/loginState: report a pretended Bloom Library login state instead of the real
        /// one. See AccountApi.SetLoginStateForE2eTests.
        /// </summary>
        private void HandleSetLoginState(ApiRequest request)
        {
            _accountApi.SetLoginStateForE2eTests(request.RequiredPostObject<E2eLoginState>().Email);
            request.PostSucceeded();
        }

        /// <summary>
        /// True once Bloom's startup book selection is done and the editable collection is loaded
        /// with its book list available. Mirrors what selecting a book needs (see
        /// CollectionApi.GetCollectionOfRequest), so a test can wait for this before selecting.
        /// Any exception means "not ready yet", so we swallow it.
        /// An EMPTY collection is ready: a test that creates its own collection starts with no
        /// books and then makes one, so "has at least one book" would never come true for it.
        /// </summary>
        private bool IsCollectionReady()
        {
            try
            {
                // At startup Bloom clears the selection and then restores the last-selected book,
                // after the collection is listed. A book the test selects before that is lost.
                if (!StartupScreenManager.StartupMilestoneHasBeenReached("startupBookSelected"))
                    return false;
                var editable = _collectionModel.TheOneEditableCollection;
                if (editable == null)
                    return false;
                // Enumerate the list rather than merely asking for it: that is the part that
                // throws while the collection is still loading, which is what we are waiting out.
                editable.GetBookInfos().ToList();
                return true;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Reply with the pages of the selected book, in order. `isContentPage` is false for the
        /// front and back matter, which a test normally wants to skip over.
        /// </summary>
        private void HandleGetPages(ApiRequest request)
        {
            var book = _bookSelection.CurrentSelection;
            if (book == null)
            {
                request.ReplyWithJson(new object[0]);
                return;
            }
            var pages = book.GetPages()
                .Select(page => new
                {
                    id = page.Id,
                    caption = page.Caption,
                    isContentPage = !page.IsXMatter,
                })
                .ToArray();
            request.ReplyWithJson(pages);
        }

        /// <summary>
        /// Reply with the template pages the Add Page dialog would offer the selected book, in the
        /// dialog's order: the book's own template first, then every other template book that has a
        /// "template" folder (Basic Book and the rest). Each page carries the path and title of the
        /// template book that holds it. A book made from a template starts with no content page,
        /// because every page of a template is a template page, so a test that needs one adds it.
        /// A template that is not on this machine is simply absent from the list.
        /// </summary>
        private void HandleGetTemplatePages(ApiRequest request)
        {
            var book = _bookSelection.CurrentSelection;
            if (book == null)
            {
                request.ReplyWithJson(new object[0]);
                return;
            }
            var pages = _pageTemplatesApi
                .GetTemplateBookPathsForAddPage()
                .Where(RobustFile.Exists)
                .Select(path => _sourceCollectionsList.FindAndCreateTemplateBookByFullPath(path))
                .Where(templateBook => templateBook != null)
                .SelectMany(templateBook =>
                {
                    var templateBookPath = templateBook.GetPathHtmlFile().Replace('\\', '/');
                    var templateBookTitle = templateBook.Title;
                    return templateBook
                        .GetTemplatePagesIdDictionary()
                        .Select(pair => new
                        {
                            id = pair.Key,
                            label = pair.Value.Caption,
                            templateBookPath,
                            templateBookTitle,
                        });
                })
                .ToArray();
            request.ReplyWithJson(pages);
        }

        /// <summary>
        /// Stage the currently selected book as a BloomPUB and reply with the localhost URL of the
        /// staged .htm file, which a test can load in bloom-player.
        /// </summary>
        private void HandleMakeBloomPubPreview(ApiRequest request)
        {
            var book = _bookSelection.CurrentSelection;
            // Fail Fast: a test should only call this once a book is selected. If none is, letting
            // it throw tells us the test is out of order rather than silently returning nothing.
            var stagedUrl = _publishApi.StageBookForBloomPubPreviewForTest(book);
            request.ReplyWithText(stagedUrl);
        }

        /// <summary>
        /// Set the currently selected book's appearance theme to the one named in the POST body,
        /// then make it up to date so its appearance.css is regenerated for that theme.
        /// </summary>
        private void HandleSetTheme(ApiRequest request)
        {
            var theme = request.RequiredPostString();
            var book = _bookSelection.CurrentSelection;
            if (book != null)
            {
                // Mirror what the book settings dialog does when the user picks a theme: set the
                // theme, let the book react (SettingsUpdated regenerates appearance.css from the
                // selected theme), then bring it fully up to date so the change is saved and the
                // preview refreshes.
                book.BookInfo.AppearanceSettings.CssThemeName = theme;
                book.SettingsUpdated();
                book.BringBookUpToDate(new NullProgress());
            }

            request.PostSucceeded();
        }

        /// <summary>
        /// Force the collection to the branding named in the POST body, then make the currently
        /// selected book (if any) up to date so it picks up that branding's files and appearance.
        /// </summary>
        private void HandleSetBranding(ApiRequest request)
        {
            var branding = request.RequiredPostString();
            _collectionSettings.Subscription = MakeSubscriptionForBranding(branding);

            // Bringing the book up to date is what actually copies the branding files into the
            // book folder (BookStorage.LoadCurrentBrandingFilesIntoBookFolder), updates its DOM,
            // saves it, and raises a refresh event for the preview. We update the selected book
            // in place rather than going through CollectionModel.BringBookUpToDate(), which
            // deselects and reselects the book: during that window CurrentBook is null, and an
            // in-flight book-preview image request would throw in
            // BloomServer.ProcessImageFileRequest. There is nothing to update if no book is selected.
            var book = _bookSelection.CurrentSelection;
            if (book != null)
                book.BringBookUpToDate(new NullProgress());

            request.PostSucceeded();
        }

        /// <summary>
        /// Build a Subscription that yields the requested branding, without needing a real
        /// (checksum-validated, unexpired) subscription code. The branding name is used as the
        /// subscription descriptor, from which Bloom derives the branding key; the tier is
        /// inferred from the descriptor the same way Subscription.CalculateTier does.
        /// </summary>
        private static Subscription MakeSubscriptionForBranding(string branding)
        {
            // The empty/"Default" branding is exactly what you get with no subscription at all.
            if (string.IsNullOrWhiteSpace(branding) || branding == "Default")
                return new Subscription("");

            // The Local-Community branding's template contains a "{personalization}" token (the
            // local community's name), which Bloom fills from the part of the descriptor before
            // "-LC" (see Subscription.Personalization). A bare "Local-Community" descriptor has no
            // such part, so it would make BookData.MergeInPersonalization throw. Give the friendly
            // name a descriptor that carries a stable placeholder personalization. Callers that
            // want a specific personalization can instead pass a descriptor like "Acme-LC".
            if (branding == "Local-Community" || branding == "Local Community")
                branding = "Sample-LC";

            var lower = branding.ToLowerInvariant();
            SubscriptionTier tier;
            if (lower.EndsWith("-lc", StringComparison.Ordinal))
                tier = SubscriptionTier.LocalCommunity;
            else if (lower.EndsWith("-pro", StringComparison.Ordinal))
                tier = SubscriptionTier.Pro;
            else
                tier = SubscriptionTier.Enterprise;

            return Subscription.ForUnitTestWithOverrideTierOrDescriptor(tier, branding);
        }
    }
}
