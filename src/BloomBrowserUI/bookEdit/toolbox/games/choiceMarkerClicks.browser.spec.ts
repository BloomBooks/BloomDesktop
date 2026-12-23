import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";
import {
    startChoiceMarkerClicks,
    stopChoiceMarkerClicks,
} from "./choiceMarkerClicks";

// Clicking the control that marks an answer choice right, on the Start tab of a multiple-choice
// page. The controls are ::before pseudo-elements drawn by Games2027.less, so these tests need real
// layout and the real stylesheet, and click with the real mouse (Playwright's) at the points where
// the stylesheet draws them. Each point is worked out here from the choice's own box, not by the
// code under test.

let wrapper: HTMLElement;
let page: HTMLElement;
let style: HTMLStyleElement;
// How many presses reached the bloom-canvas, where the canvas element manager listens for the
// presses that select and drag a canvas element.
let pressesReachingCanvas: number;

function textChoice(id: string, left: number, top: number, text: string) {
    return `<div id="${id}" class="bloom-canvas-element game-choice" style="left:${left}px;top:${top}px;width:220px;height:60px">
        <div class="bloom-translationGroup">
            <div class="bloom-editable bloom-visibility-code-on GameAnswer-style" contenteditable="true" style="font-size:30px;line-height:1.2"><p>${text}</p></div>
        </div>
    </div>`;
}

beforeEach(() => {
    style = document.createElement("style");
    style.textContent =
        gamesCss +
        `
        .bloom-canvas { position: absolute; inset: 0; }
        .bloom-canvas-element { position: absolute; }
        .picture { width: 100%; height: 100%; background: #8c8; }`;
    document.head.appendChild(style);
    wrapper = document.createElement("div");
    wrapper.className = "drag-activity-start";
    wrapper.innerHTML = `<div class="bloom-page" data-activity="multiple-choice" data-choice-mode="single" style="position:relative;width:700px;height:500px;margin:20px">
        <div class="bloom-canvas">
            ${textChoice("apple", 100, 30, "Apple")}
            ${textChoice("pear", 100, 130, "Pear")}
            <div id="picture" class="bloom-canvas-element game-choice" style="left:100px;top:230px;width:150px;height:100px"><div class="picture"></div></div>
            <div id="question" class="bloom-canvas-element" style="left:400px;top:30px;width:220px;height:60px">
                <div class="bloom-translationGroup">
                    <div class="bloom-editable bloom-visibility-code-on" contenteditable="true" style="font-size:30px;line-height:1.2"><p>Which?</p></div>
                </div>
            </div>
        </div>
    </div>`;
    document.body.appendChild(wrapper);
    page = wrapper.querySelector(".bloom-page") as HTMLElement;
    pressesReachingCanvas = 0;
    page.querySelector(".bloom-canvas")!.addEventListener(
        "mousedown",
        () => pressesReachingCanvas++,
        { capture: true },
    );
    startChoiceMarkerClicks(page);
});

afterEach(() => {
    stopChoiceMarkerClicks(page);
    wrapper.remove();
    style.remove();
    window.getSelection()?.removeAllRanges();
});

function el(id: string): HTMLElement {
    return document.getElementById(id) as HTMLElement;
}

function isRight(id: string): boolean {
    return el(id).classList.contains("game-choice-correct");
}

function rightAnswers(): string[] {
    return Array.from(page.querySelectorAll(".game-choice-correct")).map(
        (e) => e.id,
    );
}

// The radio button or checkbox sits 8px outside the left edge and is 26px wide. A text choice's is
// beside the first line of its first paragraph; another choice's is beside its middle.
// Pass force where the test expects no control there: Playwright then clicks the point even though
// the element it is measured from is not what lies at it.
async function clickMarker(id: string, force = false) {
    const choice = el(id);
    const paragraph = choice.querySelector("p");
    if (paragraph) {
        const firstLine = document.createRange();
        firstLine.selectNodeContents(paragraph.firstChild!);
        const lineRect = firstLine.getClientRects()[0];
        const paragraphRect = paragraph.getBoundingClientRect();
        await userEvent.click(paragraph, {
            position: {
                x: -21,
                y: lineRect.top + lineRect.height / 2 - paragraphRect.top,
            },
            force,
        });
    } else {
        await userEvent.click(choice, {
            position: { x: -21, y: choice.offsetHeight / 2 },
            force,
        });
    }
}

// The corner check is 22px across, 4px in from the upper-left corner.
async function clickCorner(id: string, force = false) {
    await userEvent.click(el(id), { position: { x: 15, y: 15 }, force });
}

// A click on the middle of the choice, away from its controls.
async function clickMiddle(id: string) {
    const choice = el(id);
    await userEvent.click(choice, {
        position: { x: choice.offsetWidth / 2, y: choice.offsetHeight / 2 },
    });
}

