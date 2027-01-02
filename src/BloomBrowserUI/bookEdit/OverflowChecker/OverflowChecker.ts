/// <reference path="../../typings/jquery/jquery.d.ts" />
/// <reference path="../StyleEditor/StyleEditor.ts" />
/// <reference path="../js/bloomQtipUtils.ts" />

import { MeasureText } from "../../utils/measureText";
import { theOneCanvasElementManager } from "../js/canvasElementManager/CanvasElementManager";
import { addScrollbarsToPage, cleanupNiceScroll } from "bloom-player";
import { isInDragActivity } from "../toolbox/games/GameInfo";
import $ from "jquery";
import {
    kCanvasElementClass,
    kCanvasElementSelector,
} from "../toolbox/canvas/canvasElementConstants";
import { pageScrollsInsteadOfOverflowing } from "../js/scrollingLayouts";
import { removeScrollOffset } from "../js/scrollOffset";
import { hasNiceScrollBar } from "../js/niceScrollCleanup";
import {
    kBoxSelector,
    refreshOverflowIndicatorsSoon,
} from "./overflowIndicators";

// What the content of a box needs, measured in an auto-height clone of it (CSS pixels).
interface IContentMeasurement {
    // The box's computed width when it was measured.
    width: string;
    // The computed height the box would have if its height were automatic.
    height: number;
    // How far the last block of text reaches below everything else in the box: negative when
    // something else (a picture docked below the text or floated beside it, a blank paragraph
    // after it) ends lower, Infinity when the box has no text block or nothing else.
    textReachBelowOthers: number;
}

interface qtipInterface extends JQuery {
    qtip(options: string): JQuery;
}

// The part of a CKEditor instance that ckEditorsStillLoading needs. (instanceReady is not on
// CKEditor's TypeScript type; toolbox.ts declares it the same way.)
interface ILoadingCkEditor {
    instanceReady?: boolean;
    on(event: "instanceReady", listener: () => void): void;
}

// The CKEditor instances on this page that have not finished loading their boxes. None when the
// page has no CKEditor, as in the off-screen pages of the page layout update.
// Enhance: waiting for CKEditor is roughly duplicated in toolbox.ts function
// doWhenCkEditorReadyCore and StyleEditor.ts function AttachToBox.
function ckEditorsStillLoading(): ILoadingCkEditor[] {
    const ckEditor = (
        window as { CKEDITOR?: { instances: Record<string, ILoadingCkEditor> } }
    ).CKEDITOR;
    if (!ckEditor) return [];
    return Object.values(ckEditor.instances).filter(
        (editor) => !editor.instanceReady,
    );
}

// The loading editors that already have a listener to rebuild the scroll bars once they are ready,
// so that each rebuild put off while they load does not add another.
const editorsBeingWaitedFor = new WeakSet<ILoadingCkEditor>();

// logically a function of OverflowChecker, but it doesn't need any member variables, and with the
// way the old JQuery code here is messing with 'this', it's easier to just call it as an independent function
function getElementsThatCanOverflowOrNeedToBeResized(
    container: HTMLElement,
): HTMLElement[] {
    //NB: for some historical reason in March 2014 the calendar still uses textareas
    // (kBoxSelector in overflowIndicators.ts lists the same two kinds of box.)
    // I think .bloom-visibility-code-on is more reliable here than :visible;
    // possibly this is set up before everything has been computed to be visible?
    // Note: this can probably be done with querySelectorAll, but a simple substitution
    // doesn't work (not a valid selector).  I think the problem is that querySelectorAll
    // doesn't know how to handle the :visible selector. So sticking with JQuery for now.
    const queryElementsThatCanOverflow =
        ".bloom-editable.bloom-visibility-code-on, textarea:visible";
    const potentialResults = $(container)
        .find(queryElementsThatCanOverflow)
        .toArray() as HTMLElement[];
    const results: HTMLElement[] = potentialResults.filter((x: HTMLElement) => {
        // Ignore things in game targets, they are duplicates that don't need to show overflow
        if (x.closest("[data-target-of]")) {
            return false;
        }
        return true;
    });
    return results;
}

// BL-1260: a page with more boxes than this is not checked for overflow at all, and shows no marks.
const kMaxBoxesToCheck = 30;

// Whether the page was cleared because it had more than kMaxBoxesToCheck boxes, when it loaded or
// since, so that, once it is back under the limit, all of its boxes are checked again. One flag is
// enough: each page is loaded into a frame of its own (pageFrame.ts), so this module only ever
// sees one page.
let pageWasClearedForTheLimit = false;

// Remove every overflow mark from `container` and everything in it, and redraw the indicators to
// match: what a page over kMaxBoxesToCheck shows, since it is not checked.
function clearOverflowMarks(container: HTMLElement): void {
    pageWasClearedForTheLimit = true;
    const markClasses = [
        "overflow",
        "thisOverflowingParent",
        "childOverflowingThis",
        "Layout-Problem-Detected",
        "pageOverflows",
    ];
    const marked = [
        container,
        ...Array.from(
            container.querySelectorAll<HTMLElement>(
                markClasses.map((className) => "." + className).join(","),
            ),
        ),
    ].filter((element) =>
        markClasses.some((className) => element.classList.contains(className)),
    );
    // Every check of such a page ends here, so redraw the indicators only when a mark went.
    if (marked.length === 0) {
        return;
    }
    marked.forEach((element) => element.classList.remove(...markClasses));
    refreshOverflowIndicatorsSoon();
}

// The page-wide overflow check waiting to run for each margin box (see
// CheckPageAncestorOverflowSoon).
const pageChecksWaiting = new WeakMap<Element, ReturnType<typeof setTimeout>>();

// True while checkTheBoxTypedIn checks the box that a person typed or pasted in. Such a check
// does not postpone a rebuild of the page's scroll bars that is already waiting
// (fixScrollBarsSoon). A check that typing causes some other way, such as a table's check after
// a row grew, still postpones it.
let checkingTypedText = false;

