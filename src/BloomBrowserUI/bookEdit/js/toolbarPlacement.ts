// How Bloom places the toolbar of a selected canvas element and of a selected inline image. Both
// are the same component (CanvasElementContextControls), placed the same way: centred in a box of
// a fixed width, a fixed gap below what they act on, or above it when there is no room below.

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
