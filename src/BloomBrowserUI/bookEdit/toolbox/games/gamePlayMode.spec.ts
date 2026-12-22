import { describe, it, expect, beforeEach, vi } from "vitest";
import { setPlayerUrlPrefixFromWindowLocationHref } from "bloom-player";
import {
    defaultWrongSoundUrl,
    endPlayModeAsPageUnloads,
    preparePageForPlay,
    removePlayModeMarkupFromClone,
    takePageOutOfPlayMode,
} from "./gamePlayMode";
import { removeToolboxMarkup, removeToolMarkupFromPageClone } from "../toolbox";

// The game tool's Play tab, as far as what gets saved is concerned: entering Play twice must not make
// the tester's drags look like the author's positions, and nothing play mode does to the page may
// reach the book.

// What the Next button of a finished game page does; most tests never press it.
const noEndPlay = () => {};

const authoredLeft = "10px";
const authoredTop = "20px";

function makeActivityPage() {
    document.body.innerHTML = "";
    const page = document.createElement("div");
    page.classList.add("bloom-page");
    page.setAttribute("data-activity", "drag-letter-to-target");
    const draggable = document.createElement("div");
    draggable.setAttribute("data-draggable-id", "d1");
    draggable.style.left = authoredLeft;
    draggable.style.top = authoredTop;
    page.appendChild(draggable);
    document.body.appendChild(page);
    return { page, draggable };
}

function dragTo(draggable: HTMLElement, left: string, top: string) {
    draggable.style.left = left;
    draggable.style.top = top;
    draggable.classList.add("bloom-draggedToTarget");
}

function savedCopyOf(page: HTMLElement): HTMLElement {
    const copy = page.cloneNode(true) as HTMLElement;
    removePlayModeMarkupFromClone(copy);
    return copy.querySelector<HTMLElement>("[data-draggable-id]")!;
}

describe("preparePageForPlay", () => {
    let page: HTMLElement;
    let draggable: HTMLElement;
    beforeEach(() => {
        ({ page, draggable } = makeActivityPage());
    });

    it("prepares a page that is not in play mode", () => {
        expect(preparePageForPlay(page, noEndPlay)).toBe(true);
        takePageOutOfPlayMode(page);
    });

    it("asked again while the page is in play, keeps the author's positions", () => {
        expect(preparePageForPlay(page, noEndPlay)).toBe(true);
        dragTo(draggable, "300px", "400px");

        // Clicking the Play tab again, or the toolbox asking for the current tab again.
        expect(preparePageForPlay(page, noEndPlay)).toBe(false);

        const saved = savedCopyOf(page);
        expect(saved.style.left).toBe(authoredLeft);
        expect(saved.style.top).toBe(authoredTop);
        expect(draggable.style.left, "the live page goes on being played").toBe(
            "300px",
        );

        takePageOutOfPlayMode(page);
        expect(draggable.style.left, "leaving Play puts it back").toBe(
            authoredLeft,
        );
        expect(draggable.style.top).toBe(authoredTop);
    });

    it("does not add a second set of order-sentence words", () => {
        const sentence = document.createElement("div");
        sentence.classList.add("drag-item-order-sentence");
        const content = document.createElement("div");
        content.classList.add("bloom-content1", "bloom-visibility-code-on");
        content.textContent = "one two three";
        sentence.appendChild(content);
        page.appendChild(sentence);

        preparePageForPlay(page, noEndPlay);
        expect(
            page.getElementsByClassName("drag-item-random-sentence").length,
            "test setup: play mode adds the shuffled words",
        ).toBe(1);
        preparePageForPlay(page, noEndPlay);
        expect(
            page.getElementsByClassName("drag-item-random-sentence").length,
        ).toBe(1);
        takePageOutOfPlayMode(page);
    });

    it("prepares the page again once play mode on it has ended", () => {
        preparePageForPlay(page, noEndPlay);
        takePageOutOfPlayMode(page); // e.g. the Start tab is chosen
        expect(preparePageForPlay(page, noEndPlay)).toBe(true);
        takePageOutOfPlayMode(page);
    });

    it("cleaning a copy does not end play mode on the live page", () => {
        preparePageForPlay(page, noEndPlay);
        dragTo(draggable, "300px", "400px");
        savedCopyOf(page);
        expect(preparePageForPlay(page, noEndPlay)).toBe(false);
        takePageOutOfPlayMode(page);
    });

    it("prepares a reloaded page, which is a new element", () => {
        preparePageForPlay(page, noEndPlay);
        const reloaded = makeActivityPage();
        expect(preparePageForPlay(reloaded.page, noEndPlay)).toBe(true);
        takePageOutOfPlayMode(reloaded.page);
    });
});

