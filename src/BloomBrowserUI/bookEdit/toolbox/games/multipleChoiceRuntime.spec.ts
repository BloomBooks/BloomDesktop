import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prepareActivity, undoPrepareActivity } from "bloom-player";
import {
    isSelectionCorrect,
    kSelectedChoiceClass,
    prepareMultipleChoice,
    setMultipleChoiceReportScore,
    undoPrepareMultipleChoice,
} from "./multipleChoiceRuntime";

// Playing a multiple-choice game page, as the Play tab does it: bloom-player's prepareActivity()
// first, then prepareMultipleChoice(), and the reverse to stop.

let pageParent: HTMLElement;
let page: HTMLElement;
let choices: HTMLElement[];
let scores: [number, number][];

// A page with four text choices; correctIndexes says which are right answers.
function makePage(mode: string | undefined, correctIndexes: number[]) {
    document.body.innerHTML = "";
    pageParent = document.createElement("div");
    pageParent.classList.add("drag-activity-play");
    page = document.createElement("div");
    page.classList.add("bloom-page");
    page.setAttribute("data-activity", "multiple-choice");
    if (mode) {
        page.setAttribute("data-choice-mode", mode);
    }
    choices = [0, 1, 2, 3].map((i) => {
        const choice = document.createElement("div");
        choice.classList.add("bloom-canvas-element", "game-choice");
        if (correctIndexes.includes(i)) {
            choice.classList.add("game-choice-correct");
        }
        const text = document.createElement("div");
        text.classList.add("bloom-editable", "bloom-visibility-code-on");
        text.textContent = `choice ${i}`;
        choice.appendChild(text);
        page.appendChild(choice);
        return choice;
    });
    for (const buttonClass of [
        "check-button",
        "try-again-button",
        "show-correct-button",
    ]) {
        const button = document.createElement("button");
        button.classList.add(buttonClass, "game-button");
        // Clicks usually land on the button's image.
        button.appendChild(document.createElement("img"));
        page.appendChild(button);
    }
    pageParent.appendChild(page);
    document.body.appendChild(pageParent);
}

function play() {
    prepareActivity(page, () => {});
    prepareMultipleChoice(page);
}

function stopPlaying(p: HTMLElement) {
    undoPrepareMultipleChoice(p);
    undoPrepareActivity(p);
}

function tap(element: Element) {
    element.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
}

function clickButton(buttonClass: string) {
    tap(page.querySelector(`.${buttonClass} img`)!);
}

function selected(): number[] {
    return choices
        .map((c, i) => (c.classList.contains(kSelectedChoiceClass) ? i : -1))
        .filter((i) => i >= 0);
}

function state(): string[] {
    return [
        "drag-activity-correct",
        "drag-activity-wrong",
        "drag-activity-solution",
    ].filter((c) => pageParent.classList.contains(c));
}

beforeEach(() => {
    scores = [];
    setMultipleChoiceReportScore((possible, actual) =>
        scores.push([possible, actual]),
    );
});

afterEach(() => {
    stopPlaying(page);
});

