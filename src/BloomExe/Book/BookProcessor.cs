using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Edit;
using Bloom.ImageProcessing;
using Bloom.MiscUI;
using Bloom.Publish;
using Bloom.ToPalaso;
using Bloom.web;
using L10NSharp;
using SIL.Progress;

namespace Bloom.Book
{
    /// <summary>
    /// What a book's recorded page layout update level says about its pages
    /// (BookProcessor.RecordedPageLayoutState).
    /// </summary>
    public enum PageLayoutState
    {
        /// <summary>The update has run at our level, and nothing has changed the layout since.</summary>
        UpToDate,

        /// <summary>The update has not run at our level: an older Bloom last saved the book.</summary>
        Behind,

        /// <summary>The pages' layout has changed since the update last ran (a new page size,
        /// orientation or appearance). The book is behind, too.</summary>
        Changed,
    }

    /// <summary>
    /// Runs, off-screen, the same page layout update that a user gets by opening a book in the Edit
    /// tab and visiting every page, but without disturbing the live UI. It is driven by the
    /// external/process-book API and used by BloomBridge to finish a freshly-generated
    /// book whose raw HTML "isn't quite right" yet. Before the per-page work it also shrinks any
    /// oversized images BloomBridge wrote straight to the book folder, since those never passed
    /// through Bloom's normal image import.
    ///
    /// Why a real browser is needed: when an editable page loads, the editing JavaScript
    /// (bloomEditing.ts bootstrap/SetupElements) measures and mutates the DOM — image sizing,
    /// canvas-element layout, font auto-fit, etc. We load each page into an off-screen WebView2, let
    /// that initialization run, pull the resulting DOM back out, and save it through the normal
    /// editing save path (Book.UpdateDomFromEditedPage), which strips editing markup and extracts
    /// metadata. This mirrors the publish tab's off-screen page-check browser
    /// (PublishHelper.GetOrCreatePageChecksBrowser).
    /// </summary>
    /// <remarks>
    /// Besides BloomBridge (via the external/process-book API), this is what the Collection tab's
    /// "Update Book" command runs (CollectionModel.BringBookUpToDate): the whole-book migrations
    /// alone leave undone everything the editing JavaScript does to a page, so users used to be told
    /// to "go to the Edit tab and click on each page" (BL-16595). Doing that here, off-screen, is
    /// also safer than driving the live editor through the pages: the capture below waits for the
    /// page's asynchronous changes to finish and captures on a later timer tick, so it can never save
    /// a page halfway through them. The live save path, triggered the instant a page loaded, could (BL-16870).
    /// </remarks>
    public static class BookProcessor
    {
        // Generous per-page limit; this is a background automation step, not interactive editing.
        // Must stay comfortably above kExternalCaptureMaxWaitMs in pageContentCapturePolicy.ts (the
        // browser's own cap on waiting for a page's asynchronous changes before it captures or gives up),
        // or we would time out on a slow page just before the browser reported it.
        private const int kReadyTimeoutMs = 60000;

        // How much of the progress bar the whole-book update (BringBookUpToDate) gets; the pages get
        // the rest. The whole-book update's image passes each report their own 0-100, so without a
        // share of its own the bar would run nearly to the end and then drop back for the pages.
        private const int kWholeBookPercent = 5;

        // A <meta> in the book's HTML recording the BookStorage.kPageLayoutUpdateLevel this book's
        // pages have successfully been brought to, alongside maintenanceLevel and
        // mediaMaintenanceLevel. Anything that changes the pages' layout sets it to
        // kPageLayoutChangedLevel (RecordPageLayoutChanged), so it also says whether the recorded
        // measurements still fit. See NeedsPageLayoutUpdate.
        internal const string kPageLayoutUpdateLevelMeta = "pageLayoutUpdateLevel";

        // The page layout update level recorded when something changes the pages' layout (a new page
        // size or orientation, a new appearance, a spreadsheet import), until the update has run.
        // It is below every real level, so every Bloom, older ones and the harvester included, sees
        // that the book needs the update. Unlike a missing level or 0, which a book from an older
        // Bloom has, it says that the book's layout changed, so the book must be brought up to date
        // before it is shown with all its pages or sent anywhere (IsPageLayoutChangeRecorded).
        internal const int kPageLayoutChangedLevel = -1;

        /// <summary>
        /// True while an automatic page layout update (UpdatePageLayoutIfNeededThen) is rewriting
        /// <paramref name="book"/> on another thread. Nothing else may read or change the book then.
        /// </summary>
        public static bool IsPageLayoutUpdateUnderway(Book book)
        {
            if (book == null)
                return false;
            lock (s_automaticPageLayoutUpdateLock)
                return s_automaticPageLayoutUpdateUnderway.Contains(book.ID);
        }

