using System;
using System.Collections.Generic;
using System.Dynamic;
using System.Linq;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.Edit;
using Bloom.ImageProcessing;
using Bloom.SafeXml;
using Bloom.Utils;
using SIL.Reporting;

namespace Bloom.web
{
    /// <summary>
    /// Handles Api requests for the Page thumbnail list in the left panel when editing a book.
    /// </summary>
    public class PageListApi
    {
        private readonly BookSelection _bookSelection;
        private readonly CollectionModel _collectionModel;
        private readonly PageClickOrder _clickOrder = new PageClickOrder();

        internal PageThumbnailList PageList { get; set; }

        // internal for use only by WebThumbnailList
        internal IPage SelectedPage { get; set; }

        // Called by autofac, which creates the one instance and registers it with the server.
        public PageListApi(BookSelection _bookSelection, CollectionModel collectionModel)
        {
            this._bookSelection = _bookSelection;
            _collectionModel = collectionModel;
        }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler
                .RegisterEndpointHandler("pageList/pages", HandlePagesRequest, false)
                .Measureable();
            apiHandler.RegisterEndpointHandler(
                "pageList/pageContent",
                HandlePageContentRequest,
                false
            );
            apiHandler
                .RegisterEndpointHandler("pageList/pageMoved", HandlePageMovedRequest, true)
                .Measureable();
            apiHandler.RegisterEndpointHandler(
                "pageList/pageClicked",
                HandlePageClickedRequest,
                true
            );
            apiHandler
                .RegisterEndpointHandler(
                    "pageList/contextMenuItemEnabled",
                    HandleContextMenuItemEnabled,
                    false,
                    false
                )
                .Measureable();
            apiHandler
                .RegisterEndpointHandler(
                    "pageList/contextMenuItemClicked",
                    HandleContextMenuItemClickedRequest,
                    true
                )
                .Measureable();

            apiHandler.RegisterEndpointHandler(
                "pageList/bookAttributesThatMayAffectDisplay",
                (request) =>
                {
                    var requestedBook = _collectionModel.GetRequestedBookOrDefaultOrNull(
                        request.GetParamOrNull("book-id")
                    );
                    if (requestedBook == null)
                    {
                        request.ReplyWithJson("{}");
                        return;
                    }

                    var attrs = requestedBook.OurHtmlDom.GetBodyAttributesThatMayAffectDisplay();
                    if (attrs == null)
                    {
                        request.ReplyWithJson("{}");
                        return;
                    }
                    // Surely there's a way to do this more safely with JSON.net but I haven't found it yet
                    var props = string.Join(
                        ",",
                        attrs.Select(a =>
                            ("\"" + a.Name + "\": \"" + a.Value.Replace("\"", "\\\"") + "\"")
                        )
                    );
                    request.ReplyWithJson("{" + props + "}");
                },
                true
            );
        }

        private void HandlePageClickedRequest(ApiRequest request)
        {
            var requestData = DynamicJson.Parse(request.RequiredPostJson());
            string pageId = requestData.pageId;

            var shiftIsDown = (Control.ModifierKeys & Keys.Shift) == Keys.Shift;
            var label = shiftIsDown ? "Select Page (SHIFT)" : "Select Page";

            string clickSession = requestData.IsDefined("clickSession")
                ? requestData.clickSession
                : null;
            int? clickNumber = requestData.IsDefined("clickNumber")
                ? (int?)(int)requestData.clickNumber
                : null;
            if (!_clickOrder.IsNewest(clickSession, clickNumber))
            {
                // A later click has already been acted on (see PageClickOrder).
                Logger.WriteEvent(
                    $"PageListApi: the click on page {pageId} came before one already acted on, so it was ignored."
                );
                request.ReplyWithBoolean(false);
                return;
            }

            var pageChangeStarted = false;
            // Note this only measures getting the change under way; the new page still has to be
            // built and displayed.
            using (
                PerformanceMeasurement.Global?.Measure(
                    label,
                    requestData.IsDefined("detail") ? requestData.detail : ""
                )
            )
            {
                IPage page = PageFromId(pageId);

                if (page != null)
                {
                    PageList.PageClicked(page);
                    pageChangeStarted = IsOnTheWayToPage(PageList.Model.StateMachine, pageId);
                }
            }

            // The All Pages view shows a wait cursor from a click until the page opens. Bloom does
            // not open the page when it cannot save the one being left (see
            // EditingModel.MergeCurrentPageThenSave), so say whether it is opening it, and the
            // front end takes the wait cursor away at once rather than waiting for it to time out.
            if (!pageChangeStarted)
                Logger.WriteEvent($"PageListApi: the click on page {pageId} did not open it.");
            request.ReplyWithBoolean(pageChangeStarted);
        }

