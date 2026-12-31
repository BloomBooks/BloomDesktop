// The game tabs of a game page, in the order the bar above the page shows them.
export const startTabIndex = 0;
export const correctTabIndex = 1;
export const wrongTabIndex = 2;
export const playTabIndex = 3;
// What we call them when we tell Bloom's C# side, and so the Assistant, which one is showing.
export const gameTabNames = ["Start", "Correct", "Wrong", "Play"];

// The data-activity of a multiple-choice game page: the reader taps canvas elements to choose
// them, then taps Check.
export const kMultipleChoiceActivity = "multiple-choice";

export enum GameType {
    Unknown,
    DragLetterToTarget,
    DragSortSentence,
    DragImageToTarget,
    ChooseImageFromWord,
    ChooseWordFromImage,
    CheckboxQuiz,
    MultipleChoice,
}

export function getGameType(
    activityType: string,
    page: HTMLElement | null,
): GameType {
    switch (activityType) {
        case "drag-letter-to-target":
            return GameType.DragLetterToTarget;
        case "drag-sort-sentence":
            return GameType.DragSortSentence;
        case "drag-image-to-target":
            return GameType.DragImageToTarget;
        case "simple-dom-choice":
            if (page?.querySelector(".wordThenChoices")) {
                return GameType.ChooseImageFromWord;
            }
            return GameType.ChooseWordFromImage;
        case "simple-checkbox-quiz":
            return GameType.CheckboxQuiz;
        case kMultipleChoiceActivity:
            return GameType.MultipleChoice;
        default:
            return GameType.Unknown;
    }
}

export function isPageBloomGame(page: HTMLElement): boolean {
    const activityType = page.getAttribute("data-activity") ?? "";
    return activityTypesForGames.indexOf(activityType) >= 0;
}

// True for a data-activity whose game is played by dragging things (all of them start with
// "drag-"). Only these games have draggables and targets.
export function isDragActivityType(activityType: string): boolean {
    return activityType.startsWith("drag-");
}

// True for a data-activity whose game is built from canvas elements that the author places freely,
// and which has the Start, Correct, Wrong and Play tabs: the drag games and multiple choice. The
// older games (simple-dom-choice, simple-checkbox-quiz) are not canvas games.
export function isCanvasGameActivityType(activityType: string): boolean {
    return (
        isDragActivityType(activityType) ||
        activityType === kMultipleChoiceActivity
    );
}

// True for a canvas game page (see isCanvasGameActivityType), which shows the game tabs (Start,
// Correct, Wrong, Play) in the bar of controls above the page.
export function isCanvasGamePage(page: HTMLElement): boolean {
    return page.getAttribute("data-tool-id") === "game" && isInCanvasGame(page);
}

// True for a page that Play shows in bloom-player, because it may lead to other pages: a game with a script, or
// a page with a button or link to a page of this book, such as a menu.
export function playsWithRestOfBook(page: HTMLElement): boolean {
    return (
        page.hasAttribute("data-game-script") ||
        !!page.querySelector(
            '[data-href^="#"], [data-game-button], .bloom-editable a[href^="#"]',
        )
    );
}

// True if the element is on a canvas game page (see isCanvasGameActivityType).
export function isInCanvasGame(element: HTMLElement): boolean {
    const page = element.closest(".bloom-page");
    return isCanvasGameActivityType(page?.getAttribute("data-activity") ?? "");
}

const activityTypesForGames = [
    "drag-sort-sentence",
    "drag-letter-to-target",
    "drag-image-to-target",

    kMultipleChoiceActivity,

    "simple-dom-choice",
    "simple-checkbox-quiz",

    // these two are not currently enabled
    "drag-word-chooser-slider",
    "drag-to-destination",
];
