///<reference path="./jquery.hasAttr.d.ts" />
/// <reference path="../../typings/jquery.qtip.d.ts" />
import $ from "jquery";
import bloomQtipUtils from "./bloomQtipUtils";
import {
    cleanupImages,
    endImagePaste,
    getImageTransparencyMode,
    getOwningPageBackgroundColor,
    HandleImageError,
    normalizeCoverImageDesignation,
    buildSrcWithTransparentParam,
    pageBackgroundNeedsTransparency,
    refreshTransparencyIfBackgroundImage,
    SetupMetadataButton,
    SetupResizableElement,
    SetupImagesInContainer,
} from "./bloomImages";
import {
    removeTransientVideoTimestampParams,
    SetupVideoEditing,
} from "./bloomVideo";
import { SetupWidgetEditing } from "./bloomWidgets";
import {
    clearInlineImageSelection,
    commitInlineImageUndoForImageChange,
    prepareInlineImageUndoForImageChange,
    removeCkEditorAttributesFromInlineImages,
    setupInlineImages,
} from "./inlineImages";
import { kInlineImageClass } from "./inlineImageConstants";
import {
    elementOf,
    kTableInTextClass,
    putBackLiveTables,
    removeUnusedParagraphsBelowTables,
    tablesInTextOf,
} from "./tableInTextConstants";
import {
    cleanupInlineImageInteractions,
    adjustInlineImageOffsetsIfBlockSizeChanged,
    inlineImagePictureChanged,
    keepInlineImageSelectionOutOfCkeditorSnapshots,
    setupInlineImageInteractions,
} from "./inlineImageInteractions";
import {
    clipboardHoldsJustAPicture,
    finishPasteImageAsInlineImage,
    getInlineImagePasteTarget,
    isInlineImagePasteId,
    pasteClipboardImage,
    pasteImageIntoTextAsInlineImage,
} from "./inlineImagePaste";
import { setupOrigami, cleanupOrigami } from "./origami";
import {
    SetupTableEditing,
    removeTableEditingMarkupFromClone,
} from "./tableEditing";
import {
    pasteTableIntoText,
    pasteTableIntoTextFromEvent,
    selectionTouchesTableInText,
    keepTableEditingOutOfCkeditorSnapshots,
    setUpCopiedTablesInText,
    setupTablesInText,
} from "./tablesInText";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";
import StyleEditor from "../StyleEditor/StyleEditor";
import OverflowChecker from "../OverflowChecker/OverflowChecker";
import BloomField from "../bloomField/BloomField";
import BloomNotices from "./bloomNotices";
import BloomSourceBubbles from "../sourceBubbles/BloomSourceBubbles";
import BloomHintBubbles from "./BloomHintBubbles";
import {
    addRequestPageContentDelay,
    getActiveDelayIds,
    removeRequestPageContentDelay,
    whenNoActiveDelays,
    wrapWithRequestPageContentDelay,
} from "./pageContentDelays";
import {
    CanvasElementManager,
    initializeCanvasElementManager,
    theOneCanvasElementManager,
} from "./canvasElementManager/CanvasElementManager";
import { getCanvasElementManager } from "../toolbox/canvas/canvasElementPageBridge";
import type { ToolBox } from "../toolbox/toolbox";
import {
    canUndoImageOperation,
    clearImageOperationUndoState,
    commitPendingImageOperationUndo,
    prepareUndoForImageOperation,
    undoImageOperation,
} from "./ImageUndoManager";
import {
    kCanvasElementClass,
    kCanvasElementSelector,
} from "../toolbox/canvas/canvasElementConstants";
import "../../modified_libraries/jquery-ui/jquery-ui-1.10.3.custom.min.js";
import "./jquery.hasAttr.js"; //reviewSlog for CenterVerticallyInParent
import "../../lib/jquery.qtip.js";
import "../../lib/jquery.qtipSecondary.js";
import "../../lib/long-press/jquery.longpress.js";
import {
    doWhenWorkspaceBundleLoaded,
    getToolboxBundleExports,
} from "./workspaceFrames";
import { handleUndo } from "../undo/pageUndo";
import { showInvisibles, hideInvisibles } from "./showInvisibles";

//promise may be needed to run tests with phantomjs
//import promise = require('es6-promise');
//promise.Promise.polyfill();
import axios from "axios";
import { post, postBoolean, postJson } from "../../utils/bloomApi";
import { showRequestStringDialog } from "../../react_components/RequestStringDialog";

import { hookupLinkHandler } from "../../utils/linkHandler";
import {
    BloomPalette,
    getHexColorsForPalette,
} from "../../react_components/color-picking/bloomPalette";
import { ckeditableSelector } from "../../utils/shared";
import {
    isShowingOtherPagesHere,
    wasOpenedByClickingItInTheGrid,
} from "./bookGridView";
import { EditableDivUtils } from "./editableDivUtils";
import {
    externalCaptureErrorForPendingWork,
    kExternalCaptureMaxWaitMs,
} from "./pageContentCapturePolicy";
import { setupDragActivityTabControl } from "../toolbox/games/GameTool";
import { addScrollbarsToPage, cleanupNiceScroll } from "bloom-player";
import { removeNiceScrollArtifacts } from "./niceScrollCleanup";
import { removeScrollOffsets, trackScrollOffsets } from "./scrollOffset";
import { removeEditorChromeFromClone } from "./editorChromeCleanup";
import { sendSnapshotNow, stopWatchingPageForSnapshots } from "./pageSnapshot";
import { setupBookLinkGrids } from "./linkGrid";
import { fitImageOverTextSplits } from "./autoFitImageOverTextSplits";
import PlaceholderProvider from "./PlaceholderProvider";
import { initChoiceWidgetsForEditing } from "./simpleComprehensionQuiz";
import { setupPageLayoutMenu } from "../toolbox/canvas/customXmatterPage";
import { setupTextContextMenu } from "../textContextMenu/TextContextMenu";
import { resetAbovePageControls } from "./AbovePageControls";
import { trackCkeditorChanges } from "../undo/ckeditorChanges";
import { keepTypingWhenCkEditorLoads } from "./keepTypingWhenCkEditorLoads";
import { theOneUndoStack } from "../undo/UndoStack";
import { recordFractionOfPageOnImageSlots } from "./imageTargetResolution";
import {
    readClipboardText,
    writeClipboardText,
} from "../../utils/bloomClipboard";

// Allows toolbox code to make an element properly in the context of this iframe.
export function makeElement(
    html: string,
    parent: JQuery,
    resizableArgs,
    draggableArgs,
): JQuery {
    const result = $(html);
    if (parent) {
        parent.prepend(result);
    }
    if (resizableArgs) {
        result.resizable(resizableArgs);
    }
    if (draggableArgs) {
        result.draggable(draggableArgs);
    }
    return result;
}

// Focus the text box Bloom picks for the user when a page loads. With the other pages of the book
// showing, bookGridView.ts has already put the page where it belongs in the view (where the user
// clicked it, or in the middle), and the browser's usual scroll to a focused box that is off
// screen would move it from there. So when the page does not fit in the page frame (a large zoom,
// a small window), the box Bloom picked can have the focus while it is off screen, and the user
// does not see the text cursor until they scroll to it or type: the browser scrolls the text
// cursor into view when they type. (A page opened by clicking it gets its focus from that click
// instead, so that box is one the user could see; see replayTheClickThatOpenedThisPage().)
function focusTextBoxOnNewPage(textBox: Element): void {
    (textBox as HTMLElement).focus({
        preventScroll: isShowingOtherPagesHere(),
    });
}

function isBrOrWhitespace(node) {
    return (
        node &&
        ((node.nodeType === 1 && node.nodeName.toLowerCase() === "br") ||
            (node.nodeType === 3 && /^\s*$/.test(node.nodeValue)))
    );
}

function removeTrailingWhiteSpace(node) {
    if (node && node.nodeType === 3 && node.nodeValue) {
        // Removes one or more (+) whitespace (\s) at the end ($), across multiple lines (m)
        node.nodeValue = node.nodeValue.replace(/\s+$/m, "");
    }
}

function TrimTrailingLineBreaksInDivs(node) {
    //    while ( isBrOrWhitespace(node.firstChild) ) {
    //        node.removeChild(node.firstChild);
    //    }
    while (isBrOrWhitespace(node.lastChild)) {
        node.removeChild(node.lastChild);
    }
    // Without this, FF can display a space which isn't a space due to a trailing \r\n
    removeTrailingWhiteSpace(node.lastChild);
}

function Cleanup() {
    // for stuff bloom introduces, just use this "bloom-ui" class to have it removed
    $(".bloom-ui").each(function () {
        $(this).remove();
    });

    bloomQtipUtils.cleanupBubbles(); // all 3 kinds!

    $("*.editTimeOnly").remove();
    $("*.dragHandle").remove();
    $("*").removeAttr("data-easytabs");

    $("div.ui-resizable-handle").remove();
    $("div, figure").each(function () {
        $(this).removeClass("ui-draggable");
        $(this).removeClass("ui-resizable");
        // obsolete, but we'll keep the cleanup for a while
        $(this).removeClass("hoverUp");
    });
    $("span").each(function () {
        $(this).removeClass("ui-disableHighlight");
        $(this).removeClass("ui-enableHighlight");
    });

    $("button")
        // Note, previously this was just removing all <button>s.
        // We could have instead decided to enforce the rule that temporary
        // ui elements are supposed to have ".bloom-ui" (see above in this function)
        // Feeling cowardly, I'm introducing page-content so as to change existing behavior as little as possible.
        .not($(".page-content"))
        .each(function () {
            $(this).remove();
        });

    $("div.bloom-editable").each(function () {
        TrimTrailingLineBreaksInDivs(this);
    });

    cleanupImages();
    cleanupOrigami();
    // The live page, so we want bloom-player's version: it tears down the niceScroll instances
    // themselves, not just the traces they leave in the DOM (which is all removeNiceScrollArtifacts
    // can do, since that has to work on a detached clone).
    cleanupNiceScroll();
    // The inline image handles are bloom-ui, so they have already been removed. The class that
    // marks an inline image as selected is on the wrapper itself, which is saved with the book.
    cleanupInlineImageInteractions();
}

//add a delete button which shows up when you hover
function SetupDeletable(containerDiv) {
    $(containerDiv)
        .mouseenter(function () {
            const button = $(
                "<button class='deleteButton smallImageButton' title='Delete'></button>",
            );
            $(button).click(() => {
                $(containerDiv).remove();
            });
            $(this).prepend(button);
        })
        .mouseleave(function () {
            $(this)
                .find(".deleteButton")
                .each(function () {
                    $(this).remove();
                });
        });

    return $(containerDiv);
}

// The key handlers a bloom-editable gets for editing: F6 superscript, F7/F8 and Ctrl+Alt+0/1/2
// paragraph styles, and Ctrl+Shift+Space to show invisibles. Page load gives them to every box
// (AddEditKeyHandlers); setUpBoxesBuiltAfterLoad gives them to a box added later.
export function addEditKeyHandlersToBoxes(boxes: JQuery) {
    //Make F6 apply a superscript style (later we'll change to ctrl+shift+plus, as word does. But capturing those in js by hand is a pain.
    //nb: we're avoiding ctrl+plus and ctrl+shift+plus (as used by MS Word), because they means zoom in browser. also three keys is too much
    boxes.on("keydown", (e) => {
        const isF6 = e.key === "F6";
        if (!isF6) return;
        const selection = document.getSelection();
        if (selection) {
            // NB: by using execCommand, we get undo-ability
            document.execCommand(
                "insertHTML",
                false,
                "<sup>" + document.getSelection() + "</sup>",
            );
        }
    });

    //ctrl alt 0 is from google drive for "normal text"
    boxes.on("keydown", (e) => {
        const isCtrlAlt0 =
            e.ctrlKey && e.altKey && !e.shiftKey && e.key === "0";
        if (!isCtrlAlt0) return;
        e.preventDefault();
        document.execCommand("formatBlock", false, "P");
    });

    // Make F7 apply top-level header style (H1)
    boxes.on("keydown", (e) => {
        const isF7 = e.key === "F7";
        if (!isF7) return;
        e.preventDefault();
        document.execCommand("formatBlock", false, "H1");
    });
    boxes.on("keydown", (e) => {
        const isCtrlAlt1 =
            e.ctrlKey && e.altKey && !e.shiftKey && e.key === "1";
        if (!isCtrlAlt1) return;
        // ctrl alt 1 is from google drive
        e.preventDefault();
        document.execCommand("formatBlock", false, "H1");
    });

    // Make F8 apply header style (H2)
    boxes.on("keydown", (e) => {
        const isF8 = e.key === "F8";
        if (!isF8) return;
        e.preventDefault();
        document.execCommand("formatBlock", false, "H2");
    });
    boxes.on("keydown", (e) => {
        const isCtrlAlt2 =
            e.ctrlKey && e.altKey && !e.shiftKey && e.key === "2";
        if (!isCtrlAlt2) return;
        // ctrl alt 2 is from google drive
        e.preventDefault();
        document.execCommand("formatBlock", false, "H2");
    });

    // for testing only: show invisibles
    boxes
        .on("keydown", (e) => {
            const isCtrlShiftSpace =
                e.ctrlKey && e.shiftKey && !e.altKey && e.key === " ";
            if (!isCtrlShiftSpace) return;
            showInvisibles(e);
        })
        // when user releases any key or clicks away from the editable
        // (if we only listen for keyup of the CTL+SHIFT+SPACE, it doesn't trigger if user lifts keys in wrong order)
        .on("keyup blur", (e) => {
            hideInvisibles(e);
        });
}

