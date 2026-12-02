// A drag of a canvas element's handle that ends off the canvas keeps the element selected.
//
// After a drag the browser sends a click to the nearest common ancestor of where the mouse went
// down and where it came up. When the mouse comes up off the canvas, in the page margin or on the
// element's own toolbar, that ancestor is outside every canvas, and Bloom used to take the click
// for a click outside and unselect the element (BL-17170).

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    expectCanvasElementSelected,
    getCanvasElementToolbarRect,
    getCanvasRect,
} from "../helpers/canvasElements";
import { pressHandle } from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { bottom, right, type IRect } from "../helpers/geometry";

// The Canvas tool is a Pro feature, so the collection is on the Test enterprise subscription.
test.use({
    collectionSpec: {
        name: "canvas-handle-drag-released-off-canvas",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});
test.describe.configure({ timeout: 240000 });

/** Make a book with a Canvas page holding a selected placeholder picture at `at`; return its index. */
async function addSelectedPicture(
    page: Page,
    at: { xFraction: number; yFraction: number },
): Promise<number> {
    await makeBookFromTemplate(page, "Basic Book");
    return (await addCanvasPageWithElement(page, "image", at)).index;
}

/** Move the held mouse to `to` in steps, as a person drags, and release it there. */
async function releaseAt(
    page: Page,
    to: { x: number; y: number },
): Promise<void> {
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
}

function contains(rect: IRect, point: { x: number; y: number }): boolean {
    return (
        point.x >= rect.x &&
        point.x <= right(rect) &&
        point.y >= rect.y &&
        point.y <= bottom(rect)
    );
}

test("a resize released in the page margin keeps the picture selected", async ({
    page,
    step,
}) => {
    const index = await step("Put a picture near the canvas's right edge", () =>
        addSelectedPicture(page, { xFraction: 0.75, yFraction: 0.4 }),
    );
    const element = canvasElement(page, index!);

    await step(
        "Drag its se corner out past the canvas and let go",
        async () => {
            const held = await pressHandle(page, { corner: "se" });
            const canvasRect = await getCanvasRect(page);
            // 20 pixels beyond the canvas's right edge, in the page margin.
            const to = { x: right(canvasRect) + 20, y: held.y + 10 };
            expect(
                contains(canvasRect, to),
                "Sanity check: the drag should end outside the canvas",
            ).toBe(false);
            await releaseAt(page, to);
        },
    );

    await expectCanvasElementSelected(
        element,
        "A resize that ended in the page margin unselected the picture.",
    );
});

test("a resize released on the picture's toolbar keeps the picture selected", async ({
    page,
    step,
}) => {
    const index = await step("Put a picture on the canvas", () =>
        addSelectedPicture(page, { xFraction: 0.25, yFraction: 0.3 }),
    );
    const element = canvasElement(page, index!);

    const releasedAt = await step(
        "Shrink it from its sw corner so that the mouse ends on the toolbar under it",
        async () => {
            const held = await pressHandle(page, { corner: "sw" });
            // A picture keeps its shape, so dragging its sw corner 25 pixels to the right also
            // raises its bottom edge by about that much (20 or 30, after snapping to the grid).
            // The mouse, which stays at the old bottom edge, then ends below the shrunken
            // picture, on the toolbar that Bloom puts just under it.
            const to = { x: held.x + 25, y: held.y };
            await releaseAt(page, to);
            return to;
        },
    );

    await expectCanvasElementSelected(
        element,
        "A resize that ended on the picture's toolbar unselected the picture.",
    );
    // Read once the picture is known to be selected: an unselected picture has no toolbar.
    expect(
        contains(await getCanvasElementToolbarRect(page), releasedAt!),
        "Sanity check: the drag should have ended on the picture's toolbar",
    ).toBe(true);
});
