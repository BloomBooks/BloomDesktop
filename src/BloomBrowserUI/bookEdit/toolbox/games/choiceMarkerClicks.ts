// On the Start tab of a multiple-choice page, the author marks a choice right or wrong by clicking
// the control that Games2027.less draws for it:
// - When the page shows radio buttons or checkboxes, that control is the choice's own radio button
//   or checkbox, which shows filled on the right answers.
// - When it does not, the control is a check in the choice's upper-left corner, which shows only
//   while the mouse is over the page.
// Both are drawn as ::before pseudo-elements, so nothing here is ever in the page's DOM or saved.
// A click on a pseudo-element reaches its host (for a text choice, the paragraph, where the click
// would put the caret), so these listeners find the control from where the click is, in the
// capture phase on the window, before the canvas element manager or the text can see the press.

import { kMultipleChoiceActivity } from "./GameInfo";
import {
    kGameChoiceClass,
    toggleGameChoiceCorrect,
} from "./multipleChoiceAuthoring";

// Start listening for clicks on the controls that mark a choice right, in the window of this page.
// Calling it again while it is on adds no second listener. Like setActiveDragActivityTab, which
// calls it, it must run in the toolbox bundle, so that stopChoiceMarkerClicks removes the same
// listeners.
export function startChoiceMarkerClicks(page: HTMLElement): void {
    const win = page.ownerDocument.defaultView!;
    win.addEventListener("pointerdown", onPointerDown, { capture: true });
    win.addEventListener("mousedown", onMouseDown, { capture: true });
    win.addEventListener("mouseup", onMouseUpOrClick, { capture: true });
    win.addEventListener("click", onMouseUpOrClick, { capture: true });
    win.addEventListener("dblclick", onMouseUpOrClick, { capture: true });
}

// Stop what startChoiceMarkerClicks started.
export function stopChoiceMarkerClicks(page: HTMLElement): void {
    const win = page.ownerDocument.defaultView!;
    win.removeEventListener("pointerdown", onPointerDown, { capture: true });
    win.removeEventListener("mousedown", onMouseDown, { capture: true });
    win.removeEventListener("mouseup", onMouseUpOrClick, { capture: true });
    win.removeEventListener("click", onMouseUpOrClick, { capture: true });
    win.removeEventListener("dblclick", onMouseUpOrClick, { capture: true });
    pressedOnMarker = false;
}

// True from a press on a control until the click that ends it, so that the release and the click
// of that press reach nothing else either.
let pressedOnMarker = false;

function onPointerDown(event: PointerEvent): void {
    if (findChoiceWithMarkerAtEvent(event)) {
        // Not preventDefault: that would stop the mousedown, which is what marks the choice and
        // whose default would put the caret in the text.
        event.stopImmediatePropagation();
    }
}

function onMouseDown(event: MouseEvent): void {
    // A press whose click never came (the mouse was released outside the window) speaks for
    // nothing after it.
    pressedOnMarker = false;
    const choice = findChoiceWithMarkerAtEvent(event);
    if (!choice) {
        return;
    }
    // Stops the caret, text selection and focus, and keeps the press from the canvas element
    // manager, so it neither selects nor drags the canvas element.
    event.preventDefault();
    event.stopImmediatePropagation();
    pressedOnMarker = true;
    toggleGameChoiceCorrect(choice);
}

function onMouseUpOrClick(event: MouseEvent): void {
    if (!pressedOnMarker) {
        return;
    }
    if (event.type !== "mouseup") {
        // The click (or, after a second press, the dblclick) is the last event of the press.
        pressedOnMarker = event.type === "click" && event.detail >= 2;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
}

function findChoiceWithMarkerAtEvent(
    event: MouseEvent,
): HTMLElement | undefined {
    if (event.button !== 0) {
        return undefined;
    }
    // A selected choice's corner resize handle partly covers its corner check. A press on the
    // check still goes to the check, so this does not give way to the handles (.bloom-ui); the
    // handle can still be dragged by its part outside the check.
    const doc = (event.currentTarget as Window).document;
    const page = doc.querySelector<HTMLElement>(
        `.bloom-page[data-activity="${kMultipleChoiceActivity}"]`,
    );
    if (!page) {
        return undefined;
    }
    return findChoiceWithMarkerAt(page, event.clientX, event.clientY);
}

// The answer choice whose right-answer control is at (clientX, clientY), if the page is a
// multiple-choice page on the Start tab and that control is showing there. Where two controls
// overlap, the one of the choice later in the page wins, since it is drawn on top.
export function findChoiceWithMarkerAt(
    page: HTMLElement,
    clientX: number,
    clientY: number,
): HTMLElement | undefined {
    if (
        page.getAttribute("data-activity") !== kMultipleChoiceActivity ||
        !page.parentElement?.classList.contains("drag-activity-start")
    ) {
        return undefined;
    }
    const choices = Array.from(
        page.querySelectorAll<HTMLElement>(
            `.bloom-canvas-element.${kGameChoiceClass}`,
        ),
    ).reverse();
    return choices.find((choice) =>
        getMarkerHosts(choice).some((host) => {
            const rect = getBeforeRect(host);
            return (
                !!rect &&
                clientX >= rect.left &&
                clientX <= rect.right &&
                clientY >= rect.top &&
                clientY <= rect.bottom
            );
        }),
    );
}

// The elements whose ::before may draw the choice's control: the choice itself (the corner check,
// and the radio button or checkbox of a picture, video or rectangle), and, for a text choice, the
// first paragraph of the first language showing (its radio button or checkbox). See .choice-marker
// in Games2027.less.
function getMarkerHosts(choice: HTMLElement): HTMLElement[] {
    const firstParagraph = choice.querySelector<HTMLElement>(
        ":scope > .bloom-translationGroup > .bloom-editable.bloom-visibility-code-on > p:first-of-type",
    );
    return firstParagraph ? [choice, firstParagraph] : [choice];
}

// Where the host's ::before is drawn, in client coordinates, or undefined if it draws none. The
// ::before is absolutely positioned, so its offsets are from the padding box of its host (the
// canvas element is absolutely positioned, and Games2027.less makes the paragraph relative). The page
// may be scaled, so lengths from its style are multiplied by the host's scale.
function getBeforeRect(host: HTMLElement): DOMRect | undefined {
    const style = host.ownerDocument.defaultView!.getComputedStyle(
        host,
        "::before",
    );
    if (
        style.display === "none" ||
        style.content === "none" ||
        style.content === "normal" ||
        style.position !== "absolute"
    ) {
        return undefined;
    }
    const left = parseFloat(style.left);
    const top = parseFloat(style.top);
    const width = parseFloat(style.width);
    const height = parseFloat(style.height);
    if ([left, top, width, height].some((n) => isNaN(n))) {
        return undefined;
    }
    const hostRect = host.getBoundingClientRect();
    const scale = host.offsetWidth ? hostRect.width / host.offsetWidth : 1;
    return new DOMRect(
        hostRect.left + (host.clientLeft + left) * scale,
        hostRect.top + (host.clientTop + top) * scale,
        width * scale,
        height * scale,
    );
}
