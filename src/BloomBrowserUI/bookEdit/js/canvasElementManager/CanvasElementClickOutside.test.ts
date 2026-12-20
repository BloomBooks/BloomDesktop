import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
    startClearingActiveElementOnClickOutside,
    stopClearingActiveElementOnClickOutside,
} from "./CanvasElementClickOutside";

// A page with a canvas holding a selected element: its control frame with a resize handle,
// and its toolbar, which (as in Bloom) is outside the .bloom-page. CKEditor adds the selection
// toolbar of the element's text (B, I, U...) and the panel of its text color button to the end of
// the body, outside the canvas too.
function setUpPageWithSelectedElement(): void {
    document.body.innerHTML = `
        <div id="page-scaling-container">
            <div class="bloom-page">
                <div class="marginBox">
                    <div class="bloom-canvas">
                        <div class="bloom-canvas-element" id="element1"></div>
                        <div id="canvas-element-control-frame">
                            <div class="bloom-ui-canvas-element-resize-handle bloom-ui-canvas-element-resize-handle-se"></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <div id="canvas-element-context-controls"><svg><path id="toolbar-icon"></path></svg></div>
        <div class="cke cke_reset_all cke_chrome cke_float">
            <div class="cke_inner"><span class="cke_top">
                <a class="cke_button cke_button__bold"><span class="cke_button_icon" id="bold-icon"></span></a>
                <a class="cke_button cke_button__italic"><span class="cke_button_icon" id="italic-icon"></span></a>
            </span></div>
        </div>
        <div class="cke cke_reset_all cke_panel" id="color-panel"></div>`;
}

function byQuery(selector: string): Element {
    const element = document.querySelector(selector);
    if (!element) {
        throw new Error(`The test page should have ${selector}`);
    }
    return element;
}

// What the browser sends for a press on one element and a release on another: mousedown and
// mouseup to those elements, then the click to their nearest common ancestor.
function pressAndRelease(
    downOn: Element,
    upOn: Element,
    clickOn: Element,
): void {
    downOn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    upOn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    clickOn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

const clear = vi.fn();

beforeEach(() => {
    clear.mockReset();
    setUpPageWithSelectedElement();
    startClearingActiveElementOnClickOutside(document, clear);
});

afterEach(() => {
    stopClearingActiveElementOnClickOutside(document);
    document.body.innerHTML = "";
});

describe("clearing the active canvas element on a click outside", () => {
    test("a click in the page margin clears it", () => {
        const page = byQuery(".bloom-page");

        pressAndRelease(page, page, page);

        expect(clear).toHaveBeenCalledTimes(1);
    });

    test("a click in the canvas does not clear it", () => {
        const element = byQuery("#element1");

        pressAndRelease(element, element, element);

        expect(clear).not.toHaveBeenCalled();
    });

    // BL-17170
    test("a handle drag released in the page margin does not clear it", () => {
        const handle = byQuery(".bloom-ui-canvas-element-resize-handle-se");
        // As Bloom's own handle handlers may; the press must still be seen.
        handle.addEventListener("mousedown", (e) => e.stopPropagation());
        const page = byQuery(".bloom-page");

        // The click goes to the .bloom-page, the common ancestor of the handle and the margin.
        pressAndRelease(handle, page, page);

        expect(clear).not.toHaveBeenCalled();
    });

    // BL-17170
    test("a handle drag released on the element's toolbar does not clear it", () => {
        const handle = byQuery(".bloom-ui-canvas-element-resize-handle-se");

        // The toolbar is outside the .bloom-page, so the click goes to the body.
        pressAndRelease(handle, byQuery("#toolbar-icon"), document.body);

        expect(clear).not.toHaveBeenCalled();
    });

    // BL-17205
    test("clicks on the text selection toolbar's buttons, one after another, do not clear it", () => {
        for (const icon of ["#bold-icon", "#italic-icon"]) {
            const button = byQuery(icon);
            pressAndRelease(button, button, button);
        }

        expect(clear).not.toHaveBeenCalled();
    });

    // BL-17205
    test("a click on the text color button's panel does not clear it", () => {
        const panel = byQuery("#color-panel");

        pressAndRelease(panel, panel, panel);

        expect(clear).not.toHaveBeenCalled();
    });

    test("a drag that starts in the margin and ends in the margin still clears it", () => {
        const page = byQuery(".bloom-page");
        const margin = byQuery(".marginBox");

        // First a handle drag that keeps the selection, so the next press must replace it.
        const handle = byQuery(".bloom-ui-canvas-element-resize-handle-se");
        pressAndRelease(handle, page, page);
        expect(clear).not.toHaveBeenCalled();

        pressAndRelease(page, margin, page);

        expect(clear).toHaveBeenCalledTimes(1);
    });

    test("a click with no mousedown of its own, after a handle drag, still clears it", () => {
        const handle = byQuery(".bloom-ui-canvas-element-resize-handle-se");
        const page = byQuery(".bloom-page");
        pressAndRelease(handle, page, page);
        expect(clear).not.toHaveBeenCalled();

        // As Enter on a focused button outside the canvas, or code calling click(), sends.
        page.dispatchEvent(new MouseEvent("click", { bubbles: true }));

        expect(clear).toHaveBeenCalledTimes(1);
    });

    test("after stopping, a click outside does nothing", () => {
        stopClearingActiveElementOnClickOutside(document);
        const page = byQuery(".bloom-page");

        pressAndRelease(page, page, page);

        expect(clear).not.toHaveBeenCalled();
    });
});
