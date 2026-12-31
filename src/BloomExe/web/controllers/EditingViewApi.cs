using System;
using System.Collections.Generic;
using System.Dynamic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.Edit;
using Bloom.Properties;
using Bloom.SafeXml;
using Bloom.Utils;
using L10NSharp;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Progress;
using SIL.Windows.Forms.Miscellaneous;

namespace Bloom.web.controllers
{
    /// <summary>
    /// Api for handling requests regarding the edit tab view itself
    /// </summary>
    public class EditingViewApi
    {
        public EditingView View { get; set; }

        public void RegisterWithApiHandler(BloomApiHandler apiHandler)
        {
            apiHandler.RegisterEndpointHandler("editView/setModalState", HandleSetModalState, true);
            apiHandler.RegisterEndpointHandler("editView/chooseWidget", HandleChooseWidget, true);
            apiHandler.RegisterEndpointHandler(
                "editView/getColorsUsedInBookCanvasElements",
                HandleGetColorsUsedInBookCanvasElements,
                true
            );
            apiHandler.RegisterEndpointHandler("editView/pageDomLoaded", HandlePageDomLoaded, true);
            apiHandler.RegisterEndpointHandler(
                "editView/saveToolboxSetting",
                HandleSaveToolboxSetting,
                true
            );
            // The browser volunteering the current content of the page it is editing (see
            // PageSnapshot). With busy=true, the body instead names asynchronous work which belongs
            // in the saved page and has just begun (see PageSnapshot.WaitUntilIdle).
            //
            // Deliberately NOT on the UI thread and NOT synchronized: it only stores a string (the
            // store does its own locking), and it MUST NOT queue behind a save, because the UI
            // thread may be waiting in WaitUntilIdle for this very snapshot. The browser sends one
            // message at a time, so they are still processed in order.
            apiHandler.RegisterEndpointHandler(
                "editView/pageSnapshot",
                request =>
                {
                    var pageId = request.RequiredParam("pageId");
                    var loadId = request.GetParamOrNull("loadId");
                    if (request.GetParamOrNull("busy") == "true")
                    {
                        var busyWith = request.RequiredPostString();
                        request.ReplyWithBoolean(View.Model.ReceivePageBusy(loadId, busyWith));
                        return;
                    }
                    var pageContent = request.RequiredPostString(unescape: false);
                    request.ReplyWithBoolean(
                        View.Model.ReceivePageSnapshot(
                            pageId,
                            loadId,
                            pageContent,
                            request.GetParamOrNull("stillBusyWith")
                        )
                    );
                },
                false,
                false
            );
            apiHandler.RegisterEndpointHandler("editView/setTopic", HandleSetTopic, true);
            apiHandler.RegisterEndpointHandler(
                "editView/isTextSelected",
                HandleIsTextSelected,
                false
            );
            apiHandler.RegisterEndpointHandler("editView/getBookLangs", HandleGetBookLangs, false);
            apiHandler.RegisterEndpointHandler(
                "editView/requestTranslationGroupContent",
                RequestDefaultTranslationGroupContent,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/duplicatePageMany",
                HandleDuplicatePageMany,
                true
            );
            apiHandler.RegisterEndpointHandler("editView/topics", HandleTopics, false);
            apiHandler.RegisterEndpointHandler("editView/copyImage", HandleCopyImage, true);
            apiHandler.RegisterEndpointHandler("editView/pasteImage", HandlePasteImage, true);
            apiHandler.RegisterEndpointHandler("editView/paste", HandlePaste, true);
            apiHandler.RegisterEndpointHandler(
                "editView/topBarButtonClick",
                HandleTopBarButtonClick,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/updateTopBarDropdownDisplay",
                HandleUpdateTopBarDropdownDisplay,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/topBar/contentLanguageUsage",
                HandleGetContentLanguageUsage,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/topBar/contentLanguageUsageChange",
                HandleContentLanguageUsageChange,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/topBar/layoutChoiceData",
                HandleGetLayoutChoiceData,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/topBar/layoutChoiceChange",
                HandleLayoutChoiceChange,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/sourceTextTab",
                HandleSourceTextTab,
                false,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "editView/prevPageSplit",
                HandlePrevPageSplit,
                false
            );
            apiHandler.RegisterEndpointHandler("editView/jumpToPage", HandleJumpToPage, true);
            apiHandler.RegisterEndpointHandler(
                "editView/saveAndGetBookUrl",
                HandleSaveAndGetBookUrl,
                true
            );
            // The game page calls this when it loads and when the person changes its mode (Start, Correct, Wrong or
            // Play), which only the page knows. The Assistant's AI gets it with the person's next message.
            apiHandler.RegisterEndpointHandler(
                "editView/gameMode",
                request =>
                {
                    View.Model.ReceiveGameMode(
                        request.RequiredParam("pageId"),
                        request.RequiredPostString()
                    );
                    request.PostSucceeded();
                },
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/addImageFromUrl",
                HandleAddImageFromUrl,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/currentBookId",
                HandleGetCurrentBookId,
                false
            );
            apiHandler.RegisterEndpointHandler(
                "editView/setCustomPageLayout",
                HandleSetCustomPageLayout,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/getDataBookValue",
                HandleGetDataBookValue,
                true
            );
            apiHandler.RegisterEndpointHandler("editView/games", HandleGames, true);
            apiHandler.RegisterEndpointHandler(
                "editView/frameSources",
                HandleGetFrameSources,
                true
            );
            apiHandler.RegisterEndpointHandler(
                "editView/pageViewSettings",
                HandleSavePageViewSettings,
                true
            );
            // On the UI thread and holding the API lock, like pageList/pageClicked: the handler
            // saves the page being edited. The page layout update it may start loads pages
            // off-screen that make API calls of their own, and those are never left waiting for
            // this request: the handler only queues the update (EditingModel.RunOffTheApiLock), so
            // the update starts after this request has returned and let go of both, and then runs
            // on the progress dialog's background worker (BookProcessor.UpdatePageLayoutIfNeededThen).
            apiHandler.RegisterEndpointHandler(
                "editView/updatePageLayoutIfNeeded",
                HandleUpdatePageLayoutIfNeeded,
                true
            );
        }

