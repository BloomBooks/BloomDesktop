import { getAsync } from "../../../utils/bloomApi";
import { PageInfo } from "./gamesOfBook";

// The sets of images, words and videos that the Game Media pages of a game hold (gameMediaPage.ts), for the rounds to take from.

export type GameMediaItem = {
    // The id of the row, which a round names (TaskRow.media).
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
    const items = Array.from(page.querySelectorAll("[data-game-media-id]")).map(
        (first): GameMediaItem => {
            const row = [first];
            let cell = first.nextElementSibling;
            while (cell && !cell.hasAttribute("data-game-media-id")) {
                row.push(cell);
                cell = cell.nextElementSibling;
            }
            const find = (type: string) =>
                row.find((c) => c.getAttribute("data-content-type") === type);
            const src = find("image")
                ?.querySelector("img")
                ?.getAttribute("src");
            return {
                id: first.getAttribute("data-game-media-id")!,
                image: src && !src.includes("placeHolder") ? src : undefined,
                text: getText(find("text")),
                video:
                    find("video")
                        ?.querySelector("source")
                        ?.getAttribute("src") ?? undefined,
            };
        },
    );
    return {
        pageId,
        name: getText(page.querySelector(".game-media-name-field")) ?? "?",
        // A row with nothing in it is one that the author has not come to yet.
        items: items.filter((item) => item.image || item.text || item.video),
    };
}

// The page as the book was last saved. Undefined when it is no Game Media page, or is gone.
async function loadGameMediaPage(id: string): Promise<Element | undefined> {
    const { data } = await getAsync(
        `pageList/pageContent?page-id=${encodeURIComponent(id)}`,
    );
    return (
        new DOMParser()
            .parseFromString(data.content ?? "", "text/html")
            .querySelector(".bloom-game-media-page") ?? undefined
    );
}

/** The sets of this game, in the order of the pages, as the book was last saved. */
export async function loadGameMediaSets(
    gameId: string,
    pages: PageInfo[],
): Promise<GameMediaSet[]> {
    const unplayed = pages.filter(
        (page) => page.game === gameId && !page.activity,
    );
    const sets = await Promise.all(
        unplayed.map(async ({ id }) => {
            const page = await loadGameMediaPage(id);
            return page && readSet(id, page);
        }),
    );
    return sets.filter((set): set is GameMediaSet => !!set);
}