        /// <summary>
        /// True if the Edit tab is on its way to the page with this id: a click on it has been taken
        /// and the page has not loaded yet. The page cannot finish loading while a click is being
        /// handled, because the browser's report that it has loaded (editView/pageDomLoaded) waits for
        /// the same API lock, so straight after a click this says whether the click was taken.
        /// </summary>
        internal static bool IsOnTheWayToPage(EditingStateMachine stateMachine, string pageId)
        {
            return stateMachine.Navigating && stateMachine.CurrentPageId == pageId;
        }

        private void HandleContextMenuItemEnabled(ApiRequest request)
        {
            var commandId = request.Parameters["commandId"];
            var pageId = request.Parameters["pageId"];
            IPage page = PageFromId(pageId);
            if (page != null)
                request.ReplyWithBoolean(PageList.IsContextMenuCommandEnabled(page, commandId));
            else
                request.ReplyWithBoolean(false);
        }

        private void HandleContextMenuItemClickedRequest(ApiRequest request)
        {
            var requestData = DynamicJson.Parse(request.RequiredPostJson());
            string pageId = requestData.pageId;
            string commandId = requestData.commandId;
            IPage page = PageFromId(pageId);

            if (page != null)
            {
                // The command runs right here, under the API lock, so a page click or move that
                // arrives meanwhile waits for it rather than overtaking it. No command here may open
                // a modal dialog: it would deadlock, since this handler holds the API lock the
                // dialog's own requests need. That is why Duplicate Many Times and Choose Different
                // Layout open their dialogs in the browser and never come here.
                try
                {
                    PageList.ExecuteContextMenuCommand(page, commandId);
                }
                catch (Exception ex)
                {
                    // Log the error.  Should we notify the user as well?
                    Logger.WriteEvent(
                        $"Error executing content menu command for {commandId} on page {pageId}"
                    );
                    Logger.WriteError(ex);
                }
            }

            request.PostSucceeded();
        }

        private void HandlePageMovedRequest(ApiRequest request)
        {
            var requestData = DynamicJson.Parse(request.RequiredPostJson());
            string newPageId = requestData.movedPageId;
            IPage movedPage = PageFromId(newPageId);
            int newIndex = Convert.ToInt32(requestData.newIndex); // Should come as int, but automatic JSON parsing doesn't know this
            PageList.PageMoved(movedPage, newIndex);
            request.PostSucceeded();
        }

        private Bloom.Book.Book CurrentBook => _bookSelection.CurrentSelection;

        // The book from which we most recently computed _currentBookPages. Updates should be locked to _currentBookPages.
        private Book.Book _pagesBook;

        // map from page ID to page. Lock access, as it is used by server threads.
        private readonly Dictionary<string, IPage> _currentBookPages =
            new Dictionary<string, IPage>();

