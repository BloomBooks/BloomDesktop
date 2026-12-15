// Comic editing on a Canvas page while the page is zoomed out below 100%.
//
// Bloom draws the page smaller at such a zoom, but keeps every canvas element's place, size and
// tail in the page's own pixels. So each thing a person does with the mouse has to be turned from
// screen pixels into page pixels, and back again for the handles drawn over the element. When one
// of those conversions is wrong, a bubble lands away from where it was dropped, runs ahead of or
// behind the pointer, or its handles drift off it. This test drops a speech bubble, moves it with
// and without the grid, widens it, drags its tail and types in it at 75%, and checks that each
// lands where the pointer put it, that the handles stay on it, and that all of it is saved as it
// was made.
//
// Automates "Comic Editing While Zoomed" (Test Case ID 313).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    clearCanvasElementSelection,
    dragCanvasElementBy,
    dragCanvasElementSide,
    dragPaletteItemOntoCanvas,
    getActiveCanvasElementRect,
    getCanvasElementControlFrameRect,
    getCanvasElementText,
    getCanvasRect,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import {
    getElementSize,
    getPageScale,
    type IElementSize,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { describeRect, expectInside, sameEdge } from "../helpers/geometry";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { dragTailTip, readTail } from "../helpers/speechBubbleTail";
import { setZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-comic-editing-zoomed-out",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The zoom the test edits at: below 100%, and not a fraction that hides a rounding error. */
const kZoom = 75;

/** Bloom's grid, in the page's own pixels (gridSize in CanvasSnapProvider.ts). */
const kGrid = 10;

/** Where the bubble is dropped, as a fraction of the canvas: right of and below the middle, so
 * that a drop point scaled about the canvas's corner would land well away from it. */
const kDropAt = { xFraction: 0.6, yFraction: 0.5 };

/** The text typed into the bubble. */
const kText = "Seen from afar";

/**
 * How far the frame that carries a text bubble's handles reaches past each side of the bubble, in
 * the page's own pixels, so that the side handles do not cover the text (extraPadding in
 * alignControlFrameWithActiveElement, CanvasElementSelectionUi.ts).
 */
const kTextFramePadding = 3;

/**
 * Check that the frame carrying the selected bubble's handles lies over the bubble as it does at
 * 100%: the same top and height, and `kTextFramePadding` page pixels wider on each side, drawn at
 * the page's scale.
 */
async function expectHandlesOnBubble(page: Page, scale: number, when: string) {
    const frame = await getCanvasElementControlFrameRect(page);
    const bubble = await getActiveCanvasElementRect(page);
    const padding = kTextFramePadding * scale;
    const wanted = {
        x: bubble.x - padding,
        y: bubble.y,
        width: bubble.width + 2 * padding,
        height: bubble.height,
    };
    expect(
        sameEdge(frame.x, wanted.x) &&
            sameEdge(frame.y, wanted.y) &&
            sameEdge(frame.width, wanted.width) &&
            sameEdge(frame.height, wanted.height),
        `${when}, the frame that carries the handles of the bubble (${describeRect(bubble)}) ` +
            `should be at ${describeRect(wanted)}, and is at ${describeRect(frame)}.`,
    ).toBe(true);
}

/**
 * Move the selected element by `dx`, `dy` screen pixels, with Ctrl held when `ctrl` says so, and
 * return its size and place before and after, in the page's own pixels.
 */
async function moveBy(
    page: Page,
    element: Locator,
    dx: number,
    dy: number,
    ctrl: boolean,
): Promise<{ before: IElementSize; after: IElementSize }> {
    const before = await getElementSize(element);
    if (ctrl) await page.keyboard.down("Control");
    try {
        await dragCanvasElementBy(page, dx, dy);
    } finally {
        if (ctrl) await page.keyboard.up("Control");
    }
    return { before, after: await getElementSize(element) };
}

test("Comic editing at 75% zoom puts bubbles and tails where the pointer takes them [Test Case ID 313]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        let index = -1;
        let bubble: Locator = canvasElement(page, 0);
        let scale = 1;
        // Where the tail's tip was dragged to; the moves and edits after it leave it there.
        let tipAsDragged = { tipX: 0, tipY: 0 };

        await step(`A Canvas page drawn at ${kZoom}%`, async () => {
            await addPage(page, "Canvas");
            const [canvasPage] = await getContentPages(page);
            await goToPage(page, canvasPage.id);
            await setZoom(page, kZoom);
        });

        await step(
            "A speech bubble dropped on the zoomed-out page lands under the drop point, with its handles on it",
            async () => {
                index = await dragPaletteItemOntoCanvas(
                    page,
                    "speech",
                    kDropAt,
                );
                bubble = canvasElement(page, index);
                scale = await getPageScale(bubble);
                expect(
                    scale,
                    `At ${kZoom}% zoom the page should be drawn at ${kZoom / 100} of its size.`,
                ).toBeCloseTo(kZoom / 100, 2);
                await clearCanvasElementSelection(page);
                await selectCanvasElement(page, index);
                // Measured after selecting, which can scroll the page, so that the drop point and
                // the bubble are both read at the same scroll position.
                const canvasRect = await getCanvasRect(page);
                const dropPoint = {
                    x: canvasRect.x + canvasRect.width * kDropAt.xFraction,
                    y: canvasRect.y + canvasRect.height * kDropAt.yFraction,
                    width: 0,
                    height: 0,
                };
                expectInside(
                    dropPoint,
                    await getActiveCanvasElementRect(page),
                    "The point where the bubble was dropped",
                    "the new bubble",
                );
                await expectHandlesOnBubble(page, scale, "After the drop");
            },
        );

        await step(
            "Dragging the tail's tip moves it as far on the page as the pointer went",
            async () => {
                // This comes before the moves: a tail's tip stays where it points when its bubble
                // moves, and a move can leave the bubble's outline over the tip's handle, where a
                // press takes hold of the bubble instead.
                const before = await readTail(bubble);
                // In the page's own pixels; dragTailTip turns them into screen pixels.
                const dx = 48;
                const dy = 32;
                const after = await dragTailTip(page, bubble, dx, dy);
                // The pointer lands on whole screen pixels, and ComicalJS keeps the tip to
                // within a pixel of where the pointer let go of it.
                const tolerance = 1 / scale + 1;
                expect(
                    Math.abs(after.tipX - (before.tipX + dx)),
                    `The tail's tip should have moved from x ${before.tipX} to about ${before.tipX + dx}, and is at ${after.tipX}.`,
                ).toBeLessThanOrEqual(tolerance);
                expect(
                    Math.abs(after.tipY - (before.tipY + dy)),
                    `The tail's tip should have moved from y ${before.tipY} to about ${before.tipY + dy}, and is at ${after.tipY}.`,
                ).toBeLessThanOrEqual(tolerance);
                tipAsDragged = { tipX: after.tipX, tipY: after.tipY };
            },
        );

        await step(
            "Moving the bubble lands it on the grid, a screen distance turned into page pixels",
            async () => {
                const dx = 71;
                const dy = 46;
                const { before, after } = await moveBy(
                    page,
                    bubble,
                    dx,
                    dy,
                    false,
                );
                for (const [what, from, to, by] of [
                    ["left", before.left, after.left, dx],
                    ["top", before.top, after.top, dy],
                ] as const) {
                    expect(
                        to % kGrid,
                        `After a move without Ctrl, the bubble's ${what} (${to}) should be on the grid.`,
                    ).toBeCloseTo(0, 5);
                    // The grid can take it up to half a square either way from the pointer.
                    expect(
                        Math.abs(to - (from + by / scale)),
                        `Moving the bubble ${by} screen pixels at ${kZoom}% should move its ${what} about ${by / scale} page pixels, and moved it from ${from} to ${to}.`,
                    ).toBeLessThanOrEqual(kGrid / 2 + 1 / scale);
                }
                await expectHandlesOnBubble(page, scale, "After a move");
            },
        );

        await step(
            "With Ctrl held, the bubble moves exactly with the pointer",
            async () => {
                const dx = -53;
                const dy = -37;
                const { before, after } = await moveBy(
                    page,
                    bubble,
                    dx,
                    dy,
                    true,
                );
                // The pointer moves in whole screen pixels, so a page position can be off by
                // half of one of them.
                const tolerance = 0.5 / scale + 0.01;
                expect(
                    Math.abs(after.left - (before.left + dx / scale)),
                    `Moving the bubble ${dx} screen pixels with Ctrl at ${kZoom}% should move its left from ${before.left} to ${before.left + dx / scale}, and moved it to ${after.left}.`,
                ).toBeLessThanOrEqual(tolerance);
                expect(
                    Math.abs(after.top - (before.top + dy / scale)),
                    `Moving the bubble ${dy} screen pixels with Ctrl at ${kZoom}% should move its top from ${before.top} to ${before.top + dy / scale}, and moved it to ${after.top}.`,
                ).toBeLessThanOrEqual(tolerance);
                await expectHandlesOnBubble(
                    page,
                    scale,
                    "After a move with Ctrl",
                );
            },
        );

        await step(
            "Widening the bubble from its side handle follows the pointer",
            async () => {
                const before = await getElementSize(bubble);
                const dx = 45;
                await page.keyboard.down("Control");
                try {
                    await dragCanvasElementSide(page, "e", dx);
                } finally {
                    await page.keyboard.up("Control");
                }
                const after = await getElementSize(bubble);
                expect(
                    Math.abs(after.width - (before.clientWidth + dx / scale)),
                    `Dragging the bubble's right side ${dx} screen pixels with Ctrl at ${kZoom}% should widen it from ${before.clientWidth} to ${before.clientWidth + dx / scale}, and made it ${after.width}.`,
                ).toBeLessThanOrEqual(0.5 / scale + 0.01);
                expect(
                    Math.abs(after.left - before.left),
                    "Dragging the bubble's right side should leave its left edge where it was.",
                ).toBeLessThanOrEqual(0.5 / scale + 0.01);
                await expectHandlesOnBubble(page, scale, "After widening");
            },
        );

        await step("Typing in the zoomed-out bubble works", async () => {
            await typeInCanvasElement(page, kText);
            await expectHandlesOnBubble(page, scale, "After typing");
        });

        await step(
            "The bubble, its tail and its text are saved as they were made",
            async () => {
                const size = await getElementSize(bubble);
                const pageId = (await getContentPages(page))[0].id;
                const [cover] = await getPages(page);
                await goToPage(page, cover.id);
                await goToPage(page, pageId);
                const reloaded = canvasElement(page, index);
                const sizeAfter = await getElementSize(reloaded);
                for (const what of ["left", "top", "width"] as const)
                    expect(
                        sizeAfter[what],
                        `The bubble's ${what} should be saved as it was made at ${kZoom}%.`,
                    ).toBeCloseTo(size[what], 1);
                const tailAfter = await readTail(reloaded);
                expect(
                    [tailAfter.tipX, tailAfter.tipY],
                    `The tail's tip should be saved where it was dragged to at ${kZoom}%, which moving and widening the bubble does not change.`,
                ).toEqual([tipAsDragged.tipX, tipAsDragged.tipY]);
                expect(
                    await getCanvasElementText(page, index),
                    "The text typed at the zoom should be saved in the bubble.",
                ).toContain(kText);
            },
        );

        await step(
            "Back at 100%, the bubble is the same on the page and drawn larger",
            async () => {
                const size = await getElementSize(bubble);
                const onScreen = await bubble.boundingBox();
                await setZoom(page, 100);
                const sizeAt100 = await getElementSize(bubble);
                expect(
                    [sizeAt100.left, sizeAt100.top, sizeAt100.width],
                    "Changing the zoom should not change where the bubble is on the page.",
                ).toEqual([size.left, size.top, size.width]);
                const onScreenAt100 = await bubble.boundingBox();
                if (!onScreen || !onScreenAt100)
                    throw new Error("The bubble has no on-screen box.");
                expect(
                    onScreenAt100.width / onScreen.width,
                    `At 100% the bubble should be drawn ${100 / kZoom} times as wide as at ${kZoom}%.`,
                ).toBeCloseTo(100 / kZoom, 1);
            },
        );

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