        /// <summary>
        /// The Edit tab has finished showing a page, and posts whether the All Pages view is showing
        /// the other pages around it: run the page layout update now if it is due, and come back to the
        /// page (EditingModel.UpdatePageLayoutAfterPageShownIfNeeded).
        /// </summary>
        private void HandleUpdatePageLayoutIfNeeded(ApiRequest request)
        {
            if (request.HttpMethod != HttpMethods.Post)
                throw new ArgumentException("editView/updatePageLayoutIfNeeded only supports POST");
            View.Model.UpdatePageLayoutAfterPageShownIfNeeded(request.RequiredPostBooleanAsJson());
            request.PostSucceeded();
        }

        /// <summary>
        /// Keep, as a user setting, the front end's page view settings, so that they last across
        /// Bloom sessions. The posted string is JSON that holds both which page view mode the user
        /// chose (One Page or All Pages) and the zoom the user had in each mode when they last left
        /// it (see IPageViewSettings in pageViewSettings.ts). The front end owns that format: this stores the
        /// string as it came, and editView/frameSources hands it back.
        /// </summary>
        private void HandleSavePageViewSettings(ApiRequest request)
        {
            if (request.HttpMethod != HttpMethods.Post)
                throw new ArgumentException("editView/pageViewSettings only supports POST");
            Settings.Default.EditTabPageViewSettings = request.RequiredPostString();
            Settings.Default.Save();
            request.PostSucceeded();
        }

        private void HandleGetFrameSources(ApiRequest request)
        {
            if (request.HttpMethod != HttpMethods.Get)
                throw new ArgumentException("editView/frameSources only supports GET");

            request.ReplyWithJson(View.GetEditFrameSources());
        }

