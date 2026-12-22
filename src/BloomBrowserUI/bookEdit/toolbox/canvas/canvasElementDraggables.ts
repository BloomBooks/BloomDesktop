// Helpers and constants related to draggable canvas elements used by Bloom games.
//
// Keep this module dependency-light so it can be used from toolbox and page bundles.

import { getTarget } from "bloom-player";

export const kDraggableIdAttribute = "data-draggable-id";

// True when a canvas element currently participates in draggable game behavior.
export const isDraggable = (canvasElement: Element | undefined): boolean => {
    return !!canvasElement?.getAttribute(kDraggableIdAttribute);
};

// Returns all draggable canvas elements within the given page/document root.
export const getAllDraggables = (page: HTMLElement | Document): Element[] => {
    return Array.from(page.querySelectorAll(`[${kDraggableIdAttribute}]`));
};

// The piece whose target this is: the inverse of bloom-player's getTarget, which gives the nth piece
// of an id its nth target when several targets share the id. For a target that holds several pieces,
// the first of them. Undefined for a target that no piece has.
export const getPieceOfTarget = (
    target: HTMLElement,
): HTMLElement | undefined => {
    const id = target.getAttribute("data-target-of");
    const page = target.closest<HTMLElement>(".bloom-page");
    if (!id || !page) {
        return undefined;
    }
    return (getAllDraggables(page) as HTMLElement[]).find(
        (piece) =>
            piece.getAttribute(kDraggableIdAttribute) === id &&
            // A target can hold a copy of its piece's content.
            !piece.closest("[data-target-of]") &&
            getTarget(piece) === target,
    );
};
