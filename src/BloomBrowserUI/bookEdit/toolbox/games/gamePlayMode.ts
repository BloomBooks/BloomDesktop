import {
    clearSelection,
    forgetGameScores,
    GameScriptHost,
    kGameScriptAttribute,
    prepareActivity,
    setDefaultSoundUrls,
    setDrawerWords,
    setGameButtonWords,
    setGameScoreWords,
    setGoToPage,
    setPlayerUrlPrefixFromWindowLocationHref,
    setStopVideosOfPage,
    startGameScript,
    stopGameScript,
    stopPlayAllVideoPlayback,
    undoPrepareActivity,
} from "bloom-player";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";

// Putting a game page into the Play tab's play mode, and taking it, or a copy of it, out again.
//
// Play mode belongs to the game page's tab control, not to the Game tool: the tester can switch
// to and from Play, and go on playing, with any tool open (Talking Book, say), or with the toolbox
// closed. So nothing here may depend on which tool is open. The toolbox cleans every copy of the
// page it saves (removePlayModeMarkupFromClone), and ends play mode when the page is unloaded
// (endPlayModeAsPageUnloads), whichever tool is open.
//
// Putting a page into play mode is bloom-player's prepareActivity(), for every kind of game page,
// Multiple Choice too, and then its startGameScript(), for a page whose play comes from a script
// (data-game-script). Taking a page or a copy out of play mode is bloom-player's
// undoPrepareActivity(): it puts the draggables back where the author put them and removes
// everything playing added to the page, on whichever element it is given (bloom-player's tests, and
// undoPrepareActivityContract.spec.ts here, pin that down).
//
// Like the rest of the game tab handling, this must run in the toolbox bundle: bloom-player's
// runtime keeps its play state (including where the author put each draggable) in module variables,
// and so does this file, so every call has to reach the same copy of both.

// The sounds a game plays for a right or wrong answer when the page does not name its own.
const defaultGameSoundsBaseUrl = "/bloom/bookEdit/toolbox/games/";
export const defaultCorrectSoundUrl =
    defaultGameSoundsBaseUrl + "right_answer.mp3";
export const defaultWrongSoundUrl =
    defaultGameSoundsBaseUrl + "wrong_answer.mp3";

// The live page that prepareActivity() has put into play mode, if any.
let pagePreparedForPlay: HTMLElement | undefined;

// The words that bloom-player puts on a game page being played, in Bloom's interface language: those of
// the Next and Play again buttons of a finished page, and what a screen reader says for the score and for the arrows of a
// drawer. They are English until the translations arrive, soon after the first play starts.
const gameWords = {
    next: "Next",
    playAgain: "Play again",
    score: "Score: {0} of {1}",
    drawerBack: "Back",
    drawerForward: "Show more",
};
let gameWordsAsked = false;
function askForGameWords(): void {
    if (gameWordsAsked) {
        return;
    }
    gameWordsAsked = true;
    theOneLocalizationManager
        .asyncGetText("EditTab.Toolbox.DragActivity.NextButton", "Next", "")
        .then((words) => (gameWords.next = words));
    theOneLocalizationManager
        .asyncGetText(
            "EditTab.Toolbox.DragActivity.PlayAgainButton",
            "Play again",
            "",
        )
        .then((words) => (gameWords.playAgain = words));
    theOneLocalizationManager
        .asyncGetText(
            "EditTab.Toolbox.DragActivity.Score",
            "Score: {0} of {1}",
            "",
        )
        .then((words) => (gameWords.score = words));
    theOneLocalizationManager
        .asyncGetText("EditTab.Toolbox.DragActivity.Drawer.Back", "Back", "")
        .then((words) => (gameWords.drawerBack = words));
    theOneLocalizationManager
        .asyncGetText(
            "EditTab.Toolbox.DragActivity.Drawer.ShowMore",
            "Show more",
            "",
        )
        .then((words) => (gameWords.drawerForward = words));
}

declare function GetSettings(): { languageForNewTextBoxes: string }; // C# injects this in the page's frame

// What Bloom does in its own way for a page that a script plays.
function makeGameScriptHost(endPlay: () => void): GameScriptHost {
    return {
        // The browser keeps every module it has imported for the life of the frame, so without a
        // fresh query an edited script would not run until Bloom restarts.
        importScript: (url) => {
            const freshUrl = new URL(url, window.location.href);
            freshUrl.searchParams.set("v", String(Date.now()));
            return import(/* @vite-ignore */ freshUrl.href);
        },
        // The author sees what is wrong with the page or its script.
        getRefusalWords: (reason) =>
            Promise.resolve(
                theOneLocalizationManager.asyncGetText(
                    reason.id,
                    reason.english,
                    "",
                    reason.detail ?? "",
                ),
            ),
        // The Play tab turns no pages.
        goToContentsPage: endPlay,
        getLanguage: () => GetSettings().languageForNewTextBoxes,
    };
}

