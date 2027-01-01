//#define MEMORYCHECK
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.ErrorReporter;
using Bloom.FontProcessing;
using Bloom.MiscUI;
using Bloom.SafeXml;
using Bloom.ToPalaso.Experimental;
using Bloom.Utils;
using Bloom.web;
using Bloom.web.controllers;
using L10NSharp;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.Code;
using SIL.IO;
using SIL.Progress;
using SIL.Reporting;
using SIL.Windows.Forms.ClearShare;
using SIL.Windows.Forms.ImageToolbox;
using SIL.Windows.Forms.Miscellaneous;

namespace Bloom.Edit
{
    public class EditingModel : IDisposable
    {
        private readonly BookSelection _bookSelection;
        private readonly PageSelection _pageSelection;
        private readonly CollectionSettings _collectionSettings;
        private readonly ITemplateFinder _sourceCollectionsList;
        private bool _havePageToSave;

        // Set by ReloadCurrentBookDiscardingEdits when an external tool has overwritten the current
        // book on disk while the Edit tab is live. It tells the leaving-Edit-tab logic in
        // OnTabAboutToChange to reload the book from disk instead of saving, so the user's unsaved
        // page is discarded in favor of the new on-disk content rather than clobbering it.
        private bool _reloadFromDiskOnLeavingEditTab;

        /// <summary>
        /// What the browser last told us the edited page contains; see PageSnapshot.
        /// </summary>
        private readonly PageSnapshot _pageSnapshot = new PageSnapshot();

        /// <summary>
        /// What the browser last sent for the page being edited, or null if it has sent nothing for
        /// this load of it. Only for the e2e suite's e2e/pageSnapshotIncludes hook.
        /// </summary>
        internal string GetCurrentPageSnapshotForTests()
        {
            return _pageSnapshot.GetFor(_pageSelection?.CurrentSelection?.Id);
        }

        public bool Visible;

        // A page a JumpToPage call asked for while the Edit tab was not showing. OnBecomeVisible
        // displays this page instead of the one it would otherwise choose. See JumpToPage.
        private string _pageIdToShowWhenVisible;
        private Book.Book _currentlyDisplayedBook;
        private Book.Book _bookForToolboxContent;
        private EditingView _view;
        private List<ContentLanguage> _contentLanguages;
        private IPage _previouslySelectedPage;
        private BloomServer _server;
        private readonly BloomWebSocketServer _webSocketServer;

        // This event fires after the EditingModel has finished responding to a PageSelection change.
        internal event EventHandler PageSelectModelChangesComplete;

        // Perhaps a bit hack-ish, but this causes a full save to be done when our datadiv has been modified
        // but it's not obvious from the dataset changes. If we make new 'data-derived' divs someday, changing them
        // must set this flag to ensure the information gets saved properly.
        private bool _pageHasUnsavedDataDerivedChange;

        readonly List<string> _activeStandardListeners = new List<string>();

        internal const string PageScalingDivId = "page-scaling-container";

        /// <summary>
        /// Currently this is only valid in EditingView, since it depends on the Javascript code being
        /// configured to send appropriate messages to the editView/setIsSelectionRange API.
        /// </summary>
        public static bool IsTextSelected;

        // these 2 are used as part of automatically re-rerendering a page when a developer changes something in the supporting files
        private FileSystemWatcher _developerFileWatcher;
        private DateTime _lastTimeWeReloadedBecauseOfDeveloperChange;

        //public event EventHandler UpdatePageList;

        public delegate EditingModel Factory(); //autofac uses this

        private EditingStateMachine _stateMachine;

        public EditingStateMachine StateMachine => _stateMachine;

        public EditingModel(
            BookSelection bookSelection,
            PageSelection pageSelection,
            TemplateInsertionCommand templateInsertionCommand,
            PageListChangedEvent pageListChangedEvent,
            RelocatePageEvent relocatePageEvent,
            BookRefreshEvent bookRefreshEvent,
            PageRefreshEvent pageRefreshEvent,
            SelectedTabChangedEvent selectedTabChangedEvent,
            SelectedTabAboutToChangeEvent selectedTabAboutToChangeEvent,
            CollectionClosing collectionClosingEvent,
            LocalizationChangedEvent localizationChangedEvent,
            CollectionSettings collectionSettings,
            BloomServer server,
            BloomWebSocketServer webSocketServer,
            ITemplateFinder sourceCollectionsList
        )
        {
            _bookSelection = bookSelection;
            _pageSelection = pageSelection;
            _collectionSettings = collectionSettings;
            _server = server;
            _webSocketServer = webSocketServer;
            _sourceCollectionsList = sourceCollectionsList;
            _stateMachine = new EditingStateMachine(
                // navigate,
                (string pageId) =>
                {
                    StartNavigationToEditPage(CurrentBook.GetPage(pageId));
                },
                // updateBookWithPageContent
                (string pageId, string pageContent) =>
                    UpdateBookDomFromBrowserPageContent(pageContent),
                // saveBook
                () => SaveBookToDisk(),
                // hidePage
                () =>
                {
                    if (_view != null)
                    {
                        _view.OnHideEditTab();
                    }
                },
                // canShowPage
                () => Visible,
                // showPageWhenVisible: OnBecomeVisible shows it, as it does for JumpToPage.
                (string pageId) => _pageIdToShowWhenVisible = pageId
            );

            // A run has one EditingModel, and E2eTestingApi has no way to be handed it: the
            // container builds that api before any book is selected. So hand it over here, the
            // same way WorkspaceView hands over its browser for e2e/shellUrl. This must come after
            // _stateMachine exists, because e2e/editState reads it off the UI thread.
            if (Program.RunningE2eTests)
                ModelForE2eTests = this;

            bookSelection.SelectionChanged += OnBookSelectionChanged;
            templateInsertionCommand.InsertPage += OnInsertPage;

            bookRefreshEvent.Subscribe(
                (book) =>
                {
                    if (book == CurrentBook)
                    {
                        OnBookSelectionChanged(null, null);
                    }
                }
            );
            pageRefreshEvent.Subscribe(
                (PageRefreshEvent.SaveBehavior behavior) =>
                {
                    switch (behavior)
                    {
                        case PageRefreshEvent.SaveBehavior.SaveBeforeRefresh:
                            SavePageAndReloadIt();
                            break;

                        case PageRefreshEvent.SaveBehavior.SaveBeforeRefreshFullSave:
                            SavePageAndReloadIt(true);
                            break;

                        case PageRefreshEvent.SaveBehavior.JustRedisplay:
                            RefreshDisplayOfCurrentPage();
                            break;
                    }
                }
            );

            selectedTabChangedEvent.Subscribe(OnTabChanged);
            selectedTabAboutToChangeEvent.Subscribe(OnTabAboutToChange);
            pageListChangedEvent.Subscribe(needFullUpdate => _view.UpdatePageList(needFullUpdate));
            relocatePageEvent.Subscribe(OnRelocatePage);
            collectionClosingEvent.Subscribe(windowsIsShuttingDown =>
            {
                if (Visible)
                {
                    SaveEverythingBeforeClosing(windowsIsShuttingDown);
                }
            });
            localizationChangedEvent.Subscribe(o =>
            {
                if (_view != null)
                {
                    _view.NextReloadChangesUiLanguage();
                }

                //this is visible was added for https://jira.sil.org/browse/BL-267, where the edit tab has never been
                //shown so the view has never been full constructed, so we're not in a good state to do a refresh
                if (Visible)
                {
                    MergeCurrentPageThenSave(
                        () =>
                        {
                            _view.UpdatePageList(false);
                            return _pageSelection.CurrentSelection.Id;
                        },
                        // Refreshing the thumbnails changes nothing in the book.
                        actionChangesTheBook: false
                    );
                }
            });
            _contentLanguages = new List<ContentLanguage>();

            if (Debugger.IsAttached)
            {
                StartWatchingDeveloperChanges();
            }
        }

        /// <summary>
        /// Called when the collection this model belongs to closes (its ProjectContext disposes the
        /// scope that made it). Takes back every hook the model put on objects that outlive it, such
        /// as the application-wide BookSelection: a model left subscribed after a reopen (a UI
        /// language change does one) would go on reacting to every book the user selects.
        /// </summary>
        public void Dispose()
        {
            _bookSelection.SelectionChanged -= OnBookSelectionChanged;

            if (_developerFileWatcher != null)
            {
                _developerFileWatcher.Dispose();
                _developerFileWatcher = null;
            }
        }

        /// <summary>
        /// Receives a string (which comes from the browser) that combines the body of the document of the page
        /// being edited with the CSS that defines the user-defined styles. It updates the current book DOM
        /// to match whatever the browser has.
        ///
        /// Null means the browser has sent nothing for this load of the page yet (see PageSnapshot),
        /// so there is nothing to merge. Whether a non-null page actually changes the book is decided
        /// by Book.UpdateDomFromEditedPage, after our own processing of it.
        /// </summary>
        public void UpdateBookDomFromBrowserPageContent(string pageContent)
        {
            if (pageContent != null)
            {
                var endHtml = pageContent.IndexOf("<SPLIT-DATA>", StringComparison.Ordinal);
                if (endHtml > 0)
                {
                    var pageHtml = pageContent.Substring(0, endHtml);
                    var userCssContent = pageContent.Substring(endHtml + "<SPLIT-DATA>".Length);
                    var docFromBrowser = GetCleanCurrentPageFromPageAndCss(
                        pageHtml,
                        userCssContent
                    );
                    UpdateBookDomFromBrowserPageContent(docFromBrowser);
                }
            }
        }

        /// <summary>
        /// Given the .bloom-page element of the editable page (the browser sends nothing else; we wrap
        /// it in a trivial body to make a document) and the CSS for any user-defined styles (from the
        /// editable page browser), this method creates a new SafeXmlDocument that contains the same state.
        /// The editor's chrome has already been stripped, in the browser, from the clone it
        /// gathered (see editorChromeCleanup.ts); the rest of the cleanup happens in
        /// HtmlDom.ProcessPageAfterEditing.
        /// </summary>
        internal static SafeXmlDocument GetCleanCurrentPageFromPageAndCss(
            string pageHtml,
            string userCssContent
        )
        {
            // If anything goes badly wrong here, we want to throw rather then just bringing up a dialog.
            // The process of saving the page content to the DOM should either succeed or throw, so that
            // we don't get stuck in an invalid state that locks up the UI.

            if (string.IsNullOrEmpty(pageHtml))
                throw new ApplicationException("Got an empty page while trying to save page");

            SafeXmlDocument dom;

            var htmlDoc = XmlHtmlConverter.CreateHtmlString(pageHtml);
            dom = XmlHtmlConverter.GetXmlDomFromHtml(htmlDoc, false);
            var bodyDom = dom.SelectSingleNode("//body");

            var browserDomPage = bodyDom.SelectSingleNode(
                "//body//div[contains(@class,'bloom-page')]"
            );
            if (browserDomPage == null)
                throw new ApplicationException(
                    "Got a null browserDomPage while trying to save page"
                ); //why? but I've seen it happen

            // We've seen pages get emptied out, and we don't know why. This is a safety check.
            // See BL-13078, BL-13120, BL-13123, and BL-13143 for examples.
            if (BookStorage.CheckForEmptyMarginBoxOnPage(browserDomPage as SafeXmlElement))
            {
                //We don't want to save the empty page.
                // This has been logged and reported to the user; we would prefer not to report it again, but we need the exception
                // handling inside the state machine to run so we can maintain a valid state, so we throw anyway.
                // Enhance: make that reporter not report again when we know we have already reported.
                throw new ApplicationException("Check for valid margin box failed");
            }

            SaveCustomizedCssRules(dom, userCssContent);
            return dom;
        }

        /// <summary>
        /// Given the combined "page &lt;SPLIT-DATA&gt; userCss" string that the editable-page bundle
        /// produces (see captureContentForExternalProcessing / getPageContentForSaveWhenReady in bloomEditing.ts),
        /// build the edited-page HtmlDom ready to hand to Book.SavePage / Book.UpdateDomFromEditedPage.
        /// This is the same parsing the live editor does in UpdateBookDomFromBrowserPageContent(string),
        /// factored out so the off-screen book processor (external/process-book) can reuse it without
        /// going through the live EditingModel/state machine.
        /// </summary>
        public static HtmlDom GetEditedPageDomFromBrowserContent(string pageContent)
        {
            if (pageContent == null)
                throw new ApplicationException("page content was null");
            var endHtml = pageContent.IndexOf("<SPLIT-DATA>", StringComparison.Ordinal);
            if (endHtml < 0)
                throw new ApplicationException(
                    "page content was missing the <SPLIT-DATA> delimiter"
                );
            var pageHtml = pageContent.Substring(0, endHtml);
            var userCssContent = pageContent.Substring(endHtml + "<SPLIT-DATA>".Length);
            return new HtmlDom(GetCleanCurrentPageFromPageAndCss(pageHtml, userCssContent));
        }

        private static void SaveCustomizedCssRules(SafeXmlDocument dom, string userCssContent)
        {
            // Yes, this wipes out everything else in the head. At this point, the only things
            // we need in _pageEditDom are the user defined style sheet and the bloom-page element in the body.
            dom.GetElementsByTagName("head")[0].InnerXml = HtmlDom.CreateUserModifiedStyles(
                userCssContent
            );
        }

        private Form _oldActiveForm;

        // One page, or all the pages of a game (_copiedGame). Null until something is copied.
        private List<SafeXmlElement> _copiedPageDivs;

        // For Copy Game: the game, as it was then. Null for Copy Page.
        private JObject _copiedGame;
        private string _bookPathFromCopyPage;

        internal BloomWebSocketServer EditModelSocketServer
        {
            get { return _webSocketServer; }
        }

        /// <summary>
        /// we need to guarantee that we save *before* any other tabs try to update, hence this "about to change" event
        /// </summary>
        /// <param name="details"></param>
        private void OnTabAboutToChange(TabChangedDetails details)
        {
            if (details.FromTab == Workspace.WorkspaceTab.edit)
            {
                // Leaving the tab means no page will load to run whatever was queued for the next
                // page load (see RunAfterNextPageLoad), and it was queued for the page we are
                // leaving, so it must not spring to life if the user comes back to that page later.
                _doAfterNextPageLoad = null;

                // When an external tool has overwritten the current book on disk (see
                // ReloadCurrentBookDiscardingEdits), we are leaving the Edit tab specifically to
                // discard the unsaved page. In that case reload from disk instead of saving, so the
                // editor's normal save-on-leave doesn't clobber what the external tool just wrote.
                var reloadFromDiskInsteadOfSaving = _reloadFromDiskOnLeavingEditTab;
                _reloadFromDiskOnLeavingEditTab = false;

                if (reloadFromDiskInsteadOfSaving)
                {
                    // Discard the page the user was editing; what the external process wrote wins.
                    ReloadCurrentBookFromDisk();
                    // Force OnBecomeVisible to re-display from the freshly-loaded book if the user
                    // returns to the Edit tab.
                    _currentlyDisplayedBook = null;
                }
                else
                {
                    // Tell the user, but change tabs anyway: a page that cannot be saved must not
                    // lock them into the Edit tab indefinitely (BL-16776). We report rather than
                    // letting this propagate so that we still finish on the same path a successful
                    // save takes, rather than stopping half way out of a tab we have left.
                    try
                    {
                        if (SaveCurrentPageAndBook())
                            ReportUnwrittenBookChanges();
                    }
                    catch (Exception e)
                    {
                        NonFatalProblem.Report(
                            ModalIf.All,
                            PassiveIf.All,
                            CouldNotSavePageMessage,
                            null,
                            e
                        );
                    }
                }

                // Show nothing in the editor. Either we saved, or we have told the user we could
                // not and are leaving anyway; keeping the page would only trap them here.
                _stateMachine.ToNoPageHavingSaved();

                // This bizarre behavior prevents BL-2313 and related problems.
                // For some reason I cannot discover, switching tabs when focus is in the Browser window
                // causes Bloom to get deactivated, which prevents various controls from working.
                // Moreover, it seems (BL-2329) that if the user types Alt-F4 while whatever-it-is is active,
                // things get into a very bad state indeed. So arrange to re-activate ourselves as soon as the dust settles.
                _oldActiveForm = Form.ActiveForm;
                Application.Idle += ReactivateFormOnIdle;
                details.CompleteTheChange?.Invoke();
            }
            else
            {
                // If the old tab is not Edit, we don't need to save anything, so just do the postponed work.
                details.CompleteTheChange?.Invoke();
            }
        }

