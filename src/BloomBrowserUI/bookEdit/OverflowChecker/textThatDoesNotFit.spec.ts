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

it("reports each marked box that has text, with its language and first words", () => {
    page.innerHTML = `
        <div class="bloom-editable bloom-visibility-code-on overflow" lang="fr"><p>Il  était\n une fois</p></div>
        <div class="bloom-editable bloom-visibility-code-on thisOverflowingParent" lang="en"><p>Once</p></div>
        <div class="bloom-editable bloom-visibility-code-on overflow" lang="es"><p> </p></div>
        <div class="bloom-editable bloom-visibility-code-on" lang="de"><p>Es war</p></div>`;
    document.body.appendChild(page);

    expect(findTextThatDoesNotFit(page).boxes).toEqual([
        {
            lang: "fr",
            textStart: "Il était une fois",
            boxRunsPastItsContainer: false,
        },
        { lang: "en", textStart: "Once", boxRunsPastItsContainer: true },
    ]);
});

it("does not count the copies of text that a game shows in its targets", () => {
    showPageWithBoxes(kMaxBoxesToCheck + 1);
    expect(findTextThatDoesNotFit(page).notCheckedBecause).toBeTruthy();

    showPageWithBoxes(kMaxBoxesToCheck, `<div data-target-of="one">BOX</div>`);
    expect(findTextThatDoesNotFit(page).notCheckedBecause).toBeUndefined();
});
