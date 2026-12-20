import {
    classSetter,
    prepareActivity,
    setDefaultSoundUrls,
    setGameButtonWords,
    setGoToPage,
    setPlayerUrlPrefixFromWindowLocationHref,
    undoPrepareActivity,
} from "bloom-player";
import theOneLocalizationManager from "../../../lib/localizationManager/localizationManager";
import {
    kSelectedChoiceClass,
    prepareMultipleChoice,
    showCorrectOrWrongItems,
    undoPrepareMultipleChoice,
} from "./multipleChoiceRuntime";
import { kMultipleChoiceActivity } from "./GameInfo";

// Putting a game page into the Play tab's play mode, and taking it, or a copy of it, out again.
//
// Play mode belongs to the game page's tab control, not to the Game tool: the tester can switch
// to and from Play, and go on playing, with any tool open (Talking Book, say), or with the toolbox
// closed. So nothing here may depend on which tool is open. The toolbox cleans every copy of the
// page it saves (removePlayModeMarkupFromClone), and ends play mode when the page is unloaded
// (endPlayModeAsPageUnloads), whichever tool is open.
//
// Taking a page or a copy out of play mode is bloom-player's undoPrepareActivity(): it puts the
// draggables back where the author put them and removes everything playing added to the page, on
// whichever element it is given (bloom-player's tests, and undoPrepareActivityContract.spec.ts here,
// pin that down).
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

// The words on the Next and Play again buttons that a finished game page shows (gamePagePlay.ts in
// bloom-player), in Bloom's interface language. They are English until the translations arrive,
// which is long before a page is finished.
const gameButtonWords = { next: "Next", playAgain: "Play again" };
let gameButtonWordsAsked = false;
function askForGameButtonWords(): void {
    if (gameButtonWordsAsked) {
        return;
    }
    gameButtonWordsAsked = true;
    theOneLocalizationManager
        .asyncGetText("EditTab.Toolbox.DragActivity.NextButton", "Next", "")
        .then((words) => (gameButtonWords.next = words));
    theOneLocalizationManager
        .asyncGetText(
            "EditTab.Toolbox.DragActivity.PlayAgainButton",
            "Play again",
            "",
        )
        .then((words) => (gameButtonWords.playAgain = words));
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
    askForGameButtonWords();
    setGameButtonWords(() => ({ ...gameButtonWords }));
    setGoToPage(() => endPlay());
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
    // On a multiple-choice page, bloom-player's prepareActivity() sets up the parts every game
    // shares (sounds, the Check / Try Again / Show Answer buttons), and prepareMultipleChoice() then
    // makes the choices selectable and takes over those buttons.
    if (isMultipleChoicePage(page)) {
        prepareMultipleChoice(page);
    }
    pagePreparedForPlay = page;
    if (page.hasAttribute(kGameScriptAttribute)) {
        startGameScript(page);
    }
    return true;
}

// A game page whose play comes from a script names the script here: an ES module in the book's
// folder that exports startGame(page, host), which returns a ScriptedGame.
export const kGameScriptAttribute = "data-game-script";

// What a game script's startGame() returns. Bloom keeps the Check, Try Again and Show Answer
// buttons and the Correct and Wrong screens; it calls these to do the part that depends on the game.
type ScriptedGame = {
    // Bloom calls this when the player presses Check. It answers whether the player's answer is
    // right. It may return a promise, so the game can show its working first (the bean game counts
    // the beans one by one); Bloom then shows the Correct or Wrong screen. A game without it has no
    // Check button: it judges each move as the player makes it and calls host.playerAnsweredRight()
    // or host.playerAnsweredWrong().
    isPlayersAnswerRight?: () => boolean | Promise<boolean>;
    // Bloom calls this when the player presses Try Again, after taking the Wrong screen away. The
    // game puts itself back so the player can change their answer.
    letPlayerTryAgain?: () => void;
    // Bloom calls this when the player presses Show Answer. The game shows the right answer.
    showRightAnswer?: () => void;
    // Bloom calls this when play ends. The game clears its timers and listeners; Bloom then puts
    // the page back as the author made it.
    stopGame?: () => void;
};

// The only things a game script gets from Bloom besides the page itself.
type GameScriptHost = {
    // For a game without isPlayersAnswerRight(): the player has just answered. Bloom shows the
    // author's Correct or Wrong screen, with its sound.
    playerAnsweredRight: () => void;
    playerAnsweredWrong: () => void;
    // The URL of a file in the book's folder, e.g. urlOfBookFile("audio/tick.mp3").
    urlOfBookFile: (fileName: string) => string;
};