// Checks a text box for overflow as it is typed or pasted in: every box of the page, including
// ones added or shown after it loaded (a new table row, a language shown in a table cell or a
// canvas text box), as one handler on the page's body (addTypingHandler).
function checkTheBoxTypedIn(e: Event): void {
    // Don't test for overflow on navigation keys.
    if (e instanceof KeyboardEvent && e.keyCode >= 33 && e.keyCode <= 40) {
        return;
    }
    // BL-2892 The box, not the paste target, which may be inside it (e.g. a <p>): tested for
    // overflow, that would overflow artificially. Only a box on the page: a dialog may hold a copy
    // of one (the Letter Drag prompt). Boxes in game targets are duplicates that don't need to
    // show overflow (as in getElementsThatCanOverflowOrNeedToBeResized).
    const editable =
        e.target instanceof Element
            ? e.target.closest<HTMLElement>(kBoxSelector)
            : null;
    if (
        !editable ||
        !editable.closest(".bloom-page") ||
        editable.closest("[data-target-of]")
    ) {
        return;
    }
    // Give the browser time to get the pasted text into the DOM first, before testing for overflow
    // GJM -- One place I read suggested that 0ms would work, it just needs to delay one 'cycle'.
    //        At first I was concerned that this might slow typing, but it doesn't seem to.
    setTimeout(() => {
        checkingTypedText = true;
        try {
            if (e.type === "paste") {
                // If we're pasting, show as much of the text as possible even it can't all be shown.
                // See BL-14632.
                OverflowChecker.AdjustSizeOrMarkOverflow(editable, false, true);
            } else {
                OverflowChecker.AdjustSizeOrMarkOverflow(editable);
            }
        } finally {
            checkingTypedText = false;
        }

        //REVIEW: why is this here, in the overflow detection?

        // This will make sure that any language tags on this div stay in position with editing.
        // Reposition all language tips, not just the tip for this item because sometimes the edit moves other controls.
        (<qtipInterface>(
            $(getElementsThatCanOverflowOrNeedToBeResized(document.body))
        )).qtip("reposition");
    }, 100); // 100 milliseconds
}

// Gives the page its typing handler. It listens as the event comes down to the box, so nothing
// that handles the key or paste at the box (CKEditor, say) can stop it from seeing it. Page setup
// calls this for every container it sets up; the browser adds the same listener to a document
// only once.
function addTypingHandler(doc: Document): void {
    doc.body.addEventListener("keyup", checkTheBoxTypedIn, true);
    doc.body.addEventListener("paste", checkTheBoxTypedIn, true);
}

export default class OverflowChecker {
    private;

    // When a div is overfull, these handlers will add the overflow class, which overflowIndicators.ts shows
    // But this function should just do some basic checks and ADD the HANDLERS!
    public AddOverflowHandlers(container: HTMLElement) {
        const $editablePageElements = $(
            getElementsThatCanOverflowOrNeedToBeResized(container),
        );

        addTypingHandler(container.ownerDocument);

        // The resize handlers check their boxes one at a time, which is the work that the limit
        // exists to save, so neither checks a page cleared for the limit (split-pane set-up resizes
        // as the page loads); such a page is checked whole once it is back under the limit.

        // Add another handler so that when the user resizes an origami pane, we check the overflow again
        $(container)
            .find(".split-pane-component-inner")
            .bind("_splitpaneparentresize", function () {
                if (pageWasClearedForTheLimit) {
                    return;
                }
                const $this = $(this);
                $(getElementsThatCanOverflowOrNeedToBeResized($this[0])).each(
                    function () {
                        OverflowChecker.AdjustSizeOrMarkOverflowSoon(this);
                    },
                );
            });

        // Add a handler to check overflow when button canvas elements are resized
        $(container).on("buttonCanvasElementResized", function () {
            if (pageWasClearedForTheLimit) {
                return;
            }
            $(getElementsThatCanOverflowOrNeedToBeResized(container)).each(
                function () {
                    OverflowChecker.AdjustSizeOrMarkOverflowSoon(this);
                },
            );
        });

        // Turn off any overflow indicators that might have been leftover from before
        $(container)
            .find(".overflow, .thisOverflowingParent, .childOverflowingThis")
            .each(function () {
                $(this).removeClass(
                    "overflow thisOverflowingParent childOverflowingThis",
                );
            });

        // Checking for overflow is time-consuming for complex pages, and doesn't HAVE to be done
        // before we display and allow editing. We set up a timeout for each one, which allows
        // other events to get in between, and also, if multiple sources request an overflow check
        // on the same element during startup, only one of them really happens. The delay is also
        // helpful in letting the page stabilize before we start resizing canvas text overlays.
        // BL-1260: a page with too many elements is not checked when it loads, and shows no marks.
        // Typing is still handled: it sizes the box typed in, and once the page is back under the
        // limit (a table row deleted) the first check covers the whole page; resizes are checked
        // only from then on (CheckPageAncestorOverflow keeps the limit for marks).
        if ($editablePageElements.length > kMaxBoxesToCheck) {
            // since we're not going to check it, remove any indications from
            // previous checking.
            clearOverflowMarks(container);
        } else if ($editablePageElements.length === 0) {
            // No box check will run, and on page setup only a box check would update the page's own
            // mark, so a page saved while a box (since deleted) overflowed would keep its mark
            // forever (BL-17375).
            $(container)
                .find(".bloom-page")
                .addBack(".bloom-page")
                .each((_, page) =>
                    OverflowChecker.UpdatePageOverflowMark(page),
                );
        } else {
            for (const editable of $editablePageElements.get()) {
                OverflowChecker.AdjustSizeOrMarkOverflowSoon(editable);
            }
        }
    }

