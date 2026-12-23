import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";
import { preparePageForPlay, takePageOutOfPlayMode } from "./gamePlayMode";

// A question can be asked in sign language, so the player must be able to play its video again on the
// Correct and Wrong screens, without being able to change the answer that was checked. What a press
// reaches comes from Games2027.less, so this needs real layout, the real stylesheet and the real mouse.

let wrapper: HTMLElement | undefined;
let style: HTMLStyleElement | undefined;

afterEach(() => {
    if (wrapper) {
        takePageOutOfPlayMode(wrapper.querySelector(".bloom-page")!);
    }
    wrapper?.remove();
    style?.remove();
});

function place(left: number, top: number, width: number, height: number) {
    return `style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px"`;
}

const video = `<div class="bloom-videoContainer" style="width:100%;height:100%"><video style="width:100%;height:100%"></video></div>`;

// A page with one try, as the page of a book where the sign is the question, in the Play tab. It fits in
// the test browser's window, because nothing can be pressed outside that.
function playPage(activity: string, items: string): HTMLElement {
    style = document.createElement("style");
    style.textContent =
        gamesCss + ".bloom-canvas { position: absolute; inset: 0; }";
    document.head.appendChild(style);
    wrapper = document.createElement("div");
    wrapper.className = "drag-activity-play";
    wrapper.innerHTML = `<div class="bloom-page" data-activity="${activity}" data-correct-sound="none" data-wrong-sound="none"
            data-game-settings='{"allowTriesPerTask":1}' style="position:relative;width:380px;height:300px">
        <div class="bloom-canvas">
            <div id="question" class="bloom-canvas-element" ${place(180, 20, 180, 120)}>${video}</div>
            ${items}
        </div>
        <button class="check-button game-button" style="right:10px;bottom:10px"></button>
    </div>`;
    document.body.appendChild(wrapper);
    const page = wrapper.querySelector<HTMLElement>(".bloom-page")!;
    preparePageForPlay(page, () => {});
    return page;
}

function el(id: string) {
    return document.getElementById(id)!;
}

// What the mouse would press at the middle of the element.
function whatAPressReaches(element: HTMLElement): Element | null {
    const box = element.getBoundingClientRect();
    return document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
    );
}

function canPressVideoIn(id: string) {
    return !!whatAPressReaches(el(id))?.closest(".bloom-videoContainer");
}

function checkAnswer() {
    return userEvent.click(wrapper!.querySelector(".check-button")!);
}

const choices = `
    <div id="right" class="bloom-canvas-element game-choice game-choice-correct" ${place(60, 20, 100, 60)}></div>
    <div id="wrong" class="bloom-canvas-element game-choice" ${place(60, 100, 100, 60)}></div>
    <div id="wrongVideo" class="bloom-canvas-element game-choice" ${place(60, 180, 100, 60)}>${video}</div>`;

describe("the video of a question, once the answer has been checked", () => {
    it.each([
        ["right", "drag-activity-correct"],
        ["wrong", "drag-activity-wrong"],
    ])(
        "can be pressed after a %s choice, which stays as it was",
        async (chosen, resultScreen) => {
            playPage("multiple-choice", choices);
            await userEvent.click(el(chosen));
            await checkAnswer();
            expect(
                wrapper!.classList.contains(resultScreen),
                "test setup: the answer was checked",
            ).toBe(true);

            expect(canPressVideoIn("question")).toBe(true);
            expect(
                canPressVideoIn("wrongVideo"),
                "a choice that is a video",
            ).toBe(true);
            expect(
                whatAPressReaches(el("right"))?.closest(".game-choice"),
                "a choice that is not",
            ).toBeFalsy();

            await userEvent.click(el("wrongVideo").querySelector("video")!);
            expect(
                Array.from(
                    wrapper!.querySelectorAll(".game-choice-selected"),
                ).map((choice) => choice.id),
            ).toEqual([chosen]);
        },
    );

    it("can be pressed on a drag page, where a piece that is a video cannot", async () => {
        const page = playPage(
            "drag-image-to-target",
            `<div id="piece" class="bloom-canvas-element" data-draggable-id="a" ${place(60, 20, 100, 60)}>${video}</div>
             <div id="target" data-target-of="a" ${place(60, 200, 100, 60)}></div>`,
        );
        const pieceAtStart = el("piece").getAttribute("style");
        const target = el("target").getBoundingClientRect();
        const start = el("piece").getBoundingClientRect();
        const press = (type: string, x: number, y: number) =>
            el("piece").dispatchEvent(
                new PointerEvent(type, {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 1,
                    clientX: x,
                    clientY: y,
                }),
            );
        // setPointerCapture accepts only a pointer that the browser knows to be down.
        el("piece").setPointerCapture = () => {};
        press("pointerdown", start.left + 50, start.top + 30);
        press("pointermove", target.left + 50, target.top + 30);
        press("pointerup", target.left + 50, target.top + 30);
        expect(
            el("piece").getAttribute("style"),
            "test setup: the piece moved",
        ).not.toBe(pieceAtStart);

        await checkAnswer();
        expect(
            page.parentElement!.className,
            "test setup: the answer was checked",
        ).toMatch(/drag-activity-(correct|wrong)/);

        expect(canPressVideoIn("question")).toBe(true);
        expect(canPressVideoIn("piece")).toBe(false);
    });

    // A script hears every press on its page, and may take one on a choice for a new answer. This page is
    // shown as it is once checked, because the stylesheet is all that matters here.
    it("can be pressed on a page that a script plays, where a video that is an answer cannot", () => {
        const page = playPage("multiple-choice", choices);
        takePageOutOfPlayMode(page);
        page.setAttribute("data-game-script", "game.js");
        wrapper!.className = "drag-activity-play drag-activity-wrong";

        expect(canPressVideoIn("question")).toBe(true);
        expect(canPressVideoIn("wrongVideo")).toBe(false);
    });
});