        private void ReactivateFormOnIdle(object sender, EventArgs eventArgs)
        {
            Application.Idle -= ReactivateFormOnIdle;
            if (_oldActiveForm != null)
                _oldActiveForm.Activate();
        }

        private void OnTabChanged(TabChangedDetails details)
        {
            _previouslySelectedPage = null;
            Visible = details.ToTab == Workspace.WorkspaceTab.edit;
            _view.OnVisibleChanged(Visible);
        }

        private void OnBookSelectionChanged(
            object sender,
            BookSelectionChangedEventArgs bookSelectionChangedEventArgs
        )
        {
            // Sometimes we raise this event just to update various status things in the collections tab.
            // This edit tab can ignore changes that don't actually involve selecting a different book.
            if (_bookSelection.CurrentSelection == _currentlyDisplayedBook)
                return;
            // A jump queued for a page of the book we are leaving means nothing in the new one.
            _pageIdToShowWhenVisible = null;
            //prevent trying to save this page in whatever comes next
            var hadPageToSave = _havePageToSave;
            _havePageToSave = false;
            _currentlyDisplayedBook = null;
            if (Visible)
            {
                _view.ClearOutDisplay();
                if (hadPageToSave)
                    _view.UpdatePageList(false);
            }
        }

        internal void OnDuplicatePage()
        {
            DuplicatePage(_pageSelection.CurrentSelection);
        }

        internal void DuplicatePage(IPage page)
        {
            DuplicatePageInternal(page, 1);
        }

        /// <summary>
        /// Used by EditingViewApi when the user clicks OK in the ReactDialog that asks how many times to duplicate.
        /// </summary>
        /// <param name="numberOfTimes"></param>
        public void DuplicatePageManyTimes(int numberOfTimes, string pageId)
        {
            var currentPage = _pageSelection?.CurrentSelection;
            if (currentPage == null || numberOfTimes > 999 || numberOfTimes < 1)
            {
                return; // Probably can't happen, but...
            }
            // The dialog was opened for pageId. If the current page has changed since (a page
            // click that was still on its way when the dialog opened), duplicating whatever page is
            // current now would act on the wrong one; do nothing, as with a click made during a
            // page load.
            if (currentPage.Id != pageId)
                return;

            DuplicatePageInternal(_pageSelection.CurrentSelection, numberOfTimes);
        }

        private void DuplicatePageInternal(IPage page, int numberOfTimesToDuplicate = 1)
        {
            // NB: though there is an api call to do this, it isn't currently used, so we have to measure here.
            var countString = numberOfTimesToDuplicate.ToString();
            var newPageId = page.Id; // error fallback
            MergeCurrentPageThenSave(() =>
            {
                using (PerformanceMeasurement.Global.Measure("Duplicate page"))
                {
                    try
                    {
                        newPageId = _currentlyDisplayedBook.DuplicatePage(
                            page,
                            numberOfTimesToDuplicate
                        );
                        // Book.DuplicatePage() updates the page list so we don't need to do it here.
                        // (See http://issues.bloomlibrary.org/youtrack/issue/BL-3715.)
                        //_view.UpdatePageList(false);
                        Logger.WriteEvent(
                            "Duplicate Page"
                                + (numberOfTimesToDuplicate > 0 ? " " + countString + " times" : "")
                        );
                        BloomAnalytics.Track("Duplicate Page");
                    }
                    catch (Exception error)
                    {
                        ErrorReport.NotifyUserOfProblem(
                            error,
                            "Could not duplicate that page. Try quiting Bloom, run it again, and then attempt to duplicate the page again. And please click 'details' below and report this to us."
                        );
                    }
                }
                return newPageId;
            });
        }

        internal void OnDeletePage()
        {
            DeletePage(_pageSelection.CurrentSelection);
        }

        internal void DeletePage(IPage page)
        {
            // This can only be called on the UI thread in response to a user button click.
            Debug.Assert(!_view.InvokeRequired);
            // We merge the open page before deleting, even though it is always the page being
            // deleted (a right-click command makes its page current first). If the deletion fails
            // we stay on this page, which navigating rebuilds from the book, so without the merge
            // the user's latest typing would vanish; and merging copies any field bound to
            // book-wide data (data-book) into the data div, so such an edit is not lost with the
            // page.
            MergeCurrentPageThenSave(() =>
            {
                try
                {
                    var pageToShowNext = GetPageToShowAfterDeletion(page);
                    _currentlyDisplayedBook.DeletePage(page);
                    //_view.UpdatePageList(false);  DeletePage calls this via pageListChangedEvent.  See BL-3632 for trouble this causes.
                    Logger.WriteEvent("Delete Page");
                    BloomAnalytics.Track("Delete Page");
                    return pageToShowNext.Id;
                }
                catch (Exception error)
                {
                    ErrorReport.NotifyUserOfProblem(
                        error,
                        "Could not delete that page. Try quiting Bloom, run it again, and then attempt to delete the page again. And please click 'details' below and report this to us."
                    );
                    return page.Id; // stay on this page.
                }
            });
        }

        private IPage GetPageToShowAfterDeletion(IPage page)
        {
            var pages = CurrentBook.GetPages().ToList();
            // pages.IndexOf(page) can fail here when a new page is removed after being relocated.
            // Apparently the page object is modified when it is relocated, but the page chooser's
            // copy of the page object is not updated.  IndexOf requires matching actual objects,
            // not just objects with the same Id.  So we find the page index by Id.  See BL-14133.
            var index = pages.FindIndex(p => p.Id == page.Id);
            Guard.Against(index < 0, "Couldn't find page in cache");

            if (index == pages.Count - 1) //if it's the last page
            {
                if (index < 1) //if it's the only page
                    throw new ApplicationException(
                        "Bloom should not have allowed you to delete the last remaining page."
                    );
                return pages[index - 1]; //give the preceding page
            }

            return pages[index + 1]; //give the following page
        }

        private void OnRelocatePage(RelocatePageInfo info)
        {
            info.Cancel = !CurrentBook.RelocatePage(info.Page, info.IndexOfPageAfterMove);
            if (!info.Cancel)
            {
                // Moving a page actually changes its html to have the new left/right side and page number,
                // The Book takes care of that, but now we need to actually reload it from the dom.
                RefreshDisplayOfCurrentPage();
                _view.UpdatePageList(false);

                BloomAnalytics.Track("Relocate Page");
                Logger.WriteEvent("Relocate Page");
            }
        }

        /// <summary>
        /// This is used both to insert pages from the AddPageDialog, and also "paste page"
        /// </summary>
        private void OnInsertPage(object page, PageInsertEventArgs e)
        {
            MergeCurrentPageThenSave(() =>
            { // there might be unsaved changes in the current page from before we clicked Add Page
                var newPageId = CurrentBook.InsertPageAfter(
                    DeterminePageWhichWouldPrecedeNextInsertion(),
                    page as Page,
                    e.NumberToAdd
                );
                // We deliberately do NOT force the page-list iframe to reload here.
                // InsertPageAfter raises pageListChangedEvent (deferred until idle), which
                // leads to UpdatePageList(); that either sends pageListNeedsRefresh over the
                // websocket (a cheap, incremental update in the React page list) or, if the
                // new page brought new stylesheets, regenerates the page-list document and
                // navigates the iframe to it. We used to also do a hard location.reload of
                // the iframe here, but that repainted the entire thumbnail list on every
                // insert and raced with those deferred notifications: a websocket message
                // arriving while the iframe was mid-reload was silently dropped, leaving the
                // list permanently stale.
                //
                // The stylesheet-change path still navigates the iframe, which does repaint
                // the whole list and does have a brief window during load where websocket
                // messages are ignored. The difference is that this navigation is no longer a
                // blind reload racing a separate notification: it is triggered by the deferred
                // event itself and loads a freshly regenerated document that already contains
                // the new page (and its stylesheet), so it is correct on its own. And when the
                // reloaded iframe's socket opens, the React code re-fetches the page list (see
                // the websocket/open handler in pageThumbnailList.tsx), recovering anything
                // missed during the load. So no stale-list race remains.
                //_view.UpdatePageList(false);  InsertPageAfter calls this via pageListChangedEvent.  See BL-3632 for trouble this causes.
                //_pageSelection.SelectPage(newPage);
                if (e.FromTemplate)
                {
                    try
                    {
                        BloomAnalytics.Track(
                            "Insert Template Page",
                            new Dictionary<string, string>
                            {
                                { "template-source", (page as IPage).Book.Title },
                                { "page", (page as IPage).Caption },
                            }
                        );
                    }
                    catch (Exception) { }
                }
                Logger.WriteEvent("InsertTemplatePage");
                return newPageId;
            });
        }

        public bool HaveCurrentEditableBook
        {
            get { return CurrentBook != null; }
        }

        public Book.Book CurrentBook
        {
            get { return _bookSelection.CurrentSelection; }
        }

        public IPage CurrentPage => _pageSelection.CurrentSelection;

        public bool CanAddPages => !CurrentBook.IsCalendar;

        public bool CanDuplicatePage
        {
            get
            {
                return _pageSelection != null
                    && _pageSelection.CurrentSelection != null
                    && !_pageSelection.CurrentSelection.Required
                    && _currentlyDisplayedBook != null;
            }
        }

        public bool CanCopyPage
        {
            // Currently we don't want to allow copying xmatter pages. If we ever do, some research and non-trivial change
            // will probably be needed, not just removing the restriction. Xmatter pages have classes set on them which will cause
            // Bloom to delete them when the book is next opened. They also tend to be singletons, which may cause problems if
            // we let the user make multiple ones.
            // Note that we don't need the editability restrictions here, since copy doesn't modify this book.
            get
            {
                return _pageSelection != null
                    && _pageSelection.CurrentSelection != null
                    && !_pageSelection.CurrentSelection.IsXMatter;
            }
        }

        public bool CanDeletePage
        {
            get
            {
                return _pageSelection != null
                    && _pageSelection.CurrentSelection != null
                    && !_pageSelection.CurrentSelection.Required
                    && _currentlyDisplayedBook != null;
            }
        }

        /// <summary>
        /// These are the languages available for selecting for bilingual and trilingual
        /// </summary>
        public IEnumerable<ContentLanguage> ContentLanguages
        {
            get
            {
                //_contentLanguages.Clear();		CAREFUL... the tags in the dropdown are ContentLanguage's, so changing them breaks that binding
                if (_contentLanguages.Count() == 0)
                {
                    // TODO: use a method that gets all the collection languages when we have more than three.
                    // (We'll have to do something to stop the user choosing more than three.)
                    _contentLanguages.Add(new ContentLanguage(_collectionSettings.Language1));

                    //NB: these won't *always* be tied to the national and regional languages, but they are for now. We would need more UI, without making for extra complexity
                    if (_collectionSettings.Language2Tag != _collectionSettings.Language1Tag)
                    {
                        var item2 = new ContentLanguage(_collectionSettings.Language2);
                        _contentLanguages.Add(item2);
                    }

                    if (_collectionSettings.Language3 != null)
                    {
                        var item3 = new ContentLanguage(_collectionSettings.Language3);
                        _contentLanguages.Add(item3);
                    }
                }
                // update which ones are selected. Since there may be ones with Selected true from a previous book,
                // clear them first, so we end up with selections appropriate to this one.
                _contentLanguages.ForEach(l => l.Selected = false);
                var lang1 = _contentLanguages.FirstOrDefault(l =>
                    l.LangTag == _bookSelection.CurrentSelection.Language1Tag
                );
                // We must have one language selected. If nothing matches, select the first.
                if (lang1 == null)
                    lang1 = _contentLanguages[0];
                lang1.Selected = true;

                var lang2 = _contentLanguages.FirstOrDefault(l =>
                    l.LangTag == _bookSelection.CurrentSelection.Language2Tag
                );
                if (lang2 != null)
                    lang2.Selected = true;
                var lang3 = _contentLanguages.FirstOrDefault(l =>
                    l.LangTag == _bookSelection.CurrentSelection.Language3Tag
                );
                if (lang3 != null)
                    lang3.Selected = true;

                return _contentLanguages;
            }
        }

        public IEnumerable<Layout> GetSizeAndOrientationChoices()
        {
            foreach (var sizeChoice in CurrentBook.GetSizeAndOrientationChoices())
            {
                yield return sizeChoice;
            }
        }

        public void SetLayout(Layout layout)
        {
            // The measurements each page records (image sizing, canvas-element geometry) are
            // relative to the page, so after a new size the book needs its page layout update again
            // (Book.SetLayout records that; BL-16852). SaveThenShowPage runs that update after the
            // save and before the page is shown again.
            SaveThenShowPage(
                () =>
                {
                    var pageId = _pageSelection.CurrentSelection.Id;
                    var changedOrientation =
                        CurrentBook.GetLayout().SizeAndOrientation.IsLandScape
                        != layout.SizeAndOrientation.IsLandScape;
                    CurrentBook.SetLayout(layout);
                    NotePageLayoutChanged(CurrentBook);
                    if (changedOrientation)
                    {
                        // We need to update the xmatter, since this process selects images to display based on orientation.
                        // (Here we need to do it even if we already brought this book up to date when it was selected.)
                        CurrentBook.BringBookUpToDate(new NullProgress());
                        // That wrecks everything. In particular guids stored in Page objects are obsolete.
                        // Simulate switching to collection mode, force discarding everything problematic, and reinitialize.
                        _view.OnVisibleChanged(false);
                        _currentlyDisplayedBook = null;
                        _previouslySelectedPage = null;
                        _view.OnVisibleChanged(true);
                        // If the Add Page dialog is open, we can still change layout.  The OnVisibleChanged calls close the dialog,
                        // but can leave the PageListView disabled.  See https://issues.bloomlibrary.org/youtrack/issue/BL-6554.
                        _view.SetModalState(false);
                    }
                    CurrentBook.PrepareForEditing();
                    return pageId;
                },
                // Counting on this to redo the thumbnails. When the page layout update runs
                // instead, it redraws the page list itself once it is done.
                () => _view.UpdatePageList(true)
            );
        }

        /// <summary>
        /// Save the current page, letting <paramref name="changeBookAndChoosePage"/> change the book
        /// and name the page to show next, then show that page. If the change has made the page
        /// layout update due (a new page size or theme; see ShouldPageLayoutUpdateStart), the update runs
        /// after the save, behind its progress dialog, and the page is shown once it is done
        /// (RunPageLayoutUpdateThenReturnToPage). So the page loads once, as the update left it,
        /// and is not first shown as the change left it and then loaded again.
        /// </summary>
        /// <param name="changeBookAndChoosePage">The save's action (see MergeCurrentPageThenSave),
        /// returning the id of the page to show next.</param>
        /// <param name="ifShowingPageNow">If given, runs at the end of the save's action when no
        /// page layout update is due, so the page will be shown straight after the save.</param>
        /// <param name="actionChangesTheBook">As for MergeCurrentPageThenSave.</param>
        private void SaveThenShowPage(
            Func<string> changeBookAndChoosePage,
            Action ifShowingPageNow = null,
            bool actionChangesTheBook = true
        )
        {
            var book = CurrentBook;
            string pageId = null;
            var updateDue = false;
            var outcome = MergeCurrentPageThenSave(
                () =>
                {
                    pageId = changeBookAndChoosePage();
                    updateDue = ShouldPageLayoutUpdateStart(book);
                    if (!updateDue)
                    {
                        ifShowingPageNow?.Invoke();
                        return pageId;
                    }
                    return null; // empty the editor: ProcessBook must have the book to itself
                },
                actionChangesTheBook: actionChangesTheBook
            );
            if (!updateDue)
                return;
            if (outcome != SaveOutcome.Saved)
            {
                // The save failed and has been reported; as UpdatePageLayoutIfNeededThen does, do
                // not start the update on top of that. If the failed write emptied the editor, show
                // the page again; once it is showing, it asks for the update again
                // (UpdatePageLayoutAfterPageShownIfNeeded).
                if (outcome == SaveOutcome.Failed && _stateMachine.CurrentState == State.NoPage)
                    BloomApiHandler.RunOffTheApiLock(() =>
                        ReturnToPageAfterPageLayoutUpdate(book, pageId, null)
                    );
                return;
            }
            RunPageLayoutUpdateThenReturnToPage(book, pageId, null);
        }

