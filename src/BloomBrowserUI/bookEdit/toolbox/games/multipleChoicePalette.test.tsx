import { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";

// What the Game tool's palette on a multiple-choice page drops onto the page: one item of each kind,
// where a text, picture or video starts as an answer choice (and a text in the answer style), and a
// GIF or rectangle starts as plain content. A drawer holds others.

const mocks = vi.hoisted(() => ({
    // The canvas elements the mocked CanvasElementManager made, with the style it was asked for.
    added: [] as {
        element: HTMLElement;
        type: string;
        userDefinedStyleName: string | undefined;
    }[],
    createStyleDefnIfUndefined: vi.fn(),
}));

vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => ({
        // Like CanvasElementFactories: a text box gets an editable with the asked-for style, or
        // Bubble-style when none is asked for.
        addCanvasElement: (
            _x: number,
            _y: number,
            type: string,
            userDefinedStyleName: string | undefined,
        ) => {
            const element = document.createElement("div");
            element.className = "bloom-canvas-element";
            if (type === "none" || type === "speech" || type === "caption") {
                const editable = document.createElement("div");
                editable.className = `bloom-editable ${userDefinedStyleName ?? "Bubble"}-style`;
                element.appendChild(editable);
            }
            document.body.appendChild(element);
            mocks.added.push({ element, type, userDefinedStyleName });
            return element;
        },
        adjustCanvasElementOrdering: () => {},
        putInDrawerUnderDrop: () => {},
    }),
}));

vi.mock("../../StyleEditor/StyleEditor", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../StyleEditor/StyleEditor")>()),
    createStyleDefnIfUndefined: mocks.createStyleDefnIfUndefined,
}));

import { MultipleChoicePalette } from "./GameTool";

let container: HTMLDivElement | undefined;

beforeEach(() => {
    // Dropping focuses the page's window, which jsdom does not implement.
    vi.spyOn(window, "focus").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    if (container) {
        unmountRoot(container);
        container.remove();
        container = undefined;
    }
    mocks.added.length = 0;
    mocks.createStyleDefnIfUndefined.mockReset();
});

function renderPalette(): HTMLDivElement {
    container = document.createElement("div");
    document.body.appendChild(container);
    const c = container;
    act(() => {
        renderRoot(<MultipleChoicePalette />, c);
    });
    return c;
}

// Drops the palette item with this data-testid, as the end of a drag does, and returns the canvas
// element it made.
function drop(palette: HTMLElement, testId: string): HTMLElement {
    const item = palette.querySelector(`[data-testid="${testId}"]`);
    if (!item) {
        throw new Error(`The palette has no item ${testId}`);
    }
    const countBefore = mocks.added.length;
    const event = new Event("dragend", { bubbles: true });
    Object.defineProperty(event, "dataTransfer", { value: { items: [] } });
    act(() => {
        item.dispatchEvent(event);
    });
    expect(mocks.added.length, `dropping ${testId} made one element`).toBe(
        countBefore + 1,
    );
    return mocks.added[mocks.added.length - 1].element;
}

describe("the palette of a multiple-choice page", () => {
    test("has one item of each kind", () => {
        const palette = renderPalette();
        const testIds = Array.from(
            palette.querySelectorAll("[data-testid^='palette-']"),
        ).map((e) => e.getAttribute("data-testid"));
        // A text item makes a canvas element of type "none" (see CanvasElementTextItem).
        expect(testIds.sort()).toEqual(
            [
                "palette-card",
                "palette-drawer",
                "palette-gif",
                "palette-image",
                "palette-none",
                "palette-rectangle",
                "palette-video",
            ].sort(),
        );
    });

    test.each(["palette-image", "palette-video", "palette-card"])(
        "%s starts as an answer choice",
        (testId) => {
            const element = drop(renderPalette(), testId);
            expect(element.classList.contains("game-choice")).toBe(true);
            expect(element.classList.contains("game-choice-correct")).toBe(
                false,
            );
        },
    );

    test("a text starts as an answer choice in the answer style", () => {
        const element = drop(renderPalette(), "palette-none");
        expect(element.classList.contains("game-choice")).toBe(true);
        const editable = element.querySelector(".bloom-editable");
        expect(editable?.classList.contains("GameAnswer-style")).toBe(true);
        // A book whose game pages are older than the answer style gets a rule for it.
        expect(mocks.createStyleDefnIfUndefined).toHaveBeenCalledWith(
            "GameAnswer",
            expect.objectContaining({ fontSize: "30pt" }),
        );
    });

    test.each(["palette-gif", "palette-rectangle"])(
        "%s starts as plain content",
        (testId) => {
            const element = drop(renderPalette(), testId);
            expect(element.classList.contains("game-choice")).toBe(false);
        },
    );

    test("a card is a picture that is shown as a card", () => {
        const element = drop(renderPalette(), "palette-card");
        expect(mocks.added[0].type).toBe("image");
        expect(element.getAttribute("data-show-as-card")).toBe("true");
    });

    test("the GIF is still a GIF", () => {
        const element = drop(renderPalette(), "palette-gif");
        expect(element.classList.contains("bloom-gif")).toBe(true);
    });
});