// Stops the videos that the author started on the page, and those that play by themselves when play
// starts, so that they do not play over the result that Check shows. bloom-player calls this when a
// button of the game is pressed. It leaves a scripted page alone, as bloom-player does: the script's
// play starts and stops the videos there.
function stopVideosOfPage(page: HTMLElement): void {
    if (page.hasAttribute(kGameScriptAttribute)) {
        return;
    }
    stopPlayAllVideoPlayback();
    page.querySelectorAll("video").forEach((video) => {
        if (!video.paused) {
            video.pause();
            video.currentTime = 0;
        }
        // bloomVideo.ts shows a video's Play button when its container is not "playing".
        video.parentElement?.classList.remove("playing");
    });
}

// Put the live page into play mode, unless it is already in it. Returns true if it did, so the caller
// knows whether to do its own one-time setup too. endPlay is what the Next button of a finished game
// page does here: the Play tab turns no pages, so Next ends play and leaves the author on the page.
//
// Calling prepareActivity() again on a page already in play mode is what this prevents. It records
// where the draggables are as where the author put them, so a second call while the tester has things
// dragged around makes every later save write the tester's positions into the book, and makes leaving
// Play put the draggables back there. It also adds a second set of order-sentence words. There are
// several ways to ask for Play twice: clicking the Play tab when it is already selected, and the page
// load and the toolbox's repeated newPageReady() each asking for the current tab.
export function preparePageForPlay(
    page: HTMLElement,
    endPlay: () => void,
): boolean {
    if (page === pagePreparedForPlay) {
        return false;
    }
    askForGameWords();
    setGameButtonWords(() => gameWords);
    setGameScoreWords(() => ({
        language: theOneLocalizationManager.getCurrentUILocale(),
        sentence: gameWords.score,
    }));
    setDrawerWords(() => ({
        back: gameWords.drawerBack,
        forward: gameWords.drawerForward,
    }));
    setGoToPage(() => endPlay());
    setStopVideosOfPage(stopVideosOfPage);
    // prepareActivity starts loading the right- and wrong-answer sounds, so first tell bloom-player's
    // runtime where the page's book is, which is where it finds the sounds the page names
    // (data-correct-sound and the like), and which sounds to play when the page names none. Play
    // works with any tool open, so this cannot be left to the Game tool.
    setDefaultSoundUrls(defaultCorrectSoundUrl, defaultWrongSoundUrl);
    setPlayerUrlPrefixFromWindowLocationHref(
        page.ownerDocument.defaultView!.location.href,
    );
    prepareActivity(page, (_next) => {
        /* nothing to do */
    });
    pagePreparedForPlay = page;
    startGameScript(page, makeGameScriptHost(endPlay));
    return true;
}

// Put the live page into the state the tabs other than Play want. This runs undoPrepareActivity()
// whether or not the page was in play mode, because that is also what shows the draggables' content
// in their targets, which those tabs need.
export function takePageOutOfPlayMode(page: HTMLElement): void {
    stopGameScript(page);
    undoPrepareActivity(page);
    // The author may change the page now, so its next play starts the score afresh.
    forgetGameScores();
    if (page === pagePreparedForPlay) {
        pagePreparedForPlay = undefined;
    }
}

// If the page is in play mode, take a copy of it that is about to be saved out of it, so the book
// records the draggables where the author put them and none of play's markup. The live page is left
// alone, so the tester can go on playing.
export function removePlayModeMarkupFromClone(pageClone: HTMLElement): void {
    // A selected choice is play state, never part of the book. This runs whether or not the page
    // is in play mode, so that a selection left behind by any route never reaches the file.
    clearSelection(pageClone);
    if (pagePreparedForPlay) {
        undoPrepareActivity(pageClone);
        // Play makes the page's text uneditable (CanvasElementEditingSuspension); the book records
        // it as editable, as it is in every other tab. (No text box is ever "false" otherwise: a
        // read-only one has no contenteditable at all.)
        pageClone
            .querySelectorAll('.bloom-editable[contenteditable="false"]')
            .forEach((editable) =>
                editable.setAttribute("contenteditable", "true"),
            );
    }
}

// The page is going away: end play mode on it, if it is in it (which, among other things, stops any
// video it is playing). The game tab stays on Play, so the next page load prepares the page afresh.
export function endPlayModeAsPageUnloads(): void {
    if (pagePreparedForPlay) {
        takePageOutOfPlayMode(pagePreparedForPlay);
    }
}
