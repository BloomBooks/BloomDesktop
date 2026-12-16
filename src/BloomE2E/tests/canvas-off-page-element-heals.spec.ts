// When Change Layout makes a canvas smaller, the tip of a speech bubble's tail aimed at the canvas's
// corner ends up beyond the canvas's new edge, where nobody could see or grab it. The bubble's own
// box stays on the canvas through the split, because the resize moves the canvas's elements to fit
// (adjustCanvasElementChildrenIfSizeChanged), but the tail's tip is not moved with it. Bloom heals
// that when it lays the page out for editing again: it keeps each element at least partly on the
// canvas and brings each tail's tip back inside (ensureCanvasElementsIntersectParent in
// CanvasElementManager.ts).
//
// Automates "Off-Page Canvas Element Heals" (Test Case ID 343).
//
// Positions are read in the canvas's own CSS pixels, the units of the element's inline style and of
// the tail spec ComicalJS saves, so the checks do not depend on the window size or the page zoom.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    getCanvasElementPlacement,
    getCanvasSize,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { kEdgeTolerance } from "../helpers/geometry";
import {
    chooseSectionType,
    setChangeLayoutMode,
    splitSection,
} from "../helpers/origami";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { dragTailTip, readTail } from "../helpers/speechBubbleTail";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-off-page-heals",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** How far inside the canvas's bottom right corner the tail's tip is aimed, in CSS pixels. */
const kCornerInset = 4;
/** Where the bubble is dropped, as a fraction of the canvas's height from its top. */
const kDropHeight = 0.85;
/** How far from the corner a dragged tip may land and still count as in the corner. */
const kCornerTolerance = 10;

test("A speech bubble whose tail Change Layout pushed off the canvas comes back onto it [Test Case ID 343]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const setUp = await step(
            "Add a speech bubble to a Canvas page, with its tail's tip in a corner of the canvas",
            async () => {
                const added = await addCanvasPageWithElement(page, "speech", {
                    xFraction: 0.5,
                    yFraction: kDropHeight,
                });
                const bubble = canvasElement(page, added.index);
                const size = await getCanvasSize(page);
                const tail = await readTail(bubble);
                const aimed = await dragTailTip(
                    page,
                    bubble,
                    size.width - kCornerInset - tail.tipX,
                    size.height - kCornerInset - tail.tipY,
                );
                expect(
                    Math.hypot(
                        size.width - aimed.tipX,
                        size.height - aimed.tipY,
                    ),
                    `The tail's tip should be in the canvas's bottom right corner ` +
                        `(${size.width}, ${size.height}); it is at (${aimed.tipX}, ${aimed.tipY}).`,
                ).toBeLessThan(kCornerTolerance);
                return { index: added.index, fullSize: size };
            },
        );
        if (!setUp) throw new Error("The setup step returned nothing.");
        const { index, fullSize } = setUp;

        const offPage = await step(
            "Turn on Change Layout and add a block below the canvas, so that the tail's tip is off the page",
            async () => {
                await setChangeLayoutMode(page, true);
                await splitSection(page, "bottom", 0);
                await chooseSectionType(page, "text", 1);
                const size = await getCanvasSize(page);
                expect(
                    size.height,
                    `Adding a block below the canvas should make the canvas shorter than ` +
                        `${fullSize.height}px.`,
                ).toBeLessThan(fullSize.height);
                // Without this the test could pass with nothing to heal.
                const tail = await readTail(canvasElement(page, index));
                expect(
                    tail.tipY,
                    `The tail's tip should now be below the shorter canvas (${size.height}px ` +
                        `high); it is at y=${tail.tipY}.`,
                ).toBeGreaterThan(size.height);
                return { splitSize: size, offPageTipY: tail.tipY };
            },
        );
        if (!offPage)
            throw new Error("The Change Layout step returned nothing.");
        const { splitSize, offPageTipY } = offPage;

        await step(
            "Turn Change Layout off and check that the bubble and its tail are on the canvas",
            async () => {
                await setChangeLayoutMode(page, false);
                // The page has been rebuilt, so this finds the bubble afresh in the new page.
                const bubble = canvasElement(page, index);
                const size = await getCanvasSize(page);
                // Measured against the height in Change Layout, not the full height: a canvas
                // that grew back even part of the way could hold the tip without any healing.
                expect(
                    size.height,
                    `The canvas should keep the ${splitSize.height}px height Change Layout gave it.`,
                ).toBeLessThanOrEqual(splitSize.height + kEdgeTolerance);
                const placement = await getCanvasElementPlacement(bubble);
                expect(
                    placement.left < size.width &&
                        placement.left + placement.width > 0 &&
                        placement.top < size.height &&
                        placement.top + placement.height > 0,
                    `The bubble should be on the ${size.width}x${size.height} canvas; it is at ` +
                        `${JSON.stringify(placement)}.`,
                ).toBe(true);
                const tail = await readTail(bubble);
                expect(
                    tail.tipX >= 0 &&
                        tail.tipX <= size.width &&
                        tail.tipY >= 0 &&
                        tail.tipY <= size.height,
                    `The tail's tip should be back on the ${size.width}x${size.height} canvas; ` +
                        `it is at (${tail.tipX}, ${tail.tipY}).`,
                ).toBe(true);
                expect(
                    tail.tipY,
                    `The tail's tip should have been moved up from y=${offPageTipY}, where Change ` +
                        "Layout left it.",
                ).toBeLessThan(offPageTipY);
            },
        );

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