// Add various editing key handlers
function AddEditKeyHandlers(container) {
    addEditKeyHandlersToBoxes($(container).find("div.bloom-editable"));

    // Ctrl+Space: "clear formatting" on the current selection. We route this through the CKEditor
    // instance that currently has focus (rather than the browser's document.execCommand) so that
    // (a) it uses our removeFormat configuration/filter, which strips exactly the inline formatting
    // our toolbar produces (bold, italic, underline, superscript, text color) while preserving
    // Bloom's structural spans, and (b) the edit goes through CKEditor's change/undo machinery so
    // it is noticed and saved. CKEditor breaks up partially-selected enclosing elements as needed.
    $(document).on("keydown", (e) => {
        if (e.key === " " && e.ctrlKey && !e.shiftKey && !e.altKey) {
            const editor = CKEDITOR.currentInstance;
            if (editor) {
                e.preventDefault();
                editor.execCommand("removeFormat");
            }
        }
    });

    $(document).on("keydown", (e) => {
        // Ctrl+R: right justify
        if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "r") {
            e.preventDefault();
            document.execCommand("justifyright", false);
            return;
        }
        // Ctrl+L: left justify
        if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "l") {
            e.preventDefault();
            document.execCommand("justifyleft", false);
            return;
        }
        // Ctrl+Shift+E: center (matches Google Docs behavior)
        if (
            e.ctrlKey &&
            e.shiftKey &&
            !e.altKey &&
            e.key &&
            e.key.toLowerCase() === "e"
        ) {
            e.preventDefault();
            document.execCommand("justifycenter", false);
            return;
        }
    });

    // Note, CTRL+N is also caught, but up on the Shell where it is turned into an event,
    // so that it can be caught even when the focus isn't on the browser
}

// Runs `task` with the toolbox once the toolbox frame has loaded.
function doWithToolbox(task: (toolbox: ToolBox) => void) {
    doWhenWorkspaceBundleLoaded((rootFrameExports) => {
        rootFrameExports.doWhenToolboxLoaded((toolboxFrameExports) => {
            const toolbox = toolboxFrameExports.getTheOneToolbox();
            // toolbox might be undefined in unit testing?
            if (toolbox) {
                task(toolbox);
            }
        });
    });
}

// Lets whichever toolbox tool is open (Talking Book, the readers and others) set up the text
// boxes in `container`, and adjusts the tool list when `container` holds the page.
function configureContainerForTools(container: HTMLElement) {
    doWithToolbox((toolbox) => {
        toolbox.configureElementsForTools(
            $(container).find(".bloom-editable").toArray(),
        );
        const page = container.getElementsByClassName("bloom-page")[0] as
            | HTMLElement
            | undefined;
        // When this is called initially on page load, container is the body,
        // and we will find a bloom-page and adjust the tool list.
        // If it is called later to adjust something like an image-container,
        // the toolbox should already be set for this page.
        // In that case we won't find a page inside it, which is fine since
        // we don't need to adjust the tool list again.
        if (page) {
            toolbox.adjustToolListForPage(page);
        }
    });
}

// Lets the toolbox tools set up `boxes`, text boxes added after page load. Only the new boxes
// are passed: passing their groups would bind the tools' handlers a second time on the groups'
// other boxes.
export function configureElementsForTools(boxes: HTMLElement[]) {
    doWithToolbox((toolbox) => toolbox.configureElementsForTools(boxes));
}

// Keeps a data-text attribute on each box equal to its text, for stylesheets that need to see the
// text (a translation group with bloom-text-for-css).
export function keepDataTextUpToDate(boxes: JQuery) {
    boxes.each(function () {
        // initially fill it
        $(this).attr("data-text", this.textContent);
        // keep it up to date
        $(this).on("blur paste input", function () {
            $(this).attr("data-text", this.textContent);
        });
    });
}

// In a box whose translation group has bloom-userCannotModifyStyles (BL-5575), paste only the
// clipboard's plain text, so a paste cannot bring in formatting. (Converting standard format
// verse markers on paste is BloomField.convertStandardFormatVerseMarkersToSuperscript's job.)
export function addPlainTextPasteHandler(boxes: JQuery) {
    boxes.on("paste", function (e) {
        const theEvent = e.originalEvent as ClipboardEvent;
        if (!theEvent.clipboardData) return;

        const s = theEvent.clipboardData.getData("text/plain");
        if (s === null || s === "") return;

        if ($(this).parent().hasClass("bloom-userCannotModifyStyles")) {
            e.preventDefault();
            document.execCommand("insertText", false, s);
            //NB: odd that this doesn't work?! document.execCommand("paste", false, s);
            return;
        }
    });
}

//html5 provides for a placeholder attribute, but not for contenteditable divs like we use.
//So one of our foundational stylesheets looks for @data-placeholder and simulates the
//@placeholder behavior.
//Now, what's going on here is that we also support
//<label class='placeholder'> inside a div.bloom-translationGroup to get this placeholder
//behavior on each of the fields inside the group .
//Using <label> instead of the attribute makes the html much easier to read, write, and add additional
//behaviors through classes.
//So the job of this bit here is to take the label.placeholder and create the data-placeholders.
export function addPlaceholdersFromLabels(labels: JQuery) {
    labels.each(function () {
        const labelText = $(this).text();

        //put the attributes on the individual child divs
        $(this)
            .parent()
            .find(".bloom-editable")
            .each(function () {
                //enhance: it would make sense to allow each of these to be customized for their div
                //so that you could have a placeholder that said "Name in {lang}", for example.
                $(this).attr("data-placeholder", labelText);
                //next, it's up to CSS to draw the placeholder when the field is empty.
            });
    });
}

// Add little language tags. (At one point we limited this to visible .bloom-editable divs,
// probably as an optimization since there can be other-language divs present but hidden.
// But there may be yet others that are not visible when we run this but which soon will be,
// such as image descriptions. We don't seem to need the optimization, so let's just do
// them all.)
export function AddLanguageTags(container) {
    addLanguageTagsToBoxes($(container).find(".bloom-editable"));
}

// The language tags of AddLanguageTags, for the editable ones among `boxes`. Every box's tag is
// worked out before any box is changed, so the page is laid out once to measure the boxes rather
// than once per box. (The tag is drawn by an absolutely positioned :after, so it does not change a
// box's width.)
export function addLanguageTagsToBoxes(boxes: JQuery) {
    const editableBoxes = boxes.filter("[contentEditable=true]").toArray();
    const tags = editableBoxes.map((box) => languageTagFor(box));
    editableBoxes.forEach((box, index) => {
        // If this DIV already had a language tag, remove the content in case we decide the situation has changed.
        box.removeAttribute("data-languageTipContent");
        const whatToSay = tags[index];
        if (whatToSay !== undefined) {
            // Put whatToSay into data attribute for pickup by the css
            box.setAttribute("data-languageTipContent", whatToSay);
        }
    });
}

// What the language tag of `box` should say, or undefined if it should have none.
// The checks that need no layout come before the one that measures the box.
function languageTagFor(box: HTMLElement): string | undefined {
    const $this = $(box);

    const key = $this.attr("lang");
    if (key !== undefined && (key === "*" || key.length < 1)) {
        return undefined; //seeing a "*" was confusing even to me
    }
    // z is not a real language, it is used for prototype blocks, which are NEVER visible.
    // Searching for it causes missing-localization toasts if attempted.
    if (key === "z") {
        return undefined;
    }

    // if this or any parent element has the class bloom-hideLanguageNameDisplay, we don't want to show any of these tags
    // first usage (for instance) was turning off language tags for a whole page
    if (
        $this.hasClass("bloom-hideLanguageNameDisplay") ||
        $this.parents(".bloom-hideLanguageNameDisplay").length !== 0
    ) {
        return undefined;
    }

    // With a really small box that also had a hint qtip, there wasn't enough room and the two fought
    // with each other, leading to flashing back and forth
    // Of course that was from when Language Tags were qtips too, but I think I'll leave the restriction for now.
    // August 2024: for canvas elements, the language is now displayed in the context controls box, and isn't
    // a problem for small text boxes. (So a canvas element's box is not measured at all, which
    // spares laying out the page to measure it.)
    if (!box.closest(kCanvasElementSelector) && $this.width()! < 100) {
        return undefined;
    }

    let whatToSay = "";
    if (key !== undefined) {
        whatToSay = theOneLocalizationManager.getText(key);
        if (!whatToSay) {
            whatToSay = key; //just show the code
        }
    }
    return whatToSay;
}

function SetBookCopyrightAndLicenseButtonVisibility(container) {
    const shouldShowButton = !$(container).find("DIV.copyright").text();
    $(container)
        .find("button#editCopyrightAndLicense")
        .css("display", shouldShowButton ? "inline" : "none");
}

export function GetEditor() {
    return new StyleEditor("/bloom/bookEdit");
}

function GetOverflowChecker() {
    return new OverflowChecker();
}

// this is also called by the StyleEditor
export function SetupThingsSensitiveToStyleChanges(container: HTMLElement) {
    matchGroupFontSizesToLanguage1(
        $(container).find(".bloom-translationGroup").toArray(),
    );
}

// Gives each group the font size of its main box, so that we can use em units when setting
// padding of the translation group. Every size is read before any is written, so the page's
// styles are worked out once however many groups there are.
export function matchGroupFontSizesToLanguage1(groups: HTMLElement[]) {
    const sizes = groups.map((group) => {
        // If visibility is under the control of the appearance system for this field the child we
        // want has bloom-contentFirst, otherwise, bloom-content1.
        // At the time of this writing (6.0) this is only used for cover page titles.
        let mainChild = $(group).find(".bloom-contentFirst").first();
        if (mainChild.length === 0) {
            mainChild = $(group).find(".bloom-content1").first();
        }
        return mainChild.css("font-size");
    });
    groups.forEach((group, index) => $(group).css("font-size", sizes[index]));
}

// called by C# to remove the id attribute from the image element
export function removeImageId(imageId: string) {
    // C# calls this when a paste ends without a picture, so a save waiting for it can go ahead.
    endImagePaste(imageId);
    const imgOrImageContainer = document.getElementById(imageId);
    imgOrImageContainer?.removeAttribute("id");
}

export interface IImageInfo {
    // the id of the image element, or "makeNewCanvasElement" or an id starting with
    // "makeNewInlineImage" (see inlineImagePaste.ts) to paste an image from the clipboard
    imageId: string;
    src: string; // must already appropriately URL-encoded.
    copyright: string;
    creator: string;
    license: string;
    undoable: string;
}

export const kMakeNewCanvasElement = "makeNewCanvasElement";

export function notifyToolOfChangedImage(img?: HTMLImageElement) {
    const toolbox = getToolboxBundleExports()?.getTheOneToolbox();
    toolbox?.getExpandedTool()?.imageUpdated(img);
}