        /// <summary>
        /// GET: the games of the book, and what there is to know of each page to tell which game it is in, as the book
        /// was last saved. POST: replace the games, and put pages into a game or, with "", take them out of theirs. The
        /// page being edited is the front end's to change (gamesOfBook.ts).
        /// </summary>
        private void HandleGames(ApiRequest request)
        {
            var book = View.Model.CurrentBook;
            var pages = book.OurHtmlDom.GetPageElements().ToList();
            if (request.HttpMethod == HttpMethods.Get)
            {
                var gamesOfBook = GamesOfBook.Read(book.BookData);
                var reply = new JObject
                {
                    ["games"] = gamesOfBook,
                    ["pages"] = new JArray(
                        pages.Select(page => new JObject
                        {
                            ["id"] = page.GetAttribute("id"),
                            ["game"] = page.GetAttribute(GamesOfBook.kGameAttribute),
                            ["activity"] = page.GetAttribute("data-activity"),
                            ["kind"] = page.GetAttribute(GamesOfBook.kKindOfPageAttribute),
                            ["isPlayedByScript"] = page.HasAttribute(
                                GamesOfBook.kPlayedByScriptAttribute
                            ),
                            // The levels that the page and its buttons start. The Edit tab asks for all this each
                            // time it shows a page, so a book without games is not searched for them.
                            ["levels"] = gamesOfBook.HasValues
                                ? new JArray(
                                    page.SafeSelectNodes(
                                            $"descendant-or-self::*[@{GamesOfBook.kLevelAttribute}]"
                                        )
                                        .Cast<SafeXmlElement>()
                                        .Select(e => e.GetAttribute(GamesOfBook.kLevelAttribute))
                                )
                                : new JArray(),
                        })
                    ),
                };
                request.ReplyWithJson(reply.ToString());
                return;
            }

            var change = JObject.Parse(request.RequiredPostJson());
            var games = (JObject)change["games"];
            GamesOfBook.Write(book.BookData, games);
            foreach (var pageAndGame in ((JObject)change["gameOfPages"]).Properties())
            {
                var page = pages.First(p => p.GetAttribute("id") == pageAndGame.Name);
                var game = (string)pageAndGame.Value;
                if (string.IsNullOrEmpty(game))
                    page.RemoveAttribute(GamesOfBook.kGameAttribute);
                else
                    page.SetAttribute(GamesOfBook.kGameAttribute, game);
            }
            GamesOfBook.WriteThemesOnPages(pages, games);
            book.Save();
            View.Model.EditModelSocketServer.SendEvent("pageThumbnailList", "gamesChanged");
            request.PostSucceeded();
        }

        private void HandleGetDataBookValue(ApiRequest request)
        {
            var lang = request.RequiredParam("lang");
            var dataBook = request.RequiredParam("dataBook");
            var multiText = View.Model.CurrentBook.BookData.GetMultiTextVariableOrEmpty(dataBook);
            var value = multiText.GetExactAlternative(lang) ?? "";
            var matchingDataDivElement =
                View.Model.CurrentBook.RawDom.SelectSingleNode(
                    $"//div[@id='bloomDataDiv']/div[@data-book='{dataBook}' and @lang='{lang}']"
                ) as SafeXmlElement;

            request.ReplyWithJson(
                new
                {
                    content = value,
                    id = matchingDataDivElement?.GetAttribute("id"),
                    dataAudioRecordingMode = matchingDataDivElement?.GetAttribute(
                        "data-audiorecordingmode"
                    ),
                    dataDuration = matchingDataDivElement?.GetAttribute("data-duration"),
                    dataAudioRecordingEndTimes = matchingDataDivElement?.GetAttribute(
                        "data-audiorecordingendtimes"
                    ),
                    recordingMd5 = matchingDataDivElement?.GetAttribute("recordingmd5"),
                    hasAudioSentenceClass = matchingDataDivElement?.HasClass("audio-sentence")
                        ?? false,
                    hasBloomPostAudioSplitClass = matchingDataDivElement?.HasClass(
                        "bloom-postAudioSplit"
                    ) ?? false,
                }
            );
        }

