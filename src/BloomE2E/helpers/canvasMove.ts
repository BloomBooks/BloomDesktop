// Move a canvas element by pressing on it and dragging it, one step at a time, so that a test can
// stop with the button still down and read what Bloom shows while the element is held.
//
// dragCanvasElementBy in canvasElements.ts makes a whole drag at once. A test of the red alignment
// lines needs to look while the button is down, because CanvasGuideProvider.ts draws them only
// during a drag and takes them away when the button comes up; getGuidesShown in canvasResize.ts
// reads them.

import { type Locator, type Page } from "@playwright/test";
import { canvas } from "./canvasElements";
import { type IHeldHandle } from "./canvasResize";
import { realClickAt } from "./realClick";

/**
 * Take every canvas element off the "being edited" footing by clicking the canvas just inside its
 * top-left corner, where a new Canvas page has only its background picture. That click selects
 * the background picture, so the next press on another element is a first press, which selects
 * it and starts a move. A press on a text element that is already being typed in would put the
 * caret in its text instead of moving it (isMouseEventAlreadyHandled in
 * CanvasElementPointerInteractions.ts).
 */
export async function clickCanvasBackground(page: Page): Promise<void> {
    const box = await canvas(page).boundingBox({ timeout: 30000 });
    if (!box) throw new Error("The canvas has no on-screen box.");
    await realClickAt(page, box.x + 4, box.y + 4);
}

/**
 * Press the mouse button on `element`, at `at` (fractions of its width and height from its
 * top-left corner), and keep it down. Move it with moveHeldHandle (canvasResize.ts), which moves
 * the pointer in steps, as a hand does, and let go with page.mouse.up().
 *
 * The default point is a quarter of the way in from the top-left corner, not the middle: a video
 * element has its play button in the middle, and the middle of a picture button holds its label.
 */
export async function pressToMove(
    page: Page,
    element: Locator,
    at: { xFraction: number; yFraction: number } = {
        xFraction: 0.25,
        yFraction: 0.25,
    },
): Promise<IHeldHandle> {
    const box = await element.boundingBox({ timeout: 30000 });
    if (!box) throw new Error("The canvas element has no on-screen box.");
    const x = Math.round(box.x + box.width * at.xFraction);
    const y = Math.round(box.y + box.height * at.yFraction);
    await page.mouse.move(x, y);
    await page.mouse.down();
    return { x, y };
}