// called by c# so be careful about changing the signature, including names of parameters
export function changeImage(imageInfo: IImageInfo) {
    if (imageInfo.undoable !== "true") {
        clearImageOperationUndoState();
    }
    if (imageInfo.imageId === kMakeNewCanvasElement) {
        theOneCanvasElementManager.finishPasteImageFromClipboard(imageInfo);
        // like to do this here, but the image overlay isn't always really created yet.
        //notifyToolOfChangedImage();
        return;
    }
    if (isInlineImagePasteId(imageInfo.imageId)) {
        // The new inline image's undo entry covers its picture too, so none is recorded here.
        finishPasteImageAsInlineImage(imageInfo.imageId, (img) =>
            changeImageInfo(img, imageInfo),
        );
        return;
    }
    const imgOrImageContainer = document.getElementById(imageInfo.imageId);
    if (!imgOrImageContainer) {
        throw new Error(
            `changeImage: imageOrImageContainerId: "${imageInfo.imageId}" not found`,
        );
    }
    if (imageInfo.undoable === "true") {
        // An inline image's undo is an entry on the one undo stack, because undoing a change to it
        // means restoring the wrapper in every language's editable as well as this img's src.
        // prepareInlineImageUndoForImageChange returns true when it has taken charge of the
        // undo, and then prepareUndoForImageOperation must not be called.
        if (!prepareInlineImageUndoForImageChange(imgOrImageContainer)) {
            prepareUndoForImageOperation(imgOrImageContainer);
        }
    } else if (imgOrImageContainer.closest("." + kInlineImageClass)) {
        // This does for inline images what clearImageOperationUndoState() above does for other
        // images. After a change that cannot be undone, undo must not be able to reach older
        // inline image entries behind it. The stack can't skip an entry, so it is cleared, which
        // leaves CKEditor's typing undoable.
        theOneUndoStack.clear();
    }
    changeImageInfo(imgOrImageContainer, imageInfo);
    // id is just a temporary expedient to find the right image easily in this method.
    imgOrImageContainer.removeAttribute("id");
    theOneCanvasElementManager.updateCanvasElementForChangedImage(
        imgOrImageContainer,
    );
    if (!commitInlineImageUndoForImageChange(imgOrImageContainer)) {
        commitPendingImageOperationUndo(imgOrImageContainer);
    }
    // If this was a paste, a save waiting for the picture can go ahead now.
    endImagePaste(imageInfo.imageId);
    notifyToolOfChangedImage();
}

/**
 * Apply a new image to a known element reference, without requiring a temporary id attribute.
 * Use this from JS-initiated flows (e.g. the image gallery dialog) where the caller already
 * holds a direct reference to the element.
 */
export function changeImageByElement(
    imgOrImageContainer: HTMLElement,
    imageInfo: Omit<IImageInfo, "imageId">,
): void {
    if (imageInfo.undoable !== "true") {
        clearImageOperationUndoState();
    }
    // See changeImage for why an inline image handles its own undo here.
    if (imageInfo.undoable === "true") {
        if (!prepareInlineImageUndoForImageChange(imgOrImageContainer)) {
            prepareUndoForImageOperation(imgOrImageContainer);
        }
    } else if (imgOrImageContainer.closest("." + kInlineImageClass)) {
        theOneUndoStack.clear();
    }
    changeImageInfo(imgOrImageContainer, imageInfo as IImageInfo);
    theOneCanvasElementManager.updateCanvasElementForChangedImage(
        imgOrImageContainer,
    );
    if (!commitInlineImageUndoForImageChange(imgOrImageContainer)) {
        commitPendingImageOperationUndo(imgOrImageContainer);
    }
    notifyToolOfChangedImage();
}

export function imageOperationCanUndo(): boolean {
    return canUndoImageOperation();
}

export function imageOperationUndo(): boolean {
    const didUndo = undoImageOperation();
    return didUndo;
}

export function changeImageInfo(
    imgOrImageContainer: HTMLElement,
    imageInfo: IImageInfo,
) {
    // I can't remember why, but what this is doing is saying that if the imageContainer
    // ...or just possibly bloom-canvas in legacy or publication mode?...
    // has an <img> element, we're setting the src on that. But if it does not, we're
    // setting the background-image on the container itself.
    if (imgOrImageContainer.tagName === "IMG") {
        // We need to reset the image load error flag for a new image.  We also want to
        // install an error handler to set the flag if needed.  See BL-14241.
        (imgOrImageContainer as HTMLImageElement).classList.remove(
            "bloom-imageLoadError",
        );
        (imgOrImageContainer as HTMLImageElement).onerror = HandleImageError;
        const bgColor = getOwningPageBackgroundColor(imgOrImageContainer);
        const mode = getImageTransparencyMode(
            imgOrImageContainer,
            pageBackgroundNeedsTransparency(bgColor),
        );
        (imgOrImageContainer as HTMLImageElement).src =
            buildSrcWithTransparentParam(imageInfo.src, mode);
        // A new (or newly placeholder) background image changes whether the overlays on
        // its canvas need transparency.
        refreshTransparencyIfBackgroundImage(imgOrImageContainer);
    }
    // else if it has class bloom-imageContainer or bloom-canvas, we need to set the background-image on the container
    else if (
        imgOrImageContainer.classList.contains("bloom-imageContainer") ||
        imgOrImageContainer.classList.contains("bloom-canvas")
    ) {
        imgOrImageContainer.setAttribute(
            "style",
            "background-image:url('" + imageInfo.src + "')",
        );
    }
    imgOrImageContainer.setAttribute("data-copyright", imageInfo.copyright);
    imgOrImageContainer.setAttribute("data-creator", imageInfo.creator);
    imgOrImageContainer.setAttribute("data-license", imageInfo.license);

    // An inline image is inside a bloom-editable, and every language's editable in the
    // translation group has its own copy of it, so a new picture has to be copied to the other
    // editables, and the image selected again. Both changeImage and changeImageByElement call
    // this function, so this is the only place that has to do it.
    if (imgOrImageContainer.closest("." + kInlineImageClass)) {
        inlineImagePictureChanged(imgOrImageContainer);
    }

    const page = imgOrImageContainer.closest(
        ".bloom-page",
    ) as HTMLElement | null;
    // In case we're on a custom outside front cover page, keep the coverImage
    // designation aligned with the current best image choice.
    if (page) {
        normalizeCoverImageDesignation(page);
    }
}

// This origami checking business is related BL-13120
let hadOrigamiWhenWeLoadedThePage: boolean;
function recordWhatThisPageLooksLikeForSanityCheck(container: HTMLElement) {
    hadOrigamiWhenWeLoadedThePage = hasOrigami(container);
}
function hasOrigami(container: HTMLElement) {
    return container.getElementsByClassName("split-pane-component").length > 0;
}