        // Books whose automatic page layout update has been started and has not yet finished. While a
        // book is here, its pass owns it: the pass rebuilds the book on a background thread, and
        // anything else that brought the book up to date meanwhile would do so at the same time.
        // Keyed by book id. Guarded by s_automaticPageLayoutUpdateLock.
        private static readonly HashSet<string> s_automaticPageLayoutUpdateUnderway =
            new HashSet<string>();
        private static readonly object s_automaticPageLayoutUpdateLock = new object();

        /// <summary>
        /// Shrink any oversized images sitting in the book folder, bring the book structurally up to
        /// date (xmatter/layout migrations; this also ensures the needed CSS file links are present,
        /// and on save the actual CSS files), then run the page layout update over every page and
        /// save the result to disk. Returns the number of pages processed.
        ///
        /// All-or-nothing for the HTML: a failure on any page (capture error or timeout) throws and
        /// the save at the end is skipped, so none of the page layout update is persisted. The caller
        /// (external/process-book) surfaces this as an error so BloomBridge can re-run, rather than
        /// leaving a half-processed book on disk. (The up-front image shrink is the one exception:
        /// it rewrites image files in place before the page loop, and a later failure does not undo
        /// it -- harmless, since a re-run simply finds those images already small enough.)
        ///
        /// Can run on any thread (and the caller runs it on a background thread so the UI stays responsive):
        /// the WebView2 it drives lives on the OffScreenBrowser's own dedicated thread, and this method just
        /// blocks on it. The book, however, must not be touched by another thread while we process it.
        ///
        /// When <paramref name="fitImageTextSplits"/> is true, origami image/text pages have their
        /// split auto-fit: two-pane pages with one illustration in the first pane and one text block in
        /// the second (both image-above-text and image-left-of-text), plus top-to-bottom stacks of
        /// three or more panes holding one illustration and text in the rest -- text above / picture /
        /// text below and the like. Each divider moves to the size the content actually calls for, in
        /// either direction, but never so far that text overflows, and never past the point where the
        /// illustration already fills the relevant page dimension (beyond which a bigger pane is only
        /// whitespace). This uses the real off-screen browser layout (no font/text estimation); see
        /// fitImageOverTextSplits() in bloomEditing.ts.
        ///
        /// <paramref name="progress"/>, if given, receives the percent done on its indicator (if it
        /// has one) as the passes advance, so a determinate progress dialog can show where we are,
        /// and any warning or error. It deliberately gets none of the status text the whole-book
        /// update and its per-image passes write ("Updating pages...", one line per image), nor a
        /// per-page message: the bar already shows how far along we are, and those lines just fill
        /// the dialog's log (BL-16893). A caller that wants the dialog to say what is happening
        /// writes that itself before calling (see UpdatePageLayoutIfNeededThen). It may be called on
        /// whatever thread this runs on; the progress objects we use marshal for themselves.
        ///
        /// <paramref name="textFitProblems"/>, if given, receives an entry for each page that has text
        /// that does not fit, or that could not be checked for it. (The marks that show this in the
        /// Edit tab are not saved in the book by this pass.)
        ///
        /// A page that fails throws a PageProcessingException, which says which page.
        /// </summary>
        public static int ProcessBook(
            Book book,
            bool fitImageTextSplits = false,
            IProgress progress = null,
            List<PageTextFit> textFitProblems = null
        )
        {
            // Drop the status lines (see the summary); the percent, warnings and errors still get
            // through. A NullProgress is left as it is: wrapping it would make it look like
            // somewhere to report to (MigrateToMediaLevel1ShrinkLargeImages checks for exactly that),
            // and a caller's own instance may carry state we must not lose (e.g. CancelRequested on
            // PdfMaker.CancellableNullProgress).
            if (progress == null)
                progress = new NullProgress();
            else if (!(progress is NullProgress))
                progress = new QuietStatusProgress(progress);
            // 1. Structural "make it right" pass. Besides migrations, this ensures stylesheet links
            //    (and, when we Save below, the actual CSS files) that BloomBridge's raw HTML may
            //    be missing. See BookStorage.EnsureHasLinksToStylesheets.
            // Log the book's identity so a developer can replay this exact run without BloomBridge,
            // e.g.  POST http://localhost:<port>/bloom/api/external/process-book  {"id":"<id>"}
            // (The book must not be open in the Edit or Publish tab.) The id is the book's bookInstanceId.
            Log(
                $"book id={book.ID} folder=\"{book.FolderPath}\" title=\"{book.NameBestForUserDisplay}\""
            );

            // Creating the off-screen WebView2 controls below can yank the OS foreground onto Bloom,
            // popping it in front of whatever the user (or the external tool that invoked
            // process-book, e.g. BloomBridge) was looking at. This is a background processing step, so
            // it has no business stealing focus. Remember who held the foreground up front and hand it
            // back whenever a browser steals it (see RestoreForeground in the per-page loop and below).
            // We capture this ONCE: every RestoreForeground call aims at this same original window, so
            // if Bloom grabs the foreground again on a later page we still hand it back to where it
            // started. (Re-capturing mid-batch would be wrong: by then Bloom itself often holds the
            // foreground, so we'd "restore" to Bloom's own window.)
            var priorForeground = ProcessExtra.GetForegroundWindow();

            // BloomBridge writes book folders straight to disk, bypassing the normal add-image import
            // path that would otherwise have already shrunk any oversized image. The usual catch-all,
            // BookStorage.MigrateToMediaLevel1ShrinkLargeImages, won't help here: the bridge HTML
            // already carries a modern maintenance level, so BringBookUpToDate below treats that
            // migration as already done and skips it. So we do the shrink ourselves, unconditionally
            // (not gated by mediaMaintenanceLevel), and it must come BEFORE BringBookUpToDate so that
            // the off-screen page layout update measures and lays out against the final, already-shrunk
            // images. (This used to have a second reason -- keeping the migration from creating its
            // modal progress dialog on this background thread, which WinForms forbids. Since BL-16646
            // the migration only creates that dialog when it is already on the UI thread, and reports
            // through the caller's IProgress otherwise, so it could no longer do that here anyway and
            // only the layout reason remains.)
            if (ImageUtils.NeedToShrinkImages(book.FolderPath))
            {
                Log("shrinking oversized images in the book folder");
                var shrinkTimer = Stopwatch.StartNew();
                ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                    book.FolderPath,
                    new List<string>(),
                    new NullProgress()
                );
                Log($"done shrinking images ({shrinkTimer.ElapsedMilliseconds}ms)");
            }

