import { afterEach, describe, expect, it } from "vitest";
import {
    kInlineImageContextControlsId,
    positionInlineImageContextControls,
} from "./inlineImageInteractions";

// The window is this many pixels tall in every test.
const kViewportHeight = 1000;
// How tall the toolbar measures once it is drawn.
const kToolbarHeight = 26;

// jsdom does no layout, so give an element the rectangle a browser would report for it. Only the
// vertical placement matters to these tests.
function setRect(element: Element, top: number, height: number): void {
    element.getBoundingClientRect = () =>
        ({
            left: 100,
            width: 100,
            right: 200,
            top,
            height,
            bottom: top + height,
            x: 100,
            y: top,
            toJSON: () => ({}),
        }) as DOMRect;
}

// An inline image whose picture is `height` tall with its top at `top` in the window, and its
// toolbar, drawn and measurable.
function setUpSelectedInlineImage(
    top: number,
    height: number,
): { wrapper: HTMLElement; toolbar: HTMLElement } {
    document.body.innerHTML = `
        <div class="bloom-inlineImage"><img src="picture.png"></div>
        <div id="${kInlineImageContextControlsId}"></div>`;
    Object.defineProperty(document.documentElement, "clientHeight", {
        value: kViewportHeight,
        configurable: true,
    });
    const wrapper = document.querySelector(".bloom-inlineImage") as HTMLElement;
    setRect(wrapper.querySelector("img")!, top, height);
    const toolbar = document.getElementById(kInlineImageContextControlsId)!;
    setRect(toolbar, 0, kToolbarHeight);
    return { wrapper, toolbar };
}

describe("positionInlineImageContextControls", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("puts the toolbar below the picture when there is room", () => {
        const { wrapper, toolbar } = setUpSelectedInlineImage(300, 150);
        positionInlineImageContextControls(wrapper);
        expect(parseFloat(toolbar.style.top)).toBe(450 + 11);
    });

    it("puts the toolbar above the picture when below would run off the bottom of the window", () => {
        const { wrapper, toolbar } = setUpSelectedInlineImage(820, 150);
        // Sanity check: below, the toolbar would end past the bottom of the window.
        expect(970 + 11 + kToolbarHeight).toBeGreaterThan(kViewportHeight);
        positionInlineImageContextControls(wrapper);
        expect(parseFloat(toolbar.style.top)).toBe(820 - 11 - kToolbarHeight);
    });
});
