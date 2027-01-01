import * as bloomPlayer from "bloom-player";
import type { TaskRow } from "bloom-player";
import { getAsync, postJsonAsync } from "../../../utils/bloomApi";
import WebSocketManager from "../../../utils/WebSocketManager";

// The games of the book. Each page of a game has the game's id in data-game, and the game itself is in the book once: its
// name, settings, theme, script and levels. C# keeps them (GamesOfBook.cs). bloom-player's gamesOfBook.ts has the
// same types, and says what each part is.
//
// The page's frame and the toolbox each have their own copy of this module, and of bloom-player, which reads the
// settings and the rounds of a page from its game. So each loads the games for itself, and one that listens for them
// loads them again when any frame has changed them.

export const kGameAttribute = "data-game";

// On a page: the id of the level that it plays when no button has chosen another. On a button: that of the level that it
// starts on the page to which it leads. Without it, or when the level is gone, the first level of the game.
export const kLevelAttribute = "data-game-level";

// On a button that starts a level: the number to show on it, until its author puts a picture there.
export const kLevelNumberAttribute = "data-level-number";

// On a button of a game that leads to no page that the author chose: "menu" or "playAgain".
export const kGameButtonAttribute = "data-game-button";

// On a page that holds images, words and videos for the rounds of its game (gameMediaPage.ts). Readers never see it.
export const kGameMediaPageClass = "bloom-game-media-page";

// On the first cell of each row of such a page: the id by which a round names the row. It goes along when the row moves.
export const kGameMediaRowIdAttribute = "data-game-media-id";

/** Whether the reader plays this page. A menu, an explanation, or a page with the score is only looked at. */
export const isPlayedPage = (page: Element): boolean =>
    !!page.getAttribute("data-activity");

export type RoundOfGame = TaskRow & {
    // The id of the row of the level's Game Media page that it takes its image from. Undefined: any.
    media?: string;
};

export type LevelOfGame = {
    id: string;
    rounds: RoundOfGame[];
    shuffleRounds?: boolean;
    // Undefined: every round is played.
    stopAfterRounds?: number;
    // The id of the Game Media Page from which the rounds take their images. Undefined: they use the image of the page.
    mediaPage?: string;
};

export type GameOfBook = {
    name: string;
    settings: Record<string, unknown>;
    script?: string;
    scriptUses?: string;
    theme?: string;
    levels?: LevelOfGame[];
};
export type GamesOfBook = Record<string, GameOfBook>;

/** A page of the book as it was last saved. */
export type PageInfo = {
    id: string;
    // The id of its game, or "".
    game: string;
    // Its data-activity, or "" for a page that is no game.
    activity: string;
    // Whether the script of its game plays it, and so one of the levels.
    isPlayedByScript: boolean;
    isGameMedia: boolean;
    // The ids of the levels that it and its buttons start.
    levels: string[];
};

// A bloom-player from before there were games of a book has neither of these.
const player = bloomPlayer as unknown as {
    setGamesOfBook?: (games: GamesOfBook) => void;
    numberLevelButtons?: (page: Element) => void;
    setPagesOfBook?: (
        pages: { id: string; game: string; level: string }[],
    ) => void;
    kSettingsOfGame?: string[];
};

let games: GamesOfBook = {};
let pages: PageInfo[] = [];
const listeners = new Set<() => void>();

type ChangeOfGames = (games: GamesOfBook) => GamesOfBook;

// The changes made in this frame that the book does not have yet, the oldest first. They can be applied to games that have
// them already.
const unsavedChanges: ChangeOfGames[] = [];

let isListeningToBloom = false;

export const getGamesOfBook = (): GamesOfBook => games;

/** The pages of the book as they were when this frame last loaded the games. */
export const getPagesOfBook = (): PageInfo[] => pages;

/**
 * Call this function whenever this frame gets other games, also when another frame has changed them. Returns a function
 * that stops that.
 */
