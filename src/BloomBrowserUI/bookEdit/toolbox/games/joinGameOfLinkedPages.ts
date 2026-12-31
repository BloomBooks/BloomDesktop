import {
    changeGamesOfBook,
    findGameToJoin,
    kGameAttribute,
    loadGamesOfBook,
} from "./gamesOfBook";
import { setGameOfPage } from "./setGameOfPage";

/**
 * Put a page that links only to the pages of one game into that game: its menu, or the page with its score. The author
 * can also choose the game of a page in the Game Tool.
 */
export async function joinGameOfLinkedPages(page: HTMLElement): Promise<void> {
    if (page.hasAttribute(kGameAttribute) || page.dataset.activity) return;
    const links = Array.from(
        page.querySelectorAll('[data-href^="#"], [href^="#"]'),
    ).map((link) =>
        (link.getAttribute("data-href") ?? link.getAttribute("href"))!.slice(1),
    );
    const pages = await loadGamesOfBook();
    const game = findGameToJoin(pages, links);
    if (!game) return;
    setGameOfPage(page, game);
    await changeGamesOfBook((games) => games, { [page.id]: game });
}