            // The whole-book update reports its own 0-100 (its image passes each run the bar to near
            // the end), so give it only the start of the bar and the pages the rest; otherwise the bar
            // shoots up and then drops back when the pages start.
            book.BringBookUpToDate(
                progress is NullProgress
                    ? progress
                    : new QuietStatusProgress(progress, 0, kWholeBookPercent)
            );

            // 2. Page layout update.
            // A book with structural errors cannot be shown for editing (the Edit tab displays an error
            // page instead), so there is nothing meaningful the per-page pass could do for it; the
            // whole-book update above (which has already saved) is all it gets.
            var errors = book.CheckForErrors();
            if (!string.IsNullOrEmpty(errors))
            {
                Log($"skipping the page layout update because the book has errors: {errors}");
                return 0;
            }
            var pages = book.GetPages().Where(p => p != null).ToList();
            Log(
                $"starting page layout update of {pages.Count} pages (ckeditor stripped off-screen)"
            );

            var pageIndex = 0;

            // Process the pages with an off-screen browser that lives on its own dedicated thread, so we
            // can drive it with blocking calls that never pump the main UI message loop.
            //
            // The browser loads the pages one after another into the same control, so its renderer keeps
            // the compiled editing bundle from one page to the next; a new renderer for every page roughly
            // doubles the time per page. See LoadPageForEditing for what that requires.
            using (var browser = new OffScreenBrowser())
            {
                try
                {
                    // If realizing the off-screen browser pulled Bloom to the front, put the previous window
                    // back so we keep processing quietly in the background.
                    RestoreForeground(priorForeground);

                    foreach (var page in pages)
                    {
                        pageIndex++;
                        var pageIdentity = PageIdentity.Of(page, pageIndex);
                        PageTextFit textFit;
                        try
                        {
                            textFit = ProcessOnePage(
                                book,
                                browser,
                                page,
                                pageIdentity,
                                fitImageTextSplits
                            );
                        }
                        catch (Exception e)
                        {
                            throw new PageProcessingException(pageIdentity, e);
                        }
                        if (textFit.IsWorthReporting)
                            textFitProblems?.Add(textFit);

                        // We deliberately do NOT write a per-page status message here. The progress
                        // dialog is determinate, so the percent bar already shows how far we are; a
                        // "Updating page N of M" line per page just fills the log with dozens of
                        // near-identical lines that duplicate the bar (BL-16852).
                        if (progress.ProgressIndicator != null)
                            progress.ProgressIndicator.PercentCompleted =
                                kWholeBookPercent
                                + pageIndex * (100 - kWholeBookPercent) / pages.Count;
                        Log($"page {pageIndex}/{pages.Count} [{page.Id}] done");
                    }
                }
                finally
                {
                    // Final safety net: make sure we leave the foreground where we found it, even if a
                    // page threw partway through the batch.
                    RestoreForeground(priorForeground);
                }
            }

            // Record that this book has been brought to the current page layout update level, so
            // NeedsPageLayoutUpdate can tell it need not be done again unless we bump that level or the
            // pages' layout changes. Only reached when every page succeeded (a failure throws before
            // here), so we never claim a half-done book is done.
            RecordPageLayoutUpdateDone(book.OurHtmlDom);

            // 3. One full save now that every page's in-memory DOM (and the record above) has been updated.
            book.Save();
            if (progress.ProgressIndicator != null)
                progress.ProgressIndicator.PercentCompleted = 100;

            Log($"DONE: {pages.Count} pages");
            return pages.Count;
        }