        /// <summary>
        /// Save the current state of the page, then put the page into the requested layout
        /// ("standard" or "custom"), and finally reload the page. Asking for the layout the page is
        /// already in does nothing: this is a "set", not a "toggle" (BL-16725).
        /// If we are switching to custom and do not have any saved state for custom mode, we return
        /// false, and the calling code will generate a new custom page state.
        /// </summary>
        private void HandleSetCustomPageLayout(ApiRequest request)
        {
            var pageId = request.RequiredPostString("pageId");
            var layout = request.RequiredPostString("layout");
            // Fail fast rather than letting a typo mean "standard", which is the branch that
            // discards the saved custom layout.
            if (layout != "standard" && layout != "custom")
                throw new ArgumentException(
                    $"editView/setCustomPageLayout got an unexpected layout \"{layout}\"; expected \"standard\" or \"custom\"."
                );
            var switchingToCustom = layout == "custom";
            var keepCustomLayoutDataWhenSwitchingToStandard =
                request.RequiredPostString("keepCustomLayoutDataWhenSwitchingToStandard") == "true";
            // False only for the revert Bloom performs for itself when a legacy theme cannot
            // support a custom layout (see setupPageLayoutMenu). Analytics only -- setting the
            // layout behaves identically either way.
            var userInitiated = request.RequiredPostString("userInitiated") != "false";
            var book = View.Model.CurrentBook;
            var page = book.GetPage(pageId);
            var pageElt = page.GetDivNodeForThisPage();
            if (switchingToCustom == pageElt.HasClass("bloom-customLayout"))
            {
                // Already in the requested layout, so there is nothing to do (and in particular
                // nothing to discard).
                request.ReplyWithText("true");
                return;
            }
            var shouldRemoveCustomLayoutDataWhenSwitchingToStandard =
                !switchingToCustom && !keepCustomLayoutDataWhenSwitchingToStandard;
            var customLayoutId = pageElt.GetAttribute("data-custom-layout-id");
            // The baseline nobody has: how much custom-cover use there is at all, and on
            // which page. The capability has been subscription-gated across two releases
            // (BL-15902 added it, BL-15976 put it behind Pro) with no usage data at all,
            // which is a weak position in any pricing or renewal conversation. "page"
            // separates the long-standing front-cover case from BL-16648's inside-back-cover
            // extension. Whether that extension generalised past the one project it was built for
            // is a question of branding, and needs no property here: every event already carries
            // "BrandingProjectName" (see AnalyticsApi).
            //
            // "layout" is the state being switched TO, which is what actually happened. That is
            // trustworthy now that this endpoint is a "set" rather than a toggle (BL-16725): the
            // early return above means asking for the layout the page is already in is not
            // reported at all, so a "standard" event really is someone leaving a custom layout.
            //
            // Placed here deliberately, between the two early returns. Above it, the no-op case
            // has already been answered. Below it, a switch to custom with no saved state replies
            // "false" and the front end builds the first custom layout itself -- which is every
            // bit a switch to custom, and has to be counted as one.
            if (userInitiated)
            {
                BloomAnalytics.Track(
                    "Cover Layout Changed",
                    new Dictionary<string, string>
                    {
                        { "layout", switchingToCustom ? "custom" : "standard" },
                        { "page", customLayoutId ?? "" },
                        { "BookId", book.ID },
                    }
                );
            }
            if (switchingToCustom)
            {
                var customLayoutData = book.BookData.GetVariableOrNull(customLayoutId, "*");
                if (string.IsNullOrEmpty(customLayoutData.Xml))
                {
                    request.ReplyWithText("false");
                    return;
                }
            }
            else
            {
                pageElt.RemoveAttribute("data-tool-id");
            }

            request.ReplyWithText("true");
            View.Model.MergeCurrentPageThenSave(() =>
            {
                if (switchingToCustom)
                    pageElt.AddClass("bloom-customLayout");
                else
                    pageElt.RemoveClass("bloom-customLayout");
                // We must capture these from the saved page before typically replacing that with a different
                // page element.
                var backgroundAudio = pageElt.GetAttribute(HtmlDom.musicAttrName);
                var backgroundAudioVolume = pageElt.GetAttribute(HtmlDom.musicVolumeName);
                // Bring everything up to date consistent with the new
                // state. Might be enough just do the BookData update.
                book.EnsureUpToDateMemory(new NullProgress());
                // Toggling between custom and standard layout can replace the xMatter page HTML,
                // so reapply branding QR-code HTML adjustments for the current book settings.
                // This should not need to regenerate the QR code file.
                book.UpdateQrCodeHtmlForCurrentSettings(updateQrCodeFileEvenIfItExists: false);

                if (
                    shouldRemoveCustomLayoutDataWhenSwitchingToStandard
                    && !string.IsNullOrWhiteSpace(customLayoutId)
                )
                {
                    book.BookData.RemoveAllFormsAndDataDivChildrenForDataBook(customLayoutId);
                }

                var updatedPageElt = book.GetPage(pageId)?.GetDivNodeForThisPage();
                if (updatedPageElt != null)
                {
                    if (string.IsNullOrEmpty(backgroundAudio))
                        updatedPageElt.RemoveAttribute(HtmlDom.musicAttrName);
                    else
                        updatedPageElt.SetAttribute(HtmlDom.musicAttrName, backgroundAudio);

                    if (string.IsNullOrEmpty(backgroundAudioVolume))
                        updatedPageElt.RemoveAttribute(HtmlDom.musicVolumeName);
                    else
                        updatedPageElt.SetAttribute(HtmlDom.musicVolumeName, backgroundAudioVolume);

                    // Keep the same invariant we enforce elsewhere.
                    if (string.IsNullOrEmpty(backgroundAudio))
                        updatedPageElt.RemoveAttribute(HtmlDom.musicVolumeName);
                }

                return pageId;
            });
        }

