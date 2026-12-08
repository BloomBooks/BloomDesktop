// A drag of a canvas element's handle that ends off the canvas keeps the element selected.
//
// After a drag the browser sends a click to the nearest common ancestor of where the mouse went
// down and where it came up. When the mouse comes up off the canvas, in the page margin or on the
// element's own toolbar, that ancestor is outside every canvas, and Bloom used to take the click
// for a click outside and unselect the element (BL-17170).

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    expectCanvasElementSelected,
    getCanvasElementToolbarRect,
    getCanvasRect,
    selectCanvasElement,
} from "../helpers/canvasElements";
import { pressHandle, type ResizeHandle } from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { bottom, right, type IRect } from "../helpers/geometry";
import { chooseImageFile, cropImage } from "../helpers/images";
import { slowed } from "../fixtures/slowMode";

// The Canvas tool is a Pro feature, so the collection is on the Test enterprise subscription.
test.use({
    collectionSpec: {
        name: "canvas-handle-drag-released-off-canvas",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});
test.describe.configure({ timeout: slowed(240000) });

// A picture twice as wide as it is tall. Shipped with the suite. Only a real picture can be cropped.
const PICTURE_FILE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);

/**
 * Make a book with a Canvas page holding a selected picture at `at`, a placeholder unless
 * `pictureFile` names a real one, and return the picture's canvas element.
 */
async function addSelectedPicture(
    page: Page,
    at: { xFraction: number; yFraction: number },
    pictureFile?: string,
): Promise<Locator> {
    await makeBookFromTemplate(page, "Basic Book");
    const { index } = await addCanvasPageWithElement(page, "image", at);
    if (!pictureFile) return canvasElement(page, index);
    await chooseImageFile(page, pictureFile, canvasElement(page, index));
    return selectCanvasElement(page, index);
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

/** Press `handle`, drag it to 20 pixels beyond the canvas's right edge, and let go there. */
async function dragIntoRightMargin(
    page: Page,
    handle: ResizeHandle,
): Promise<void> {
    const held = await pressHandle(page, handle);
    const canvasRect = await getCanvasRect(page);
    const to = { x: right(canvasRect) + 20, y: held.y };
    expect(
        contains(canvasRect, to),
        "Sanity check: the drag should end outside the canvas",
    ).toBe(false);
    await releaseAt(page, to);
}

test("a resize released in the page margin keeps the picture selected", async ({
    page,
    step,
}) => {
    const element = (await step(
        "Put a picture near the canvas's right edge",
        () => addSelectedPicture(page, { xFraction: 0.75, yFraction: 0.4 }),
    ))!;

    await step("Drag its se corner out past the canvas and let go", () =>
        dragIntoRightMargin(page, { corner: "se" }),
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
    const element = (await step("Put a picture on the canvas", () =>
        addSelectedPicture(page, { xFraction: 0.25, yFraction: 0.3 }),
    ))!;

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

test("a crop or a move of the cropped picture released in the page margin keeps the picture selected", async ({
    page,
    step,
}) => {
    const element = (await step(
        "Put a real picture near the canvas's right edge",
        () =>
            addSelectedPicture(
                page,
                { xFraction: 0.75, yFraction: 0.4 },
                PICTURE_FILE,
            ),
    ))!;

    await step("Drag its east crop handle out past the canvas and let go", () =>
        dragIntoRightMargin(page, { side: "e" }),
    );
    await expectCanvasElementSelected(
        element,
        "A crop that ended in the page margin unselected the picture.",
    );

    await step(
        "Crop it, then drag its move handle out past the canvas and let go",
        async () => {
            await cropImage(page, "w", 20, element);
            await dragIntoRightMargin(page, { moveCrop: true });
        },
    );
    await expectCanvasElementSelected(
        element,
        "A move of the cropped picture that ended in the page margin unselected it.",
    );
});