        /// <summary>
        /// Something changed the book outside the page being edited (a class on the book's body,
        /// say) and left the writing to us. The next save writes the whole book, even if the page
        /// itself has not changed: a save of just the page copies everything else from the old
        /// file, and a save of an untouched page writes nothing at all.
        /// </summary>
        public void NoteBookChangedOutsideThePage()
        {
            _bookDomHasUnwrittenChanges = true;
            _nextSaveMustBeFull = true;
        }

        /// <summary>
        /// user has selected or de-selected a content language
        /// </summary>
        public void ContentLanguagesSelectionChanged()
        {
            Logger.WriteEvent("Changing Content Languages");
            var contentLanguages = GetMultilingualContentLanguages();

            //Reload to display these changes
            CurrentBook.SetMultilingualContentLanguages(contentLanguages); // set langs before saving page
            // The language choice is saved in the data-div, so we must do a full save even if this
            // page doesn't contain anything else that has non-local effects.
            _nextSaveMustBeFull = true;
            MergeCurrentPageThenSave(() =>
            {
                CurrentBook.PrepareForEditing();
                _view.UpdatePageList(true); //counting on this to redo the thumbnails

                Logger.WriteEvent("ChangingContentLanguages");
                BloomAnalytics.Track("Change Content Languages");
                return _pageSelection.CurrentSelection.Id;
            });
        }

        // Get current MultilingualContentLanguage settings based on what's been recently checked/unchecked.
        // N.B. Unless we're calling this from a more general display update we do NOT want to update ContentLanguages
        // first, as that will change the 'checked' status back to what it was.
        private string[] GetMultilingualContentLanguages()
        {
            return _contentLanguages.Where(l => l.Selected).Select(l => l.LangTag).ToArray();
        }

        public int NumberOfDisplayedLanguages
        {
            get { return ContentLanguages.Where(l => l.Selected).Count(); }
        }

        public class ContentLanguage
        {
            public readonly string LangTag;
            public readonly string Name;
            private readonly WritingSystem _ws;

            public ContentLanguage(WritingSystem ws)
            {
                LangTag = ws.Tag;
                Name = ws.Name;
                IsRtl = ws.IsRightToLeft;
                _ws = ws;
            }

            public override string ToString()
            {
                return _ws.Name;
            }

            public bool Selected;
            public bool Locked;
            public bool IsRtl;
        }

        public bool GetBookHasChanged()
        {
            return _currentlyDisplayedBook != CurrentBook;
        }

        public void OnBecomeVisible()
        {
            _view.CheckFontAvailability();
            if (_currentlyDisplayedBook != CurrentBook)
            {
                // We must update the ContentLanguages. We've switched books, and it is supposed to reflect
                // which languages are selected in the current book. Note that this code makes sure that
                // the LIST of languages reflects the current collection settings, but which ones are
                // SELECTED reflects the current book.
                // I'm retaining the following comment because previously we did not call ContentLanguages
                // unless _contentLanguages.Count was zero. That was wrong (BL-11318) but the issue reference
                // just might be useful if there is some reason we did NOT want to do it, in which case we'll
                // need more hard thought how to prevent BL-11318.
                //		BL-5973 GetMultilingualContentLanguages() doesn't want to update _contentLanguages
                //		normally, but in this case we do.
                var dummy = ContentLanguages; // updates _contentLanguages based on CurrentBook and collection settings
                // Reset the book's languages in case the user changed the collection's languages.
                // See https://issues.bloomlibrary.org/youtrack/issue/BL-5444.
                // But (see above) this should NOT mess with which languages are selected for display in the book
                // (unless a previously selected language is no longer a valid collection language).
                var contentLanguages = GetMultilingualContentLanguages();
                CurrentBook.SetMultilingualContentLanguages(contentLanguages);
                CurrentBook.PrepareForEditing();
            }

            _currentlyDisplayedBook = CurrentBook;

            var errors = _currentlyDisplayedBook.CheckForErrors();
            if (!String.IsNullOrEmpty(errors))
            {
                ErrorReport.NotifyUserOfProblem(errors);
                return;
            }

            ErrorReportUtils.CheckForFakeTestErrorsIfNotRealUser(_currentlyDisplayedBook.Title);

            // A jump asked for while this tab was not showing wins over the remembered page: it is
            // the more recent request. See JumpToPage.
            var requestedPageId = _pageIdToShowWhenVisible;
            _pageIdToShowWhenVisible = null;
            IPage page = null;
            if (requestedPageId != null)
                page = _currentlyDisplayedBook
                    .GetPages()
                    .FirstOrDefault(p => p.Id == requestedPageId);
            if (page == null)
            {
                // BL-2339: try to choose the last edited page
                page =
                    _currentlyDisplayedBook.GetPageByIndex(
                        _currentlyDisplayedBook.UserPrefs.MostRecentPage
                    ) ?? _currentlyDisplayedBook.FirstPage;
            }

            if (page != null)
                _view.GoToPage(page);
            if (_view != null)
            {
                _view.UpdatePageList(false);
            }
        }

        /// <summary>
        /// Save the current page, bring the whole book up to the current page layout update level
        /// (BL-16852), and then come back to the page we were on and run
        /// <paramref name="afterPageReloaded"/>. Used before launching the AI image editor, which
        /// needs every page's recorded data, not just the pages someone happens to have visited.
        /// Returns false, having done nothing, if we were not in a state to save -- the user may
        /// have begun changing pages -- or if the save failed; the caller must then not carry on.
        /// </summary>
        /// <remarks>
        /// The sequence exists to give BookProcessor.ProcessBook the book to itself. It rewrites the
        /// book's DOM from a worker thread and requires that nothing else touch the book while it
        /// runs, so no live page may be loaded. Returning null from the save's action is what
        /// arranges that: the state machine goes to NoPage and the editor is empty by the time the
        /// save returns. Only then does the update run, deferred off the API sync lock (see
        /// BloomApiHandler.RunOffTheApiLock), because the off-screen pages it loads make their own sync-locked API
        /// calls and would otherwise block behind the handler that got us here. Finally we navigate
        /// back and hand control on.
        /// </remarks>
        public bool UpdatePageLayoutIfNeededThen(string pageId, Action afterPageReloaded)
        {
            var book = CurrentBook;
            var outcome = MergeCurrentPageThenSave(
                () => null, // empty the editor: ProcessBook must have the book to itself
                // Emptying the editor changes nothing in the book.
                actionChangesTheBook: false
            );
            if (outcome != SaveOutcome.Saved)
                return false;
            RunPageLayoutUpdateThenReturnToPage(book, pageId, afterPageReloaded);
            return true;
        }

        // Decides, each time a page has been shown or is about to be shown again after a save that
        // changed the book, whether the page layout update should run now.
        private readonly PageLayoutUpdateTrigger _pageLayoutUpdateTrigger =
            new PageLayoutUpdateTrigger();

        // Whether the All Pages view was showing the other pages when a page last finished showing.
        private bool _otherPagesShowing;

        /// <summary>
        /// The user has just changed the page layout of <paramref name="book"/> (a new theme,
        /// margins, page size or orientation), so its page layout update is due again, even if an
        /// earlier one failed in this session (PageLayoutUpdateTrigger.NoteLayoutChanged).
        /// </summary>
        public void NotePageLayoutChanged(Book.Book book)
        {
            _pageLayoutUpdateTrigger.NoteLayoutChanged(book.ID);
        }

        /// <summary>
        /// True while the page layout update is running on the current book, or is due to start
        /// (see ShouldPageLayoutUpdateStart).
        /// For e2e tests, which must not act on the Edit tab until such an update is over. Must be
        /// read on the UI thread, which is the one that changes the book.
        /// </summary>
        public bool IsPageLayoutUpdateUnderwayOrDue
        {
            get
            {
                var book = CurrentBook;
                if (book == null)
                    return false;
                return BookProcessor.IsPageLayoutUpdateUnderway(book)
                    || ShouldPageLayoutUpdateStart(book);
            }
        }

        /// <summary>
        /// The Edit tab has finished showing a page of the current book: run the page layout update
        /// now if PageLayoutUpdateTrigger says so, and then come back to the page being edited.
        /// Coming back loads the page afresh and redraws the page list, so the thumbnails and (in
        /// the All Pages view) the other pages show every page as the update left it.
        /// A layout change made in the Edit tab (Book Settings, a new page size or orientation)
        /// normally does not come through here: SaveThenShowPage runs the update after the save and
        /// before the page is shown again. This catches the other books that need the update: one
        /// that records a change when it is opened (Bloom closed before the update ran, a
        /// spreadsheet import, a Team Collection colleague's change), one an older Bloom saved, once
        /// All Pages shows it (PageLayoutUpdateTrigger), an Edit tab change whose save failed or
        /// did not happen, and an update put off because the user clicked another page before it
        /// started.
        /// </summary>
        /// <param name="otherPagesShowing">Whether the All Pages view is showing the book's other
        /// pages around the page.</param>
        public void UpdatePageLayoutAfterPageShownIfNeeded(bool otherPagesShowing)
        {
            _otherPagesShowing = otherPagesShowing;
            var book = CurrentBook;
            var pageId = CurrentPage?.Id;
            if (book == null || string.IsNullOrEmpty(pageId))
                return;
            if (!ShouldPageLayoutUpdateStart(book))
                return;
            UpdatePageLayoutIfNeededThen(pageId, null);
        }

        // Whether the page layout update should start now on book: PageLayoutUpdateTrigger says it
        // is due, and the book really needs it. This is asked with every page shown, and nearly
        // always finds the book up to date. Reading the recorded level is cheap;
        // NeedsPageLayoutUpdate first validates the whole book (CheckForErrors), so it is asked only
        // when the trigger says the update is due. The update should not start while one is
        // already running (the user chose All Pages while the page was getting ready, so both
        // asked): that update is rewriting the book on another thread, so do not read the book.
        private bool ShouldPageLayoutUpdateStart(Book.Book book)
        {
            if (BookProcessor.IsPageLayoutUpdateUnderway(book))
                return false;
            return _pageLayoutUpdateTrigger.IsUpdateDue(
                    book.ID,
                    BookProcessor.RecordedPageLayoutState(book.OurHtmlDom),
                    _otherPagesShowing
                ) && BookProcessor.NeedsPageLayoutUpdate(book);
        }

        /// <summary>
        /// Bring <paramref name="book"/> up to the current page layout update level, then go back to
        /// <paramref name="pageId"/> and, if one is given, run <paramref name="afterPageReloaded"/>
        /// once that page has loaded. Call this only after a completed save whose action returned
        /// null, so the editor is empty when the page layout update starts.
        /// </summary>
        /// <remarks>
        /// The page layout update is BookProcessor.ProcessBook going through every page of the book
        /// and rewriting it. Everything in the Edit tab that starts one comes through here, because each
        /// has to do all of this, not just the first line: the AI image editor, a save that has made
        /// the update due (a new page size or theme; see SaveThenShowPage), and a page shown while
        /// the update is due (UpdatePageLayoutAfterPageShownIfNeeded).
        ///
        /// The update does not start inside the API request that asked for it. That request's
        /// handler may be holding Bloom's global API sync lock, and the update loads pages
        /// off-screen that make API calls needing the same lock, so they would wait for ever. So
        /// BloomApiHandler.RunOffTheApiLock queues the update to start on the UI thread after the handler has
        /// returned and let go of the lock. By then the state machine has also finished emptying
        /// the editor.
        ///
        /// Between the request and the queued start, the user can click another page, and Bloom
        /// goes to it. The update then does not start, for two reasons. It rewrites every page of
        /// the book from a worker thread, which is only safe while the editor holds no page (see
        /// UpdatePageLayoutIfNeededThen), and the editor now holds the page they clicked. And it
        /// ends by going back to the page it was asked from, which would undo their click.
        ///
        /// The update is put off, not dropped: the book still records that it needs one. The Edit
        /// tab asks again as soon as the page they clicked is showing (see
        /// UpdatePageLayoutAfterPageShownIfNeeded, which every page shown calls), and it runs then
        /// and comes back to that page. The AI image editor's request was for the page
        /// the user has left, so it does nothing more; its next launch asks again.
        ///
        /// Once the update has started, CannotSavePage refuses clicks on other pages until it is
        /// done.
        ///
        /// PageLayoutUpdateTrigger is told when the update starts (not if the user went to another
        /// page first), so that an update that fails does not start again with every page shown.
        /// </remarks>
        private void RunPageLayoutUpdateThenReturnToPage(
            Book.Book book,
            string pageId,
            Action afterPageReloaded
        )
        {
            BloomApiHandler.RunOffTheApiLock(() =>
            {
                if (CurrentBook != book || _stateMachine.CurrentState != State.NoPage)
                    return;
                _pageLayoutUpdateTrigger.NoteUpdateStarting(book.ID);
                BookProcessor.UpdatePageLayoutIfNeededThen(
                    book,
                    _webSocketServer,
                    () => ReturnToPageAfterPageLayoutUpdate(book, pageId, afterPageReloaded)
                );
            });
        }

        /// <summary>
        /// Put the editor back together once the page layout update has finished (or was not needed):
        /// show <paramref name="pageId"/> again, or the first page if it is gone, and then run
        /// <paramref name="afterPageReloaded"/>. Must run on the UI thread.
        /// </summary>
        private void ReturnToPageAfterPageLayoutUpdate(
            Book.Book book,
            string pageId,
            Action afterPageReloaded
        )
        {
            // The user may have switched books or left the tab while the dialog was up.
            if (!Visible || CurrentBook != book)
                return;
            // ProcessBook rebuilt the pages, so the IPage objects and editable areas
            // need redoing before we show one again.
            book.PrepareForEditing();
            // The page we left can be gone: ProcessBook starts with BringBookUpToDate, which
            // regenerates the xmatter pages with fresh ids. We returned null from the save
            // callback, so the editor is empty and nothing else will put a page back in it --
            // landing on the first page is much better than leaving the user looking at a blank
            // editor, which reads as Bloom having lost the book. (StartNavigationToEditPage falls back the same way.)
            var page = book.GetPages().FirstOrDefault(p => p.Id == pageId);
            var pageToShow = page ?? book.FirstPage;
            if (pageToShow == null)
                return; // a book with no pages at all; nothing we can do
            // Only hand on when we got the page that was actually asked for. The caller's action
            // is about that page -- the AI image editor opens on a slot in it -- so running it on
            // a fallback page would act on the wrong thing.
            if (page != null && afterPageReloaded != null)
                RunAfterNextPageLoad(pageId, afterPageReloaded);
            _view.GoToPage(pageToShow);
            _view.UpdatePageList(true);
        }

        /// <summary>
        /// Reload the currently-selected book from disk, deliberately throwing away any unsaved edits
        /// to the page the user might be working on. This is used when an external process (e.g.
        /// BloomBridge) has just re-imported/overwritten the book on disk and we want the
        /// running Bloom to show the new version. The caller is responsible for making sure this really
        /// is the book that was changed; we only ever discard edits for the current selection.
        /// If the Edit tab is live, rather than risk reloading the book under the editor mid-edit, we
        /// kick the user back to the Collection tab (discarding edits and reloading from disk on the
        /// way out); the fresh book is shown if/when they return to the Edit tab.
        /// </summary>
        public void ReloadCurrentBookDiscardingEdits()
        {
            var book = CurrentBook;
            if (book == null)
                return;

            // Make sure we do NOT save the page the user might be editing; we are intentionally
            // discarding those edits in favor of what is now on disk. This is the same flag the
            // normal book-switch path clears to avoid saving the outgoing page (see OnBookSelectionChanged).
            _havePageToSave = false;

            if (!Visible)
            {
                // The Edit tab isn't showing, so the book isn't live in the browser and there's no
                // editing state to unwind. Just reload from disk; OnBecomeVisible will display the
                // fresh version when the user next switches to the Edit tab.
                ReloadCurrentBookFromDisk();
                _currentlyDisplayedBook = null;
                return;
            }

            // The Edit tab is showing and the page is live in the browser, very possibly mid-edit.
            // Trying to reload-and-renavigate the book in place while the editor is live proved
            // fragile (the state machine forbids a direct re-navigation, and unwinding it under the
            // user mid-edit could leave the editor in a bad state). The safe, predictable thing is to
            // kick the user back to the Collection tab. We set _reloadFromDiskOnLeavingEditTab so the
            // leaving-Edit-tab logic in OnTabAboutToChange reloads from disk instead of saving (which
            // would clobber the external tool's content). When the user returns to the Edit tab,
            // OnBecomeVisible will display the freshly-loaded book.
            _reloadFromDiskOnLeavingEditTab = true;
            _view.WorkspaceView.ChangeTab(Workspace.WorkspaceTab.collection);
        }

