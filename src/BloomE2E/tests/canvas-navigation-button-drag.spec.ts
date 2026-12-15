// A navigation button on a Canvas page (the picture button, the label button and the
// picture-with-label button from the Canvas tool's Navigation section) moves exactly as far as the
// pointer drags it, whether it was selected before the press or not, at 100% and at 150% zoom.
// These buttons are the only canvas elements with padding, and a drag that measures where the
// button was grabbed from inside that padding carries the button the padding's width further than
// the pointer went (BL-17199).
//
// Ctrl is held through every drag, so that Bloom's grid does not move the button on to a grid line
// and hide how far the drag itself took it.

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    clearCanvasElementSelection,
    dragCanvasElementBy,
    ensureCanvasElementSelected,
    type PaletteItem,
} from "../helpers/canvasElements";
import {
    expectMovedExactly,
    getElementSize,
    getPageScale,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { setZoom } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "canvas-navigation-button-drag",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kButtons: { item: PaletteItem; what: string }[] = [
    { item: "navigation-image-button", what: "the picture button" },
    { item: "navigation-label-button", what: "the label button" },
    {
        item: "navigation-image-with-label-button",
        what: "the picture-with-label button",
    },
];

/**
 * Where the button is dropped, as a fraction of the canvas: up and to the left, so that the drags
 * below, which move it down and to the right, keep it on the canvas.
 */
const kDropAt = { xFraction: 0.3, yFraction: 0.3 };

/**
 * Drag `button`, selected or not, `dx`, `dy` screen pixels with Ctrl held, and check that it moved
 * exactly with the pointer and kept its size.
 */
async function expectDragMovesWithPointer(
    page: Page,
    button: Locator,
    what: string,
    dx: number,
    dy: number,
): Promise<void> {
    await button.evaluate((e) =>
        e.scrollIntoView({ block: "center", inline: "center" }),
    );
    const scale = await getPageScale(button);
    const before = await getElementSize(button);
    await page.keyboard.down("Control");
    try {
        await dragCanvasElementBy(page, dx, dy, button);
    } finally {
        await page.keyboard.up("Control");
    }
    expectMovedExactly(
        what,
        { before, after: await getElementSize(button) },
        dx,
        dy,
        scale,
    );
}

for (const { item, what } of kButtons) {
    test(`${what} moves exactly as far as the pointer drags it, selected or not, at 100% and 150% zoom (BL-17199)`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(240000));
        await makeBookFromTemplate(page, "Basic Book");
        const errors = watchForScriptErrors(page);
        try {
            let index = -1;
            let button: Locator = canvasElement(page, 0);

            await step(`A Canvas page with ${what} on it`, async () => {
                index = (await addCanvasPageWithElement(page, item, kDropAt))
                    .index;
                button = canvasElement(page, index);
            });

            await step(
                `${what}, not selected, moves with the pointer at 100%`,
                async () => {
                    await clearCanvasElementSelection(page);
                    expect(
                        await getPageScale(button),
                        "test setup: at 100% zoom one page pixel should be one screen pixel",
                    ).toBeCloseTo(1, 1);
                    await expectDragMovesWithPointer(
                        page,
                        button,
                        `${what} (not selected)`,
                        30,
                        30,
                    );
                },
            );

            await step(
                `${what}, selected, moves with the pointer at 100%`,
                async () => {
                    await ensureCanvasElementSelected(page, index, what);
                    await expectDragMovesWithPointer(
                        page,
                        button,
                        `${what} (selected)`,
                        41,
                        23,
                    );
                },
            );

            await step(`${what} moves with the pointer at 150%`, async () => {
                await setZoom(page, 150);
                try {
                    expect(
                        await getPageScale(button),
                        "test setup: at 150% zoom the page should be drawn half as large again",
                    ).toBeCloseTo(1.5, 1);
                    await ensureCanvasElementSelected(page, index, what);
                    await expectDragMovesWithPointer(
                        page,
                        button,
                        `${what} at 150%`,
                        45,
                        30,
                    );
                } finally {
                    await setZoom(page, 100);
                }
            });

            expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
        } finally {
            errors.stop();
        }
    });
}