        // Gets the object which we will jsonify and pass as the representation of the page
        // as part of the page list.
        dynamic GetPageObject(IPage page, ref int pageNumber)
        {
            dynamic result = new ExpandoObject();
            result.caption = GetCaption(page, ref pageNumber);

            // We'd like to answer XmlHtmlConverter.ConvertElementToHtml5(page.GetDivNodeForThisPage());
            // But it's too slow...as much as 80ms/page for picture dictionary pages
            // on a good desktop. A possible enhancement at some point is to keep track of
            // that result in a page variable, erase it if the page changes, and return it
            // at once if we have it. Instead, the pageThumbnail.tsx code is set up to
            // request individual page content for the visible pages and fill them in gradually
            // without slowing down other behavior.
            result.content = "";
            result.key = page.Id;
            // isXMatter indicates whether this page is part of the front matter or back matter
            // (xmatter) rather than the main content. The UI uses this to distinguish template
            // pages from user-editable content pages.
            result.isXMatter = page.IsXMatter;
            // No link can lead to such a page, because readers never see it.
            result.isGameMedia = IsGameMedia(page);
            return result;
        }

        private static bool IsGameMedia(IPage page) =>
            page.GetDivNodeForThisPage().HasClass(GamesOfBook.kMediaPageClass);

        /// <summary>
        /// What to show for the page in a list of pages: its number, or what it is called, in the UI language.
        /// </summary>
        internal static string GetCaption(IPage page, ref int pageNumber)
        {
            var caption = page.GetCaptionOrPageNumber(ref pageNumber, out var captionI18nId);
            if (!string.IsNullOrEmpty(captionI18nId))
                caption = I18NApi.GetTranslationDefaultMayNotBeEnglish(captionI18nId, caption);
            return caption;
        }

        internal void ClearPagesCache()
        {
            _pagesBook = null;
        }

        // intended to be private except for WebThumnailList
        internal IPage PageFromId(string id)
        {
            lock (_currentBookPages)
            {
                if (_pagesBook != CurrentBook)
                {
                    _currentBookPages.Clear();
                    _pagesBook = CurrentBook;
                    foreach (var page in _pagesBook.GetPages())
                    {
                        _currentBookPages[page.Id] = page;
                    }
                }

                IPage result;
                _currentBookPages.TryGetValue(id, out result);
                return result;
            }
        }

        /// <summary>
        /// Handles a request to the server for the current page list. Skeleton objects
        /// without actual page content are returned for performance reasons, and later,
        /// the React code requests individual page contents.
        /// </summary>
        ///  request parameters:
        ///   book-id - optional book id. If not given, uses the collections "current" book.
        public void HandlePagesRequest(ApiRequest request)
        {
            var book = _collectionModel.GetRequestedBookOrDefaultOrNull(
                request.GetParamOrNull("book-id")
            );

            if (book == null)
            {
                request.Failed(System.Net.HttpStatusCode.NotFound, "Could not find book");
                return;
            }

            // While the page layout update (BookProcessor.ProcessBook) rewrites the book on another
            // thread, this request, which runs on one of the server's threads, must not read it: a
            // page that the update is replacing is not in the book's DOM, so reading it throws
            // (BL-17492). Answer with nothing to draw instead. The page list loses nothing by that:
            // when the update is done, the Edit tab draws the page list afresh
            // (EditingModel.ReturnToPageAfterPageLayoutUpdate), and its new requests get the pages as
            // the update left them. Without a pageLayout, the page list keeps its default one for
            // its empty list.
            if (BookProcessor.IsPageLayoutUpdateUnderway(book))
            {
                request.ReplyWithJson(new { pages = new object[0], selectedPageId = "" });
                return;
            }

            IPage[] pages = book.GetPages().ToArray();
            int pageNumber = 0;
            dynamic answer = new ExpandoObject();
            answer.pages = pages.Select(p => GetPageObject(p, ref pageNumber)).ToArray();
            var isCurrentBook = ReferenceEquals(book, _bookSelection.CurrentSelection);
            // this is bit gross, semantically, but originally this api call was only
            // called while editing a book and the selected page is part of the .net model.
            // In other (newer) contexts, we may be asking about another book and there is semantically no selected page so this will be null.
            answer.selectedPageId = isCurrentBook && SelectedPage != null ? SelectedPage.Id : "";
            answer.pageLayout = book.GetLayout()?.SizeAndOrientation?.ClassName ?? "A5Portrait";
            answer.isRightToLeft = book.IsPrimaryLanguageRtl;
            request.ReplyWithJson(answer);
        }