// Originally, all this code was in document.load and the selectors were acting
// on all elements (not bound by the container).  I added the container bound so we
// can add new elements (such as during layout mode) and call this on only newly added elements.
// Now document.load calls this with $('body') as the container.
// REVIEW: Some of these would be better off in OneTimeSetup, but too much risk to try to decide right now.
// A box (bloom-editable) added to a translation group after load is set up by
// setUpBoxesBuiltAfterLoad (translationGroupLanguages.ts), which calls the same per-box helpers in
// the same order; a per-box step added here belongs there too.
export function SetupElements(
    container: HTMLElement,
    // undefined means it will do its best to find something to focus. "none" means don't focus anything.
    elementToFocus?: HTMLElement | "none",
) {
    recordWhatThisPageLooksLikeForSanityCheck(container);
    CanvasElementManager.recordInitialZoom(container);

    SetupImagesInContainer(container);
    // SetupImagesInContainer does not handle inline images, because they are not in a
    // bloom-canvas or bloom-imageContainer. setupInlineImages makes each language's copy match
    // and watches for the images to load.
    setupInlineImages(container);
    // This sets up the right-click menu that adds and removes inline images, and selecting,
    // dragging and resizing them.
    setupInlineImageInteractions(container);
    // An inline image's offset is a distance in pixels. If the block has changed size since the
    // offset was measured (another page size, another layout for the page, or a pane dragged in
    // Change Layout), the offset has to be worked out again, or the text after the picture is
    // pushed off the end of the block. This must run after setupInlineImages, which makes the
    // languages' copies match.
    adjustInlineImageOffsetsIfBlockSizeChanged(container);

    SetupVideoEditing(container);
    SetupWidgetEditing(container);
    SetupTableEditing(container);
    setupTablesInText(container);
    initializeCanvasElementManager();
    initChoiceWidgetsForEditing();

    $(container)
        .find(".bloom-editable")
        .each(function () {
            BloomField.ManageField(this);
        });

    // set up a click action on originalTitle if present
    const citations = container.getElementsByTagName("cite");
    const originalTitleCitations = Array.from(citations).filter(
        (c: HTMLElement) =>
            c.parentElement!.getAttribute("data-derived") ===
            "originalCopyrightAndLicense",
    );
    originalTitleCitations.forEach((titleElement: HTMLElement) => {
        if (titleElement.innerText.trim())
            titleElement.classList.remove("missingOriginalTitle");
        else titleElement.classList.add("missingOriginalTitle");
        titleElement.onclick = () => {
            showRequestStringDialog(
                titleElement.innerText,
                "EditTab.FrontMatter.EditOriginalTitleCaption",
                "Edit Original Title",
                "EditTab.FrontMatter.EditOriginalTitleLabel",
                "Original Title",
                (newTitle) => {
                    titleElement.innerText = newTitle ?? "";
                    if (titleElement.innerText.trim()) {
                        titleElement.classList.remove("missingOriginalTitle");
                    } else {
                        titleElement.classList.add("missingOriginalTitle");
                    }
                },
            );
        };
        SetupCustomMissingTitleStylesheet();
    });
    // set up a dynamic stylesheet that will show the "click to set original title"

    //make textarea edits go back into the dom (they were designed to be POST'ed via forms)
    $(container)
        .find("textarea")
        .blur(function () {
            this.innerHTML = this.value;
        });

    configureContainerForTools(container);

    SetBookCopyrightAndLicenseButtonVisibility(container);

    //CSS normally can't get at the text in order to, for example, show something different if it is empty.
    //This allows you to add .bloom-needs-data-text to a bloom-translationGroup in order to get
    //its child bloom-editable's to have data-placeholders on them
    keepDataTextUpToDate(
        $(container).find(
            ".bloom-translationGroup.bloom-text-for-css .bloom-editable",
        ),
    );
    SetupThingsSensitiveToStyleChanges(container);

    $(container)
        .find(".bloom-translationGroup")
        .each(function () {
            //in bilingual/trilingual situation, re-order the boxes to match the content languages, so that stylesheets don't have to
            // Only the group's own boxes: a table in a box's text holds groups of its own.
            const contentElements = $(this).children(
                "textarea, div.bloom-editable",
            );
            const originalOrder = contentElements.toArray();
            contentElements.sort((a, b) => {
                //using negatives so that something with none of these labels ends up with a > score and at the end
                //reviewSlog
                const scoreA =
                    ($(a).hasClass("bloom-content1") ? 1 : 0) * -3 +
                    ($(a).hasClass("bloom-content2") ? 1 : 0 * -2) +
                    ($(a).hasClass("bloom-content3") ? 1 : 0 * -1);
                const scoreB =
                    ($(b).hasClass("bloom-content1") ? 1 : 0) * -3 +
                    ($(b).hasClass("bloom-content2") ? 1 : 0 * -2) +
                    ($(b).hasClass("bloom-content3") ? 1 : 0 * -1);
                if (scoreA < scoreB) {
                    return -1;
                }
                if (scoreA > scoreB) {
                    return 1;
                }
                return 0;
            });
            //do the actual rearrangement -- but only if something actually needs to move.
            // append() detaches and re-inserts every element even when the order is already
            // correct (the normal case for a saved book), and that churn can cost a visible
            // frame of blank text after a page loads (BL-15300), besides killing the audio
            // highlight's Ranges and forcing a repair.
            const orderChanged = contentElements
                .toArray()
                .some((el, index) => originalOrder[index] !== el);
            if (orderChanged) {
                $(this).append(contentElements);
            }
        });

    addPlainTextPasteHandler($(container).find("div.bloom-editable"));

    AddEditKeyHandlers(container);

    //--------------------------------
    //keep divs vertically centered (yes, I first tried *all* the css approaches, they don't work for our situation)

    //do it initially
    $(container).find(".bloom-centerVertically").CenterVerticallyInParent();
    //reposition as needed
    $(container)
        .find(".bloom-centerVertically")
        .resize(function () {
            //nb: this uses a 3rd party resize extension from Ben Alman; the built in jquery resize only fires on the window
            $(this).CenterVerticallyInParent();
        });

    addPlaceholdersFromLabels(
        $(container).find("*.bloom-translationGroup > label.placeholder"),
    );

    $(container)
        .find("div.bloom-editable")
        .each(function () {
            $(this).attr("contentEditable", "true");
        });

    AddLanguageTags(container);

    //only make things deletable if they have the deletable class *and* page customization is enabled
    $(container)
        .find(
            "DIV.bloom-page.bloom-enablePageCustomization DIV.bloom-deletable",
        )
        .each(function () {
            SetupDeletable(this);
        });

    BloomNotices.addExperimentalNotice(container); // adds notice to Picture Dictionary pages

    $(container)
        .find(".bloom-resizable")
        .each(function () {
            SetupResizableElement(this);
        });

    SetupMetadataButton(container);

    setupBookLinkGrids(container);

    const { divsThatHaveSourceBubbles, bubbleDivs } =
        prepareSourceAndHintBubbles(container);

    PlaceholderProvider.addPlaceholders(container);

    // We seem to need a delay to get a reliable result in BloomSourceBubbles.MakeSourceBubblesIntoQtips()
    // as it calls BloomSourceBubbles.CreateAndShowQtipBubbleFromDiv(), which ends by calling
    // bloomQtipUtils.mightCauseHorizontallyOverlappingBubbles(); see the comment on this last method.
    // For getting focus set reliably, it seems best to do this whole loop inside one delay, rather than
    // have separate delays invoked each time through the loop.
    setTimeout(() => {
        makeSourceBubblesIntoQtips(bubbleDivs, divsThatHaveSourceBubbles);
        BloomSourceBubbles.setupSizeChangedHandling(divsThatHaveSourceBubbles);
        if (theOneCanvasElementManager.isCanvasElementEditingOn) {
            // If we saved the page with an indication that a particular element should be
            // active, and calling code is not specifying one, restore the one we saved.
            // This is especially useful when the page is unexpectedly reloaded, for example,
            // changing a picture.
            // Later: we decided we only want to do this if we're on the same page as last time.
            if (!elementToFocus) {
                const currentPageId = document
                    .getElementsByClassName("bloom-page")[0]
                    ?.getAttribute("id");
                const topWindow = window.top as
                    | (Window & {
                          lastPageId?: string;
                      })
                    | null;
                if (currentPageId === topWindow?.lastPageId) {
                    elementToFocus = Array.from(
                        document.getElementsByClassName(kCanvasElementClass),
                    ).find((e) =>
                        e.hasAttribute("data-bloom-active"),
                    ) as HTMLElement;
                } else {
                    // remember this page!
                    if (topWindow) {
                        topWindow.lastPageId = currentPageId ?? undefined;
                    }
                }
            }
            // If we don't have some specific reason to focus on a particular canvas element, we
            // don't want to arbitrarily select one. It seems the browser will try
            // to focus something, and sometimes it doesn't make a good choice, especially after
            // changing zoom, which for some unknown reason seems to make it want to focus the
            // first thing on the page that CAN be focused. And usually we automatically activate
            // a canvas element that gets focus.
            // Prior to /4d9ff2a0860d78ecd96771a93a839ce60ab7a8d3, we made a call here to CanvasElementManager
            // to tell it to ignore the next focusIn event. That was dubious and fragile.
            // Then just prior to this commit, we were explicitly setting the active element to undefined
            // here, but (since this is in a timeout) that could undo (for example) the sign language tool's
            // attempt to pick some video as the one it applies to.
            // In this commit, I've added code to specifically ignore focus events that immediately
            // follow change of zoom. As far as I can tell, it is therefore no longer necessary
            // to set the active element to undefined here. When we're loading a page, active element
            // will be unset initially. If something (e.g., sign language tool) sets an initial
            // active element, we don't want to unset it.
            // There may, of course, be other circumstances we haven't discovered yet where the
            // browser tries to focus the wrong thing. But if we restore this, we need to find
            // some other way that the sign language tool can set an initial active element
            // that will not be undone by this code. It's possible that data-bloom-active could be
            // used, but note that currently it only applies if we're re-loading the same page.
            // The sign language tool wants to be able to select a video (if any) on any page we load.
            // if (!elementToFocus) {
            //     // Make sure the active element is cleared if we're not setting it.
            //     theOneCanvasElementManager.setActiveElement(undefined);
            // }

            // A field the server has just opened for editing in response to a click, such as
            // the sentence about the original book on the credits page. The user asked for it,
            // so it wins over the guesses below, and the caret goes to the start of it.
            const fieldJustOpened = container.querySelector(
                "[data-bloom-focus-when-shown]",
            ) as HTMLElement | null;
            if (fieldJustOpened && elementToFocus !== "none") {
                fieldJustOpened.removeAttribute("data-bloom-focus-when-shown");
                fieldJustOpened.focus();
                EditableDivUtils.makeSelectionIn(fieldJustOpened, 0, -1, true);
                return;
            }

            if (elementToFocus !== "none") {
                // the check for visibility-code-on here prevents focusing a bloom-editable that we are just
                // showing as a prompt.
                const focusable = elementToFocus
                    ? $(elementToFocus).find(
                          ".bloom-visibility-code-on:focusable",
                      )
                    : undefined;
                // If we were passed an element to focus, it could be a new canvas element, and we'd like to
                // be all set to type in it. So we focus it.
                // I'm not sure whether this is desirable when we found one from data-bloom-active,
                // but there may be a case where the page gets reloaded while a text-editable canvas element is active.
                if (elementToFocus && focusable) {
                    focusable.each((_, e) => focusTextBoxOnNewPage(e));
                    // Ideally calling focus above has this as a side effect.
                    // However, the focusin event handler doesn't seem to get called at this point
                    // for image containers, even though we have set tabindex to zero,
                    // so make sure it becomes the active element at least.
                    theOneCanvasElementManager.setActiveElement(elementToFocus);
                    // see similar code below
                    BloomSourceBubbles.ShowSourceBubbleForElement(
                        elementToFocus,
                    );
                } else if (!wasOpenedByClickingItInTheGrid()) {
                    // (A page opened by clicking it in the grid gets the focus from that click.)
                    // It's OK not to focus anything.  The priority for focusing text boxes is:
                    // 1) empty canvas element "Text Box" which has no border to indicate that it's there
                    // 2) empty text box, whether canvas element or origami
                    // 3) origami text box, empty or not
                    // Note that image description text boxes are never focused here since we can't
                    // tell whether they're actually visible or not.
                    // See BL-14265 and the earlier BL-14109.
                    const allEditables = container.querySelectorAll(
                        "textarea, div.bloom-editable.bloom-visibility-code-on",
                    ); // :visible and :not don't work in this context
                    if (allEditables.length === 0) {
                        return;
                    }
                    const visibleEditables = Array.from(allEditables).filter(
                        (e) =>
                            e.closest(".box-header-off") === null && // these are invisible (BL-14109)
                            e.closest(".bloom-imageDescription") === null, // these may be invisible
                    );
                    if (visibleEditables.length === 0) {
                        return;
                    }
                    const emptyEditables = visibleEditables.filter(
                        (e) => !e.textContent?.trim(),
                    );
                    if (emptyEditables.length) {
                        const emptyTextBlockCanvasElement = emptyEditables.find(
                            (e) => {
                                const div = e.closest(kCanvasElementSelector);
                                if (div === null) return false;
                                return div
                                    .getAttribute("data-bubble")
                                    ?.includes("`style`:`none`");
                            },
                        );
                        if (emptyTextBlockCanvasElement) {
                            // We want to focus on the first empty canvas element text with style "none".
                            focusTextBoxOnNewPage(emptyTextBlockCanvasElement);
                            return;
                        } else {
                            // otherwise, focus on the first empty text box, whether canvas element or origami.
                            focusTextBoxOnNewPage(emptyEditables[0]);
                            return;
                        }
                    }
                    // don't want canvas elements selected here
                    const editable = visibleEditables.find(
                        (e) => e.closest(kCanvasElementSelector) === null,
                    );
                    if (editable) {
                        // focus on the first available origami text box
                        focusTextBoxOnNewPage(editable);
                    }
                }
            }
        }
    }, bloomQtipUtils.horizontalOverlappingBubblesDelay);

    // Add overflow event handlers so that when a div is overfull,
    // we add the overflow class and it gets a red background or something
    // Moved AddOverflowHandlers() after SetupImage() because some pages with lots of placeholders
    // were prematurely overflowing before the images were set to the right size.
    GetOverflowChecker().AddOverflowHandlers(container);

    const editor = GetEditor();

    // Applying this to the body element allows it to work for any bloom-editable that can get
    // focus, even ones that might not be visible (or might not exist yet) at the time we run this.
    $(document.body).on("focusin", (e) => {
        const editBox = $(e.target).closest(".bloom-editable");
        if (
            editBox.length &&
            editBox.closest(".bloom-userCannotModifyStyles").length === 0
        ) {
            editor.AttachToBox(editBox.get(0));
        }
    });

    const editableJQuery = $(container).find(".bloom-editable");

    activateLongPressFor(editableJQuery);

    // make any added over-picture elements draggable and clickable
    if (theOneCanvasElementManager) {
        theOneCanvasElementManager.initializeCanvasElementEditing();
    }

    AddXMatterLabelAfterPageLabel(container);
    ConstrainContentsOfPageLabel(container);
}

function prepareSourceAndHintBubbles(container: HTMLElement): {
    divsThatHaveSourceBubbles: HTMLElement[];
    bubbleDivs: JQuery[];
} {
    // Copy source texts out to their own div, where we can make a bubble with tabs out of them
    // We do this because if we made a bubble out of the div, that would suck up the vernacular editable area, too,
    const divsThatHaveSourceBubbles: HTMLElement[] = [];
    const bubbleDivs: JQuery[] = [];
    if ($(container).find(".bloom-preventSourceBubbles").length === 0) {
        $(container)
            .find("*.bloom-translationGroup")
            .not(".bloom-readOnlyInTranslationMode")
            .each(function () {
                if ($(this).find("textarea, div").length > 1) {
                    const bubble =
                        BloomSourceBubbles.ProduceSourceBubbles(this);
                    if (bubble.length !== 0) {
                        divsThatHaveSourceBubbles.push(this);
                        bubbleDivs.push(bubble);
                    }
                }
            });
    }

    //NB: this should be after the ProduceSourceBubbles(), because hint-bubbles are lower
    // priority, and should not show if we already have a source bubble.
    // (Eventually we may make the hint part of the source bubble when there is one...Bl-4295.)
    // This would happen with the Book Title, which would have both
    // when there are source languages to show
    BloomHintBubbles.addHintBubbles(
        container,
        divsThatHaveSourceBubbles,
        bubbleDivs,
    );
    return { divsThatHaveSourceBubbles, bubbleDivs };
}

function makeSourceBubblesIntoQtips(
    bubbleDivs: JQuery[],
    divsThatHaveSourceBubbles: HTMLElement[],
) {
    for (let i = 0; i < bubbleDivs.length; i++) {
        BloomSourceBubbles.MakeSourceBubblesIntoQtips(
            divsThatHaveSourceBubbles[i],
            bubbleDivs[i],
        );
    }
}

export function recomputeSourceBubblesForPage(container: HTMLElement) {
    const { divsThatHaveSourceBubbles, bubbleDivs } =
        prepareSourceAndHintBubbles(container);
    PlaceholderProvider.addPlaceholders(container);
    setTimeout(() => {
        makeSourceBubblesIntoQtips(bubbleDivs, divsThatHaveSourceBubbles);
        BloomSourceBubbles.setupSizeChangedHandling(divsThatHaveSourceBubbles);
    }, 100);
}

// This function sets up a rule to display a prompt following the placeholder we insert for a missing
// "originalTitle" element. It is displayed using CSS :after so we don't have to modify the DOM to
// make it appear, which would risk having it show up in published books. We insert the CSS dynamically
// so we can localize the message. We don't have to worry about this stylesheet getting saved because
// only the page element from editable pages gets saved. Note that we want this stylesheet to exist
// whether or not the title is missing, since that can change with editing; but we only need it on
// (typically the one) page that has the cite element for the originalTitle.
function SetupCustomMissingTitleStylesheet() {
    const missingTitleStyleSheet = document.getElementById(
        "customMissingTitleStylesheet",
    );
    if (!missingTitleStyleSheet) {
        theOneLocalizationManager
            .asyncGetTextInLang(
                "EditTab.FrontMatter.EditOriginalTitlePlaceholder",
                "click to edit original title",
                "UI",
                "",
            )
            .done((result) => {
                if (result) {
                    const newSheet = document.createElement("style");
                    document.head.appendChild(newSheet);
                    newSheet.setAttribute("id", "customMissingTitleStylesheet");
                    newSheet.type = "text/css";
                    newSheet.innerText =
                        '[data-derived="originalCopyrightAndLicense"] cite.missingOriginalTitle::after {content: "' +
                        result +
                        '";}';
                }
            });
    }
}

