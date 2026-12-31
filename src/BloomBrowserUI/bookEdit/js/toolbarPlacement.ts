// How Bloom places the toolbar of a selected canvas element and of a selected inline image. Both
// are the same component (CanvasElementContextControls), placed the same way: centred in a box of
// a fixed width, a fixed gap below what they act on, or above it when there is no room below.
// Below, a toolbar also clears the buttons that each table around what it acts on draws under
// the table's lowest cells.

/** How far, in pixels, a toolbar is placed from the frame of what it acts on. */
export const kToolbarGap = 11;

/** A toolbar is centred in a box this wide, in unscaled pixels: wider than a toolbar ever is. */
export const kToolbarBoxWidth = 300;

/**
 * About how tall a toolbar is, in unscaled pixels, used until it has been drawn and can be
 * measured.
 */
export const kEstimatedToolbarHeight = 30;

/**
 * Whether a toolbar goes above what it acts on rather than below it: on the side it prefers if it
 * fits in the window there, otherwise on the other side if it fits there. When neither side fits,
 * it stays on the side it prefers. All positions are in viewport pixels.
 */
export function toolbarGoesAbove(
    prefersAbove: boolean,
    topIfBelow: number,
    topIfAbove: number,
    toolbarHeight: number,
    viewportHeight: number,
): boolean {
    const fitsAbove = topIfAbove >= 0;
    const fitsBelow = topIfBelow + toolbarHeight <= viewportHeight;
    return fitsAbove === fitsBelow ? prefersAbove : fitsAbove;
}

/**
 * How far below its lowest cell a table reaches with the controls that the bloom-table
 * library draws there, in screen pixels (the library draws them on the page's body, outside the
 * page's zoom): the table pill and the "Add row at the bottom edge" button sit in a band 8px
 * below the cells, and both are 20px tall. A toolbar goes below the whole band, or it lands on
 * top of those two and a press meant for either of them hits a toolbar button instead.
 */
export const kTableChromeBandHeight = 28;

/**
 * Where a toolbar that would start at `top` has to start instead, so that it does not overlap
 * the controls that each table around `element` draws in the band below its cells (a
 * picture or an inline image in a bottom-row cell, for example). The toolbar is drawn above
 * those controls, so a toolbar in that band would hide the table's "Table menu" and "Add row"
 * buttons. A toolbar that would overlap that band goes below it. Tables are checked from the
 * innermost out, so that a table nested in a bottom-row cell of another table clears both bands.
 */
export function getTopClearOfEnclosingTablesChrome(
    top: number,
    element: HTMLElement | undefined,
    toolbarHeight: number,
): number {
    let table = element?.parentElement?.closest<HTMLElement>(".bloom-table");
    while (table) {
        const cellsBottom = getBottomOfCells(table);
        const bandBottom = cellsBottom + kTableChromeBandHeight;
        if (top < bandBottom && top + toolbarHeight > cellsBottom) {
            top = bandBottom + kToolbarGap;
        }
        table = table.parentElement?.closest<HTMLElement>(".bloom-table");
    }
    return top;
}

// The bottom of a table's lowest displayed cell, where the bloom-table library starts the band of
// its bottom controls. A table that fills a taller Change Layout section reaches below its cells,
// so the table's own box counts only when no cell is displayed.
function getBottomOfCells(table: HTMLElement): number {
    let bottom = -Infinity;
    for (const child of Array.from(table.children)) {
        if (!child.classList.contains("bloom-cell")) continue;
        const rect = child.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0)
            bottom = Math.max(bottom, rect.bottom);
    }
    return Number.isFinite(bottom)
        ? bottom
        : table.getBoundingClientRect().bottom;
}
