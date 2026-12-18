// The toolbar under a selected canvas element and the one under a selected inline image are divs on
// the body, outside the page, placed in the document's coordinates where the selection was. So
// anything that moves the page within the document, such as the All Pages view laying out its grid,
// leaves them behind until they are placed again. Each toolbar also chooses whether to sit below or
// above what it acts on by what fits in the window, so a scroll can change where it belongs too.
// (The canvas element's control frame is inside the page and moves with it; only the toolbars need
// placing again.)

import { theOneCanvasElementManager } from "./canvasElementManager/CanvasElementManager";
import { repositionSelectedInlineImageContextControls } from "./inlineImageInteractions";

/**
 * Places the toolbars of whatever is selected on the page again, after the page has moved within
 * the document or the window has scrolled.
 */
export function realignSelectionToolbars(): void {
    theOneCanvasElementManager?.repositionToolbar();
    repositionSelectedInlineImageContextControls(document);
}

/**
 * Places the toolbars again as the window scrolls, at most once per frame, so a toolbar that has
 * gone above its picture for lack of room below comes back below when scrolling makes room, and the
 * other way round.
 */
export function keepSelectionToolbarsPlacedWhileScrolling(): void {
    let frameRequested = false;
    window.addEventListener(
        "scroll",
        () => {
            if (frameRequested) return;
            frameRequested = true;
            window.requestAnimationFrame(() => {
                frameRequested = false;
                realignSelectionToolbars();
            });
        },
        { passive: true },
    );
}