    // Actual testable determination of Type I overflow or not
    // 'public' for testing (2 types of overflow are defined in AdjustSizeOrMarkOverflow below)
    public static IsOverflowingSelf(element: HTMLElement): boolean {
        const [overflowX, overflowY] =
            OverflowChecker.getSelfOverflowAmounts(element);
        return overflowX > 0 || overflowY > 0;
    }
    public static getSelfOverflowAmounts(
        element: HTMLElement,
    ): [number, number] {
        const measured = this.batch?.selfOverflowAmounts.get(element);
        if (measured) {
            return measured;
        }
        // Ignore Topic divs as they are chosen from a list
        if (
            element.hasAttribute("data-book") &&
            element.getAttribute("data-book") == "topic"
        ) {
            return [0, 0];
        }

        if (
            $(element).css("display") === "none" ||
            $(element).css("display") === "inline"
        )
            return [0, 0]; //display:inline always returns zero width, so there's no way to know if it's overflowing

        if (element instanceof HTMLTextAreaElement) {
            // The calendar still uses textareas. A textarea has no line boxes to measure, so we
            // compare its whole-pixel scrollHeight and clientHeight.
            return [
                element.scrollWidth - element.clientWidth,
                element.scrollHeight - element.clientHeight,
            ];
        }

        // I'm going to leave this comment and variable as a reminder that at one point we had to fudge things a
        // little to make it look right. This might be because we weren't correctly preventing flex grow and shrink
        // before measuring the content height.
        // At present we don't seem to need a fudge factor to get an accurate indication of overflow or to make
        // a good decision about whether to grow the box.
        // Original comment:
        //In the Picture Dictionary template, all words have a scrollHeight that is 3 greater than the client height.
        //In the Headers of the Term Intro of the SHRP C1 P3 Pupil's book, scrollHeight = clientHeight + 6!!! Sigh.
        // the focussedBorderFudgeFactor takes care of 2 pixels, this adds one more.
        const shortBoxFudgeFactor = 0;

        // The content's height is the height the box would have if its height were automatic,
        // which ends with the lower of the last line box and everything else in the box. What
        // is drawn on the last line ends `descentBelowLineBox` below that line box: how far the
        // lowest descender is drawn below the baseline (actualDescent) less how far the line box
        // reaches below it (layoutDescent). So the content needs whichever ends lower, the
        // other content or the last line's ink. A line box with room to spare can then end below
        // the box without reporting overflow, as with the front cover title (BL-6338), and
        // descenders drawn below the box are reported even when the line boxes fit.
        // The heights are unrounded computed heights. Don't use clientHeight or scrollHeight:
        // they are whole pixels, and scrollHeight includes the font's own descent, which at
        // fractional display scaling the browser rounds to whole device pixels. Comparing them
        // reports overflow in a box that fits its text exactly (BL-17118).
        const content = this.contentMeasurement(element);
        const measurements = this.descentMeasurementsOf(element);
        // console.log(
        //     "actual descent: " +
        //         measurements.actualDescent +
        //         " layout descent: " +
        //         measurements.layoutDescent
        // );
        const descentBelowLineBox =
            measurements.actualDescent - measurements.layoutDescent;
        // inkCorrection moves the bottom of the content from where layout puts it (the last line
        // box, as line-height and the font's metrics size it) to where pixels are actually painted.
        // It is positive when descenders or marks below letters hang below the last line box
        // (tight line spacing), and negative when the line box leaves empty room below the
        // lowest ink (generous line spacing), which gives that room back. When other content
        // ends below the last line box (a picture, a blank paragraph), the content's height
        // already ends there, so the ink counts only as far as it reaches past that content.
        // In symbols, with line = bottom of the last line box, others = bottom of everything
        // else, and reach = line - others:
        //   inkCorrection = max(others, line + descentBelowLineBox) - max(others, line)
        const reach = content.textReachBelowOthers;
        const inkCorrection =
            Math.max(descentBelowLineBox, -reach) + Math.min(reach, 0);

        const boxHeight = parseFloat(window.getComputedStyle(element).height);
        const overflowY =
            content.height + inkCorrection - (boxHeight + shortBoxFudgeFactor);
        // console.log(
        //     "overflowY: " +
        //         overflowY +
        //         " content height: " +
        //         content.height +
        //         " inkCorrection: " +
        //         inkCorrection +
        //         " boxHeight: " +
        //         boxHeight +
        //         " shortBoxFudgeFactor: " +
        //         shortBoxFudgeFactor
        // );
        // As far as we can tell, horizontal overflow can't actually happen in a Bloom text box:
        // basePage-sharedRules.less gives visible bloom-editables overflow-wrap: anywhere, so text
        // wraps, even in the middle of a long word, rather than running out sideways (BL-12330,
        // BL-14920). That is also why no test in OverflowChecker.browser.spec.ts covers it.
        const overflowX = element.scrollWidth - element.clientWidth;

        return [overflowX, overflowY];
    }

    // What AdjustSizeOrMarkOverflowOfAll has measured so far, while it runs; undefined at other
    // times, when descentMeasurementsOf also neither remembers nor reuses measurements.
    // - contentMeasurements: the content it measured together, with the width each element
    //   had when it was measured. contentMeasurement uses one only while the element still has
    //   that width, since the layout of wrapped text depends on nothing else.
    // - selfOverflowAmounts: the self overflow amounts of the elements it checks, read before it
    //   marks any of them. A mark written between two reads makes the second read lay out the
    //   page again, and the marks do not change the size of any box.
    private static batch:
        | {
              contentMeasurements: Map<HTMLElement, IContentMeasurement>;
              selfOverflowAmounts: Map<HTMLElement, [number, number]>;
          }
        | undefined;

    // Descent measurements that AdjustSizeOrMarkOverflowOfAll has made, keyed by their
    // DescentMeasurementInputs, which are everything a measurement depends on. Kept from one call to the next: during a row drag every frame measures the same text at
    // the same width, and a measurement lays out the page twice and paints the text on a canvas.
    private static rememberedDescentMeasurements = new Map<
        string,
        ReturnType<typeof MeasureText.getDescentMeasurements>
    >();

    // MeasureText.getDescentMeasurementsOfBox(element), reusing an earlier measurement of the same
    // text, font and width while AdjustSizeOrMarkOverflowOfAll runs.
    private static descentMeasurementsOf(element: HTMLElement) {
        if (!this.batch) {
            return MeasureText.getDescentMeasurementsOfBox(element);
        }
        const inputs = MeasureText.getDescentMeasurementInputsOfBox(element);
        const key = JSON.stringify(inputs);
        const remembered = this.rememberedDescentMeasurements.get(key);
        if (remembered) {
            return remembered;
        }
        const measurements = MeasureText.getDescentMeasurements(inputs);
        // A font that is still loading is measured as its fallback, which must not be reused
        // once the real font arrives.
        if (document.fonts.status === "loaded") {
            // Text is typed and widths are dragged through, so the keys keep changing; this
            // only needs to hold the current page's.
            if (this.rememberedDescentMeasurements.size > 1000) {
                this.rememberedDescentMeasurements.clear();
            }
            this.rememberedDescentMeasurements.set(key, measurements);
        }
        return measurements;
    }

    // What the content of `element` needs.
    private static contentMeasurement(
        element: HTMLElement,
    ): IContentMeasurement {
        if (element.childNodes.length === 0) {
            return { width: "", height: 0, textReachBelowOthers: Infinity };
        }
        const measured = this.batch?.contentMeasurements.get(element);
        if (
            measured &&
            measured.width === window.getComputedStyle(element).width
        ) {
            return measured;
        }
        return this.measureContentTogether([element]).get(element)!;
    }

    // Measure the content of every element in `elements` with one layout of the page, by putting
    // all their clones in the page before reading any of them. Measuring them one at a time costs
    // a layout each, because each clone that goes in changes the page.
    private static measureContentTogether(
        elements: HTMLElement[],
    ): Map<HTMLElement, IContentMeasurement> {
        const result = new Map<HTMLElement, IContentMeasurement>();
        const measurable = elements.filter(
            (element) => element.childNodes.length > 0,
        );
        const widths = measurable.map(
            (element) => window.getComputedStyle(element).width,
        );
        const clones = measurable.map((element, i) =>
            this.makeMeasuringClone(element, widths[i]),
        );
        clones.forEach((clone, i) =>
            measurable[i].parentElement!.appendChild(clone),
        );
        try {
            clones.forEach((clone, i) =>
                result.set(measurable[i], {
                    width: widths[i],
                    // The clone's height is automatic, so its height is its content's.
                    height: parseFloat(window.getComputedStyle(clone).height),
                    textReachBelowOthers: OverflowChecker.textReachBelowOthers(
                        Array.from(clone.children) as HTMLElement[],
                    ),
                }),
            );
        } finally {
            clones.forEach((clone) => clone.remove());
        }
        return result;
    }

