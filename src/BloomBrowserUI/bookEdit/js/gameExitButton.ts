import * as bloomPlayer from "bloom-player";
import { kGameSettingsAttribute } from "bloom-player";
import { isLiveEditTabPage } from "./workspaceFrames";
import {
    GamesOfBook,
    kGameAttribute,
    loadGamesOfBook,
    setGamesInThisFrame,
} from "../toolbox/games/gamesOfBook";

let update = () => {};

/** Use these games of the book on the page being edited, after the Game Tool has changed them. */
export function showGamesOfBook(games: GamesOfBook): void {
    setGamesInThisFrame(games);
    update();
}

/**
 * Show the X that play puts in the corner of a game page that keeps the reader until the game is finished, so that
 * the author keeps that corner clear. Here it does nothing.
 */
export function setupGameExitButton(): void {
    if (!isLiveEditTabPage()) return;
    const page = document.querySelector<HTMLElement>(".bloom-page");
    if (!page?.hasAttribute("data-activity")) {
        // A button on it can start a level.
        void loadGamesOfBook();
        return;
    }
    // A bloom-player from before gameExitButton.ts does not have this.
    const updateGameExitButton = (
        bloomPlayer as unknown as {
            updateGameExitButton?: (
                page: HTMLElement,
                label: string,
                leave: () => void,
            ) => void;
        }
    ).updateGameExitButton;
    update = () => updateGameExitButton?.(page, "", () => {});
    // The setting can be the game's.
    void loadGamesOfBook().then(update);
    // The author can change the setting in the Game Tool.
    new MutationObserver(() => update()).observe(page, {
        attributes: true,
        attributeFilter: [kGameSettingsAttribute, kGameAttribute],
    });
}