        /// <summary>
        /// Read the current book again from the disk, also if another program has renamed its folder.
        /// </summary>
        private void ReloadCurrentBookFromDisk()
        {
            var book = CurrentBook;
            if (book == null)
                return;
            var renamedTo = Directory.Exists(book.FolderPath)
                ? null
                : BookInfo.FindRenamedFolder(book.FolderPath, book.ID);
            if (renamedTo != null)
                book.BookInfo.FolderPath = renamedTo;
            var appearanceBefore = book.BookInfo.AppearanceSettings.Json;
            // The settings in meta.json, appearance.json and publish-settings.json too. Otherwise the next
            // save would put back the ones that we have in memory.
            book.UpdateBookInfoFromDisk();
            book.ReloadFromDisk(renamedTo);
            // As when the person changes them in the Book Settings dialog. The settings that we have just read
            // do not know yet which style sheets of its own the book has, so the pages, and the next save,
            // would leave those out.
            book.SettingsUpdated();
            // That puts the color of the cover into the book's HTML too, which only a full save writes.
            if (book.BookInfo.AppearanceSettings.Json != appearanceBefore)
                NoteBookChangedOutsideThePage();
        }

        /// <summary>
        /// Go to the Edit tab, on the page with this id, after ReloadCurrentBookDiscardingEdits left the
        /// tab. If the reloaded book no longer has that page, show the page that is now in its place.
        /// </summary>
        public void ReturnToPageAfterReload(string pageId)
        {
            _pageIdToShowWhenVisible = pageId;
            _view.WorkspaceView.ChangeTab(Workspace.WorkspaceTab.edit);
        }

        /// <summary>
        /// Leave the Publish tab and come back to it, so that it no longer offers what it made from the
        /// book before the book was reloaded.
        /// </summary>
        public void OpenPublishTabAgain()
        {
            _view.WorkspaceView.ChangeTab(Workspace.WorkspaceTab.collection);
            _view.WorkspaceView.ChangeTab(Workspace.WorkspaceTab.publish);
        }

        /// <summary>
        /// The code invoked by the state machine to actually start the editable page browser navigating
        /// to a particular page. Anything that needs saving on the current page should already have been saved.
        /// </summary>
        void StartNavigationToEditPage(IPage page)
        {
            // The page we may have a snapshot of is going away; see PageSnapshot.Clear.
            _pageSnapshot.Clear();
            try
            {
                if (page == null)
                {
                    // bizarre, but in some error recovery situations the page we were on before the crash might
                    // no longer exist. In that case, just go to the first page.
                    page = CurrentBook.FirstPage;
                }

                _pageSelection.SelectPage(page);
                Logger.WriteMinorEvent("changing page selection");
                BloomAnalytics.Track("Select Page"); //not "edit page" because at the moment we don't have the capability of detecting that.

                // Trace memory usage in case it may be useful
                // First see if we seem to have a problem without taking time (~100ms in a large book/fast computer) to force GC.
                // If we seem to have a problem do it again forcing the GC and possibly warning the user.
                //if (MemoryManagement.CheckMemory(false, "switched page in edit", false, false))
                //    MemoryManagement.CheckMemory(false, "switched page in edit", true);

                if (_view != null)
                {
                    if (_previouslySelectedPage != null && _havePageToSave)
                    {
                        _view.UpdateThumbnailAsync(_previouslySelectedPage);
                    }

                    _previouslySelectedPage = _pageSelection.CurrentSelection;

                    // BL-2339: remember last edited page
                    if (_previouslySelectedPage != null)
                    {
                        var idx = _previouslySelectedPage.GetIndex();
                        if (idx > -1)
                            _previouslySelectedPage.Book.UserPrefs.MostRecentPage = idx;
                    }

                    CurrentBook.ConvertPreOrigamiPages(page.GetDivNodeForThisPage());
                    if (Visible)
                    {
                        // The page's URL is in this folder (GetUrlForCurrentPage).
                        _folderOfShownPage = CurrentBook.FolderPath;
                        _view.StartNavigationToEditPage(page);
                    }

                    CheckForBL8852();

                    PageSelectModelChangesComplete?.Invoke(this, EventArgs.Empty);
                }
            }
            catch (Exception)
            {
                // It's very important that we succeed in navigating to SOME page; otherwise, we may well be left
                // in a state where the page UI isn't fully set up, and the state machine is still Navigating,
                // which refuses every save, so no future changes would be saved. So if something went wrong here, see if
                // we can navigate to some other page. Arbitrarily, we'll try the first page, but only if that isn't
                // what we were already doing...that could lead to an infinite recursion. I can't think of anything
                // that feels useful to try if we can't navigate to the first page that is really in the current book.
                // (Conceivably we could try to report it, but we already have a navigation error we're about to throw,
                // and in that case it's presumably a report of something that went wrong while trying to navigate
                // to the first page.)
                // Review: in some ways it would be better to do this AFTER reporting the problem...but how can we reliably
                // detect that we're done handling the exception? It MIGHT not even end up being reported, depending
                // on what exception handlers may be up the stack.
                try
                {
                    var page1 = CurrentBook.GetPages().FirstOrDefault();
                    if (page1 != null && page1.Id != page?.Id)
                    {
                        // Not just a recursive call to StartNavigationToEditPage, though that will happen,
                        // because the state machine needs to know about the different page ID.
                        StateMachine.ToNavigating(page1.Id);
                    }
                }
                catch (Exception e2)
                {
                    // If we can't even navigate to the first page, we're in trouble. But better to throw the original error.
                    Logger.WriteEvent("Error navigating to page1: " + e2.Message);
                    // Try to ensure the user can at least try to recover by choosing another page.
                    // (This may not be sufficient, if the state machine is left in a state where we can't Save.
                    // With no way to know just what went wrong, I can't be sure this fall-back to the fall-back
                    // will work, but it may help in some cases.)
                    _view.SetModalState(false);
                }

                throw;
            }
        }

        private void CheckForBL8852()
        {
            var page = _pageSelection.CurrentSelection;
            var contentPages = page.Book.OurHtmlDom.GetContentPageElements();
            if (contentPages == null)
            {
                return;
            }

            var idSet = new HashSet<string>();
            foreach (var contentPage in contentPages)
            {
                var nodeList = HtmlDom.SelectChildNarrationAudioElements(contentPage, true);
                if (nodeList == null)
                {
                    return;
                }

                for (int i = 0; i < nodeList.Length; ++i)
                {
                    var node = nodeList[i];

                    // GetOptionalStringAttribute needs this to be non-null, or else an exception will happen
                    if (node.AttributeNames == null)
                    {
                        continue;
                    }

                    if (HtmlDom.DoesNodeGetCopiedToDataDiv(node))
                    {
                        continue;
                    }

                    var id = node.GetOptionalStringAttribute("id", null);
                    if (id != null)
                    {
                        var isNewlyAdded = idSet.Add(id);
                        if (!isNewlyAdded)
                        {
                            // Uh-oh. That means an element like this already exists?
                            var shortMsg =
                                "Corrupt Book - Duplicate audio ID. Please report this issue (and to receive help fixing the audio IDs in this book).\nAudio files in this book may become lost or overwritten.";
                            var longMsg =
                                $"Duplicate GUID {id} on recordable with text \"{node.InnerText}\". See BL-8852.";
                            NonFatalProblem.Report(ModalIf.All, PassiveIf.None, shortMsg, longMsg);

                            // Only it report it once per book (per time),
                            // No need to report multiple modals at the same time
                            return;
                        }
                    }
                }
            }
        }

        /// <summary>
        /// Make what the editable page browser is showing match what's currently in the DOM.
        /// Assumes that anything that needs saving was saved before whatever changes
        /// made this reload necessary (or perhaps we just need to reload because saving
        /// currently strips out some UI stuff we need for editing).
        /// </summary>
        public void RefreshDisplayOfCurrentPage(bool changingUiLanguage = false)
        {
            _view.GoToPage(_pageSelection.CurrentSelection, changingUiLanguage);
        }

        /// <summary>
        /// XPath for the img on a page whose src is the given (URL-encoded) file name.
        /// </summary>
        /// <remarks>
        /// A src often carries a query string as well as the file name -- "?transparent=yes" from
        /// the transparency handling, "?thumbnail=1" from the page list, or the old cache-busting
        /// "?12345". Matching the src exactly therefore found nothing on exactly the pages that
        /// use those, and the caller's only response to finding nothing is to give up silently.
        /// So we accept either the bare name or the name followed by '?'. Requiring the '?' is
        /// what keeps this from also matching a different file that merely starts with the same
        /// characters ("cat.png" must not match "cat2.png"). (BL-16669)
        ///
        /// The name is safe to embed in the XPath string literal: it is URL-encoded, and
        /// UrlEncoded escapes an apostrophe as %27, so it cannot terminate the literal.
        /// </remarks>
        internal static string MakeImgWithSrcXPath(string urlEncodedFileName)
        {
            return $".//img[@src='{urlEncodedFileName}' or starts-with(@src, '{urlEncodedFileName}?')]";
        }

        public void UpdateMetaData(string url)
        {
            // url is a file name (EditingView._fileNameOfImageBeingModified), which we re-encode
            // here so it matches what is in the src attribute.
            var match = UrlPathString.CreateFromUnencodedString(url).UrlEncoded;
            var imgElt = _pageSelection
                .CurrentSelection.GetDivNodeForThisPage()
                .SafeSelectNodes(MakeImgWithSrcXPath(match))
                .Cast<SafeXmlElement>()
                .FirstOrDefault();
            if (imgElt == null)
                return; // log? unexpected
            ImageUpdater.UpdateImgMetadataAttributesToMatchImage(
                CurrentBook.FolderPath,
                imgElt,
                new NullProgress()
            );
            if (_nextSaveMustBeFull)
            {
                // We've changed the metadata on the current page, but a full save will
                // try to sync everything using the data-div, which has not yet been updated.
                // It comes before the page, so the out-of-date copy there will overwrite the
                // changes we just made. The simplest way to prevent this is to update the
                // data-div to match the current page before we do the full save.
                UpdateDataDivFromCurrentPage();
            }
            RefreshDisplayOfCurrentPage();
        }

        private void UpdateDataDivFromCurrentPage()
        {
            CurrentBook.BookData.SuckInDataFromEditedDom(
                _pageSelection.CurrentSelection.GetDivNodeForThisPage(),
                CurrentBook.BookInfo
            );
        }

        private DataSet _pageDataBeforeEdits;
        private string _featureRequirementsBeforeEdits;

        private DataSet GetPageData(SafeXmlNode page)
        {
            var data = new DataSet();
            CurrentBook.BookData.GatherDataItemsFromXElement(
                data,
                page,
                new HashSet<Tuple<string, string>>()
            );
            return data;
        }

        public static string GetEditPageIframeContents(Book.Book book, string pageId)
        {
            var page = book.GetPages().FirstOrDefault(page => page.Id == pageId);
            Guard.AgainstNull(page, "Could not find expected page");
            return GetEditPageIframeContents(book, page);
        }

        public static string GetEditPageIframeContents(Book.Book book, IPage page)
        {
            var dom = GetEditPageIframeDom(book, page);
            var transparencyModifications = HtmlDom.AddTransparencyParamToImages(dom);
            try
            {
                return dom.getHtmlStringDisplayOnly();
            }
            finally
            {
                HtmlDom.RestoreImageSrcs(transparencyModifications);
            }
        }

        public static HtmlDom GetEditPageIframeDom(Book.Book book, IPage page)
        {
            var dom = book.GetEditableHtmlDomForPage(page);
            // The user's permission to edit the sentence about the original book lasts for one
            // rendering, so spend it here rather than in the book's own copy of the page.
            if (book.OriginalCopyrightNoticeIsUnlockedForOneRendering)
            {
                book.OriginalCopyrightNoticeIsUnlockedForOneRendering = false;
                BookCopyrightAndLicense.MakeOriginalCopyrightNoticeEditable(dom);
            }
            else
            {
                BookCopyrightAndLicense.LockOriginalCopyrightNotice(dom.RawDom);
            }
            AddMissingCopyrightNoticeIfNeeded(book, dom);
            SetupPageZoom(dom);
            book.InsertFullBleedMarkup(dom.Body);
            XmlHtmlConverter.MakeXmlishTagsSafeForInterpretationAsHtml(dom.RawDom);
            // We might want something like this? I think just for debugging?
            // dom.Title = InMemoryHtmlFile.GetTitleForProcessExplorer(source) + " (InMemoryHtmlFile)"; // makes this show up in Windows Process Explorer WebView2 listing
            return dom;
        }

        public void SaveStateForFullSaveDecision()
        {
            _pageDataBeforeEdits = GetPageData(
                _pageSelection.CurrentSelection.GetDivNodeForThisPage()
            );
            _featureRequirementsBeforeEdits = CurrentBook.OurHtmlDom.GetMetaValue(
                "FeatureRequirement",
                ""
            );
            _havePageToSave = true;
        }

        private static void AddMissingCopyrightNoticeIfNeeded(Book.Book book, HtmlDom dom)
        {
            var licenseBlock = dom.SafeSelectNodes(".//div[@class='licenseBlock']")
                .Cast<SafeXmlElement>()
                .FirstOrDefault();
            if (licenseBlock == null)
                return; // not the relevant page
            var metadata = book.GetLicenseMetadata();
            // BL-10360 says that we don't want this notice for CC0, even if metadata is not complete.
            // But that situation is not currently possible through our UI, and further thought
            // suggests we want to know who says it is CC0. So commenting that aspect out.
            var copyrightOk = metadata.IsMinimallyComplete; // || metadata.License?.Token == "cc0";
            var firstElementChild = licenseBlock
                .ChildNodes.Cast<SafeXmlNode>()
                .FirstOrDefault(x => x is SafeXmlElement);
            var haveMissingNotice =
                firstElementChild?.GetAttribute("class") == "ui-missingCopyrightNotice";
            if (haveMissingNotice && copyrightOk)
                licenseBlock.RemoveChild(firstElementChild);
            else if (!copyrightOk && !haveMissingNotice)
            {
                var div = licenseBlock.OwnerDocument.CreateElement("div");
                var anchor = licenseBlock.OwnerDocument.CreateElement("a");
                div.AppendChild(anchor);
                div.SetAttribute("class", "ui-missingCopyrightNotice"); // don't save this
                anchor.InnerText = LocalizationManager.GetString(
                    "Copyright.MissingCopyright",
                    "Needs Copyright"
                );
                anchor.SetAttribute(
                    "href",
                    "javascript:(window.parent || window).workspaceBundle.showCopyrightAndLicenseDialog();"
                );
                licenseBlock.InsertBefore(div, licenseBlock.FirstChild);
            }
        }

        public bool AreToolboxAndOuterFrameCurrent()
        {
            return _currentlyDisplayedBook == _bookForToolboxContent;
        }

        public void ClearBookForToolboxContent()
        {
            _bookForToolboxContent = null;
        }

        public void SetupServerWithCurrentBookToolboxContents()
        {
            _server.ToolboxContent = ToolboxView.MakeToolboxContent(_currentlyDisplayedBook);
            _bookForToolboxContent = _currentlyDisplayedBook;
        }

        /// <summary>
        /// Insert a div into the body that contains the .bloom-page div and set a style on this new div that will
        /// zoom/scale the page content to the extent the user currently prefers.  This style cannot go on the body
        /// element because that make popup dialogs (and their combo box dropdowns) display in the wrong location.
        /// The style cannot go on the .bloom-page div itself because that makes hint bubbles squeeze to fit inside
        /// the zoomed page display limits.
        /// </summary>
        /// <remarks>
        /// See http://issues.bloomlibrary.org/youtrack/issue/BL-4172.
        /// And https://issues.bloomlibrary.org/youtrack/issue/BL-11640 and
        /// https://issues.bloomlibrary.org/youtrack/issue/BL-12253.
        /// </remarks>
        private static void SetupPageZoom(HtmlDom dom)
        {
            var pageZoom = EditingView.ZoomSetting / 100F;
            var body = dom.Body;
            var pageDiv =
                body.SelectSingleNode("//div[contains(concat(' ', @class, ' '), ' bloom-page ')]")
                as SafeXmlElement;
            if (pageDiv != null)
            {
                var outerDiv = InsertContainingScalingDiv(body, pageDiv);
                // The HTML expects floating point values in the invariant culture, not the current culture.
                // See https://issues.bloomlibrary.org/youtrack/issue/BL-5579.
                var zoomString = pageZoom.ToString(CultureInfo.InvariantCulture);
                // If we don't set the width, any zoom will cause the page will be too wide and there will be an unnecessary
                // horizontal scrollbar (BL-11640). If we just say 'fit-content', the page will be too narrow and the
                // hint bubbles (especially; BL-12253) will be too constrained.
                // Subtracting 5px from 100% ensures that we don't have a horizontal scrollbar and leaves a small margin
                // between the main page and the toolbox.
                // If this changes, adjust similar code in the TS SetZoom method, currently in workspaceRoot.ts.
                outerDiv.SetAttribute(
                    "style",
                    String.Format(
                        "transform: scale({0}); transform-origin: left top; width: calc((100% - 5px) / {0})",
                        zoomString
                    )
                );
            }
        }

