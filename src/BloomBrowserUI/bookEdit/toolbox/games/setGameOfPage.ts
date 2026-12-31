import { getGamesOfBook, kGameAttribute } from "./gamesOfBook";
import { removeThemeOfPage, switchPageToTheme } from "./themeOfPage";

/**
 * Name this game on the page being edited, and give the page the theme of the game. Do this before the games change:
 * ThemeChooser then gives the game the theme that it finds on the page. Bloom gives the theme to the game's other pages.
 * With "" the page is in no game any more. An ordinary page of the book then loses the theme, too.
 */
export function setGameOfPage(page: HTMLElement, gameId: string): void {
    if (!gameId) {
        page.removeAttribute(kGameAttribute);
        if (page.getAttribute("data-tool-id") !== "game")
            removeThemeOfPage(page);
        return;
    }
    page.setAttribute(kGameAttribute, gameId);
    const theme = getGamesOfBook()[gameId]?.theme;
    if (theme) switchPageToTheme(page, theme);
}
