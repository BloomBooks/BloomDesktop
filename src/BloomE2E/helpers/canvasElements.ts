// Put things on a canvas page and drive the selected one: the Canvas tool's palette, the selection
// itself, and the little toolbar and menu that appear over whatever is selected.
//
// A canvas element is Bloom's name for one movable, resizable thing on a canvas page: a picture, a
// text block, a speech bubble, a video. Everything here goes through the real UI, because the
// gestures ARE the subject: an element only exists because someone dragged its icon out of the
// palette, and what can be done to it is only what its toolbar and menu offer.
//
// The canvas suite (tests/canvas) has helpers of its own in helpers/canvasSuite/, which drive the
// same UI. Two differences worth knowing if you compare them: that suite reaches into the page
// bundle's e2e hooks for several operations, which these helpers do not, and it retries drags up to
// three times, which these do not either (a drag that needs three attempts is a product problem,
// and retries: 0 is the point of BloomE2E).

import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import {
    addPage,
    editablePageFrame,
    getCaretOffset,
    getContentPages,
    goToPage,
    waitForBloomToHaveTyping,
} from "./bookMaking";
import {
    bottom,
    describeRect,
    type IRect,
    kEdgeTolerance,
    right,
} from "./geometry";
import { chooseLinkTarget, type LinkTarget } from "./linkTargetChooser";
import { emptyTextBox, getTextBoxView } from "./overflowMarks";
import { getVisiblePartOfPageFrame } from "./pageView";
import { makeAllTextBold } from "./selectionToolbar";
import { realClick, realClickAt, waitForClickToSettle } from "./realClick";
import { waitForScrollBarOf } from "./textBoxScrollBars";
import {
    expandToolByHeader,
    getExpandedTool,
    showToolbox,
    toolboxFrame,
} from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/**
 * The palette items the Canvas tool offers, named by the canvas element type each one makes, which
 * is what the palette's test ids are built from. "none" is the plain Text Block: the type is
 * genuinely called that, because a text block is a canvas element with no special behaviour.
 */
export type PaletteItem =
    | "table"
    | "image"
    // The Game tool's GIF item, which makes an image element marked bloom-gif.
    | "gif"
    | "video"
    // The Game tool's drawer, which holds more things than fit in it.
    | "drawer"
    // The Game tool's rectangle item, in the Correct and Wrong tabs' palettes.
    | "rectangle"
    | "speech"
    | "caption"
    | "sound"
    | "none"
    // The buttons and the book grid in the Navigation section; see
    // openCanvasToolNavigationSection.
    | "navigation-image-button"
    | "navigation-image-with-label-button"
    | "navigation-label-button"
    | "book-link-grid";

/** Whether `item` is in the Canvas tool's Navigation section, which starts shut. */
function isInNavigationSection(item: PaletteItem): boolean {
    return item.startsWith("navigation-") || item === "book-link-grid";
}

/** The controls the Canvas tool shows once it is open. */
const CANVAS_TOOL_CONTROLS = "#canvasToolControls";
/**
 * The canvas that owns the Canvas tool; see canvas(). A Canvas page's canvas carries
 * data-tool-id="canvas"; a cover given a custom layout has instead one canvas of its own, straight
 * inside its margin box, without that attribute (convertXmatterPageToCustom in
 * customXmatterPage.tsx). A comic page (the Digital and Paper Comic Book templates) is made for
 * bubbles on its picture, so its picture's canvas is one too.
 */
const CANVAS_SELECTOR =
    '.bloom-canvas[data-tool-id="canvas"], .bloom-page.bloom-customLayout .marginBox > .bloom-canvas, .bloom-page.comic .bloom-canvas';

/** Where in the page frame the canvas element's floating toolbar and menu live. */
const TOOLBAR = "#canvas-element-context-controls";
const TOOLBAR_MENU_BUTTON = '[data-testid="canvas-context-menu-button"]';
/**
 * The menu the "..." button opens. It is kept mounted while shut, so everything here asks about
 * visibility rather than presence.
 */
const MENU = ".MuiMenu-list:visible";

/**
 * Open the Canvas tool, the way a person does on a Canvas page: by clicking the page's canvas.
 * Returns the toolbox frame once the tool's controls are showing.
 *
 * A new book's toolbox does not offer the Canvas tool, and this does not go and turn it on through
 * the toolbox's "More..." check boxes. It clicks the canvas instead, which is what Bloom itself
 * watches for: the canvas of a Canvas page carries data-tool-id="canvas", and a click on it, away
 * from any element already on it, has Bloom enable and show the Canvas tool (see
 * SetupClickToShowCanvasTool in CanvasElementManager.ts). So the page being edited must be a
 * Canvas page, such as one added with addPage(page, "Canvas"); anything else has no such canvas,
 * and this throws saying so.
 */
export async function openCanvasTool(page: Page): Promise<Frame> {
    await showToolbox(page);
    const toolbox = toolboxFrame(page);
    const controls = toolbox.locator(CANVAS_TOOL_CONTROLS).first();
    // From the header, not from the controls: a panel still collapsing after another tool was
    // expanded keeps its controls visible (see expandToolByHeader).
    if ((await getExpandedTool(page)) === "canvas") {
        await controls.waitFor({ state: "visible", timeout: slowed(30000) });
        return toolbox;
    }

    const canvasBlock = canvas(page);
    if ((await canvasBlock.count()) === 0)
        throw new Error(
            "The page being edited has no canvas that takes canvas elements, so there is " +
                "nothing to click to open the Canvas tool. Add a Canvas page, or give the cover " +
                "a custom layout, first.",
        );
    await canvasBlock.waitFor({ state: "visible", timeout: slowed(30000) });
    // A real click, aimed just inside the canvas's top-left corner so it lands on the canvas
    // itself and not on an element sitting on it, which would select that element instead.
    // Playwright's own click would refuse, because Bloom lays a drawing surface over the page.
    const box = await canvasBlock.boundingBox({ timeout: slowed(30000) });
    if (!box)
        throw new Error(
            "The canvas is visible but has no on-screen box, so there is nowhere to click.",
        );
    await realClickAt(page, box.x + 4, box.y + 4);
    await controls.waitFor({ state: "visible", timeout: slowed(30000) });
    return toolbox;
}

/**
 * The canvas of the page being edited: the area canvas elements sit on. This is the canvas that
 * owns the Canvas tool (a Canvas page's, a custom cover's or a comic page's; see CANVAS_SELECTOR);
 * a picture box on an ordinary page is also a bloom-canvas, but not one a person can drop palette
 * items on.
 */
export function canvas(page: Page): Locator {
    return editablePageFrame(page).locator(CANVAS_SELECTOR).first();
}

/** Every canvas element on the page being edited, in document order. */
export function canvasElements(page: Page): Locator {
    return editablePageFrame(page).locator(".bloom-canvas-element");
}

/** How many canvas elements the page being edited holds. */
export async function getCanvasElementCount(page: Page): Promise<number> {
    return canvasElements(page).count();
}

/** The nth canvas element on the page being edited, counting from 0 in document order. */
export function canvasElement(page: Page, index: number): Locator {
    return canvasElements(page).nth(index);
}

/**
 * The canvas element that is selected. Bloom marks it `data-bloom-active`; there is no class.
 * Throws when nothing is selected, which is nearly always a sign that a click landed elsewhere.
 */
export function activeCanvasElement(page: Page): Locator {
    return editablePageFrame(page)
        .locator('.bloom-canvas-element[data-bloom-active="true"]')
        .first();
}

/**
 * Raise the drag-and-drop events a person's drag from the palette to the canvas raises: dragstart
 * on the palette item, dragover and drop on the canvas, dragend back on the palette item. One
 * DataTransfer is shared by all four, as the browser does, because the product's handlers read
 * back what dragstart put in it.
 *
 * These are dispatched rather than driven with the real mouse, which is what a helper here would
 * normally do. A palette item is an HTML5 draggable, and pressing the real mouse on one hands the
 * drag to Windows, which runs it in a modal loop of its own: the renderer stops answering, and the
 * automation's next call never returns. It cost five minutes of a run when it happened, about one
 * run in ten. Playwright's own dragTo wedges the same way, because it too begins with a real
 * press. What this skips is the operating system's part of the drag; every line of Bloom's that a
 * real drag runs, this runs too (see ondragstart and ondragend in CanvasElementItem.tsx and
 * setDragAndDropHandlers in CanvasElementManager.ts). It is listed in AUTOMATION-DEBT.md.
 *
 * It runs in Bloom's shell document, because that is the only place both frames are in reach: the
 * palette lives in the toolbox frame and the canvas in the page frame, and one DataTransfer has to
 * pass between them.
 *
 * `from` names the tool whose palette the item comes from, by a selector for its controls in the
 * toolbox, and `onto` the canvas it is dropped on, by a selector in the page. They default to the
 * Canvas tool and a Canvas page's canvas; a game page has the Game tool's palette and canvas.
 *
 * `occurrence` picks among several items of the same kind that the palette shows, counting from 0:
 * the Game tool offers a picture both to drag in play and to stay in place.
 */
export async function dispatchPaletteDrag(
    page: Page,
    item: PaletteItem,
    at: { xFraction: number; yFraction: number },
    from: string = CANVAS_TOOL_CONTROLS,
    onto: string = CANVAS_SELECTOR,
    occurrence = 0,
): Promise<void> {
    const failure = await page.evaluate(
        (what) => {
            // The frames are not always children of this document (Bloom nests the Edit tab's
            // frames), so walk the tree by name rather than reading window.frames.
            const documentOfFrame = (
                name: string,
                from: Document = document,
            ): Document | undefined => {
                for (const iframe of Array.from(
                    from.querySelectorAll("iframe"),
                )) {
                    const inner = iframe.contentDocument;
                    if (!inner) continue;
                    if (iframe.name === name || iframe.id === name)
                        return inner;
                    const deeper = documentOfFrame(name, inner);
                    if (deeper) return deeper;
                }
                return undefined;
            };
            const toolboxDocument = documentOfFrame("toolbox");
            const pageDocument = documentOfFrame("page");
            if (!toolboxDocument || !pageDocument)
                return (
                    `Bloom is not showing both the toolbox and the page ` +
                    `(toolbox: ${!!toolboxDocument}, page: ${!!pageDocument}).`
                );
            // The Canvas and Game tools' panels carry palette items with the same test ids, and
            // the accordion keeps every tool's panel in the document, so take the item from the
            // tool named, and only one that is laid out (a hidden panel's items have no rects).
            const source = Array.from(
                toolboxDocument.querySelectorAll<HTMLElement>(
                    `${what.controls} [data-testid="palette-${what.item}"]`,
                ),
            ).filter((el) => el.getClientRects().length > 0)[what.occurrence];
            const target = pageDocument.querySelector<HTMLElement>(
                what.canvasSelector,
            );
            if (!source)
                return `The palette has no "${what.item}" item number ${what.occurrence + 1}.`;
            if (!target) return "The page has no canvas.";

            const transfer = new DataTransfer();
            const fire = (
                element: HTMLElement,
                type: string,
                clientX: number,
                clientY: number,
            ) => {
                const view = element.ownerDocument.defaultView;
                if (!view) throw new Error("A document with no window.");
                element.dispatchEvent(
                    new view.DragEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                        dataTransfer: transfer,
                        clientX,
                        clientY,
                    }),
                );
            };

            const sourceRect = source.getBoundingClientRect();
            fire(
                source,
                "dragstart",
                sourceRect.left + sourceRect.width / 2,
                sourceRect.top + sourceRect.height / 2,
            );
            // The drop point, in the page frame's own coordinates, which is what the product's
            // handlers work in (CanvasElementFactories.addCanvasElement calls
            // document.elementsFromPoint with them).
            // The drop point must be on screen: elementsFromPoint finds nothing at a point outside
            // the viewport, so a drop there adds nothing and raises no error. On a short window
            // (CI's is about 680 pixels) the lower part of a portrait page is below the fold, so
            // scroll the page frame to bring the point into view, as a person would. Likewise
            // across: in a window too narrow for the page (the nightly's, for an A5 page beside
            // the open toolbox), its right side is out of view. What is in view is the frame
            // without its scroll bars (the root element's client size): a point under a scroll
            // bar is inside the window, but elementsFromPoint finds no canvas there either.
            const pageWindow = pageDocument.defaultView;
            if (!pageWindow) return "The page has no window.";
            const view = pageDocument.documentElement;
            let targetRect = target.getBoundingClientRect();
            const wantedX = targetRect.left + targetRect.width * what.xFraction;
            const wantedY = targetRect.top + targetRect.height * what.yFraction;
            const scrollX =
                wantedX < 0 || wantedX >= view.clientWidth
                    ? wantedX - view.clientWidth / 2
                    : 0;
            const scrollY =
                wantedY < 0 || wantedY >= view.clientHeight
                    ? wantedY - view.clientHeight / 2
                    : 0;
            if (scrollX || scrollY) {
                pageWindow.scrollBy(scrollX, scrollY);
                targetRect = target.getBoundingClientRect();
            }
            const x = targetRect.left + targetRect.width * what.xFraction;
            const y = targetRect.top + targetRect.height * what.yFraction;
            if (
                x < 0 ||
                x >= view.clientWidth ||
                y < 0 ||
                y >= view.clientHeight
            )
                return (
                    `The drop point is off screen (${Math.round(x)}, ${Math.round(y)} in a ` +
                    `view ${view.clientWidth} wide and ${view.clientHeight} high) even after ` +
                    `scrolling the page.`
                );
            fire(target, "dragover", x, y);
            fire(target, "drop", x, y);
            fire(source, "dragend", x, y);
            return "";
        },
        {
            item,
            xFraction: at.xFraction,
            yFraction: at.yFraction,
            controls: from,
            canvasSelector: onto,
            occurrence,
        },
    );
    if (failure) throw new Error(`Could not drag the ${item} item: ${failure}`);
}