describe("selecting choices", () => {
    it("in single mode, selecting a choice deselects the one selected before", () => {
        makePage("single", [0]);
        play();
        tap(choices[1]);
        expect(selected()).toEqual([1]);
        tap(choices[2]);
        expect(selected()).toEqual([2]);
        tap(choices[2]);
        expect(selected(), "tapping it again leaves it selected").toEqual([2]);
    });

    it("with no data-choice-mode, works as single mode", () => {
        makePage(undefined, [0]);
        play();
        tap(choices[1]);
        tap(choices[3]);
        expect(selected()).toEqual([3]);
    });

    it("in multiple mode, selections accumulate and a second tap deselects", () => {
        makePage("multiple", [0]);
        play();
        tap(choices[0]);
        tap(choices[2]);
        tap(choices[3]);
        expect(selected()).toEqual([0, 2, 3]);
        tap(choices[2]);
        expect(selected()).toEqual([0, 3]);
    });

    it("a tap on the text inside a choice selects the choice", () => {
        makePage("single", [0]);
        play();
        tap(choices[1].firstElementChild!);
        expect(selected()).toEqual([1]);
    });

    it("a video choice is selected by its marker, not by tapping the video, when markers show", () => {
        makePage("single", [0]);
        const videoContainer = document.createElement("div");
        videoContainer.classList.add("bloom-videoContainer");
        const video = document.createElement("video");
        videoContainer.appendChild(video);
        choices[1].appendChild(videoContainer);
        play();
        tap(video);
        expect(selected(), "tapping the video only plays it").toEqual([]);
        tap(choices[1]); // the marker is drawn by the choice itself
        expect(selected()).toEqual([1]);
    });

    it("a video choice is selected by tapping the video when markers are hidden", () => {
        makePage("single", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const videoContainer = document.createElement("div");
        videoContainer.classList.add("bloom-videoContainer");
        const video = document.createElement("video");
        videoContainer.appendChild(video);
        choices[1].appendChild(videoContainer);
        play();
        tap(video);
        expect(selected()).toEqual([1]);
    });

    // In Bloom, the video's own click handler (handleVideoClick in bloomVideo.ts) plays it and stops
    // the click there, so the choice never hears it on the way up.
    it("when markers are hidden, tapping a video that stops the click still selects its choice", () => {
        makePage("single", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const videoContainer = document.createElement("div");
        videoContainer.classList.add("bloom-videoContainer");
        const video = document.createElement("video");
        videoContainer.appendChild(video);
        choices[1].appendChild(videoContainer);
        let videoHeardTheClick = false;
        video.addEventListener("click", (e) => {
            videoHeardTheClick = true;
            e.stopPropagation();
        });
        play();
        tap(video);
        expect(videoHeardTheClick, "the video still gets the click").toBe(true);
        expect(selected()).toEqual([1]);
    });

    it("when markers are hidden, in multiple mode, one tap on a video selects its choice once", () => {
        makePage("multiple", [0]);
        page.setAttribute("data-show-choice-markers", "false");
        const videoContainer = document.createElement("div");
        videoContainer.classList.add("bloom-videoContainer");
        const video = document.createElement("video");
        videoContainer.appendChild(video);
        choices[1].appendChild(videoContainer);
        play();
        tap(video);
        expect(selected(), "a second toggle would deselect it").toEqual([1]);
        tap(video);
        expect(selected(), "a second tap deselects it").toEqual([]);
    });

    it("taps do nothing before play is prepared", () => {
        makePage("single", [0]);
        tap(choices[1]);
        expect(selected()).toEqual([]);
    });
});

describe("isSelectionCorrect", () => {
    it("is true only when the selection is exactly the right answers", () => {
        makePage("multiple", [0, 2]);
        const select = (indexes: number[]) =>
            choices.forEach((c, i) =>
                c.classList.toggle(kSelectedChoiceClass, indexes.includes(i)),
            );
        select([0, 2]);
        expect(isSelectionCorrect(page)).toBe(true);
        select([0]);
        expect(isSelectionCorrect(page), "missed one of two").toBe(false);
        select([0, 2, 3]);
        expect(isSelectionCorrect(page), "right ones plus a wrong one").toBe(
            false,
        );
        select([]);
        expect(isSelectionCorrect(page), "nothing selected").toBe(false);
    });
});

describe("Check", () => {
    it("a right answer shows Correct and scores 1 of 1", () => {
        makePage("single", [2]);
        play();
        tap(choices[2]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-correct"]);
        expect(scores).toEqual([[1, 1]]);
    });

    it("a wrong answer shows Wrong, not the drag games' check, which would call it correct", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
        expect(scores).toEqual([[1, 0]]);
    });

    it("in multiple mode, a right one plus a wrong one is wrong", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[0]);
        tap(choices[2]);
        tap(choices[3]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
    });

    it("in multiple mode, missing one of two right ones is wrong", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[0]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-wrong"]);
    });

    it("in multiple mode, both right ones is correct", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[2]);
        tap(choices[0]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-correct"]);
    });

    it("once checked, taps do not change the selection", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        clickButton("check-button");
        tap(choices[3]);
        expect(selected()).toEqual([1]);
    });
});

describe("Try Again and Show Answer", () => {
    it("Try Again clears the state and the selection", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[1]);
        tap(choices[2]);
        clickButton("check-button");
        expect(state(), "test setup").toEqual(["drag-activity-wrong"]);

        clickButton("try-again-button");
        expect(state()).toEqual([]);
        expect(selected()).toEqual([]);
        tap(choices[0]);
        expect(selected(), "the reader can choose again").toEqual([0]);
    });

    it("with no page settings, a finished page shows neither Next nor Play again, as before", () => {
        makePage("single", [0]);
        play();
        tap(choices[1]);
        clickButton("check-button");
        clickButton("show-correct-button");

        expect(page.querySelector(".game-next-button")).toBeNull();
        expect(page.querySelector(".game-play-again-button")).toBeNull();
    });

    it("Show Answer selects exactly the right answers and shows the solution", () => {
        makePage("multiple", [0, 2]);
        play();
        tap(choices[1]);
        tap(choices[2]);
        clickButton("check-button");
        expect(state(), "test setup").toEqual(["drag-activity-wrong"]);

        clickButton("show-correct-button");
        expect(state()).toEqual(["drag-activity-solution"]);
        expect(selected()).toEqual([0, 2]);
    });
});