        /// <summary>
        /// Show the page whose id is in the POST body. The reply comes after asking the model, so
        /// that a jump the Edit tab cannot do is reported as a failure rather than as a success
        /// that shows nothing. EditingModel.JumpToPage refuses a jump that arrives while the Edit
        /// tab is loading a page, so the caller has to wait and ask again.
        ///
        /// A failure here is a matter of timing, not of anything a user could put right, so the
        /// front end posts to this endpoint with error reporting turned off.
        /// </summary>
        private void HandleJumpToPage(ApiRequest request)
        {
            var pageId = request.GetPostStringOrNull();
            if (View.Model.JumpToPage(pageId))
                request.PostSucceeded();
            else
                request.Failed($"The edit tab could not show page {pageId}.");
        }

        /// <summary>
        /// Before the Edit tab plays the book (bookPlayer.tsx): saves the page being edited, whose id is
        /// posted, so that the book's file has what the author just did, and replies with the address of
        /// that file. Saving loads the page again.
        /// </summary>
        private void HandleSaveAndGetBookUrl(ApiRequest request)
        {
            var pageId = request.RequiredPostString();
            if (View.Model.JumpToPage(pageId))
                request.ReplyWithText(request.CurrentBook.GetPathHtmlFile().ToLocalhost());
            else
                request.Failed($"The edit tab could not save page {pageId}.");
        }

        /// <summary>
        /// This one is for the snapping function on dragging origami splitters.
        /// </summary>
        /// <param name="request"></param>
        private void HandlePrevPageSplit(ApiRequest request)
        {
            var id = request.RequiredParam("id");
            var orientation = request.RequiredParam("orientation");
            IPage prevPage = null;
            foreach (var page in request.CurrentBook.GetPages())
            {
                if (page.Id == id)
                {
                    if (prevPage != null)
                    {
                        // prevPage is the one we want.
                        var classPosition =
                            orientation == "horizontal" ? "position-top" : "position-left";
                        var topSplitPanes = prevPage
                            .GetDivNodeForThisPage()
                            .SafeSelectNodes(
                                $".//div[contains(@class, 'split-pane-component') and contains(@class, '{classPosition}')]"
                            )
                            .Cast<SafeXmlElement>()
                            .ToArray();
                        // Enhance: this could reasonably do something fancier like finding the top-level split
                        // and using it if horizontal, even if there are other horizontal splits.
                        if (topSplitPanes.Length == 1)
                        {
                            // The stylesheet sets the position at 50%,
                            // so if the element doesn't have it set explicitly as an override,
                            // it will be at 50%.
                            var split = "50";

                            var style = topSplitPanes[0].GetAttribute("style");
                            if (!string.IsNullOrEmpty(style))
                            {
                                var styleKeyword = orientation == "horizontal" ? "bottom" : "right";
                                var matches = new Regex($"{styleKeyword}: (.*)%").Match(style);
                                if (matches.Success)
                                    split = matches.Groups[1].Value;
                            }
                            request.ReplyWithText(split);
                            return;
                        }
                    }
                    request.ReplyWithText("none");
                    return;
                }

                prevPage = page;
            }
            request.ReplyWithText("none");
        }