/**
 * Drag one palette item onto the canvas of the page being edited, the way a person does, and wait
 * until the page has one more canvas element than it did. Returns the new element's index, which is
 * the count before the drag, because Bloom appends.
 *
 * `at` places the drop within the canvas, as a fraction of its width and height, so it is
 * independent of how large the window is. It defaults to the middle. Two elements dropped at the
 * same place would sit on top of each other, so a test that wants two should say where each goes.
 *
 * `onto`, a selector in the page, drops the item on another canvas instead, such as the picture box
 * of an ordinary page (".bloom-canvas"), where a person puts a speech bubble on a picture. Such a
 * canvas does not open the Canvas tool when clicked, so the tool is opened from its header in the
 * toolbox, as a person does; the book must offer the tool (see enableToolForBook).
 */
export async function dragPaletteItemOntoCanvas(
    page: Page,
    item: PaletteItem,
    at: { xFraction: number; yFraction: number } = {
        xFraction: 0.5,
        yFraction: 0.5,
    },
    onto?: string,
): Promise<number> {
    let toolbox: Frame;
    if (onto) {
        toolbox = await expandToolByHeader(page, "canvas");
        await toolbox
            .locator(CANVAS_TOOL_CONTROLS)
            .first()
            .waitFor({ state: "visible", timeout: slowed(30000) });
    } else
        toolbox = isInNavigationSection(item)
            ? await openCanvasToolNavigationSection(page)
            : await openCanvasTool(page);
    const source = toolbox.locator(`[data-testid="palette-${item}"]:visible`);
    // Wait rather than count once: an item that is behind a subscription tier or an experiment
    // appears only once the palette has heard back from features/status, so it is missing for a
    // moment every time the tool opens.
    const appeared = await source
        .first()
        .waitFor({ state: "visible", timeout: slowed(20000) })
        .then(() => true)
        .catch(() => false);
    if (!appeared) {
        const offered = await toolbox
            .locator("[data-testid^=palette-]:visible")
            .evaluateAll((els) =>
                els.map((e) => e.getAttribute("data-testid") ?? ""),
            );
        throw new Error(
            `The Canvas tool's palette does not offer "${item}". It offers: ` +
                `${offered.join(", ") || "(nothing)"}. An item whose feature is off, or whose ` +
                `subscription tier the collection does not have, is simply absent.`,
        );
    }
    await (
        onto ? editablePageFrame(page).locator(onto).first() : canvas(page)
    ).waitFor({ state: "visible", timeout: slowed(30000) });
    const countBefore = await getCanvasElementCount(page);
    await dispatchPaletteDrag(
        page,
        item,
        at,
        CANVAS_TOOL_CONTROLS,
        onto ?? CANVAS_SELECTOR,
    );

    await expect
        .poll(async () => getCanvasElementCount(page), {
            timeout: slowed(30000),
            message:
                `Dragging the ${item} palette item onto the canvas did not add a canvas element ` +
                `(there are still ${countBefore}).`,
        })
        .toBe(countBefore + 1);
    return countBefore;
}

/**
 * Add a Canvas page to the book being edited, go to it, drag the palette item `item` onto its
 * canvas and select the new element. Returns the new page's id and the element's index.
 *
 * `at` places the drop as dragPaletteItemOntoCanvas's own `at` does; it defaults to the middle.
 */
export async function addCanvasPageWithElement(
    page: Page,
    item: PaletteItem,
    at?: { xFraction: number; yFraction: number },
): Promise<{ pageId: string; index: number }> {
    const before = (await getContentPages(page)).map((p) => p.id);
    await addPage(page, "Canvas");
    const added = (await getContentPages(page)).find(
        (p) => !before.includes(p.id),
    );
    if (!added) throw new Error("Adding a Canvas page added no content page.");
    await goToPage(page, added.id);
    const index = await dragPaletteItemOntoCanvas(page, item, at);
    await selectCanvasElement(page, index);
    return { pageId: added.id, index };
}

/**
 * Open the Canvas tool, and its Navigation section, which holds the buttons that take a reader to
 * another page or book. The section starts shut, and a shut section keeps its items in the
 * document but hidden, where they cannot be dragged. Returns the toolbox frame, as openCanvasTool
 * does.
 */
export async function openCanvasToolNavigationSection(
    page: Page,
): Promise<Frame> {
    const toolbox = await openCanvasTool(page);
    const item = toolbox
        .locator(
            `${CANVAS_TOOL_CONTROLS} [data-testid="palette-navigation-image-button"]`,
        )
        .first();
    if (await item.isVisible()) return toolbox;
    // The section's toggle is the button above the collapsing part that holds the item. It is
    // found by that place rather than by its label, which is in the UI language.
    await toolbox
        .locator(
            `${CANVAS_TOOL_CONTROLS} div:has(> .MuiCollapse-root ` +
                `[data-testid="palette-navigation-image-button"]) > div > button`,
        )
        .first()
        .click();
    await item.waitFor({ state: "visible", timeout: slowed(15000) });
    return toolbox;
}

/**
 * Which items the Canvas tool's palette is offering, by the canvas element type each one makes.
 * Opens the Canvas tool first.
 *
 * An item whose feature is off, or whose subscription tier the collection has not got, is simply
 * absent from the palette rather than dimmed, so this is how a test asks whether a feature is on
 * offer. Below the canvas feature's own tier the whole tool sits behind a subscription notice (see
 * subscriptionToolIds in ToolboxRoot.tsx) while its items stay in the document underneath it, so a
 * test about a tier should say which of the two it means.
 */
export async function getPaletteItemsOffered(
    page: Page,
): Promise<PaletteItem[]> {
    const toolbox = await openCanvasTool(page);
    const anyItem = toolbox.locator("[data-testid^=palette-]:visible").first();
    // Wait for one item rather than reading at once: the palette is drawn before it has heard
    // back from features/status, and an item behind a feature appears only afterwards, so an
    // immediate read can miss items that are on their way.
    await anyItem.waitFor({ state: "visible", timeout: slowed(20000) });
    const ids = await toolbox
        .locator("[data-testid^=palette-]:visible")
        .evaluateAll((elements) =>
            elements.map(
                (element) => element.getAttribute("data-testid") ?? "",
            ),
        );
    return ids.map((id) => id.replace(/^palette-/, "") as PaletteItem);
}

/**
 * Select a canvas element by clicking it, and wait until Bloom marks it active. Returns it.
 *
 * The click is a real mouse press, not Playwright's own: Bloom lays a drawing surface over the
 * page, so Playwright would refuse to click an element it sees something else covering.
 */
export async function selectCanvasElement(
    page: Page,
    index: number,
): Promise<Locator> {
    return selectCanvasElementAt(
        canvasElement(page, index),
        `canvas element ${index}`,
    );
}

/**
 * Select canvas element `index` unless it already is the selected one, and check that it is.
 * Clicking a selected element again would be a click on what it holds (a picture, a video), which
 * is not what selecting it means. `what` names it in the failure message.
 */
export async function ensureCanvasElementSelected(
    page: Page,
    index: number,
    what: string,
): Promise<Locator> {
    const element = canvasElement(page, index);
    if ((await element.getAttribute("data-bloom-active")) !== "true")
        await selectCanvasElement(page, index);
    await expectCanvasElementSelected(
        element,
        `${what} (canvas element ${index}) should be selected.`,
    );
    return element;
}

/**
 * Select the canvas element `element` locates, as selectCanvasElement does, for a caller that finds
 * it some other way than by index. `what` names it in the failure message.
 */
export async function selectCanvasElementAt(
    element: Locator,
    what: string,
): Promise<Locator> {
    await element.waitFor({ state: "visible", timeout: slowed(30000) });
    await realClick(element);
    await expectCanvasElementSelected(
        element,
        `Clicking ${what} did not select it.`,
    );
    return element;
}

/**
 * Wait until Bloom marks the canvas element `element` locates as the selected one, and fail with
 * `message` if it does not.
 */
export async function expectCanvasElementSelected(
    element: Locator,
    message: string,
): Promise<void> {
    await expect(element, message).toHaveAttribute(
        "data-bloom-active",
        "true",
        { timeout: slowed(15000) },
    );
}

/** Where on the page a locator is drawn. Throws naming it when it has no on-screen box. */
export async function getRect(locator: Locator, what: string): Promise<IRect> {
    return requireBox(locator, what);
}

/** Where on the page the canvas of the page being edited is drawn. */
export async function getCanvasRect(page: Page): Promise<IRect> {
    return requireBox(canvas(page), "the canvas of the page being edited");
}

/**
 * The size of the canvas of the page being edited in its own CSS pixels, unscaled by the page's
 * zoom: the units a canvas element's inline left, top, width and height are in
 * (getCanvasElementPlacement), and the units ComicalJS keeps a tail's tip in (readTail).
 */
export async function getCanvasSize(
    page: Page,
): Promise<{ width: number; height: number }> {
    const target = canvas(page);
    await target.waitFor({ state: "visible", timeout: slowed(30000) });
    return target.evaluate((el) => ({
        width: (el as HTMLElement).offsetWidth,
        height: (el as HTMLElement).offsetHeight,
    }));
}

/** Where on the page the selected canvas element is drawn. */
export async function getActiveCanvasElementRect(page: Page): Promise<IRect> {
    return requireBox(activeCanvasElement(page), "the selected canvas element");
}

