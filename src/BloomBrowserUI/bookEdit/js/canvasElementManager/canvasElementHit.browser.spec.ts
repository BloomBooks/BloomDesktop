import { afterEach, describe, expect, it, vi } from "vitest";

// The toolbar is a React component whose hooks ask Bloom's server for things, and nothing here
// opens it.
vi.mock("./CanvasElementContextControls", () => ({
    renderCanvasElementContextControls: vi.fn(),
}));

// This import deliberately comes after the vi.mock call above.
import { Bubble, Comical } from "comicaljs";
import {
    getCanvasElementHit,
    isClickOnBackground,
} from "./CanvasElementPointerInteractions";
import {
    kRotatedClass,
    setCanvasElementRotation,
} from "./canvasElementRotation";
import { kComicalGeneratedClass } from "../../toolbox/canvas/canvasElementConstants";
import { kCanvasElementTestCss } from "../testPageCss";

// Which canvas element a press on a bloom-canvas lands on: the one the user sees on top there
// (see getCanvasElementHit for why that is not simply the highest comicaljs level). This needs
// real layout and Bloom's real stylesheets, so it runs in the "browser" vitest project rather
// than jsdom, and each test first checks what the browser shows at the point.
//
// A child bubble shares its parent's `level`; the two are one "family", told apart by `order`.
// The child comes later in the DOM, so it paints over its parent (BL-17204).

type Box = { left: number; top: number; width: number; height: number };

// The page each test builds, holding its own copy of the stylesheets.
let page: HTMLElement | undefined;

afterEach(() => {
    if (page) {
        Comical.stopEditing();
        page.remove();
        page = undefined;
    }
});

function bloomCanvas(): HTMLElement {
    return page!.getElementsByClassName("bloom-canvas")[0] as HTMLElement;
}