// The page a game script is playing, and what undoes the script's changes to it.
let scriptedGame:
    | {
          page: HTMLElement;
          // Puts the page back as it was just before startGame() ran (see recordDomState).
          restoreAuthoredState: () => void;
          game: ScriptedGame;
          // True while the game's isPlayersAnswerRight() is working out its answer.
          checking: boolean;
          // The copy of the page for saving, made once per play (withScriptedGameChangesUndone).
          copyForSave?: Node;
      }
    | undefined;

// Import the page's game script from the book's folder and start it. The import is asynchronous,
// so the script starts only if the page is still in play mode when it arrives. The page's state at
// that moment is recorded first: everything the script then does to the page is undone when play
// ends, and kept out of every save (withScriptedGameChangesUndone).
function startGameScript(page: HTMLElement): void {
    const doc = page.ownerDocument;
    const scriptUrl = new URL(
        page.getAttribute(kGameScriptAttribute)!,
        doc.baseURI,
    );
    // The browser keeps every module it has imported for the life of the frame, so without a
    // fresh query an edited script would not run until Bloom restarts.
    scriptUrl.searchParams.set("v", String(Date.now()));
    import(/* @vite-ignore */ scriptUrl.href).then(
        (module: {
            startGame: (
                page: HTMLElement,
                host: GameScriptHost,
            ) => ScriptedGame | void;
        }) => {
            if (pagePreparedForPlay !== page || scriptedGame) {
                return;
            }
            const restoreAuthoredState = recordDomState(page);
            const host: GameScriptHost = {
                playerAnsweredRight: () => showCorrectOrWrongItems(page, true),
                playerAnsweredWrong: () => showCorrectOrWrongItems(page, false),
                urlOfBookFile: (fileName) =>
                    new URL(fileName, page.ownerDocument.baseURI).href,
            };
            const game = module.startGame(page, host) ?? {};
            scriptedGame = {
                page,
                restoreAuthoredState,
                game,
                checking: false,
            };
            if (!game.isPlayersAnswerRight) {
                page.querySelectorAll<HTMLElement>(".check-button").forEach(
                    (button) => (button.style.display = "none"),
                );
            }
            page.addEventListener("click", handleScriptedGameButtonClick, {
                capture: true,
            });
        },
    );
}

// The Check, Try Again and Show Answer buttons of a page a game script is playing. Like
// handleGameButtonClick in multipleChoiceRuntime.ts, this listens in the capture phase on the
// page and stops the event, so that the drag games' listeners that prepareActivity put on the
// buttons never run.
function handleScriptedGameButtonClick(e: MouseEvent): void {
    const button = (e.target as Element).closest(
        ".check-button, .try-again-button, .show-correct-button",
    );
    if (!button) {
        return;
    }
    e.stopImmediatePropagation();
    e.preventDefault();
    const playing = scriptedGame;
    if (!playing || playing.page !== e.currentTarget || playing.checking) {
        return;
    }
    const page = playing.page;
    if (button.classList.contains("check-button")) {
        if (!playing.game.isPlayersAnswerRight) {
            return;
        }
        playing.checking = true;
        Promise.resolve(playing.game.isPlayersAnswerRight()).then((correct) => {
            playing.checking = false;
            // The tester may have left Play while the game was working out its answer.
            if (scriptedGame === playing) {
                showCorrectOrWrongItems(page, correct);
            }
        });
    } else if (button.classList.contains("try-again-button")) {
        classSetter(page, "drag-activity-correct", false);
        classSetter(page, "drag-activity-wrong", false);
        classSetter(page, "drag-activity-solution", false);
        playing.game.letPlayerTryAgain?.();
    } else {
        classSetter(page, "drag-activity-wrong", false);
        classSetter(page, "drag-activity-solution", true);
        playing.game.showRightAnswer?.();
    }
}

// Stop the game script playing on `page`, if one is, and undo what it did to the page.
function stopGameScript(page: HTMLElement): void {
    if (scriptedGame?.page !== page) {
        return;
    }
    const playing = scriptedGame;
    scriptedGame = undefined;
    page.removeEventListener("click", handleScriptedGameButtonClick, {
        capture: true,
    });
    playing.game.stopGame?.();
    classSetter(page, "drag-activity-correct", false);
    classSetter(page, "drag-activity-wrong", false);
    classSetter(page, "drag-activity-solution", false);
    playing.restoreAuthoredState();
}

