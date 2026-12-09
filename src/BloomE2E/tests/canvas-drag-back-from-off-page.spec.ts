// A canvas element that a person is dragging keeps following the pointer after the pointer has gone
// off the page and come back, for as long as the button is held. Bloom gets the pointer's moves
// only while the pointer is over the canvas (the canvas's mousemove listener in
// CanvasElementPointerInteractions.ts), so while the pointer is off the page the element stays where
// the last move over the canvas put it. Until BL-14067, Bloom also ended the drag as soon as the
// pointer left the canvas, so that the element no longer followed the pointer when it came back.
//
// Automates "Dragging Breaks At Box Edge" (Test Case ID 723).

import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { editablePageFrame, makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    clearCanvasElementSelection,
    dragPointerTo,
    expectCanvasElementSelected,
    getCanvasRect,
    getRect,
} from "../helpers/canvasElements";
import { getPageScale } from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { type IRect } from "../helpers/geometry";
import { waitForClickToSettle } from "../helpers/realClick";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-drag-back-from-off-page",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * How far Bloom may put a dragged element from where the pointer says, in the page's own pixels:
 * its grid and guides snap the element to them (gridSize in CanvasSnapProvider.ts is 10).
 */
const kSnapTolerance = 10;

/** How far past the page's side the pointer goes, in screen pixels. */
const kPastPage = 30;

type Side = "left" | "right";

/** The rect's place and size, rounded, for messages. */
function describe(rect: IRect): string {
    return `x ${Math.round(rect.x)}, y ${Math.round(rect.y)}, ${Math.round(rect.width)}x${Math.round(rect.height)}`;
}

/**
 * Where the pointer goes when it leaves the page across `side`: kPastPage beyond the page's side,
 * level with `y`. On the left that is over Bloom's page list, outside the frame that shows the page.
 */
async function pointOffPage(
    page: Page,
    side: Side,
    y: number,
): Promise<{ x: number; y: number }> {
    const pageBox = await getRect(
        editablePageFrame(page).locator(".bloom-page").first(),
        "the page being edited",
    );
    const x =
        side === "right"
            ? pageBox.x + pageBox.width + kPastPage
            : pageBox.x - kPastPage;
    const windowWidth = await page.evaluate(() => window.innerWidth);
    expect(
        x > 0 && x < windowWidth,
        `Sanity check: the point ${kPastPage} pixels off the page's ${side} side, at x ` +
            `${Math.round(x)}, should be in Bloom's window, which is ${windowWidth} wide.`,
    ).toBe(true);
    return { x, y };
}

/**
 * Press on the speech bubble at `index`, drag it off the page across `side`, check that it stopped
 * there, bring the pointer back to the middle of the canvas without letting go, check that the bubble
 * came back with it, and let go.
 */
async function dragOffPageAndBack(
    page: Page,
    index: number,
    side: Side,
): Promise<void> {
    const element = canvasElement(page, index);
    // With nothing selected, a press on the bubble picks it up rather than placing a caret in it.
    await clearCanvasElementSelection(page);
    const scale = await getPageScale(element);
    const tolerance = kSnapTolerance * scale + 2;
    const canvasBox = await getCanvasRect(page);
    const start = await getRect(element, "the speech bubble");
    // A quarter of the way in from its side away from `side`, and a third of the way down, clear of
    // its tail and of the middle, where a selected element's controls sit.
    const grab = {
        x:
            side === "right"
                ? start.x + start.width / 4
                : start.x + (start.width * 3) / 4,
        y: start.y + start.height / 3,
    };
    const grabOffset = { x: grab.x - start.x, y: grab.y - start.y };

    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    try {
        const offPage = await pointOffPage(page, side, grab.y);
        await dragPointerTo(page, grab, offPage);

        const stopped = await getRect(element, "the speech bubble");
        const pastEdge =
            side === "right"
                ? stopped.x + stopped.width > canvasBox.x + canvasBox.width
                : stopped.x < canvasBox.x;
        expect(
            pastEdge,
            `With the pointer off the page across its ${side} side, the speech bubble should have ` +
                `followed it past the canvas's ${side} edge; it is at ${describe(stopped)}, the ` +
                `canvas at ${describe(canvasBox)}.`,
        ).toBe(true);

        // It stays where it stopped while the pointer moves about off the page.
        await dragPointerTo(page, offPage, {
            x: offPage.x,
            y: offPage.y + 40,
        });
        const stillStopped = await getRect(element, "the speech bubble");
        expect(
            Math.abs(stillStopped.x - stopped.x) +
                Math.abs(stillStopped.y - stopped.y),
            `With the pointer moving about off the page, the speech bubble should have stayed at ` +
                `${describe(stopped)}; it went to ${describe(stillStopped)}.`,
        ).toBeLessThanOrEqual(1);

        // Back to the middle of the canvas, with the button still held.
        const middle = {
            x: canvasBox.x + canvasBox.width / 2,
            y: canvasBox.y + canvasBox.height / 2,
        };
        await dragPointerTo(page, { x: offPage.x, y: offPage.y + 40 }, middle);
        const back = await getRect(element, "the speech bubble");
        const expected = {
            x: middle.x - grabOffset.x,
            y: middle.y - grabOffset.y,
        };
        expect(
            Math.abs(back.x - expected.x) <= tolerance &&
                Math.abs(back.y - expected.y) <= tolerance,
            `With the button still held, the speech bubble should have come back with the pointer ` +
                `to the middle of the canvas, held where it was grabbed, at about x ` +
                `${Math.round(expected.x)}, y ${Math.round(expected.y)}; it is at ${describe(back)}.`,
        ).toBe(true);
    } finally {
        await page.mouse.up();
    }
    await waitForClickToSettle(editablePageFrame(page));

    const dropped = await getRect(element, "the speech bubble");
    expect(
        dropped.x >= canvasBox.x - 1 &&
            dropped.y >= canvasBox.y - 1 &&
            dropped.x + dropped.width <= canvasBox.x + canvasBox.width + 1 &&
            dropped.y + dropped.height <= canvasBox.y + canvasBox.height + 1,
        `Let go in the middle of the canvas, the speech bubble should be wholly on the canvas ` +
            `(${describe(canvasBox)}); it is at ${describe(dropped)}.`,
    ).toBe(true);
    await expectCanvasElementSelected(
        element,
        "The speech bubble that was just dragged should be selected.",
    );
}

test("A speech bubble dragged off the page follows the pointer back onto it while the button is held [Test Case ID 723]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const { index } = await addCanvasPageWithElement(page, "speech");
        await expectCanvasElementSelected(
            canvasElement(page, index),
            "Bloom did not select the speech bubble it had just added.",
        );
        for (const side of ["right", "left"] as Side[]) {
            await step(
                `Drag the speech bubble off the page's ${side} side and back without letting go`,
                async () => {
                    await dragOffPageAndBack(page, index, side);
                },
            );
        }
        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