        static SafeXmlElement InsertContainingScalingDiv(
            SafeXmlElement body,
            SafeXmlElement pageDiv
        )
        {
            // Note: because this extra div is OUTSIDE the page div, we don't have to remove it later,
            // because only the page div and its contents are saved back to the permanent file.
            var newDiv = body.OwnerDocument.CreateElement("div");
            newDiv.SetAttribute("id", PageScalingDivId);
            body.PrependChild(newDiv);
            newDiv.AppendChild(pageDiv);
            return newDiv;
        }

        /// <summary>
        /// The URL the Edit tab's page frame loads the current page from. It carries the state
        /// machine's NavigationNumber as the "navigation" parameter, which the page hands back when
        /// it reports that it has loaded (see HandlePageDomLoadedEvent), so that we can tell the
        /// page we are waiting for from the same page loaded any other way. The server ignores the
        /// parameter.
        /// </summary>
        public string GetUrlForCurrentPage()
        {
            var url = BloomServer.UrlForCurrentBookPageEncodedForIframeSrc(
                _bookSelection.CurrentSelection.FolderPath,
                _pageSelection.CurrentSelection.Id
            );
            // The debugging URL (see CURRENTPAGE in BloomServer) leaves out the navigation number.
            // A CURRENTPAGE workspace opened in another browser still gets the number, through
            // editView/frameSources, so a page it loads during a page change could be taken for
            // the Edit tab's own. That is accepted as a risk only a developer debugging can meet.
            BloomServer.SetCurrentEditPageUrlForDebugging(url);
            return url + "?" + kNavigationNumberUrlParam + "=" + _stateMachine.NavigationNumber;
        }

        /// <summary>
        /// The returned url is to a simulated file that contains the page list HTML.  The file
        /// is created in memory and served by our local server, but it has a url that makes it
        /// seem to be in the book folder so local urls work.  The returned URL is HTTP encoded
        /// for use in an iframe src.
        /// </summary>
        internal string GetUrlForPageListFile()
        {
            var useViteDev = ReactControl.ShouldUseViteDev();
            var frame = BloomFileLocator.GetBrowserFile(
                false,
                "bookEdit",
                "pageThumbnailList",
                useViteDev ? "pageThumbnailList.vite-dev.html" : "pageThumbnailList.html"
            );
            var backColor = MiscUtils.ColorToHtmlCode(Palette.SidePanelBackgroundColor);
            var _baseHtml = RobustFile
                .ReadAllText(frame, Encoding.UTF8)
                .Replace("DarkGray", backColor);
            if (useViteDev)
                _baseHtml = ReactControl.ReplaceViteDevOrigin(_baseHtml);
            var pages = CurrentBook.GetPages().ToList();
            var sizeClass =
                pages.Count > 1
                    ? Book
                        .Layout.FromPage(pages[1].GetDivNodeForThisPage(), Book.Layout.A5Portrait)
                        .SizeAndOrientation.ClassName
                    : "A5Portrait";
            // Somehow, the React code needs to know the page size, mainly so it can put the right class on
            // the pageContainer element in pageThumbnail.tsx.
            // - It could get it by parsing the HTML page content, but that'movedPageIdAndNewIndex clumsy and also really too late:
            //   the pages are drawn empty before the page content is ever retrieved.
            // - we can't use the class on the page element because it is inside the pageContainer we need to affect
            // - we could put a sizeClass on the body or some other higher-level element, and rewrite the CSS
            //   rules to look for pageContainer INSIDE a certain page class. But this seems risky.
            //   Our expectation is that this class is applied to a page-level element. We don't want to
            //   accidentally invoke some rule that makes the whole preview pane A5Portrait-shaped.
            //   It also violates all our expectations, and forces us to do counter-intuitive things
            //   like making pageContainer a certain size if it is 'inside' something that is A5Portrait.
            // So, I ended up putting a data-pageSize attribute on the body element, and having the
            // code that initializes React look for it and pass pageSize to the root React element
            // as it should be, a property.
            var htmlText = _baseHtml.Replace(
                "data-pageSize=\"A5Portrait\"",
                $"data-pageSize=\"{sizeClass}\""
            );
            var pageListDom = new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtml(htmlText));

            if (SIL.PlatformUtilities.Platform.IsLinux)
                OptimizeForLinux(pageListDom);

            pageListDom = CurrentBook.GetHtmlDomForPageList(pageListDom);
            var url = _view.Browser.CreateSimulatedFile(
                pageListDom,
                false,
                InMemoryHtmlFileSource.Pagelist
            );
            // PossiblyEncoded because CreateSimulatedFile returns a localhost url whose path
            // components are already escaped; see the note on CreateFromPossiblyEncodedString.
            var urlPath = UrlPathString.CreateFromPossiblyEncodedString(url);
            var encodedUrl = urlPath.UrlEncodedForHttpPath;
            BloomServer.SetCurrentPageListUrlForDebugging(encodedUrl);
            return encodedUrl;
        }

        private static void OptimizeForLinux(HtmlDom pageListDom)
        {
            // BL-987: Add styles to optimize performance on Linux
            var style = pageListDom.RawDom.CreateElement("style");
            style.InnerXml =
                "img { image-rendering: optimizeSpeed; image-rendering: crisp-edges; }";
            pageListDom.RawDom.GetElementsByTagName("head")[0].AppendChild(style);
        }

        internal HtmlDom GetXmlDocumentForEditScreenWebPage(string pageUrl, string pageListUrl)
        {
            var path = FileLocationUtilities.GetFileDistributedWithApplication(
                Path.Combine(
                    BloomFileLocator.BrowserRoot,
                    "bookEdit",
                    ReactControl.ShouldUseViteDev()
                        ? "WorkspaceRoot.vite-dev.html"
                        : "WorkspaceRoot.html"
                )
            );
            // {simulatedPageFileInBookFolder} is placed in the template file where we want the source file for the 'page' iframe.
            // We don't really make a file for the page, the contents are just saved in our local server.
            // But we give it a url that makes it seem to be in the book folder so local urls work.
            // See BloomServer.MakeInMemoryHtmlFileInBookFolder() for more details.
            var frameText = RobustFile
                .ReadAllText(path, Encoding.UTF8)
                .Replace("{simulatedPageFileInBookFolder}", pageUrl)
                .Replace("{simulatedPageListFile}", pageListUrl);
            var dom = new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtml(frameText));

            if (_currentlyDisplayedBook.BookInfo.ToolboxIsOpen)
            {
                // Make the toolbox initially visible.
                // What we have to do to accomplish this is pretty non-intuitive. It's a consequence of the way
                // the pure-drawer CSS achieves the open/close effect. This input is a check-box, so clicking it
                // changes the state of things in a way that all the other CSS can depend on.
                var toolboxCheckBox = dom.SelectSingleNode("//input[@id='pure-toggle-right']");
                toolboxCheckBox?.SetAttribute("checked", "true");
            }

