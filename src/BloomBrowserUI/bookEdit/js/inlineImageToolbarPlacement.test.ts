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
// toolbar, drawn and measurable. With `tableBottom`, the image is in a cell of a table whose
// bottom edge is there, and whose cells end at `cellsBottom` (by default, the table's bottom).
function setUpSelectedInlineImage(
    top: number,
    height: number,
    tableBottom?: number,
    cellsBottom?: number,
): { wrapper: HTMLElement; toolbar: HTMLElement } {
    const image =
        '<div class="bloom-inlineImage"><img src="picture.png"></div>';
    document.body.innerHTML = `
        ${tableBottom === undefined ? image : `<div class="bloom-table"><div class="bloom-cell"><div class="bloom-editable">${image}</div></div></div>`}
        <div id="${kInlineImageContextControlsId}"></div>`;
    const table = document.querySelector(".bloom-table");
    if (table && tableBottom !== undefined) {
        setRect(table, 100, tableBottom - 100);
        setRect(
            table.querySelector(".bloom-cell")!,
            100,
            (cellsBottom ?? tableBottom) - 100,
        );
    }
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

    // The table draws its "Table menu" and "Add row" buttons in a 28px band below its cells,
    // under the toolbar of a picture in its bottom row.
    it("puts the toolbar of an image in a table's bottom row below the table's buttons", () => {
        const { wrapper, toolbar } = setUpSelectedInlineImage(300, 150, 455);
        positionInlineImageContextControls(wrapper);
        expect(parseFloat(toolbar.style.top)).toBe(455 + 28 + 11);
    });

    // A table that fills a taller Change Layout section reaches below its cells, and the table
    // draws its buttons below the cells, not below its own box.
    it("puts the toolbar below the table's buttons when the table reaches below its cells", () => {
        const { wrapper, toolbar } = setUpSelectedInlineImage(
            300,
            150,
            700,
            455,
        );
        positionInlineImageContextControls(wrapper);
        expect(parseFloat(toolbar.style.top)).toBe(455 + 28 + 11);
    });

    it("leaves the toolbar under the image when the table's buttons are well below it", () => {
        const { wrapper, toolbar } = setUpSelectedInlineImage(300, 150, 700);
        positionInlineImageContextControls(wrapper);
        expect(parseFloat(toolbar.style.top)).toBe(450 + 11);
    });
});