    // How far the last of `children` (a box's child elements, laid out) that is a block of text
    // reaches below all the others, in CSS pixels. Text blocks are what BloomField's
    // kBlockElementSelector selects. This uses offsets (whole pixels) because a rotated canvas
    // element does not change them.
    private static textReachBelowOthers(children: HTMLElement[]): number {
        const textBlocks = children.filter((child) =>
            /^(P|H[1-6])$/.test(child.tagName),
        );
        // A blank paragraph after the text (where Enter was pressed) is content below the text;
        // with no text at all, the last block stands for it.
        const lastTextBlock =
            textBlocks.filter((block) => block.textContent!.trim()).pop() ??
            textBlocks.pop();
        if (!lastTextBlock) {
            return Infinity;
        }
        const bottom = (child: HTMLElement) =>
            child.offsetTop + child.offsetHeight;
        // Other content needs its bottom margin too: the box's automatic height includes it, as
        // with a floated picture that has a bottom margin.
        const otherBottom = (child: HTMLElement) =>
            bottom(child) +
            parseFloat(window.getComputedStyle(child).marginBottom);
        // With no other children, Math.max() is -Infinity and the reach Infinity.
        return (
            bottom(lastTextBlock) -
            Math.max(
                ...children
                    .filter((child) => child !== lastTextBlock)
                    .map(otherBottom),
            )
        );
    }

    // A hidden copy of `element`, ready to be put next to it in the page so that its content
    // can be measured. `width` is the element's computed width.
    private static makeMeasuringClone(
        element: HTMLElement,
        width: string,
    ): HTMLElement {
        // Use a temporary clone so we don't modify the actual element.
        // Otherwise, the text box can get scrolled back to the top when the user types. See BL-13942.
        const elementClone = element.cloneNode(true) as HTMLElement;
        elementClone.style.visibility = "hidden";
        // The clone is not scrolled, so it must not keep the original's scroll offset, which would
        // move its language label down and add to its height.
        removeScrollOffset(elementClone);
        elementClone.style.position = "absolute"; // prevent any inadvertent layout effects
        // position:absolute is not enough for accurate layout, we also need to make sure the width
        // of the cloned element is the same as the original.  This is because position:absolute
        // makes the clone's containing box include the area used by the parent's padding: see
        // https://stackoverflow.com/questions/17115344/absolute-positioning-ignoring-padding-of-parent.
        // See BL-14053. The computed width is unrounded: a clone even a fraction of a pixel
        // narrower might wrap its text onto another line.
        elementClone.style.width = width;
        // The clone's own height is what we measure, so it must be the height its content needs.
        // These must be important: canvas elements' boxes have an important min-height.
        elementClone.style.setProperty("height", "auto", "important");
        elementClone.style.setProperty("min-height", "0", "important");
        elementClone.style.setProperty("max-height", "none", "important");

        // First, we need to make sure that the size and position of the children are not affected
        // by flex grow or shrink. Currently, there is no reason to set these back because we are
        // operating on a temporary clone.

        // Note that there may be no children, even though there are childNodes. We can only set style
        // for elements, but we need to measure all the nodes (at least for one unit test).
        const children = Array.from(elementClone.children);
        children.forEach((e: HTMLElement) => {
            e.style.flexGrow = "0";
            e.style.flexShrink = "0";
        });
        // The element itself must not shrink, lest its height be inaccurate.
        elementClone.style.flexGrow = "0";
        elementClone.style.flexShrink = "0";
        return elementClone;
    }

    // Actual testable determination of Type II overflow or not
    // 'public' for testing (2 types of overflow are defined in AdjustSizeOrMarkOverflow below)
    // returns nearest ancestor that this element overflows
    public static overflowingAncestor(
        element: HTMLElement,
    ): HTMLElement | null {
        // Ignore Topic divs as they are chosen from a list
        if (
            element.hasAttribute("data-book") &&
            element.getAttribute("data-book") == "topic"
        ) {
            return null;
        }
        // We want to prevent an inner div from expanding past the borders set by any fixed containing element.
        const parents = $(element).parents();
        if (!parents) {
            return null;
        }
        // A zoom on the body affects offset but not outerHeight, which messes things up if we don't
        // account for it. It's better to correct offset so we don't need to also adjust the fudge factors.
        // Computing scale from the element can be a problem if it is a small element near the bottom
        // of the page, since rounding errors in the element's scale can have a considerable effect
        // when applied to its top. The biggest scaled div from which we can reliably compute the most
        // accurate scaling factor is the page div.  (This is inside both the div that handles page
        // zooming and the the div that does scaling for full bleed.)
        const scaledElt = document.getElementsByClassName(
            "bloom-page",
        )[0] as HTMLElement;
        const scaleY =
            scaledElt.getBoundingClientRect().height / scaledElt.offsetHeight;
        // Text in a table only has to fit its cell. The table's own box can be shorter than its
        // rows (a row made taller by dragging its boundary), and so can the canvas element the
        // table fills, so text that fits its cell is not overflowing just because the rows run
        // past those boxes. The boxes beyond them, up to the marginBox, still count, including
        // the cell of an outer table that holds a nested one.
        for (let i = 0; i < parents.length; i++) {
            // search ancestors starting with nearest
            const currentAncestor = $(parents[i]);
            const parentBottom =
                // this gives an offset of the border box, that is the outside of the border, relative to
                // the document. It's not the outside of the margin, which means, any margin on the TG
                // changes it. Apart from any border on the TG, offsets of children will be relative to this.
                (currentAncestor.offset()?.top ?? 0) / scaleY +
                // the false here makes it give a size without margins. We want the children to fit in
                // the content region of the parent, not overflow into its bottom margin. Also, if we
                // include margin, then any top margin on the TG will introduce a discrepancy since
                // it affects both parent and child offsets, and cancels out unless we include it here.
                // Note: pre-6.3 code used outerHeight(true) here, which includes margin. This was first
                // noticed as wrongly reporting overflow because of a place in bloom games where the TG
                // had a negative top margin. However, fixing it could cause a lot of new overflow
                // reports where there were previously false negatives, but the overflow wasn't noticeable.
                currentAncestor.outerHeight(false);
            const elemTop = ($(element).offset()?.top ?? 0) / scaleY;
            const elemBottom = elemTop + $(element).outerHeight(false);
            // console.log("Offset top: " + elemTop + " Outer Height: " + $(element).outerHeight(false));
            // If css has "overflow: visible;", scrollHeight is always 2 greater than clientHeight.
            // This is because of the thin grey border on a focused input box.
            // In fact, the focused grey border causes the same problem in detecting the bottom of a marginBox
            // so we'll apply the same 'fudge' factor to both comparisons.
            const focusedBorderFudgeFactor = 2;

            if (elemBottom > parentBottom + focusedBorderFudgeFactor) {
                return currentAncestor[0];
            }
            if (currentAncestor.hasClass("marginBox")) {
                break; // Don't check anything outside of marginBox
            }
            if (currentAncestor.hasClass("bloom-cell")) {
                i = parents.index(
                    OverflowChecker.outermostAncestorRowsMayRunPast(
                        currentAncestor[0],
                    ),
                );
            }
        }
        return null;
    }

