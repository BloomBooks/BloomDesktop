// The part of the Edit tab's page frame a person can see. In the live Edit tab, a bar of controls
// is fixed across the top of the frame (AbovePageControls.tsx) and the page scrolls under it, so
// anything that has to be seen must stay below it.

/** Marks the container of the controls shown above the page as the bar fixed across the top. */
export const kControlsBarClass = "bloom-controls-bar";

/** The part of the window that can be seen, in viewport pixels. */
export interface IVisibleArea {
    top: number;
    bottom: number;
    right: number;
}

/**
 * The part of this document's window a person can see: below the bar of controls, when there is
 * one, and inside the window. The bar is one of the body's own children, so only those are
 * searched, rather than the whole document, which with all the pages showing can be large.
 */
export function getVisibleArea(doc: Document): IVisibleArea {
    const bar = Array.from(doc.body.children).find((child) =>
        child.classList.contains(kControlsBarClass),
    );
    return {
        top: bar ? bar.getBoundingClientRect().bottom : 0,
        bottom: doc.documentElement.clientHeight,
        right: doc.documentElement.clientWidth,
    };
}
