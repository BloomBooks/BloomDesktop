import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SelectedGameButtonsSettings } from "./SelectedGameButtonsSettings";

// How the Next button of a game page gets the reader's attention, which is set while the buttons are selected.

let root: Root;
afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = "";
});

function show() {
    document.body.innerHTML = `<div class="bloom-page"><div class="game-buttons-object"><button class="game-next-button"></button></div></div><div id="tool"></div>`;
    const page = document.querySelector<HTMLElement>(".bloom-page")!;
    root = createRoot(document.getElementById("tool")!);
    act(() => root.render(<SelectedGameButtonsSettings page={page} />));
    return page;
}
const list = () =>
    document.querySelector<HTMLElement>(
        '[data-testid="game-setting-buttonsAttention"] [role=combobox]',
    );
// The observer of the page reports after the current task.
const selectButtons = (page: HTMLElement, isSelected: boolean) =>
    act(async () => {
        page.querySelector(".game-buttons-object")!.classList.toggle(
            "game-buttons-selected",
            isSelected,
        );
    });

test("shows only while buttons with Next are selected", async () => {
    const page = show();
    expect(list()).toBeNull();
    await selectButtons(page, true);
    expect(list()).not.toBeNull();
    await selectButtons(page, false);
    expect(list()).toBeNull();

    page.querySelector(".game-next-button")!.remove();
    await selectButtons(page, true);
    expect(list()).toBeNull();
});

test("the page gets the animation that is chosen, and None removes it", async () => {
    const page = show();
    await selectButtons(page, true);
    const choose = (value: string) => {
        act(() => {
            list()!.dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true }),
            );
        });
        act(() =>
            document
                .querySelector<HTMLElement>(
                    `[role=option][data-value="${value}"]`,
                )!
                .click(),
        );
    };
    choose("gentle-pulse");
    expect(page.getAttribute("data-next-button-animation")).toBe(
        "gentle-pulse",
    );
    choose("none");
    expect(page.hasAttribute("data-next-button-animation")).toBe(false);
});