        private void HandleSourceTextTab(ApiRequest request)
        {
            var langTag = request.RequiredPostString();
            // There's a puzzle here that I encountered when converting from GeckoFx.
            // The code in BloomHintBubbles that adds the special item for 'hint' sets the
            // sourceTextTab that old code in _browser1_OnBrowserClick was looking for,
            // as if expecting that 'hint' would make that tab the default for other bubbles
            // just as it works for a language. One reason it didn't work before was that
            // the 'target' in that tab was typically the img, not the li element that has
            // the sourceTextTab attribute. So I made the JS call this method when that tab
            // is clicked, and that works. But setting Settings.Default.LastSourceLanguageViewed
            // to "hint" still does not work. I'm not sure why, nor whether that behavior is
            // wanted. However, saving it to LastSourceLanguageViewed when it doesn't work
            // causes the previously remembered language to be forgotten, so for now,
            // I'm coding it here to ignore 'hint'.
            if (langTag != "hint")
            {
                // If this is a different language than the current one, shift the current to secondary
                if (langTag != Settings.Default.LastSourceLanguageViewed)
                {
                    Settings.Default.LastSourceLanguageViewed2 = Settings
                        .Default
                        .LastSourceLanguageViewed;
                    Settings.Default.LastSourceLanguageViewed = langTag;
                    Settings.Default.Save();
                }
            }
            request.PostSucceeded();
        }

        private void HandlePasteImage(ApiRequest request)
        {
            dynamic data = DynamicJson.Parse(request.RequiredPostJson());
            ((DynamicJson)data).TryGetValue("pageBackgroundColor", out string pageBackgroundColor);
            try
            {
                PasteImage(
                    data.imageId,
                    UrlPathString.CreateFromUrlEncodedString(data.imageSrc),
                    data.imageIsGif,
                    pageBackgroundColor
                );
            }
            catch (InvalidOperationException e)
            {
                request.Failed(System.Net.HttpStatusCode.BadRequest, e.Message);
                return;
            }
            request.PostSucceeded();
        }

        protected virtual void PasteImage(
            string imageId,
            UrlPathString priorImageSrc,
            bool imageIsGif,
            string pageBackgroundColor
        )
        {
            View.OnPasteImage(imageId, priorImageSrc, imageIsGif, pageBackgroundColor);
        }

        // Ctrl-V seems to be only possible to intercept in Javascript.
        // This makes it do the same as the Paste button.
        private void HandlePaste(ApiRequest request)
        {
            View.OnPaste(this, EventArgs.Empty);
            request.PostSucceeded();
        }

        private void HandleTopBarButtonClick(ApiRequest request)
        {
            dynamic data = DynamicJson.Parse(request.RequiredPostJson());
            // If we don't force the focus to the main editing browser, our browser with the buttons will steal it and cut/copy, etc. won't work.
            View.Browser.Focus();

            // Paste is tricky. We need C# to tell us if there is an image on the clipboard or not.
            // We don't want to go to the browser from here or we'll just end up coming back to C# and
            // back to the browser. So shortcut it and call the C# stuff directly.
            if (data.command == "paste")
            {
                HandlePaste(request);
                return;
            }

            View.Browser.RunJavascriptAsync(
                $"workspaceBundle?.getEditablePageBundleExports()?.topBarButtonClick({data})"
            );
            request.PostSucceeded();
        }

        private void HandleUpdateTopBarDropdownDisplay(ApiRequest request)
        {
            View.UpdateDropdownButtons();
            request.PostSucceeded();
        }

        private void HandleGetContentLanguageUsage(ApiRequest request)
        {
            request.ReplyWithJson(View.GetContentLanguageUsage());
        }

        private void HandleContentLanguageUsageChange(ApiRequest request)
        {
            dynamic data = request.RequiredPostDynamic();
            var languageTag = (string)data.languageTag;
            var isUsedForContent = Convert.ToBoolean(data.isUsedForContent);

            View.Browser.Focus();
            View.HandleContentLanguageUsageChange(languageTag, isUsedForContent);
            request.PostSucceeded();
        }

        private void HandleGetLayoutChoiceData(ApiRequest request)
        {
            request.ReplyWithJson(View.GetLayoutChoicesMenu());
        }

        private void HandleLayoutChoiceChange(ApiRequest request)
        {
            dynamic data = request.RequiredPostDynamic();
            var layoutClassName = (string)data.layoutChoiceId;

            View.Browser.Focus();
            View.HandleLayoutChoicesMenuAction(layoutClassName);
            request.PostSucceeded();
        }