/**
 * Where on the page the selected canvas element's control frame is drawn: the outline that carries
 * its handles. Bloom gives it the element's own size and place (alignControlFrameWithActiveElement
 * in CanvasElementSelectionUi.ts), so the two rects match whenever the handles are where a person
 * sees the element.
 */
export async function getCanvasElementControlFrameRect(
    page: Page,
): Promise<IRect> {
    return requireBox(
        editablePageFrame(page).locator("#canvas-element-control-frame"),
        "the selected canvas element's control frame",
    );
}

// The selected canvas element's toolbar's buttons. Measure these, not the container: the container
// is a full-width layer with pointer-events off, so its rect says nothing about where a person can
// click.
function canvasElementToolbarButtons(page: Page): Locator {
    return editablePageFrame(page).locator(`${TOOLBAR}:visible button`);
}

/** Where on the page the selected canvas element's floating toolbar is drawn. */
export async function getCanvasElementToolbarRect(page: Page): Promise<IRect> {
    return requireBox(
        canvasElementToolbarButtons(page).first(),
        "the canvas element toolbar",
    );
}

/** Where on the page the selected canvas element's toolbar's row of buttons is drawn, first to last. */
async function getCanvasElementToolbarRowRect(page: Page): Promise<IRect> {
    const first = await getCanvasElementToolbarRect(page);
    const last = await requireBox(
        canvasElementToolbarButtons(page).last(),
        "the canvas element toolbar's last button",
    );
    const top = Math.min(first.y, last.y);
    return {
        x: first.x,
        y: top,
        width: right(last) - first.x,
        height: Math.max(bottom(first), bottom(last)) - top,
    };
}

/**
 * Scroll the page frame so the selected canvas element is at the bottom of the view, its bottom
 * edge just above the bottom of the frame, or in the middle of the view. A script's scroll takes
 * effect at once, so this returns with the frame scrolled.
 */
export async function scrollSelectedCanvasElementTo(
    page: Page,
    where: "bottom" | "middle",
): Promise<void> {
    await activeCanvasElement(page).evaluate((element, where) => {
        const r = element.getBoundingClientRect();
        const viewHeight = document.documentElement.clientHeight;
        const dy =
            where === "bottom"
                ? r.bottom - (viewHeight - 15)
                : (r.top + r.bottom) / 2 - viewHeight / 2;
        window.scrollBy(0, dy);
    }, where);
}

/**
 * Which side of the selected canvas element its floating toolbar is on: "below" or "above" when it
 * is centred on the element's control frame and close to its bottom or top edge, the way Bloom
 * places it (below unless there is no room in the window, then above), and "elsewhere" when it has
 * been left somewhere else. `inView` says whether the toolbar's whole row of buttons is in the
 * part of the page frame a person can see (getVisiblePartOfPageFrame). The rects come back too, so
 * a failure can say where the toolbar went.
 */
export async function getCanvasElementToolbarSide(page: Page): Promise<{
    side: "below" | "above" | "elsewhere";
    inView: boolean;
    frame: IRect;
    toolbar: IRect;
    visible: IRect;
}> {
    const frame = await getCanvasElementControlFrameRect(page);
    const toolbar = await getCanvasElementToolbarRowRect(page);
    const visible = await getVisiblePartOfPageFrame(page);
    const inView =
        toolbar.x >= visible.x - kEdgeTolerance &&
        right(toolbar) <= right(visible) + kEdgeTolerance &&
        toolbar.y >= visible.y - kEdgeTolerance &&
        bottom(toolbar) <= bottom(visible) + kEdgeTolerance;
    // The toolbar's buttons are within this many screen pixels of the frame's edge: an 11px gap,
    // plus the rotate handle above an element that has one, both scaled by the zoom.
    const reach = 80;
    // The row of buttons is centred on the frame, give or take the toolbar's padding.
    const centred =
        Math.abs(toolbar.x + toolbar.width / 2 - (frame.x + frame.width / 2)) <=
        12;
    const gapBelow = toolbar.y - bottom(frame);
    const gapAbove = frame.y - bottom(toolbar);
    let side: "below" | "above" | "elsewhere" = "elsewhere";
    if (centred && gapBelow >= -kEdgeTolerance && gapBelow <= reach)
        side = "below";
    else if (centred && gapAbove >= -kEdgeTolerance && gapAbove <= reach)
        side = "above";
    return { side, inView, frame, toolbar, visible };
}

/**
 * Wait until the selected canvas element's floating toolbar is beside the element, below or above
 * it, and where a person can see it (getCanvasElementToolbarSide). `when` says in the failure
 * message what had just happened.
 */
export async function expectCanvasElementToolbarShownBesideElement(
    page: Page,
    when: string,
): Promise<void> {
    let last:
        | Awaited<ReturnType<typeof getCanvasElementToolbarSide>>
        | undefined;
    await expect
        .poll(
            async () => {
                last = await getCanvasElementToolbarSide(page);
                return last.side !== "elsewhere" && last.inView;
            },
            {
                timeout: slowed(10000),
                message: `${when}, the selected element's toolbar was not shown beside it.`,
            },
        )
        .toBe(true)
        .catch((error: Error) => {
            throw new Error(
                `${error.message}\nSide: ${last?.side}, in view: ${last?.inView}\n` +
                    `Control frame: ${last && describeRect(last.frame)}\n` +
                    `Toolbar's row of buttons: ${last && describeRect(last.toolbar)}\n` +
                    `Visible part of the page frame: ${last && describeRect(last.visible)}`,
            );
        });
}

/**
 * How many buttons the selected canvas element's toolbar shows.
 *
 * A count rather than a list of which ones, because the toolbar's buttons carry no id, class,
 * label or test id — only an SVG icon and a tooltip — and they are in a file this task may not
 * change. To assert on a NAMED command, use the "..." menu instead, whose items are identified by
 * their localization id. (AUTOMATION-DEBT.md: "Canvas element toolbar buttons are anonymous".)
 */
export async function getCanvasElementToolbarButtonCount(
    page: Page,
): Promise<number> {
    await waitForCanvasElementToolbar(page);
    return editablePageFrame(page).locator(`${TOOLBAR}:visible button`).count();
}

/** Wait until the selected canvas element's floating toolbar is showing. */
export async function waitForCanvasElementToolbar(page: Page): Promise<void> {
    await editablePageFrame(page)
        .locator(`${TOOLBAR}:visible`)
        .first()
        .waitFor({ state: "visible", timeout: slowed(30000) });
}

/**
 * Open the selected canvas element's "..." menu and wait until it is showing. Does nothing when it
 * is open already.
 */
export async function openCanvasElementMenu(page: Page): Promise<void> {
    const frame = editablePageFrame(page);
    if (
        await frame
            .locator(MENU)
            .first()
            .isVisible()
            .catch(() => false)
    )
        return;
    await waitForCanvasElementToolbar(page);
    await frame.locator(`${TOOLBAR} ${TOOLBAR_MENU_BUTTON}`).click();
    await frame
        .locator(MENU)
        .first()
        .waitFor({ state: "visible", timeout: slowed(30000) });
}

/**
 * The localization ids of the commands the selected canvas element's "..." menu offers, in order,
 * each paired with whether it is enabled. This is how a test says "Duplicate is not on offer for
 * this element" without naming an English label.
 *
 * A command the collection's subscription tier does not reach counts as not enabled. Bloom keeps
 * such an item clickable (a click opens the Subscription settings), so it does not carry MUI's
 * disabled class; LocalizableMenuItem marks it with data-subscription-gated instead. That mark
 * arrives only once the item has asked Bloom about its feature, and until then the item looks
 * enabled, so this waits for every item to have its answer before reading.
 */
export async function getCanvasElementMenuItems(
    page: Page,
): Promise<{ id: string; enabled: boolean }[]> {
    await openCanvasElementMenu(page);
    await expect(
        editablePageFrame(page).locator(
            `${MENU} li[role="menuitem"][data-feature-status-pending]`,
        ),
        "Some menu items never learned whether their feature is on offer.",
    ).toHaveCount(0, { timeout: slowed(30000) });
    return editablePageFrame(page)
        .locator(`${MENU} li[role="menuitem"]`)
        .evaluateAll((items) =>
            items.map((item) => ({
                id: item.getAttribute("data-testid") ?? "",
                enabled:
                    !item.classList.contains("Mui-disabled") &&
                    !item.hasAttribute("data-subscription-gated"),
            })),
        );
}

/**
 * Click one command in the selected canvas element's "..." menu, by its localization id (e.g.
 * "EditTab.Toolbox.ComicTool.Options.Duplicate"), opening the menu first if it is shut. Waits until
 * the menu has closed, so the command has been sent before this returns.
 */
export async function clickCanvasElementMenuItem(
    page: Page,
    l10nId: string,
): Promise<void> {
    await openCanvasElementMenu(page);
    const frame = editablePageFrame(page);
    const item = frame.locator(`${MENU} li[data-testid="${l10nId}"]`).first();
    if ((await item.count()) === 0) {
        const offered = (await getCanvasElementMenuItems(page)).map(
            (i) => i.id,
        );
        throw new Error(
            `The canvas element menu has no "${l10nId}" command. It offers: ` +
                `${offered.join(", ") || "(nothing)"}.`,
        );
    }
    // Bloom answers a click on a tier-gated command by opening the Collection Settings dialog on its
    // Subscription page instead of running the command, so the test would go on as if the command
    // had run. Refuse first.
    if (await item.evaluate((el) => el.hasAttribute("data-subscription-gated")))
        throw new Error(
            `The "${l10nId}" command is behind a subscription tier this collection does not ` +
                `have; clicking it would open the Settings dialog. Launch the collection with ` +
                `kEnterpriseSubscriptionCode if the test needs it.`,
        );
    // Dispatch the click rather than press the mouse on the row. A row with a submenu (Flip, Choose
    // Sound) opens it on hover and also on keyboard focus, which the menu can give it as it opens,
    // and a submenu opened by focus stays open wherever the pointer goes. When the menu is taller
    // than the window, such a submenu covers the rows below its parent, and a real click on one of
    // them lands on the submenu instead, every time. The rows act on React's onClick, which a
    // dispatched click reaches just as a real one does.
    await item.scrollIntoViewIfNeeded();
    await item.dispatchEvent("click");
    await frame
        .locator(MENU)
        .first()
        .waitFor({ state: "hidden", timeout: slowed(30000) });
}

/**
 * Open the submenu of one row of the selected canvas element's "..." menu, such as Flip, by
 * resting the real pointer on that row, and wait until the submenu is showing beside the menu. The
 * row is named by localization id. Opens the menu first if it is shut. The submenu stays open only
 * while the pointer stays on the row or on the submenu itself.
 */
export async function openCanvasElementSubmenu(
    page: Page,
    parentL10nId: string,
): Promise<void> {
    await openCanvasElementMenu(page);
    const frame = editablePageFrame(page);
    const parent = frame
        .locator(`${MENU} li[data-testid="${parentL10nId}"]`)
        .first();
    if ((await parent.count()) === 0) {
        const offered = (await getCanvasElementMenuItems(page)).map(
            (i) => i.id,
        );
        throw new Error(
            `The canvas element menu has no "${parentL10nId}" row. It offers: ` +
                `${offered.join(", ") || "(nothing)"}.`,
        );
    }
    await parent.hover();
    // The submenu is a second menu list, drawn beside the first, and it exists only while open.
    // Wait for exactly two: when the menu is taller than the window it scrolls to bring the row
    // under the pointer, and the pointer can rest on a neighbouring row on the way, such as
    // Transparency. That row's submenu stays in the document while it fades out.
    await expect
        .poll(async () => frame.locator(MENU).count(), {
            timeout: slowed(15000),
            message:
                `Resting the pointer on "${parentL10nId}" did not leave the menu showing with ` +
                `that one submenu beside it.`,
        })
        .toBe(2);
}

