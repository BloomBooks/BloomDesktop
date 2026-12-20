// Playing a multiple-choice game page: the reader taps canvas elements (the choices) to select them,
// then taps Check, and sees the author's Correct or Wrong screen, with Try Again and Show Answer,
// as in the drag games.
//
// This file is meant to move into bloom-player next to dragActivityRuntime.ts, so it imports
// nothing from Bloom: only what the bloom-player package exports.
//
// The markup it works with:
// - the page has data-activity="multiple-choice";
// - data-choice-mode on the page is "single" (selecting a choice deselects the others) or
//   "multiple" (any number may be selected). Absent means single;
// - data-show-choice-markers on the page is "false" when the choices show no radio button or
//   checkbox (the CSS in Games.less draws those);
// - a choice is a canvas element with the class game-choice; a right answer also has
//   game-choice-correct;
// - during play a selected choice has game-choice-selected. Play adds it; undoPrepareMultipleChoice
//   removes it, and it must never be saved.
//
// The page's settings (data-game-settings: a limit on tries, whether Try Again keeps the player's
// selection, whether Show Answer is offered, Next and Play again on the finished page) work as on the
// drag games, through the same bloom-player functions (gamePagePlay.ts there).
//
// The host calls bloom-player's prepareActivity(page) first and then prepareMultipleChoice(page);
// to end play, undoPrepareMultipleChoice(page) and then undoPrepareActivity(page).
// prepareActivity wires the Check button to the drag games' performCheck, which calls a page with
// no draggables correct, and wires Try Again and Show Answer to the drag games' versions. So
// prepareMultipleChoice listens for clicks on those buttons in the capture phase on the page,
// which runs before any listener on the buttons, and stops the event there.

import {
    classSetter,
    getAudioSentencesOfVisibleEditables,
    getSettingsOfPlayingPage,
    playAllAudio,
    playAllVideo,
    playCorrectOrWrongSound,
    recordRightAnswer,
    recordShowAnswer,
    recordWrongAnswer,
    startPlayingGamePage,
    stopPlayAllVideoPlayback,
} from "bloom-player";

export const kChoiceClass = "game-choice";
export const kCorrectChoiceClass = "game-choice-correct";
export const kSelectedChoiceClass = "game-choice-selected";

export type ChoiceMode = "single" | "multiple";

// The live page that prepareMultipleChoice() has put into play, if any.
let preparedPage: HTMLElement | undefined;

// Bloom Player sets this to record the reader's score. In dragActivityRuntime the equivalent is a
// module variable that only its own setReportScore() can set, so until this file moves into
// bloom-player, a host that wants multiple-choice scores sets them here.
let reportScore: (possible: number, actual: number) => void = () => {};

/** Sets the function called with (possible, actual) each time the reader checks an answer. */
export function setMultipleChoiceReportScore(
    reportScoreFunction: (possible: number, actual: number) => void,
): void {
    reportScore = reportScoreFunction;
}

/** Whether the page lets the reader select one choice or several. */
export function getChoiceMode(page: HTMLElement): ChoiceMode {
    return page.getAttribute("data-choice-mode") === "multiple"
        ? "multiple"
        : "single";
}

/** Whether the choices on the page show a radio button or checkbox. */
export function areChoiceMarkersShown(page: HTMLElement): boolean {
    return page.getAttribute("data-show-choice-markers") !== "false";
}

/** The choices on the page, in document order. */
export function getChoices(page: HTMLElement): HTMLElement[] {
    return Array.from(page.querySelectorAll<HTMLElement>(`.${kChoiceClass}`));
}

/**
 * True if the choices that are selected are exactly the ones that are right answers: no right
 * answer missed, and no wrong one selected.
 */
export function isSelectionCorrect(page: HTMLElement): boolean {
    return getChoices(page).every(
        (choice) =>
            choice.classList.contains(kSelectedChoiceClass) ===
            choice.classList.contains(kCorrectChoiceClass),
    );
}

/**
 * What a tap on a choice does to the selection. In multiple mode it toggles the choice. In single
 * mode it selects the choice and deselects every other one; like a radio button, tapping the
 * selected choice again leaves it selected.
 */
export function tapChoice(page: HTMLElement, choice: HTMLElement): void {
    if (getChoiceMode(page) === "multiple") {
        choice.classList.toggle(kSelectedChoiceClass);
        return;
    }
    getChoices(page).forEach((other) =>
        other.classList.toggle(kSelectedChoiceClass, other === choice),
    );
}

/** Deselects every choice on the page. */
export function clearSelection(page: HTMLElement): void {
    getChoices(page).forEach((choice) =>
        choice.classList.remove(kSelectedChoiceClass),
    );
}