        private void HandleCopyImage(ApiRequest request)
        {
            dynamic data = DynamicJson.Parse(request.RequiredPostJson());
            View.OnCopyImage(
                UrlPathString.CreateFromUrlEncodedString(data.imageSrc),
                data.imageIsGif
            );
            request.PostSucceeded();
        }

        private void RequestDefaultTranslationGroupContent(ApiRequest request)
        {
            View.Model.RequestDefaultTranslationGroupContent(request);
        }

        private void HandleGetBookLangs(ApiRequest request)
        {
            var bookData = request.CurrentBook.BookData;
            dynamic answer = new ExpandoObject();
            answer.V = bookData.Language1.Name;
            answer.N1 = bookData.MetadataLanguage1.Name;
            var n2Name = bookData.MetadataLanguage2?.Name;
            answer.N2 = string.IsNullOrEmpty(n2Name) ? "-----" : n2Name;
            request.ReplyWithJson(answer);
        }

        private void HandleIsTextSelected(ApiRequest request)
        {
            EditingModel.IsTextSelected = request.RequiredPostBooleanAsJson();
            request.PostSucceeded();
        }

        private void HandleDuplicatePageMany(ApiRequest request)
        {
            var model = View.Model;
            var requestData = DynamicJson.Parse(request.RequiredPostJson());
            request.PostSucceeded();
            model.DuplicatePageManyTimes(
                (int)requestData.numberOfTimes,
                (string)requestData.pageId
            );
        }

        /// <summary>
        /// Despite the "editView" name, this is NOT reached only from the Edit tab, and the depth
        /// counter it drives (EditingView.SetModalState) locks navigation for the whole workspace.
        /// Most dialogs that post here gate it on their mode being Mode.Edit, but the Copyright and
        /// License dialog does not, and it is reachable from the Publish tab via Publish > Web's
        /// "Missing Copyright" link. So a dialog opened from Publish can lock and unlock the shared
        /// navigation flag, which since BL-16654 also greys out the publish-tool switcher.
        /// We looked at gating this to the Edit tab and decided against it: locking while a modal
        /// dialog is up is the behavior we want wherever the dialog was opened from, and the gate is
        /// in the callers rather than here. It is safe today only because that link appears when the
        /// copyright is missing, which is itself what stops an upload from being in progress — an
        /// invariant worth knowing about if you change either end.
        /// </summary>
        public void HandleSetModalState(ApiRequest request)
        {
            lock (request)
            {
                View.SetModalState(request.RequiredPostBooleanAsJson());
                request.PostSucceeded();
            }
        }

        private void HandleChooseWidget(ApiRequest request)
        {
            using (
                var dlg = new MiscUI.BloomOpenFileDialog
                {
                    Filter = "Widget files|*.wdgt;*.html;*.htm",
                }
            )
            {
                var result = dlg.ShowDialog();
                if (result != DialogResult.OK)
                {
                    request.ReplyWithText("");
                    return;
                }

                var fullWidgetPath = dlg.FileName;
                var ext = Path.GetExtension(fullWidgetPath).ToLowerInvariant();
                if (
                    ext.EndsWith("htm", StringComparison.Ordinal)
                    || ext.EndsWith("html", StringComparison.Ordinal)
                )
                {
                    fullWidgetPath = WidgetHelper.CreateWidgetFromHtmlFolder(fullWidgetPath);
                    if (String.IsNullOrEmpty(fullWidgetPath))
                    {
                        // treat an error in creating the widget the same as canceling (BL-15421)
                        request.ReplyWithText("");
                        return;
                    }
                }
                UrlPathString activityRelativePathUrl = View.Model.AddWidgetFilesToBookFolder(
                    fullWidgetPath
                );
                request.ReplyWithText(activityRelativePathUrl.UrlEncodedForHttpPath);
                // clean up the temporary widget file we created.
                if (fullWidgetPath != dlg.FileName)
                    RobustFile.Delete(fullWidgetPath);
            }
        }

        private void HandleGetColorsUsedInBookCanvasElements(ApiRequest request)
        {
            var model = View.Model;
            if (!model.HaveCurrentEditableBook)
            {
                request.ReplyWithText("");
                return;
            }
            var currentBook = View.Model.CurrentBook;
            // Enhance: Two ideas. (1) Get colors from the current page first, in case the book has too many
            // colors to fit in our dialog's swatch array. (2) Order the list returned by frequency, so the most
            // frequently used colors are at the front of the resultant swatch array.
            var currentBookDom = currentBook.OurHtmlDom;
            var colors = currentBookDom.GetColorsUsedInBookCanvasElements();
            request.ReplyWithText("[" + String.Join(",", colors) + "]");
        }