/**
 * The panels of the selected canvas element's "..." menu that are showing: the menu itself, and
 * beside it the submenu of the row the pointer rests on, if one is open. For a picture of the menu.
 */
export function canvasElementMenuPanels(page: Page): Locator {
    return editablePageFrame(page).locator(".MuiMenu-paper:visible");
}

/**
 * Click one command on a submenu of the selected canvas element's "..." menu, such as Flip, then
 * Flip horizontal. Both rows are named by localization id. Opens the menu first if it is shut, and
 * waits until it has closed, so the command has been sent before this returns.
 *
 * A submenu opens only while the pointer is over its parent row (mui-nested-menu-item listens for
 * mouseenter), so this hovers the parent with the real pointer, then jumps straight to the command.
 * A path that crossed other rows on the way would close the submenu before the click arrived.
 *
 * Choosing a command shuts the "..." menu, but the submenu stays on screen for as long as the
 * pointer rests on it, still offering its commands. A person moves on and it goes, so this moves
 * the pointer off it too, and waits until no menu is left.
 */
export async function clickCanvasElementSubmenuItem(
    page: Page,
    parentL10nId: string,
    l10nId: string,
): Promise<void> {
    await openCanvasElementSubmenu(page, parentL10nId);
    const frame = editablePageFrame(page);
    const item = frame.locator(`${MENU} li[data-testid="${l10nId}"]`).first();
    const opened = await item
        .waitFor({ state: "visible", timeout: slowed(15000) })
        .then(() => true)
        .catch(() => false);
    if (!opened) {
        const offered = await frame
            .locator(`${MENU} li[role="menuitem"]`)
            .evaluateAll((items) =>
                items.map((i) => i.getAttribute("data-testid") ?? ""),
            );
        throw new Error(
            `Hovering "${parentL10nId}" did not show a "${l10nId}" command. The open menus offer: ` +
                `${offered.join(", ") || "(nothing)"}.`,
        );
    }
    await clickSubmenuRowAndWaitForMenusToClose(page, item, `"${l10nId}"`);
}

/**
 * Click a row of an open submenu of the selected canvas element's "..." menu, then move the pointer
 * off the menus and wait until none is left, so the command has been sent. See
 * clickCanvasElementSubmenuItem for why the pointer has to move.
 */
async function clickSubmenuRowAndWaitForMenusToClose(
    page: Page,
    row: Locator,
    what: string,
): Promise<void> {
    await row.click();
    await moveMouseOffMenus(page);
    await expect
        .poll(async () => getOpenCanvasElementMenuCount(page), {
            timeout: slowed(30000),
            message: `Choosing ${what} left a menu on screen.`,
        })
        .toBe(0);
}

/**
 * The open submenu of the selected canvas element's "..." menu: the visible menu list that does not
 * hold the row that opened it. A submenu is a menu of its own, which MUI draws in a portal, so it is
 * not inside the "..." menu's list.
 */
function canvasElementSubmenu(page: Page, submenuL10nId: string): Locator {
    const frame = editablePageFrame(page);
    return frame
        .locator(MENU)
        .filter({
            hasNot: frame.locator(`[data-testid="${submenuL10nId}"]`),
        })
        .first();
}

/**
 * The localization ids of the commands in a submenu of the selected canvas element's "..." menu,
 * in order, each paired with whether it is enabled. Opens the submenu first.
 */
export async function getCanvasElementSubmenuItems(
    page: Page,
    submenuL10nId: string,
): Promise<{ id: string; enabled: boolean }[]> {
    await openCanvasElementSubmenu(page, submenuL10nId);
    return canvasElementSubmenu(page, submenuL10nId)
        .locator('li[role="menuitem"]')
        .evaluateAll((items) =>
            items.map((item) => ({
                id: item.getAttribute("data-testid") ?? "",
                enabled: !item.classList.contains("Mui-disabled"),
            })),
        );
}

/**
 * Move the mouse just inside the top-left corner of the canvas, where no menu is drawn, so that a
 * submenu it was resting on closes. Moves only; it does not click.
 */
async function moveMouseOffMenus(page: Page): Promise<void> {
    const box = await requireBox(canvas(page), "the canvas");
    await page.mouse.move(box.x + 4, box.y + 4, { steps: 5 });
}

/**
 * The selected canvas element's "..." menu as the person sees it: its commands, by localization id,
 * in groups, where each group is what lies between two of the menu's dividing lines. A row that
 * opens a submenu (Flip, Transparency) is in the list under its own id; its submenu is not.
 */
export async function getCanvasElementMenuGroups(
    page: Page,
): Promise<string[][]> {
    // Waits for every item to know its feature status, so the menu has finished drawing.
    await getCanvasElementMenuItems(page);
    return editablePageFrame(page)
        .locator(`${MENU} li[role="menuitem"], ${MENU} .MuiDivider-root`)
        .evaluateAll((rows) => {
            const groups: string[][] = [[]];
            for (const row of rows) {
                if (row.classList.contains("MuiDivider-root")) groups.push([]);
                else
                    groups[groups.length - 1].push(
                        row.getAttribute("data-testid") ?? "",
                    );
            }
            return groups.filter((group) => group.length > 0);
        });
}

/**
 * Rotate the selected picture 90 degrees clockwise with the Rotate right command on its "..."
 * menu. What rotates is Bloom's business: an overlay picture rotates as a whole box, while the page's
 * background picture rotates inside its box and the box changes shape.
 */
export async function rotateSelectedImageRight90Degrees(
    page: Page,
): Promise<void> {
    await clickCanvasElementMenuItem(page, "EditTab.Image.RotateRight");
}

/**
 * Mirror the selected picture with the Flip submenu of its "..." menu. "horizontal" swaps the left
 * and the right of the picture as it is seen on screen, "vertical" the top and the bottom, however
 * the picture or its box is rotated.
 */
export async function flipSelectedImage(
    page: Page,
    axis: "horizontal" | "vertical",
): Promise<void> {
    await clickCanvasElementSubmenuItem(
        page,
        "EditTab.Image.Flip",
        axis === "horizontal"
            ? "EditTab.Image.FlipHorizontal"
            : "EditTab.Image.FlipVertical",
    );
}

/**
 * Put the selected picture back the way it arrived with the Reset Image command on its "..." menu.
 */
export async function resetSelectedImage(page: Page): Promise<void> {
    await clickCanvasElementMenuItem(page, "EditTab.Image.Reset");
}

/** The round knob above the selected canvas element that rotates it when dragged. */
function rotateHandle(page: Page): Locator {
    return editablePageFrame(page).locator(
        "#canvas-element-control-frame .bloom-ui-canvas-element-rotate-handle",
    );
}

/**
 * Wait until the selected canvas element's rotation knob is showing, or until it is not, as
 * `shown` says. Bloom offers the knob only for an element it can rotate; `what` names the element
 * for the failure message.
 */
export async function expectRotateHandleShown(
    page: Page,
    shown: boolean,
    what: string,
): Promise<void> {
    await editablePageFrame(page)
        .locator("#canvas-element-control-frame")
        .waitFor({ state: "visible", timeout: slowed(30000) });
    await expect
        .poll(async () => rotateHandle(page).isVisible(), {
            timeout: slowed(15000),
            message: shown
                ? `The rotation knob never appeared for ${what}.`
                : `The rotation knob is showing for ${what}, which Bloom should not offer to rotate.`,
        })
        .toBe(shown);
}

/**
 * The angle a canvas element is rotated by, in degrees clockwise from 0 up to 360, read from the
 * rotate() in its inline style, which is what Bloom saves in the book. 0 when it has none.
 */
export async function getCanvasElementRotation(
    element: Locator,
): Promise<number> {
    return element.evaluate((el) => {
        const match = /rotate\(\s*(-?[0-9]*\.?[0-9]+)deg\s*\)/.exec(
            (el as HTMLElement).style.transform,
        );
        if (!match) return 0;
        const degrees = parseFloat(match[1]) % 360;
        return degrees < 0 ? degrees + 360 : degrees;
    });
}

/**
 * Where a canvas element sits on its canvas and how big it is, as the four numbers in its inline
 * style, in CSS pixels. A rotation is about the element's centre, so these do not change when it rotates,
 * and a rotated element that moved on its own shows here.
 */
export async function getCanvasElementPlacement(element: Locator): Promise<{
    left: number;
    top: number;
    width: number;
    height: number;
}> {
    return element.evaluate((el) => {
        const style = (el as HTMLElement).style;
        return {
            left: parseFloat(style.left),
            top: parseFloat(style.top),
            width: parseFloat(style.width),
            height: parseFloat(style.height),
        };
    });
}

/**
 * Rotate the selected canvas element by dragging its rotation knob `degrees` around the element's
 * centre, clockwise when positive, the way a person does. With `withCtrl`, Ctrl is held for the
 * drag, which stops the angle snapping to the nearest multiple of 45 degrees. Returns the angle the
 * element ends at, once it has changed.
 *
 * The pointer travels round a circle through the knob, in small steps, so that the angle Bloom
 * measures from the centre to the pointer never jumps. Bloom rotates the element by however far that
 * angle moves, so where the knob starts (above the element, or below it once rotated past 135
 * degrees) does not matter.
 */
export async function dragRotateHandle(
    page: Page,
    degrees: number,
    options: { withCtrl?: boolean } = {},
): Promise<number> {
    const element = activeCanvasElement(page);
    const before = await getCanvasElementRotation(element);
    const knob = await requireBox(rotateHandle(page), "the rotation knob");
    // Bloom rotates about the centre of the element's on-screen box, rotated or not.
    const box = await getActiveCanvasElementRect(page);
    const centreX = box.x + box.width / 2;
    const centreY = box.y + box.height / 2;
    const startX = knob.x + knob.width / 2;
    const startY = knob.y + knob.height / 2;
    const radius = Math.hypot(startX - centreX, startY - centreY);
    const startAngle = Math.atan2(startY - centreY, startX - centreX);
    const steps = Math.max(8, Math.ceil(Math.abs(degrees) / 5));

    await page.mouse.move(startX, startY);
    if (options.withCtrl) await page.keyboard.down("Control");
    // Always let go of the button and of Ctrl, even when a move fails: the tests after this one
    // drive the same Bloom, and a key held down would change every click they make.
    try {
        await page.mouse.down();
        for (let i = 1; i <= steps; i++) {
            const angle =
                startAngle + ((degrees * Math.PI) / 180) * (i / steps);
            await page.mouse.move(
                centreX + radius * Math.cos(angle),
                centreY + radius * Math.sin(angle),
            );
        }
    } finally {
        await page.mouse.up();
        if (options.withCtrl) await page.keyboard.up("Control");
    }

    await expect
        .poll(async () => getCanvasElementRotation(element), {
            timeout: slowed(15000),
            message: `Dragging the rotation knob by ${degrees} degrees did not rotate the element.`,
        })
        .not.toBe(before);
    return getCanvasElementRotation(element);
}