describe("undoPrepareMultipleChoice", () => {
    it("leaves no selection and no working listeners", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        expect(selected(), "test setup").toEqual([1]);

        stopPlaying(page);

        expect(page.getElementsByClassName(kSelectedChoiceClass).length).toBe(
            0,
        );
        tap(choices[3]);
        expect(selected(), "taps no longer select").toEqual([]);
        clickButton("check-button");
        expect(state(), "Check no longer does anything").toEqual([]);
        expect(scores).toEqual([]);
    });

    it("is safe on a page never prepared, and twice", () => {
        makePage("single", [2]);
        stopPlaying(page);
        stopPlaying(page);
        expect(selected()).toEqual([]);
    });

    it("on a copy, removes the selection but leaves the live page playing", () => {
        makePage("single", [2]);
        play();
        tap(choices[1]);
        const copy = page.cloneNode(true) as HTMLElement;

        stopPlaying(copy);

        expect(copy.getElementsByClassName(kSelectedChoiceClass).length).toBe(
            0,
        );
        expect(selected(), "live page keeps its selection").toEqual([1]);
        tap(choices[3]);
        expect(selected(), "live page still plays").toEqual([3]);
    });

    it("the page can be played again after play ends", () => {
        makePage("single", [2]);
        play();
        stopPlaying(page);
        play();
        tap(choices[2]);
        clickButton("check-button");
        expect(state()).toEqual(["drag-activity-correct"]);
    });
});

// The page settings (data-game-settings) work on a multiple-choice page as on the drag games,
// through bloom-player's shared game page code.
describe("page settings", () => {
    function playWithSettings(
        mode: string,
        correctIndexes: number[],
        settings: object,
    ) {
        makePage(mode, correctIndexes);
        page.setAttribute("data-game-settings", JSON.stringify(settings));
        play();
    }
    const finishedButtons = () => ({
        next: page.querySelector<HTMLElement>(".game-next-button"),
        playAgain: page.querySelector<HTMLElement>(".game-play-again-button"),
    });
    const isFinished = () =>
        pageParent.classList.contains("game-page-finished");

    it("tryAgainKeepsPlayersWork: Try Again keeps the selection", () => {
        playWithSettings("multiple", [0, 2], {
            tryAgainKeepsPlayersWork: true,
        });
        tap(choices[1]);
        tap(choices[2]);
        clickButton("check-button");
        expect(state(), "test setup").toEqual(["drag-activity-wrong"]);

        clickButton("try-again-button");

        expect(state()).toEqual([]);
        expect(selected()).toEqual([1, 2]);
    });

    it("offerShowAnswer false marks the page so that Show Answer is hidden", () => {
        playWithSettings("single", [0], { offerShowAnswer: false });

        expect(
            pageParent.classList.contains("game-page-hides-show-answer"),
        ).toBe(true);
    });

    it("with a limit of two tries, the first wrong answer offers Try Again and the second finishes the page", () => {
        playWithSettings("single", [0], { allowTriesPerTask: 2 });
        tap(choices[1]);
        clickButton("check-button");
        expect(isFinished()).toBe(false);
        expect(finishedButtons().next).toBeNull();

        clickButton("try-again-button");
        tap(choices[2]);
        clickButton("check-button");

        expect(isFinished()).toBe(true);
        expect(finishedButtons().next).not.toBeNull();
        expect(finishedButtons().playAgain).not.toBeNull();
    });

    it("a right answer and Show Answer each finish a page that has settings", () => {
        playWithSettings("single", [0], { allowTriesPerTask: 3 });
        tap(choices[0]);
        clickButton("check-button");
        expect(isFinished()).toBe(true);
        stopPlaying(page);

        playWithSettings("single", [0], { allowTriesPerTask: 3 });
        tap(choices[1]);
        clickButton("check-button");
        clickButton("show-correct-button");
        expect(isFinished()).toBe(true);
    });

    it("Play again clears the selection and the result, with every try back", () => {
        playWithSettings("single", [0], { allowTriesPerTask: 1 });
        tap(choices[1]);
        clickButton("check-button");
        expect(isFinished(), "test setup").toBe(true);

        tap(finishedButtons().playAgain!);

        expect(isFinished()).toBe(false);
        expect(state()).toEqual([]);
        expect(selected()).toEqual([]);
        expect(finishedButtons().playAgain).toBeNull();
        tap(choices[2]);
        expect(selected(), "the reader can choose again").toEqual([2]);
        clickButton("check-button");
        expect(isFinished(), "one wrong answer again uses the one try").toBe(
            true,
        );
    });
});