            return dom;
        }

        /// <summary>
        /// Return the top-level document that should be displayed in the browser for the current page.
        /// </summary>
        /// <returns></returns>
        public HtmlDom GetXmlDocumentForEditScreenWebPage()
        {
            var path = FileLocationUtilities.GetFileDistributedWithApplication(
                Path.Combine(
                    BloomFileLocator.BrowserRoot,
                    "bookEdit",
                    ReactControl.ShouldUseViteDev()
                        ? "WorkspaceRoot.vite-dev.html"
                        : "WorkspaceRoot.html"
                )
            );
            // {simulatedPageFileInBookFolder} is placed in the template file where we want the source file for the 'page' iframe.
            // We don't really make a file for the page, the contents are just saved in our local server.
            // But we give it a url that makes it seem to be in the book folder so local urls work.
            // See BloomServer.MakeInMemoryHtmlFileInBookFolder() for more details.
            var frameText = RobustFile
                .ReadAllText(path, Encoding.UTF8)
                .Replace("{simulatedPageFileInBookFolder}", GetUrlForCurrentPage())
                .Replace("{simulatedPageListFile}", GetUrlForPageListFile());
            var dom = new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtml(frameText));

            if (_currentlyDisplayedBook.BookInfo.ToolboxIsOpen)
            {
                // Make the toolbox initially visible.
                // What we have to do to accomplish this is pretty non-intuitive. It's a consequence of the way
                // the pure-drawer CSS achieves the open/close effect. This input is a check-box, so clicking it
                // changes the state of things in a way that all the other CSS can depend on.
                var toolboxCheckBox = dom.SelectSingleNode("//input[@id='pure-toggle-right']");
                toolboxCheckBox?.SetAttribute("checked", "true");
            }

            return dom;
        }

        internal void SaveToolboxSettings(string data)
        {
            // ref BL-9859, BL-9912, BL-9978
            // If _currentlyDisplayedBook is null, it's because we got the API call to save
            // tool state too late. The book has already been saved and we're back on
            // the Collection Tab. In testing with the leveled and decodable readers,
            // I found that the important state, like what
            // level we are on, sort order, etc. has already been saved.
            if (_currentlyDisplayedBook != null)
            {
                ToolboxView.SaveToolboxSettings(_currentlyDisplayedBook, data);
                EnsureLevelAttrCorrect();
            }
        }

        /// <summary>
        /// Record the Leveled Reader's level on the book's body, and write the book, staying on the
        /// page. The page being edited already shows the level: the reader tools put it on the
        /// page's body as the user changes it (applyBookReaderStateToPage). Reloading the page here
        /// would make the toolbox restore the tool from settings that a quick second click on the
        /// level arrows has not reached yet, putting the level back one step (BL-17486).
        /// </summary>
        private void EnsureLevelAttrCorrect()
        {
            var book = _currentlyDisplayedBook;
            var currentLevel = book.OurHtmlDom.Body.GetAttribute("data-leveledreaderlevel");
            var correctLevel = book.LevelToRecordOnBody(book.OurHtmlDom).ToString();
            if (correctLevel == currentLevel || CannotSavePage())
                return;
            book.OurHtmlDom.Body.SetAttribute("data-leveledreaderlevel", correctLevel);
            NoteBookChangedOutsideThePage();
            SaveCurrentPageAndBook();
        }

        /// <summary>
        /// When the user types ctrl+n, we do this:
        /// 1) If the user is on a page that is xmatter, or a singleton, then we just add the first page in the template
        /// 2) Else, make a new page of the same type as the current one
        /// </summary>
        /// <param name="unused"></param>
        ///
        /// This is, for now, a TODO
        ///
        //		public void HandleAddNewPageKeystroke(string unused)
        //		{
        //			if (!HaveCurrentEditableBook)
        //				return;
        //
        //			try
        //			{
        //				if (CanDuplicatePage)
        //				{
        //					if (AddNewPageBasedOnTemplate(this._pageSelection.CurrentSelection.IdOfFirstAncestor))
        //						return;
        //				}
        //				var idOfFirstPageInTemplateBook = CurrentBook.FindTemplateBook().GetPageByIndex(0).Id;
        //				if (AddNewPageBasedOnTemplate(idOfFirstPageInTemplateBook))
        /// <summary>
        /// Save all the changes to the current page, then reload it.
        ///
        /// The page has to be rebuilt from the book DOM, either because C# just changed it (a new
        /// topic in the data div, new book settings) or because the browser created elements that
        /// have never been through SetupElements (a new origami layout, an imported video, a
        /// translation group replaced by a derived field).
        /// </summary>
        internal void SavePageAndReloadIt(bool forceFullSave = false)
        {
            if (CannotSavePage())
                return;
            _nextSaveMustBeFull |= forceFullSave;
            // A new theme or margins (BookSettingsApi) makes the page layout update due, and then
            // it runs before the page comes back.
            SaveThenShowPage(
                () => _pageSelection.CurrentSelection.Id,
                // Whatever our caller changed has already said so, via forceFullSave or
                // _pageHasUnsavedDataDerivedChange.
                actionChangesTheBook: false
            );
        }

        /// <summary>
        /// The user has asked to edit the sentence Bloom generates on the credits page about the
        /// original book's copyright and license. We save the page first, then hand the sentence
        /// over and reload, so the page comes back with an editable field in its place.
        /// The browser has made sure we have its snapshot of the page before it asks.
        /// </summary>
        internal void UnlockOriginalCopyrightNotice()
        {
            if (CannotSavePage())
                return;
            // The sentence lives in the data div rather than in the page's own markup, so the
            // save has to be a full one to notice that it changed.
            _pageHasUnsavedDataDerivedChange = true;
            MergeCurrentPageThenSave(() =>
            {
                CurrentBook.LetUserEditOriginalCopyrightNotice();
                return _pageSelection.CurrentSelection.Id;
            });
        }

        //invoked from TopicChooserDialog.tsx via API
        internal void SetTopic(string englishTopicAsKey)
        {
            //make the change in the data div
            _currentlyDisplayedBook.SetTopic(englishTopicAsKey);
            _pageHasUnsavedDataDerivedChange = true;
            //reflect that change on this page
            SavePageAndReloadIt();
        }

        internal void SavePageAndReloadIt(ApiRequest request)
        {
            // The browser has made sure we have its snapshot of the restructured page before it
            // asks; see saveChangesAndRethinkPage() in bloomEditing.ts.
            SavePageAndReloadIt();
            request.PostSucceeded();
        }

        /// <summary>
        /// The one EditingModel of an e2e run, or null outside such a run. See the constructor.
        /// </summary>
        public static EditingModel ModelForE2eTests;

        /// <summary>
        /// What the Edit tab is doing, for the e2e suite to wait on (see e2e/editState). Editing
        /// is the only state in which the tab accepts a request without deferring it.
        /// </summary>
        public State EditTabState => _stateMachine.CurrentState;

        /// <summary>
        /// The page EditTabState is about, or null.
        /// </summary>
        public string EditTabStatePageId => _stateMachine.CurrentPageId;

        // The parameter in the page's URL that carries the state machine's NavigationNumber (see
        // GetUrlForCurrentPage). editablePage.ts reads it under the same name.
        public const string kNavigationNumberUrlParam = "navigation";

        // How many times the page named by _announcedPageId has told us its DOM had loaded. See
        // HandlePageDomLoadedEvent.
        private string _announcedPageId;
        private int _pageLoadAnnouncements;

        // The book folder the page on screen was loaded from, which its URL is in; see
        // ShowPageAgainIfFromAnotherFolderSoon.
        private string _folderOfShownPage;

        /// <summary>
        /// Called when the current book's folder may have been renamed: writing the book renames it
        /// when the title has changed (BookStorage.SetBookName). Once the save that renamed it has
        /// finished, if the page being edited was loaded from the old folder, save it and show it
        /// again from the new one. Otherwise it would go on asking for its pictures, scripts and
        /// recordings in a folder that is gone ("Page expired", pictures shown as missing), and any
        /// code that works out the book's folder from the page's address would get the old one
        /// (BL-17055).
        ///
        /// A save that goes to a page afterwards (SaveThenNavigate) already shows that page from
        /// the new folder, so for those this finds nothing to do. It matters for a save that stays
        /// on the page, such as opening the AI image editor. A page still loading is not shown
        /// again here; it is checked when it finishes (HandlePageDomLoadedEvent).
        /// </summary>
        public void ShowPageAgainIfFromAnotherFolderSoon()
        {
            // Not now: we are inside the save that did the rename, and may hold the API lock.
            BloomApiHandler.RunOffTheApiLock(() =>
            {
                if (PageBeingEditedIsFromAnotherFolder())
                    ShowPageAgainFromBookFolder();
            });
        }

        /// <summary>
        /// If the page being edited was loaded from a folder the book has since left (the save the
        /// caller just did renamed it), show it again from the new folder and run
        /// <paramref name="afterwards"/> once it has loaded; otherwise run it now. For a caller
        /// that then opens something showing the page again would destroy (the AI image editor);
        /// see RunAfterNextPageLoad.
        /// </summary>
        public void ShowPageAgainIfFromAnotherFolderThen(Action afterwards)
        {
            if (!PageBeingEditedIsFromAnotherFolder())
            {
                afterwards();
                return;
            }
            var pageId = _pageSelection.CurrentSelection.Id;
            ShowPageAgainFromBookFolder();
            // Not navigating means the save was declined (see SavePageAndReloadIt), so no page
            // load is coming. (The page cannot finish loading before this line: that is reported
            // on this same UI thread.)
            if (_stateMachine.Navigating)
                RunAfterNextPageLoad(pageId, afterwards);
            else
                afterwards();
        }

        /// <summary>
        /// True when a page is being edited in the Edit tab and was loaded from a folder that is no
        /// longer the book's (see _folderOfShownPage).
        /// </summary>
        private bool PageBeingEditedIsFromAnotherFolder()
        {
            if (!Visible || CurrentBook == null || !_stateMachine.Editing)
                return false;
            // Ordinal: a rename that only changes case still changes the URL the server accepts.
            return !string.Equals(
                _folderOfShownPage,
                CurrentBook.FolderPath,
                StringComparison.Ordinal
            );
        }

        /// <summary>
        /// Save the page being edited and show it again, now from the book's current folder. See
        /// ShowPageAgainIfFromAnotherFolderSoon.
        /// </summary>
        private void ShowPageAgainFromBookFolder()
        {
            Logger.WriteEvent(
                $"The page being edited was loaded from '{_folderOfShownPage}', but the book is now in '{CurrentBook.FolderPath}'; showing it again from there."
            );
            SavePageAndReloadIt();
        }

        /// <summary>
        /// How many times the page now being shown has announced that its DOM had loaded. A page
        /// does that more than once, so the e2e suite waits for this to stop rising before it
        /// treats the page as loaded. For automation only.
        /// </summary>
        public int PageLoadAnnouncements => _pageLoadAnnouncements;

        /// <summary>
        /// The user clicked a page (in the page list or the All Pages grid). If another page is
        /// still loading, there is no settled page to save and leave (see
        /// MergeCurrentPageThenSave), so load the clicked page in place of the one loading, rather
        /// than drop the click (BL-17258), and return true. Nothing is lost: the browser sends
        /// nothing of a page to save until Bloom has answered its report that it has loaded, and
        /// the late report of the abandoned load is ignored (see EditingStateMachine.ToEditing).
        /// Returns false, doing nothing, when no page is loading, or while the page layout update
        /// has the book, when no page of it may be loaded.
        /// </summary>
        public bool TryGoToPageInsteadOfTheOneLoading(string pageId)
        {
            if (!_stateMachine.Navigating || CannotSavePage())
                return false;
            _stateMachine.ToNavigating(pageId);
            return true;
        }

        /// <summary>
        /// The page with this id tells us which mode its game is in. See PageSelection.GameMode.
        /// </summary>
        public void ReceiveGameMode(string pageId, string mode) =>
            _pageSelection.SetGameMode(pageId, mode);

        /// <summary>
        /// Show the page with this id in the Edit tab. The page being left is saved on the way,
        /// which is how anything typed on it reaches the file.
        ///
        /// A jump that arrives before the Edit tab is showing is remembered, and OnBecomeVisible
        /// displays that page instead of the one it would otherwise choose.
        ///
        /// Otherwise the jump either happens at once or is refused: this returns false when the
        /// Edit tab is still loading a page, when there is no book, and when the save cannot start
        /// (see MergeCurrentPageThenSave), so that the caller knows to wait and ask again.
        /// </summary>
        public bool JumpToPage(string pageId)
        {
            if (CurrentBook == null || string.IsNullOrEmpty(pageId))
                return false;

            // A page the book does not have. Both paths below would otherwise show some other
            // page and report success: OnBecomeVisible falls back to the most recently edited
            // page, and a save-then-navigate lands wherever the id takes it. The caller would
            // then wait for a page that cannot appear.
            if (CurrentBook.GetPage(pageId) == null)
            {
                Logger.WriteEvent(
                    $"EditingModel.JumpToPage({pageId}): the book has no such page, so the jump was refused."
                );
                return false;
            }

            if (!Visible)
            {
                // The Edit tab is not showing, so there is nothing to save and nowhere to
                // navigate. OnBecomeVisible chooses the page to display, so hand it this one.
                _pageIdToShowWhenVisible = pageId;
                return true;
            }

            // The Edit tab is still loading a page, so there is no settled page to save. Say so
            // rather than queue the jump: a queued jump has to be released by some signal that the
            // tab is ready, and the only one available is a page announcing that its DOM has
            // loaded, which a page does more than once.
            if (_stateMachine.Navigating)
            {
                Logger.WriteEvent(
                    $"EditingModel.JumpToPage({pageId}): the edit tab was loading a page, so the jump was refused."
                );
                return false;
            }

            var outcome = MergeCurrentPageThenSave(
                () => pageId,
                ifNotInAStateToSave: () =>
                    Logger.WriteEvent(
                        $"EditingModel.JumpToPage({pageId}): the edit tab was not in a state to save, so the jump was refused."
                    ),
                // The action only names the page to go to.
                actionChangesTheBook: false
            );
            // A failed save has reported itself, and leaves the page where it was.
            return outcome == SaveOutcome.Saved;
        }

        private bool CannotSavePage()
        {
            return _bookSelection == null
                || CurrentBook == null
                || _pageSelection.CurrentSelection == null
                || _currentlyDisplayedBook == null
                // The page layout update is rewriting the book on another thread and must have it
                // to itself: a click on a page then must not save the book or load a page of it.
                || BookProcessor.IsPageLayoutUpdateUnderway(CurrentBook)
                || IsCurrentBookLockedByAi;
        }

        /// <summary>
        /// True while an AI is changing the files of the current book. We hold an older copy then, which
        /// must not be saved, and which is read again when the AI has finished (see BookLocks).
        /// </summary>
        private bool IsCurrentBookLockedByAi =>
            ExternalPrograms.BookLocks.IsLockedInOpenCollection(
                _bookSelection?.CurrentSelection?.ID
            );

        // We set this true for the interval between starting to navigate to a new
        // page and when it is loaded. This prevents trying to save when things are in an unstable state
        // (e.g., BL-2634, BL-6296). It may also prevent some wasted Saves and thus improve performance.
        public bool NavigatingSoSuspendSaving => _stateMachine.Navigating;
        private System.Windows.Forms.Timer _developerFileWatcherQuietTimer;
        private bool _weHaveSeenAJsonChange;

        private bool _nextSaveMustBeFull; // review: store in state machine?

        /// <summary>
        /// Merge the current page's edits into the book DOM, run changeBookBeforeWriting, then write
        /// the book once and go to the page it names. All synchronous.
        ///
        /// The action runs between the merge and the write so that it sees the user's latest edits
        /// (duplicating a page has to copy what the user just typed) and one write covers both.
        /// </summary>
        /// <param name="changeBookBeforeWriting">Returns the page to show next, or null for a
        /// blank editor.</param>
        /// <param name="ifNotInAStateToSave">Called INSTEAD of everything above when we could not
        /// start at all: the user may have begun changing pages, or this may be a nested request
        /// from inside another one's action. It is NOT called when the save started and then
        /// failed, because the action may already have run, and running it again could duplicate
        /// or delete a second page (see SaveOutcome).</param>
        /// <param name="actionChangesTheBook">We cannot see inside the action, so it has to say.
        /// The default is the safe answer: a change not declared is never written, whereas one
        /// declared needlessly costs a write. Pass false only when the action merely names the
        /// page to go to next.</param>
        /// <returns>What happened, for callers with work to do only after a completed save (see
        /// SaveOutcome).</returns>
        public SaveOutcome MergeCurrentPageThenSave(
            Func<string> changeBookBeforeWriting,
            Action ifNotInAStateToSave = null,
            bool actionChangesTheBook = true
        )
        {
            if (CannotSavePage() || !_havePageToSave)
            {
                ifNotInAStateToSave?.Invoke();
                return SaveOutcome.Declined;
            }
            var outcome = _stateMachine.SaveThenNavigate(
                GetCurrentPageSnapshot(),
                () =>
                {
                    if (actionChangesTheBook)
                    {
                        // Merging marks the book dirty only when the page itself changed, so on an
                        // untouched page the action's change would otherwise never be written. We
                        // cannot know which pages the action touches, so the write must be full.
                        _bookDomHasUnwrittenChanges = true;
                        _nextSaveMustBeFull = true;
                    }
                    return changeBookBeforeWriting();
                },
                ReportCouldNotSavePage
            );
            if (outcome == SaveOutcome.Declined)
                ifNotInAStateToSave?.Invoke();
            return outcome;
        }

        /// <summary>
        /// Called by the editView/pageSnapshot API when the browser volunteers the current content
        /// of the page. See PageSnapshot.
        /// </summary>
        public bool ReceivePageSnapshot(
            string pageId,
            string loadId,
            string pageContent,
            string stillBusyWith
        )
        {
            return _pageSnapshot.Set(pageId, loadId, pageContent, stillBusyWith);
        }

        /// <summary>
        /// Called by the editView/pageSnapshot API with busy=true. See PageSnapshot.SetBusy.
        /// </summary>
        public bool ReceivePageBusy(string loadId, string busyWith)
        {
            return _pageSnapshot.SetBusy(loadId, busyWith);
        }

        // How long a snapshot-based save will wait for the browser to finish work that belongs in
        // the page. Long enough for work that runs entirely in the browser; short enough that work
        // which cannot finish while we sleep (see PageSnapshot.WaitUntilIdle) costs a pause rather
        // than a freeze.
        private const int kMaxWaitForBusyPageMs = 2000;

        /// <summary>
        /// The current page's content as the browser last reported it, or null if it has not yet
        /// sent any for this load of the page; see PageSnapshot.
        ///
        /// If the browser has said the page is busy with work whose result belongs in the saved
        /// page, this first waits (at most kMaxWaitForBusyPageMs) for the finished page. If we
        /// have to go ahead anyway, we log what the page was busy with, so that a report of a save
        /// that lost something can be read against it.
        ///
        /// Pass false when we cannot afford to wait at all (Windows is shutting down).
        /// </summary>
        private string GetCurrentPageSnapshot(bool waitForInFlightPageWork = true)
        {
            var pageId = _pageSelection?.CurrentSelection?.Id;
            var maxWaitMs = waitForInFlightPageWork ? kMaxWaitForBusyPageMs : 0;
            if (!_pageSnapshot.WaitUntilIdle(maxWaitMs, out var busyWith))
            {
                Logger.WriteEvent(
                    "Saving page {0} from the last snapshot although the browser still reports it busy after waiting {2}ms; when it became busy it was with '{1}' (other work may have started since). Whatever that work was doing to the page may be missing from the book.",
                    pageId,
                    busyWith,
                    maxWaitMs
                );
            }
            return _pageSnapshot.GetFor(pageId);
        }

        /// <summary>
        /// Save the current page and the book, synchronously, and stay on the page. Used when
        /// leaving the Edit tab, closing the collection, copying a page and opening the AI image
        /// editor.
        ///
        /// The page's content is the snapshot the browser last volunteered. If there is none yet,
        /// or no page is being edited (see DecideSaveScope), nothing is merged, but anything else
        /// waiting to be written (a data-div change, a forced full save) still is.
        ///
        /// Returns false only if the write failed, so the file does not say what Bloom is showing.
        /// The failure has been reported to the user; the return value is for callers that must not
        /// carry on regardless. The AI image editor opens the book FROM DISK, so opening it after a
        /// failed save would edit stale images. Having nothing to save is not a failure.
        ///
        /// This cannot save a change made in the last few tens of milliseconds, which the browser
        /// has not posted yet; kQuietMs in pageSnapshot.ts says why that is the accepted trade.
        /// </summary>
        public bool SaveCurrentPageAndBook(bool waitForInFlightPageWork = true)
        {
            var scope = CurrentSaveScope();
            if (scope == SaveScope.Nothing)
                return true;
            var pageContent =
                scope == SaveScope.PageAndBook
                    ? GetCurrentPageSnapshot(waitForInFlightPageWork)
                    : null;
            UpdateBookDomFromBrowserPageContent(pageContent);
            // Set by that merge only when the page differs from what the book held (the browser
            // sends every page once as it loads, so a snapshot alone does not mean a change). Read
            // before SaveBookToDisk, which clears it.
            var pageChanged = _modifiedPageElement != null;
            if (!SaveBookToDisk())
                return false;
            if (pageChanged)
            {
                // What we just saved is the new baseline for deciding whether the NEXT save has
                // changed anything the rest of the book shares, and the page list's thumbnail of
                // this page is out of date. Navigating does both of these for
                // MergeCurrentPageThenSave (in EditingView.StartNavigationToEditPage); we stay put.
                SaveStateForFullSaveDecision();
                _view?.UpdateThumbnailAsync(_pageSelection.CurrentSelection);
            }
            return true;
        }

        /// <summary>What SaveCurrentPageAndBook would write now (see DecideSaveScope).</summary>
        private SaveScope CurrentSaveScope()
        {
            var selectedBook = _bookSelection?.CurrentSelection;
            return DecideSaveScope(
                haveSelectedBook: selectedBook != null,
                selectedBookIsTheOneDisplayed: selectedBook != null
                    && selectedBook == _currentlyDisplayedBook,
                discardingForExternalChange: _reloadFromDiskOnLeavingEditTab
                    || IsCurrentBookLockedByAi,
                havePageToSave: _havePageToSave && _pageSelection.CurrentSelection != null,
                editing: _stateMachine.Editing
            );
        }

        /// <summary>
        /// Called just after SaveCurrentPageAndBook succeeded as the user leaves the book: leaving
        /// the Edit tab, or closing Bloom. Everything waiting to be written has been written, so
        /// the book on disk should say exactly what the book in memory says. In developer and
        /// alpha builds, check that, and report any difference: it is a change that some code made
        /// to the book and left for a save that nothing asked for (see UnwrittenBookChanges). On a
        /// long book the check takes long enough to notice, which is why it is not made for every
        /// user, nor on the other saves (copying a page) where the user is waiting to go on.
        ///
        /// Beta and release builds skip all of this, so it must only read: nothing here may change
        /// the book in memory or on disk, or those builds would behave differently from the ones
        /// that test them. BookStorageTests checks that UnwrittenBookChanges.Find changes nothing.
        /// </summary>
        private void ReportUnwrittenBookChanges()
        {
            // Only a book that the save just wrote: when the selection has moved to another book, or
            // the book is about to be reloaded from a newer copy on disk, it wrote nothing.
            var book = _currentlyDisplayedBook;
            if (
                !ApplicationUpdateSupport.IsDevOrAlpha
                || CurrentSaveScope() == SaveScope.Nothing
                || !book.IsSaveable
            )
                return;
            List<string> differences;
            try
            {
                differences = UnwrittenBookChanges.Find(book.Storage);
            }
            catch (Exception e)
            {
                Logger.WriteError("Could not check the book for unwritten changes", e);
                return;
            }
            if (differences.Count == 0)
                return;
            // The e2e fixture (launchBloom.ts) fails the test on this line, which carries the
            // details that NonFatalProblem's own stderr line leaves out.
            if (Program.RunningE2eTests)
                Console.Error.WriteLine(
                    "Unwritten book changes (e2e): " + string.Join(" | ", differences)
                );
            // A change that nothing wrote is lost work, so this is a dialog, not a toast, in every
            // build that gets this far. NonFatalProblem writes these details to the log too.
            NonFatalProblem.Report(
                ModalIf.All,
                PassiveIf.All,
                "Bloom has changes to this book that it did not save",
                book.FolderPath
                    + Environment.NewLine
                    + string.Join(Environment.NewLine, differences)
            );
        }

        /// <summary>What SaveCurrentPageAndBook should do. See DecideSaveScope.</summary>
        internal enum SaveScope
        {
            /// <summary>Write nothing: there is nothing of ours to write, or we must not.</summary>
            Nothing,

            /// <summary>No page to merge, but write anything else waiting to be written.</summary>
            BookOnly,

            /// <summary>Merge the page being edited into the book, then write.</summary>
            PageAndBook,
        }

        /// <summary>
        /// Decide what SaveCurrentPageAndBook should do. Separate so that the rules can be tested
        /// without a whole editing session.
        ///
        /// Nothing, when there is no selected book; when the selected book is not the one being
        /// edited, which is the moment of switching books, when the pending-write flags still
        /// belong to the book we are leaving and must not be applied to the new one; or when
        /// another program has replaced the book on disk and we are about to reload it, when
        /// writing would overwrite that program's work.
        ///
        /// Otherwise the page is merged only when there is one loaded for editing and the editor
        /// is showing it (not mid-navigation); either way the book is then written if anything is
        /// waiting.
        /// </summary>
        internal static SaveScope DecideSaveScope(
            bool haveSelectedBook,
            bool selectedBookIsTheOneDisplayed,
            bool discardingForExternalChange,
            bool havePageToSave,
            bool editing
        )
        {
            if (!haveSelectedBook || !selectedBookIsTheOneDisplayed || discardingForExternalChange)
                return SaveScope.Nothing;
            return havePageToSave && editing ? SaveScope.PageAndBook : SaveScope.BookOnly;
        }

        /// <summary>
        /// As SaveCurrentPageAndBook, plus the book-created history entry that only belongs at the
        /// end of a session.
        ///
        /// windowsIsShuttingDown means the close is Windows shutting down, restarting or logging
        /// off rather than the user closing Bloom. Windows then allows us only a few seconds before
        /// it treats us as hung, and the browser is being shut down alongside us, so we do not wait
        /// for in-flight page work: the snapshot we hold is what gets saved.
        /// </summary>
        public void SaveEverythingBeforeClosing(bool windowsIsShuttingDown = false)
        {
            // Shutting down must not depend on the save succeeding (BL-16776). If it does, a page
            // that cannot be saved leaves the user no way out of Bloom at all, because every
            // further attempt to close runs the same failing save. We deliberately don't put up a
            // dialog: the user is trying to quit, and whatever made the save fail will already
            // have been reported when it happened.
            try
            {
                var saved = SaveCurrentPageAndBook(waitForInFlightPageWork: !windowsIsShuttingDown);
                CurrentBook.RecordPendingCreatedHistoryEvent();
                // Not when Windows is shutting down, which allows us only a few seconds.
                if (saved && !windowsIsShuttingDown)
                    ReportUnwrittenBookChanges();
            }
            catch (Exception e)
            {
                NonFatalProblem.Report(
                    ModalIf.None,
                    PassiveIf.All,
                    "Bloom could not save the page you were editing as it shut down",
                    null,
                    e
                );
            }
        }

        private static string CouldNotSavePageMessage =>
            LocalizationManager.GetString(
                "Errors.CouldNotSavePage",
                "Bloom had trouble saving a page. Please report the problem to us. Then quit Bloom, run it again, and check to see if the page you just edited is missing anything. Sorry!"
            );

        private static void ReportCouldNotSavePage(Exception e)
        {
            ErrorReport.NotifyUserOfProblem(e, CouldNotSavePageMessage);
        }

        /// <summary>
        /// Write out whatever the book DOM has gained that is not on disk yet: nothing, just the one
        /// page that changed, or the whole book if something shared changed. This is the state
        /// machine's saveBook action and the second half of SaveCurrentPageAndBook, so every save
        /// makes the same decision and clears the same flags.
        ///
        /// Returns false if something needed writing and the write failed. Nothing to write is a
        /// success: disk already says what the book says.
        /// </summary>
        private bool SaveBookToDisk()
        {
            // The merge normally folds these two into its own decision, but when there was nothing
            // to merge (a null snapshot) they are the only record that something outside the page
            // is waiting to be written.
            var mustBeFull = _nextSaveMustBeFull || _pageHasUnsavedDataDerivedChange;
            if (!_bookDomHasUnwrittenChanges && !mustBeFull)
                return true;

            // A null page element with a full save is fine -- Book.SavePageToDisk only uses the
            // element for the single-page fast path.
            if (!CurrentBook.SavePageToDisk(_modifiedPageElement, mustBeFull))
            {
                // Nothing reached disk (the user has been told), so keep the flags that say the
                // book still needs writing. The next attempt must also be FULL:
                // _modifiedPageElement names one page, and the next edit will replace it with
                // whichever page that edit was on, so a per-page write would leave this page's
                // change behind for good.
                _nextSaveMustBeFull = true;
                return false;
            }
            _bookDomHasUnwrittenChanges = false;
            _nextSaveMustBeFull = false;
            _pageHasUnsavedDataDerivedChange = false;
            _modifiedPageElement = null;
            PageTemplatesApi.LastSaveTime = DateTime.Now;
            return true;
        }

        private SafeXmlElement _modifiedPageElement;

        // Whether the in-memory book has a change we have not yet written to disk. Deliberately NOT
        // the same question as "which page element changed" (_modifiedPageElement): a command whose
        // page had nothing to merge -- Add Page on a page the user never touched -- makes its change
        // entirely in its own action, so there is no modified page element to point at, yet the
        // book certainly needs writing.
        private bool _bookDomHasUnwrittenChanges;

        /// <summary>
        /// Receives a DOM (derived the browser) that combines the body of the document of the page
        /// being edited with the CSS that defines the user-defined styles. It updates the current book DOM
        /// to match whatever the browser has.
        /// </summary>
        public void UpdateBookDomFromBrowserPageContent(SafeXmlDocument docFromBrowser)
        {
            //BL-1064 (and several other reports) were about not being able to save a page. The problem appears to be that
            //this old code:
            //	CurrentBook.SavePage(_domForCurrentPage);
            //would some times ask book X to save a page from book Y.
            //We could never reproduce it at will, so this is to help with that...
            if (CurrentBook != _currentlyDisplayedBook)
            {
                Debug.Fail("This is the BL-1064 Situation");
                Logger.WriteEvent(
                    "Warning: SaveNow() with a page that is not the current book. That should be ok, but it is the BL-1064 situation (though we now work around it)."
                );
            }
            //but meanwhile, the page knows its book, so we can see if it looks like a valid book and give a helpful
            //error if, for example, it was deleted:
            try
            {
                if (!CurrentBook.IsSaveable)
                {
                    Logger.WriteEvent(
                        "Error: SaveNow() found that this book had IsSaveable=='false'"
                    );
                    Logger.WriteEvent("Book path was {0}", CurrentBook.FolderPath);
                    throw new ApplicationException(
                        "Bloom tried to save a page to a book that was not in a position to be updated."
                    );
                }
            }
            catch (ObjectDisposedException) // in case even calling CanUpdate gave an error
            {
                Logger.WriteEvent("Error: SaveNow() found that this book was disposed.");
                throw;
            }
            catch (Exception) // in case even calling CanUpdate gave an error
            {
                Logger.WriteEvent("Error: SaveNow():CanUpdate threw an exception");
                throw;
            }
            //OK, looks safe, time to save.
            var editedDom = new HtmlDom(docFromBrowser);
            // Take off what we added to the page for editing before anything reads it, not just
            // before it is saved (ProcessPageAfterEditing does it again there). Otherwise the
            // comparison of book-wide data below sees it too: a cover whose picture is book-wide
            // data (coverImage) would look changed on every visit and force a full save.
            HtmlDom.RemoveMarkupBloomAddedForEditing(
                (SafeXmlElement)
                    editedDom.RawDom.SelectSingleNode("//div[contains(@class,'bloom-page')]")
            );
            var newPageData = GetPageData(editedDom.RawDom);
            // True when something OUTSIDE the page HTML we are about to hand over wants saving: a
            // data-derived value some dialog changed, altered feature requirements, or a caller
            // that explicitly forced a full save. The page content test below cannot see any of
            // those, so they have to be kept separately. NeedToDoFullSave cannot see an emptied
            // original-copyright field either: the page it compares against is the book's locked
            // copy, which has no data-book value for the sentence, and an empty field gives none.
            var somethingElseNeedsSaving =
                _nextSaveMustBeFull
                || NeedToDoFullSave(newPageData)
                || BookCopyrightAndLicense.UserEmptiedOriginalCopyrightNotice(editedDom.RawDom);

            _nextSaveMustBeFull = CurrentBook.UpdateDomFromEditedPage(
                editedDom,
                out _modifiedPageElement,
                somethingElseNeedsSaving,
                out var anythingChanged
            );

            // The page says exactly what the book already said and nothing else is outstanding, so
            // there is nothing to write.
            if (!anythingChanged && !somethingElseNeedsSaving)
                _modifiedPageElement = null;
            else
                _bookDomHasUnwrittenChanges = true;
        }

        // If we return 'true', we need to do a complete book save, otherwise we'll just save this page.
        // The 'data-derived' nature of the license metadata means that the DataSet we were comparing was insufficient
        // to detect changes to it (BL-7518).
        // So far 'data-derived' divs are all in xmatter, so we could just always do a full save if we're on an xmatter
        // page. Unfortunately, that would take a lot of time on a large book so we need to know that something has
        // actually changed that needs saving. The hope is that if we ever add new 'data-derived' divs, changing them will
        // result in this flag being set.
        private bool NeedToDoFullSave(DataSet newPageData)
        {
            var newFeatureRequirements = BookStorage.GetRequiredVersionsString(
                CurrentBook.OurHtmlDom
            );
            return _pageHasUnsavedDataDerivedChange
                || !newPageData.SameAs(_pageDataBeforeEdits)
                || _featureRequirementsBeforeEdits != newFeatureRequirements;
        }

        internal void RequestDefaultTranslationGroupContent(ApiRequest request)
        {
            string translationGroupHtml = TranslationGroupManager.GetDefaultTranslationGroupContent(
                CurrentBook
            );
            request.ReplyWithHtml(translationGroupHtml);
        }

        /// <summary>
        /// Puts the picture into the book's folder and the image with this id on the page.
        /// Returns false if that failed; the user has then been told about the problem, and the
        /// page was not told about any new picture.
        /// </summary>
        /// <param name="source">For analytics; passed on to UpdateImageInBrowser.</param>
        public bool ChangePicture(
            string imageId,
            UrlPathString priorImageSrc,
            PalasoImage imageInfo,
            string source,
            string pageBackgroundColor = null
        )
        {
            try
            {
                Logger.WriteMinorEvent("Starting ChangePicture {0}...", (object)imageInfo.FileName);

                // REVIEW: This does a "fire and forget" call to JS. It is followed by a SaveNow() call for the sake of the thumbnail.
                var args = PageEditingModel.ChangePicture(
                    CurrentBook.FolderPath,
                    imageId,
                    priorImageSrc,
                    imageInfo,
                    pageBackgroundColor,
                    undoable: true // All image changes made here are undoable.
                );
                UpdateImageInBrowser(args, source);
                return true;
            }
            catch (Exception e)
            {
                var msg = LocalizationManager.GetString(
                    "Errors.ProblemImportingPicture",
                    "Bloom had a problem importing this image."
                );
                e.Data["ProblemImagePath"] = imageInfo.OriginalFilePath;
                ErrorReport.NotifyUserOfProblem(e, msg + Environment.NewLine + e.Message);
                return false;
            }
        }

        /// <param name="source">Where this picture came from, for analytics: see
        /// AnalyticsApi.TrackChangePicture. Every caller here is some form of paste; the image
        /// chooser and the AI image editor report their own.</param>
        public void UpdateImageInBrowser(
            PageEditingModel.ImageInfoForJavascript args,
            string source
        )
        {
            // We generally don't need to wait since we don't need to save as part of this operation.
            // If a cover image needs to be made transparent, code in version 6.5 and later takes care of that elsewhere.
            // Not saving here greatly simplifies Undo image changes for cover pages.  (BL-16330)
            GetEditingBrowser()
                .RunJavascriptFireAndForget(
                    $"workspaceBundle.getEditablePageBundleExports().changeImage({JsonConvert.SerializeObject(args)})"
                );
            // not saving, but we still want to log etc.
            AnalyticsApi.TrackChangePicture(source, CurrentBook?.ID);
            Logger.WriteEvent("ChangePicture {0}...", (object)args.src);
        }

        public void SetView(EditingView view)
        {
            _view = view;
        }

        /// <summary>
        /// Get the Browser object used for editing.
        /// </summary>
        /// <remarks>
        /// This is needed only on Linux to allow hooking up an OnBrowserClick used to work around a Mono bug.
        /// See https://issues.bloomlibrary.org/youtrack/issue/BL-6753.
        /// </remarks>
        internal Browser GetEditingBrowser()
        {
            return _view.Browser;
        }

        public IPage DeterminePageWhichWouldPrecedeNextInsertion()
        {
            if (_view != null)
            {
                var pagesStartingWithCurrentSelection = CurrentBook
                    .GetPages()
                    .SkipWhile(p => p.Id != _pageSelection.CurrentSelection.Id);
                var candidates = pagesStartingWithCurrentSelection.ToArray();
                for (int i = 0; i < candidates.Length - 1; i++)
                {
                    if (!candidates[i + 1].Required)
                    {
                        return candidates[i];
                    }
                }
                var pages = CurrentBook.GetPages();
                // ReSharper disable PossibleMultipleEnumeration
                if (!pages.Any())
                {
                    var exception = new ApplicationException(
                        String.Format(
                            @"CurrentBook.GetPages() gave no pages (BL-262 repro).
									  Book is '{0}'\r\nErrors known to book=[{1}]\r\n{2}\r\n{3}",
                            CurrentBook.NameBestForUserDisplay,
                            CurrentBook.CheckForErrors(),
                            CurrentBook.RawDom.OuterXml,
                            new StackTrace().ToString()
                        )
                    );

                    ErrorReport.NotifyUserOfProblem(
                        exception,
                        "There was a problem looking through the pages of this book. If you can send emails, please click 'details' and send this report to the developers."
                    );
                    return null;
                }
                IPage lastGuyWHoCanHaveAnInsertionAfterHim = pages.Last(p => !p.IsBackMatter);
                // ReSharper restore PossibleMultipleEnumeration
                return lastGuyWHoCanHaveAnInsertionAfterHim;
            }
            return null;
        }

        public Layout GetCurrentLayout()
        {
            return CurrentBook.GetLayout();
        }