/**
 * Close the canvas element menu without choosing anything by pressing Escape, the way a person
 * does, into whatever has the focus: the menu does not take it when it opens. Waits until neither
 * the menu nor a submenu open beside it is showing.
 *
 * A submenu open beside the menu is closed first, by Escape on the submenu itself: an MUI menu
 * answers Escape only when it is the topmost one, and an open submenu is. Moving the pointer off it
 * would not always do: a submenu that opened because its row got the keyboard focus, which the menu
 * can give a row as it opens, closes only on Escape or ArrowLeft. The focus goes to the menu first:
 * a closing submenu gives the focus back to whatever had it, and if that is its own row, the row
 * opens it again. That Escape may shut the menu as well, which is fine here.
 *
 * Before any of that the pointer leaves the menus. A row remembers that its submenu is open until
 * the pointer leaves the row (mui-nested-menu-item), even across the menu closing, and the next time
 * the menu opens, that submenu opens with it, covering the rows beside it. A pointer left resting on
 * the row would enter it again as the submenu vanished from under it, so the row would remember.
 */
export async function closeCanvasElementMenu(page: Page): Promise<void> {
    const menu = editablePageFrame(page).locator(MENU).first();
    if (!(await menu.isVisible().catch(() => false))) return;
    await moveMouseOffMenus(page);
    if ((await getOpenCanvasElementMenuCount(page)) > 1) {
        await menu.focus();
        await editablePageFrame(page).locator(MENU).last().press("Escape");
        await expect
            .poll(async () => getOpenCanvasElementMenuCount(page), {
                timeout: slowed(30000),
                message: "Pressing Escape on the submenu did not close it.",
            })
            .toBeLessThanOrEqual(1);
        if ((await getOpenCanvasElementMenuCount(page)) === 0) return;
    }
    // On the menu itself, not page.keyboard: the menu closes on an Escape it receives, and the
    // focus may be elsewhere, e.g. on a picture in a table cell that was just pressed. The
    // submenu's Escape can shut the menu a moment after the count above saw it still open, and
    // then there is no menu left to press Escape on.
    await menu
        .press("Escape", { timeout: slowed(5000) })
        .catch(async (error) => {
            if ((await getOpenCanvasElementMenuCount(page)) > 0) throw error;
        });
    await expect
        .poll(async () => getOpenCanvasElementMenuCount(page), {
            timeout: slowed(30000),
            message: "Pressing Escape did not close the canvas element menu.",
        })
        .toBe(0);
}

/**
 * How many of the selected canvas element's menus are showing: 0 when the "..." menu is shut, 1
 * when it is open, 2 when a submenu is open beside it.
 */
export async function getOpenCanvasElementMenuCount(
    page: Page,
): Promise<number> {
    return editablePageFrame(page).locator(MENU).count();
}

/**
 * Duplicate the selected canvas element through its "..." menu, and wait until the page has more
 * elements than it did. Returns the index the first new element takes, which is the count before
 * the duplicate, because Bloom appends.
 *
 * More, rather than exactly one more: an element can hold elements of its own, and duplicating
 * such an element adds every one of them.
 */
export async function duplicateCanvasElement(page: Page): Promise<number> {
    const countBefore = await getCanvasElementCount(page);
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.ComicTool.Options.Duplicate",
    );
    await expect
        .poll(async () => getCanvasElementCount(page), {
            timeout: slowed(30000),
            message: `Duplicate did not add a canvas element (there are still ${countBefore}).`,
        })
        .toBeGreaterThan(countBefore);
    return countBefore;
}

/**
 * Duplicate the selected canvas element with the Duplicate button on its floating toolbar, and wait
 * until the page has more elements than it did. Returns the index the first new element takes, as
 * duplicateCanvasElement does.
 */
export async function duplicateCanvasElementFromToolbar(
    page: Page,
): Promise<number> {
    const countBefore = await getCanvasElementCount(page);
    await waitForCanvasElementToolbar(page);
    await editablePageFrame(page)
        .locator(`${TOOLBAR}:visible [data-testid="toolbar-duplicate"]`)
        .first()
        .click({ timeout: slowed(30000) });
    await expect
        .poll(async () => getCanvasElementCount(page), {
            timeout: slowed(30000),
            message: `The toolbar's Duplicate button did not add a canvas element (there are still ${countBefore}).`,
        })
        .toBeGreaterThan(countBefore);
    return countBefore;
}

/**
 * Give the selected speech bubble a child bubble through its "..." menu (Add Child Bubble), and wait
 * until the page has one more canvas element. A child bubble is drawn joined to its parent, and the
 * two move as one family.
 */
export async function addChildBubble(page: Page): Promise<void> {
    const countBefore = await getCanvasElementCount(page);
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.ComicTool.Options.AddChildBubble",
    );
    await expect
        .poll(async () => getCanvasElementCount(page), {
            timeout: slowed(30000),
            message: `Add Child Bubble did not add a canvas element (there are still ${countBefore}).`,
        })
        .toBe(countBefore + 1);
}

/**
 * Delete the selected canvas element through its "..." menu, and wait until it and every canvas
 * element inside it are gone. A table's picture and video cells each hold a canvas element of
 * their own, so deleting a table can take several off the page.
 */
export async function deleteCanvasElement(page: Page): Promise<void> {
    const countBefore = await getCanvasElementCount(page);
    const countInside = await activeCanvasElement(page)
        .locator(".bloom-canvas-element")
        .count();
    await clickCanvasElementMenuItem(page, "Common.Delete");
    await expect
        .poll(async () => getCanvasElementCount(page), {
            timeout: slowed(5000),
            message:
                `Delete did not remove the selected canvas element and the ${countInside} inside ` +
                `it (there are still ${countBefore}).`,
        })
        .toBe(countBefore - 1 - countInside);
}

/** The corners of a selected canvas element, by the names its resize handles use. */
export type Corner = "nw" | "ne" | "sw" | "se";

/**
 * Resize the selected canvas element by dragging one of its corner handles, and wait until it has
 * changed size. `dx` and `dy` are how far the corner moves, in the page's own pixels.
 *
 * Returns the element's rect before and after, so the caller can say what should have changed.
 */
export async function dragCanvasElementCorner(
    page: Page,
    corner: Corner,
    dx: number,
    dy: number,
): Promise<{ before: IRect; after: IRect }> {
    const frame = editablePageFrame(page);
    const handle = frame.locator(
        `#canvas-element-control-frame .bloom-ui-canvas-element-resize-handle-${corner}`,
    );
    await handle.waitFor({ state: "visible", timeout: slowed(30000) });
    // In a window shorter than the page, a handle low on the page can be below what is showing,
    // where a press lands on nothing; and a handle just inside the edge of what is showing leaves
    // no room to drag it outwards, since the pointer cannot leave the window. A person would
    // scroll the handle well into view first, so put it in the middle of the page frame's view.
    // (Scrolling the page frame's window only: scrollIntoView would also scroll the Edit tab's own
    // containers.)
    await handle.evaluate((element) => {
        const r = element.getBoundingClientRect();
        window.scrollBy(
            r.left + r.width / 2 - document.documentElement.clientWidth / 2,
            r.top + r.height / 2 - document.documentElement.clientHeight / 2,
        );
    });
    const before = await getActiveCanvasElementRect(page);
    const box = await requireBox(handle, `the ${corner} resize handle`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 12 });
    await page.mouse.up();
    await expect
        .poll(
            async () => {
                const now = await getActiveCanvasElementRect(page);
                return (
                    Math.abs(now.width - before.width) +
                    Math.abs(now.height - before.height)
                );
            },
            {
                timeout: slowed(30000),
                message:
                    `Dragging the ${corner} handle by ${dx},${dy} did not change the canvas ` +
                    `element's size.`,
            },
        )
        .toBeGreaterThan(2);
    return { before, after: await getActiveCanvasElementRect(page) };
}

/** Which side handle to drag, as the handles themselves are named. */
export type Side = "n" | "e" | "s" | "w";

/**
 * Resize the selected canvas element by dragging one of its side handles, and wait until it has
 * changed size. `distance` is how far the handle moves, in the page's own pixels: outwards for a
 * positive number on the east or south side, and for a negative one on the west or north.
 *
 * A canvas element holding text gets the east and west handles, plus the south one when its
 * height is not automatic, and no corners (`has-text` in `editMode.less`). A table gets the corners
 * and no side handles (`holds-table`), so only dragCanvasElementCorner works on one.
 *
 * Returns the element's rect before and after, so the caller can say what should have changed.
 */