        /// <summary>
        /// True if the page layout update (ProcessBook's off-screen pass over the pages) should be run on
        /// this book before it is edited or published. A book records the page layout update level
        /// its pages have been brought to; this catches the books that are behind: old books, books
        /// from before an update we have since added, and books whose pages' layout has changed since
        /// (a new page size or appearance records kPageLayoutChangedLevel; see
        /// RecordPageLayoutChanged).
        ///
        /// It is "needed" when the recorded level is missing, unreadable, or below
        /// BookStorage.kPageLayoutUpdateLevel.
        ///
        /// Note that this deliberately does NOT compare Bloom versions. Version numbers are not
        /// comparable across channels (release, alpha and BetaInternal use different sequences), and
        /// keying off them would reprocess every book on every build instead of only when we change
        /// something that matters.
        ///
        /// Returns false for a book we could not usefully process anyway: one we cannot save (e.g. a
        /// Team Collection book not checked out — EnsureUpToDate would refuse it too), or one with
        /// structural errors (it would show an error page rather than editable pages).
        /// </summary>
        public static bool NeedsPageLayoutUpdate(Book book)
        {
            if (book == null || !book.IsSaveable)
                return false;
            if (!string.IsNullOrEmpty(book.CheckForErrors()))
                return false;

            return RecordsPageLayoutNotUpToDate(book.OurHtmlDom);
        }

        /// <summary>
        /// True if <paramref name="dom"/> records that its pages are not up to date: either their
        /// layout has changed since the update last ran (PageLayoutState.Changed), or the update has
        /// not run at our level, because the level is missing, unreadable or below
        /// BookStorage.kPageLayoutUpdateLevel (PageLayoutState.Behind). This reads one meta element,
        /// so a caller that runs often can ask it before the more expensive checks in
        /// NeedsPageLayoutUpdate; when it is false, NeedsPageLayoutUpdate is false too.
        /// </summary>
        internal static bool RecordsPageLayoutNotUpToDate(HtmlDom dom) =>
            RecordedPageLayoutState(dom) != PageLayoutState.UpToDate;

        /// <summary>
        /// What the page layout update level that <paramref name="dom"/> records says about its
        /// pages, read from its one meta element. A missing or unreadable level counts as never
        /// done (Behind).
        /// </summary>
        internal static PageLayoutState RecordedPageLayoutState(HtmlDom dom)
        {
            if (!int.TryParse(dom.GetMetaValue(kPageLayoutUpdateLevelMeta, "0"), out var level))
                level = 0;
            if (level == kPageLayoutChangedLevel)
                return PageLayoutState.Changed;
            return level < BookStorage.kPageLayoutUpdateLevel
                ? PageLayoutState.Behind
                : PageLayoutState.UpToDate;
        }

        /// <summary>
        /// Record in <paramref name="dom"/> that the pages' layout has changed (a new page size or
        /// orientation, or a new appearance), so the measurements the page layout update records no
        /// longer fit and the book needs the update again. Records kPageLayoutChangedLevel.
        /// </summary>
        internal static void RecordPageLayoutChanged(HtmlDom dom)
        {
            dom.UpdateMetaElement(
                kPageLayoutUpdateLevelMeta,
                kPageLayoutChangedLevel.ToString(CultureInfo.InvariantCulture)
            );
        }

        /// <summary>
        /// True if <paramref name="dom"/> records that its pages' layout has changed since the page
        /// layout update last ran (RecordPageLayoutChanged), as opposed to a book that is behind only
        /// because an older Bloom last saved it.
        /// </summary>
        internal static bool IsPageLayoutChangeRecorded(HtmlDom dom) =>
            RecordedPageLayoutState(dom) == PageLayoutState.Changed;

        /// <summary>
        /// True if the book records a page layout update level higher than this Bloom knows how to
        /// produce. A missing or unreadable level is not "above ours"; NeedsPageLayoutUpdate already
        /// treats that as never done, which is the safe answer.
        /// </summary>
        internal static bool RecordsPageLayoutUpdateLevelAboveOurs(HtmlDom dom)
        {
            var recorded = dom.GetMetaValue(kPageLayoutUpdateLevelMeta, "");
            return int.TryParse(recorded, out var level)
                && level > BookStorage.kPageLayoutUpdateLevel;
        }

        /// <summary>
        /// If the book records a page layout update level HIGHER than this Bloom knows how to
        /// produce, bring the record down to ours. Called as we save a book (BookStorage.Save).
        /// </summary>
        /// <remarks>
        /// A newer Bloom may have taken the book past what our editing JavaScript does. The moment we
        /// write the book ourselves we may have added or changed pages that its extra updates would
        /// have handled, so the book is no longer really at that level -- but the recorded level would
        /// tell the newer Bloom there was nothing to do, and the pages we touched would stay behind
        /// for good. Recording our own level instead makes that Bloom see that the book needs updating and run its
        /// update again. Deliberately one-way: a level at or below ours is left alone, because raising
        /// it would claim work we never did.
        /// </remarks>
        internal static void ClampPageLayoutUpdateLevelToOurs(HtmlDom dom)
        {
            if (!RecordsPageLayoutUpdateLevelAboveOurs(dom))
                return;
            dom.UpdateMetaElement(
                kPageLayoutUpdateLevelMeta,
                BookStorage.kPageLayoutUpdateLevel.ToString(CultureInfo.InvariantCulture)
            );
        }

