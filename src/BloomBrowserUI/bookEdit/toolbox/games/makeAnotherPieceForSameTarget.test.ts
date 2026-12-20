import { afterEach, describe, expect, test, vi } from "vitest";

// "Add another piece for this target": a copy of the selected piece that belongs to the same target,
// so that a target that holds several pieces can have more than one of its own.

const mocks = vi.hoisted(() => ({
    active: undefined as HTMLElement | undefined,
}));

vi.mock("../canvas/canvasElementPageBridge", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../canvas/canvasElementPageBridge")
    >()),
    getCanvasElementManager: () => ({
        getActiveElement: () => mocks.active,
        // Like the canvas element manager: a copy of the active element, placed beside it.
        duplicateCanvasElement: () => {
            const copy = mocks.active!.cloneNode(true) as HTMLElement;
            copy.removeAttribute("data-draggable-id");
            copy.style.left = "300px";
            mocks.active!.parentElement!.appendChild(copy);
            return copy;
        },
    }),
}));

import { makeAnotherPieceForSameTarget } from "./GameTool";

afterEach(() => {
    document.body.innerHTML = "";
    mocks.active = undefined;
});

describe("makeAnotherPieceForSameTarget", () => {
    test("makes a piece with the same draggable id, and no new target", () => {
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        page.innerHTML = `<div class="bloom-canvas-element" data-draggable-id="bean" style="left: 10px"><div class="bloom-editable" data-book="x">bean</div></div>
            <div data-target-of="bean" data-target-holds="any"></div>`;
        document.body.appendChild(page);
        mocks.active = page.querySelector<HTMLElement>("[data-draggable-id]")!;

        makeAnotherPieceForSameTarget();

        const pieces = page.querySelectorAll<HTMLElement>(
            "[data-draggable-id='bean']",
        );
        expect(pieces.length).toBe(2);
        expect(pieces[1].style.left, "the copy keeps its own place").toBe(
            "300px",
        );
        expect(pieces[1].querySelector("[data-book]")).toBeNull();
        expect(page.querySelectorAll("[data-target-of]").length).toBe(1);
    });

    test("does nothing when the selected element is not a piece", () => {
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        page.innerHTML = `<div class="bloom-canvas-element" style="left: 10px"></div>`;
        document.body.appendChild(page);
        mocks.active = page.querySelector<HTMLElement>(
            ".bloom-canvas-element",
        )!;

        makeAnotherPieceForSameTarget();

        expect(page.querySelectorAll(".bloom-canvas-element").length).toBe(1);
    });
});
