import { afterEach, describe, expect, it, vi } from "vitest";
import { addScrollbarsToPage, cleanupNiceScroll } from "bloom-player";
import {
    bubbleSpec,
    canvasElement,
    setUpCanvas,
    tearDownCanvas,
} from "./canvasTestPage";

// Whether the scroll bar that bloom-player's addScrollbarsToPage gives a bubble whose text does
// not fit can be seen: drawn on top of the bubble's text and of comicaljs's canvas. This needs
// real layout and Bloom's real stylesheets, so it runs in the "browser" vitest project rather
// than jsdom. OverflowChecker asks for these scroll bars while a person types, that is, while the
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
            editable.focus();
            expect(
                editable.matches(":focus"),
                "The box should have focus, as it does while a person types in it, or this tests nothing.",
            ).toBe(true);
        }

        addScrollbarsToPage(page);
        // addScrollbarsToPage measures the box with an IntersectionObserver, which reports
        // after it returns.
        const rail = await vi.waitFor(() => {
            const found = page.querySelector(
                ".bloom-canvas-element > .nicescroll-rails-vr",
            );
            if (!found) {
                throw new Error("The bubble has no scroll bar yet");
            }
            return found as HTMLElement;
        });

        const box = rail.getBoundingClientRect();
        expect(
            box.height,
            "The scroll bar should run down the side of the bubble, or this tests nothing.",
        ).toBeGreaterThan(20);
        const shown = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + box.height / 2,
        );
        expect(
            shown?.closest(".nicescroll-rails"),
            `The scroll bar should be what is shown in the middle of it, but ${shown?.tagName}.${shown?.className} is on top of it.`,
        ).toBe(rail);
    });
});