        /// <summary>
        /// The one sentence the progress dialog shows while a book is being brought up to date,
        /// whether the user asked for it ("Update Book") or Bloom decided it needed it. It is all the
        /// user needs: the bar above it says how far along we are, and what the individual passes
        /// are called is of no interest to anyone but us (BL-16893).
        /// </summary>
        public static string HousekeepingMessage =>
            LocalizationManager.GetString(
                "BookProcessor.HousekeepingMessage",
                "Please wait while Bloom does some housekeeping on your book..."
            );

        /// <summary>
        /// Names the single EmbeddedSimpleProgressDialog that App.tsx renders at the top level of
        /// Bloom's UI. Both the ways of bringing a book up to date open that one dialog: it has to
        /// live above the tabs because the Edit tab empties its own page while the work runs, and
        /// being there also means its backdrop covers the whole of Bloom.
        /// </summary>
        private const string kUpdateBookProgressDialogId = "updateBook";

        /// <summary>
        /// Send everything reported to <paramref name="progress"/> to Bloom's log as well as to the
        /// dialog. The compact dialog deliberately shows only its one sentence (plus any warning or
        /// error), so without this the stage messages a book update reports would be seen by nobody
        /// and kept nowhere -- and they are exactly what you want when a user reports that an update
        /// went wrong. The per-image and per-page status lines never reach here at all; those are
        /// logged by QuietStatusProgress, which is what drops them.
        /// </summary>
        public static void AlsoLogProgressMessages(IWebSocketProgress progress)
        {
            if (progress is WebSocketProgress webSocketProgress)
                webSocketProgress.LogAllMessages = true;
        }

        /// <summary>
        /// The props that open that dialog. Shared so that the automatic update and the Collection
        /// tab's "Update Book" command cannot drift apart: to the user they are the same operation,
        /// one asked for and one not.
        /// </summary>
        public static DynamicJson MakeUpdateBookProgressProps()
        {
            var props = new DynamicJson();
            dynamic props1 = props;
            props1.which = kUpdateBookProgressDialogId;
            // Reuse the "Update Book" label for both.
            props1.title = LocalizationManager.GetString(
                "CollectionTab.BookMenu.UpdateFrontMatterToolStrip",
                "Update Book"
            );
            props1.titleColor = "white";
            props1.titleBackgroundColor = Palette.kBloomBlueHex;
            props1.message = HousekeepingMessage;
            return props;
        }