export function listenForGames(listener: () => void): () => void {
    if (!isListeningToBloom) {
        isListeningToBloom = true;
        // C# sends this to the page list when it has saved the games.
        WebSocketManager.addListener("pageThumbnailList", (event) => {
            if (event.id === "gamesChanged") void loadGamesOfBook();
        });
    }
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Whether the setting belongs to the game that a page is in, and not to the page. */
export const isSettingOfGame = (name: string): boolean =>
    !!player.kSettingsOfGame?.includes(name);

/** The game that the page is in, if any. */
export function getGameOfPage(page: Element): GameOfBook | undefined {
    return games[page.getAttribute(kGameAttribute) ?? ""];
}

/** The level with this id, or else the first of the game. */
export function findLevel(
    game: GameOfBook | undefined,
    levelId: string | null | undefined,
): LevelOfGame | undefined {
    return (
        game?.levels?.find((level) => level.id === levelId) ?? game?.levels?.[0]
    );
}

/** The level that a page plays when no button has chosen another. Undefined for a page that the script does not play. */
export const getLevelOfPage = (page: Element): LevelOfGame | undefined =>
    page.hasAttribute("data-game-script")
        ? findLevel(getGameOfPage(page), page.getAttribute(kLevelAttribute))
        : undefined;

/** Put the numbers of their levels on the buttons of the page that show them. */
export const numberLevelButtons = (page: Element): void =>
    player.numberLevelButtons?.(page);

export type LevelButton = { link: string; levelId?: string };

/**
 * The buttons that a menu of this game can have, one for each level. They lead to the first page that plays the levels. A
 * game without levels is played as if it had one. Empty when the game has no page to play yet.
 */
export function getLevelButtonsOfGame(gameId: string): LevelButton[] {
    const levels = games[gameId]?.levels ?? [];
    const played = pages.filter(
        (page) => page.game === gameId && page.activity,
    );
    const start =
        (levels.length && played.find((page) => page.isPlayedByScript)) ||
        played[0];
    if (!start) return [];
    const link = "#" + start.id;
    return levels.length
        ? levels.map(({ id }) => ({ link, levelId: id }))
        : [{ link }];
}

/** The game whose levels are played on the page to which this link ("#<page id>") leads, if any. */
export function getGameWithLevelsAt(link: string): GameOfBook | undefined {
    const page = pages.find((one) => "#" + one.id === link);
    return page?.isPlayedByScript ? games[page.game] : undefined;
}

/** Use these games, and these pages if they are given, in this frame, without saving them. */
export function setGamesInThisFrame(
    newGames: GamesOfBook,
    newPages: PageInfo[] = pages,
): void {
    games = newGames;
    pages = newPages;
    player.setGamesOfBook?.(newGames);
    player.setPagesOfBook?.(
        newPages.map(({ id, game, isPlayedByScript, levels }) => ({
            id,
            game,
            // The first of its levels is its own. The others are those of its buttons.
            level: (isPlayedByScript && levels[0]) || "",
        })),
    );
    listeners.forEach((listener) => listener());
}

export async function loadGamesOfBook(): Promise<PageInfo[]> {
    return (await loadBook()).pages;
}

/** The HTML of a page, as the book was last saved. The images of a document made this way do not load. */
export async function loadSavedPage(id: string): Promise<HTMLElement> {
    const { data } = await getAsync(
        `pageList/pageContent?videos=true&page-id=${encodeURIComponent(id)}`,
    );
    return new DOMParser().parseFromString(data.content, "text/html").body;
}

// Loads what the book has, which this function returns, and shows it in this frame with the changes that are still to be saved.
async function loadBook(): Promise<{ games: GamesOfBook; pages: PageInfo[] }> {
    const { data } = await getAsync("editView/games");
    setGamesInThisFrame(
        unsavedChanges.reduce((all, change) => change(all), data.games),
        data.pages,
    );
    return data;
}

/**
 * Change the games of the book, starting from what the book has when it is this change's turn. This frame shows the change
 * at once. gameOfPages gives the game that some pages are in from now on.
 */
export async function changeGamesOfBook(
    change: ChangeOfGames,
    gameOfPages: Record<string, string> = {},
): Promise<void> {
    setGamesInThisFrame(change(games));
    unsavedChanges.push(change);
    try {
        // A change that read the games before the one ahead of it was saved would write the old ones back. All frames
        // share this lock, and a frame that goes away gives it up.
        await navigator.locks.request("editView/games", async () => {
            const book = await loadBook();
            await postJsonAsync("editView/games", {
                games: change(book.games),
                gameOfPages,
            });
        });
    } finally {
        unsavedChanges.splice(unsavedChanges.indexOf(change), 1);
    }
}

/** Change one game of the book. */
export const changeGame = (
    id: string,
    change: (game: GameOfBook) => GameOfBook,
): Promise<void> =>
    changeGamesOfBook((all) => ({ ...all, [id]: change(all[id]) }));

/**
 * The game that a page joins when its author has linked it to these pages: the one that they are all in. Undefined when
 * there is no such game.
 */
export function findGameToJoin(
    allPages: PageInfo[],
    links: string[],
): string | undefined {
    const linkedGames = new Set(
        links.map((id) => allPages.find((page) => page.id === id)?.game),
    );
    return linkedGames.size === 1
        ? Array.from(linkedGames)[0] || undefined
        : undefined;
}