/**
 * What the Check button does: decides whether the selection is correct, shows the Correct or
 * Wrong state, plays its sound and then the narration and videos of the items that state shows,
 * and reports the score as 1 of 1 or 0 of 1. Returns whether the selection was correct.
 */
export function checkMultipleChoice(page: HTMLElement): boolean {
    const correct = isSelectionCorrect(page);
    showCorrectOrWrongItems(page, correct);
    if (correct) {
        recordRightAnswer(page);
    } else {
        recordWrongAnswer(page);
    }
    reportScore(1, correct ? 1 : 0);
    return correct;
}

/**
 * What the Try Again button does: back to playing, with nothing selected, or, when the page's
 * settings keep the player's work, with the selection as the player left it.
 */
export function tryAgainMultipleChoice(page: HTMLElement): void {
    removeResultScreen(page);
    if (!getSettingsOfPlayingPage(page).tryAgainKeepsPlayersWork) {
        clearSelection(page);
    }
    // If a 'wrong' video is still playing, stop it.
    stopPlayAllVideoPlayback();
}

// Takes away the Correct or Wrong screen, or the shown answer.
function removeResultScreen(page: HTMLElement): void {
    classSetter(page, "drag-activity-correct", false);
    classSetter(page, "drag-activity-wrong", false);
    classSetter(page, "drag-activity-solution", false);
}

// What Play again on the finished page does: the page as at the start, with nothing selected.
function putMultipleChoiceBackAsAtStart(page: HTMLElement): void {
    removeResultScreen(page);
    clearSelection(page);
    stopPlayAllVideoPlayback();
}

/**
 * What the Show Answer button does: selects exactly the right answers, shows the solution state,
 * and plays any videos among the right answers.
 */
export function showMultipleChoiceAnswer(page: HTMLElement): void {
    getChoices(page).forEach((choice) =>
        choice.classList.toggle(
            kSelectedChoiceClass,
            choice.classList.contains(kCorrectChoiceClass),
        ),
    );
    classSetter(page, "drag-activity-wrong", false);
    classSetter(page, "drag-activity-solution", true);
    recordShowAnswer(page);
    const videos: HTMLVideoElement[] = [];
    getChoices(page)
        .filter((choice) => choice.classList.contains(kCorrectChoiceClass))
        .forEach((choice) =>
            videos.push(...Array.from(choice.getElementsByTagName("video"))),
        );
    if (videos.length > 0) {
        playAllVideo(videos, () => {});
    }
}

/**
 * Gets the page ready for the reader to play. Call after bloom-player's prepareActivity(page).
 * Calling it again on the page it last prepared does nothing.
 */
export function prepareMultipleChoice(page: HTMLElement): void {
    if (page === preparedPage) {
        return;
    }
    if (preparedPage) {
        undoPrepareMultipleChoice(preparedPage);
    }
    preparedPage = page;
    clearSelection(page);
    // prepareActivity started the page's tries with the drag games' way of putting a page back;
    // Play again on a multiple-choice page clears the selection instead.
    startPlayingGamePage(page, () => putMultipleChoiceBackAsAtStart(page));
    page.addEventListener("click", handleGameButtonClick, { capture: true });
    getChoices(page).forEach((choice) => {
        choice.addEventListener("pointerdown", handleChoicePointerDown);
        choice.addEventListener("click", handleChoiceClickOnTheWayDown, {
            capture: true,
        });
        choice.addEventListener("click", handleChoiceClick);
    });
}

/**
 * Undoes prepareMultipleChoice(). Call before bloom-player's undoPrepareActivity(page).
 * Safe on a page that was never prepared, safe to call twice, and works on a detached copy of the
 * page (which has none of the listeners): on a copy it removes only the markup play adds.
 */
export function undoPrepareMultipleChoice(page: HTMLElement): void {
    page.removeEventListener("click", handleGameButtonClick, {
        capture: true,
    });
    getChoices(page).forEach((choice) => {
        choice.removeEventListener("pointerdown", handleChoicePointerDown);
        choice.removeEventListener("click", handleChoiceClickOnTheWayDown, {
            capture: true,
        });
        choice.removeEventListener("click", handleChoiceClick);
    });
    clearSelection(page);
    if (page === preparedPage) {
        preparedPage = undefined;
    }
}

