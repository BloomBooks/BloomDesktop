// No canvas element can be dragged so far off its canvas that it cannot be got back. However far a
// person drags a speech bubble, caption, text block or picture past an edge of the canvas, Bloom
// stops it with a strip of it still on the canvas (minCanvasElementVisible in
// CanvasElementManager.ts), and a press on that strip picks it up again and drags it back.
//
// Automates "Bubble Stays Recoverable" (Test Case ID 342).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame, makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvas,
    canvasElement,
    clearCanvasElementSelection,
    deleteCanvasElement,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    getCanvasRect,
    type PaletteItem,
} from "../helpers/canvasElements";
import {
    getElementSize,
    getPageScale,
    type IElementSize,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { waitForClickToSettle } from "../helpers/realClick";
import { watchForScriptErrors } from "../helpers/scriptErrors";

test.use({
    collectionSpec: {
        name: "canvas-element-stays-recoverable",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * How much of a canvas element Bloom keeps on its canvas, in the page's own pixels
 * (minCanvasElementVisible in CanvasElementManager.ts).
 */
const kMinVisible = 10;
/** Bloom's grid, in the page's own pixels (gridSize in CanvasSnapProvider.ts). */
const kGrid = 10;
/** How far past the canvas's edge the pointer goes, in screen pixels. */
const kOvershoot = 40;
/** How far apart the pointer's moves are during a drag, in screen pixels. */
const kStep = 3;

type Edge = "left" | "right" | "top" | "bottom";

/** The kinds of element the Canvas tool's palette makes that a person drags about on a page. */
const kKinds: { item: PaletteItem; what: string }[] = [
    { item: "speech", what: "speech bubble" },
    { item: "caption", what: "caption" },
    { item: "none", what: "text block" },
    { item: "image", what: "picture" },
];

/**
 * Where on the canvas to drop each kind before it is dragged off an edge: near that edge, so that
 * the element and the edge it goes over are on screen together even in a short window.
 */
const kDropNear: Record<Edge, { xFraction: number; yFraction: number }> = {
    left: { xFraction: 0.25, yFraction: 0.3 },
    right: { xFraction: 0.75, yFraction: 0.3 },
    top: { xFraction: 0.5, yFraction: 0.2 },
    bottom: { xFraction: 0.5, yFraction: 0.8 },
};

/** The canvas's size, in the page's own pixels, as Bloom measures it to keep elements on it. */
async function getCanvasSize(
    page: Page,
): Promise<{ width: number; height: number }> {
    return canvas(page).evaluate((e) => ({
        width: e.clientWidth,
        height: e.clientHeight,
    }));
}

/**
 * How much of the element lies on the canvas across `edge`, in the page's own pixels: for "left",
 * how far its right side is inside the canvas's left side, and so on. Negative when it is off the
 * canvas altogether.
 */
function visibleAcross(
    edge: Edge,
    size: IElementSize,
    canvasSize: { width: number; height: number },
): number {
    switch (edge) {
        case "left":
            return size.left + size.clientWidth;
        case "right":
            return canvasSize.width - size.left;
        case "top":
            return size.top + size.clientHeight;
        case "bottom":
            return canvasSize.height - size.top;
    }
}

/**
 * Scroll the page so that the canvas's `edge` is on screen, with room past it for the pointer. Only
 * the top and bottom edges need it: the page is narrower than the window, but in a short window a
 * portrait page is taller.
 */
async function bringEdgeIntoView(page: Page, edge: Edge): Promise<void> {
    if (edge === "left" || edge === "right") return;
    await canvas(page).evaluate((e, which) => {
        const pageWindow = e.ownerDocument.defaultView;
        if (!pageWindow)
            throw new Error("The page being edited has no window.");
        const rect = e.getBoundingClientRect();
        const edgeY = which === "top" ? rect.top : rect.bottom;
        // A third of the way down for the top edge, two thirds for the bottom one, which leaves
        // the element dropped near that edge on screen as well.
        const wantedY =
            which === "top"
                ? pageWindow.innerHeight / 3
                : (pageWindow.innerHeight * 2) / 3;
        pageWindow.scrollBy(0, edgeY - wantedY);
    }, edge);
}

/**
 * Move the pointer, with the button held, to (x, y) in small steps, as a person's drag does, and
 * let Bloom act on where it ended before the caller releases the button.
 *
 * Bloom moves a dragged element once per animation frame, for the first pointer move of that frame,
 * and ignores the moves that come while that frame is pending (handleMouseMoveDragCanvasElement in
 * CanvasElementPointerInteractions.ts). Steps sent faster than frames can therefore leave the
 * element where an earlier step put it. So once the steps are done, this waits for a frame to pass
 * and moves the pointer a pixel further, which Bloom then handles on its own, and waits for that
 * frame as well, as a person's hand coming to rest does.
 */
async function dragPointerTo(
    page: Page,
    from: { x: number; y: number },
    to: { x: number; y: number },
): Promise<void> {
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    await page.mouse.move(to.x, to.y, {
        steps: Math.max(1, Math.ceil(distance / kStep)),
    });
    const pageFrame = editablePageFrame(page);
    await waitForClickToSettle(pageFrame);
    await page.mouse.move(
        to.x + Math.sign(to.x - from.x),
        to.y + Math.sign(to.y - from.y),
    );
    await waitForClickToSettle(pageFrame);
}

/** Where on the screen a locator is drawn; throws naming it when it has none. */
async function screenBox(
    locator: Locator,
    what: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await locator.boundingBox({ timeout: 30000 });
    if (!box) throw new Error(`The ${what} has no on-screen box.`);
    return box;
}

/**
 * Drag the element at `index` off the canvas across `edge`, as far as a person can: press on it
 * just inside its side away from that edge, so that the whole element has to cross the edge before
 * the pointer does, and carry the pointer on past the edge. Nothing is selected when the press
 * comes, so the press moves the element rather than placing a caret in its text.
 */
async function dragOffEdge(
    page: Page,
    index: number,
    edge: Edge,
): Promise<void> {
    const element = canvasElement(page, index);
    await clearCanvasElementSelection(page);
    await bringEdgeIntoView(page, edge);
    const box = await screenBox(element, "canvas element");
    const canvasBox = await getCanvasRect(page);
    // Four pixels in from the trailing side, and a third of the way along it, clear of where the
    // resize handles of a selected element sit.
    const inset = 4;
    let from: { x: number; y: number };
    let to: { x: number; y: number };
    switch (edge) {
        case "left":
            from = { x: box.x + box.width - inset, y: box.y + box.height / 3 };
            to = { x: canvasBox.x - kOvershoot, y: from.y };
            break;
        case "right":
            from = { x: box.x + inset, y: box.y + box.height / 3 };
            to = { x: canvasBox.x + canvasBox.width + kOvershoot, y: from.y };
            break;
        case "top":
            from = { x: box.x + box.width / 3, y: box.y + box.height - inset };
            to = { x: from.x, y: canvasBox.y - kOvershoot };
            break;
        case "bottom":
            from = { x: box.x + box.width / 3, y: box.y + inset };
            to = { x: from.x, y: canvasBox.y + canvasBox.height + kOvershoot };
            break;
    }
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await dragPointerTo(page, from, to);
    await page.mouse.up();
}

/**
 * Get the element at `index` back from beyond `edge`, as a person would: press on the strip of it
 * that is still on the canvas, and drag it back in by its own size and a little more. Returns once
 * it is selected; the caller checks where it went.
 */
async function dragBackFromEdge(
    page: Page,
    index: number,
    edge: Edge,
): Promise<void> {
    const element = canvasElement(page, index);
    await clearCanvasElementSelection(page);
    await bringEdgeIntoView(page, edge);
    const scale = await getPageScale(element);
    const size = await getElementSize(element);
    const canvasBox = await getCanvasRect(page);
    const box = await screenBox(element, "canvas element");
    // The middle of the strip, a third of the way along it.
    const half = (kMinVisible / 2) * scale;
    const back = {
        x: (size.clientWidth + 2 * kGrid) * scale,
        y: (size.clientHeight + 2 * kGrid) * scale,
    };
    let from: { x: number; y: number };
    let to: { x: number; y: number };
    switch (edge) {
        case "left":
            from = { x: canvasBox.x + half, y: box.y + box.height / 3 };
            to = { x: from.x + back.x, y: from.y };
            break;
        case "right":
            from = {
                x: canvasBox.x + canvasBox.width - half,
                y: box.y + box.height / 3,
            };
            to = { x: from.x - back.x, y: from.y };
            break;
        case "top":
            from = { x: box.x + box.width / 3, y: canvasBox.y + half };
            to = { x: from.x, y: from.y + back.y };
            break;
        case "bottom":
            from = {
                x: box.x + box.width / 3,
                y: canvasBox.y + canvasBox.height - half,
            };
            to = { x: from.x, y: from.y - back.y };
            break;
    }
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await dragPointerTo(page, from, to);
    await page.mouse.up();
    await expectCanvasElementSelected(
        element,
        `Pressing on the strip of the element left on the canvas past its ${edge} edge did ` +
            `not pick the element up.`,
    );
}

/**
 * Drop a `what` near `edge`, drag it off the canvas across that edge, check that Bloom kept a strip
 * of it on the canvas, drag it back by that strip, check that it is wholly on the canvas again, and
 * delete it, so that the next one has the canvas to itself.
 */
async function pushOffAndRecover(
    page: Page,
    item: PaletteItem,
    what: string,
    edge: Edge,
    index?: number,
): Promise<void> {
    const elementIndex =
        index ?? (await dragPaletteItemOntoCanvas(page, item, kDropNear[edge]));
    const element = canvasElement(page, elementIndex);
    // Bloom selects an element it has just added, and for a picture it may do so a moment after
    // the element appears. Wait for that, so that it cannot come after dragOffEdge has cleared
    // the selection and turn its press into a click on a selected element.
    await expectCanvasElementSelected(
        element,
        `Bloom did not select the ${what} it had just added.`,
    );
    const canvasSize = await getCanvasSize(page);

    await dragOffEdge(page, elementIndex, edge);
    let size = await getElementSize(element);
    const left = visibleAcross(edge, size, canvasSize);
    // Exactly Bloom's minimum: fewer would mean Bloom let it go further than it should, and more
    // would mean the drag stopped short of Bloom's limit, so that the check would not be about
    // the limit at all. The pointer went well past the edge, so only the limit can stop it.
    expect(
        Math.abs(left - kMinVisible),
        `After the ${what} was dragged past the canvas's ${edge} edge, Bloom should have kept ` +
            `exactly ${kMinVisible} pixels of it on the canvas; ${left} are (its place is ` +
            `${JSON.stringify(size)}, the canvas is ${canvasSize.width}x${canvasSize.height}).`,
    ).toBeLessThanOrEqual(0.5);
    await expect(
        element,
        `The ${what} dragged past the canvas's ${edge} edge should still be on the page.`,
    ).toBeVisible();

    await dragBackFromEdge(page, elementIndex, edge);
    size = await getElementSize(element);
    expect(
        size.left >= -1 &&
            size.top >= -1 &&
            size.left + size.clientWidth <= canvasSize.width + 1 &&
            size.top + size.clientHeight <= canvasSize.height + 1,
        `Dragging the ${what} back by the strip left on the canvas past its ${edge} edge ` +
            `should have brought it wholly onto the canvas; its place is ` +
            `${JSON.stringify(size)}, the canvas is ${canvasSize.width}x${canvasSize.height}.`,
    ).toBe(true);

    await deleteCanvasElement(page);
}

test("No canvas element can be dragged so far off its canvas that it cannot be dragged back [Test Case ID 342]", async ({
    page,
    step,
}) => {
    test.setTimeout(300000);
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const { index: firstIndex } = await addCanvasPageWithElement(
            page,
            "speech",
        );
        // The page frame scrolls; keep it from carrying anything over from the add.
        await editablePageFrame(page)
            .locator("html")
            .evaluate((e) => e.ownerDocument.defaultView?.scrollTo(0, 0));

        const edges: Edge[] = ["left", "right", "top", "bottom"];
        let first = true;
        for (const kind of kKinds) {
            for (const edge of edges) {
                await step(
                    `Drag a ${kind.what} off the canvas's ${edge} edge, then back`,
                    async () => {
                        await pushOffAndRecover(
                            page,
                            kind.item,
                            kind.what,
                            edge,
                            first ? firstIndex : undefined,
                        );
                        first = false;
                    },
                );
            }
        }

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