describe("with radio buttons or checkboxes showing", () => {
    it("in single mode, a click on a choice's radio button makes it the one right answer, and a click on the right one unmarks it", async () => {
        expect(rightAnswers(), "test setup").toEqual([]);
        await clickMarker("apple");
        expect(rightAnswers()).toEqual(["apple"]);
        await clickMarker("pear");
        expect(rightAnswers()).toEqual(["pear"]);
        await clickMarker("picture");
        expect(rightAnswers()).toEqual(["picture"]);
        await clickMarker("picture");
        expect(rightAnswers()).toEqual([]);
        expect(
            pressesReachingCanvas,
            "no press reaches the canvas element manager",
        ).toBe(0);
    });

    it("in multiple mode, a click on a choice's checkbox marks or unmarks it alone", async () => {
        page.setAttribute("data-choice-mode", "multiple");
        await clickMarker("apple");
        await clickMarker("picture");
        expect(rightAnswers()).toEqual(["apple", "picture"]);
        await clickMarker("apple");
        expect(rightAnswers()).toEqual(["picture"]);
        expect(pressesReachingCanvas).toBe(0);
    });

    it("a click on a text choice's radio button puts no caret in the text and focuses nothing", async () => {
        await clickMarker("apple");
        expect(isRight("apple"), "test setup: the click marked it").toBe(true);
        const selection = window.getSelection()!;
        expect(selection.rangeCount === 0 || selection.isCollapsed).toBe(true);
        expect(
            selection.rangeCount > 0 &&
                el("apple").contains(selection.anchorNode),
            "no caret in the choice's text",
        ).toBe(false);
        expect(el("apple").contains(document.activeElement)).toBe(false);
    });

    it("the corner of a choice is not a control", async () => {
        await clickCorner("picture");
        expect(isRight("picture")).toBe(false);
        expect(pressesReachingCanvas, "the press went on as usual").toBe(1);
    });
});

describe("with radio buttons and checkboxes hidden", () => {
    beforeEach(() => {
        page.setAttribute("data-show-choice-markers", "false");
    });

    it("in single mode, a click on a choice's corner check makes it the one right answer, and a click on the right one unmarks it", async () => {
        await clickCorner("apple");
        expect(rightAnswers()).toEqual(["apple"]);
        await clickCorner("picture");
        expect(rightAnswers()).toEqual(["picture"]);
        await clickCorner("picture");
        expect(rightAnswers()).toEqual([]);
        expect(pressesReachingCanvas).toBe(0);
    });

    it("in multiple mode, a click on a choice's corner check marks or unmarks it alone", async () => {
        page.setAttribute("data-choice-mode", "multiple");
        await clickCorner("apple");
        await clickCorner("pear");
        await clickCorner("picture");
        expect(rightAnswers()).toEqual(["apple", "pear", "picture"]);
        await clickCorner("pear");
        expect(rightAnswers()).toEqual(["apple", "picture"]);
        expect(pressesReachingCanvas).toBe(0);
    });

    it("the place where the radio button would be is not a control", async () => {
        await clickMarker("picture");
        expect(isRight("picture")).toBe(false);
    });
});

describe("clicks that do not mark a choice", () => {
    it("a click elsewhere on a choice leaves it as it was and goes on to the canvas", async () => {
        await clickMiddle("apple");
        await clickMiddle("picture");
        expect(rightAnswers()).toEqual([]);
        expect(pressesReachingCanvas).toBe(2);
        page.setAttribute("data-show-choice-markers", "false");
        await clickMiddle("pear");
        expect(rightAnswers()).toEqual([]);
        expect(pressesReachingCanvas).toBe(3);
    });

    it("an item that is not a choice has no control", async () => {
        await clickMarker("question", true);
        page.setAttribute("data-show-choice-markers", "false");
        await clickCorner("question", true);
        expect(el("question").classList.contains("game-choice")).toBe(false);
        expect(rightAnswers()).toEqual([]);
    });

    it.each([
        "drag-activity-correct",
        "drag-activity-wrong",
        "drag-activity-play",
    ])("on another tab (%s), the controls do nothing", async (tabClass) => {
        wrapper.className = tabClass;
        await clickMarker("apple", true);
        page.setAttribute("data-show-choice-markers", "false");
        await clickCorner("picture", true);
        expect(rightAnswers()).toEqual([]);
    });
});

it("marking a choice changes nothing in the page but its game-choice-correct class", async () => {
    const before = page.outerHTML;
    await clickMarker("pear");
    page.setAttribute("data-show-choice-markers", "false");
    await clickCorner("apple");
    page.setAttribute("data-show-choice-markers", "true");
    expect(rightAnswers(), "test setup: the clicks marked them").toEqual([
        "apple",
    ]);
    const copy = page.cloneNode(true) as HTMLElement;
    copy.removeAttribute("data-show-choice-markers");
    copy.querySelector("#apple")!.classList.remove("game-choice-correct");
    expect(copy.outerHTML).toBe(before);
});