#if TooExpensive
        public void BrowserFocusChanged()
        {
            //review: will this be too slow on some machines? It's just a luxury to update the thumbnail even when you tab to a different field
            SaveNow();
            _view.UpdateThumbnailAsync(_pageSelection.CurrentSelection);
        }
#endif

        // Client context and event id used to tell the open Copyright & License dialog that an
        // "Add this info to all images" operation has finished. These must match the constants
        // used by the React dialog (CopyrightAndLicenseDialog.tsx).
        public const string kCopyrightWebSocketContext = "copyrightAndLicense";
        public const string kCopyrightWebSocketEventId_PushedToAllImages = "pushedToAllImages";

        /// <summary>
        /// Tell the (still-open) Copyright &amp; License dialog that an "Add this info to all
        /// images" request has finished, so it can replace its "Working…" spinner with a "done"
        /// confirmation. The image-metadata POST handler calls this for every such request,
        /// whether or not the copy actually ran (e.g. the save failed or the image is not a
        /// normal image), so the dialog never waits forever. We can't signal completion from the
        /// POST response itself, which returns as soon as the save is initiated, well before the
        /// asynchronous post-save action runs.
        /// </summary>
        public void NotifyCopyrightPushedToAllImages()
        {
            _webSocketServer.SendEvent(
                kCopyrightWebSocketContext,
                kCopyrightWebSocketEventId_PushedToAllImages
            );
        }

        public void CopyImageMetadataToWholeBook(Metadata metadata)
        {
            using (var dlg = new ProgressDialogForeground()) //REVIEW: this foreground dialog has known problems in other contexts... it was used here because of its ability to handle exceptions well. TODO: make the background one handle exceptions well
            {
                dlg.ShowAndDoWork(progress =>
                    CurrentBook.CopyImageMetadataToWholeBookAndSave(metadata, progress)
                );
            }
        }

        public string GetFontAvailabilityMessage()
        {
            // REVIEW: does this ToLower() do the right thing on Linux, where filenames are case sensitive?
            var bookData = _bookSelection.CurrentSelection.BookData;
            var language1FontName = bookData.Language1.FontName;
            var name = language1FontName.ToLowerInvariant();

            if (null == FontFamily.Families.FirstOrDefault(f => f.Name.ToLowerInvariant() == name))
            {
                var serve = FontServe.GetInstance();
                if (serve.HasFamily(language1FontName))
                    return null;
                if (serve.HasFamily("Andika") && language1FontName == "Andika New Basic")
                    return null; // Andika subsumes Andika New Basic and is served for it
                var s = LocalizationManager.GetString(
                    "EditTab.FontMissing",
                    "The current selected "
                        + "font is '{0}', but it is not installed on this computer. Some other font will be used."
                );
                return String.Format(s, language1FontName);
            }
            return null;
        }

        public void ShowAddPageDialog()
        {
            // We would like to save here, but that leaves the page in a bad state in case the user cancels.
            // Usually if we want to save but not go to another page, we we call SaveNow() and then RefreshDisplayOfCurrentPage().
            // If we do that here, ShowAddPageDialog() does not bring up the dialog. So we decided to just not save here.
            // If they actually add a page, we'll save then.
            // The worst consequence is that if they add a page in a template, and then Add Page again, the thumbnail might not
            // accurately reflect the new page.
            // Usually, relevant changes will have been saved when Change Layout was turned off.
            //SaveNow();
            _view.ShowAddPageDialog();
        }

        public void ChangeBookLicenseMetaData(Metadata metadata)
        {
            // This is awkward.
            // Originally, one could only open the CopyrightAndLicenseDialog from the Edit tab. Now, one can open it from the Publish tab.
            // I wanted to introduce an event or other mechanism such that Edit and Publish could each do what they need to when
            // the dialog is closed, but CopyrightAndLicenseApi is already so entangled with EditModel, it wasn't going to be clean
            // no matter what I did. And this is simpler.

            // For Edit tab:
            if (Visible)
            {
                MergeCurrentPageThenSave(() =>
                {
                    CurrentBook.SetMetadata(metadata);
                    _pageHasUnsavedDataDerivedChange = true;
                    return _pageSelection.CurrentSelection.Id;
                });
            }
            else
            {
                CurrentBook.SetMetadata(metadata);
                // Apparently, there are two sources of truth for the book's metadata: the BookInfo object, and the dom. Sigh.
                CurrentBook.BookInfo.Save(); // Save copyright/license in meta.json; believe it or not, this doesn't happen as part of Book.Save().
                CurrentBook.Save(); // Save copyright/license in the dom.

                // Used by the Publish tab to reload the UI when the data is saved.
                _webSocketServer.SendString(
                    "bookCopyrightAndLicense",
                    "saved",
                    CurrentBook.BookInfo.Copyright
                );
            }
        }