describe("removePlayModeMarkupFromClone", () => {
    it("removes what playing leaves on the page", () => {
        // (touch-action is checked in gamePlayMode.browser.spec.ts: jsdom ignores it.)
        const { page, draggable } = makeActivityPage();
        preparePageForPlay(page, noEndPlay);

        // Mid-drag, with narration playing and a video that would not start.
        draggable.classList.add("bloom-ui-dragging");
        const text = document.createElement("span");
        text.classList.add("audio-sentence", "ui-audioCurrent");
        text.classList.add("ui-suppressHighlight");
        page.appendChild(text);
        const canvas = document.createElement("div");
        canvas.classList.add("bloom-canvas", "ui-audioCurrentImg");
        page.appendChild(canvas);
        const videoContainer = document.createElement("div");
        videoContainer.classList.add("bloom-videoContainer", "autoplayBlocked");
        videoContainer.appendChild(document.createElement("video"));
        const errorMessage = document.createElement("div");
        errorMessage.classList.add("video-error-message");
        videoContainer.appendChild(errorMessage);
        page.appendChild(videoContainer);
        // A draggable whose start position was not recorded, as for one added during play.
        const other = document.createElement("div");
        other.setAttribute("data-draggable-id", "d2");
        other.classList.add("bloom-draggedToTarget");
        page.appendChild(other);

        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);

        for (const className of [
            "bloom-ui-dragging",
            "bloom-draggedToTarget",
            "ui-audioCurrent",
            "ui-audioCurrentImg",
            "ui-suppressHighlight",
            "autoplayBlocked",
            "video-error-message",
        ]) {
            expect(
                copy.getElementsByClassName(className).length,
                `${className} should not be saved`,
            ).toBe(0);
        }
        const savedDraggable = copy.querySelector<HTMLElement>(
            "[data-draggable-id='d1']",
        )!;
        expect(savedDraggable.style.left, "authored styles stay").toBe(
            authoredLeft,
        );
        expect(
            copy.querySelector(".audio-sentence"),
            "the content itself stays",
        ).not.toBeNull();

        expect(
            draggable.classList.contains("bloom-ui-dragging"),
            "the live page is left alone",
        ).toBe(true);
        takePageOutOfPlayMode(page);
    });
});

