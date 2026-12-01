// How Bloom places the toolbar of a selected canvas element and of a selected inline image. Both
// are the same component (CanvasElementContextControls), placed the same way: centred in a box of
// a fixed width, a fixed gap below what they act on, or above it when there is no room below.

import type { IVisibleArea } from "./visibleArea";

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
 * Whether a toolbar that normally sits below what it acts on should go above it instead: when
 * below would take it past the bottom of the visible area (getVisibleArea) and above keeps it
 * inside. All positions are in viewport pixels. When neither place fits, it stays below.
 */
export function toolbarFitsOnlyAbove(
    topIfBelow: number,
    topIfAbove: number,
    toolbarHeight: number,
    visible: IVisibleArea,
): boolean {
    return (
        topIfBelow + toolbarHeight > visible.bottom && topIfAbove >= visible.top
    );
}
