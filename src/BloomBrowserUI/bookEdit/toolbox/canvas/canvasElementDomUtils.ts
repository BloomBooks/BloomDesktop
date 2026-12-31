// DOM helpers for working with bloom-canvas and bloom-canvas-element elements.
//
// Keep this module dependency-light so it can be used from either iframe bundle.

import {
    kCanvasElementClass,
    kHasCanvasElementClass,
    kImageContainerClass,
    kVideoContainerClass,
} from "./canvasElementConstants";

/** Whether this is a cover, the title page or another page that Bloom makes for the book. */
export const isXMatterPage = (page: Element): boolean =>
    page.classList.contains("bloom-frontMatter") ||
    page.classList.contains("bloom-backMatter");

// An xmatter page allows canvas elements only when the user has switched it to custom layout;
// in standard layout it has no way to hold one. Ordinary content pages always allow them.
// (A missing page counts as allowing them, since only xmatter pages restrict this.)
export const pageAllowsCanvasElements = (
    page: Element | null | undefined,
): boolean => {
    if (!page) {
        return true;
    }
    return (
        !isXMatterPage(page) || page.classList.contains("bloom-customLayout")
    );
};

// For use by bloomImages.ts and other code that needs to keep the bloom canvas class
// in sync with whether it currently contains any canvas elements.
export const updateCanvasElementClass = (bloomCanvas: HTMLElement) => {
    if (bloomCanvas.getElementsByClassName(kCanvasElementClass).length > 0) {
        bloomCanvas.classList.add(kHasCanvasElementClass);
    } else {
        bloomCanvas.classList.remove(kHasCanvasElementClass);
    }
};

/**
 * The canvas element's own content of `className`: a child of the canvas element, which is
 * where its picture, video or text box always sits. Content further down belongs to something
 * the canvas element holds. A picture in a table cell, for instance, has a canvas element of its
 * own inside the cell, so it must not make the canvas element holding the whole table act like a
 * picture: keep its aspect ratio when resized, offer cropping, or have the picture's crop
 * rewritten.
 */
export function getOwnCanvasElementContent(
    canvasElement: HTMLElement,
    className: string,
): HTMLElement | undefined {
    return Array.from(canvasElement.children).find((child) =>
        child.classList.contains(className),
    ) as HTMLElement | undefined;
}

/** Whether the canvas element has its own content of `className` (see getOwnCanvasElementContent). */
export function isCanvasElementWithClass(
    canvasElement: HTMLElement,
    className: string,
): boolean {
    return !!getOwnCanvasElementContent(canvasElement, className);
}

/** Whether the canvas element is a picture: it has its own image container. */
export function isPictureCanvasElement(canvasElement: HTMLElement): boolean {
    return isCanvasElementWithClass(canvasElement, kImageContainerClass);
}

/** Whether the canvas element is a video: it has its own video container. */
export function isVideoCanvasElement(canvasElement: HTMLElement): boolean {
    return isCanvasElementWithClass(canvasElement, kVideoContainerClass);
}
