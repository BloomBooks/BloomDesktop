import { afterEach, describe, expect, it, vi } from "vitest";

// The toolbar is a React component whose hooks ask Bloom's server for things, and nothing here
// opens it.
vi.mock("./canvasElementManager/CanvasElementContextControls", () => ({
    renderCanvasElementContextControls: vi.fn(),
}));

// These imports deliberately come after the vi.mock call above.
import { addScrollbarsToPage, cleanupNiceScroll } from "bloom-player";
import {
    CanvasElementPointerInteractions,
    ICanvasElementPointerInteractionsHost,
} from "./canvasElementManager/CanvasElementPointerInteractions";
import { CanvasSnapProvider } from "./canvasElementManager/CanvasSnapProvider";
import { CanvasGuideProvider } from "./canvasElementManager/CanvasGuideProvider";
import { hasNiceScrollBar } from "./niceScrollCleanup";
import {
    bloomCanvas,
    bubbleSpec,
    canvasElement,
    setUpCanvas,
    tearDownCanvas,
} from "./canvasTestPage";

// The scroll bar that bloom-player's addScrollbarsToPage gives a bubble whose text does not fit:
// whether it is drawn on top of the bubble's text and of comicaljs's canvas, whether a press on it
// scrolls rather than dragging the bubble, and whether hasNiceScrollBar sees it. This needs real
// layout and Bloom's real stylesheets, so it runs in the "browser" vitest project rather than
// jsdom. OverflowChecker asks for these scroll bars while a person types, that is, while the
// bubble's box has focus (BL-17233).

afterEach(() => {
    cleanupNiceScroll();
    tearDownCanvas();
});

// A speech bubble whose text is several lines longer than the bubble. Returns the page and the
// bubble's box.
function setUpOverflowingBubble(): {
    page: HTMLElement;
    editable: HTMLElement;
} {
    const page = setUpCanvas(
        canvasElement(
            "bubble",
            { left: 40, top: 40, width: 160, height: 60 },
            bubbleSpec("speech", 1),
            `<div class="bloom-translationGroup">
                <div class="bloom-editable bloom-visibility-code-on" contenteditable="true"
                    style="height: 100%"><p>${"Some words that do not fit. ".repeat(12)}</p></div>
            </div>`,
        ),
    );
    return {
        page,
        editable: page.getElementsByClassName(
            "bloom-editable",
        )[0] as HTMLElement,
    };
}

// Gives the bubble its scroll bar, as OverflowChecker does, and returns the scroll bar's rail.
async function addScrollBar(page: HTMLElement): Promise<HTMLElement> {
    addScrollbarsToPage(page);
    // addScrollbarsToPage measures the box with an IntersectionObserver, which reports
    // after it returns.
    return vi.waitFor(() => {
        const found = page.querySelector(
            ".bloom-canvas-element > .nicescroll-rails-vr",
        );
        if (!found) {
            throw new Error("The bubble has no scroll bar yet");
        }
        return found as HTMLElement;
    });
}

// The middle of the scroll bar, in viewport coordinates.
function middleOf(rail: HTMLElement): { x: number; y: number } {
    const box = rail.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

// Puts the focus in the bubble's box, as it is while a person types in it.
function startEditing(editable: HTMLElement): void {
    editable.focus();
    expect(
        editable.matches(":focus"),
        "The box should have focus, as it does while a person types in it, or this tests nothing.",
    ).toBe(true);
}

describe("a bubble's scroll bar", () => {
    it.each([
        { state: "its box is being edited", edited: true },
        { state: "its box is not being edited", edited: false },
    ])("is drawn on top of the bubble when $state", async ({ edited }) => {
        const { page, editable } = setUpOverflowingBubble();
        expect(
            editable.scrollHeight,
            "The bubble's text should run well past it, or it gets no scroll bar and this tests nothing.",
        ).toBeGreaterThan(editable.clientHeight + 50);
        if (edited) {
            startEditing(editable);
        }

        const rail = await addScrollBar(page);

        expect(
            rail.getBoundingClientRect().height,
            "The scroll bar should run down the side of the bubble, or this tests nothing.",
        ).toBeGreaterThan(20);
        const { x, y } = middleOf(rail);
        const shown = document.elementFromPoint(x, y);
        expect(
            shown?.closest(".nicescroll-rails"),
            `The scroll bar should be what is shown in the middle of it, but ${shown?.tagName}.${shown?.className} is on top of it.`,
        ).toBe(rail);
    });

    it.each([
        { state: "its box is being edited", edited: true },
        { state: "nothing is selected", edited: false },
    ])(
        "is left to scroll the text, not to drag the bubble, when pressed while $state",
        async ({ edited }) => {
            const { page, editable } = setUpOverflowingBubble();
            if (edited) {
                startEditing(editable);
            }
            const rail = await addScrollBar(page);
            const bubble = editable.closest(
                ".bloom-canvas-element",
            ) as HTMLElement;
            const startDrag = vi.fn();
            let active: HTMLElement | undefined = edited ? bubble : undefined;
            new CanvasElementPointerInteractions(
                {
                    getActiveElement: () => active,
                    setActiveElement: (element: HTMLElement | undefined) => {
                        active = element;
                    },
                    getCanvasElementWeAreTextEditing: () =>
                        edited ? bubble : undefined,
                } as unknown as ICanvasElementPointerInteractionsHost,
                {} as CanvasSnapProvider,
                { startDrag } as unknown as CanvasGuideProvider,
            ).setMouseDragHandlers(bloomCanvas());

            const { x, y } = middleOf(rail);
            const pressed = document.elementFromPoint(x, y) as HTMLElement;
            expect(
                pressed.closest(".nicescroll-rails"),
                "The press should land on the scroll bar, or this tests nothing.",
            ).toBe(rail);
            // The canvas listens in the capture phase, so a press it claims never reaches the rail.
            // (This listens in the capture phase too, because niceScroll's own handler on the thumb
            // stops the press from bubbling.)
            let railGotThePress = false;
            rail.addEventListener(
                "mousedown",
                () => {
                    railGotThePress = true;
                },
                { capture: true },
            );
            pressed.dispatchEvent(
                new MouseEvent("mousedown", {
                    bubbles: true,
                    cancelable: true,
                    button: 0,
                    clientX: x,
                    clientY: y,
                }),
            );

            expect(
                startDrag,
                "Pressing the scroll bar should not start dragging the bubble.",
            ).not.toHaveBeenCalled();
            expect(
                railGotThePress,
                "The press should be left for the scroll bar.",
            ).toBe(true);
            // While its box is being edited the bubble is already selected, so this only shows
            // that the press keeps it selected; with nothing selected, it shows the press selects it.
            expect(
                active,
                "Pressing the scroll bar should select its bubble.",
            ).toBe(bubble);
        },
    );

    // OverflowChecker asks for another rebuild only for a box that has no scroll bar, and
    // OverflowChecker.browser.spec.ts marks its boxes as niceScroll does.
    it("is what hasNiceScrollBar finds: there once the bubble has it, gone once it is cleaned up", async () => {
        const { page, editable } = setUpOverflowingBubble();
        expect(hasNiceScrollBar(editable)).toBe(false);

        await addScrollBar(page);
        expect(hasNiceScrollBar(editable)).toBe(true);

        cleanupNiceScroll();
        expect(
            page.querySelector(".nicescroll-rails"),
            "Cleaning up should take the scroll bar away, or this tests nothing.",
        ).toBeNull();
        expect(hasNiceScrollBar(editable)).toBe(false);
    });
});