// Run `action` (which makes the copy of the page that is saved) with the live page as it was before
// the game script playing on it changed anything, then put the script's changes back. All of this is
// synchronous, so nothing draws or runs in between, and the script's own references to the page's
// elements stay good. On a page with no script running, this just runs `action`.
//
// This happens once per play: every later call gets a copy of that first result. The author cannot
// change the page during play, so the result stays right, and it must not be made again, because
// undoing and redoing the script's changes takes the page's contents out of the document and puts
// them back. Bloom asks for the copy after every change to the page (pageSnapshot.ts), and undoing
// and redoing are themselves changes, so making it each time never stops; and a button that leaves
// the document between the mouse going down and coming up gets no click.
export function withScriptedGameChangesUndone<T extends Node>(
    livePage: HTMLElement,
    action: () => T,
): T {
    if (scriptedGame?.page !== livePage) {
        return action();
    }
    if (!scriptedGame.copyForSave) {
        const restorePlayState = recordDomState(livePage);
        scriptedGame.restoreAuthoredState();
        try {
            scriptedGame.copyForSave = action();
        } finally {
            restorePlayState();
        }
    }
    return scriptedGame.copyForSave.cloneNode(true) as T;
}

// Record every node under `root`: each element's attributes and players, and each text node's text.
// Returns a function that puts all of them back in place, so that elements the script added are
// removed, elements it removed or moved return, and changed attributes and text revert, while every
// recorded node keeps its identity (CKEditor and the canvas element code hold references to them).
// Uses nodeType, not instanceof, because the page is in another frame.
function recordDomState(root: HTMLElement): () => void {
    const records: {
        node: Node;
        attributes?: [string, string][];
        players?: Node[];
        text?: string;
    }[] = [];
    const walk = (node: Node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
            const element = node as Element;
            records.push({
                node,
                attributes: Array.from(element.attributes).map((a) => [
                    a.name,
                    a.value,
                ]),
                players: Array.from(node.playerNodes),
            });
        } else if (
            node.nodeType === Node.TEXT_NODE ||
            node.nodeType === Node.COMMENT_NODE
        ) {
            records.push({ node, text: node.nodeValue ?? "" });
        }
        node.playerNodes.forEach(walk);
    };
    walk(root);
    return () => {
        for (const record of records) {
            if (record.text !== undefined) {
                if (record.node.nodeValue !== record.text) {
                    record.node.nodeValue = record.text;
                }
                continue;
            }
            const element = record.node as Element;
            const wanted = new Map(record.attributes);
            Array.from(element.attributes)
                .filter((a) => !wanted.has(a.name))
                .forEach((a) => element.removeAttribute(a.name));
            wanted.forEach((value, name) => {
                if (element.getAttribute(name) !== value) {
                    element.setAttribute(name, value);
                }
            });
            const players = record.players!;
            const current = element.playerNodes;
            if (
                current.length !== players.length ||
                players.some((player, i) => current[i] !== player)
            ) {
                element.replaceChildren(...players);
            }
        }
    };
}

// True for a multiple-choice game page, whose play needs multipleChoiceRuntime.ts on top of
// bloom-player's prepareActivity().
function isMultipleChoicePage(page: HTMLElement): boolean {
    return page.getAttribute("data-activity") === kMultipleChoiceActivity;
}

// Put the live page into the state the tabs other than Play want. This runs undoPrepareActivity()
// whether or not the page was in play mode, because that is also what shows the draggables' content
// in their targets, which those tabs need. On a multiple-choice page it first runs
// undoPrepareMultipleChoice(), the reverse of the order in which preparePageForPlay() set them up.
export function takePageOutOfPlayMode(page: HTMLElement): void {
    stopGameScript(page);
    if (isMultipleChoicePage(page)) {
        undoPrepareMultipleChoice(page);
    }
    undoPrepareActivity(page);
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
    pageClone
        .querySelectorAll("." + kSelectedChoiceClass)
        .forEach((choice) => choice.classList.remove(kSelectedChoiceClass));
    if (pagePreparedForPlay) {
        if (isMultipleChoicePage(pageClone)) {
            undoPrepareMultipleChoice(pageClone);
        }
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
