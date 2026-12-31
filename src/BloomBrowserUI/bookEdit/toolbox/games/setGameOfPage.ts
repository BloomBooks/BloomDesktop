import { getGamesOfBook, kGameAttribute } from "./gamesOfBook";
import { switchPageToTheme } from "./themeOfPage";

/**
 * Name this game on the page being edited, and give the page the theme of the game. Do this before the games change:
 * ThemeChooser then gives the game the theme that it finds on the page. Bloom gives the theme to the game's other pages.
 */
export function setGameOfPage(page: HTMLElement, gameId: string): void {
    page.setAttribute(kGameAttribute, gameId);
    const theme = getGamesOfBook()[gameId]?.theme;
    if (theme) switchPageToTheme(page, theme);
}
