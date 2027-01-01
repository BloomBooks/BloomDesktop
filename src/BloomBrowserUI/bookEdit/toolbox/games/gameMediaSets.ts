import { isPlaceHolderImage } from "../../js/bloomImages";
import {
    kGameMediaRowIdAttribute,
    LevelOfGame,
    loadSavedPage,
    PageInfo,
} from "./gamesOfBook";

// The sets of images, words and videos that the Game Media pages of a game hold (gameMediaPage.ts), for the rounds to take from.

export type GameMediaItem = {
    // The id of the row, which a round names (RoundOfGame.media).
    id: string;
    // As the book has it, relative to the book's folder. Undefined for an empty cell.
    image?: string;
    text?: string;
    video?: string;
};
export type GameMediaSet = {
    // The id of the page, which a level names (LevelOfGame.mediaPage).
    pageId: string;
    name: string;
    items: GameMediaItem[];
};

const getText = (within: Element | null | undefined) =>
    within
        ?.querySelector(".bloom-editable.bloom-visibility-code-on")
        ?.textContent?.trim() || undefined;

function readSet(pageId: string, page: Element): GameMediaSet {
    const items = Array.from(
        page.querySelectorAll(`[${kGameMediaRowIdAttribute}]`),
    ).map((first): GameMediaItem => {
        const row = [first];
        let cell = first.nextElementSibling;
        while (cell && !cell.hasAttribute(kGameMediaRowIdAttribute)) {
            row.push(cell);
            cell = cell.nextElementSibling;
        }
        const find = (type: string) =>
            row.find((c) => c.getAttribute("data-content-type") === type);
        const src = find("image")?.querySelector("img")?.getAttribute("src");
        return {
            id: first.getAttribute(kGameMediaRowIdAttribute)!,
            image: src && !isPlaceHolderImage(src) ? src : undefined,
            text: getText(find("text")),
            video:
                find("video")?.querySelector("source")?.getAttribute("src") ??
                undefined,
        };
    });
    return {
        pageId,
        name: getText(page.querySelector(".game-media-name-field")) ?? "?",
        // A row with nothing in it is one that the author has not come to yet.
        items: items.filter((item) => item.image || item.text || item.video),
    };
}

/**
 * The sets of this game, in the order of the pages, as the book was last saved. One that a level uses can be in the game from
 * which the author split this one.
 */
export const loadGameMediaSets = (
    gameId: string,
    levels: LevelOfGame[],
    pages: PageInfo[],
): Promise<GameMediaSet[]> =>
    Promise.all(
        pages
            .filter(
                (page) =>
                    page.isGameMedia &&
                    (page.game === gameId ||
                        levels.some((level) => level.mediaPage === page.id)),
            )
            .map(async ({ id }) => readSet(id, await loadSavedPage(id))),
    );