describe("play mode, whichever tool is open", () => {
    // These go through the toolbox's own entry points, with no tool expanded: the tester can play
    // a game page with any tool open, or none, and the save and the page change must still deal
    // with play mode.

    it("a save while playing records the author's positions with no tool open", () => {
        const { page, draggable } = makeActivityPage();
        preparePageForPlay(page, noEndPlay);
        dragTo(draggable, "300px", "400px");
        draggable.classList.add("bloom-ui-dragging");

        const copy = page.cloneNode(true) as HTMLElement;
        removeToolMarkupFromPageClone(copy);

        const saved = copy.querySelector<HTMLElement>("[data-draggable-id]")!;
        expect(saved.style.left).toBe(authoredLeft);
        expect(saved.style.top).toBe(authoredTop);
        expect(saved.classList.contains("bloom-ui-dragging")).toBe(false);
        expect(draggable.style.left, "the live page goes on being played").toBe(
            "300px",
        );
        takePageOutOfPlayMode(page);
    });

    it("a save while playing records the page's text as editable, as every other tab does", () => {
        const { page, draggable } = makeActivityPage();
        draggable.classList.add("bloom-canvas-element");
        const text = document.createElement("div");
        text.classList.add("bloom-editable");
        draggable.appendChild(text);
        preparePageForPlay(page, noEndPlay);
        // What CanvasElementEditingSuspension does to the live page in Play.
        text.setAttribute("contenteditable", "false");

        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);

        expect(
            copy
                .querySelector(".bloom-editable")!
                .getAttribute("contenteditable"),
        ).toBe("true");
        expect(
            text.getAttribute("contenteditable"),
            "live page untouched",
        ).toBe("false");
        takePageOutOfPlayMode(page);
    });

    it("a save when no page is in play mode leaves the copy alone", () => {
        const { page, draggable } = makeActivityPage();
        // An authored position that differs from anything play recorded earlier.
        draggable.style.left = "55px";
        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);
        expect(
            copy.querySelector<HTMLElement>("[data-draggable-id]")!.style.left,
        ).toBe("55px");
    });

    it("leaving the page ends play mode with no tool open", () => {
        const { page, draggable } = makeActivityPage();
        preparePageForPlay(page, noEndPlay);
        dragTo(draggable, "300px", "400px");

        removeToolboxMarkup();

        expect(draggable.style.left).toBe(authoredLeft);
        expect(
            preparePageForPlay(page, noEndPlay),
            "play mode is over, so the page is prepared afresh",
        ).toBe(true);
        takePageOutOfPlayMode(page);
    });

    it("leaving a page that is not in play mode does nothing to it", () => {
        const { draggable } = makeActivityPage();
        draggable.style.left = "55px";
        endPlayModeAsPageUnloads();
        expect(draggable.style.left).toBe("55px");
    });

    it("Play loads the page's sounds from its own book, whatever bloom-player was told before", () => {
        // With a tool other than the Game tool open, nothing else tells bloom-player where this
        // page's book is, so Play must, or it asks for the book's sounds somewhere they are not.
        setPlayerUrlPrefixFromWindowLocationHref(
            "http://localhost:8089/bloom/somewhere-else/toolbox.html",
        );
        const { page } = makeActivityPage();
        page.setAttribute("data-correct-sound", "tada #1.mp3");
        const href = page.ownerDocument.defaultView!.location.href;
        const bookFolderUrl = href.substring(0, href.lastIndexOf("/"));
        const loadingSoundUrls = () =>
            Array.from(
                page.querySelectorAll<HTMLAudioElement>(
                    "audio[data-preload-sound]",
                ),
            ).map((audio) => audio.dataset.preloadSound!);
        expect(
            loadingSoundUrls(),
            "test setup: nothing is loading before Play",
        ).toEqual([]);

        preparePageForPlay(page, noEndPlay);

        expect(loadingSoundUrls()).toEqual([
            bookFolderUrl + "/audio/" + encodeURIComponent("tada #1.mp3"),
            // The page names no wrong-answer sound, so Play uses the default one.
            defaultWrongSoundUrl,
        ]);
        takePageOutOfPlayMode(page);
    });
});