        private void HandlePageDomLoaded(ApiRequest request)
        {
            // The load id identifies this particular load of the page, so that snapshots from a
            // load we have moved on from can be ignored (see PageSnapshot).
            var requestData = DynamicJson.Parse(request.RequiredPostJson());
            string pageId = requestData.pageId;
            string loadId = requestData.loadId;
            // The navigation number from the page's URL, or absent if its URL had none (see
            // EditingModel.HandlePageDomLoadedEvent).
            int? navigationNumber = requestData.IsDefined("navigationNumber")
                ? (int?)(int)requestData.navigationNumber
                : null;
            View.Model.HandlePageDomLoadedEvent(pageId, loadId, navigationNumber);
            request.PostSucceeded();
        }

        private void HandleSaveToolboxSetting(ApiRequest request)
        {
            var settingString = request.RequiredPostString();
            View.Model.SaveToolboxSettings(settingString);
            request.PostSucceeded();
        }

        private void HandleSetTopic(ApiRequest request)
        {
            var topicString = request.RequiredPostString();
            // RequiredPostString cannot be empty, so we use a substitute value for empty.
            if (topicString == "<NONE>")
                topicString = "";
            View.Model.SetTopic(topicString);
            request.PostSucceeded();
        }

        public void HandleTopics(ApiRequest request)
        {
            var keyToLocalizedTopicDictionary = new Dictionary<string, string>();
            foreach (var topic in BookInfo.TopicsKeys)
            {
                var localized = LocalizationManager.GetDynamicString(
                    "Bloom",
                    "Topics." + topic,
                    topic,
                    @"shows in the topics chooser in the edit tab"
                );
                keyToLocalizedTopicDictionary.Add(topic, localized);
            }

            var localizedNoTopic = LocalizationManager.GetDynamicString(
                "Bloom",
                "Topics.NoTopic",
                "No Topic",
                @"shows in the topics chooser in the edit tab"
            );
            var arrayOfKeyValuePairs =
                from key in keyToLocalizedTopicDictionary.Keys
                orderby keyToLocalizedTopicDictionary[key]
                select $"{{\"englishKey\":\"{key}\",\"translated\":\"{keyToLocalizedTopicDictionary[key]}\"}}";
            var data = new List<string>
            {
                $"{{\"englishKey\":\"No Topic\",\"translated\":\"{localizedNoTopic}\"}}",
            };
            data.AddRange(arrayOfKeyValuePairs);
            dynamic answer = new ExpandoObject();
            answer.Topics = data.ToArray();
            if (View == null || View.Model == null || View.Model.CurrentBook == null)
            {
                // Happens in unit tests.
                answer.Current = "";
            }
            else
            {
                var currentBook = View.Model.CurrentBook;
                var currentTopicKey = currentBook
                    .BookData.GetVariableOrNull("topic", "en")
                    .Unencoded;
                if (string.IsNullOrEmpty(currentTopicKey))
                    currentTopicKey = "No Topic";
                answer.Current = currentTopicKey;
            }

            request.ReplyWithJson(answer);
        }

        private void HandleAddImageFromUrl(ApiRequest request)
        {
            var desiredFileNameWithoutExtension = request.RequiredPostString(
                "desiredFileNameWithoutExtension"
            );
            var url = request.RequiredPostString("url");

            try
            {
                // When this is done, it will send a websocket message of the form "makeThumbnailFile-" + imageId
                Task.Run(() => View.AddImageFromUrlAsync(desiredFileNameWithoutExtension, url));
                request.PostSucceeded();
            }
            catch (Exception ex)
            {
                request.Failed("Error adding image: " + ex.Message);
            }
        }

        private void HandleGetCurrentBookId(ApiRequest request)
        {
            if (request.CurrentBook == null)
            {
                // it's not obvious what to do here. but HandleGetColorsUsedInBookCanvasElements()
                // has this kind of logic.
                request.ReplyWithText("");
                return;
            }
            request.ReplyWithText(request.CurrentBook.ID);
        }
    }
}