        /// <summary>
        /// Run the page layout update on <paramref name="book"/> if NeedsPageLayoutUpdate says it
        /// needs it, behind the top-level progress dialog, and then run <paramref name="doAfter"/>. Called
        /// from the Edit tab (EditingModel.RunPageLayoutUpdateThenReturnToPage), when a Publish tool
        /// is chosen (PublishApi, publish/switchingPublishMode), and before a book is sent out of
        /// Bloom (UpdateChangedPageLayoutThen).
        ///
        /// <paramref name="doAfter"/> runs whether or not there was anything to do -- the caller has
        /// a page to get back to either way. The one exception is a call made while a pass on this
        /// book is already running: that call does nothing, and only the running pass's doAfter
        /// runs. It always runs on the UI thread, after the API request that called us has returned
        /// (BloomApiHandler.RunOffTheApiLock): when the dialog closes if the pass runs, otherwise at
        /// once.
        ///
        /// Returns true if a pass on this book is now running, whether this call started it or an
        /// earlier one did; false if there was nothing to do.
        ///
        /// Nothing here blocks. The heavy work is on the dialog's background worker, because
        /// ProcessBook drives its own off-screen browser thread and the pages it loads call back
        /// into Bloom's API server, so it must not run on the UI thread; this is exactly what the
        /// "Update Book" command it shares ProcessBook with does.
        /// </summary>
        public static bool UpdatePageLayoutIfNeededThen(
            Book book,
            BloomWebSocketServer webSocketServer,
            Action doAfter
        )
        {
            // The dialog reports itself closed on one of the API server's threads, and our callers
            // go on to touch the UI.
            void DoAfterOnUiThread() => BloomApiHandler.RunOffTheApiLock(doAfter);

            // A pass on this book is already running (a second click on a Publish tool, say). Leave
            // it to that pass, whose own doAfter brings its caller back when it is done. Check this
            // before anything reads the book: that pass is rewriting it on another thread.
            lock (s_automaticPageLayoutUpdateLock)
            {
                if (s_automaticPageLayoutUpdateUnderway.Contains(book.ID))
                    return true;
            }
            // Nothing to do, but the caller still has its page to get back to. A book whose last
            // update failed still needs one, so it gets another try here: most failures users see
            // are transient.
            if (!NeedsPageLayoutUpdate(book))
            {
                DoAfterOnUiThread();
                return false;
            }
            lock (s_automaticPageLayoutUpdateLock)
            {
                if (!s_automaticPageLayoutUpdateUnderway.Add(book.ID))
                    return true;
            }

            // Deliberately not awaited: this returns as soon as the dialog is open, not when the
            // work is done, so awaiting it would tell us nothing. doAfter is how we learn it finished.
            //
            // We do have to watch it fail, though. That method is `async Task` with no await in its
            // own body, so if opening the dialog throws -- the websocket send -- the exception lands
            // in the returned task instead of being thrown here, and simply discarding the task would
            // swallow it. Our callers have already emptied the editor and doAfter is the only thing
            // that puts a page back, so losing it would leave the user looking at a blank Edit tab
            // with no dialog and no error: the very thing ReturnToPageAfterPageLayoutUpdate exists to avoid.
            BrowserProgressDialog
                .DoWorkWithProgressDialogAsync(
                    webSocketServer,
                    MakeUpdateBookProgressProps(),
                    (progress, worker) =>
                    {
                        AlsoLogProgressMessages(progress);
                        try
                        {
                            ProcessBook(book, progress: new WebProgressAdapter(progress));
                        }
                        catch (Exception e)
                        {
                            // Make sure the details reach the log; the dialog shows the message to the user.
                            //
                            // Pages that were processed before the failure stay updated in the book's
                            // in-memory DOM on purpose. A page is replaced only after its capture
                            // succeeded, and each replaced page is a complete, correctly migrated page,
                            // exactly what visiting it in the Edit tab produces, so a later ordinary save
                            // persisting some migrated pages alongside unmigrated ones loses nothing: that
                            // mixture is just the state every book was in before this feature. And since
                            // the level is recorded only when every page succeeded, NeedsPageLayoutUpdate stays
                            // true and a later run finishes the rest. (BloomBridge's process-book gets its
                            // all-or-nothing behavior by reloading its own separate book object; the live
                            // book has no need of that.)
                            SIL.Reporting.Logger.WriteError(
                                "Automatic page update failed for " + book.NameBestForUserDisplay,
                                e
                            );
                            // doAfter still runs when the user closes the dialog: whatever they
                            // were doing (editing, publishing, sending the book) goes ahead with
                            // the book as it is, so tell them what that may mean.
                            progress.MessageWithoutLocalizing(
                                "Something went wrong: " + e.Message,
                                ProgressKind.Error
                            );
                            progress.MessageWithoutLocalizing(
                                UpdateFailedMessage,
                                ProgressKind.Warning
                            );
                        }
                        finally
                        {
                            NoteAutomaticPageLayoutUpdateFinished(book);
                        }
                        // A warning or error can reach the dialog as a message, without stopping the
                        // run (HaveProblemsBeenReported covers Warning, Error and Fatal alike), and a
                        // failure above reports both. Returning false here would close the dialog the
                        // instant the work finished, so the user would never get to read them. Keep
                        // the dialog up instead.
                        return Task.FromResult(progress.HaveProblemsBeenReported);
                    },
                    doWhenDialogCloses: DoAfterOnUiThread
                )
                .ContinueWith(
                    t =>
                    {
                        SIL.Reporting.Logger.WriteError(
                            "Could not show the update dialog for " + book.NameBestForUserDisplay,
                            t.Exception
                        );
                        // Get the user's page back rather than leaving the editor empty.
                        NoteAutomaticPageLayoutUpdateFinished(book);
                        DoAfterOnUiThread();
                    },
                    TaskContinuationOptions.OnlyOnFaulted
                );
            return true;
        }

        /// <summary>
        /// Shown under the error when the automatic page layout update fails. Whatever started the
        /// update still goes ahead once the dialog closes, so the user needs to know that the book's
        /// pages, and anything made from them, may not look right.
        /// </summary>
        internal static string UpdateFailedMessage =>
            LocalizationManager.GetString(
                "BookProcessor.UpdateFailedContinuing",
                "Bloom could not finish bringing this book up to date. You can carry on, but some pages may not look right, including in anything you publish or share from this book. Bloom will try the update again later."
            );