#if __MonoCS__
        /// <summary>
        /// Flag that a page selection is currently under way.
        /// </summary>
        internal void PageSelectionStarted()
        {
            _pageSelection.StartChangingPage();
        }

        /// <summary>
        /// Flag that the current (former) page selection has finished, so it's safe to select another page.
        /// </summary>
        internal void PageSelectionFinished()
        {
            _pageSelection.ChangingPageFinished();
        }
#endif

        /// <summary>Whether Paste Page has something to paste: the last thing copied was one page.</summary>
        public bool GetClipboardHasPage()
        {
            return _copiedPageDivs != null && _copiedGame == null;
        }

        /// <summary>Whether Paste Game has something to paste: the last thing copied was a whole game.</summary>
        public bool GetClipboardHasGame()
        {
            return _copiedGame != null;
        }

        /// <summary>
        /// The pages of the game that this page is in, in order, and the Game Media pages that it uses, which can be in the
        /// game from which its author split it. Empty when the page is in none.
        /// </summary>
        private static List<IPage> GetPagesOfSameGame(IPage page)
        {
            var game = GamesOfBook.GetGameId(page);
            if (string.IsNullOrEmpty(game))
                return new List<IPage>();
            var record = GetGameOfPage(page);
            var mediaPages =
                record == null
                    ? new HashSet<string>()
                    : GamesOfBook.GetMediaPages(record).ToHashSet();
            return page
                .Book.GetPages()
                .Where(p =>
                    (GamesOfBook.GetGameId(p) == game || mediaPages.Contains(p.Id)) && !p.IsXMatter
                )
                .ToList();
        }

        /// <summary>
        /// Whether Copy Game would do something that Copy Page does not: the game has more pages than this one.
        /// </summary>
        public bool CanCopyGame(IPage page) =>
            CanCopyPage && GetPagesOfSameGame(page).Count > 1 && GetGameOfPage(page) != null;

        private static JObject GetGameOfPage(IPage page) =>
            (JObject)GamesOfBook.Read(page.Book.BookData)[GamesOfBook.GetGameId(page)];

        /// <summary>
        /// Remember all the pages of the game that this page is in, and the game itself, for Paste Game.
        /// </summary>
        public void CopyGame(IPage page)
        {
            if (!SaveCurrentPageAndBook())
                return;
            CopyPages(GetPagesOfSameGame(page), GetGameOfPage(page));
        }

        private void CopyPages(List<IPage> pages, JObject game)
        {
            // Clone, so that if the user changes the page after doing the copy, when they paste
            // they get the page as it was, not as it is now.
            _copiedPageDivs = pages
                .Select(page => (SafeXmlElement)page.GetDivNodeForThisPage().CloneNode(true))
                .ToList();
            _copiedGame = game;
            _bookPathFromCopyPage = pages[0].Book.GetPathHtmlFile();
        }

        public void CopyPage(IPage page)
        {
            // Save first, or the copy would miss any typing they have done but not yet saved
            // (BL-4512). The page being copied is always the selected one: the page list only opens
            // its context menu on the selected page, and Paste relies on that, since it inserts
            // after the current selection (see DeterminePageWhichWouldPrecedeNextInsertion).
            if (!SaveCurrentPageAndBook())
                return;
            CopyPages(new List<IPage> { page }, null);
        }

        /// <summary>
        /// Paste the previously copied page as a new page.
        /// </summary>
        /// <param name="pageToPasteAfter">This is NOT the page we are to paste!</param>
        public void PastePage(IPage pageToPasteAfter)
        {
            // false => don't need analytics on use of template pages
            OnInsertPage(
                GetCopiedPages(pageToPasteAfter.Book).Single(),
                new PageInsertEventArgs(false)
            );
        }

        /// <summary>
        /// Paste the previously copied game: all its pages, as a game of its own.
        /// </summary>
        /// <param name="pageToPasteAfter">This is NOT a page we are to paste!</param>
        public void PasteGame(IPage pageToPasteAfter)
        {
            var pages = GetCopiedPages(pageToPasteAfter.Book);
            MergeCurrentPageThenSave(() =>
            {
                var newPageId = CurrentBook.InsertGameAfter(
                    DeterminePageWhichWouldPrecedeNextInsertion(),
                    pages,
                    _copiedGame
                );
                Logger.WriteEvent("Paste Game");
                return newPageId;
            });
        }

        // The copied pages, to be inserted into this book.
        private List<IPage> GetCopiedPages(Book.Book destination)
        {
            var templateBook = destination; // default is to assume it's from the same book
            bool fromAnotherBook = templateBook.GetPathHtmlFile() != _bookPathFromCopyPage;
            if (fromAnotherBook)
            {
                // Copying from some other book. We need an actual book object, just like when we insert a page from a template,
                // at least in order to properly copy any images and styles used on the page that are not in the
                // destination book.
                // If for some reason (since renamed?) we can't get it, just do the best we can...images and styles may
                // not be right, but we can still paste the content of the page.
                templateBook =
                    _sourceCollectionsList.FindAndCreateTemplateBookByFullPath(
                        _bookPathFromCopyPage
                    ) ?? templateBook;
            }
            return _copiedPageDivs
                .Select(div => (IPage)new Page(templateBook, div, "not used", "not used", x => div))
                .ToList();
        }

        public void AdjustPageZoom(int delta)
        {
            _view.AdjustPageZoom(delta);
        }

        /// <summary>
        /// Make sure the book folder contains a current version of the video placeholder.
        /// We don't copy this to every book, since relatively few books need it,
        /// but if it's used it needs to be there so things look right when opened in a browser.
        /// I don't think our image deletion code is smart enough to detect that something a CSS
        /// file says is needed as a background should not be deleted, so I've just made this
        /// one of the image files that is never deleted once it gets added.
        /// </summary>
        public void RequestVideoPlaceHolder()
        {
            Book.Book.EnsureVideoPlaceholderFile(_bookSelection.CurrentSelection);
        }

        public void RequestWidgetPlaceHolder()
        {
            Book.Book.EnsureWidgetPlaceholderFile(_bookSelection.CurrentSelection);
        }

        // "Widgets" are HTML Activities that the user creates outside of Bloom, as distinct from our built-in activities.
        public UrlPathString AddWidgetFilesToBookFolder(string fullWidgetPath)
        {
            return WidgetHelper.AddWidgetFilesToBookFolder(CurrentBook.FolderPath, fullWidgetPath);
        }

        /// <summary>
        /// A page has told us its DOM has loaded. <paramref name="navigationNumber"/> is the
        /// navigation number from the URL it was loaded from (see GetUrlForCurrentPage), or null
        /// if its URL had none. Pages loaded any other way report too: the page layout update
        /// (BookProcessor.ProcessOnePage) loads every page of the book off-screen, and each runs
        /// the same code as the Edit tab's page. Those must not be taken for the page being
        /// edited (BL-17089), so only the load of the navigation the state machine is waiting
        /// for is acted on.
        /// </summary>
        public void HandlePageDomLoadedEvent(string pageId, string loadId, int? navigationNumber)
        {
            // Count the announcement before acting on it. A page announces itself more than once,
            // and the e2e suite has to know that the last one has been and gone before it asks
            // this tab for anything (see the editState endpoint and PageLoadAnnouncements).
            // Only announcements from pages the Edit tab loaded count: the ones the page layout
            // update's off-screen pages make say nothing about what the tab is showing.
            if (navigationNumber != null)
            {
                if (pageId != _announcedPageId)
                {
                    _announcedPageId = pageId;
                    _pageLoadAnnouncements = 0;
                }
                _pageLoadAnnouncements++;
            }

            var nowEditing = _stateMachine.ToEditing(pageId, navigationNumber);
            // Only for a notification we accepted, i.e. for the page we are now editing; see
            // PageSnapshot.AcceptSnapshotsFromLoad for why a late one must not be adopted.
            if (nowEditing)
            {
                _pageSnapshot.AcceptSnapshotsFromLoad(loadId);
                // Run whatever was queued for "the browser has a page again" (see
                // RunAfterNextPageLoad). Taken and cleared before invoking, so it fires at most
                // once even if it throws.
                var afterPageLoad = _doAfterNextPageLoad;
                _doAfterNextPageLoad = null;
                afterPageLoad?.Invoke(pageId);
                // In case the book was renamed while this page was loading, by something other
                // than a save in this tab (a save is declined while a page loads), such as work on
                // another thread.
                ShowPageAgainIfFromAnotherFolderSoon();
            }
        }

        // The one action queued by RunAfterNextPageLoad, or null.
        private Action<string> _doAfterNextPageLoad;

        /// <summary>
        /// Arrange for <paramref name="action"/> to run when the next page to finish loading in the
        /// browser has finished, if that page is <paramref name="pageId"/>. If another page loads
        /// instead, the action is dropped: it is about that page.
        ///
        /// Used by the page layout update (RunPageLayoutUpdateThenReturnToPage), which empties the
        /// editor, rewrites the book off-screen and navigates back, and by
        /// ShowPageAgainIfFromAnotherFolderThen. Both are used by the AI image editor, which
        /// must open only once that page is showing again, because
        /// EditingView.StartNavigationToEditPage can reload the whole workspace root (when Bloom is
        /// short of memory), which would destroy anything opened sooner. Only one action is held;
        /// queueing a second replaces the first.
        /// Leaving the Edit tab drops it (see OnTabAboutToChange), since no page would load to run
        /// it and the caller's page is no longer on screen.
        /// </summary>
        private void RunAfterNextPageLoad(string pageId, Action action)
        {
            _doAfterNextPageLoad = loadedPageId =>
            {
                if (loadedPageId == pageId)
                    action();
            };
        }

        // This speeds up developing brandings. It may speed up other things, but I haven't tested those.
        // Currently, branding.json changes won't be visible until you change pages (or click on the current page thumbnail)
        private void StartWatchingDeveloperChanges()
        {
            // This speeds up the process of tweaking branding files
            if (Debugger.IsAttached)
            {
                _developerFileWatcher = new FileSystemWatcher { IncludeSubdirectories = true };
                _developerFileWatcher.Path =
                    FileLocationUtilities.GetDirectoryDistributedWithApplication(
                        BloomFileLocator.BrowserRoot
                    );
                // we don't want _developerFileWatcher to fire initially, onlye when there's a change
                _developerFileWatcher.NotifyFilter = NotifyFilters.LastWrite;

                var waitingForInitialLoad = true;
                // Not async: nothing in this handler awaits anything (it delegates timing to a
                // WinForms Timer), so marking it async would just create an async-void event handler
                // whose exceptions we couldn't observe.
                _developerFileWatcher.Changed += (sender, args) =>
                {
                    // oddly, there is no way to tell the file watcher that we don't want to consider the original state of the files as "changes"
                    // so we ignore events for the first 5 seconds
                    if (waitingForInitialLoad)
                    {
                        return;
                    }
                    _weHaveSeenAJsonChange |= args
                        .Name.ToLowerInvariant()
                        .EndsWith(".json", StringComparison.Ordinal);
                    if (CurrentBook == null)
                        return;
                    // if we've been called already in the past 5 seconds, don't do it again
                    if (
                        DateTime
                            .Now.Subtract(_lastTimeWeReloadedBecauseOfDeveloperChange)
                            .TotalSeconds >= 2
                    )
                    {
                        // so it's been a long time, it's safe to do a reload as fast as possible, even if more  changes come in momentarily
                        doReload();
                        return;
                    }
                    else
                    {
                        // it's been too soon, let's reload after a bit of quiet. use a timer to call doReload()
                        // after a bit of quiet.
                        if (_developerFileWatcherQuietTimer == null)
                        {
                            _developerFileWatcherQuietTimer = new Timer();
                            _developerFileWatcherQuietTimer.Interval = 2000;
                            _developerFileWatcherQuietTimer.Tick += (sender, timerArgs) =>
                            {
                                _developerFileWatcherQuietTimer.Stop();
                                _developerFileWatcherQuietTimer = null;
                                doReload();
                            };
                            _developerFileWatcherQuietTimer.Start();
                        }
                        else
                        {
                            // we're already waiting for a quiet period, so just keep waiting. We've updated _weHaveSeenAJsonChange as needed with this latest change.
                        }
                    }
                };
                _developerFileWatcher.EnableRaisingEvents = true;
                // Deliberately fire-and-forget: this is just a one-shot timer that stops us treating
                // the initial burst of file-watcher events as real changes. Nothing depends on when
                // it completes, so there is no reason to await the resulting Task.
                Task.Delay(5000)
                    .ContinueWith(_ =>
                    {
                        waitingForInitialLoad = false;
                    });
            }
        }

        private void doReload()
        {
            _lastTimeWeReloadedBecauseOfDeveloperChange = DateTime.Now;

            // About this doing one thing for json and another for css; at the moment, I can't only
            // figure out how to do EITHER a BringBookUpToDate (make use of new json presets from branding)
            // OR actually refresh the page (make use of new css).
            //
            // Enhance: I suspect all the problems here are related to us changing the page id's each time we load, which I don't understand.
            // It may just be a mistake.
            if (_weHaveSeenAJsonChange && _currentlyDisplayedBook != null)
            {
                var pageIndex = _pageSelection.CurrentSelection.GetIndex();
                CurrentBook.BringBookUpToDate(new NullProgress());
                _view.Invoke(
                    (MethodInvoker)(
                        () =>
                        {
                            // Because BringBookUpToDate will have changed page id's, we need to rebuild the page
                            // list else the next time you click on one, that page won't be found.
                            _view.UpdatePageList(true);
                            _view.Refresh();

                            _pageSelection.SelectPage(
                                _currentlyDisplayedBook.GetPageByIndex(pageIndex)
                            );
                        }
                    )
                );
            }
            else // css, png, svg, js, etc.
            {
                CurrentBook.UpdateSupportFiles();
                if (!_view.IsDisposed && _view.IsHandleCreated)
                {
                    _view.Invoke(
                        (MethodInvoker)
                            delegate
                            {
                                SavePageAndReloadIt();
                            }
                    );
                }
            }
            _weHaveSeenAJsonChange = false;
        }
    }
}
