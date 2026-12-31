import * as bloomPlayer from "bloom-player";
import { isLiveEditTabPage } from "./workspaceFrames";
import {
    isRepeatedPicture,
    kBloomCanvasSelector,
    kRepeatAttribute,
    kRepeatOfAttribute,
} from "../toolbox/canvas/canvasElementConstants";
import { loadRoundsColumns } from "../toolbox/games/gameRounds";
import {
    getGameOfPage,
    getLevelOfPage,
    isPlayedPage,
    LevelOfGame,
    listenForGames,
} from "../toolbox/games/gamesOfBook";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

// A picture on the canvas whose element has data-repeat="<name of a value>" is shown, in play, as often as
// that value says (bloom-player's gameValues.ts). On the page being edited it is shown as often as it will
// ever be, so that the author can give its box the right size. With data-repeat-of, about a third are faded, so
// that the author sees both looks.

// How many to show when only play can tell, such as the number of questions of a game on another page.
const kGuess = 10;

/** A value that a picture can show. With no `value`, it is an ordinary picture, shown once. */
export type GameValueChoice = {
    value?: string;
    of?: string;
    l10nId?: string;
    label: string;
};

type Round = { skip?: boolean; values?: Record<string, unknown> };

// What the game's script calls the values of a round, by their names in the script.
let labelsOfRoundValues: Record<string, string> = {};

/** Show the repeated pictures of the page being edited, and again when one of them changes. */
export function setupRepeatedPictures(): void {
    if (!isLiveEditTabPage()) return;
    const page = document.querySelector<HTMLElement>(".bloom-page");
    if (!page) return;
    if (page.hasAttribute("data-game-script")) void loadLabels(page);

    const watched = new WeakSet<Element>();
    const watchNewOnes = () =>
        page
            .querySelectorAll<HTMLElement>(`[${kRepeatAttribute}]`)
            .forEach((element) => {
                if (watched.has(element)) return;
                watched.add(element);
                watch(page, element);
            });
    watchNewOnes();
    // What a round can hold, and so how many pictures there can be, is in the games of the book.
    listenForGames(() =>
        page
            .querySelectorAll<HTMLElement>(`[${kRepeatAttribute}]`)
            .forEach((element) => showForEditing(page, element)),
    );
    // The author can make one, paste one or duplicate one.
    new MutationObserver(watchNewOnes).observe(page, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [kRepeatAttribute],
    });
}

function watch(page: HTMLElement, element: HTMLElement): void {
    const show = () => showForEditing(page, element);
    show();
    new ResizeObserver(show).observe(element);
    new MutationObserver(show).observe(element, {
        attributes: true,
        attributeFilter: [kRepeatAttribute, kRepeatOfAttribute],
    });
    // Adding something to the page takes everything of the editor's out of the elements that are there, and so these pictures.
    new MutationObserver((changes) => {
        const isGone =
            changes.some((change) => change.removedNodes.length > 0) &&
            !element.querySelector(":scope > .repeated-pictures");
        if (isGone && isRepeatedPicture(element)) show();
    }).observe(element, { childList: true });
    const img = element.querySelector(".bloom-imageContainer img");
    if (img) {
        new MutationObserver(show).observe(img, {
            attributes: true,
            attributeFilter: ["src"],
        });
    }
}

// The menu shows the script's own names for the values when this fails. A broken script is reported where the
// author works with it: in Edit Rounds and in play.
async function loadLabels(page: HTMLElement): Promise<void> {
    try {
        const columns = await loadRoundsColumns(
            page,
            theOneLocalizationManager.getCurrentUILocale(),
        );
        labelsOfRoundValues = Object.fromEntries(
            columns.map((column) => [column.name, column.label]),
        );
    } catch (error) {
        console.warn("Could not read what the game calls its values.", error);
    }
}

/** The values that a picture on this page can show. */
export function getGameValueChoices(page: HTMLElement): GameValueChoice[] {
    const id = "EditTab.Image.GameValue";
    const rounds = readRounds(page);
    const numbersOfRound = new Set(
        rounds.flatMap((round) =>
            Object.entries(round.values ?? {})
                .filter(([, value]) => typeof value === "number")
                .map(([name]) => name),
        ),
    );
    return [
        { l10nId: `${id}.None`, label: "None" },
        ...Array.from(numbersOfRound).map((name) => ({
            value: name,
            label: labelsOfRoundValues[name] ?? name,
        })),
        ...(rounds.length
            ? [
                  {
                      value: "round",
                      of: "rounds",
                      l10nId: `${id}.Round`,
                      label: "Round",
                  },
              ]
            : []),
        {
            value: "points",
            of: "3",
            l10nId: `${id}.ScoreOutOf3`,
            label: "Score, out of 3 pictures",
        },
        {
            value: "points",
            of: "5",
            l10nId: `${id}.ScoreOutOf5`,
            label: "Score, out of 5 pictures",
        },
        {
            value: "points",
            of: "mostPoints",
            l10nId: `${id}.EachPoint`,
            label: "Score, one picture for each point",
        },
    ];
}

