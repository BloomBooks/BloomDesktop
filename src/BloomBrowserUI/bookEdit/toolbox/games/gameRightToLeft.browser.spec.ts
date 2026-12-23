import { afterEach, describe, expect, it } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";
import { findChoiceWithMarkerAt } from "./choiceMarkerClicks";
import { preparePageForPlay, takePageOutOfPlayMode } from "./gamePlayMode";

// Game pages whose text reads from right to left. bloom-player works out the direction and marks the
// page in play; Games2027.less puts things in their places. Nothing around the page has a direction, as in
// Bloom's Edit tab, so it can only come from the text. In the browser project because the places come
// from real layout with the real stylesheet.

let wrapper: HTMLElement | undefined;
let style: HTMLStyleElement | undefined;

afterEach(() => {
    if (wrapper?.classList.contains("drag-activity-play")) {
        takePageOutOfPlayMode(wrapper.querySelector(".bloom-page")!);
    }
    wrapper?.remove();
    style?.remove();
});

type Direction = "ltr" | "rtl";

function place(left: number, top: number, width: number, height: number) {
    return `style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px"`;
}

function textBox(direction: Direction, text: string) {
    return `<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on bloom-content1" ${
        direction === "rtl" ? 'dir="rtl"' : ""
    }><p>${text}</p></div></div>`;
}

function showPage(
    tab: "start" | "play",
    activity: string,
    items: string,
): HTMLElement {
    style = document.createElement("style");
    style.textContent =
        gamesCss +
        ".bloom-canvas { position: absolute; inset: 0; } p { margin: 0; }";
    document.head.appendChild(style);
    wrapper = document.createElement("div");
    wrapper.className = `drag-activity-${tab}`;
    wrapper.innerHTML = `<div class="bloom-page" data-activity="${activity}" data-correct-sound="none" data-wrong-sound="none"
            data-choice-mode="single" data-game-settings='{"allowTriesPerTask":2}' style="position:relative;width:700px;height:400px;font-size:20px">
        <div class="bloom-canvas">${items}</div>
        <button class="check-button game-button" style="right:10px;bottom:10px"></button>
        <button class="try-again-button game-button" style="right:130px;bottom:10px"></button>
        <button class="show-correct-button game-button" style="right:70px;bottom:10px"></button>
    </div>`;
    document.body.appendChild(wrapper);
    const page = wrapper.querySelector<HTMLElement>(".bloom-page")!;
    if (tab === "play") {
        preparePageForPlay(page, () => {});
    }
    return page;
}

function el(id: string) {
    return document.getElementById(id)!;
}

function boxOf(selector: string) {
    return wrapper!.querySelector(selector)!.getBoundingClientRect();
}

function press(selector: string) {
    return wrapper!.querySelector<HTMLElement>(selector)!.click();
}

function choicesIn(direction: Direction) {
    return `
    <div id="text" class="bloom-canvas-element game-choice game-choice-correct" ${place(200, 20, 200, 50)}>${textBox(direction, "a b")}</div>
    <div id="picture" class="bloom-canvas-element game-choice" ${place(200, 120, 200, 50)}></div>`;
}

// The side of the choice on which its radio button is drawn: 34px out to 8px from the choice.
function sideOfMarker(id: string): "left" | "right" | "none" {
    const choice = el(id);
    const host = choice.querySelector("p") ?? choice;
    const markerLeft = parseFloat(getComputedStyle(host, "::before").left);
    if (markerLeft === -34) return "left";
    return markerLeft === host.offsetWidth + 8 ? "right" : "none";
}

describe("the radio buttons of choices", () => {
    it.each([
        ["start", "ltr", "left"],
        ["start", "rtl", "right"],
        ["play", "ltr", "left"],
        ["play", "rtl", "right"],
    ] as const)(
        "in the %s tab of a page that reads %s are at the %s",
        (tab, direction, side) => {
            showPage(tab, "multiple-choice", choicesIn(direction));

            expect(sideOfMarker("text"), "text").toBe(side);
            expect(sideOfMarker("picture"), "picture").toBe(side);
        },
    );

    it("take the author's click where they are drawn, on the Start tab", () => {
        const page = showPage("start", "multiple-choice", choicesIn("rtl"));
        const { left, right, top } = el("text").getBoundingClientRect();

        const found = (x: number) =>
            findChoiceWithMarkerAt(page, x, top + 14)?.id;
        expect(found(right + 20), "at the right").toBe("text");
        expect(found(left - 20), "at the left").toBeUndefined();
    });
});

describe("the buttons of a game page", () => {
    it.each(["ltr", "rtl"] as const)(
        "of a page that reads %s: Try Again is the first of the two, and Next has a gap",
        (direction) => {
            showPage("play", "multiple-choice", choicesIn(direction));
            press("#picture");
            press(".check-button");
            const tryAgain = boxOf(".try-again-button");
            const showAnswer = boxOf(".show-correct-button");
            const [first, second] =
                direction === "ltr"
                    ? [tryAgain, showAnswer]
                    : [showAnswer, tryAgain];
            expect(second.left - first.right).toBe(10);

            press(".try-again-button");
            press("#picture");
            press(".check-button");
            const playAgain = boxOf(".game-play-again-button");
            const next = boxOf(".game-next-button");
            const [left, right] =
                direction === "ltr" ? [playAgain, next] : [next, playAgain];
            expect(Math.round(right.left - left.right)).toBe(8);
        },
    );
});

describe("an Order Words page", () => {
    // The words are shuffled, so this goes by the box of each: a sentence that reads from right to left
    // starts at the right, and each word is 5px from the one that follows it.
    it.each(["ltr", "rtl"] as const)(
        "lays out the words of a sentence that reads %s in that direction",
        (direction) => {
            showPage(
                "play",
                "drag-sort-sentence",
                `<div class="bloom-canvas-element drag-item-order-sentence" ${place(100, 50, 500, 60)}>${textBox(direction, "one two three")}</div>`,
            );
            const words = Array.from(
                wrapper!.querySelectorAll(".drag-item-order-word"),
            ).map((word) => word.getBoundingClientRect());
            expect(words.length).toBe(3);

            const gaps = [0, 1].map((i) =>
                Math.round(
                    direction === "ltr"
                        ? words[i + 1].left - words[i].right
                        : words[i].left - words[i + 1].right,
                ),
            );
            expect(gaps).toEqual([5, 5]);
        },
    );
});
