/// <reference path="../../typings/jquery/jquery.d.ts" />
import { get, postString } from "../../utils/bloomApi";
import $ from "jquery";
import { getPageIFrame, getPageIframeBody } from "../../utils/shared";
import { kInlineImageClass, kInlineImageIdAttr } from "./inlineImageConstants";
import { tablesInTextOf } from "./tableInTextConstants";
import {
    postAfterSendingSnapshot,
    saveChangesAndRethinkPage,
} from "./pageSnapshot";

interface qtipInterface extends JQuery {
    qtip(options: string): JQuery;
}

// If the current selection is an insertion point in editableDiv (which MUST be a div!), return the index of the selection,
// as a character offset within the text of editableDiv. If the selection is not in editableDiv, return -1.
export class EditableDivUtils {
    public static normalizeBloomLineBreakSpansInElement(root: Element): void {
        Array.from(root.querySelectorAll("span.bloom-linebreak")).forEach(
            (span) => {
                if (span.hasChildNodes()) {
                    const fragment = document.createDocumentFragment();
                    while (span.firstChild) {
                        postString(
                            "common/logger/writeEvent",
                            `Found content inside a bloom-linebreak span: ${span.firstChild.textContent}. Moving it out.`,
                        );
                        fragment.appendChild(span.firstChild);
                    }
                    span.parentNode?.insertBefore(fragment, span);
                }
            },
        );
    }

    public static getElementSelectionIndex(editableDiv: HTMLElement): number {
        const page = getPageIFrame();
        if (!page || !page.contentWindow) return -1; // unit testing? Anyway there is no selection, so not in editableDiv.

        const selection = page.contentWindow.getSelection();
        if (!selection || !selection.anchorNode) return -1;
        const active = $(selection.anchorNode).closest("div").get(0);
        if (active != editableDiv) return -1; // the selection is not in editableDiv at all
        if (!active || selection.rangeCount == 0) {
            return -1;
        }
        const myRange = selection.getRangeAt(0).cloneRange();
        myRange.setStart(active, 0);
        return myRange.toString().length;
    }

    public static selectAtOffset(node: Node, offset: number): void {
        const page = getPageIFrame();
        if (!page || !page.contentWindow) return;
        const iframeWindow: Window = page.contentWindow;
        const selection1 = iframeWindow.getSelection();
        if (selection1) {
            const range = iframeWindow.document.createRange();
            range.setStart(node, offset);
            range.setEnd(node, offset);
            selection1.removeAllRanges();
            selection1.addRange(range);
        }
    }

    /**
     * Make a selection in the specified node at the specified offset.
     * If divBrCount is >=0, we expect to make the selection offset characters into node itself
     * (typically the root div). After traversing offset characters, we will try to additionally
     * traverse divBrCount <br> elements.
     * @param node
     * @param offset
     */
    public static makeSelectionIn(
        node: Node,
        offset: number,
        divBrCount: number,
        atStart: boolean,
    ): boolean {
        if (node.nodeType === 3) {
            // drilled down to a text node. Make the selection.
            EditableDivUtils.selectAtOffset(node, offset);
            return true;
        }

        let i = 0;
        let childNode;
        let len;

        for (; i < node.childNodes.length && offset >= 0; i++) {
            childNode = node.childNodes[i];
            len = childNode.textContent.length;
            if (divBrCount >= 0 && len == offset) {
                // We want the selection after childNode itself, plus if possible an additional divBrCount <br> elements
                for (
                    i++;
                    i < node.childNodes.length &&
                    divBrCount > 0 &&
                    !node.childNodes[i].textContent;
                    i++
                ) {
                    if ((node.childNodes[i] as Element).localName === "br")
                        divBrCount--;
                }
                // We want the selection in node itself, before childNode[i].
                EditableDivUtils.selectAtOffset(node, i);
                return true;
            }
            // If it's at the end of a child (that is not the last child) we have a choice whether to put it at the
            // end of that node or the start of the following one. For some reason the IP is invisible if
            // placed at the end of the preceding one, so prefer the start of the following one, which is why
            // we generally call this routine with atStart true.
            // (But, of course, if it is the last node we must be able to put the IP at the very end.)
            // When trying to do a precise restore, we pass atStart carefully, as it may control
            // whether we end up before or after some <br>s
            if (
                offset < len ||
                (offset === len &&
                    (i === node.childNodes.length - 1 || !atStart))
            ) {
                if (
                    EditableDivUtils.makeSelectionIn(
                        childNode,
                        offset,
                        -1,
                        atStart,
                    )
                ) {
                    return true;
                }
            }
            offset -= len;
        }
        // Somehow we failed. Maybe the node it should go in has no text?
        // See if we can put it at the right position (or as close as possible) in an earlier node.
        // Not sure exactly what case required this...possibly markup included some empty spans?
        for (i--; i >= 0; i--) {
            childNode = node.childNodes[i];
            len = childNode.textContent.length;
            if (EditableDivUtils.makeSelectionIn(childNode, len, -1, atStart)) {
                return true;
            }
        }
        // can't select anywhere (maybe this has no text-node children? Hopefully the caller can find
        // an equivalent place in an adjacent node).
        return false;
    }

    // Positions the dialog box so that it is completely visible, so that it does not extend below the
    // current viewport. Method takes into consideration zoom factor. If the dialog is draggable,
    // it also modifies the draggable options to account for a scrolling bug in jqueryui.
    // @param dialogBox
    public static positionDialogAndSetDraggable(
        dialogBox: JQuery,
        gearIcon: JQuery,
    ): void {
        // A zoom on the body affects offset but not outerHeight, which messes things up if we don't account for it.
        const scale =
            dialogBox[0].getBoundingClientRect().height /
            dialogBox[0].offsetHeight;
        const adjustmentFactor = 30;
        const pxAdjToScale = (adjustmentFactor / scale).toFixed(); // rounded to nearest integer
        const myOptionValue =
            "left+" + pxAdjToScale + " center-" + pxAdjToScale;

        // Set the dialog 30px (adjusted for 'scale') to the right and somewhat up from the gear icon.
        // If it won't fit there for some reason, .position() will 'fit' it in by moving it away from the viewport edges.
        dialogBox.position({
            my: myOptionValue,
            at: "right top",
            of: gearIcon,
            collision: "fit",
        });

        // unless we're debugging, the dialog html should be initially created with visibility set to 'hidden'
        dialogBox.css("visibility", "visible");

        if (dialogBox.is(".ui-draggable")) {
            EditableDivUtils.adjustDraggableOptionsForScaleBug(
                dialogBox,
                scale,
            );
        }
    }