        // Requests the content of a single page, as the page list and the All Pages view show it.
        // Parameters:
        //    page-id - the page ID
        //    book-id - the book ID (optional)
        //    full-size - "true" to leave the pictures at full size (optional)
        public void HandlePageContentRequest(ApiRequest request)
        {
            var id = request.RequiredParam("page-id");
            var book = _collectionModel.GetRequestedBookOrDefaultOrNull(
                request.GetParamOrNull("book-id")
            );
            if (book == null)
            {
                request.Failed(System.Net.HttpStatusCode.NotFound, "Could not find book");
                return;
            }

            dynamic answer = new ExpandoObject();
            // Give the page list nothing to draw, without reading the book, in two cases:
            // - The page layout update is rewriting the book (see HandlePagesRequest).
            // - A page list still showing after the book's folder was renamed would ask for this
            //   page's pictures in the old folder, where they no longer are. It is about to be
            //   replaced by one from the new folder, which asks again (BL-17055; see
            //   EditingView.HandleBookRenamed). A request that got here just before the rename
            //   still fails; BloomServer.ShouldReportFailedRequest keeps that from being reported.
            if (
                BookProcessor.IsPageLayoutUpdateUnderway(book)
                || BloomServer.IsBookDocumentOutsideFolder(request.Referer, book.FolderPath)
            )
            {
                answer.content = string.Empty;
                request.ReplyWithJson(answer);
                return;
            }

            var page = book.GetPages().FirstOrDefault(p => p.Id == id);
            if (page == null)
            {
                request.Failed(System.Net.HttpStatusCode.NotFound, "Could not find page");
                return;
            }
            // The page list shows pages small, and its pictures are made small to match. The All Pages
            // view (bookGridView.ts) shows them at full size, so it asks for the pictures themselves.
            var fullSizePictures = request.GetParamOrNull("full-size") == "true";
            // The Game Tool reads which videos a Game Media page has (gameMediaSets.ts).
            var keepVideos = request.GetParamOrNull("videos") == "true";
            answer.content = GetReadOnlyPageContent(page, fullSizePictures, keepVideos);
            // The author may have changed the name since the page list got its captions. A Game Media
            // page has no number, so its caption does not depend on the pages before it.
            if (IsGameMedia(page))
            {
                var unusedPageNumber = 0;
                answer.caption = GetCaption(page, ref unusedPageNumber);
            }
            request.ReplyWithJson(answer);
        }

        /// <summary>
        /// Remove the iframes that run the page's widgets (see widgetContainer in the Edit tab), so that
        /// a thumbnail shows the picture that stands for a widget. Hiding them with CSS is not enough: a
        /// hidden iframe still loads and runs, in a window of no size. A widget made by ActivePresenter
        /// divides by that size and then adds to a list without end, until the renderer process that
        /// shows Bloom's whole window runs out of memory and dies.
        /// </summary>
        private static void RemoveWidgetFrames(SafeXmlElement pageElement)
        {
            pageElement.DeleteNodes(".//iframe");
        }

