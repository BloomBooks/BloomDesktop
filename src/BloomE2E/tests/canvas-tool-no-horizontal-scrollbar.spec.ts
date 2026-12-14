// When the Bloom window is short, the Canvas tool's panel gets a vertical scroll bar, which takes
// width from the panel's content. The content must then fit the narrower panel: a horizontal
// scroll bar there scrolls nothing a person needs to see (BL-17483). The Navigation section of the
// palette is checked shut, as the tool opens, and open, since its row of buttons is the palette's
// widest.

import type { Frame } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    openCanvasTool,
    openCanvasToolNavigationSection,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { resizeWindow, restoreWindowSize } from "../helpers/windowSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-tool-no-horizontal-scrollbar",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** A page area short enough that the Canvas tool's panel needs a vertical scroll bar. */
const kShortWindow = { width: 1008, height: 420 };

/** The scrolling sizes of the Canvas tool's panel: the element that holds the tool's controls. */
async function getPanelScrollSizes(toolbox: Frame): Promise<{
    clientWidth: number;
    scrollWidth: number;
    clientHeight: number;
    scrollHeight: number;
} | null> {
    return toolbox.evaluate(() => {
        const toolRoot = document.querySelector(
            '.MuiAccordionDetails-root > [data-toolid="canvas"]',
        );
        const panel = toolRoot?.parentElement;
        if (!panel) return null;
        return {
            clientWidth: panel.clientWidth,
            scrollWidth: panel.scrollWidth,
            clientHeight: panel.clientHeight,
            scrollHeight: panel.scrollHeight,
        };
    });
}

for (const navigation of ["shut", "open"] as const) {
    test(`a short window gives the Canvas tool no horizontal scroll bar, Navigation ${navigation}`, async ({
        page,
    }) => {
        await makeBookFromTemplate(page, "Basic Book");
        await addCanvasPageWithElement(page, "speech");
        const toolbox = await openCanvasTool(page);
        if (navigation === "open") await openCanvasToolNavigationSection(page);

        await resizeWindow(page, kShortWindow);
        try {
            // Sanity check: the window is short enough that the panel scrolls vertically, so its
            // vertical scroll bar takes width from the content.
            await expect
                .poll(
                    async () => {
                        const sizes = await getPanelScrollSizes(toolbox);
                        return sizes
                            ? sizes.scrollHeight > sizes.clientHeight
                            : "no panel";
                    },
                    {
                        message:
                            "the Canvas tool's panel should need a vertical scroll bar in a short window",
                        timeout: slowed(10000),
                    },
                )
                .toBe(true);

            const sizes = await getPanelScrollSizes(toolbox);
            expect(
                sizes,
                "the Canvas tool's panel should be found",
            ).not.toBeNull();
            expect(
                sizes!.scrollWidth,
                "the Canvas tool's content should fit beside its vertical scroll bar, so the panel " +
                    "has nothing to scroll horizontally",
            ).toBeLessThanOrEqual(sizes!.clientWidth);
        } finally {
            await restoreWindowSize(page);
        }
    });
}