export async function dragCanvasElementSide(
    page: Page,
    side: Side,
    distance: number,
): Promise<{ before: IRect; after: IRect }> {
    const frame = editablePageFrame(page);
    const handle = frame.locator(
        `#canvas-element-control-frame .bloom-ui-canvas-element-side-handle-${side}`,
    );
    await handle.waitFor({ state: "visible", timeout: slowed(30000) });
    // As in dragCanvasElementCorner: scroll a handle that is below what is showing into view.
    await handle.scrollIntoViewIfNeeded({ timeout: slowed(30000) });
    const before = await getActiveCanvasElementRect(page);
    const box = await requireBox(handle, `the ${side} side handle`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const horizontal = side === "e" || side === "w";
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(
        horizontal ? x + distance : x,
        horizontal ? y : y + distance,
        { steps: 12 },
    );
    await page.mouse.up();
    await expect
        .poll(
            async () => {
                const now = await getActiveCanvasElementRect(page);
                return (
                    Math.abs(now.width - before.width) +
                    Math.abs(now.height - before.height)
                );
            },
            {
                timeout: slowed(30000),
                message:
                    `Dragging the ${side} handle by ${distance} did not change the canvas ` +
                    `element's size.`,
            },
        )
        .toBeGreaterThan(2);
    return { before, after: await getActiveCanvasElementRect(page) };
}

/**
 * Whether the selected canvas element shows the side handle `side`. A text box shows its south one
 * only while its height is not automatic.
 */
export async function isCanvasElementSideHandleShown(
    page: Page,
    side: Side,
): Promise<boolean> {
    return editablePageFrame(page)
        .locator(
            `#canvas-element-control-frame .bloom-ui-canvas-element-side-handle-${side}`,
        )
        .isVisible();
}

/** How the text of the selected canvas element fits in it, as getCanvasElementTextFit reports it. */
export interface ICanvasTextFit {
    /** The height of the element, in the page's own pixels. */
    elementHeight: number;
    /** The height of everything in the box it is showing, in the page's own pixels. */
    textHeight: number;
    /** The height of the part of that box that shows, in the page's own pixels. */
    shownHeight: number;
}

/**
 * How the text of the selected canvas element fits in the box it is showing: how tall the element
 * is, how tall the text is, and how much of the text shows.
 */
export async function getCanvasElementTextFit(
    page: Page,
): Promise<ICanvasTextFit> {
    const elementHeight = await activeCanvasElement(page).evaluate(
        (element) => (element as HTMLElement).offsetHeight,
    );
    const box = await shownTextBoxOfActiveElement(page).evaluate((box) => ({
        textHeight: box.scrollHeight,
        shownHeight: box.clientHeight,
    }));
    return { elementHeight, ...box };
}

/**
 * Wait until the box the selected canvas element is showing has the scroll bar Bloom gives a box
 * whose text does not fit it (`showing` true), or has none (false). Bloom adds or removes it a
 * moment after it next checks the box for overflow (textBoxScrollBars.ts).
 */
export async function waitForCanvasElementScrollBar(
    page: Page,
    showing: boolean,
): Promise<void> {
    await waitForScrollBarOf(
        shownTextBoxOfActiveElement(page),
        showing,
        "The selected canvas element's text box",
    );
}

/**
 * Start editing the text of the selected canvas element, as a person does: click in its text once
 * the element is selected. Bloom then marks the element as the one whose text is being edited.
 */
export async function startEditingSelectedCanvasElementText(
    page: Page,
): Promise<void> {
    const element = activeCanvasElement(page);
    await realClick(shownTextBoxOfActiveElement(page));
    await expect(
        element,
        "Clicking in the selected canvas element's text should start editing it.",
    ).toHaveClass(/\bbloom-focusedCanvasElement\b/, {
        timeout: slowed(15000),
    });
}

/**
 * When the text of the canvas element about to be dragged (`element`, or else the selected one) is
 * being edited, take the element out of text editing the way a person does: click the page outside
 * the canvas, then click the element once, which selects it without placing the caret. A press on
 * text that is being edited places the caret there and selects text as the pointer moves, instead
 * of taking hold of the element. Something other than the test can start editing the selected
 * element's text between steps, because Bloom puts the canvas element whose text gets the focus
 * into text editing (onFocusSetActiveElement in CanvasElementManager.ts): the text of a speech
 * bubble on a page zoomed to 75% has got the focus during a drag of the bubble's tail.
 */
async function stopEditingTextBeforeDrag(
    page: Page,
    element?: Locator,
): Promise<void> {
    const target = element ?? activeCanvasElement(page);
    const index = await target.evaluate((el) =>
        el.classList.contains("bloom-focusedCanvasElement")
            ? Array.from(
                  el.ownerDocument.querySelectorAll(".bloom-canvas-element"),
              ).indexOf(el)
            : -1,
    );
    if (index < 0) return;
    await clearCanvasElementSelection(page);
    const reselected = await selectCanvasElement(page, index);
    await expect(
        reselected,
        `Clicking canvas element ${index} again after clicking outside it left its text being edited.`,
    ).not.toHaveClass(/\bbloom-focusedCanvasElement\b/, {
        timeout: slowed(15000),
    });
}

/**
 * Move the selected canvas element, or `element` when it is given, selected or not, by pressing
 * on it and dragging it `dx`, `dy` page pixels, the way a person does, and wait until it has
 * moved. Returns the element's rect before and after.
 *
 * The press lands a quarter of the way in from the element's top-left corner, not at its middle:
 * a video element has its play button in the middle, and a press there that does not move would
 * play the video instead. An element whose text is being edited is first taken out of text
 * editing (stopEditingTextBeforeDrag), since a press on that text would not take hold of it.
 */
export async function dragCanvasElementBy(
    page: Page,
    dx: number,
    dy: number,
    element?: Locator,
): Promise<{ before: IRect; after: IRect }> {
    await stopEditingTextBeforeDrag(page, element);
    const rectNow = () =>
        element
            ? getRect(element, "The dragged canvas element")
            : getActiveCanvasElementRect(page);
    const before = await rectNow();
    const x = before.x + before.width / 4;
    const y = before.y + before.height / 4;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 12 });
    // Bloom moves the element once per animation frame and ignores a mousemove that comes while a
    // frame is pending (handleMouseMoveDragCanvasElement), and mouseup ends the drag without
    // applying it, so the last of those moves may have been dropped. Once no frame is pending,
    // step away from the end point and back, each move handled in a frame of its own, so that the
    // element ends exactly where the pointer let go of it.
    const frame = editablePageFrame(page);
    await waitForClickToSettle(frame);
    await page.mouse.move(x + dx - Math.sign(dx || 1), y + dy);
    await waitForClickToSettle(frame);
    await page.mouse.move(x + dx, y + dy);
    await waitForClickToSettle(frame);
    await page.mouse.up();
    await expect
        .poll(
            async () => {
                const now = await rectNow();
                return Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
            },
            {
                timeout: slowed(30000),
                message: `Dragging the canvas element by ${dx},${dy} did not move it.`,
            },
        )
        .toBeGreaterThan(2);
    return { before, after: await rectNow() };
}

/**
 * With the button already held, move the pointer to `to` in steps of about `step` screen pixels, as
 * a person's drag does, and let Bloom act on where it ended before the caller does anything else.
 *
 * Bloom moves a dragged element once per animation frame, for the first pointer move of that frame,
 * and ignores the moves that come while that frame is pending (handleMouseMoveDragCanvasElement in
 * CanvasElementPointerInteractions.ts). Steps sent faster than frames can therefore leave the
 * element where an earlier step put it. So once the steps are done, this waits for a frame to pass
 * and moves the pointer a pixel further, which Bloom then handles on its own, and waits for that
 * frame as well, as a person's hand coming to rest does.
 */
export async function dragPointerTo(
    page: Page,
    from: { x: number; y: number },
    to: { x: number; y: number },
    step = 3,
): Promise<void> {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    await page.mouse.move(to.x, to.y, {
        steps: Math.max(1, Math.ceil(distance / step)),
    });
    const pageFrame = editablePageFrame(page);
    await waitForClickToSettle(pageFrame);
    await page.mouse.move(
        to.x + Math.sign(to.x - from.x),
        to.y + Math.sign(to.y - from.y),
    );
    await waitForClickToSettle(pageFrame);
}

/**
 * Right-click the selected canvas element's own frame, outside anything inside it. Use this to ask
 * what a right-click on the element's edge does, as opposed to a right-click on what it holds.
 *
 * The point is just inside the element's top-left corner.
 */
export async function rightClickCanvasElementEdge(page: Page): Promise<void> {
    const rect = await getActiveCanvasElementRect(page);
    await page.mouse.move(rect.x + 2, rect.y + 2);
    await page.mouse.click(rect.x + 2, rect.y + 2, { button: "right" });
}

/**
 * The large Change Image button over the canvas's background image, which a person clicks to choose
 * the background picture. Bloom puts it in the canvas once (SetupChangeImageButton in
 * bloomImages.ts) and leaves the stylesheet to decide whether it shows (`.bloom-canvas:hover` in
 * editMode.less), so it is always in the page and only its visibility changes.
 */
export function changeImageButton(
    page: Page,
    pictureCanvas?: Locator,
): Locator {
    return (pictureCanvas ?? canvas(page)).locator(
        ":scope > .changeImageButton",
    );
}

/**
 * Rest the pointer on the canvas of the page being edited, without clicking, the way a person moves
 * the mouse over it. `at` is the point as a fraction of the canvas's width and height; pick one away
 * from any element on it when the test is about the canvas itself.
 *
 * Playwright's hover is told not to check what is under the pointer, because Bloom lays a drawing
 * surface over the canvas and Playwright would wait for ever for the canvas to be "uncovered". The
 * pointer still arrives through real mouse events, which is what the stylesheet's :hover follows.
 */
export async function hoverOverCanvas(
    page: Page,
    at: { xFraction: number; yFraction: number },
    pictureCanvas?: Locator,
): Promise<void> {
    const target = pictureCanvas ?? canvas(page);
    const box = await requireBox(target, "the canvas to hover");
    await target.hover({
        position: { x: box.width * at.xFraction, y: box.height * at.yFraction },
        force: true,
        timeout: slowed(30000),
    });
    // Wait until the browser itself counts the pointer as over the canvas, so a check that
    // something stays hidden on hover cannot pass merely because the hover never took.
    await expect
        .poll(async () => target.evaluate((el) => el.matches(":hover")), {
            timeout: slowed(15000),
            message:
                "The pointer was moved onto the canvas, but the canvas is not hovered.",
        })
        .toBe(true);
}

/**
 * Leave no canvas element selected, the way a person does: by clicking the page just outside its
 * margin box, away from the canvas. Bloom clears the selection on any click in the page that is
 * not in a canvas or its controls (onDocClickClearActiveElement in CanvasElementManager.ts).
 * Waits until nothing is selected.
 */
export async function clearCanvasElementSelection(page: Page): Promise<void> {
    const bloomPage = editablePageFrame(page).locator(".bloom-page").first();
    // In a window shorter than the page, an earlier step may have scrolled the page's top corner
    // out of view, where a press lands on nothing. A person would scroll back up to it first.
    await bloomPage.evaluate((el) => {
        const pageWindow = el.ownerDocument.defaultView;
        if (!pageWindow)
            throw new Error("The page being edited has no window.");
        pageWindow.scrollTo(0, 0);
    });
    const pageBox = await requireBox(bloomPage, "the page being edited");
    await realClickAt(page, pageBox.x + 3, pageBox.y + 3);
    await expect(
        editablePageFrame(page).locator(
            '.bloom-canvas-element[data-bloom-active="true"]',
        ),
        "Clicking the page outside the canvas left a canvas element selected.",
    ).toHaveCount(0, { timeout: slowed(15000) });
}

/** Take the pointer off the page being edited altogether, onto Bloom's top bar. */
export async function movePointerOffPage(page: Page): Promise<void> {
    await page.mouse.move(0, 0);
}

/**
 * Wait until the canvas's Change Image button is showing, or is hidden, as `showing` says, and fail
 * with `why` when it does not get there. The button is checked to be in the page first, so "hidden"
 * can never pass merely because Bloom did not add the button at all.
 */
export async function expectChangeImageButton(
    page: Page,
    showing: boolean,
    why: string,
    pictureCanvas?: Locator,
): Promise<void> {
    const button = changeImageButton(page, pictureCanvas);
    await expect(
        button,
        "The canvas has no Change Image button at all.",
    ).toHaveCount(1, { timeout: slowed(30000) });
    if (showing)
        await expect(button, why).toBeVisible({ timeout: slowed(15000) });
    else await expect(button, why).toBeHidden({ timeout: slowed(15000) });
}

/**
 * The large image information button at the top left of the canvas's background picture, which a
 * person clicks to set the picture's credits, copyright and license. Bloom adds it to the canvas
 * (SetupMetadataButton in bloomImages.ts) only once the background holds a real picture, marks it
 * `imgMetadataProblem` when the picture has no copyright, and leaves the stylesheet
 * (editMode.less) to decide whether it shows and which icon it wears.
 *
 * This and the other picture-button helpers below work on the canvas of a Canvas page or a custom
 * layout page by default; pass `pictureCanvas` (a `.bloom-canvas`, such as the cover's picture box
 * from `pictureCanvasOf`) to work on another one.
 */
export function imageInfoButton(page: Page, pictureCanvas?: Locator): Locator {
    return (pictureCanvas ?? canvas(page)).locator(
        ":scope > .editMetadataButton",
    );
}

/**
 * The picture box (`.bloom-canvas`) that holds the picture `image` locates, such as a cover's
 * picture box, for the picture-button helpers' `pictureCanvas`.
 */
export function pictureCanvasOf(image: Locator): Locator {
    return image.locator(
        "xpath=ancestor::div[contains(concat(' ', @class, ' '), ' bloom-canvas ')][1]",
    );
}

/** How the canvas's image information button looks at one moment. */
export interface IImageInfoButtonState {
    /** False when the canvas has no such button at all. */
    present: boolean;
    showing: boolean;
    /** True when Bloom marked the button as saying the picture lacks its credits. */
    missingInfo: boolean;
    /** The file name of the icon the button shows, e.g. "imageMetaDataButton.svg". */
    icon: string;
}

/** Read how the canvas's image information button looks now. */
export async function getImageInfoButtonState(
    page: Page,
    pictureCanvas?: Locator,
): Promise<IImageInfoButtonState> {
    const button = imageInfoButton(page, pictureCanvas);
    if ((await button.count()) === 0)
        return { present: false, showing: false, missingInfo: false, icon: "" };
    const showing = await button.isVisible();
    return button.evaluate((el, isShowing) => {
        const image = getComputedStyle(el).backgroundImage;
        const url = /url\("?([^")]*)"?\)/.exec(image)?.[1] ?? "";
        return {
            present: true,
            showing: isShowing,
            missingInfo: el.classList.contains("imgMetadataProblem"),
            icon: decodeURIComponent(url.split("/").pop() ?? ""),
        };
    }, showing);
}