        /// <summary>
        /// The page's HTML as the page list and the All Pages view show it: read-only and, unless
        /// <paramref name="keepVideos"/> is true, without its videos. Unless <paramref name="fullSizePictures"/> is true, it is for a thumbnail, so its
        /// pictures are marked to be served small (see MarkPicturesToBeServedSmall) and it has no
        /// widgets (see RemoveWidgetFrames).
        /// </summary>
        internal static string GetReadOnlyPageContent(
            IPage page,
            bool fullSizePictures,
            bool keepVideos = false
        )
        {
            if (page == null)
            {
                return string.Empty;
            }

            var pageElement = page.GetDivNodeForThisPage().CloneNode(true) as SafeXmlElement;
            if (!keepVideos)
                pageElement.DeleteNodes(".//video");

            if (!fullSizePictures)
            {
                RemoveWidgetFrames(pageElement);
                MarkPicturesToBeServedSmall(pageElement);
            }

            var pageNeedsTransparent = HtmlDom.PageNeedsTransparentImages(pageElement);
            foreach (
                SafeXmlElement img in pageElement
                    .SafeSelectNodes(".//img[@src]")
                    .Cast<SafeXmlElement>()
            )
            {
                if (img.HasClass("branding") || img.HasClass("bloom-qrcode"))
                    continue;
                var mode = HtmlDom.GetImageTransparencyMode(img, pageNeedsTransparent);
                if (mode == ImageTransparencyMode.None)
                    continue;
                var src = img.GetAttribute("src");
                if (!string.IsNullOrEmpty(src))
                {
                    var paramValue = mode == ImageTransparencyMode.Force ? "force" : "yes";
                    img.SetAttribute("src", HtmlDom.GetSrcWithTransparencyParam(src, paramValue));
                }
            }

            // For WebView2, this prevents any interaction with elements in the page shown.
            // We put an overlay over it to try to prevent such interaction, but this is more
            // reliable. Nothing in the page will ever get focus, be tabbed to, be read by
            // screen readers, etc. In particular, we finally concluded that BL-11528 was caused
            // by the browser temporarily focusing, and then scrolling into view, something
            // on the first page; this prevents that.
            pageElement.SetAttribute("inert", "true");
            return XmlHtmlConverter.ConvertElementToHtml5(pageElement);
        }

        // As a further form of optimization, ask the server for small copies of the page's pictures
        // (img elements and background images), by adding thumbnail=1 to their URLs. The server
        // produces miniatures that take up less memory.
        internal static void MarkPicturesToBeServedSmall(SafeXmlElement pageElement)
        {
            var imgNodes = HtmlDom.SelectChildImgAndBackgroundImageElements(pageElement);
            if (imgNodes != null)
            {
                foreach (SafeXmlElement imgNode in imgNodes)
                {
                    //We can't handle doing anything special with these /api/branding/ images yet, they get mangled.
                    var imageElementUrl = HtmlDom.GetImageElementUrl(imgNode);
                    if (imageElementUrl.NotEncoded.Contains("/api/"))
                        continue;

                    // UrlEncodedForHttpPath rather than UrlEncoded, because the latter escapes the
                    // path separators themselves ('/' as %2f, ':' as %3a). For an ordinary book
                    // image the two are identical -- a Windows file name can contain neither
                    // character -- but for a src that really is a path (say "/bloom/branding/x.png",
                    // which the "/api/" test above doesn't catch) only this form stays requestable.
                    var filename = imageElementUrl.PathOnly.UrlEncodedForHttpPath;
                    if (!string.IsNullOrWhiteSpace(filename))
                    {
                        var url = filename + "?thumbnail=1";
                        var query = imageElementUrl.QueryOnly;
                        if (query.NotEncoded.Length > 0)
                        {
                            // Already has query, add another parameter. (e.g.: at one point we used optional=true for branding images).
                            // It's important that the query be not encoded, otherwise the %3f for question mark
                            // gets interpreted as part of the filename.
                            url = filename + query.NotEncoded + "&thumbnail=1";
                        }
                        // At this point url is exactly what we want in the src attribute: an
                        // already-URL-encoded path followed by a literal (unencoded) query. So we
                        // must neither encode nor decode it on the way out (BL-16658).
                        // - urlEncode:false, because re-encoding the whole string would turn the ?
                        //   into %3f and bury the thumbnail param in the path, invisible to
                        //   GetQueryParameters().
                        // - CreateFromUnencodedString rather than CreateFromPossiblyEncodedString,
                        //   because the latter would see the %XX escapes in the path and decode
                        //   them, and we would then write out a raw filename like
                        //   "This Image !@#$%^&()2.jpg?thumbnail=1", where the browser treats the
                        //   # as the start of a fragment and never requests the real file. (This
                        //   is the one place where "unencoded" is a slight fiction: what we hold
                        //   is encoded, and the point is precisely that we must not touch it.)
                        HtmlDom.SetImageElementUrl(
                            imgNode,
                            UrlPathString.CreateFromUnencodedString(url),
                            urlEncode: false
                        );
                    }
                }
            }
        }
    }
}
