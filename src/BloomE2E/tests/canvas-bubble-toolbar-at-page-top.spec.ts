// The toolbar of a selected speech bubble goes above the bubble when its tail points below it, so
// that it does not cover the tail. When the bubble is at the top of the page there may be no room
// above it, because the page frame starts at the top edge of the page. The toolbar must still be
// where a person can see and click it (BL-17530).
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    dragPaletteItemOntoCanvas,
    getCanvasElementToolbarSide,
    getCanvasRect,
    selectCanvasElement,
    waitForCanvasElementToolbar,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "canvas-bubble-toolbar-at-page-top",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

for (const size of ["A5Portrait", "Device16x9Landscape"]) {
    test(`the toolbar of a speech bubble at the top of a ${size} page shows in full`, async ({
        bloomApp,
    }) => {
        const page = bloomApp.page;
        await makeBookFromTemplate(page, "Basic Book");
        await setPageSize(page, size);
        await addCanvasPageWithElement(page, "speech");
        await waitForCanvasElementToolbar(page);

        // Sanity check: in the middle of the page, the toolbar is above the bubble, in view.
        const inMiddle = await getCanvasElementToolbarSide(page);
        expect(inMiddle.side).toBe("above");
        expect(inMiddle.inView).toBe(true);

        // Drop another bubble so that its top is about 12 pixels from the top of the canvas.
        const canvasRect = await getCanvasRect(page);
        const index = await dragPaletteItemOntoCanvas(page, "speech", {
            xFraction: 0.5,
            yFraction: (12 + inMiddle.frame.height / 2) / canvasRect.height,
        });
        await selectCanvasElement(page, index);
        await waitForCanvasElementToolbar(page);

        await expect
            .poll(
                async () => (await getCanvasElementToolbarSide(page)).inView,
                {
                    message: `The toolbar of a speech bubble at the top of a ${size} page is not all in view.`,
                },
            )
            .toBe(true);
    });
}