        /// <summary>
        /// Before <paramref name="book"/> is sent out of Bloom (a BloomPack, a .bloomSource, a Team
        /// Collection check-in), bring its pages up to date if it records that their layout has
        /// changed since the update last ran (IsPageLayoutChangeRecorded), then run
        /// <paramref name="doAfter"/>. A book that is behind only because an older Bloom last saved
        /// it is sent as it is, as it always has been; the Bloom that receives it updates it when it
        /// needs to.
        ///
        /// The update runs as UpdatePageLayoutIfNeededThen runs it, and doAfter runs as described
        /// there: on the UI thread, at once when there is nothing to do, otherwise when the dialog
        /// closes. doAfter runs even if the update failed, so a failure never stops
        /// the book being sent; the dialog has told the user what that may mean (UpdateFailedMessage).
        ///
        /// Returns true if an update is now running.
        /// </summary>
        public static bool UpdateChangedPageLayoutThen(
            Book book,
            BloomWebSocketServer webSocketServer,
            Action doAfter
        )
        {
            if (!IsPageLayoutChangeRecorded(book.OurHtmlDom))
            {
                BloomApiHandler.RunOffTheApiLock(doAfter);
                return false;
            }
            return UpdatePageLayoutIfNeededThen(book, webSocketServer, doAfter);
        }

        private static void NoteAutomaticPageLayoutUpdateFinished(Book book)
        {
            lock (s_automaticPageLayoutUpdateLock)
                s_automaticPageLayoutUpdateUnderway.Remove(book.ID);
        }

        /// <summary>
        /// Record in <paramref name="dom"/> that the book's pages are at the current page layout
        /// update level. Written just before ProcessBook's final Save, so it is persisted with it.
        /// Also used by BookStarter for a new book made from one of our own templates, which has
        /// nothing for the pass to do.
        /// </summary>
        internal static void RecordPageLayoutUpdateDone(HtmlDom dom)
        {
            dom.UpdateMetaElement(
                kPageLayoutUpdateLevelMeta,
                BookStorage.kPageLayoutUpdateLevel.ToString(CultureInfo.InvariantCulture)
            );
            // Pre-release 6.5 builds recorded this under other names; nothing reads those.
            dom.RemoveMetaElement("browserMaintenanceLevel");
            dom.RemoveMetaElement("browserMaintenanceLayout");
        }

        /// <summary>
        /// Hand the OS foreground back to <paramref name="priorForeground"/> if the off-screen browser
        /// stole it for Bloom. No-op if we never knew the prior window or it still holds the foreground,
        /// so we don't gratuitously flip windows around. Critically, we only restore when Bloom itself
        /// currently holds the foreground: if some other application now holds it, the user has switched
        /// away on purpose and we must not yank focus back out from under them.
        /// </summary>
        private static void RestoreForeground(IntPtr priorForeground)
        {
            if (priorForeground == IntPtr.Zero)
                return;
            var currentForeground = ProcessExtra.GetForegroundWindow();
            if (currentForeground == priorForeground)
                return; // already where we want it
            if (!ProcessExtra.IsWindowInCurrentProcess(currentForeground))
                return; // user has moved on to another app; leave their choice alone
            ProcessExtra.SetForegroundWindow(priorForeground);
        }

        // Write a process-book diagnostic line to BOTH the terminal (Bloom's stdout is piped to the
        // `go` dev terminal) and the Bloom log file, so progress is visible live and after the fact.
        private static void Log(string message)
        {
            var line = "[process-book] " + message;
            Console.WriteLine(line);
            SIL.Reporting.Logger.WriteEvent(line);
        }

        /// <summary>
        /// Load one page off-screen, let its own code lay it out, and put the result in the book.
        /// Returns whether its text fits.
        /// </summary>
        private static PageTextFit ProcessOnePage(
            Book book,
            OffScreenBrowser browser,
            IPage page,
            PageIdentity pageIdentity,
            bool fitImageTextSplits
        )
        {
            LoadPageForEditing(book, browser, page);

            // Ask the bundle to gather the (now browser-processed) page content. It stashes the
            // result on window for us to poll, rather than posting to the live editView API (which
            // would feed the live EditingModel and corrupt the live editor's state).
            // The boolean tells the bundle whether to auto-fit simple image/text origami splits before
            // capturing (see fitImageOverTextSplits in bloomEditing.ts).
            // Fire-and-forget: capture is asynchronous (it stashes onto window.__bloomExternalPageContent
            // when it finishes) and we poll for that below, so there is no result to wait for here.
            browser.RunJavascriptFireAndForget(
                $"window.editablePageBundle.captureContentForExternalProcessing({(fitImageTextSplits ? "true" : "false")})"
            );

            var captured = WaitForJavascriptResult(
                browser,
                "window.__bloomExternalPageContent || ''",
                "the page content to be captured",
                page.Id
            );

            if (captured.StartsWith("ERROR:", StringComparison.Ordinal))
            {
                throw new ApplicationException(
                    $"process-book: failed to capture page {page.Id}: {captured}"
                );
            }

            var textFit = PageTextFit.FromCapturedContent(
                pageIdentity,
                captured,
                out var pageContent
            );
            var editedDom = EditingModel.GetEditedPageDomFromBrowserContent(pageContent);
            // Force a full update so shared/derived data (titles, metadata) is sucked in, matching
            // what the live editor does when leaving a page that changed such data. We delay the
            // actual write to disk until a single Book.Save() after all pages are processed.
            book.UpdateDomFromEditedPage(
                editedDom,
                out _,
                needToDoFullSave: true,
                anythingChanged: out _
            );
            return textFit;
        }

