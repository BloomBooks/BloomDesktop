// The toolbar of a selected speech bubble goes above the bubble when its tail points below it, so
// that it does not cover the tail. When the bubble is at the top of the page there may be no room
// above it, because the page frame starts at the top edge of the page. The toolbar must still be
// where a person can see and click it (BL-17530).
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    activeCanvasElement,
    addCanvasPageWithElement,
    dragPaletteItemOntoCanvas,
    expectCanvasElementToolbarShownBesideElement,
    getCanvasElementToolbarSide,
    getCanvasRect,
    selectCanvasElement,
    waitForCanvasElementToolbar,
} from "../helpers/canvasElements";
import { setShowTail } from "../helpers/canvasToolOptions";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setPageSize } from "../helpers/pageSize";
import { dragTailTip, drawingPointOnScreen } from "../helpers/speechBubbleTail";

test.use({
    collectionSpec: {
        name: "canvas-bubble-toolbar-at-page-top",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

// Make a book with a canvas page of the given size, and select a speech bubble on it whose top is
// about 12 pixels from the top of the canvas.
async function makePageWithBubbleAtTop(
    page: Page,
    size: string,
): Promise<void> {
    await makeBookFromTemplate(page, "Basic Book");
    await setPageSize(page, size);
    await addCanvasPageWithElement(page, "speech");
    await waitForCanvasElementToolbar(page);

    // Sanity check: in the middle of the page, the toolbar is above the bubble, in view.
    const inMiddle = await getCanvasElementToolbarSide(page);
    expect(inMiddle.side).toBe("above");
    expect(inMiddle.inView).toBe(true);

    const bubbleHeight = inMiddle.frame.height;
    const canvasRect = await getCanvasRect(page);
    const index = await dragPaletteItemOntoCanvas(page, "speech", {
        xFraction: 0.5,
        yFraction: (12 + bubbleHeight / 2) / canvasRect.height,
    });
    await selectCanvasElement(page, index);
    await waitForCanvasElementToolbar(page);
}

for (const size of ["A5Portrait", "Device16x9Landscape"]) {
    test(`the toolbar of a speech bubble at the top of a ${size} page shows in full`, async ({
        bloomApp,
    }) => {
        const page = bloomApp.page;
        await makePageWithBubbleAtTop(page, size);
        await expectCanvasElementToolbarShownBesideElement(
            page,
            `After a speech bubble was dropped at the top of a ${size} page`,
        );
    });
}

test("the toolbar below a speech bubble's tail keeps clear of the tail when its tip is dragged down", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makePageWithBubbleAtTop(page, "Device16x9Landscape");
    await expect
        .poll(async () => (await getCanvasElementToolbarSide(page)).side)
        .toBe("below");
    const before = await getCanvasElementToolbarSide(page);

    const tail = await dragTailTip(page, activeCanvasElement(page), -100, 40);

    const tip = await drawingPointOnScreen(page, tail.tipX, tail.tipY);
    // Sanity check: the tip is now lower than the top of where the toolbar was.
    expect(tip.y).toBeGreaterThan(before.toolbar.y);
    await expect
        .poll(async () => (await getCanvasElementToolbarSide(page)).toolbar.y, {
            message: "The toolbar did not move below the dragged tail.",
        })
        .toBeGreaterThan(tip.y);
    expect((await getCanvasElementToolbarSide(page)).inView).toBe(true);
});

test("the toolbar below a speech bubble's tail moves up to the bubble when Show Tail is turned off", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makePageWithBubbleAtTop(page, "Device16x9Landscape");
    const gapBelowBubble = async () => {
        const { frame, toolbar } = await getCanvasElementToolbarSide(page);
        return toolbar.y - (frame.y + frame.height);
    };
    await expect
        .poll(async () => (await getCanvasElementToolbarSide(page)).side)
        .toBe("below");
    const gapWithTail = await gapBelowBubble();

    await setShowTail(page, false);

    await expect
        .poll(gapBelowBubble, {
            message: "The toolbar stayed where the tail had been.",
        })
        .toBeLessThan(gapWithTail - 5);
    expect((await getCanvasElementToolbarSide(page)).side).toBe("below");
});
