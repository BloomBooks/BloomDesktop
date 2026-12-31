import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { renderRoot, unmountRoot } from "../../../utils/reactRender";
import { DrawerControls } from "./DrawerControls";

// Which settings the Game tool shows for the selected element, and how it gets the reader's attention.

let container: HTMLElement | undefined;
afterEach(() => {
    unmountRoot(container!);
    container!.remove();
    vi.useRealTimers();
    document.body.innerHTML = "";
});

function show(html: string): HTMLElement {
    const canvas = document.createElement("div");
    canvas.innerHTML = html;
    document.body.append(canvas);
    const element = canvas.firstElementChild as HTMLElement;
    element.animate = vi.fn(
        () => ({ cancel: vi.fn() }) as unknown as Animation,
    );
    container = document.createElement("div");
    document.body.append(container);
    act(() => renderRoot(<DrawerControls element={element} />, container!));
    return element;
}
// Without the server, the text is the id of the string.
const wordsOf = (selector: string) =>
    Array.from(document.querySelectorAll(selector)).map((e) =>
        e.textContent!.replace("EditTab.Toolbox.DragActivity.", ""),
    );
const getSettings = () =>
    wordsOf(
        ".tool-settings-heading, .bloom-checkbox-label, label.tool-setting-label, .tool-setting > label",
    );
const isListClosed = () =>
    vi.waitFor(() =>
        expect(document.querySelector("[role='option']")).toBeNull(),
    );
const openList = () => {
    const box = container!.querySelector<HTMLElement>("[role='combobox']")!;
    act(() => {
        box.dispatchEvent(
            new MouseEvent("mousedown", { bubbles: true, button: 0 }),
        );
    });
    return wordsOf("[role='option']").map((w) =>
        w.replace("GetAttention.", ""),
    );
};
const choose = (value: string) =>
    act(() =>
        document
            .querySelector<HTMLElement>(
                `[role='option'][data-value='${value}']`,
            )!
            .click(),
    );

const kPicture =
    '<div class="bloom-imageContainer"><img src="play.svg" /></div>';
const kSoundIcon =
    '<div class="bloom-svg bloom-imageContainer" data-icon-type="audio"><svg></svg></div>';

test.each([
    ["a picture", `<div>${kPicture}</div>`],
    [
        "a picture that plays a sound",
        `<div data-sound="a.mp3">${kPicture}</div>`,
    ],
])("%s has the settings of a picture", (_, html) => {
    show(html);
    expect(getSettings()).toEqual([
        "SelectedPicture",
        "ShowAsCard",
        "GetAttention",
    ]);
});

test.each([
    ["Button", `<div class="bloom-canvas-button">${kPicture}</div>`],
    ["Sound", `<div data-sound="a.mp3">${kSoundIcon}</div>`],
    ["Text", '<div><div class="bloom-translationGroup"></div></div>'],
    ["Video", '<div><div class="bloom-videoContainer"></div></div>'],
])("a %s can't be a card", (kind, html) => {
    show(html);
    expect(getSettings()).toEqual([`Selected${kind}`, "GetAttention"]);
});

test("the background of the page and a rectangle have none", () => {
    show(`<div class="bloom-backgroundImage">${kPicture}</div>`);
    expect(getSettings()).toEqual([]);
    unmountRoot(container!);
    show('<div><div class="bloom-rectangle"></div></div>');
    expect(getSettings()).toEqual([]);
});

const kMoves = [
    "None",
    "gentle-pulse",
    "strong-pulse",
    "wiggle",
    "tapping-hand",
];

test("only something that can be dragged is offered the dragging hand", () => {
    show(`<div>${kPicture}</div>`);
    expect(openList()).toEqual(kMoves);
    unmountRoot(container!);
    document.body.innerHTML = "";
    show(`<div data-draggable-id="a">${kPicture}</div>`);
    expect(openList()).toEqual([...kMoves, "dragging-hand"]);
});

test("a choice is saved, and the author sees one round of it, which leaves nothing on the page", async () => {
    const piece = show(`<div data-draggable-id="a">${kPicture}</div>`);
    openList();
    choose("wiggle");
    expect(piece.getAttribute("data-get-attention")).toBe("wiggle");
    expect(piece.animate).toHaveBeenCalledTimes(1);
    await isListClosed();

    openList();
    choose("none");
    expect(piece.hasAttribute("data-get-attention")).toBe(false);
    await isListClosed();

    vi.useFakeTimers();
    openList();
    choose("dragging-hand");
    const hand = document.querySelector(".game-hand")!;
    // Bloom saves nothing that has this class.
    expect(hand.classList.contains("bloom-ui")).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(document.querySelector(".game-hand")).toBeNull();
});

test("the choice of a newer Bloom stays", () => {
    const piece = show(
        `<div data-get-attention="somersault">${kPicture}</div>`,
    );
    expect(openList()).toEqual([...kMoves, "somersault"]);
    expect(piece.getAttribute("data-get-attention")).toBe("somersault");
});