// A data-bubble attribute as Bubble.persistBubbleSpec writes it: JSON with backticks for quotes.
// `order` makes the bubble a member of the family at its level.
function bubbleSpec(
    style: string,
    level: number,
    order?: number,
    tails: object[] = [],
): string {
    return JSON.stringify({
        version: "1.0",
        style,
        tails,
        level,
        order,
    }).replace(/"/g, "`");
}

function canvasElement(
    id: string,
    box: Box,
    spec: string,
    contentHtml: string,
): string {
    return `<div id="${id}" class="bloom-canvas-element" data-bubble="${spec}"
        style="position: absolute; left: ${box.left}px; top: ${box.top}px;
        width: ${box.width}px; height: ${box.height}px;">${contentHtml}</div>`;
}

// A canvas element holding text, with a bubble of the given style around it ("none" is
// Just Text, which comicaljs does not draw).
function textBox(
    id: string,
    box: Box,
    style: string,
    level: number,
    order?: number,
): string {
    return canvasElement(
        id,
        box,
        bubbleSpec(style, level, order),
        `<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on"
        style="height: 100%"><p>${id}</p></div></div>`,
    );
}

// A canvas element holding a picture. The picture itself is a colored block: what matters is
// the box, which is where the picture paints.
function picture(id: string, box: Box, level: number): string {
    return canvasElement(
        id,
        box,
        bubbleSpec("none", level),
        `<div class="bloom-imageContainer" style="width: 100%; height: 100%; background: #8c8"></div>`,
    );
}

function video(id: string, box: Box, level: number): string {
    return canvasElement(
        id,
        box,
        bubbleSpec("none", level),
        `<div class="bloom-videoContainer bloom-noVideoSelected"></div>`,
    );
}

// A page holding a bloom-canvas with the given canvas elements, styled by Bloom's stylesheets,
// with comicaljs editing it. The canvas elements must come in the order of their levels, as
// Bloom keeps them.
function setUpCanvas(canvasElementsHtml: string): void {
    page = document.createElement("div");
    page.className = "bloom-page customPage";
    page.setAttribute(
        "style",
        "position: absolute; left: 0; top: 0; width: 400px; height: 300px;",
    );
    page.innerHTML = `<style>${kCanvasElementTestCss}</style>
        <div class="bloom-canvas" style="position: relative; width: 400px; height: 300px;">${canvasElementsHtml}</div>`;
    document.body.appendChild(page);
    Comical.startEditing([bloomCanvas()]);
}

function element(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
}

// The point (x, y), given in the bloom-canvas's own coordinates, in the viewport's.
function clientPoint(
    x: number,
    y: number,
): { clientX: number; clientY: number } {
    const rect = bloomCanvas().getBoundingClientRect();
    return { clientX: rect.left + x, clientY: rect.top + y };
}

// The canvas element that a press at (x, y), in the bloom-canvas's own coordinates, lands on.
function canvasElementHitAt(x: number, y: number): HTMLElement | undefined {
    const { clientX, clientY } = clientPoint(x, y);
    return getCanvasElementHit(bloomCanvas(), x, y, clientX, clientY)?.content;
}

// What the browser shows on top at (x, y), in the bloom-canvas's own coordinates: the canvas
// element there, or "drawing" where comicaljs's canvas is on top.
function shownAt(x: number, y: number): Element | "drawing" | undefined {
    const { clientX, clientY } = clientPoint(x, y);
    const top = document.elementFromPoint(clientX, clientY);
    if (top?.classList.contains(kComicalGeneratedClass)) {
        return "drawing";
    }
    return top?.closest(".bloom-canvas-element") ?? undefined;
}

// Whether the outline that comicaljs draws for the canvas element with this id holds (x, y).
// This is a sanity check on a test's layout, so it asks comicaljs directly rather than through
// the code under test.
function isInDrawnBubble(id: string, x: number, y: number): boolean {
    // comicaljs's own Bubble for the element, which holds the drawn shapes; a new Bubble made
    // here would have none.
    const bubbles: Bubble[] =
        Comical.activeContainers.get(bloomCanvas())?.bubbleList ?? [];
    const bubble = bubbles.find((b) => b.content === element(id))!;
    return bubble.isHitByPoint({ x, y } as Parameters<
        Bubble["isHitByPoint"]
    >[0]);
}

// A parent bubble with a child wholly inside it, and a speech bubble's outline reaches a little
// past its text box, so a point just outside a text box can still be inside the outline.
const kParent = { left: 40, top: 40, width: 240, height: 140 };
const kChild = { left: 110, top: 80, width: 100, height: 60 };
const kMiddleOfChild = {
    x: kChild.left + kChild.width / 2,
    y: kChild.top + kChild.height / 2,
};
// Just left of the child's text box, level with its middle: inside the child's outline.
const kJustLeftOfChild = { x: kChild.left - 3, y: kMiddleOfChild.y };

function setUpParentAndChild(childStyle = "speech"): void {
    setUpCanvas(
        textBox("parent", kParent, "speech", 2, 1) +
            textBox("child", kChild, childStyle, 2, 2),
    );
}

// A speech bubble, and a point just left of its text box that only its outline covers.
const kBubble = { left: 200, top: 80, width: 100, height: 60 };
const kOnBubbleOutlineOnly = { x: kBubble.left - 3, y: 110 };
// A box that holds kOnBubbleOutlineOnly and stops short of the bubble's text box.
const kBesideBubble = { left: 60, top: 90, width: 139, height: 40 };

describe("the canvas element that a press lands on", () => {
    it("is the child, where a child bubble lies over its parent", () => {
        setUpParentAndChild();
        expect(shownAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
            element("child"),
        );

        expect(canvasElementHitAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
            element("child"),
        );
    });

    it("is the parent, on a part of the parent that the child does not cover", () => {
        setUpParentAndChild();

        expect(canvasElementHitAt(kParent.left + 20, kParent.top + 70)).toBe(
            element("parent"),
        );
    });

    it("is the parent, on the parent's words where they lie inside the child's outline", () => {
        setUpParentAndChild();
        const { x, y } = kJustLeftOfChild;
        expect(isInDrawnBubble("child", x, y)).toBe(true);
        expect(shownAt(x, y)).toBe(element("parent"));

        expect(canvasElementHitAt(x, y)).toBe(element("parent"));
    });

    // A child changed to Just Text can be rotated, and a rotated element paints below
    // comicaljs's canvas, so the parent's words and fill cover it.
    it("is the parent, where a rotated Just Text child lies over its parent", () => {
        setUpParentAndChild("none");
        setCanvasElementRotation(element("child"), 10);
        expect(shownAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
            element("parent"),
        );

        expect(canvasElementHitAt(kMiddleOfChild.x, kMiddleOfChild.y)).toBe(
            element("parent"),
        );
    });

    it("is a text box, where it lies under the outline of a bubble at a higher level", () => {
        setUpCanvas(
            textBox("textBox", kBesideBubble, "none", 1) +
                textBox("bubble", kBubble, "speech", 2),
        );
        const { x, y } = kOnBubbleOutlineOnly;
        expect(isInDrawnBubble("bubble", x, y)).toBe(true);
        expect(shownAt(x, y)).toBe(element("textBox"));

        expect(canvasElementHitAt(x, y)).toBe(element("textBox"));
    });

    it("is a video, where it lies under the outline of a bubble at a higher level", () => {
        setUpCanvas(
            video("video", kBesideBubble, 1) +
                textBox("bubble", kBubble, "speech", 2),
        );
        const { x, y } = kOnBubbleOutlineOnly;
        expect(isInDrawnBubble("bubble", x, y)).toBe(true);
        expect(shownAt(x, y)).toBe(element("video"));

        expect(canvasElementHitAt(x, y)).toBe(element("video"));
    });

    it.each([false, true])(
        "is the bubble, where its outline covers a picture at a higher level (picture rotated: %s)",
        (rotated) => {
            setUpCanvas(
                textBox("bubble", kBubble, "speech", 1) +
                    picture("picture", kBesideBubble, 2),
            );
            if (rotated) {
                setCanvasElementRotation(element("picture"), 3);
            }
            const { x, y } = kOnBubbleOutlineOnly;
            expect(isInDrawnBubble("bubble", x, y)).toBe(true);
            expect(shownAt(x, y)).toBe("drawing");

            expect(canvasElementHitAt(x, y)).toBe(element("bubble"));
        },
    );

    it("is a picture, where comicaljs draws nothing over it", () => {
        setUpCanvas(
            picture("picture", kBesideBubble, 1) +
                textBox("bubble", kBubble, "speech", 2),
        );
        // Sanity check: comicaljs's canvas is on top of the picture.
        expect(shownAt(kBesideBubble.left + 10, 110)).toBe("drawing");

        expect(canvasElementHitAt(kBesideBubble.left + 10, 110)).toBe(
            element("picture"),
        );
    });

    it.each([
        ["lower", "upper"],
        ["upper", "lower"],
    ])(
        "is the upper of two overlapping pictures, where the %s one is rotated",
        (rotatedOne) => {
            setUpCanvas(
                picture(
                    "lower",
                    { left: 40, top: 40, width: 200, height: 150 },
                    1,
                ) +
                    picture(
                        "upper",
                        { left: 100, top: 80, width: 100, height: 60 },
                        2,
                    ),
            );
            setCanvasElementRotation(element(rotatedOne), 10);
            expect(element("upper").classList.contains(kRotatedClass)).toBe(
                rotatedOne === "upper",
            );

            expect(canvasElementHitAt(150, 110)).toBe(element("upper"));
        },
    );

    it("is the canvas element underneath, where the one on top takes no pointer events", () => {
        setUpCanvas(
            picture("picture", kBesideBubble, 1) +
                textBox("textBox", kBesideBubble, "none", 2),
        );
        element("textBox").style.pointerEvents = "none";

        expect(canvasElementHitAt(kBesideBubble.left + 10, 110)).toBe(
            element("picture"),
        );
    });

    it("is nothing, where there is no canvas element", () => {
        setUpCanvas(picture("picture", kBesideBubble, 1));

        expect(canvasElementHitAt(10, 280)).toBeUndefined();
    });
});

// Whether a click on a bloom-canvas lands on nothing, which takes the focus away from any text.
describe("a click on the background of a bloom-canvas", () => {
    function isBackgroundAt(x: number, y: number): boolean {
        const { clientX, clientY } = clientPoint(x, y);
        return isClickOnBackground(bloomCanvas(), x, y, clientX, clientY);
    }

    it("is a click where there is nothing", () => {
        setUpCanvas(picture("picture", kBesideBubble, 1));

        expect(isBackgroundAt(10, 280)).toBe(true);
    });

    // A rotated canvas element paints below comicaljs's canvas, so the click lands on that
    // canvas. comicaljs knows only the element's unrotated box, and the end of a box rotated
    // 30 degrees reaches outside that.
    it("is not a click on the part of a rotated text box outside its unrotated box", () => {
        setUpCanvas(textBox("rotated", kBesideBubble, "none", 1));
        setCanvasElementRotation(element("rotated"), 30);
        // 60px along the rotated box's long axis from its middle, which is 69.5px from its end.
        const angle = (30 * Math.PI) / 180;
        const x =
            kBesideBubble.left + kBesideBubble.width / 2 + 60 * Math.cos(angle);
        const y =
            kBesideBubble.top + kBesideBubble.height / 2 + 60 * Math.sin(angle);
        expect(y).toBeGreaterThan(kBesideBubble.top + kBesideBubble.height);
        const { clientX, clientY } = clientPoint(x, y);
        expect(
            document
                .elementsFromPoint(clientX, clientY)
                .some((e) => element("rotated").contains(e)),
        ).toBe(true);
        expect(shownAt(x, y)).toBe("drawing");
        expect(Comical.somethingHit(bloomCanvas(), x, y)).toBe(false);

        expect(isBackgroundAt(x, y)).toBe(false);
    });

    it("is not a click on a bubble's tail", () => {
        // A speech bubble whose tail runs left from it, level with y = 112, to x = 30.
        const tail = {
            tipX: 30,
            tipY: 112,
            midpointX: 120,
            midpointY: 112,
            autoCurve: false,
        };
        setUpCanvas(
            canvasElement(
                "bubble",
                kBubble,
                bubbleSpec("speech", 1, undefined, [tail]),
                "<p>bubble</p>",
            ),
        );
        const onTail = { x: 100, y: 112 };
        expect(isInDrawnBubble("bubble", onTail.x, onTail.y)).toBe(false);
        expect(Comical.somethingHit(bloomCanvas(), onTail.x, onTail.y)).toBe(
            true,
        );

        expect(isBackgroundAt(onTail.x, onTail.y)).toBe(false);
    });
});
