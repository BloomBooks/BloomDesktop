// Move a canvas element by pressing on it and dragging it, one step at a time, so that a test can
// stop with the button still down and read what Bloom shows while the element is held.
//
// dragCanvasElementBy in canvasElements.ts makes a whole drag at once. A test of the red alignment
// lines needs to look while the button is down, because CanvasGuideProvider.ts draws them only
// during a drag and takes them away when the button comes up; getGuidesShown in canvasResize.ts
// reads them.

import { type Locator, type Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import { editablePageFrame } from "./bookMaking";
import { type IHeldHandle, moveHeldHandle } from "./canvasResize";
import { waitForClickToSettle } from "./realClick";

/**
 * Press the mouse button on `element`, at `at` (fractions of its width and height from its
 * top-left corner), and keep it down. Move it with moveHeldElement, and let go with
 * page.mouse.up().
 *
 * Unselect the element first (clearCanvasElementSelection in canvasElements.ts). A press on a text
 * element that is already being typed in puts the caret in its text instead of moving it
 * (isMouseEventAlreadyHandled in CanvasElementPointerInteractions.ts).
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
    const box = await element.boundingBox({ timeout: slowed(30000) });
    if (!box) throw new Error("The canvas element has no on-screen box.");
    const x = Math.round(box.x + box.width * at.xFraction);
    const y = Math.round(box.y + box.height * at.yFraction);
    await page.mouse.move(x, y);
    await page.mouse.down();
    return { x, y };
}

/**
 * Move an element held by pressToMove to `dx`, `dy` screen pixels from where it was pressed, in
 * steps, as a hand does, and wait until Bloom has put it where the pointer ended.
 *
 * Bloom moves the element once per animation frame and ignores a mousemove that comes while a
 * frame is pending (handleMouseMoveDragCanvasElement in CanvasElementPointerInteractions.ts), and
 * mouseup ends the drag without applying it, so the last of the steps may be dropped. Once no
 * frame is pending, this steps a pixel away from the end point and back, each move handled in a
 * frame of its own.
 */
export async function moveHeldElement(
    page: Page,
    held: IHeldHandle,
    dx: number,
    dy: number,
): Promise<void> {
    const frame = editablePageFrame(page);
    await moveHeldHandle(page, held, dx, dy);
    await waitForClickToSettle(frame);
    await page.mouse.move(held.x + dx - 1, held.y + dy);
    await waitForClickToSettle(frame);
    await page.mouse.move(held.x + dx, held.y + dy);
    await waitForClickToSettle(frame);
}
