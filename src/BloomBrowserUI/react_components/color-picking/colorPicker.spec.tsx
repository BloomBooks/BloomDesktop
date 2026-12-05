import { act } from "react";
import * as ReactDOM from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { ColorPicker } from "./colorPicker";
import { IColorInfo } from "./colorSwatch";

// react-color works out the picked point from the element's bounding box and size, which jsdom
// leaves empty, so every element here reports a 100 x 100 box at the top left of the page.
const kBox = {
    left: 0,
    top: 0,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    right: 100,
    bottom: 100,
} as DOMRect;

describe("ColorPicker", () => {
    let root: ReactDOM.Root | undefined;

    beforeEach(() => {
        vi.spyOn(
            HTMLElement.prototype,
            "getBoundingClientRect",
        ).mockReturnValue(kBox);
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
            kBox.width,
        );
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(
            kBox.height,
        );
    });

    afterEach(() => {
        act(() => root?.unmount());
        root = undefined;
        removeTestRoot();
        vi.restoreAllMocks();
    });

    /** Shows a picker with transparency on `currentColor`, and returns what its onChange receives. */
    function showPicker(currentColor: IColorInfo): IColorInfo[] {
        const changes: IColorInfo[] = [];
        root = ReactDOM.createRoot(getTestRoot());
        act(() =>
            root!.render(
                <ColorPicker
                    transparency={true}
                    currentColor={currentColor}
                    swatchColors={[]}
                    onChange={(color) => changes.push(color)}
                />,
            ),
        );
        return changes;
    }

    /** Presses the mouse at (x, y), in pixels of the 100 x 100 box, on `element`. */
    function pressAt(element: Element, x: number, y: number) {
        act(() => {
            element.dispatchEvent(
                new MouseEvent("mousedown", {
                    bubbles: true,
                    clientX: x,
                    clientY: y,
                }),
            );
        });
    }

    function getElement(selector: string): Element {
        const element = getTestRoot().querySelector(selector);
        if (!element)
            throw new Error(`The color picker showed no ${selector} element`);
        return element;
    }

    const transparent: IColorInfo = { colors: ["transparent"], opacity: 0 };

    it("opens on a fully transparent color at 0%", () => {
        showPicker(transparent);

        expect(getElement(".alpha-slider-percentage").textContent).toBe("0%");
    });

    it("gives an opaque color for a pick in the saturation box on a fully transparent color", () => {
        const changes = showPicker(transparent);

        // The top right of the saturation box is the hue at full saturation and brightness:
        // red, since a transparent color has hue 0.
        pressAt(getElement(".saturation-black"), 100, 0);

        expect(changes).toEqual([
            { name: "", colors: ["#ff0000"], opacity: 1 },
        ]);
    });

    it("gives an opaque color for a pick in the hue slider on a fully transparent color", () => {
        const changes = showPicker(transparent);

        pressAt(getElement(".hue-horizontal"), 50, 5);

        // A transparent color is black, which keeps no hue, so the hue slider gives opaque black.
        expect(changes).toEqual([
            { name: "", colors: ["#000000"], opacity: 1 },
        ]);
    });

    it("keeps the opacity that the alpha slider gives, even fully transparent", () => {
        const changes = showPicker({ colors: ["#ff0000"], opacity: 1 });
        // The Alpha slider's own element, the one that listens for the mouse, holds its pointer
        // and comes last in the slider.
        const alphaSlider = getElement(".alpha-slider-track").firstElementChild!
            .lastElementChild!;

        pressAt(alphaSlider, 0, 5);

        expect(changes).toEqual([
            { name: "", colors: ["transparent"], opacity: 0 },
        ]);
    });
});
