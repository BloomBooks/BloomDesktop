import { isPlaceHolderImage } from "../../js/bloomImages";
import { mapVisibleText } from "../../js/textHighlightManager";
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

// The text that shows in this box, all on one line.
function getText(within: Element | null | undefined): string | undefined {
    const box = within?.querySelector(
        ".bloom-editable.bloom-visibility-code-on",
    );
    if (!box) return undefined;
    // Bloom puts an invisible U+200C after the line break that Shift+Enter makes.
    const text = mapVisibleText(box).text.replace(/(^|\s)[\s\u200C]*/g, " ");
    return text.trim() || undefined;
}

function readSet(pageId: string, page: Element): GameMediaSet {
    const items = Array.from(
        page.querySelectorAll(`[${kGameMediaRowIdAttribute}]`),
    ).map((imageCell): GameMediaItem => {
        const textCell = imageCell.nextElementSibling;
        const videoCell = textCell?.nextElementSibling;
        const src = imageCell.querySelector("img")?.getAttribute("src");
        return {
            id: imageCell.getAttribute(kGameMediaRowIdAttribute)!,
            image: src && !isPlaceHolderImage(src) ? src : undefined,
            text: getText(textCell),
            video:
                videoCell?.querySelector("source")?.getAttribute("src") ??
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
export function loadGameMediaSets(
    gameId: string,
    levels: LevelOfGame[],
    pages: PageInfo[],
): Promise<GameMediaSet[]> {
    return Promise.all(
        pages
            .filter(
                (page) =>
                    page.isGameMedia &&
                    (page.game === gameId ||
                        levels.some((level) => level.mediaPage === page.id)),
            )
            .map(async ({ id }) => readSet(id, await loadSavedPage(id))),
    );
}