// The Check, Try Again and Show Answer buttons. This listens in the capture phase on the page, so
// it runs before the drag games' listeners that prepareActivity put on the buttons themselves,
// and stops the event so that they never run.
function handleGameButtonClick(e: MouseEvent): void {
    const button = (e.target as Element).closest(
        ".check-button, .try-again-button, .show-correct-button",
    );
    if (!button) {
        return;
    }
    e.stopImmediatePropagation();
    e.preventDefault();
    const page = e.currentTarget as HTMLElement;
    if (button.classList.contains("check-button")) {
        checkMultipleChoice(page);
    } else if (button.classList.contains("try-again-button")) {
        tryAgainMultipleChoice(page);
    } else {
        showMultipleChoiceAnswer(page);
    }
}

// True if the event happened on the video inside a choice, rather than on the choice itself
// (which includes its marker, drawn as a pseudo-element of the choice).
function isOnVideo(e: Event): boolean {
    return !!(e.target as Element).closest(".bloom-videoContainer, video");
}

// Stop a press on a choice from selecting its text, focusing it, or starting the browser's own
// drag of its picture. A press on a video is left alone, so the video's own handling can play it.
function handleChoicePointerDown(e: PointerEvent): void {
    if (!isOnVideo(e)) {
        e.preventDefault();
    }
}

// The clicks on the video of a choice that handleChoiceClickOnTheWayDown has already answered.
const clicksAnsweredOnTheWayDown = new WeakSet<Event>();

// A tap on a choice selects or deselects it (see tapChoice).
// A video choice: a tap on the video plays it, as on any game page, and when the choices show
// markers, it leaves the selection alone, so the reader can watch a choice without choosing it.
// The reader selects it by tapping its radio button or checkbox. When the choices show no
// markers, a tap on the video both plays it and selects it, since there is nothing else to tap;
// handleChoiceClickOnTheWayDown does that.
function handleChoiceClick(e: MouseEvent): void {
    if (clicksAnsweredOnTheWayDown.has(e)) {
        e.stopPropagation();
        return;
    }
    if (isOnVideo(e)) {
        return;
    }
    selectOrDeselect(e.currentTarget as HTMLElement);
    // In Bloom Player, a click that reaches the page toggles between full screen and showing
    // the toolbars.
    e.stopPropagation();
}

// A tap on the video of a choice that shows no marker selects the choice. This listens in the
// capture phase, on the way down to the video, because the video's own click handler, which plays
// it, stops the click there (handleVideoClick in Bloom's bloomVideo.ts), so handleChoiceClick would
// never hear it. The click goes on down to the video, which plays.
function handleChoiceClickOnTheWayDown(e: MouseEvent): void {
    const choice = e.currentTarget as HTMLElement;
    if (!isOnVideo(e) || areChoiceMarkersShown(getPageOf(choice))) {
        return;
    }
    selectOrDeselect(choice);
    clicksAnsweredOnTheWayDown.add(e);
}

// What a tap on a choice does, unless the answer has been checked or shown, when Try Again starts
// over.
function selectOrDeselect(choice: HTMLElement): void {
    const page = getPageOf(choice);
    const pageParent = page.parentElement;
    if (
        pageParent?.classList.contains("drag-activity-correct") ||
        pageParent?.classList.contains("drag-activity-wrong") ||
        pageParent?.classList.contains("drag-activity-solution")
    ) {
        return;
    }
    tapChoice(page, choice);
}

function getPageOf(choice: HTMLElement): HTMLElement {
    return choice.closest(".bloom-page") as HTMLElement;
}

// Show the Correct or Wrong state, play its sound, and then play the narration and videos of the
// items that state shows. dragActivityRuntime has the same function, but does not export it. A
// game script shows the Correct and Wrong screens with this too (gamePlayMode.ts).
export function showCorrectOrWrongItems(
    page: HTMLElement,
    correct: boolean,
): void {
    const stateClass = correct
        ? "drag-activity-correct"
        : "drag-activity-wrong";
    classSetter(page, "drag-activity-correct", correct);
    classSetter(page, "drag-activity-wrong", !correct);

    const playOtherStuff = () => {
        // The sound may finish after the reader has already tapped Try Again or Show Answer;
        // then this feedback no longer applies (BL-16146).
        if (!page.parentElement?.classList.contains(stateClass)) {
            return;
        }
        const shown = Array.from(
            page.getElementsByClassName(
                correct ? "drag-item-correct" : "drag-item-wrong",
            ),
        ) as HTMLElement[];
        const sentences: HTMLElement[] = [];
        const videos: HTMLVideoElement[] = [];
        shown.forEach((item) => {
            sentences.push(...getAudioSentencesOfVisibleEditables(item));
            videos.push(...Array.from(item.getElementsByTagName("video")));
        });
        playAllVideo(videos, () => playAllAudio(sentences, page));
    };
    playCorrectOrWrongSound(page, correct, playOtherStuff);
}