describe("a multiple-choice page", () => {
    // Play on a multiple-choice page lets the reader select choices; a selection is play state,
    // never part of the book.

    function makeMultipleChoicePage() {
        document.body.innerHTML = "";
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        page.setAttribute("data-activity", "multiple-choice");
        const choice = document.createElement("div");
        choice.classList.add("bloom-canvas-element", "game-choice");
        page.appendChild(choice);
        const correctChoice = document.createElement("div");
        correctChoice.classList.add(
            "bloom-canvas-element",
            "game-choice",
            "game-choice-correct",
        );
        page.appendChild(correctChoice);
        document.body.appendChild(page);
        return { page, choice, correctChoice };
    }

    // bloom-player's prepareActivity() plays a multiple-choice page by itself, so the Play tab
    // needs no code of its own for these pages.
    it("in Play, a tap selects a choice and Check marks the right one right", () => {
        const { page, correctChoice } = makeMultipleChoicePage();
        const pageParent = document.createElement("div");
        document.body.appendChild(pageParent);
        pageParent.appendChild(page);
        const checkButton = document.createElement("button");
        checkButton.classList.add("check-button");
        page.appendChild(checkButton);
        preparePageForPlay(page, noEndPlay);

        correctChoice.click();
        checkButton.click();

        expect(correctChoice.classList.contains("game-choice-selected")).toBe(
            true,
        );
        expect(pageParent.classList.contains("drag-activity-correct")).toBe(
            true,
        );
        takePageOutOfPlayMode(page);
        expect(
            correctChoice.classList.contains("game-choice-selected"),
            "leaving Play clears the selection",
        ).toBe(false);
    });

    it("a save while playing does not record which choices the reader selected", () => {
        const { page, choice } = makeMultipleChoicePage();
        expect(preparePageForPlay(page, noEndPlay)).toBe(true);
        choice.classList.add("game-choice-selected"); // the reader tapped it

        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);

        expect(copy.getElementsByClassName("game-choice-selected").length).toBe(
            0,
        );
        expect(
            copy.getElementsByClassName("game-choice").length,
            "the choices themselves stay",
        ).toBe(2);
        expect(
            copy.getElementsByClassName("game-choice-correct").length,
            "the right answer stays",
        ).toBe(1);
        expect(
            choice.classList.contains("game-choice-selected"),
            "the live page goes on being played",
        ).toBe(true);
        takePageOutOfPlayMode(page);
    });

    it("a save when the page is not in play mode still drops a selection", () => {
        const { page, choice } = makeMultipleChoicePage();
        choice.classList.add("game-choice-selected");

        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);

        expect(copy.getElementsByClassName("game-choice-selected").length).toBe(
            0,
        );
    });

    it("leaving Play clears the selection on the live page", () => {
        const { page, choice } = makeMultipleChoicePage();
        preparePageForPlay(page, noEndPlay);
        choice.classList.add("game-choice-selected");

        takePageOutOfPlayMode(page);

        expect(choice.classList.contains("game-choice-selected")).toBe(false);
        expect(
            preparePageForPlay(page, noEndPlay),
            "play mode is over, so the page is prepared afresh",
        ).toBe(true);
        takePageOutOfPlayMode(page);
    });
});

describe("a finished game page in the Play tab", () => {
    it("offers Next and Play again in Bloom's words, and Next ends play", () => {
        const { page } = makeActivityPage();
        page.setAttribute("data-game-settings", '{"allowTriesPerTask":1}');
        const check = document.createElement("button");
        check.classList.add("check-button", "game-button");
        page.appendChild(check);
        const endPlay = vi.fn();
        expect(preparePageForPlay(page, endPlay)).toBe(true);

        // The page's one draggable has no target, so any answer is right.
        check.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        const next = page.querySelector<HTMLElement>(".game-next-button");
        const playAgain = page.querySelector<HTMLElement>(
            ".game-play-again-button",
        );
        expect(next?.textContent).toBe("Next");
        expect(playAgain?.textContent).toBe("Play again");
        expect(endPlay).not.toHaveBeenCalled();

        next!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        expect(endPlay).toHaveBeenCalledTimes(1);
        takePageOutOfPlayMode(page);
    });
});