    // The canvas element holding the table that holds `cell`, or the table itself when it is not
    // in one.
    private static outermostAncestorRowsMayRunPast(
        cell: HTMLElement,
    ): HTMLElement {
        const table = cell.closest<HTMLElement>(".bloom-table")!;
        const parent = table.parentElement!;
        return parent.classList.contains(kCanvasElementClass) ? parent : table;
    }

    // We want to check for overflow, but we can't afford the delay right now.
    // (checking all elements on a complex page can take several seconds, and this
    // is called on every mouse move when adjusting origami). We will wait a second.
    // If we're asked to check the same element again before that second is up, the check
    // already waiting covers the new request too, since it runs later than the request.
    // Don't restart the timer instead: a steady stream of requests (a long origami drag, or
    // window resize events arriving every 100 ms or so) would then postpone the check for as
    // long as the stream lasts.
    // A further benefit of this delay is that a single mouse movement could resize
    // several origami elements, and the loop over all of them used to be in the
    // handling of one mouse move. Now, each timeout will be its own event, and
    // hopefully other events can be processed in between if they occur.
    // Only the box's own check runs on its timer. The page-wide check measures every box in the
    // margin box, so running it for each box would make a page of n boxes force n * n layouts:
    // about 800 for a table of 28 text cells, which is over ten seconds of work. Instead, every
    // box whose timer comes due at the same time shares one page-wide check, which runs after
    // all of them (see CheckPageAncestorOverflowSoon).
    public static AdjustSizeOrMarkOverflowSoon(editable: HTMLElement) {
        if ((editable as any).overflowCheckTimeout) {
            return;
        }
        (editable as any).overflowCheckTimeout = setTimeout(() => {
            (editable as any).overflowCheckTimeout = undefined;
            this.CheckOnMinHeight(editable);
            OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);
            OverflowChecker.CheckPageAncestorOverflowSoon(editable);
        }, 1000);
    }

    // Run CheckPageAncestorOverflow for the margin box holding `editable` once the timers that
    // are already due have run. Each call replaces any check still waiting for the same margin
    // box, so a batch of boxes whose timers fire together gets one page-wide check, not one each.
    // The check finds the margin box from the box it is given, so any box in the margin box will
    // do; that matters when `editable` has been deleted but the rest of the margin box is still there.
    private static CheckPageAncestorOverflowSoon(editable: HTMLElement) {
        const marginBox = editable.closest(".marginBox");
        if (!marginBox) {
            // CheckPageAncestorOverflow looks only within a margin box, so it would do nothing.
            return;
        }
        const waiting = pageChecksWaiting.get(marginBox);
        if (waiting) {
            clearTimeout(waiting);
        }
        pageChecksWaiting.set(
            marginBox,
            setTimeout(() => {
                pageChecksWaiting.delete(marginBox);
                const box = editable.isConnected
                    ? editable
                    : marginBox.querySelector<HTMLElement>(".bloom-editable");
                if (box?.isConnected) {
                    OverflowChecker.CheckPageAncestorOverflow(box);
                }
            }, 0),
        );
    }

    // Checks for overflow on a bloom-page and adds/removes the proper class
    // N.B. This function is specifically designed to be called from within AddOverflowHandler()
    // but is also called from within StyleEditor (and therefore public)
    public static AdjustSizeOrMarkOverflow(
        editable: HTMLElement,
        doNotShrink?: boolean,
        growAsMuchAsPossible?: boolean,
    ) {
        // There are two types of overflow that we need to check.
        // 1-When we're called by a handler on an element, we need to check that that element
        // doesn't overflow internally (i.e. has too much stuff to fit in itself).
        // 2-We also need to check that this element and any OTHER elements on the page
        // haven't been pushed outside the margins
        // A page cleared for the limit and back under it is checked whole, as a table check would,
        // however it got back under.
        if (pageWasClearedForTheLimit) {
            const marginBox = editable.closest<HTMLElement>(".marginBox");
            if (
                marginBox &&
                getElementsThatCanOverflowOrNeedToBeResized(marginBox).length <=
                    kMaxBoxesToCheck
            ) {
                OverflowChecker.AdjustSizeOrMarkOverflowOfAll([editable]);
                // That checked this box as an ordinary check would; a paste checks it again.
                if (!doNotShrink && !growAsMuchAsPossible) {
                    return;
                }
            }
        }
        OverflowChecker.AdjustSizeAndMarkSelfOverflow(
            editable,
            doNotShrink,
            growAsMuchAsPossible,
        );
        OverflowChecker.CheckPageAncestorOverflow(editable);
    } // end AdjustSizeOrMarkOverflow

    // AdjustSizeOrMarkOverflow for every element of `editables`, which must all be on the same
    // page, quickly enough to do on every frame of a drag: the page-wide check runs once rather
    // than once per element, the content heights of everything both checks look at are measured
    // together, with one layout of the page instead of one per element, and descent measurements
    // are reused (see descentMeasurementsOf). Every element is measured before any is marked, so
    // that marking one does not make the next measurement lay out the page again. For a
    // table of 34 text boxes this takes about 40 ms on a fast computer, and about 150 ms with its
    // processor slowed to a quarter of its speed.
    public static AdjustSizeOrMarkOverflowOfAll(editables: HTMLElement[]) {
        if (editables.length === 0) return;
        const marginBox = editables[0].closest<HTMLElement>(".marginBox");
        const pageElements = marginBox
            ? getElementsThatCanOverflowOrNeedToBeResized(marginBox)
            : [];
        const editablesAndPage = Array.from(
            new Set([...editables, ...pageElements]),
        );
        // On a page over the limit, CheckPageAncestorOverflow reads none of the rest of the page:
        // it clears the page's marks.
        const overTheLimit = pageElements.length > kMaxBoxesToCheck;
        // A page back under the limit (a row deleted) has had every mark cleared, so all its
        // boxes are checked this once, not only the ones asked for.
        const checkWholePage = pageWasClearedForTheLimit && !overTheLimit;
        if (checkWholePage) {
            pageWasClearedForTheLimit = false;
        }
        const toCheck = checkWholePage ? editablesAndPage : editables;
        // AdjustSizeAndMarkSelfOverflow changes the padding of a bloom-padForOverflow box
        // before it measures it, so a height measured beforehand would be out of date.
        // getSelfOverflowAmounts measures a textarea without a clone.
        const measurable = (overTheLimit ? editables : editablesAndPage).filter(
            (element) =>
                !element.classList.contains("bloom-padForOverflow") &&
                !(element instanceof HTMLTextAreaElement),
        );
        const batch: NonNullable<typeof OverflowChecker.batch> = {
            contentMeasurements:
                OverflowChecker.measureContentTogether(measurable),
            selfOverflowAmounts: new Map<HTMLElement, [number, number]>(),
        };
        OverflowChecker.batch = batch;
        try {
            // The rest of the page is read by CheckPageAncestorOverflow, before it marks anything.
            toCheck.forEach((editable) =>
                batch.selfOverflowAmounts.set(
                    editable,
                    OverflowChecker.getSelfOverflowAmounts(editable),
                ),
            );
            toCheck.forEach((editable) =>
                OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable),
            );
            OverflowChecker.CheckPageAncestorOverflow(toCheck[0]);
        } finally {
            OverflowChecker.batch = undefined;
        }
    }

    // Whether a bloom-padForOverflow box should measure its descenders and store the resulting
    // padding-bottom in its style attribute.
    // The book title is one data-book field shown on several xmatter pages (the front cover, the
    // title page, sometimes more), and Bloom keeps the style attribute of all its copies in sync.
    // In particular, the style attribute is used to store the padding-bottom that we compute here
    // to prevent descenders from extending outside their box. So each time we save a page with
    // a book-title, the padding-bottom on that page gets copied to all the other places that
    // use the same combination of data-book and lang attributes, just like the title text.
    // For example, if we edited the title page last, and had updated the padding to be ideal for
    // the title there, the front cover would get the title page's padding. It would get corrected
    // the next time we edit the front cover, but a publication made in the meantime would have
    // things subtly the wrong size and position. (Claude thought there might even be a situation
    // where the front cover descenders could be cut off, but I haven't been able to reproduce that.)
    // We could not find any acceptably simple way to prevent padding migrating like this,
    // given that content in xmatter pages is only preserved through the data-div,
    // so we decided to kluge it by only allowing the padding to be adjusted by this code on the
    // front cover. The other copies of the book title will inherit the front cover's padding.
    // We may come up with a better approach in a later version.
    // Other padded fields are measured wherever they are. None of them are currently likely to
    // be in more than one place with a different style in each.
    public static shouldMeasurePaddingForOverflow(
        editable: HTMLElement,
    ): boolean {
        if (editable.getAttribute("data-book") !== "bookTitle") {
            return true;
        }
        const page = editable.closest(".bloom-page");
        return !!page && page.classList.contains("outsideFrontCover");
    }

    // Type 1 overflow handling: checks/resizes the element's containing canvas element and
    // marks whether the element overflows its own box. This is the per-element part of
    // overflow handling and can be called in a loop over multiple elements before calling
    // CheckPageAncestorOverflow once at the end.
    public static AdjustSizeAndMarkSelfOverflow(
        editable: HTMLElement,
        doNotShrink?: boolean,
        growAsMuchAsPossible?: boolean,
    ) {
        const $editable = $(editable);

        // We used to remove the "overflow" class unconditionally, then add it back if needed.
        // But in 6.0, that started causing the box to scroll back to the top sometimes. See BL-13942.
        // Now we leave it in place until we determine if it should be there.
        // $box.removeClass("overflow");

        $editable.removeClass("thisOverflowingParent");
        $editable.parents().removeClass("childOverflowingThis");

        const preventOverflowY = editable.classList.contains(
            "bloom-padForOverflow",
        );

        if (
            preventOverflowY &&
            OverflowChecker.shouldMeasurePaddingForOverflow(editable)
        ) {
            const oldPadding = editable.style.paddingBottom;
            editable.style.paddingBottom = "0";
            const measurements =
                MeasureText.getDescentMeasurementsOfBox(editable);
            const excessDescent =
                measurements.actualDescent - measurements.layoutDescent;
            if (excessDescent > 0) {
                editable.style.paddingBottom =
                    "" + Math.ceil(excessDescent) + "px";
            }
            // The box has a new height, so a picture that shares the page's height with it (the front
            // cover's, below the title) has more or less room than it was fitted to. While canvas
            // element editing is suspended, the bloom-canvas may not have its usual size; resuming
            // refits the pictures.
            if (
                editable.style.paddingBottom !== oldPadding &&
                theOneCanvasElementManager.isCanvasElementEditingOn
            ) {
                theOneCanvasElementManager.adjustAfterContainerResize();
            }
        }

        // ENHANCE: The overflow detection doesn't work right immediately if you add one line too much (such that it overflows),
        //          then backspace to remove the newly added line. It still indicates overflow (because it was was scrolled down, I guess).
        //          However, if you press the up arrow long enough until you get it to scroll back up, it will reset to Not Overflowing.
        //          Reloading the page will also clear it.
        const overflowAmounts =
            OverflowChecker.getSelfOverflowAmounts(editable);
        const overflowX = overflowAmounts[0];
        let overflowY = overflowAmounts[1];
        // During AdjustSizeOrMarkOverflowOfAll, the canvas element whose height decides whether
        // the overflow amounts that the batch read beforehand for the boxes in it still hold.
        const canvasElement = OverflowChecker.batch
            ? editable.closest<HTMLElement>(kCanvasElementSelector)
            : undefined;
        const canvasElementHeight = canvasElement?.style.height;
        overflowY =
            theOneCanvasElementManager.adjustSizeOfContainingCanvasElementToMatchContent(
                editable,
                overflowY,
                doNotShrink,
                growAsMuchAsPossible,
            );
        if (
            canvasElement &&
            canvasElement.style.height !== canvasElementHeight
        ) {
            // Every box in the canvas element may have a new size (the boxes of its other
            // languages share its height), so what was read before no longer holds for any of them.
            const amounts = OverflowChecker.batch!.selfOverflowAmounts;
            Array.from(amounts.keys())
                .filter((box) => canvasElement.contains(box))
                .forEach((box) => amounts.delete(box));
        }
        OverflowChecker.fixScrollBarsIfNeeded(editable, overflowX, overflowY);
        if (preventOverflowY) {
            // The usual fairly crude calculation may indicate it's overflowing, but
            // above we did a much more precise calculation and gave it just enough padding
            // to prevent it (if necessary).
            // It's likely that the calls above to getSelfOverflowAmounts and adjustSizeOfContainingCanvasElementToMatchContent
            // are redundant in this case. The latter only applies to canvas element boxes, which are unlikely
            // to be bloom-padForOverflow. However, I can't guarantee that a bloom-padForOverflow box
            // can't overflow horizontally. It seemed safest to leave the existing code alone and just
            // prevent the spurious overflow markup.
            overflowY = 0;
        }

        if (isInDragActivity(editable)) {
            // We decided that overflow was just causing too many problems as we tried to wrap
            // up drag activities. So for now, we are just turning off overflow reporting completely
            // in drag activities. See BL-14783.
            // Actually, we would love to just turn off overflow checking completely, but at this
            // point, it is integrated with the code which resizes the canvas element.
            // That's also why we can't just filter out these elements in getElementsThatCanOverflowOrNeedToBeResized.
            overflowY = 0;
        }

        if (overflowY > 0 || overflowX > 0) {
            $editable.addClass("overflow");
        } else {
            $editable.removeClass("overflow");
        }
        refreshOverflowIndicatorsSoon();
    }

    // Type 2 overflow handling: scans all editable elements on the page (within the same
    // marginBox as `editable`) and marks any that overflow past their ancestor containers.
    // This is the page-level part of overflow handling. When processing multiple elements
    // (e.g. in a style-change loop) call AdjustSizeAndMarkSelfOverflow for each element
    // first, then call this once at the end.
    public static CheckPageAncestorOverflow(editable: HTMLElement) {
        if (isInDragActivity(editable)) {
            // We decided that overflow was just causing too many problems as we tried to wrap
            // up drag activities. So for now, we are just turning off overflow reporting completely
            // in drag activities. See BL-14783.
            return;
        }

        const $editable = $(editable);
        const container = $editable.closest(".marginBox");
        const quizPage = $(container).closest(".simple-comprehension-quiz");
        const editablePageElements = $(
            getElementsThatCanOverflowOrNeedToBeResized(container.get(0)),
        );
        // BL-1260: a page over the limit shows no marks. Every check that can mark a box ends
        // with this one (typing, a pane or button resize, the format dialog, a table), so this is
        // where the limit is kept, for a page that grew past it while open as for one that loaded
        // over it; the checks before it still size their boxes and update their scroll bars.
        if (editablePageElements.length > kMaxBoxesToCheck) {
            clearOverflowMarks(container.closest(".bloom-page").get(0)!);
            return;
        }

        // Type 2 Overflow - We'll check ALL of these for overflow past any ancestor.
        // Every element is measured before any is marked: a mark written between two
        // measurements makes the second one lay out the page again.
        const measurements = editablePageElements.get().map((element) => {
            const ancestor = OverflowChecker.overflowingAncestor(element);
            return {
                overflowingAncestor: ancestor,
                overflowingSelf:
                    ancestor === null &&
                    OverflowChecker.IsOverflowingSelf(element),
            };
        });
        editablePageElements.each(function (index) {
            const $this = $(this);
            const { overflowingAncestor, overflowingSelf } =
                measurements[index];
            if (overflowingAncestor == null) {
                if (!overflowingSelf) {
                    $this.removeClass("overflow"); // might be a remnant from earlier overflow
                    $this.removeClass("thisOverflowingParent");
                }
            } else {
                // BL-1261: don't want the typed-in box to be marked overflow just because it made another box
                // go past the margins
                // $box.addClass('overflow'); // probably typing in the focused element caused this
                if (quizPage.length) {
                    // We want to ignore overflow on quiz pages.  See https://issues.bloomlibrary.org/youtrack/issue/BL-9952.
                    return;
                }
                $this.addClass("thisOverflowingParent"); // but it's this one that is actually overflowing
                overflowingAncestor.classList.add("childOverflowingThis");
            }
        });
        OverflowChecker.UpdatePageOverflowMark(
            container.closest(".bloom-page").get(0)!,
        );
    }

    // Brings the page's own overflow mark ('pageOverflows', which the page's thumbnail shows) into
    // line with the marks on its boxes, without measuring anything. A box check calls it once it
    // has marked the boxes. It is also called when no box check will run: after a box is taken off
    // the page (a canvas element deleted), or when the page has no box left at all (BL-17375).
    // Taking a box away cannot make another box overflow, so the marks on the boxes left still
    // hold.
    public static UpdatePageOverflowMark(page: HTMLElement) {
        OverflowChecker.UpdatePageOverflow($(page));
        refreshOverflowIndicatorsSoon();
    }

    // For each box, how far its text ran past it, across and down, when the last rebuild of the
    // scroll bars ran. These are measured, not read from the box's "overflow" class, because
    // bloom-padForOverflow boxes and boxes in drag activities never get that class even when
    // their text does not fit. A rebuild runs on the layout of the last check that asked for it
    // or found it waiting, so that check records these.
    private static seenByLastRebuild = new WeakMap<
        HTMLElement,
        { overflowX: number; overflowY: number }
    >();

    // True if a box whose text the last rebuild found overflowing (or not) now fits it (or not).
    private static startsOrStopsFitting(
        last: { overflowX: number; overflowY: number },
        overflows: boolean,
    ): boolean {
        return (last.overflowX > 0 || last.overflowY > 0) !== overflows;
    }

    // True for a box in a canvas element that niceScroll has given no scroll bar: addScrollbarsToPage
    // may have left it out because its text overflowed by too little (see fixScrollBarsIfNeeded).
    // This asks niceScroll rather than looking for the scrolling-bubble class, which
    // addScrollbarsToPage gives only to the boxes that it treats as bubbles.
    private static mayLackScrollBar(editable: HTMLElement): boolean {
        return (
            !hasNiceScrollBar(editable) &&
            !!editable.closest(kCanvasElementSelector)
        );
    }

    // addScrollbarsToPage gives a scroll bar to each box whose text does not fit it, so the
    // page's scroll bars need rebuilding only when a box's text starts or stops fitting; a scroll
    // bar resizes itself as the text in its box grows or shrinks. Rebuilding the scroll bars of a
    // page with a big table takes seconds on a slow computer, so a check that changes nothing
    // only postpones a rebuild that is already waiting, which then runs once a drag pauses
    // (fixScrollBarsSoon).
    //
    // A box inside a canvas element is the exception: addScrollbarsToPage gives it no scroll bar
    // while its text runs past it by less than about a third of a line, since a bubble sized by
    // hand to its text often measures a little short of it. This holds for a speech bubble and
    // for a cell of a table that is a canvas element alike. Such a box can start to overflow by
    // that little and get no scroll bar, so while it overflows without one, a check that finds
    // its text running further past it than at the last rebuild asks for another (BL-17233),
    // whether more text, a line break or a smaller box (a resized bubble, a dragged table row)
    // pushed it there.
    private static fixScrollBarsIfNeeded(
        editable: HTMLElement,
        overflowX: number,
        overflowY: number,
    ) {
        const overflows = overflowX > 0 || overflowY > 0;
        const last = OverflowChecker.seenByLastRebuild.get(editable);
        const rebuild =
            !last ||
            OverflowChecker.startsOrStopsFitting(last, overflows) ||
            !!OverflowChecker.fixScrollBarsTimeout ||
            (overflows &&
                (overflowX > last.overflowX || overflowY > last.overflowY) &&
                OverflowChecker.mayLackScrollBar(editable));
        if (!rebuild) {
            return;
        }
        OverflowChecker.seenByLastRebuild.set(editable, {
            overflowX,
            overflowY,
        });
        const page = editable.closest(".bloom-page");
        if (page) {
            OverflowChecker.fixScrollBarsSoon(page);
        }
    }

    // Fix the NiceScroll scrollbars after a short delay to prevent flickering
    // as the mouse drags the size of the element.
    private static fixScrollBarsTimeout = 0;
    private static fixScrollBarsSoon(page: Element) {
        // A check of typed or pasted text leaves a waiting rebuild alone: a person who goes on
        // typing once their text no longer fits expects the scroll bar then, not once they stop
        // (BL-17233).
        if (this.fixScrollBarsTimeout && checkingTypedText) {
            return;
        }
        clearTimeout(this.fixScrollBarsTimeout);
        // We want to clean up niceScroll so the scroll bars are not left behind, but we get
        // flicker if we do it continuously. Any other check postpones a waiting rebuild, so this
        // is hopefully a long enough delay so it just happens after the user stops dragging.
        this.fixScrollBarsTimeout = window.setTimeout(() => {
            this.fixScrollBarsTimeout = 0;
            // When CKEditor finishes loading a box, it writes its copy of the content back into
            // the box, which replaces the box's paragraphs. addScrollbarsToPage watches a box's
            // first and last paragraphs to see whether they fit, and gives up on the whole page if
            // one of them has left the page before it reports. So a rebuild that starts while an
            // editor is still loading can leave every box without its scroll bar. Rebuild once the
            // editors are ready instead.
            const loading = ckEditorsStillLoading();
            if (loading.length > 0) {
                loading
                    .filter((editor) => !editorsBeingWaitedFor.has(editor))
                    .forEach((editor) => {
                        editorsBeingWaitedFor.add(editor);
                        editor.on("instanceReady", () =>
                            OverflowChecker.fixScrollBarsSoon(page),
                        );
                    });
                return;
            }
            cleanupNiceScroll();
            addScrollbarsToPage(page);
        }, 200);
    }

    private static GetScrollInsteadOfOverflow(page: HTMLElement): boolean {
        return pageScrollsInsteadOfOverflowing(page);
    }
    // Make sure there are no boxes with class 'overflow' or 'thisOverflowingParent' on the page before removing
    // the page-level overflow marker 'pageOverflows', or add it if there are.
    private static UpdatePageOverflow(page: JQuery) {
        // TODO: Investigate BL-6686. It seems that it takes more clicks to propagate the pageOverflows class onto a FrontCover page than a normal page??? Repro in both 4.4 and 4.5
        const $page = $(page);
        if (
            !$page.find(".overflow").length &&
            !$page.find(".thisOverflowingParent").length
        )
            $page.removeClass("pageOverflows");
        else $page.addClass("pageOverflows");

        // BL-11949: books with device layouts can ignore overflows because we'll show a scrollbar.
        // GetScrollInsteadOfOverflow needs the DOM element; our caller passes a jQuery
        // object, so unwrap it. $page can be empty here because this runs on a deferred
        // (1s) timer — by the time it fires, the element may have been detached (page
        // switched or deleted), leaving no .bloom-page ancestor. That's a valid "nothing
        // to do" case the rest of this module already no-ops on, so guard rather than
        // crash. See BL-16503.
        if ($page[0] && this.GetScrollInsteadOfOverflow($page[0])) {
            $page.removeClass("pageOverflows");
            // note, we don't yet remove the bubble that says there is too much text. This code is already spaghetti enough, I didn't want to pay that price at this time. --JH
        }
    }

    // Checks a couple of situations where we might need to modify min-height
    // If necessary, this will do the modification
    private static CheckOnMinHeight(box) {
        const $box = $(box);
        const overflowy = $box.css("overflow-y");
        if (overflowy == "hidden") {
            // On custom pages we hide overflow in the y direction. This sometimes shows a scroll bar.
            // It can show prematurely when there is only one line of text unless we force min-height
            // to be exactly line-height. I don't know why. See BL-1034 premature scroll bars
            // (Note: although line-height can have other units than min-height, the css function
            // (at least in FF) always returns px, so we can just copy it).
            $box.css("min-height", $box.css("line-height"));
        } else {
            // We want a min-height that is at least enough to display one line; otherwise we
            // get confusing overflow indications when just a single character is typed.
            // This problem can now be caused not just by template designers, but by end users
            // setting line-spacing or font-size bigger than the template designer expected.
            // So rather than making an ugly warning we just make sure every box is big enough to
            // show at least one line of text.
            // Note: we must use floats here; it's easy to get a situation where lineHeight works out
            // to say 50.05px, if we then set lineHeight to 50, the div's scrollHeight is 51 and
            // it's clientHeight (from min-height) is 50, and it is considered overflowing.
            // (There's a fudgeFactor in the overflow code that might prevent this, but using
            // floats seems safer.)
            // First get rid of any min-height fudge added locally in the past; if we don't do
            // this we can never reduce min-height even if the user reduces line-spacing or font size.
            // Enhance: the previous behavior of displaying a warning might be more useful for
            // template designers.
            // Enhance: it would be nice to redo this and overflow marking when the user changes
            // box format.
            $box.css("min-height", "");
            const lineHeight = parseFloat($box.css("line-height"));
            const minHeight = parseFloat($box.css("min-height"));
            // We do this comparison so that if the template designer has set a larger min-height,
            // we don't mess with it.
            if (minHeight < lineHeight) {
                $box.css("min-height", lineHeight + 0.01);
            }
        }
        // Remove any left-over warning about min-height is less than lineHeight (from earlier version of Bloom)
        $box.removeClass("Layout-Problem-Detected");
    } // end CheckOnMinHeight
} // end class OverflowChecker