    // from http://stackoverflow.com/questions/105034/create-guid-uuid-in-javascript
    public static createUuid(): string {
        // http://www.ietf.org/rfc/rfc4122.txt
        return crypto.randomUUID
            ? crypto.randomUUID()
            : // The string "10000000-1000-4000-8000-100000000000" is a template for the UUID.
              // The 4 is never changed, but the 1, 0, and 8 are replaced with random hex digits,
              // with 1 and 8 having special meaning and effects due to the XOR and shift operations.
              "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
                  (
                      +c ^
                      (crypto.getRandomValues(new Uint8Array(1))[0] &
                          (15 >> (+c / 4)))
                  ).toString(16),
              );
    }

    // look for an existing transform:scale setting and extract the scale. If not found, use 1.0 as starting point.
    // If target is supplied, we only want a scale based on the page scaler if the target is inside it.
    public static getPageScale(target?: HTMLElement): number {
        // A target is measured against its own document. While the Edit tab changes pages, the page
        // being left is still on screen, and still places its bubbles, but the frame named "page"
        // is already the new one, so looking the page up by that name would get the wrong scale.
        // See getPageIFrame() in shared.ts for why we otherwise reach the page through parent.
        const pageBody = target
            ? target.ownerDocument.body
            : getPageIframeBody();
        const page = pageBody ? $(pageBody) : $();
        let scaler: HTMLElement | undefined = undefined;
        const getScaler = () => page.find("div#page-scaling-container").get(0);
        if (target) {
            scaler = getScaler();
            if (!scaler || !scaler.contains(target)) {
                return 1.0;
            }
        }

        // With full bleed, we have a transform on the page in addition to the possible scaling using the zoom control.
        // This calculation gets the scale experimentally. Because offsetWidth is an integer,
        // it can be slightly less accurate than just reading the scale from the page-scaling-container style as we do below.
        // That's why I made this two code paths rather than just changing everything to use the upper calc.
        // I also tried getting the scale from the page's transform and multiplying it by the one on the page-scaling-container.
        // But due to rounding before multiplying, it actually ended up with less precision than this.
        if (page.hasClass("bloom-fullBleed")) {
            const bloomPage = page.find("div.bloom-page")?.get()[0];
            if (!bloomPage || !bloomPage.offsetWidth) {
                return 1.0;
            }
            return (
                // Both values include padding and borders (though I don't think we have either)
                // as long as box-sizing is set to the default (content-box).
                bloomPage.getBoundingClientRect().width / bloomPage.offsetWidth
            );
        }

        let scale = 1.0;
        if (page.length === 0) return scale;
        const styleString =
            (scaler ?? getScaler())?.getAttribute("style") ?? "";
        const searchData = /transform: *scale\(([0-9.]*)/.exec(styleString);
        if (searchData) {
            scale = parseFloat(searchData[1]);
        }
        return scale;
    }

    public static adjustDraggableOptionsForScaleBug(
        dialogBox: JQuery,
        scale: number,
    ) {
        dialogBox.draggable({
            // BL-4293 the 'start' and 'drag' functions here work around a known bug in jqueryui.
            // fix adapted from majcherek2048's about 2/3 down this page https://bugs.jqueryui.com/ticket/3740.
            // If we upgrade our jqueryui to a version that doesn't have this bug (1.10.3 or later?),
            // we'll need to back out this change.
            start: function (event, ui) {
                $(this).data("startingScrollTop", $("html").scrollTop());
                $(this).data("startingScrollLeft", $("html").scrollLeft());
            },
            drag: function (event, ui) {
                ui.position.top =
                    (ui.position.top - $(this).data("startingScrollTop")) /
                    scale;
                ui.position.left =
                    (ui.position.left - $(this).data("startingScrollLeft")) /
                    scale;
            },
        });
    }

    // Bloom generates the sentence about the original book's copyright and license into a
    // data-derived div on the credits page, where the user cannot touch it. This asks the server
    // to hand the text over: it stores the current wording in the data div, stops generating the
    // sentence, and rebuilds the credits page with that spot as an ordinary editable field.
    // The server saves the page and reloads it, so we have nothing to change here ourselves.
    public static unlockOriginalCredits(): Promise<void> {
        return postAfterSendingSnapshot(
            "copyrightAndLicense/unlockOriginalCopyrightNotice",
        );
    }

    // Close the sentence about the original book again. The wording the user has just typed is
    // theirs from now on; saving the page stores it in the data div, and the page comes back
    // with that spot read-only, as it is on every other visit.
    public static relockOriginalCredits(): Promise<void> {
        return saveChangesAndRethinkPage();
    }

    public static pasteImageCredits() {
        const activeElement = document.activeElement;
        get("image/imageCreditsForWholeBook", (result) => {
            const data = result.data;
            if (!data) return; // nothing to insert: no images apparently...

            // This is a global method, called from an href attribute of an <a> element.
            // document.activeElement must be that <a> element, which is owned by a qtip-content
            // class div element, which in turn is owned by a qtip class element.  The editable
            // div element to which the qtip bubble is attached has an aria-describedby attribute
            // that refers to the div.qtip's id.
            if (activeElement == null || activeElement.parentElement == null)
                return;
            const bubble = activeElement.parentElement.parentElement;
            if (bubble == null) return;
            const query =
                "[aria-describedby='" + bubble.getAttribute("id") + "']";
            let artists: Element | null = null;
            const credits = document.querySelectorAll(query);
            if (credits.length > 0) {
                artists = credits[0];
            } else {
                if (
                    activeElement.getAttribute("data-book") ==
                        "originalContributions" &&
                    activeElement.getAttribute("contenteditable") == "true" &&
                    activeElement.getAttribute("role") == "textbox" &&
                    activeElement.getAttribute("aria-label") == "false"
                ) {
                    // If we're coming from a tab in a source-bubble instead of a pure
                    // hint-bubble, then the activeElement is the actual text-box we
                    // want to insert into.  I don't know why it isn't the <a> element.
                    // It must be some difference in how source bubbles and hint bubbles
                    // work.
                    artists = activeElement;
                }
            }
            if (artists !== null) {
                // We found where to insert the credits.  If there's a better way to add this
                // information, I'd be happy to learn what it is.  data is a string consisting
                // of one or more <p> elements properly terminated by </p> and separated by
                // newlines.
                const d2 = document.createElement("div");
                d2.innerHTML = data;
                const paras = d2.getElementsByTagName("p");
                // Note that when the p element is appended to the div element, it gets removed from the list.
                while (paras.length > 0) {
                    artists.appendChild(paras[0]);
                }
            }
        });
        // Reposition all language tips, not just the tip for this item because sometimes the edit moves other controls.
        setTimeout(() => {
            (<qtipInterface>$("div[data-hasqtip]")).qtip("reposition");
        }, 100); // make sure the DOM has the inserted text before we try to reposition qtips
    }

    // Get the cleaned up data (getData()) from ckeditor, rather than just the raw html.
    // Specifically, we want it to remove the zero-width space characters that ckeditor inserts.
    // See BL-12391. Note that getData() only leaves out the filling char ckeditor is actively
    // tracking. An orphaned one (see removeTrackedCkEditorFillingChar) survives it, and we
    // deliberately do NOT strip such characters here: Thai, Khmer and Myanmar text uses U+200B
    // as a real word break, and a blanket strip deleted those from every box on save (BL-16843).
    // Instead, the code that rewrites a box's html takes the tracked char out first, so it is
    // never orphaned to begin with.
    // Return the bookmarks for each editable div, so that we can restore the selection after
    // modifying the divs.
    // Changes to this logic may need to be reflected in audioRecording.ts' cleanUpCkEditorHtml.
    public static doCkEditorCleanup(
        editableDivs: HTMLDivElement[],
        createBookMarks: boolean,
    ): object[] {
        const bookmarksForEachEditable: object[] = [];
        editableDivs.forEach((div, index) => {
            const ckeditorOfThisBox = (<any>div).bloomCkEditor;
            if (ckeditorOfThisBox) {
                if (createBookMarks) {
                    const ckeditorSelection = ckeditorOfThisBox.getSelection();
                    if (ckeditorSelection) {
                        try {
                            // console.log("doCkEditorCleanup, before createBookmarks: ");
                            // EditableDivUtils.logElementsInnerHtml([div]);

                            bookmarksForEachEditable[index] =
                                ckeditorSelection.createBookmarks(true);
                        } catch (e) {
                            console.error("createBookmarks failed");
                            console.error(e);
                            bookmarksForEachEditable[index] = {};
                        }
                    }
                }

                const ckEditorData = ckeditorOfThisBox.getData();
                if (ckEditorData !== div.innerHTML) {
                    this.safelyReplaceContentWithCkEditorData(
                        div,
                        ckEditorData,
                    );
                }
            }
        });

        // console.log("doCkEditorCleanup, final result: ");
        // EditableDivUtils.logElementsInnerHtml(editableDivs);

        return bookmarksForEachEditable;
    }

    // The non-destructive counterpart of doCkEditorCleanup(): reads CKEditor's data from the live
    // editors and writes it into the corresponding divs of a detached CLONE, because writing it
    // back into the live divs disturbs the running editors.
    // liveRoot and cloneRoot must be a live element and a deep clone of it, so that the Nth
    // div.bloom-editable in each corresponds; we throw if they have drifted apart.
    // See doCkEditorCleanup for why we want getData() rather than the raw innerHTML (BL-12391),
    // and why it is used exactly as it comes (BL-16843).
    public static copyCkEditorDataToClone(
        liveRoot: HTMLElement,
        cloneRoot: HTMLElement,
    ): void {
        const liveDivs = Array.from(
            liveRoot.querySelectorAll<HTMLDivElement>("div.bloom-editable"),
        );
        const cloneDivs = Array.from(
            cloneRoot.querySelectorAll<HTMLDivElement>("div.bloom-editable"),
        );
        if (liveDivs.length !== cloneDivs.length) {
            throw new Error(
                `copyCkEditorDataToClone(): the clone has ${cloneDivs.length} bloom-editables but the live page has ${liveDivs.length}. The clone must be an untouched copy of the live page.`,
            );
        }
        liveDivs.forEach((liveDiv, index) => {
            const ckeditorOfThisBox = (<any>liveDiv).bloomCkEditor;
            if (!ckeditorOfThisBox) {
                return; // no editor attached (e.g. an invisible language), so nothing to clean.
            }
            const ckEditorData = ckeditorOfThisBox.getData();
            if (ckEditorData !== liveDiv.innerHTML) {
                this.safelyReplaceContentWithCkEditorData(
                    cloneDivs[index],
                    ckEditorData,
                );
            }
        });
    }

    // public for unit testing
    public static safelyReplaceContentWithCkEditorData(
        div: HTMLDivElement,
        ckEditorData: string,
    ) {
        let needToRemoveInitialParagraph = false;
        let divChildNodes = Array.from(div.childNodes);
        if (
            divChildNodes.length > 0 &&
            EditableDivUtils.isNodeCkEditorBookmark(divChildNodes[0])
        ) {
            // For some reason, if the bookmark span is the first thing in the div,
            // ckeditor wraps it in a p tag and adds a nbsp which introduces an empty paragraph.
            // Make sure we don't do that.
            needToRemoveInitialParagraph = true;
        }

        // console.log("safelyReplaceContentWithCkEditorData, before getData replacement: ");
        // EditableDivUtils.logElementsInnerHtml([div]);

        // Inline images (inlineImages.ts) are contenteditable=false, so CKEditor cannot have
        // changed anything inside them, and with the Decodable or Leveled Reader open this runs
        // whenever the text loses focus. See replaceContentKeepingLiveImagesAndTables.
        EditableDivUtils.replaceContentKeepingLiveImagesAndTables(
            div,
            ckEditorData,
        );

        // console.log("safelyReplaceContentWithCkEditorData, after getData replacement: ");
        // EditableDivUtils.logElementsInnerHtml([div]);

        if (needToRemoveInitialParagraph) {
            // Be very specific in what we change here. (Don't break some scenario we don't understand.)
            // Only if the div starts with a bookmark and ckeditor wraps that in a p and adds a nbsp.
            // e.g.       <span id="cke_bm_49C" style="display: none;">&nbsp;</span>
            // becomes <p><span id="cke_bm_49C" style="display: none;">&nbsp;</span>&nbsp;</p>
            divChildNodes = Array.from(div.childNodes);
            if (divChildNodes.length > 0 && divChildNodes[0].nodeName === "P") {
                const pChildNodes = Array.from(divChildNodes[0].childNodes);
                if (
                    pChildNodes.length === 2 &&
                    EditableDivUtils.isNodeCkEditorBookmark(pChildNodes[0]) &&
                    pChildNodes[1].nodeName === "#text" &&
                    pChildNodes[1].textContent === "\u00A0"
                ) {
                    div.replaceChild(pChildNodes[0], divChildNodes[0]);

                    // console.log(
                    //     "safelyReplaceContentWithCkEditorData, after needToRemoveInitialParagraph change: "
                    // );
                    // EditableDivUtils.logElementsInnerHtml([div]);
                }
            }
        }

        EditableDivUtils.fixUpEmptyishParagraphs(div);
    }

    /**
     * After something has rewritten `box`'s content from HTML, put `liveTables` (from tablesInTextOf
     * before the rewrite) back in place of the copies the HTML made. Tables have no id, so they are
     * matched by their order in the box. A box that had no live tables, such as an empty scratch div
     * that Talking Book fills with CKEditor's data, has nothing to keep and takes the HTML as it is.
     */
    private static putBackLiveTables(
        box: HTMLElement,
        liveTables: HTMLElement[],
    ): void {
        if (liveTables.length === 0) return;
        const copies = tablesInTextOf(box);
        if (copies.length !== liveTables.length)
            throw new Error(
                `The new content of the text box has ${copies.length} tables, but it had ${liveTables.length}`,
            );
        copies.forEach((copy, index) => copy.replaceWith(liveTables[index]));
    }

    /**
     * Sets the content of an editable to the HTML passed in, but keeps the inline images that are
     * on the page now in place of their copies in that HTML, matched by kInlineImageIdAttr.
     *
     * The HTML is another version of this same editable's content, holding the same inline images:
     * CKEditor's data for it (getData()), when the reader tools tidy a block, or a copy taken
     * earlier for the reader tools' own undo history. Its text and markup replace the current ones.
     *
     * An inline image's menus, toolbar, handles and load handlers hold the live wrapper, so a
     * rebuilt copy would leave them acting on an element no longer on the page: Change image and
     * Delete would then do nothing. And every language's editable has a copy of each picture, kept
     * the same by the inline image code, so a copy taken earlier would put an older picture back in
     * this one language alone.
     *
     * The live wrappers carry none of CKEditor's data-cke-* attributes, so nothing here removes
     * them. CKEditor adds those only to HTML that goes through its own processing: when it loads a
     * block, and on paste, which never brings an inline image. removeCkEditorAttributesFromInlineImages
     * takes them off when the editor is ready, before its first undo snapshot. After that, Bloom
     * inserts and changes pictures in the page itself, and CKEditor's undo puts back copies of the
     * page taken after the removal.
     *
     * A table in the editable's text (kTableInTextClass) is kept the same way, for the same reason:
     * the table library and the cells' own text boxes hold the live elements. The cells have no
     * CKEditor (see attachToCkEditor), so the live table, not the HTML, has what was last typed in
     * them. Tables have no id, so they are matched by their order in the editable.
     */
    public static replaceContentKeepingLiveImagesAndTables(
        div: HTMLElement,
        html: string,
    ): void {
        const liveInlineImages = Array.from(
            div.querySelectorAll<HTMLElement>(`:scope > .${kInlineImageClass}`),
        );
        const liveTables = tablesInTextOf(div);

        div.innerHTML = html;

        EditableDivUtils.putBackLiveTables(div, liveTables);

        liveInlineImages.forEach((live) => {
            // Every wrapper is given an id when it is inserted or when the page is set up, and the
            // reader tools' undo history starts again after every picture change, so the HTML
            // always holds a copy of each live wrapper.
            const id = live.getAttribute(kInlineImageIdAttr);
            if (!id) throw new Error("An inline image has no id");
            const rebuilt = div.querySelector(
                `:scope > .${kInlineImageClass}[${kInlineImageIdAttr}="${id}"]`,
            );
            if (!rebuilt)
                throw new Error(
                    `The new content of the text block is missing inline image ${id}`,
                );
            rebuilt.replaceWith(live);
        });
    }

    private static isNodeCkEditorBookmark(node: Node): boolean {
        return node.nodeName === "SPAN" && node["id"].startsWith("cke_bm_");
    }

    // CKEditor 4 inserts a "filling char" (U+200B ZERO WIDTH SPACE) at the caret on
    // WebKit/Blink to keep the cursor navigable near inline-element boundaries and before
    // <br>. It remembers THE NODE it put the character in (custom data "cke-fillingChar" on
    // the editable) and later takes the character out of that node again; getData() leaves
    // it out too. So the character is only a problem when something rewrites the box's
    // innerHTML from the live DOM: the string carries the U+200B as ordinary text, the node
    // ckeditor remembers is detached, and the character is "orphaned" - nothing will ever
    // remove it, it gets saved into the book, and it corrupts reader word matching (the
    // analyzer treats U+200B as a word split while the highlighter does not). See BL-16490.
    //
    // Call this BEFORE any such rewrite, so the character never gets baked into the string.
    // It takes out only the character ckeditor is tracking, exactly as ckeditor itself would
    // (a U+200B followed by a plain space becomes an nbsp, so the space is not lost to
    // whitespace collapsing), and forgets the reference so ckeditor does not write to a
    // detached node later. An earlier fix for BL-16490 instead stripped every U+200B from
    // a box's html on save, which also deleted the real word-break characters that Thai,
    // Khmer and Myanmar text depends on (BL-16843). U+200B outside the tracked node is
    // deliberately left alone here for the same reason.
    // Rewrites fed from getData() (doCkEditorCleanup, audioRecording.cleanUpCkEditorHtml)
    // don't need this, because getData() has already left the tracked character out.
    public static removeTrackedCkEditorFillingChar(element: HTMLElement): void {
        const editable = EditableDivUtils.ckEditorEditableOf(element);
        const trackedNode = editable?.getCustomData("cke-fillingChar")?.$;
        if (!trackedNode) {
            return;
        }
        editable!.removeCustomData("cke-fillingChar");
        if (!element.contains(trackedNode)) {
            return; // already orphaned by some earlier rewrite; nothing left to take out
        }
        // The node can hold more than the filling char: text the user typed right after the
        // caret was placed lands in the same node, and in Khmer, Thai or Myanmar that text can
        // itself contain U+200B word breaks. ckeditor planted exactly one character, so take out
        // only the first U+200B and leave any later ones alone. (ckeditor's own removal is less
        // careful and strips every U+200B in the node; we don't copy that.)
        // Edit in place with deleteData/replaceData rather than assigning the whole text, so
        // live ranges (the caret, reader highlights) in the rest of the node keep their places.
        const text = trackedNode as Text;
        const i = text.data.indexOf("\u200B");
        if (i < 0) {
            return; // ckeditor already took it out (its own removal leaves the node behind)
        }
        text.deleteData(i, 1);
        if (text.data[i] === " ") {
            text.replaceData(i, 1, "\u00A0");
        }
    }

    // I don't know why cdEditor's getData() converts paragraphs with only a <br>
    // in them to contain &nbsp; instead. But when it does, we get various issues
    // with extra spaces (which can also cause other toolbox markup issues).
    // Note, this method works to clean up paragraphs which have only a ckeditor bookmark in them, too.
    public static fixUpEmptyishParagraphs(element: HTMLElement) {
        element.querySelectorAll("p").forEach((p) => {
            const pChildNodes = Array.from(p.childNodes);
            if (pChildNodes.length < 1 || pChildNodes.length > 2) {
                return; // (continue)
            }

            const childTextNodes = pChildNodes.filter(
                (n) => n.nodeName === "#text",
            );

            if (
                childTextNodes.length !== 1 ||
                childTextNodes[0].textContent !== "\u00A0"
            ) {
                return; // (continue)
            }

            const childSpanNodes = pChildNodes.filter(
                (n) => n.nodeName === "SPAN",
            );

            if (
                childSpanNodes.length === 0 ||
                (childSpanNodes.length === 1 &&
                    childSpanNodes[0]["id"].startsWith("cke_bm_"))
            ) {
                p.replaceChild(document.createElement("br"), childTextNodes[0]);
            }
        });
    }

    // Chromium drops glyphs from a paragraph whose text is split into two (or more) adjacent
    // text nodes. It shapes the paragraph's text as a single run and then hands out the
    // resulting glyphs per text node, and when a ligature straddles the boundary - very easy
    // in SIL fonts such as Andika and Charis, which ligate ff, fl and ffl - the split lands in
    // the middle of a glyph cluster. The characters are all still there, and the DOM
    // inspector's text view looks right, but letters the user typed stop being painted, and the
    // caret stops moving when they arrow through the affected letters, until something
    // re-renders the paragraph (changing the font, reloading the page). Type "overflow", insert
    // a second "f" before the "f", pause, then type any other letter: the "fl" vanishes
    // (BL-16717).
    //
    // A great many things split a paragraph's text, and only some of them are ours:
    //  - a ckeditor bookmark is a hidden span inserted AT the insertion point, so creating one
    //    splits the text node the user is typing in and removing it again (which is what
    //    selectBookmarks does) leaves the two halves as separate, adjacent text nodes;
    //  - ckeditor makes bookmarks of its own for Enter, paste and the style commands, and
    //    inserts a "filling char" text node next to inline elements (see below);
    //  - long-press inserts the character it composes as a NEW text node
    //    (jquery.longpress.js: insertPointRange.insertNode(textNode));
    //  - Chromium's own editing commands split the node too: backspacing in the middle of a
    //    word leaves the paragraph in two pieces.
    // Splitting does not itself paint anything wrong: the damage appears at the NEXT edit,
    // which for the user is simply the next letter they type. So the rule this enforces is
    // that a .bloom-editable never sits holding adjacent text nodes, whoever split it - which
    // means calling this without knowing, or caring, what did. The exceptions are a split that
    // ckeditor's filling char needs and a split at the caret that conjunct typing needs; see
    // below.
    //
    // The tempting shortcut is to stop the browser forming ligatures in the edit view at all
    // (font-variant-ligatures: none), which is what code editors do - CodeMirror disables them
    // in its default stylesheet precisely because of the caret behavior. Do NOT do that here.
    // Bloom's edit view has to render as nearly as possible like the published book, and
    // ligatures change the width of a word: text that fitted the page while the user was
    // editing would break to a different line, and could overflow, in a publication mode.
    // A rare glitch while typing is the lesser problem, and it is the one this repairs.
    //
    // Note that repairing the DOM is not on its own enough to repair the display: see
    // mergeAdjacentTextNodeRuns().
    // We deliberately do NOT save and restore the insertion point around this. The DOM spec
    // requires text-node merging to keep live ranges - including the selection - on the same
    // characters, and Chromium does: checked in a running Bloom, with the caret both at the
    // split itself and immediately after a <strong>, it comes out on exactly the character it
    // went in on. An earlier version here did its own save/restore out of caution, and that
    // hand-rolled restore was itself the bug - a character offset cannot tell the end of a
    // bold run from the start of the plain text after it, so the caret could hop back inside
    // the bold text and the user's next letters would come out bold.
    // Callers should still avoid making bookmarks at all when nothing is going to rewrite the
    // box; this is the repair for the splits that do happen anyway.
    public static mergeAdjacentTextNodes(element: HTMLElement): void {
        if (!EditableDivUtils.hasAdjacentTextNodes(element)) {
            return; // nothing to merge; leave the box, and the selection, strictly alone
        }
        // Leave ckeditor's filling char alone. That char is a zero-width space in a text node
        // of its own, which ckeditor inserts at a collapsed selection next to an inline element
        // so the caret shows, and it remembers THAT NODE
        // (setCustomData("cke-fillingChar", ...)) to take the char out again later. normalize()
        // would fold the node into its neighbour, so ckeditor would be left writing to a
        // detached node and the zero-width space would stay in the text and get saved into the
        // book - the BL-16490 hazard.
        // We hand the node down rather than giving up on the whole box, so a filling char in
        // one paragraph doesn't stop us repairing another: only the runs whose merge would
        // reach it are skipped, and they come back to us on the next keystroke.
        // Likewise leave alone the split at the caret when merging it would break typing in a
        // script with conjuncts; see caretSplitToKeep().
        const nodesToLeaveAlone = [
            EditableDivUtils.ckEditorFillingCharNodeIn(element),
            EditableDivUtils.caretSplitToKeep(element),
        ].filter((node): node is Node => !!node);
        EditableDivUtils.mergeAdjacentTextNodeRuns(element, nodesToLeaveAlone);
    }

    // When the caret is collapsed exactly at a boundary between two adjacent text nodes in
    // element, and typing there needs the split, return one of those text nodes, so that
    // mergeAdjacentTextNodes() leaves that split alone.
    //
    // Chromium will not insert a typed character inside a grapheme cluster: it moves the
    // insertion point to the end of the cluster first. In Devanagari (and the other scripts
    // whose conjuncts Unicode treats as one cluster), consonant + virama + consonant (श्र) is a
    // single cluster, so in a single text node holding ईशरीय, a virama typed after श makes श्री,
    // and the caret, and the ZWJ or consonant typed next, end up after री. At the END of a text
    // node, however, Chromium inserts where the caret is. Backspacing inside a word leaves
    // exactly that - the paragraph in two text nodes with the caret at the split - and that is
    // what lets a user replace the second consonant of a conjunct: click after श्व in ईश्वरीय,
    // Backspace twice, type virama, ZWJ, व, and get a half-form श followed by a full व. Merging
    // the split before each key lands would make that ईश्रीवय instead (BL-17288).
    // So the split is needed while the caret is inside a cluster, and also while a virama typed
    // at the caret would put it inside one. We ask the second question of Intl.Segmenter by
    // trying it with U+094D: Unicode's conjunct rule (GB9c) joins any conjunct-forming consonant
    // across any linking virama, whatever the script.
    // Latin text never needs the split: the ligatures that the merge exists for (BL-16717: ff,
    // fl in Andika and Charis) are not grapheme clusters, and no Latin letter forms a conjunct.
    // A kept split is merged on a later keystroke, once the caret has moved on.
    private static caretSplitToKeep(element: HTMLElement): Text | undefined {
        const selection = element.ownerDocument.getSelection();
        if (!selection || !selection.isCollapsed || !selection.anchorNode) {
            return undefined;
        }
        const container = selection.anchorNode;
        const offset = selection.anchorOffset;
        if (!element.contains(container)) {
            return undefined;
        }
        // The nodes on either side of the caret.
        let before: Node | null;
        let after: Node | null;
        if (container.nodeType === Node.TEXT_NODE) {
            const text = container as Text;
            if (offset === text.length) {
                before = text;
                after = text.nextSibling;
            } else if (offset === 0) {
                before = text.previousSibling;
                after = text;
            } else {
                return undefined; // inside one text node, not at a split
            }
        } else {
            before = container.childNodes[offset - 1] ?? null;
            after = container.childNodes[offset] ?? null;
        }
        if (
            before?.nodeType !== Node.TEXT_NODE ||
            after?.nodeType !== Node.TEXT_NODE
        ) {
            return undefined;
        }
        const textBefore = EditableDivUtils.runText(before, "previousSibling");
        const textAfter = EditableDivUtils.runText(after, "nextSibling");
        if (
            EditableDivUtils.isInsideGraphemeCluster(
                textBefore + textAfter,
                textBefore.length,
            ) ||
            EditableDivUtils.isInsideGraphemeCluster(
                textBefore + EditableDivUtils.anyConjunctLinker + textAfter,
                textBefore.length + EditableDivUtils.anyConjunctLinker.length,
            )
        ) {
            return before as Text;
        }
        return undefined;
    }

    // Stands for whichever virama the user might type: Devanagari's (U+094D), but because GB9c
    // does not care which script's linker joins two conjunct-forming consonants, it answers for
    // Bengali, Gujarati, Oriya, Telugu and Malayalam text as well. No per-script table is needed.
    private static readonly anyConjunctLinker = String.fromCharCode(0x094d);

    // The text of the run of adjacent text nodes that starts at `node` and goes towards
    // `direction`, in document order.
    private static runText(
        node: Node,
        direction: "previousSibling" | "nextSibling",
    ): string {
        const pieces: string[] = [];
        for (
            let n: Node | null = node;
            n?.nodeType === Node.TEXT_NODE;
            n = n[direction]
        ) {
            pieces.push((n as Text).data);
        }
        if (direction === "previousSibling") pieces.reverse();
        return pieces.join("");
    }

    // Is `index` strictly inside a grapheme cluster of `text`, rather than at a boundary
    // between two clusters (or at either end)?
    private static isInsideGraphemeCluster(
        text: string,
        index: number,
    ): boolean {
        const cluster = EditableDivUtils.graphemeSegmenter
            .segment(text)
            .containing(index);
        return !!cluster && cluster.index !== index;
    }

    private static readonly graphemeSegmenter = new Intl.Segmenter(undefined, {
        granularity: "grapheme",
    });

    // Merge each run of adjacent sibling text nodes back into one.
    //
    // Merging the DOM back together is only half the repair: Chromium goes on painting the
    // paragraph's old, glyph-dropped text afterwards. The DOM ends up correct - the inspector
    // shows one string, and the layout even measures correctly - while the screen still shows
    // "overfow" for a paragraph reading "overfflow", until something else forces a repaint.
    //
    // The obvious cure, rebuilding each run as a brand-new text node (nothing stale is cached
    // against a node that didn't exist a moment ago), is NOT usable here: replacing a text node
    // collapses any live Range whose boundaries were inside it, and Bloom's reader-tool and
    // Talking Book highlights are exactly that - live Ranges over these text nodes, registered
    // by the markup pass just before we run. Destroying them makes the highlighting silently
    // disappear from the paragraph the user is typing in (the failure mode
    // textHighlightManager.hasDeadRanges() exists to detect).
    //
    // So: merge with normalize(), which the DOM spec requires to keep live ranges on the same
    // characters, and then make Chromium re-shape the merged node by making a real change to it
    // and undoing that change - appending a space at the end and immediately deleting it. See
    // the comment at that edit for why it has to be done in exactly that way.
    //
    // Deliberately NOT done by toggling the element's display: the parent of a bare text node
    // can be the .bloom-editable itself, and hiding a focused contenteditable blurs it - the
    // user's next keystrokes would go nowhere - besides leaving a stray style="" attribute
    // behind in the saved book.
    private static mergeAdjacentTextNodeRuns(
        element: HTMLElement,
        nodesToLeaveAlone: Node[],
    ): void {
        const doc = element.ownerDocument;
        // The node each run will collapse into: normalize() appends a run's text onto its
        // first non-empty node and removes the others, so that is the node that survives, and
        // the only one whose painting can be stale. Picking it now lets us leave every other
        // text node in the box completely untouched.
        // It must be the first NON-EMPTY one: normalize() deletes empty text nodes outright,
        // so a run headed by one would leave us holding a detached node and poking it would
        // repaint nothing.
        const survivorOfEachRun: Text[] = [];
        const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let runInProgress = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node as Text;
            const hasTextNodeAfterIt =
                node.nextSibling?.nodeType === Node.TEXT_NODE;
            if (!runInProgress && !hasTextNodeAfterIt) {
                continue; // a lone text node: nothing to merge it with
            }
            if (!runInProgress || survivorOfEachRun.length === 0) {
                // starting a run
                survivorOfEachRun.push(text);
            }
            const survivorIndex = survivorOfEachRun.length - 1;
            if (survivorOfEachRun[survivorIndex].length === 0 && text.length) {
                // the run so far was empty nodes; this is the one that will survive
                survivorOfEachRun[survivorIndex] = text;
            }
            runInProgress = hasTextNodeAfterIt;
        }

        survivorOfEachRun.forEach((survivor) => {
            // A text node always has a parent element here: we are walking inside element.
            const parent = survivor.parentElement!;
            // normalize() is DEEP - it merges every text node under `parent`, not just this
            // run - so a node we must not merge is out of reach only if it is outside `parent`
            // altogether. See mergeAdjacentTextNodes() for why we must not touch them.
            if (nodesToLeaveAlone.some((node) => parent.contains(node))) {
                return;
            }
            parent.normalize();
            if (!survivor.isConnected) {
                return; // the whole run was empty nodes; normalize() removed them all
            }
            // Now make Chromium re-shape this node, by making a real change to it and undoing
            // that change. Every part of this is load-bearing:
            // - It has to be a REAL edit. Assigning the same string back (data = data) is the
            //   obvious thing to try, but it can be optimized away as a no-op, and then nothing
            //   is re-shaped and the letters stay missing.
            // - It must not disturb any EXISTING character. Deleting the text and re-inserting
            //   it, or replacing the whole string in one assignment, would do the job, but per
            //   the DOM spec an edit at offset N moves every live range boundary beyond N - so
            //   either of those would drag, or collapse, the highlight ranges that the reader
            //   tools and Talking Book have registered over this very node, and the caret with
            //   them. Appending at the end and deleting only what we appended edits at
            //   offset === length, and no boundary can lie beyond the end, so nothing moves.
            // - The two edits must both happen here, synchronously. Nothing is painted between
            //   them, so the space we add is never seen and never saved.
            // A space is a safe thing to append even when the text already ends in whitespace:
            // html's whitespace collapsing is a rule about RENDERING, and a text node's data is
            // an exact string, so "flow " briefly becomes "flow  " and comes back "flow " -
            // nothing merges. A space is also the most harmless character to be caught holding
            // if this were ever interrupted between the two calls (it cannot be - deleteData
            // here can't throw), which a printable character would not be.
            survivor.insertData(survivor.length, " ");
            survivor.deleteData(survivor.length - 1, 1);
        });
    }

    // Does element contain two text nodes that are siblings, as removing a bookmark - or a
    // backspace, or long-press - leaves behind? (An empty text node next to another one
    // counts: merging folds it away.)
    private static hasAdjacentTextNodes(element: HTMLElement): boolean {
        const walker = element.ownerDocument.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
        );
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.nextSibling?.nodeType === Node.TEXT_NODE) {
                return true;
            }
        }
        return false;
    }

    // Is ckeditor currently holding a filling char in this box - that is, does it have a
    // text node it is going to come back and edit? See mergeAdjacentTextNodes(), which must
    // not merge one away underneath it.
    // We ask ckeditor rather than searching the text for a zero-width space, which was the
    // first thing I wrote: some scripts (Thai, Khmer, Myanmar) use U+200B in real text as a
    // word break, and searching for the character would have quietly turned the repair off
    // for a whole book in those languages.
    // Asking is not enough on its own, though: ckeditor keeps the reference as custom data on
    // the editable DIV, so a rewrite of the box's innerHTML (doCkEditorCleanup, or any rewrite
    // that didn't call removeTrackedCkEditorFillingChar first) detaches the text node while
    // leaving the reference behind. That is the BL-16490 "orphaned filling char", and it must
    // NOT block the repair - nothing is tracking it any more, so nothing will write to it.
    // Hence the isConnected/contains check: what blocks us is a node ckeditor is tracking that
    // is still in this box.
    // If a ckeditor upgrade ever renamed this key, or changed the shape it stores, this would
    // stop guarding and we would be back to the behavior that shipped in the first fix for
    // BL-16717, which merged regardless.
    private static ckEditorFillingCharNodeIn(
        element: HTMLElement,
    ): Node | undefined {
        const trackedNode =
            EditableDivUtils.ckEditorEditableOf(element)?.getCustomData(
                "cke-fillingChar",
            )?.$;
        return trackedNode && element.contains(trackedNode)
            ? trackedNode
            : undefined;
    }

    // The CKEDITOR.editable of the ckeditor instance on this box, if it has one: the object
    // ckeditor keeps its filling-char reference on.
    // (Typed locally rather than through CKEDITOR.editor: our ckeditor.d.ts only declares the
    // editable(element) setter overloads, not the no-argument getter that actually exists. The
    // custom-data value is a CKEDITOR.dom.text, whose `$` is the DOM node it wraps.)
    private static ckEditorEditableOf(element: HTMLElement):
        | {
              getCustomData: (key: string) => { $?: Node } | undefined;
              removeCustomData: (key: string) => unknown;
          }
        | undefined {
        const ckEditorOfThisBox = (
            element as HTMLElement & {
                bloomCkEditor?: {
                    editable: () =>
                        | {
                              getCustomData: (
                                  key: string,
                              ) => { $?: Node } | undefined;
                              removeCustomData: (key: string) => unknown;
                          }
                        | undefined;
                };
            }
        ).bloomCkEditor;
        return ckEditorOfThisBox?.editable();
    }

    public static restoreSelectionFromCkEditorBookmarks(
        editableDivs: HTMLDivElement[],
        ckEditorBookmarks: object[],
    ) {
        if (ckEditorBookmarks.length) {
            editableDivs.forEach((div, index) => {
                const ckeditorOfThisBox = (<any>div).bloomCkEditor;
                if (ckeditorOfThisBox) {
                    try {
                        ckeditorOfThisBox
                            .getSelection()
                            .selectBookmarks(ckEditorBookmarks[index]);
                    } catch (e) {
                        // I don't understand why this throws sometimes.
                        // But we don't want to crash or lose the user's work.
                        // Or even inform the user.
                        //
                        // I think when this happens, it is mostly (always?) because
                        // the bookmarks aren't in the DOM. But we'll play it
                        // safe and remove any which are there.
                        // (That's what a successful call to selectBookmarks does.)
                        div.querySelectorAll("span[id^='cke_bm_']").forEach(
                            (span) => {
                                span.remove();
                            },
                        );
                    }
                    EditableDivUtils.mergeAdjacentTextNodes(div);
                    // When the box loses the focus, CKEditor locks the last selection it saw, to put
                    // back after switching to another program and back. That copy names text nodes,
                    // which doCkEditorCleanup may have just replaced (it does when there is an empty
                    // paragraph), and a copy naming nodes that are gone puts the caret at the end of
                    // the paragraph (BL-16916). So have CKEditor take a fresh copy now.
                    const selection = div.ownerDocument.getSelection();
                    if (selection && div.contains(selection.anchorNode))
                        ckeditorOfThisBox.selectionChange(true);
                }
            });
        }
    }

    // This is just a helpful debugging tool.
    public static logElementsInnerHtml(elements: HTMLElement[]) {
        elements.forEach((div, index) => {
            console.log(
                `   [${index}]: ${div.innerHTML.replace(/\u200b/g, "ZWSP")}`,
            );
        });
    }

    /**
     * Whether `element` is in `box`'s own text, rather than in a text box nested in it (the text box
     * of a cell of a table in `box`'s text, which has its own recordings, keys and editor).
     */
    public static belongsToBox(element: Element, box: Element): boolean {
        return element.closest(".bloom-editable") === box;
    }

    /**
     * The elements in `box`'s own text that match `selector`, in document order: like
     * `box.querySelectorAll(selector)`, but without the elements in a text box nested in `box` (the
     * text box of a cell of a table in `box`'s text, which has its own sentences, recordings and
     * groups), and without such nested text boxes themselves (see belongsToBox).
     */
    public static ownMatches<E extends Element = Element>(
        box: Element,
        selector: string,
    ): E[] {
        return Array.from(box.querySelectorAll<E>(selector)).filter((element) =>
            EditableDivUtils.belongsToBox(element, box),
        );
    }

    /**
     * Whether `element`, a child of a text box, is a part of its text that the box's editor cannot
     * edit (contenteditable="false"): an inline image, or a table in the text, whose cells are text
     * boxes of their own. Neither holds text of the box's own.
     */
    public static isUneditablePartOfText(element: Element): boolean {
        return element.getAttribute("contenteditable") === "false";
    }

    /**
     * The HTML of `editable`'s own text: its innerHTML without the children that its editor cannot
     * edit (isUneditablePartOfText).
     */
    public static htmlOfOwnText(editable: HTMLElement): string {
        if (!editable.querySelector(":scope > [contenteditable='false']"))
            return editable.innerHTML;
        // A shallow copy holding copies of the other children, so that the text is serialized as
        // innerHTML serializes it, without copying the uneditable parts.
        const copy = editable.cloneNode(false) as HTMLElement;
        editable.childNodes.forEach((child) => {
            if (
                child.nodeType === Node.ELEMENT_NODE &&
                EditableDivUtils.isUneditablePartOfText(child as Element)
            )
                return;
            copy.appendChild(child.cloneNode(true));
        });
        return copy.innerHTML;
    }

    public static isInHiddenLanguageBlock(elem: Element) {
        // Spans (and probably other inline elements?) can have display=inline even if they're inside a div that's display=none
        let elemToCheck: Element | null = elem;

        if (elem.tagName === "SPAN") {
            const parentEditable = elem.closest(".bloom-editable");

            // Really not wanting this scenario to happen, because we may get inaccurate results, but...
            // We ought to be able to continue on without anything terrible happening
            console.assert(
                !!parentEditable,
                "isVisible(): Unexpected span that is not inside a bloom-editable. span = " +
                    elem,
            );
            elemToCheck = parentEditable || elem;
        }
        // A text box inside another one (in a cell of a table in the outer box's text) is hidden
        // when its own language is hidden in its cell, or when the outermost box is hidden, which
        // may be more levels up than isInDisplayNone looks.
        let outermost = elemToCheck;
        let outer = outermost.parentElement?.closest(".bloom-editable");
        while (outer) {
            outermost = outer;
            outer = outer.parentElement?.closest(".bloom-editable");
        }
        // elemToCheck is typically a bloom-editable. Originally, this check was used to consider
        // which languages were hidden. But with drag-activity, there are cases where a containing
        // text-over-picture element is hidden. Checking a small number of ancestors is usually
        // enough, and less expensive than looking all the way up to the document.
        // (I think getComputedStyle is quite slow.)
        return (
            EditableDivUtils.isInDisplayNone(elemToCheck) ||
            (outermost !== elemToCheck &&
                EditableDivUtils.isInDisplayNone(outermost))
        );
    }

    public static isInDisplayNone(elem: Element, maxLevelsToCheck = 4) {
        let elemToCheck: Element | null = elem;

        for (let i = 0; i < maxLevelsToCheck; i++) {
            const style = window.getComputedStyle(elemToCheck);
            if (style.display === "none") {
                return true;
            }
            elemToCheck = elemToCheck.parentElement;
            if (!elemToCheck) {
                return false;
            }
        }
        return false;
    }
}