        /// <summary>
        /// Load one page off-screen as the Edit tab would show it, and wait until its own code has laid
        /// it out.
        /// </summary>
        internal static void LoadPageForEditing(Book book, OffScreenBrowser browser, IPage page)
        {
            var dom = book.GetEditableHtmlDomForPage(page);
            // So the page's relative links (images, css) resolve against the book folder.
            dom.BaseForRelativePaths = book.FolderPath;

            // Off-screen processing never types into the page, so CKEditor (the rich-text editor
            // that AddJavaScriptForEditing injects for the live editor) is pure dead weight here:
            // ~346KB of script to download/parse into each fresh renderer, plus an editor instance
            // attached to every editable field during bootstrap(). None of it affects the load-time
            // DOM changes we capture. Strip the ckeditor <script> so it never loads; bootstrap()'s
            // existing `typeof CKEDITOR === "undefined"` guard then skips all the attachment work.
            var ckeditorScripts = dom.SafeSelectNodes("//script[contains(@src,'ckeditor')]");
            foreach (var script in ckeditorScripts)
                script.ParentNode?.RemoveChild(script);

            // Frame == "Editing View is updating single displayed page": serves the page as-is.
            // (Unlike JustCheckingPage, it does not swap videos for placeholder images.)
            //
            // We navigate WITHOUT waiting for the 'load' event, which is unreliable for a full editing page
            // loaded off-screen: the editing bundle opens the edit WebSocket channel and fires editView/* API
            // calls on load, and we have observed document.readyState getting stuck at "interactive" (load
            // never firing) even though bootstrap()/SetupElements() has fully run and there are no pending
            // sub-resources. Waiting for 'load' would just burn the whole timeout. Instead we fire the
            // navigation and then poll for __bloomEditablePageReady, which is the signal we actually care
            // about (the load-time DOM changes are in place). The browser is already ready to navigate (the
            // OffScreenBrowser blocked until it was) so there is no ready-wait to do here.
            //
            // The browser may still be showing the previous page, and the navigation call returns before
            // the new document replaces it, so polling straight away would find that page's handshake
            // globals already set and capture it a second time. Clear them first. Nothing on that old
            // page sets them again: the ready flag is set once, as it loads, and the content only when
            // asked to capture.
            browser.RunJavascript(
                "window.__bloomEditablePageReady = false; window.__bloomExternalPageContent = ''; window.editablePageBundle = undefined; 'cleared'"
            );
            browser.NavigateWithoutWaitingForLoad(dom, InMemoryHtmlFileSource.Frame);

            // Wait until bootstrap()/SetupElements() has actually run (signaled by
            // __bloomEditablePageReady), not merely until the bundle's exports exist, so the load-time
            // DOM changes are in place before we capture the page.
            WaitForJavascriptResult(
                browser,
                "(window.__bloomEditablePageReady && window.editablePageBundle) ? 'ready' : ''",
                "the editing bundle to initialize",
                page.Id
            );
        }

        /// <summary>
        /// Polls a javascript expression (which evaluates to a non-empty string when "ready") against the
        /// given off-screen browser until it is non-empty or we time out, returning the result.
        ///
        /// We deliberately keep this "poll a window global" approach for the off-screen processor rather than
        /// the editView/pageSnapshot API the live editor posts to: that feeds the live EditingModel, which a
        /// throwaway off-screen browser has no business touching, and the per-page loop here wants a
        /// deterministic in-line result. Each poll blocks the calling
        /// thread while the browser's OWN thread runs the script, so we never pump the main UI message loop
        /// between polls (just sleep briefly) — this is what replaced the old
        /// RunJavascriptWithStringResult_Sync_Dangerous, which pumped the main loop and risked the reentrancy
        /// behind past page-content deadlocks (BL-13120 etc.).
        /// </summary>
        internal static string WaitForJavascriptResult(
            OffScreenBrowser browser,
            string script,
            string whatWeAreWaitingFor,
            string pageId,
            int timeoutMs = kReadyTimeoutMs
        ) =>
            PollForJavascriptResult(browser, script, timeoutMs)
            ?? throw new ApplicationException(
                $"process-book: timed out waiting for {whatWeAreWaitingFor} on page {pageId}."
            );

        /// <summary>
        /// As <see cref="WaitForJavascriptResult"/>, but returns null if we time out.
        /// </summary>
        internal static string PollForJavascriptResult(
            OffScreenBrowser browser,
            string script,
            int timeoutMs
        )
        {
            var timer = Stopwatch.StartNew();
            while (timer.ElapsedMilliseconds < timeoutMs)
            {
                var result = browser.RunJavascript(script);
                if (!string.IsNullOrEmpty(result))
                    return result;
                Thread.Sleep(20);
            }
            return null;
        }
    }
}