const pageLabelL18nPrefix = "TemplateBooks.PageLabel.";

function ConstrainContentsOfPageLabel(_container) {
    const pageLabel = <HTMLDivElement>(
        document.getElementsByClassName("pageLabel")[0]
    );
    if (!pageLabel) return;
    $(pageLabel).blur((_event) => {
        // characters that cause problem in windows file names (linux is less picky, according to mono source)
        pageLabel.innerText = pageLabel.innerText
            .split(/[\/\\*:?"<>|]/)
            .join("");
        // characters that mess something else up, found through experimentation
        pageLabel.innerText = pageLabel.innerText.split(/[#%\r\n]/).join("");
        // update data-i18n attribute to prevent this change being forgotten on reload; BL-5855
        let localizationAttr = pageLabel.getAttribute("data-i18n");
        if (
            localizationAttr !== null &&
            localizationAttr.startsWith(pageLabelL18nPrefix)
        ) {
            localizationAttr = pageLabelL18nPrefix + pageLabel.innerText;
            pageLabel.setAttribute("data-i18n", localizationAttr);
        }
    });
}

function AddXMatterLabelAfterPageLabel(_container) {
    // All this rigamarole so we can localize...
    const pageLabel = <HTMLDivElement>(
        document.getElementsByClassName("pageLabel")[0]
    );
    if (!pageLabel) return;
    let xMatterLabel = window.getComputedStyle(pageLabel, ":before").content;
    if (xMatterLabel === null) return;
    xMatterLabel = xMatterLabel.replace(new RegExp('"', "g"), ""); //No idea why the quotes are still in there at this point.
    if (xMatterLabel === "" || xMatterLabel === "none") return;
    theOneLocalizationManager
        .asyncGetText(pageLabelL18nPrefix + xMatterLabel, xMatterLabel, "")
        .done((xMatterLabelTranslation) => {
            theOneLocalizationManager
                .asyncGetText(
                    pageLabelL18nPrefix + "FrontBackMatter",
                    "Front/Back Matter",
                    "",
                )
                .done((frontBackTranslation) => {
                    $(pageLabel).attr(
                        "data-after-content",
                        xMatterLabelTranslation + " " + frontBackTranslation,
                    );
                });
        });
}

// Only put setup code here which is guaranteed to only be run once per page load.
// e.g. Don't put setup for elements such as image containers or editable boxes which may get added after page load.
function OneTimeSetup() {
    setupOrigami();
    hookupLinkHandler();
    setupDragActivityTabControl();
    setupPageLayoutMenu();
    setupTextContextMenu();
}

function isTextSelected(): boolean {
    const selection = document.getSelection();
    return !!selection && !selection.isCollapsed;
}

let reportedTextSelected = isTextSelected();

// ---------------------------------------------------------------------------------
// called inside document ready function
// ---------------------------------------------------------------------------------
export function bootstrap() {
    bloomQtipUtils.setQtipZindex();

    $.fn.reverse = function (...args) {
        return this.pushStack(this.get().reverse(), ...args);
    };

    document.addEventListener("selectionchange", () => {
        const textSelected = isTextSelected();
        if (textSelected !== reportedTextSelected) {
            postBoolean("editView/isTextSelected", textSelected);
            reportedTextSelected = textSelected;
        }
    });

    // Before we do anything else on mouse down, tell the toolbox it happened.
    // Currently this is used to close popup menus.
    document.addEventListener(
        "mousedown",
        () => {
            getToolboxBundleExports()?.simulateBlurOnPageFrameMouseDown();
        },
        { capture: true },
    );

    // We could force this in C#, but it's easier to just send a message to convey the state
    // that the page is in to begin with. I think this is always false at bootstrap.
    reportedTextSelected = isTextSelected();
    postBoolean("editView/isTextSelected", reportedTextSelected);

    /* reviewSlog typescript just couldn't cope with this. Our browser has this built in , so it's ok
            //if this browser doesn't have endsWith built in, add it
            if (typeof String.prototype.endsWith !== 'function') {if (typeof String.prototype.endsWith !== 'function') {
                    String.prototype.endsWith = function (suffix) {
                            return this.indexOf(suffix, this.length - suffix.length) !== -1;
                    };
            }

            // Defines a starts-with function
            if (typeof String.prototype.startsWith != 'function') {
                    String.prototype.startsWith = function (str) {
                            return this.indexOf(str) == 0;
                    };
            }
    */
    //eventually we want to run this *after* we've used the page, but for now, it is useful to clean up stuff from last time
    Cleanup();

    SetupElements(document.body);
    OneTimeSetup();

    // configure ckeditor
    if (typeof CKEDITOR === "undefined") return; // this happens during unit testing

    // ckeditor is attached even to fields that hold an embedded image. A contenteditable=false
    // element inside a field that ckeditor manages works (the format cog is one), and inline
    // images depend on that.

    // Attach ckeditor to the fields that can have styled editable text.
    // (See comment above on ckeditableSelector for what fields those are.)
    //
    // Each CKEDITOR.inline() returns before its editor is ready, and a person can type in the box
    // in the meantime; attachToCkEditor makes sure the editor keeps that typing when it becomes
    // ready (keepTypingWhenCkEditorLoads.ts, BL-17022).
    $("div.bloom-page")
        .find(ckeditableSelector)
        .each((index: number, element: Element) => {
            attachToCkEditor(element);
        });

    // CKEditor initialization can replace editable nodes in some environments,
    // so re-attach longpress handlers after editors are wired up.
    activateLongPressFor($("div.bloom-page").find(".bloom-editable"));

    if ($("div.bloom-page").length === 1) {
        addScrollbarsToPage($("div.bloom-page")[0]);
    }
    trackScrollOffsets(document);
    setupWheelZooming();
}
// The minimum time between two zoom requests to the server, in milliseconds.
// One request per wheel notch could freeze Bloom for minutes (BL-16762): each request
// runs on the UI thread and calls into the WebView2, while the browser process sends
// each Ctrl key event to the host synchronously and waits for an answer.
const kZoomRequestIntervalMs = 150;
// The wheel notches that we have not sent yet. A positive number zooms in.
let pendingZoomNotches = 0;
// Set while we wait out kZoomRequestIntervalMs after a zoom request.
let zoomRequestTimer: number | undefined;

// Send the notches that came in since the last request, then wait
// kZoomRequestIntervalMs before we send another. If no notch came in, stop the timer,
// so that the next notch goes out at once.
function sendPendingZoom() {
    const notches = pendingZoomNotches;
    pendingZoomNotches = 0;
    if (notches === 0) {
        zoomRequestTimer = undefined;
        return;
    }
    post("edit/pageControls/zoomBy?notches=" + notches);
    zoomRequestTimer = window.setTimeout(
        sendPendingZoom,
        kZoomRequestIntervalMs,
    );
}

// Attach a function to implement zooming on mouse wheel with ctrl.
function setupWheelZooming() {
    $("body").on("wheel", (e) => {
        const theEvent = e.originalEvent as WheelEvent;
        if (!theEvent.ctrlKey) return;
        // Note the direction of the zoom is opposite the direction of the scroll.
        if (theEvent.deltaY < 0) {
            pendingZoomNotches++;
        } else if (theEvent.deltaY > 0) {
            pendingZoomNotches--;
        }
        // Nothing is in flight, so send this notch now. Only a fast spin accumulates
        // notches, and then the server gets one big increment instead of many small ones.
        if (zoomRequestTimer === undefined) {
            sendPendingZoom();
        }
        // Setting the zoom is all we want to do in this context.
        e.preventDefault();
        e.cancelBubble = true;
    });
}

export function localizeCkeditorTooltips(bar: JQuery) {
    // The tooltips for the CKEditor Bold, Italic and Underline buttons need localization.
    const toolGroup = bar.find(".cke_toolgroup");
    theOneLocalizationManager
        .asyncGetText("EditTab.DirectFormatting.Bold", "Bold", "")
        .done((result) => {
            $(toolGroup).find(".cke_button__bold").attr("title", result);
        });
    theOneLocalizationManager
        .asyncGetText("EditTab.DirectFormatting.Italic", "Italic", "")
        .done((result) => {
            $(toolGroup).find(".cke_button__italic").attr("title", result);
        });
    theOneLocalizationManager
        .asyncGetText("EditTab.DirectFormatting.Underline", "Underline", "")
        .done((result) => {
            $(toolGroup).find(".cke_button__underline").attr("title", result);
        });
    theOneLocalizationManager
        .asyncGetText("EditTab.DirectFormatting.Superscript", "Superscript", "")
        .done((result) => {
            $(toolGroup).find(".cke_button__superscript").attr("title", result);
        });
    theOneLocalizationManager
        .asyncGetText(
            "EditTab.DirectFormatting.RemoveFormat",
            "Remove Formatting",
            "",
        )
        .done((result) => {
            $(toolGroup)
                .find(".cke_button__removeformat")
                .attr("title", result);
        });
}

// Take the editing-only markup out of 'clonedPage', the detached copy we are about to save.
function removeEditingDebrisFromClone(clonedPage: HTMLElement) {
    // We are mirroring the Change Layout mode toggle behavior here, in case the user saves
    // while the Change Layout mode toggle is on.
    // The DOM here is for just one page, so there's only ever one marginBox.
    const marginBox = clonedPage.getElementsByClassName("marginBox")[0];
    marginBox.classList.remove("origami-layout-mode");
    for (const textLabel of Array.from(
        marginBox.getElementsByClassName("textBox-identifier"),
    )) {
        textLabel.remove();
    }
    removeTransientVideoTimestampParams(clonedPage);
    // If a picture is selected when the page is saved, this removes the class that marks it as
    // selected. Otherwise the class would be saved in the book's HTML, and from there go into
    // spreadsheet exports and published books.
    clearInlineImageSelection(clonedPage);
    removeTableEditingMarkupFromClone(clonedPage);
    removeEditorChromeFromClone(clonedPage);
}

// Return the page element + user stylesheet combined with the <SPLIT-DATA> delimiter that C# splits
// on. Shared by the live editor's gathers (getPageContentForSaveWhenReady) and the off-screen
// capture path (captureContentForExternalProcessing), so the cleanup steps and the delimiter can't
// drift between them.
//
// Deliberately NOT exported: every caller should come through getPageContentForSaveWhenReady() (or
// the off-screen path, which does its own waiting), so that nobody can gather the page while
// asynchronous work that belongs in it is still running. It is also deliberately synchronous, so
// that no other event handler can run part way through capturing the page.
function getPageContentForSave(): string {
    const content = getPageHtmlForSave();
    const userStylesheet = userStylesheetContent();
    // (We tossed up whether to use a JSON object instead of a delimiter, but combining two strings is
    // simpler: HTML needs escaping to live in JSON, which we'd then have to undo in C#.)
    return content + "<SPLIT-DATA>" + userStylesheet;
}

// The way anything outside this file gets the current page's content: wait for any in-flight async
// DOM work that belongs in the saved page, then gather. Nothing is awaited between the two, so no
// timer can start new work between our finding the register empty and our reading the page.
export async function getPageContentForSaveWhenReady(): Promise<string> {
    await whenNoActiveDelays();
    return getPageContentForSave();
}

// Produce the HTML of the .bloom-page element as it should be saved. All the cleanup is done on a
// CLONE, so the live page is untouched and the user goes on editing it.
//
// Caution: We don't want this to become an async method because we don't want any other event
// handlers running between cleaning up the page and getting the content to save. (Or think hard
// before changing that.)
function getPageHtmlForSave() {
    const livePage = document.querySelector<HTMLElement>(".bloom-page");
    if (!livePage) {
        throw new Error(
            "getPageHtmlForSave(): there is no .bloom-page to save.",
        );
    }
    if (hadOrigamiWhenWeLoadedThePage && !hasOrigami(livePage)) {
        throw new Error(
            "getPageHtmlForSave(): The page had origami when it loaded, but it doesn't now (check before cleanup). BL-13120",
        );
    }

    // Deliberately do NOT blur the active element: that would throw the user's cursor out of the
    // box they are typing in on every snapshot. CKEditor's getData() gives the up-to-date text
    // without a blur.

    // Only the page element is saved (C# keeps nothing else), so only it is copied and cleaned.
    // Everything the editor puts outside it -- CKEditor's toolbars, qTip's bubbles, menus, scratch
    // elements -- never reaches C# at all.
    const clonedPage = livePage.cloneNode(true) as HTMLElement;
    cleanCloneOfPageForSave(livePage, clonedPage);

    if (hadOrigamiWhenWeLoadedThePage && !hasOrigami(clonedPage)) {
        throw new Error(
            "getPageHtmlForSave(): The page had origami when it loaded, but it doesn't now (check after cleanup). BL-13120",
        );
    }

    return clonedPage.outerHTML;
}

// Do all the "strip the editing markup" work on 'clonedPage', a detached deep copy of 'livePage'.
// Nothing here may touch the live page.
function cleanCloneOfPageForSave(
    livePage: HTMLElement,
    clonedPage: HTMLElement,
) {
    // Record how much of the page each image slot covers, measured on the live page (the clone
    // has no layout) and written into the clone. That is the only record of it: the saved HTML
    // otherwise says nothing about how big anything ends up on screen, so without this the AI
    // image editor could not tell what size an image on any page but the open one ought to be.
    // Never throws out: a missing size hint must not cost the user their page.
    try {
        recordFractionOfPageOnImageSlots(livePage, clonedPage);
    } catch (e) {
        console.error("recordFractionOfPageOnImageSlots failed: ", e);
    }

    // CKEditor's cleaned-up text has to be read from the live editors, since the clone has no
    // editors attached to it (BL-12391, BL-16490).
    //
    // This must come BEFORE the tool cleanup below: getData() reports what the live editors hold,
    // tool markup included, so the tools must clean the text CKEditor gave us. Otherwise a tool
    // whose cleanup reaches inside an editable (today, the Talking Book tool's phrase-delimiter
    // spans and audio highlighting) would have its work overwritten.
    EditableDivUtils.copyCkEditorDataToClone(livePage, clonedPage);

    // The bubble tails Comical draws, and the canvas element state that goes with them. Like
    // CKEditor, Comical can only produce this from the live editing state, so this reads from the
    // live page and writes into the clone.
    //
    // Only when canvas-element editing is on: otherwise this would write balloon position and tail
    // data on pages where editing is suspended (the Image Description and Motion tools, a game page
    // in Play mode), whose balloon data a save must leave as it found it.
    if (theOneCanvasElementManager.isCanvasElementEditingOn) {
        theOneCanvasElementManager.prepareCloneOfPageForSave(clonedPage);
    }

    // The toolbox is in a separate iframe, hence the call to getToolboxBundleExports(). (Off-screen,
    // e.g. process-book, there is no toolbox iframe, so this is a no-op there.)
    getToolboxBundleExports()?.removeToolMarkupFromPageClone(clonedPage);

    removeNiceScrollArtifacts(clonedPage);
    removeScrollOffsets(clonedPage);
    removeUnusedParagraphsBelowTables(clonedPage);

    removeEditingDebrisFromClone(clonedPage);
}

// Resize each text canvas element (bloom-canvas-element) to fit its content -- growing or shrinking
// the box -- matching what the editor does automatically when a page is opened.
//
// On page load the editor schedules this same auto-height adjustment for every editable
// (OverflowChecker.AddOverflowHandlers -> AdjustSizeOrMarkOverflowSoon), but that runs on a 1000ms
// setTimeout that is NOT registered as a requestPageContent delay, so the off-screen capture's
// wait-for-delays loop does not wait for it. Off-screen, C# captures as soon as the (image-sizing,
// etc.) delays clear, which is usually well under a second, so without this we would save the box at
// its authored height. When that height is too short for how Bloom actually renders the text (e.g. a
// caption that wraps to two lines), the result is a scrollbar-clipped box that only fixes itself once
// a human opens the page in the Edit tab (letting the timer fire) and saves. Doing it synchronously
// here bakes the corrected height into the processed HTML.
//
// We call adjustSizeOfContainingCanvasElementToMatchContent directly (rather than the full
// OverflowChecker.AdjustSizeOrMarkOverflow) so we only resize the box and don't add page-level
// overflow markup or qtip debris to the captured DOM. Callers run this on the fully settled layout
// (after the activeDelays wait), so text measurements reflect the final image sizing and fonts.
function resizeCanvasElementsToFitContent(): void {
    // Never throws out: this runs inside finish()'s try/catch, and a failure to resize must not
    // block capturing/saving the page (same contract as the fitImageTextSplits block). If it
    // threw, the whole page capture would be abandoned -- strictly worse than falling back to the
    // authored height. So we self-guard and degrade to "capture without the resize" on any error.
    try {
        const canvasEditables = Array.from(
            document.querySelectorAll<HTMLElement>(
                `${kCanvasElementSelector} .bloom-editable.bloom-visibility-code-on`,
            ),
        );
        for (const editable of canvasEditables) {
            const [, overflowY] =
                OverflowChecker.getSelfOverflowAmounts(editable);
            // Calling this off-screen is DOM-safe. adjustSizeOfContainingCanvasElementToMatchContent
            // ends by calling adjustTarget()/alignControlFrameWithActiveElement() (CanvasElementManager
            // ~514-515), which in the live editor can add drag-game target arrows or the selection
            // frame. Neither happens here: adjustTarget runs only AFTER the bloom-noAutoHeight
            // early-return, so drag-game text (which is bloom-noAutoHeight) never reaches it, and a
            // normal canvas box has no drag target to build one for; alignControlFrame no-ops when
            // there is no active element (there isn't, off-screen). This is the same resize path the
            // live editor already runs on auto-grow, and capture strips editing debris afterward.
            theOneCanvasElementManager.adjustSizeOfContainingCanvasElementToMatchContent(
                editable,
                overflowY,
            );
        }
    } catch (e) {
        console.error("resizeCanvasElementsToFitContent failed: ", e);
    }
}

// Used by the off-screen "process whole book" path (C# BookProcessor, driven by the
// external/process-book API). It gathers the same page content a save would (via the shared
// getPageContentForSave()), but instead of posting it to an API that feeds the LIVE EditingModel,
// it stashes the result on window.__bloomExternalPageContent for the C# caller to poll. It first
// waits on whenNoActiveDelays(), longer than the live editor since nobody is waiting at the
// keyboard (kExternalCaptureMaxWaitMs), and if the one piece of work that must not be captured
// half-done, the background image conversion, is still pending at the cap, it reports an ERROR
// instead of capturing (see externalCaptureErrorForPendingWork); the C# caller then fails the page
// rather than
// saving a picture that can neither be cropped nor deleted (BL-16870). It also resizes text canvas
// elements to fit their content (see resizeCanvasElementsToFitContent), since that auto-height
// adjustment is otherwise deferred on a timer the wait loop does not track.
export function captureContentForExternalProcessing(
    fitImageTextSplits?: boolean,
): void {
    window.__bloomExternalPageContent = undefined;
    // This off-screen page is a full editing page, so it may have started sending snapshots. C#
    // refuses them (wrong load id), but they are wasted work.
    stopWatchingPageForSnapshots();

    // Optionally auto-fit image/text origami pages so the fitted split persists into the saved HTML.
    // This handles two-pane image-above-text and image-left-of-text (image in the first pane), plus
    // top-to-bottom STACKS of three or more panes holding one illustration and text in the rest —
    // text above / picture / text below and the like.
    // We do this UP FRONT, before the delay-wait below, for two reasons:
    //  - It must run on the fully settled, real browser layout (which it now is: bootstrap() and the
    //    load-time fix-ups have run before C# calls us).
    //  - Resizing the image pane means the background image must be re-fit to the new pane size. That
    //    re-fit (adjustBackgroundImageSize) is async and registers a requestPageContent delay, so we
    //    kick it off here and let the waitForDelaysThenFinish loop below wait for it to settle before
    //    we capture. Otherwise we'd save the new split with the OLD (wrongly-sized) image, and the
    //    image would only get corrected later when a user opened the page in the Edit tab.
    // Never throws out: a failure to fit must not block capturing/saving the page.
    if (fitImageTextSplits) {
        try {
            const changedAny = fitImageOverTextSplits();
            if (changedAny) {
                // Re-fit the background image(s) to the resized pane(s), exactly as the editor does
                // after a programmatic splitter change (double-click "match previous page").
                theOneCanvasElementManager.adjustAfterOrigamiDoubleClick();
            }
        } catch (e) {
            console.error("fitImageOverTextSplits failed: ", e);
        }
    }

    void whenNoActiveDelays(kExternalCaptureMaxWaitMs).then(() => {
        // If the wait ran out, decide whether what is still pending may be captured half-done.
        const stillPending = getActiveDelayIds();
        if (stillPending.length > 0) {
            const error = externalCaptureErrorForPendingWork(stillPending);
            if (error) {
                window.__bloomExternalPageContent = error;
                return;
            }
        }
        try {
            resizeCanvasElementsToFitContent();
            window.__bloomExternalPageContent = getPageContentForSave();
        } catch (e) {
            window.__bloomExternalPageContent =
                "ERROR: " + (e && e.message) + "\n" + (e && e.stack);
        }
    });
}

// The user-defined styles, which travel to C# as the second half of what
// getPageContentForSave() returns.
const userStylesheetContent = () => {
    const ss = Array.from(document.styleSheets).find(
        (s) => s.title === "userModifiedStyles",
    ) as CSSStyleSheet | undefined;
    if (!ss) return "";
    return Array.from(ss.cssRules)
        .map((rule) => rule.cssText)
        .join("\n");
};

// pageUnloading() can be called twice on the same page: leaving the Edit tab runs it (from
// EditingView.OnHideEditTab), and coming back runs it again from switchContentPage() before the
// new page replaces this document. A second run detaches the current tool again, and
// detachToolFromPage() then falsely reports the tool for not calling super.detachFromPage().
let thisPageHasBeenUnloaded = false;

export const pageUnloading = () => {
    if (thisPageHasBeenUnloaded) return;
    thisPageHasBeenUnloaded = true;
    stopWatchingPageForSnapshots();
    // It's just possible that 'theOneCanvasElementManager' hasn't been initialized.
    // If not, just ignore this, since it's a no-op at this point anyway.
    if (theOneCanvasElementManager) {
        theOneCanvasElementManager.cleanUp();
    }
    // Shut the open toolbox tool down, releasing whatever it was holding on the page we are leaving
    // (observers, listeners, any UI it opened such as a colour picker); the counterpart of the
    // newPageReady() the tool gets for the next page. Saving never touches the live page, so
    // nothing else detaches the tool, and without this every page change would leak its hooks.
    getToolboxBundleExports()?.removeToolboxMarkup();
    // Let the toolbox let go of this page's elements. It bound handlers to them with its own
    // frame's jQuery when we called configureElementsForTools, and it outlives this page, so
    // it has to be told now, while the elements are still here. See releaseElementsForTools.
    // This comes after detaching the tool, so whatever the tool does as it detaches still finds
    // its jQuery handlers and data in place.
    getToolboxBundleExports()
        ?.getTheOneToolbox()
        ?.releaseElementsForTools(document.body);
    // Unmount the React root for the controls above the page and re-enable the toolbox (the
    // Change Layout toggle disables it).
    resetAbovePageControls();
};

export function topBarButtonClick(button: { command: string }) {
    switch (button.command) {
        case "copy":
            copySelection();
            break;
        case "cut":
            cutSelection();
            break;
        case "undo":
            // The one undo stack lives in this, the page frame (undo/pageUndo.ts).
            handleUndo();
            break;
        // We don't handle paste this way. We need code on the C# side to decide if we have
        // an image on the clipboard. So we shortcut a roundtrip to client and server by just
        // calling the C# code in EditingViewApi.HandleTopBarButtonClick() instead of calling this function.
    }
}

// These clipboard functions are implemented in Javascript because WebView2 doesn't seem to have
// a C# api for doing them. I've made the exported functions synchronous because I'm not sure
// what complications might come from calling an async function from C#. The implementations
// mostly use clipboard API functions that are async, so those functions must be async.
// We don't need to await them because nothing is using the result.
// The buttons that implement clipboard operations are currently only in Edit mode, so
// this is a reasonable place for this code. If we support them elsewhere, we'll have to
// find a way to share the code (and call it when not part of the workspaceBundle).
export const copySelection = () => {
    copyImpl();
};

/**
 * The editable that a clipboard command acts on in its entirety, when there is no
 * text selection to act on instead.
 *
 * Normally that is the canvas element's own text. A table canvas element has no
 * such thing: it holds one editable per cell, so the first one found is the
 * top-left cell whichever cell the user is working in, and a command acting on it
 * would read or overwrite text the user is not looking at. So inside a table the
 * cell that holds the caret is what the command acts on.
 */
function editableForWholeElementClipboard(
    activeCanvasElement: HTMLElement | undefined,
): HTMLElement | undefined {
    const focusedEditable = (
        document.activeElement as HTMLElement | null
    )?.closest<HTMLElement>(".bloom-editable");
    if (focusedEditable?.closest(".bloom-cell")) {
        return focusedEditable;
    }
    return activeCanvasElement?.getElementsByClassName(
        "bloom-editable bloom-visibility-code-on",
    )[0] as HTMLElement | undefined;
}

async function copyImpl() {
    const sel = document.getSelection();
    if (!sel?.toString()) {
        const activeCanvasElement =
            theOneCanvasElementManager?.getActiveElement();
        const activeCanvasElementEditable = editableForWholeElementClipboard(
            activeCanvasElement,
        ) as HTMLElement;

        // No active text selection to copy; copy the canvas element's entire content.
        // There's a slight chance that the user wanted to copy some trailing
        // whitespace. But there's a greater chance they **don't** want unintended
        // trailing line breaks. This ".trimEnd()" works around an issue where multiple
        // copy/pastes can result in an extra line break being added. See BL-14051.
        writeClipboardText(activeCanvasElementEditable.innerText.trimEnd());
        return;
    }
    writeClipboardText(sel.toString());
}

// See comment on copySelection
export const cutSelection = () => {
    cutSelectionImpl();
};

async function cutSelectionImpl() {
    const sel = document.getSelection();
    if (!sel || selectionTouchesTableInText()) return;
    await writeClipboardText(sel.toString());
    // Using ckeditor here because it's the only way I've found to integrate clipboard
    // ops into an Undo stack that we can operate from an external button.
    // We do a Save before and after to make sure that the cut is distinct from
    // any other editing and that ckEditor actually has an item in its undo stack
    // so that the Undo gets activated.
    (<any>CKEDITOR.currentInstance).undoManager.save(true);
    const range = CKEDITOR.currentInstance.getSelection().getRanges()[0];
    range.deleteContents();
    range.select(); // Select emptied range to place the caret in its place.
    (<any>CKEDITOR.currentInstance).undoManager.save(true);
    // This is a non-ckeditor way to perform the deletion, but doesn't integrate with Undo.
    //sel.deleteFromDocument();
}

// See comment on copySelection
export const pasteClipboard = (imageAvailable: boolean) => {
    wrapWithRequestPageContentDelay(
        () => pasteImpl(imageAvailable),
        "pasteImpl",
    );
};

function scheduleMarkupUpdateAfterPaste() {
    getToolboxBundleExports()?.scheduleMarkupUpdateAfterPaste();
}

function pasteHandler(e: Event) {
    const activeElement = document.activeElement;
    // If there's a possibility of pasting an image, we want to handle that the same
    // as the paste button code in C#, with interactions between C# and Javascript.
    // Unfortunately it's difficult to know whether we have an image in the clipboard.
    // We'd like to ask C# but are fairly sure we can't wait for a post response before
    // deciding whether to preventDefault() or not. (We ideally want the default behavior unless
    // we're going to paste an image.)
    // That process involving C# does not work for <input> elements or or text areas or for pages that
    // do not have a canvas element or a normal ckeditor setup. There are various other cases
    // it doesn't handle well (e.g., formatted text in the clipboard, BL-15123).
    // If we really want to be able to paste an image onto the canvas when focus is on a bloom-editable,
    // our current idea is to have C# notify Javascript through a websocket when there is a change
    // in the clipboard whether it does or does not contain an image.
    // For 6.2, we're making this simpler change and just taking the default behavior when
    // the focus is on a bloom-editable element.
    //
    // (See the branch pasteToInput for a very ugly way to make the C#/Javascript paste
    // button code handle pasting into an input element.)
    if (
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement ||
        activeElement?.closest(".bloom-editable")
    ) {
        return;
    }

    //  If the page does not have a canvas element, we aren't going to paste an image anyway, so we can just
    // let the browser do its default paste behavior.
    if (getCanvasElementManager()?.getActiveOrFirstBloomCanvasOnPage()) {
        e.preventDefault(); // Prevent default paste
        // Invoke our custom paste handler
        postJson("editView/paste", {});
    }
}

// Set up a global document-level paste handler. This works even if there is no
// focused element that allows the ctrl-V handler to be called.
document.addEventListener("paste", pasteHandler);
// Pasting a picture into a text block makes it an inline image there (BL-17014). This has to be
// in the capture phase, to run before CKEditor takes the paste and inserts the text that came
// with the picture, usually its path. Capture caused text to be pasted twice when it was tried
// for pasteHandler (see below), but this listener does nothing unless it pastes a picture, and
// then it stops the event, so the paste can't happen twice.
document.addEventListener("paste", pasteImageIntoTextAsInlineImage, {
    capture: true,
});
// A table that the Table menu's Copy Table or Cut Table put on the clipboard goes into a text
// block as a table, not as the text of its HTML. In the capture phase for the same reason.
document.addEventListener("paste", pasteTableIntoTextFromEvent, {
    capture: true,
});
// We also need a handler on ctrl-V. The pasteHandler does not get invoked by
// the code above when ctrl-V is pressed in a contenteditable element,
// probably because some CkEditor code intercepts it and prevents default,
// but we still want our own handling of pasting images, and the default
// handler does not do that.
// I tried putting capture:true on the paste event handler, but we then
// end up pasting text into contenteditable elements twice, presumably
// once because of our handler here and once because the other handler
// is not looking for exactly this event and still gets called.
document.addEventListener("keydown", (e: KeyboardEvent) => {
    const key = e.key?.toLowerCase();
    const isCtrlV = e.ctrlKey && (key === "v" || e.code === "KeyV");
    if (isCtrlV) {
        pasteHandler(e);
    }
});

async function pasteImpl(imageAvailable: boolean) {
    // With an inline image selected, or the focus in a text block, a picture goes to inline
    // images (it replaces the selected image's picture, or goes into that block as a new inline
    // image), as it does for Ctrl+V (see pasteImageIntoTextAsInlineImage), even on a page that
    // has a canvas.
    if (imageAvailable) {
        const target = getInlineImagePasteTarget();
        if (target && (await clipboardHoldsJustAPicture())) {
            pasteClipboardImage(target);
            return;
        }
    }
    const canvasElementManager = theOneCanvasElementManager;
    if (
        imageAvailable &&
        canvasElementManager &&
        canvasElementManager.pasteImageFromClipboard()
    ) {
        return;
    }
    // Enhance: might there be a case where text should be pasted as a new canvas element?
    // Enhance: we'd like to be able to copy and paste entire canvas overlays (including target if any).
    const activeElement = canvasElementManager?.getActiveElement();
    const activeCanvasElementEditable = editableForWholeElementClipboard(
        activeElement,
    ) as HTMLElement;
    // With the caret in a table cell the paste belongs at the caret, like any other
    // typing in that cell, so the "replace the element's whole content" branch below
    // must not claim it. (The Ctrl+V route never reaches here at all: pasteHandler
    // leaves a paste inside a bloom-editable to the browser. This is the top bar's
    // Paste button.)
    const caretIsInTableCell = !!(
        document.activeElement as HTMLElement | null
    )?.closest(".bloom-cell");

    const textToPaste = await readClipboardText();
    if (!textToPaste) {
        return;
    }
    if (
        activeCanvasElementEditable &&
        !caretIsInTableCell &&
        activeElement !== canvasElementManager.theCanvasElementWeAreTextEditing
    ) {
        // We've issued a paste command on a canvas element that isn't active for editing.
        // Replace its entire content with what's on the clipboard.
        const editor = (activeCanvasElementEditable as any).bloomCkEditor;
        if (editor) {
            const manager = editor.undoManager;
            editor.focus();
            manager.save(true);
            // The description of these arguments is quite mysterious, but by experiment, if both are passed true,
            // then the two changes we are about to make are treated as a single operation for undo purposes.
            manager.lock(true, true);
            // I tried a few options here. Using insertText is desirable because, unlike embedding the text in the
            // html between the <p> tags, it doesn't bypass ckeditor's usual checks, nor allow unexpected things
            // to happen if the clipboard contains something that looks like HTML. The setData gets rid of the
            // old content, provides the wrapper markup we want, and leaves the insertion point in the right
            // place for the desired text to be inserted.
            editor.setData(`<p><p>`);
            editor.insertText(textToPaste);
            manager.unlock();
            manager.save(true);
            // We need to update the canvas element height (BL-14004).
            canvasElementManager.updateAutoHeight();
            scheduleMarkupUpdateAfterPaste();
        }
        // It shouldn't happen that we don't have an editor, but if we don't, we just don't paste.
        // Otherwise, the paste is likely to go somewhere unexpected, wherever a ckeditor last had
        // a selection.
        return;
    }
    if (selectionTouchesTableInText()) return;
    const pastingTable = pasteTableIntoText(textToPaste);
    if (pastingTable) {
        await pastingTable;
        scheduleMarkupUpdateAfterPaste();
        return;
    }
    const ckEditorInstance = CKEDITOR.currentInstance;
    if (ckEditorInstance) {
        // Using ckeditor here because it's the only way I've found to integrate clipboard
        // ops into an Undo stack that we can operate from an external button.
        // We do a Save before and after to make sure that the cut is distinct from
        // any other editing and that ckEditor actually has an item in its undo stack
        // so that the Undo gets activated.
        (<any>ckEditorInstance).undoManager.save(true);
        ckEditorInstance.insertText(textToPaste);
        (<any>ckEditorInstance).undoManager.save(true);
        // We need to update the canvas element height (BL-14004).
        if (
            activeCanvasElementEditable &&
            activeElement ===
                canvasElementManager.theCanvasElementWeAreTextEditing
        ) {
            canvasElementManager.updateAutoHeight();
        }
        scheduleMarkupUpdateAfterPaste();
    } else if (
        !(document.activeElement instanceof HTMLInputElement) &&
        !(document.activeElement instanceof HTMLTextAreaElement)
    ) {
        // no ckEditor instance. Most of these cases are handled by switching to the
        // default browser behavior in our ctrl-V handler, but the user might also click
        // the paste button in the toolbar, which will call this function.
        // And there are a few places we could be pasting (one is the label of a new
        // page in a template starter, BL-15043) where we can't be sure the intent
        // was not to paste an image overlay. So we'll just do our best to insert the
        // text ourselves.
        // Currently not trying to handle inputs or textareas, since it's very difficult
        // to insert text into those. Also don't see any good way to get this change
        // into the undo stack, but I think at least making the change is something.
        const sel = document.getSelection();
        if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            range.deleteContents(); // Clear any selected text.
            range.insertNode(document.createTextNode(textToPaste));
            range.collapse(false); // Move the caret to the end of the inserted text.
            sel.removeAllRanges();
            sel.addRange(range);
        }
        scheduleMarkupUpdateAfterPaste();
    }
}

export function activateLongPressFor(jQuerySetOfMatchedElements) {
    const ensureLongPressPluginLoaded = async (): Promise<boolean> => {
        if (typeof $.fn.longPress === "function") {
            return true;
        }

        try {
            await import("../../lib/long-press/jquery.longpress.js");
        } catch (e) {
            console.error("Failed to import longpress plugin:", e);
            return false;
        }

        if (typeof $.fn.longPress !== "function") {
            console.error(
                "Longpress plugin import completed, but $.fn.longPress is still undefined.",
            );
            return false;
        }

        return true;
    };

    // using axios directly because we already have a catch...though not obviously better than the Bloom Api one?
    axios
        .get("/bloom/api/keyboarding/useLongpress")
        .then(async (response) => {
            if (response.data) {
                const pluginIsLoaded = await ensureLongPressPluginLoaded();
                if (!pluginIsLoaded) {
                    return;
                }

                theOneLocalizationManager
                    .asyncGetText(
                        "BookEditor.CharacterMap.Instructions",
                        "To select, use your mouse wheel or point at what you want, or press the key shown in purple. Finally, release the key that you pressed to show this list.",
                        "",
                    )
                    .done((translation) => {
                        jQuerySetOfMatchedElements.longPress({
                            instructions:
                                "<div class='instructions'>" +
                                translation +
                                "</div>",
                        });
                    });
            } else {
                console.log("Longpress disabled");
            }
        })
        .catch((e) => console.log("useLongpress query failed:" + e));
}

export function IsPageXMatter($target: JQuery): boolean {
    return (
        typeof $target.closest(".bloom-frontMatter")[0] !== "undefined" ||
        typeof $target.closest(".bloom-backMatter")[0] !== "undefined"
    );
}

function updateCkEditorButtonStatus(editor: CKEDITOR.editor) {
    // At the moment nothing needs to enabled or disabled dynamically.
    // This method is a placeholder for future use.
}

/**
 * When CKEditor finishes loading a box, it writes its copy of the box's content back into the box
 * (see keepTypingWhenCkEditorLoads.ts), which replaces every element in it. For a table in the
 * box's text that would leave the table library and the cells' text boxes, all set up by
 * SetupElements before the editor loads, holding elements that are no longer on the page. So this
 * puts the live tables back in place of CKEditor's copies, before the editor's first undo
 * snapshot.
 */
function keepLiveTablesWhenCkEditorLoads(
    editor: CKEDITOR.editor,
    element: HTMLElement,
): void {
    let liveTables: HTMLElement[] = [];
    // At the default priority, this runs before the "loaded" handler that CKEDITOR.inline()
    // registered at priority 10000, which does the rewrite.
    editor.on("loaded", () => {
        liveTables = tablesInTextOf(element);
    });
    editor.on("instanceReady", () => {
        putBackLiveTables(element, liveTables);
        liveTables = [];
    });
}

/**
 * A shortcut typed in a cell of a table in the box's text (Ctrl+B, say) reaches the box's editor,
 * which would apply its command to the selection in the cell. The cells' text cannot be formatted,
 * so the editor refuses any command while the selection is in such a table. A refused key that the
 * editor blocks anyway (Ctrl+B, Ctrl+I, Ctrl+U, in CKEditor's blockedKeystrokes) then does nothing;
 * any other goes on to the page's own handlers, such as Ctrl+Y for Redo.
 */
function keepEditorCommandsOutOfTables(editor: CKEDITOR.editor): void {
    editor.on("beforeCommandExec", (evt) => {
        const anchor = editor.document?.$.getSelection()?.anchorNode;
        if (anchor && elementOf(anchor)?.closest("." + kTableInTextClass))
            evt.cancel();
    });
}

export function attachToCkEditor(element) {
    // Map from ckeditor id strings to the div the ckeditor is wrapping.
    const mapCkeditDiv = new Object();

    if (!element) {
        return;
    }
    // The text boxes in the cells of a table in a box's text get no editor of their own, so their
    // text cannot be formatted. CKEditor does not support an editor inside another editor's box.
    if (element.closest("." + kTableInTextClass)) {
        return;
    }

    // For any element with class="bloom-userCannotModifyStyles" (which might be on the translationGroup),
    // we never want to show the toolbar.  We do want to allow pasting and other editing tasks. (BL-14947)
    const alwaysHideToolbar =
        $(element).hasClass("bloom-userCannotModifyStyles") ||
        $(element)
            .parentsUntil(".marginBox")
            .hasClass("bloom-userCannotModifyStyles");

    // see bl-12448. Here we add a rule blocking visibility of the toolbar
    $("body").addClass("hideAllCKEditors");
    const ckedit = CKEDITOR.inline(element);
    // Registered before keepTypingWhenCkEditorLoads, so that the live tables are back in the box
    // before it looks for its caret marker, which may be in a cell.
    keepLiveTablesWhenCkEditorLoads(ckedit, element);
    keepEditorCommandsOutOfTables(ckedit);
    // A paste of text that took in a table, and an undo or redo, put copies of tables' HTML in the
    // box, which need setting up. Undo and redo restore a saved copy of the box by loadSnapshot,
    // whether they come from Ctrl+Z, Ctrl+Y or the Undo button (which calls the undo manager
    // directly, without the undo command's afterUndo); the editable writes the copy in its own
    // loadSnapshot listener, at the default priority, and this one runs after it.
    ckedit.on("afterPaste", () => setUpCopiedTablesInText(element));
    ckedit.on(
        "loadSnapshot",
        () => setUpCopiedTablesInText(element),
        null,
        null,
        999,
    );
    keepTypingWhenCkEditorLoads(ckedit, element);
    // Registered here, before the undo plugin's own instanceReady listener, so that CKEditor's
    // first undo snapshot is taken without the attributes this removes.
    ckedit.on("instanceReady", () =>
        removeCkEditorAttributesFromInlineImages(element),
    );

    // Until this editor is ready, a gather reads the box from the DOM rather than from getData(),
    // and they differ: SetupElements puts an empty <p></p> into an empty editable, which getData()
    // reports as empty, as the book on disk does. So the delay register holds gathers until
    // instanceReady; otherwise an untouched page would look changed and an early save would write
    // <p></p> into boxes the user left empty.
    const ckEditorDelayId = "attachToCkEditor " + ckedit.id;
    addRequestPageContentDelay(ckEditorDelayId);
    let ckEditorDelayReleased = false;
    const releaseCkEditorDelay = () => {
        if (ckEditorDelayReleased) return;
        ckEditorDelayReleased = true;
        removeRequestPageContentDelay(ckEditorDelayId);
    };
    // (instanceReady is not on CKEditor’s TypeScript type; toolbox.ts declares it the same way.)
    if ((ckedit as { instanceReady?: boolean }).instanceReady)
        releaseCkEditorDelay();
    else ckedit.on("instanceReady", releaseCkEditorDelay);

    // Record the div of the edit box for use later in positioning the format bar.
    mapCkeditDiv[ckedit.id] = element;

    // show or hide the toolbar when the text selection changes
    ckedit.on("selectionCheck", (evt) => {
        const editor = evt["editor"];
        // Length of selected text is more reliable than comparing
        // endpoints of the first range.  Mozilla can return multiple
        // ranges with the first one being empty.
        const textSelected = editor.getSelection().getSelectedText();
        const show =
            !alwaysHideToolbar && textSelected && textSelected.length > 0;
        const bar = $("body").find("." + editor.id);
        localizeCkeditorTooltips(bar);
        if (show) {
            bar.show();
        } else {
            bar.hide();
        }

        // Move the format bar on the screen if needed.
        // (Note that offsets are not defined if it's not visible.)
        if (show) {
            updateCkEditorButtonStatus(editor);
            const barTop = bar.offset()?.top ?? 0;
            const div = mapCkeditDiv[editor.id];
            const rect = div.getBoundingClientRect();
            const parent = bar.scrollParent();
            const scrollTop = parent ? parent.scrollTop() : 0;
            const boxTop = rect.top + scrollTop;
            if (boxTop - barTop < 5) {
                const barLeft = bar.offset()?.left ?? 0;
                const barHeight = bar.height();
                bar.offset({ top: boxTop - barHeight, left: barLeft });
            }
            // for some reason when the color-choices panel has been shown once, it keeps coming
            // up immediately each time the toolbar is shown. Any change of selection is good reason
            // to hide it again. I'm using this specific way of hiding it because that seems to be
            // what CkEditor uses and therefore what it will change when the button is clicked to
            // show the popup panel.
            const colorPanels = Array.from(
                document.getElementsByClassName("cke_panel"),
            );
            colorPanels.forEach(
                (p) => ((p as HTMLElement).style.display = "none"),
            );

            // see bl-12448. Here we remove the rule blocking visibility of the toolbar so that
            // the `display` rule (managed by ckeditor) can take effect.
            $("body").removeClass("hideAllCKEditors");
        } else {
            // see bl-12448. Here we add a rule blocking visibility of the toolbar
            $("body").addClass("hideAllCKEditors");
        }
    });

    ckedit.on("focus", (evt) => {
        // see bl-12448. This one prevents a flash when switching from a field that has selected
        // text (and thus a visible toolbar) to another field.
        $("body").addClass("hideAllCKEditors");
        const editor = evt["editor"];
        updateCkEditorButtonStatus(editor);
    });

    // Ctrl+Z and Ctrl+Y (and Ctrl+Shift+Z) are handled by ckeditor's own undo plugin, which
    // runs them as the "undo" and "redo" commands. Undo writes a whole saved snapshot over the
    // editable, so the active tool's markup no longer matches the text and, worse, the tools'
    // ::highlight() Ranges are left pointing at text nodes that no longer exist. Tell the
    // toolbox, which knows how to put both right. See updateMarkupAfterUndoOrRedo().
    ckedit.on("afterCommandExec", (evt) => {
        const commandName = evt.data.name;
        if (commandName === "undo" || commandName === "redo") {
            getToolboxBundleExports()?.updateMarkupAfterUndoOrRedo();
        }
    });

    // A table's operations are entries on the one undo stack, separate from this history, and
    // whichever of the two was written to last is the one the next Undo belongs to; and typing
    // abandons anything the stack could redo. See undo/ckeditorChanges.ts.
    trackCkeditorChanges(ckedit);
    keepInlineImageSelectionOutOfCkeditorSnapshots(ckedit);
    keepTableEditingOutOfCkeditorSnapshots(ckedit);

    // hide the toolbar when ckeditor starts
    ckedit.on("instanceReady", (evt) => {
        const editor = evt["editor"];
        const bar = $("body").find("." + editor.id);
        bar.hide();

        // Protect Bloom's structural spans from the removeFormat ("clear formatting") command.
        // The only spans the format toolbar itself produces are bare <span style="color:..."> (and
        // similar bare style spans such as small caps), which carry neither a class nor an id, so we
        // let those be removed. Any span that has a class or id is one Bloom created for its own
        // purposes (audio segments like audio-sentence/bloom-highlightSegment, bloom-linebreak from
        // Shift+Enter, etc.), and clearing formatting must leave those intact.
        // Tradeoff: we keep EVERY class/id span, so if formatting were carried directly on such a
        // span (e.g. an imported <span class="x" style="font-weight:bold">), this command would not
        // strip it. That case is rare and mostly can't arise here: the toolbar never puts formatting
        // on a class/id span (bold -> <strong>, color -> a bare <span style="color">), formatting
        // nested INSIDE a protected span is still cleared because the command descends into
        // children, and pasted spans have their class/id and most styles removed by
        // config.pasteFilter. We accept that edge in exchange for guaranteeing the structural spans
        // survive; this feature is about user convenience, not repairing malformed markup.
        // Note: addRemoveFormatFilter is added to the editor prototype by the removeformat plugin,
        // whose script loads asynchronously. We register the filter here, in instanceReady, rather
        // than right after CKEDITOR.inline() because at that earlier point the plugin may not have
        // loaded yet, so the method would be undefined and the call would throw (aborting the rest
        // of attachToCkEditor, including the color-button setup below).
        editor.addRemoveFormatFilter((element) => {
            if (
                element.is("span") &&
                (element.hasAttribute("class") || element.hasAttribute("id"))
            ) {
                return false; // keep it
            }
            return true;
        });
    });

    if (CKEDITOR.config.colorButton_colors) {
        ckedit.config.colorButton_colors = CKEDITOR.config.colorButton_colors;
    } else {
        try {
            ckedit.config.colorButton_colors = "FFFFFF,FF0000"; // if something goes wrong, you get white and red
            getHexColorsForPalette(BloomPalette.Text).then((r) => {
                // We cache the colors here so that we don't have to have the http round-trip
                // for each field. Currently it does pick up new colors on the next page
                // load. At the moment it doesn't seem worth the complexity of messing
                // with the ancient javascript in the ckeditor plugin to have it be
                // able to respond to the current palette without a page reload, but that would
                // be doable.
                // We're reusing this global because it exists, but this would probably work just
                // fine with out our own static if we wanted.
                CKEDITOR.config.colorButton_colors = r.join(",");
                ckedit.config.colorButton_colors =
                    CKEDITOR.config.colorButton_colors;
            });
            theOneLocalizationManager
                .asyncGetTextInLang(
                    "EditTab.DirectFormatting.labelForDefaultColor",
                    "Default for style",
                    "UI",
                    "A label that is shown next to the default color swatch, which is based on the current text default color.",
                )
                .done((translation) => {
                    CKEDITOR.config.labelForDefaultColor = translation;
                });
        } catch {
            // swallow... it's not worth crashing over if something went bad in there.
        }
    }

    BloomField.WireToCKEditor(element, ckedit);
}
