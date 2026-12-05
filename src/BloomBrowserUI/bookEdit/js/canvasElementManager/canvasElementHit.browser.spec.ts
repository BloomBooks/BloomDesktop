import { afterEach, describe, expect, it, vi } from "vitest";

// The toolbar is a React component whose hooks ask Bloom's server for things, and nothing here
// opens it.
vi.mock("./CanvasElementContextControls", () => ({
    renderCanvasElementContextControls: vi.fn(),
}));

// This import deliberately comes after the vi.mock call above.
import { Bubble, Comical } from "comicaljs";
import {
    CanvasElementPointerInteractions,
    ICanvasElementPointerInteractionsHost,
} from "./CanvasElementPointerInteractions";
import { CanvasSnapProvider } from "./CanvasSnapProvider";
import { CanvasGuideProvider } from "./CanvasGuideProvider";
import { kRotatedClass } from "./canvasElementRotation";

// Which canvas element a press on a bloom-canvas lands on, worked out by the real comicaljs over
// real layout, so this runs in the "browser" vitest project rather than jsdom.
//
// A child bubble shares its parent's comicaljs `level`; the two are one "family", told apart by
// `order`. The child comes later in the DOM, so it paints over its parent (BL-17204).

const kParent = { left: 40, top: 40, width: 240, height: 140 };
const kChild = { left: 110, top: 80, width: 100, height: 60 };

let bloomCanvas: HTMLElement | undefined;

afterEach(() => {
    if (bloomCanvas) {
        Comical.stopEditing();
        bloomCanvas.remove();
        bloomCanvas = undefined;
    }
});

// A data-bubble attribute as Bubble.persistBubbleSpec writes it: JSON with backticks for quotes.
// Every bubble here is at level 2, in one family, where `order` tells them apart.
function bubbleSpec(order: number): string {
    return JSON.stringify({
        version: "1.0",
        style: "speech",
        tails: [],
        level: 2,
        order,
    }).replace(/"/g, "`");
}

function canvasElement(
    id: string,
    box: { left: number; top: number; width: number; height: number },
    spec: string,
): string {
    return `<div id="${id}" class="bloom-canvas-element" data-bubble="${spec}"
        style="position: absolute; left: ${box.left}px; top: ${box.top}px;
        width: ${box.width}px; height: ${box.height}px;">
        <div class="bloom-editable" style="height: 100%"><p>${id}</p></div></div>`;
}

// A bloom-canvas holding a parent bubble and its child, the child wholly inside the parent and
// after it in the DOM, with comicaljs editing it.
function setUpParentAndChild(): {
    parent: HTMLElement;
    child: HTMLElement;
} {
    bloomCanvas = document.createElement("div");
    bloomCanvas.className = "bloom-canvas";
    bloomCanvas.setAttribute(
        "style",
        "position: relative; width: 400px; height: 300px;",
    );
    bloomCanvas.innerHTML =
        canvasElement("parent", kParent, bubbleSpec(1)) +
        canvasElement("child", kChild, bubbleSpec(2));
    document.body.appendChild(bloomCanvas);
    Comical.startEditing([bloomCanvas]);
    return {
        parent: document.getElementById("parent") as HTMLElement,
        child: document.getElementById("child") as HTMLElement,
    };
}

// The canvas element that a press at (x, y), in the bloom-canvas's own coordinates, lands on.
function canvasElementHitAt(x: number, y: number): HTMLElement | undefined {
    const interactions = new CanvasElementPointerInteractions(
        {} as ICanvasElementPointerInteractionsHost,
        {} as CanvasSnapProvider,
        {} as CanvasGuideProvider,
    );
    return interactions["getCanvasElementHit"](bloomCanvas!, x, y)?.content;
}

// The canvas element that the browser shows at (x, y), in the bloom-canvas's own coordinates.
function canvasElementShownAt(
    x: number,
    y: number,
): Element | null | undefined {
    const rect = bloomCanvas!.getBoundingClientRect();
    return document
        .elementFromPoint(rect.left + x, rect.top + y)
        ?.closest(".bloom-canvas-element");
}

const kMiddleOfChild = {
    x: kChild.left + kChild.width / 2,
    y: kChild.top + kChild.height / 2,
};

describe("the canvas element that a press lands on", () => {
    it("is the child, where a child bubble lies over its parent", () => {
        const { child } = setUpParentAndChild();
        // Sanity check: the child is what the browser shows at that point.
        expect(canvasElementShownAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
            child,
        );

        expect(canvasElementHitAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
            child,
        );
    });

    it("is the parent, on a part of the parent that the child does not cover", () => {
        const { parent } = setUpParentAndChild();

        expect(canvasElementHitAt(kParent.left + 20, kParent.top + 70)).toBe(
            parent,
        );
    });

    // A speech bubble's outline reaches past its text box, and the parent's words show through
    // there, since every text box paints over comicaljs's drawing.
    it("is the parent, on the parent's words where they lie inside the child's outline", () => {
        const { parent, child } = setUpParentAndChild();
        const childBubble = Comical.findChild(new Bubble(parent))!;
        expect(childBubble.content).toBe(child);
        // Just left of the child's text box, level with its middle.
        const x = kChild.left - 3;
        const y = kMiddleOfChild.y;
        // Sanity checks: the child's outline covers the point, and what the browser shows there
        // is the parent.
        expect(
            childBubble.isHitByPoint({ x, y } as Parameters<
                Bubble["isHitByPoint"]
            >[0]),
        ).toBe(true);
        expect(canvasElementShownAt(x, y)).toBe(parent);

        expect(canvasElementHitAt(x, y)).toBe(parent);
    });

    // Bloom finds the rotated canvas elements itself, and leaves the rest to comicaljs.
    it.each(["child", "parent"] as const)(
        "is the child, where the child lies over its parent and the %s is rotated",
        (rotated) => {
            const elements = setUpParentAndChild();
            elements[rotated].classList.add(kRotatedClass);
            elements[rotated].style.transform = "rotate(10deg)";

            expect(canvasElementHitAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
                elements.child,
            );
        },
    );
});