/**
 * Wait until the canvas's image information button is in the page and looks as `expected` says,
 * and fail with `why` when it does not get there. Fields left out of `expected` are not checked;
 * `present` is always checked to be true, so "not showing" can never pass merely because Bloom
 * never added the button.
 */
export async function expectImageInfoButton(
    page: Page,
    expected: Partial<Omit<IImageInfoButtonState, "present">>,
    why: string,
    pictureCanvas?: Locator,
): Promise<void> {
    await expect
        .poll(
            async () => {
                const state = await getImageInfoButtonState(
                    page,
                    pictureCanvas,
                );
                const shown: Record<string, unknown> = {
                    present: state.present,
                };
                for (const key of Object.keys(expected)) {
                    shown[key] = state[key as keyof IImageInfoButtonState];
                }
                return shown;
            },
            { timeout: slowed(15000), message: why },
        )
        .toEqual({ present: true, ...expected });
}

async function requireBox(locator: Locator, what: string): Promise<IRect> {
    await locator.waitFor({ state: "visible", timeout: slowed(30000) });
    const box = await locator.boundingBox({ timeout: slowed(30000) });
    if (!box)
        throw new Error(
            `${what} is visible but has no on-screen box, so there is nowhere to measure or ` +
                `click. It may be inside a collapsed or zero-size container.`,
        );
    return box;
}

/**
 * The tooltip the Canvas tool's palette shows for one of its items, read by resting the pointer on
 * the item the way a person does. Opens the Canvas tool first.
 */
export async function getPaletteItemTooltip(
    page: Page,
    item: PaletteItem,
): Promise<string> {
    const toolbox = await openCanvasTool(page);
    const source = toolbox.locator(`[data-testid="palette-${item}"]:visible`);
    await source.first().waitFor({ state: "visible", timeout: slowed(20000) });
    // Mark the item hovered, and count the pointer events it gets, so that a failure can say
    // whether the item was replaced under the pointer or never saw it arrive.
    await source.first().evaluate((element) => {
        const marked = element as HTMLElement & { e2ePointerEvents?: string[] };
        marked.e2ePointerEvents = [];
        for (const type of ["mouseover", "mouseenter", "mousemove"])
            element.addEventListener(type, () =>
                marked.e2ePointerEvents?.push(type),
            );
    });
    const hoverBox = await requireBox(
        source.first(),
        `the ${item} palette item`,
    );
    await source.first().hover();
    const tooltip = toolbox.locator('[role="tooltip"]:visible');
    try {
        await expect(tooltip).toHaveCount(1, { timeout: slowed(10000) });
    } catch {
        throw new Error(
            `Resting the pointer on the ${item} palette item brought up no tooltip. ` +
                (await describePointerOverPaletteItem(toolbox, item, hoverBox)),
        );
    }
    // A tooltip can show before its wording does: the Table item's wording is a localized element
    // with no English of its own, so its tooltip is empty until Bloom answers the request for the
    // wording, and a busy Bloom can take a second or more. A person resting the pointer sees the
    // wording arrive, so wait for some wording as they would.
    try {
        await expect(tooltip).toHaveText(/\S/, { timeout: slowed(10000) });
    } catch {
        throw new Error(
            `Resting the pointer on the ${item} palette item brought up a tooltip, but no ` +
                `wording arrived in it.`,
        );
    }
    const text = (await tooltip.innerText()).replace(/\s+/g, " ").trim();
    // Take the pointer off the item again, so the tooltip is not over the palette for whatever
    // the test does next.
    await page.mouse.move(0, 0);
    await expect(tooltip).toHaveCount(0, { timeout: slowed(10000) });
    return text;
}

// For a palette item that showed no tooltip: whether the item the pointer rested on is still the
// one in the palette (or was replaced), which pointer events it got, what is under the pointer
// now, and what tooltips the toolbox holds.
async function describePointerOverPaletteItem(
    toolbox: Frame,
    item: PaletteItem,
    hoverBox: IRect,
): Promise<string> {
    return toolbox
        .evaluate(
            ({ selector, box }) => {
                const items = Array.from(
                    document.querySelectorAll(selector),
                ) as Array<HTMLElement & { e2ePointerEvents?: string[] }>;
                const hovered = items.find((e) => e.e2ePointerEvents);
                const frame = window.frameElement!.getBoundingClientRect();
                const under = document.elementFromPoint(
                    box.x + box.width / 2 - frame.left,
                    box.y + box.height / 2 - frame.top,
                );
                const tooltips = Array.from(
                    document.querySelectorAll('[role="tooltip"]'),
                ).map((t) => (t as HTMLElement).innerText.trim() || "(empty)");
                return [
                    hovered
                        ? `The item hovered is still in the palette and got these pointer events: ${hovered.e2ePointerEvents!.join(", ") || "none"}.`
                        : `The item hovered is no longer in the palette (it has ${items.length} such items now): it was replaced after the pointer arrived.`,
                    `Under the pointer now: ${under ? `${under.tagName.toLowerCase()} in ${under.closest("[data-testid]")?.getAttribute("data-testid") ?? "nothing with a test id"}` : "nothing"}.`,
                    `Tooltips in the toolbox: ${tooltips.join("; ") || "none"}.`,
                    `The toolbox ${document.hasFocus() ? "has" : "does not have"} the focus.`,
                ].join(" ");
            },
            { selector: `[data-testid="palette-${item}"]`, box: hoverBox },
        )
        .catch((error) => `(Could not describe the palette: ${error}.)`);
}

/**
 * Choose one of the collection's languages on the Language submenu of the selected canvas
 * element's "..." menu, the way a person does: rest the pointer on Language, then click the
 * language. The element's text then shows that language alone, and Bloom adds a box for it when
 * the element had none. Waits until the menu has closed and the element is showing a box in that
 * language.
 *
 * The submenu offers only on a page with a custom layout (a cover made custom with
 * choosePageLayout), and only in a collection with more than one language. Its rows are the
 * languages' names as the collection gives them, and carry no localization id, so `languageName`
 * is the name the row shows, e.g. "Arabic"; `languageTag` is the language it stands for, e.g. "ar".
 */
export async function chooseCanvasElementLanguage(
    page: Page,
    languageName: string,
    languageTag: string,
): Promise<void> {
    await openCanvasElementSubmenu(
        page,
        "EditTab.Toolbox.ComicTool.Options.Language",
    );
    const submenu = canvasElementSubmenu(
        page,
        "EditTab.Toolbox.ComicTool.Options.Language",
    );
    const row = submenu.getByRole("menuitem", {
        name: languageName,
        exact: true,
    });
    if ((await row.count()) === 0) {
        const offered = (
            await submenu.getByRole("menuitem").allInnerTexts()
        ).map((label) => label.trim());
        throw new Error(
            `The Language submenu has no "${languageName}". It offers: ` +
                `${offered.join(", ") || "(nothing)"}.`,
        );
    }
    await clickSubmenuRowAndWaitForMenusToClose(
        page,
        row,
        `the language "${languageName}"`,
    );
    await expect(
        shownTextBoxOfActiveElement(page),
        `Choosing "${languageName}" did not leave the element showing its "${languageTag}" box.`,
    ).toHaveAttribute("lang", languageTag, { timeout: slowed(15000) });
}

/**
 * The names that the selected canvas element's Language submenu offers, in order. Opens the
 * submenu, reads it, and shuts the menus again (closeCanvasElementMenu).
 */
export async function getCanvasElementLanguageChoices(
    page: Page,
): Promise<string[]> {
    const languageMenu = "EditTab.Toolbox.ComicTool.Options.Language";
    await openCanvasElementSubmenu(page, languageMenu);
    const names = (
        await canvasElementSubmenu(page, languageMenu)
            .getByRole("menuitem")
            .allInnerTexts()
    ).map((label) => label.trim());
    await closeCanvasElementMenu(page);
    return names;
}

/**
 * Make all the text in the box that the selected canvas element is showing bold (makeAllTextBold).
 */
export async function makeCanvasElementTextBold(page: Page): Promise<void> {
    const box = shownTextBoxOfActiveElement(page);
    await realClick(box);
    await makeAllTextBold(box, "the selected canvas element");
}

/** One language's box of a canvas element's text, as getCanvasElementTextBoxes reports it. */
export interface ICanvasTextBox {
    /** The box's language tag, e.g. "ar". The never-edited template box is "z". */
    language: string;
    /** Whether the element is showing this box. */
    shown: boolean;
    /** The box's dir attribute, e.g. "rtl", or undefined when it has none. */
    dir?: string;
    /** Whether a CKEditor is attached to the box, which is what lets a person type and format in it. */
    hasEditor: boolean;
    /** The language name the box's language tag shows (data-languagetipcontent), if it has one. */
    languageTag?: string;
    /** The box's text. */
    text: string;
}

/**
 * The language boxes of the text in canvas element `index` (in document order, as canvasElement
 * counts), in the order they sit in the element.
 */
export async function getCanvasElementTextBoxes(
    page: Page,
    index: number,
): Promise<ICanvasTextBox[]> {
    return canvasElement(page, index)
        .locator(".bloom-translationGroup > .bloom-editable")
        .evaluateAll((boxes) => {
            const editors = Object.values(
                (
                    window as unknown as {
                        CKEDITOR?: {
                            instances: Record<
                                string,
                                { element?: { $: Element } }
                            >;
                        };
                    }
                ).CKEDITOR?.instances ?? {},
            );
            return boxes.map((box) => ({
                language: box.getAttribute("lang") ?? "",
                shown: box.classList.contains("bloom-visibility-code-on"),
                dir: box.getAttribute("dir") ?? undefined,
                hasEditor: editors.some((editor) => editor.element?.$ === box),
                languageTag:
                    box.getAttribute("data-languagetipcontent") ?? undefined,
                text: box.textContent ?? "",
            }));
        });
}

/**
 * Click into the box the selected canvas element is showing, the way a person does, and type
 * `text` at the end of what is there. Returns once Bloom has received the page with the text in
 * it, so a save straight after keeps it.
 *
 * Like typeInGroup, this inserts the text as one input, so it raises no key events, unless
 * `withKeys` asks for one real key press per character. Bloom fits a box's height to its text when
 * a key comes up in it, so a test of that fitting needs the keys.
 */
export async function typeInCanvasElement(
    page: Page,
    text: string,
    options: { withKeys?: boolean } = {},
): Promise<void> {
    const box = shownTextBoxOfActiveElement(page);
    await realClick(box);
    await box.press("End");
    if (options.withKeys) await page.keyboard.type(text);
    else await page.keyboard.insertText(text);
    await expect(
        box,
        `The text typed into the canvas element did not reach its box.`,
    ).toContainText(text, { timeout: slowed(15000) });
    await waitForBloomToHaveTyping(page, text);
}

/**
 * Type one more character at the caret in the selected canvas element's text box, with a real key
 * press, and return once Bloom has checked the box's height with that character in it. Call it
 * after typeInCanvasElement, which leaves the caret in the box.
 *
 * Bloom checks a box 100 ms after a key comes up in it (OverflowChecker.AddOverflowHandlers), and
 * nothing a correct Bloom changes says that it has done so for a box that was already too full. So
 * while the key is still down, which is after its character went in, this puts the mark
 * `thisOverflowingParent` on the box. Every check of a box starts by taking that mark off
 * (AdjustSizeAndMarkSelfOverflow), in the same turn in which it fits the canvas element's height,
 * so once the mark is gone a check has run on the text as it now is. The mark changes nothing
 * about the box's size. A box that Bloom finds running past a box around it gets the mark back,
 * so this is only for a box that stays inside its canvas element.
 */
