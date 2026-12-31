import {
    changeGamesOfBook,
    findGameToJoin,
    getGamesOfBook,
    kGameAttribute,
    loadGamesOfBook,
} from "./gamesOfBook";
import { switchPageToTheme } from "./themeOfPage";

/**
 * Put a page that links only to the pages of one game into that game: its menu, or the page with its score. A game page
 * chooses its game in the Game Tool instead.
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
    page.setAttribute(kGameAttribute, game);
    // Otherwise the Game Tool would give the game the theme that it finds on this page.
    const theme = getGamesOfBook()[game]?.theme;
    if (theme) switchPageToTheme(page, theme);
    await changeGamesOfBook((games) => games, { [page.id]: game });
}