/** Whether the picture of the element shows this value. */
export function isGameValueChoiceOf(
    element: HTMLElement,
    choice: GameValueChoice,
): boolean {
    return (
        element.getAttribute(kRepeatAttribute) === (choice.value ?? null) &&
        element.getAttribute(kRepeatOfAttribute) === (choice.of ?? null)
    );
}

/** Make the picture of the element show this value. */
export function setGameValue(
    element: HTMLElement,
    choice: GameValueChoice,
): void {
    const wasRepeated = isRepeatedPicture(element);
    setOrRemove(element, kRepeatOfAttribute, choice.of);
    setOrRemove(element, kRepeatAttribute, choice.value);
    if (choice.value && !wasRepeated) makeRoomForRow(element);
}

function setOrRemove(element: HTMLElement, name: string, value?: string) {
    if (value === undefined) element.removeAttribute(name);
    else element.setAttribute(name, value);
}

// Widens the box around its middle, so that the pictures get the size that the one picture had, as far as the
// canvas has room.
function makeRoomForRow(element: HTMLElement): void {
    const canvas = element.closest<HTMLElement>(kBloomCanvasSelector)!;
    const page = element.closest<HTMLElement>(".bloom-page")!;
    const width = Math.min(
        element.clientWidth * getLargestOf(page, element),
        canvas.clientWidth,
    );
    const middle = element.offsetLeft + element.clientWidth / 2;
    const left = Math.min(
        Math.max(middle - width / 2, 0),
        canvas.clientWidth - width,
    );
    element.style.width = `${width}px`;
    element.style.left = `${left}px`;
}

function showForEditing(page: HTMLElement, element: HTMLElement): void {
    if (!isRepeatedPicture(element)) {
        element.querySelector(":scope > .repeated-pictures")?.remove();
        return;
    }
    const isPart = element.hasAttribute(kRepeatOfAttribute);
    const largest = getLargestOf(page, element);
    // A bloom-player from before gameValues.ts does not have this.
    const showRepeatedPicture = (
        bloomPlayer as unknown as {
            showRepeatedPicture?: (
                element: HTMLElement,
                count: number,
                whole: number | undefined,
                largest: number,
            ) => void;
        }
    ).showRepeatedPicture;
    showRepeatedPicture?.(
        element,
        isPart ? Math.ceil((largest * 2) / 3) : largest,
        isPart ? largest : undefined,
        largest,
    );
}

// The most pictures that this element will ever show.
function getLargestOf(page: HTMLElement, element: HTMLElement): number {
    const nameOrNumber =
        element.getAttribute(kRepeatOfAttribute) ??
        element.getAttribute(kRepeatAttribute)!;
    if (Number(nameOrNumber)) return Number(nameOrNumber);
    const level = isPlayedPage(page)
        ? getLevelOfPage(page)
        : getLongestLevel(page);
    const rounds = getPlayedRounds(level);
    if (!rounds.length) return kGuess;
    const numbers = rounds
        .map((round) => Number(round.values?.[nameOrNumber]))
        .filter((n) => !isNaN(n));
    if (numbers.length) return Math.max(...numbers);
    const played = Math.min(rounds.length, level?.stopAfterRounds ?? Infinity);
    const pointsForEach =
        nameOrNumber === "mostPoints" &&
        getGameOfPage(page)?.settings.scoring === "fewerEachTry"
            ? 3
            : 1;
    return played * pointsForEach;
}

const getPlayedRounds = (level?: LevelOfGame): Round[] =>
    ((level?.rounds ?? []) as Round[]).filter((round) => !round.skip);

// A page that is not played can show the score of any level.
function getLongestLevel(page: HTMLElement): LevelOfGame | undefined {
    const getLength = (level: LevelOfGame) =>
        Math.min(
            getPlayedRounds(level).length,
            level.stopAfterRounds ?? Infinity,
        );
    return [...(getGameOfPage(page)?.levels ?? [])].sort(
        (a, b) => getLength(b) - getLength(a),
    )[0];
}

function readRounds(page: HTMLElement): Round[] {
    return getLevelOfPage(page)?.rounds ?? [];
}
