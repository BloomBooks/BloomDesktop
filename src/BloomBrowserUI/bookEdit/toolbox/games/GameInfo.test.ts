import { describe, expect, test } from "vitest";
import {
    GameType,
    getGameType,
    isCanvasGameActivityType,
    isCanvasGamePage,
    isDragActivityType,
    isInCanvasGame,
    isPageBloomGame,
} from "./GameInfo";

// Which pages are canvas games (the ones with the Start, Correct, Wrong and Play tabs), and which of
// those are played by dragging.

const canvasGameActivities = [
    "drag-letter-to-target",
    "drag-sort-sentence",
    "drag-image-to-target",
    "multiple-choice",
];
const olderGameActivities = ["simple-dom-choice", "simple-checkbox-quiz"];

function makePage(activity: string, toolId = "game"): HTMLElement {
    const page = document.createElement("div");
    page.className = "bloom-page";
    page.setAttribute("data-activity", activity);
    page.setAttribute("data-tool-id", toolId);
    return page;
}

describe("isCanvasGameActivityType", () => {
    test.each(canvasGameActivities)("%s is a canvas game", (activity) => {
        expect(isCanvasGameActivityType(activity)).toBe(true);
    });
    test.each([...olderGameActivities, "", "iframe"])(
        "'%s' is not a canvas game",
        (activity) => {
            expect(isCanvasGameActivityType(activity)).toBe(false);
        },
    );
});

describe("isDragActivityType", () => {
    test("the drag games are played by dragging", () => {
        expect(isDragActivityType("drag-image-to-target")).toBe(true);
        expect(isDragActivityType("drag-sort-sentence")).toBe(true);
    });
    test("multiple choice is a canvas game that is not played by dragging", () => {
        expect(isCanvasGameActivityType("multiple-choice")).toBe(true);
        expect(isDragActivityType("multiple-choice")).toBe(false);
    });
});

describe("isCanvasGamePage", () => {
    test("a multiple-choice page of the Game tool shows the game tabs", () => {
        expect(isCanvasGamePage(makePage("multiple-choice"))).toBe(true);
    });
    test("a drag game page of the Game tool shows the game tabs", () => {
        expect(isCanvasGamePage(makePage("drag-image-to-target"))).toBe(true);
    });
    test("an older game page does not show the game tabs", () => {
        expect(isCanvasGamePage(makePage("simple-checkbox-quiz"))).toBe(false);
    });
    test("a page that does not belong to the Game tool does not show the game tabs", () => {
        expect(isCanvasGamePage(makePage("multiple-choice", "canvas"))).toBe(
            false,
        );
    });
});

describe("isInCanvasGame", () => {
    test("an element inside a multiple-choice page is in a canvas game", () => {
        const page = makePage("multiple-choice");
        const child = document.createElement("div");
        page.appendChild(child);
        expect(isInCanvasGame(child)).toBe(true);
    });
    test("an element on no game page is not", () => {
        const page = makePage("");
        const child = document.createElement("div");
        page.appendChild(child);
        expect(isInCanvasGame(child)).toBe(false);
    });
});

describe("getGameType and isPageBloomGame", () => {
    test("multiple choice is a known game", () => {
        const page = makePage("multiple-choice");
        expect(getGameType("multiple-choice", page)).toBe(
            GameType.MultipleChoice,
        );
        expect(isPageBloomGame(page)).toBe(true);
    });
    test("the other game types are unchanged", () => {
        expect(getGameType("drag-sort-sentence", null)).toBe(
            GameType.DragSortSentence,
        );
        expect(getGameType("simple-checkbox-quiz", null)).toBe(
            GameType.CheckboxQuiz,
        );
        expect(getGameType("something-else", null)).toBe(GameType.Unknown);
    });
});
