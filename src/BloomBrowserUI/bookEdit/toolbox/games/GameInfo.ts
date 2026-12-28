// The game tabs of a game page, in the order the bar above the page shows them.
export const startTabIndex = 0;
export const correctTabIndex = 1;
export const wrongTabIndex = 2;
export const playTabIndex = 3;
// What we call them when we tell Bloom's C# side, and so the Assistant, which one is showing.
export const gameTabNames = ["Start", "Correct", "Wrong", "Play"];

export enum GameType {
    Unknown,
    DragLetterToTarget,
    DragSortSentence,
    DragImageToTarget,
    ChooseImageFromWord,
    ChooseWordFromImage,
    CheckboxQuiz,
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
        default:
            return GameType.Unknown;
    }
}

export function isPageBloomGame(page: HTMLElement): boolean {
    const activityType = page.getAttribute("data-activity") ?? "";
    return activityTypesForGames.indexOf(activityType) >= 0;
}

// True for a game page whose game is played by dragging, which shows the game tabs (Start,
// Correct, Wrong, Play) in the bar of controls above the page.
export function isDragGamePage(page: HTMLElement): boolean {
    return (
        page.getAttribute("data-tool-id") === "game" && isInDragActivity(page)
    );
}

export function isInDragActivity(element: HTMLElement): boolean {
    const page = element.closest(".bloom-page");
    return page?.getAttribute("data-activity")?.startsWith("drag-") ?? false;
}

const activityTypesForGames = [
    "drag-sort-sentence",
    "drag-letter-to-target",
    "drag-image-to-target",

    "simple-dom-choice",
    "simple-checkbox-quiz",

    // these two are not currently enabled
    "drag-word-chooser-slider",
    "drag-to-destination",
];
