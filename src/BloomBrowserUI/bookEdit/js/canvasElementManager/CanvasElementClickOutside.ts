import { getBloomCanvas } from "./CanvasElementPositioning";

// Clears the active canvas element when the user clicks in the page document outside any
// bloom-canvas and outside the UI that works on the active element.
// (We don't use a blur event for this because we don't want to unset the active element for
// clicks outside the content window, e.g., on the toolbox controls, or even in a debug window.
// These event handlers are attached to the page frame document.)

let clearActiveElement: () => void = () => {};

// The element that the last mousedown in the document went to.
let mouseDownTarget: EventTarget | undefined;

/**
 * Start clearing the active canvas element, by calling clear, when the user clicks in the
 * document outside the canvas. Calling it again while it is on adds no second listener.
 */
export function startClearingActiveElementOnClickOutside(
    doc: Document,
    clear: () => void,
): void {
    clearActiveElement = clear;
    // Capture phase, so that a handle's own mousedown handler can't hide it from us.
    doc.addEventListener("mousedown", onMouseDownRememberTarget, {
        capture: true,
    });
    doc.addEventListener("click", onClickClearActiveElement);
}

/**
 * Stop what startClearingActiveElementOnClickOutside started.
 */
export function stopClearingActiveElementOnClickOutside(doc: Document): void {
    doc.removeEventListener("mousedown", onMouseDownRememberTarget, {
        capture: true,
    });
    doc.removeEventListener("click", onClickClearActiveElement);
    mouseDownTarget = undefined;
}

function onMouseDownRememberTarget(event: MouseEvent): void {
    mouseDownTarget = event.target ?? undefined;
}

function onClickClearActiveElement(event: MouseEvent): void {
    // Each mousedown speaks only for the click that follows it. A click that comes with no
    // mousedown of its own (Enter on a focused button, or code calling click()) is judged by its
    // target alone.
    const downTarget = mouseDownTarget;
    mouseDownTarget = undefined;
    // After a drag, the browser sends the click to the nearest common ancestor of where the
    // mouse went down and where it came up. A drag that starts on a handle or in a canvas and
    // ends outside it (in the page margin, or on the element's own toolbar) therefore sends its
    // click to something like the .bloom-page or the body. That is the end of a drag, not a
    // click outside, so it must not clear the active element (BL-17170), any more than a click on
    // the canvas or on that UI does.
    if (keepsActiveElement(event.target) || keepsActiveElement(downTarget)) {
        return;
    }
    // If we clicked in the document outside a Comical picture
    // we don't want anything Comical to be active.
    clearActiveElement();
}

// True if a click on (or a mousedown on) this target should leave the active canvas element as
// it is, because the target is in a bloom-canvas or in UI that works on the active element.
function keepsActiveElement(target?: EventTarget | null): boolean {
    const element = target as Element | undefined;
    if (!element?.closest) {
        // About the only other possibility is that it's the top-level document.
        // If that's the target, we didn't click in a bloom-canvas or button.
        return false;
    }
    if (element.classList.contains("MuiBackdrop-root")) {
        return true; // we clicked outside a popup menu to close it. Don't mess with focus.
    }
    if (getBloomCanvas(element) || element.closest(".source-copy-button")) {
        // We have other code to handle setting and clearing Comical handles
        // if the click is inside a Comical area.
        // BL-9198 We also have code (in BloomSourceBubbles) to handle clicks on source bubble
        // copy buttons.
        return true;
    }
    // clicking things in here (such as menu item in the pull-down, or a prompt dialog) should not
    // clear the active element. CKEditor adds the toolbar that formats the selected text of a
    // canvas element (B, I, U...), and the panels of its buttons, to the end of the body, all
    // with the class "cke"; a click there works on the element's text, so it must leave the
    // element selected, with its text's focus and selection (BL-17205).
    return !!(
        element.closest("#canvas-element-control-frame") ||
        element.closest("#canvas-element-context-controls") ||
        element.closest(".MuiMenu-list") ||
        element.closest(".above-page-control-container") ||
        element.closest(".MuiDialog-container") ||
        element.closest("[data-target-of]") ||
        element.closest(".cke")
    );
}