export async function typeKeyAndWaitForHeightCheck(
    page: Page,
    key: string,
): Promise<void> {
    const kMark = "thisOverflowingParent";
    const box = shownTextBoxOfActiveElement(page);
    await expect(
        box,
        `The canvas element's text box does not have the focus, so "${key}" would go elsewhere.`,
    ).toBeFocused({ timeout: slowed(15000) });
    await page.keyboard.down(key);
    await box.evaluate((box, mark) => box.classList.add(mark), kMark);
    await page.keyboard.up(key);
    await expect
        .poll(
            () =>
                box.evaluate(
                    (box, mark) => box.classList.contains(mark),
                    kMark,
                ),
            {
                timeout: slowed(15000),
                message: `Bloom did not check the canvas element's text box after "${key}" was typed in it.`,
            },
        )
        .toBe(false);
}

/**
 * Have Bloom check the selected canvas element's height against its text now, and return once it
 * has, without changing the text. Bloom also checks each box on a timer after it is set up, so a
 * size read before any check may still change; one read after this does not, since every check of
 * the same text gives the same height.
 *
 * Clicks into the element's text box and presses Shift there: a key that types nothing, but whose
 * key-up Bloom answers with a check of that box (OverflowChecker.AddOverflowHandlers).
 *
 * The sign that the check ran is a mark on the box's parent, its translation group, put there
 * while the key is down: `childOverflowingThis`. A check of a box starts by taking that mark off
 * every element around the box (AdjustSizeAndMarkSelfOverflow), in the same turn in which it fits
 * the canvas element's height. Bloom checks only the box each group shows, so in this group only
 * this box's own check takes the mark off; the page-wide part of another box's check, which can
 * take off the mark that typeKeyAndWaitForHeightCheck uses, leaves this one alone. The mark is
 * put back only around a box that runs past its group, so this is for a box that fits in it.
 */
export async function waitForHeightCheckOfSelectedElement(
    page: Page,
): Promise<void> {
    const kMark = "childOverflowingThis";
    const box = shownTextBoxOfActiveElement(page);
    await realClick(box);
    await expect(
        box,
        "The canvas element's text box does not have the focus, so Shift would go elsewhere.",
    ).toBeFocused({ timeout: slowed(15000) });
    await page.keyboard.down("Shift");
    await box.evaluate(
        (box, mark) => box.parentElement!.classList.add(mark),
        kMark,
    );
    await page.keyboard.up("Shift");
    await expect
        .poll(
            () =>
                box.evaluate(
                    (box, mark) => box.parentElement!.classList.contains(mark),
                    kMark,
                ),
            {
                timeout: slowed(15000),
                message:
                    "Bloom did not check the canvas element's text box after Shift was pressed in it.",
            },
        )
        .toBe(false);
}

/**
 * Wait until the caret is in the box the selected canvas element is showing its text in, and fail
 * with `message` if it does not get there. While it is, the keys a person presses go to the text:
 * Bloom leaves a key alone when it comes from a text box (CanvasElementKeyboardProvider.ts).
 */
export async function expectCaretInSelectedCanvasElement(
    page: Page,
    message: string,
): Promise<void> {
    await expect(shownTextBoxOfActiveElement(page), message).toBeFocused({
        timeout: slowed(15000),
    });
}

/**
 * How many characters of the selected canvas element's text come before the caret, or -1 when the
 * caret is not in that text (see getCaretOffset).
 */
export async function getCaretOffsetInSelectedCanvasElement(
    page: Page,
): Promise<number> {
    return getCaretOffset(shownTextBoxOfActiveElement(page));
}

/** The box that the selected canvas element's text is showing. */
function shownTextBoxOfActiveElement(page: Page): Locator {
    return activeCanvasElement(page).locator(SHOWN_TEXT_BOX);
}

/** Within a canvas element, the language box of its text that it is showing. */
const SHOWN_TEXT_BOX =
    ".bloom-translationGroup > .bloom-editable.bloom-visibility-code-on";

/**
 * The box that canvas element `index` (in document order, as canvasElement counts) is showing its
 * text in. Unlike the selected element's box, this goes on naming the same box after Bloom has
 * rebuilt the page, as a change of page size does.
 */
export function canvasElementTextBox(page: Page, index: number): Locator {
    return canvasElement(page, index).locator(SHOWN_TEXT_BOX);
}

/**
 * The words in the box that canvas element `index` is showing. A space typed at the end of a box's
 * text goes in as a non-breaking one, so every run of white space, that one too, reads as one
 * space.
 */
export async function getCanvasElementText(
    page: Page,
    index: number,
): Promise<string> {
    const text = await canvasElementTextBox(page, index).innerText();
    return text.replace(/\s+/g, " ").trim();
}

/**
 * Whether the selected canvas element has Auto Height on: Bloom then makes the element as tall as
 * its text needs, as far as the canvas has room. It is on for a new speech bubble or text block.
 */
export async function getCanvasElementAutoHeight(page: Page): Promise<boolean> {
    return activeCanvasElement(page).evaluate(
        (element) => !element.classList.contains("bloom-noAutoHeight"),
    );
}

/**
 * Whether Bloom marks the canvas of the page being edited as having something in it that runs past
 * it (the `childOverflowingThis` class OverflowChecker.ts puts on the box overflowed).
 */
export async function isCanvasMarkedAsOverflowed(page: Page): Promise<boolean> {
    return canvas(page).evaluate((element) =>
        element.classList.contains("childOverflowingThis"),
    );
}

/**
 * One language's box of the text in canvas element `index` (in document order, as canvasElement
 * counts), shown or not.
 */
function canvasElementLanguageBox(
    page: Page,
    index: number,
    languageTag: string,
): Locator {
    return canvasElement(page, index).locator(
        `.bloom-translationGroup > .bloom-editable[lang="${languageTag}"]`,
    );
}

/**
 * Empty one language's box of the text in canvas element `index`, and type more lines into it than
 * the whole canvas has room for, ending each with a real Enter, as a person does. Returns the box.
 *
 * A canvas element grows to fit its text, up to the bottom of the canvas, and only then is its text
 * too much for it. It grows when Bloom checks the box, a moment after a key comes up, so how much
 * of the text fits at any moment of the typing depends on how fast it is typed. So, rather than
 * type until the text no longer fits, this types a number of lines worked out beforehand, enough
 * that the element could not fit them even if it filled the canvas. Whether Bloom then grew the
 * element, or marked the box, is the caller's question.
 */
export async function fillCanvasElementTextPastTheCanvas(
    page: Page,
    index: number,
    languageTag: string,
): Promise<Locator> {
    const box = canvasElementLanguageBox(page, index, languageTag);
    await emptyTextBox(box);
    const { height: canvasHeight } = await getCanvasRect(page);
    const { lineHeight } = await getTextBoxView(box);
    // Two lines more than the canvas could show, if the element began at its very top.
    const lines = Math.ceil(canvasHeight / lineHeight) + 2;
    for (let line = 1; line <= lines; line++) {
        await page.keyboard.insertText(`Line ${line}`);
        await box.press("Enter");
    }
    await expect(
        box,
        `The lines typed into the "${languageTag}" box did not all reach it.`,
    ).toContainText(`Line ${lines}`, { timeout: slowed(15000) });
    return box;
}

/**
 * Turn the selected canvas element's Auto Height on or off with the Auto Height command of its
 * "..." menu, which is a toggle, and wait until the element has the setting. Does nothing when the
 * element has it already.
 */
export async function setCanvasElementAutoHeight(
    page: Page,
    on: boolean,
): Promise<void> {
    if ((await getCanvasElementAutoHeight(page)) === on) return;
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.ComicTool.Options.AutoHeight",
    );
    await expect
        .poll(async () => getCanvasElementAutoHeight(page), {
            timeout: slowed(15000),
            message: `The Auto Height command did not turn Auto Height ${on ? "on" : "off"}.`,
        })
        .toBe(on);
}

/**
 * Whether the selected canvas element's "..." menu shows Auto Height as on, the way a person reads
 * it: the Auto Height command carries a tick, which Bloom shows only while the element's height is
 * automatic. Opens the menu to read it, and closes it again.
 */
export async function getAutoHeightShownInMenu(page: Page): Promise<boolean> {
    await openCanvasElementMenu(page);
    const row = editablePageFrame(page)
        .locator(
            `${MENU} li[data-testid="EditTab.Toolbox.ComicTool.Options.AutoHeight"]`,
        )
        .first();
    await row.waitFor({ state: "visible", timeout: slowed(30000) });
    const icons = row.locator("svg");
    const iconCount = await icons.count();
    if (iconCount !== 1)
        throw new Error(
            `The Auto Height command should have one icon, its tick; it has ${iconCount}.`,
        );
    const ticked = await icons
        .first()
        .evaluate((svg) => getComputedStyle(svg).visibility === "visible");
    await closeCanvasElementMenu(page);
    return ticked;
}

/**
 * Say where the navigation button at `index` on the page being edited takes a reader, the way a
 * person does: select it, choose Set Destination on its "..." menu, and choose `target` in the
 * Choose Link Target dialog that opens. Bloom keeps the destination on the canvas element, as its
 * data-href. Returns that destination, once the element has it.
 */
export async function setCanvasElementDestination(
    page: Page,
    index: number,
    target: LinkTarget,
): Promise<string> {
    await selectCanvasElement(page, index);
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.CanvasTool.SetDest",
    );
    const address = await chooseLinkTarget(page, target);
    await expect(
        canvasElement(page, index),
        "The navigation button did not get the destination chosen in the dialog.",
    ).toHaveAttribute("data-href", address, { timeout: slowed(15000) });
    return address;
}

/**
 * Choose the books that the book grid at `index` on the page being edited links to, the way a
 * person does: select the grid, choose "Choose books..." on its "..." menu, and in the Book Grid
 * Setup dialog that opens click each book, by id, and Add Book, then OK. Returns once the grid
 * holds a button for each book, in the order given.
 */
export async function chooseBooksForBookGrid(
    page: Page,
    index: number,
    bookIds: string[],
): Promise<void> {
    await selectCanvasElement(page, index);
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.CanvasTool.LinkGrid.ChooseBooks",
    );
    // Bloom shows the dialog from the workspace root (linkGrid.ts), so it is on `page`.
    const dialog = page.locator(
        '[role="dialog"]:has([data-testid="BookGridSetup.AddBook"])',
    );
    await expect(
        dialog,
        "The Book Grid Setup dialog did not open.",
    ).toBeVisible({ timeout: slowed(30000) });
    for (const bookId of bookIds) {
        await dialog
            .locator(`[data-testid="source-book-${bookId}"] .MuiCard-root`)
            .click();
        await dialog.locator('[data-testid="BookGridSetup.AddBook"]').click();
        await expect(
            dialog.locator(`[data-testid="target-book-${bookId}"]`),
            `Add Book did not put the book ${bookId} in the grid's list of links.`,
        ).toHaveCount(1, { timeout: slowed(15000) });
    }
    await dialog.locator('[data-testid="dialog-ok"]').click();
    await expect(
        dialog,
        "The Book Grid Setup dialog did not close when OK was pressed.",
    ).toHaveCount(0, { timeout: slowed(30000) });
    await expect
        .poll(
            () =>
                canvasElement(page, index)
                    .locator(".bloom-link-grid .bloom-bookButton")
                    .evaluateAll((buttons) =>
                        buttons.map((b) =>
                            b.getAttribute("data-bloom-book-id"),
                        ),
                    ),
            {
                timeout: slowed(15000),
                message: "The book grid does not link to the books chosen.",
            },
        )
        .toEqual(bookIds);
}
