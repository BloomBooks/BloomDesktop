import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OverflowChecker, { kMaxBoxesToCheck } from "./OverflowChecker";
import { findTextThatDoesNotFit } from "./textThatDoesNotFit";

const page = document.createElement("div");

// Measuring needs a real layout, and only the number of boxes matters here.
beforeEach(() => {
    vi.spyOn(OverflowChecker, "AdjustSizeOrMarkOverflowOfAll").mockReturnValue(
        undefined,
    );
});

afterEach(() => {
    page.remove();
    vi.restoreAllMocks();
});

function showPageWithBoxes(count: number, more = "") {
    const box = `<div class="bloom-editable bloom-visibility-code-on" lang="en">x</div>`;
    page.innerHTML = box.repeat(count) + more.replace("BOX", box);
    document.body.appendChild(page);
}

it("does not count the copies of text that a game shows in its targets", () => {
    showPageWithBoxes(kMaxBoxesToCheck + 1);
    expect(findTextThatDoesNotFit(page).notCheckedBecause).toBeTruthy();

    showPageWithBoxes(kMaxBoxesToCheck, `<div data-target-of="one">BOX</div>`);
    expect(findTextThatDoesNotFit(page).notCheckedBecause).toBeUndefined();
});
