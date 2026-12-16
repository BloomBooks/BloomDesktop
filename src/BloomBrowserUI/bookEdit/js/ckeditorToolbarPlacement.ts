// Where Bloom puts CKEditor's selection toolbar (bold, italic, ... hyperlink) when CKEditor's own
// place for it is not above the text box that holds the selection. (The toolbars of canvas
// elements and inline images are another component, placed by toolbarPlacement.ts.)

/** How far, in pixels, the toolbar is put below the selected text when it cannot go above the box. */
export const kGapBelowSelection = 4;

/**
 * The top, in window pixels, at which to put the selection toolbar, or undefined to leave it
 * where CKEditor put it.
 *
 * CKEditor puts the toolbar above the box when there is room for it in the window; otherwise it
 * puts it below the box, or pins it to the top of the window, where it covers the box's first
 * line. When it is not above the box, Bloom moves it to just above the box. But when the page is
 * scrolled so that the box starts at the top of the window, just above the box is out of sight:
 * the toolbar can be neither seen nor clicked, and in the Edit tab whatever lies above the page
 * frame takes the clicks. Then a toolbar that CKEditor put below the box stays there, clear of the
 * box and in view; a pinned one goes just below the selected text instead, where it leaves the
 * selection uncovered. When that place too would run past the bottom of the window (a selection
 * that goes on below it), the toolbar stays pinned, which is always in view.
 *
 * All positions are in window pixels, from the top of the window.
 * @param barTop where CKEditor put the toolbar's top
 * @param barHeight the toolbar's height
 * @param box the top and bottom of the text box that holds the selection
 * @param getSelectionBottom gives the bottom of the selected text; called only when it is needed
 * @param windowHeight the height of the window
 */
export function selectionToolbarTop(
    barTop: number,
    barHeight: number,
    box: { top: number; bottom: number },
    getSelectionBottom: () => number,
    windowHeight: number,
): number | undefined {
    if (box.top - barTop >= 5) return undefined; // CKEditor put it above the box.
    const aboveBox = box.top - barHeight;
    if (aboveBox >= 0) return aboveBox;
    if (barTop >= box.bottom) return undefined; // CKEditor put it below the box.
    const belowSelection = getSelectionBottom() + kGapBelowSelection;
    return belowSelection + barHeight <= windowHeight
        ? belowSelection
        : undefined;
}