describe("the score of a page that adds to one", () => {
    const scoreOf = (page: HTMLElement) => ({
        numbers: page.parentElement!.querySelector(".game-score-numbers")
            ?.textContent,
        words: page.parentElement!.querySelector(".game-score-words")
            ?.textContent,
    });

    it("shows while the page is played, and starts afresh after the author leaves Play", () => {
        const { page } = makeActivityPage();
        page.setAttribute("data-game-settings", '{"addScoreTo":"level1"}');
        const check = document.createElement("button");
        check.classList.add("check-button", "game-button");
        page.appendChild(check);

        preparePageForPlay(page, noEndPlay);
        expect(scoreOf(page).numbers).toBe("0 / 0");
        // The page's one draggable has no target, so any answer is right.
        check.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        expect(scoreOf(page)).toEqual({
            numbers: "1 / 1",
            words: "Score: 1 of 1",
        });

        takePageOutOfPlayMode(page);
        expect(scoreOf(page).numbers).toBeUndefined();

        preparePageForPlay(page, noEndPlay);
        expect(scoreOf(page).numbers).toBe("0 / 0");
        takePageOutOfPlayMode(page);
    });
});

describe("the videos of a game page", () => {
    // jsdom plays no video, so this one only remembers what was asked of it.
    function addPlayingVideo(page: HTMLElement) {
        const container = document.createElement("div");
        container.classList.add("bloom-videoContainer", "playing");
        const video = document.createElement("video");
        let isPaused = false;
        Object.defineProperty(video, "paused", { get: () => isPaused });
        video.pause = () => {
            isPaused = true;
        };
        video.currentTime = 3;
        container.appendChild(video);
        page.appendChild(container);
        return { container, video };
    }

    it("stop when Check is pressed, and can be played again from the start", () => {
        const { page } = makeActivityPage();
        const { container, video } = addPlayingVideo(page);
        const check = document.createElement("button");
        check.classList.add("check-button", "game-button");
        page.appendChild(check);
        preparePageForPlay(page, noEndPlay);
        expect(video.paused, "test setup: Play leaves it playing").toBe(false);

        check.dispatchEvent(new MouseEvent("click", { bubbles: true }));

        expect(video.paused).toBe(true);
        expect(video.currentTime).toBe(0);
        expect(container.classList.contains("playing")).toBe(false);
        takePageOutOfPlayMode(page);
    });
});

describe("a page whose answers are shuffled", () => {
    const authoredTops = ["10px", "60px", "110px", "160px"];
    function makeShuffledPage() {
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        page.setAttribute("data-activity", "multiple-choice");
        page.setAttribute("data-game-settings", '{"shuffleOptions":true}');
        const canvas = document.createElement("div");
        canvas.classList.add("bloom-canvas");
        page.appendChild(canvas);
        authoredTops.forEach((top) => {
            const choice = document.createElement("div");
            choice.classList.add("bloom-canvas-element", "game-choice");
            choice.style.cssText = `left: 20px; top: ${top}; width: 100px; height: 40px;`;
            // jsdom does no layout.
            Object.defineProperties(choice, {
                offsetLeft: { get: () => parseFloat(choice.style.left) },
                offsetTop: { get: () => parseFloat(choice.style.top) },
                offsetWidth: { get: () => 100 },
                offsetHeight: { get: () => 40 },
            });
            canvas.appendChild(choice);
        });
        Object.defineProperties(canvas, {
            offsetWidth: { get: () => 400 },
            offsetHeight: { get: () => 300 },
        });
        document.body.innerHTML = "";
        document.body.appendChild(page);
        return page;
    }
    const topsOf = (page: HTMLElement) =>
        Array.from(page.querySelectorAll<HTMLElement>(".game-choice")).map(
            (choice) => choice.style.top,
        );

    it("is saved, and left after Play, with the answers where the author put them", () => {
        const page = makeShuffledPage();
        // With this, the order drawn is never the author's.
        const random = vi.spyOn(Math, "random").mockReturnValue(0);
        preparePageForPlay(page, noEndPlay);
        random.mockRestore();
        expect(
            topsOf(page),
            "test setup: Play shuffled the answers",
        ).not.toEqual(authoredTops);

        const copy = page.cloneNode(true) as HTMLElement;
        removePlayModeMarkupFromClone(copy);
        expect(topsOf(copy)).toEqual(authoredTops);

        takePageOutOfPlayMode(page);
        expect(topsOf(page)).toEqual(authoredTops);
    });
});
