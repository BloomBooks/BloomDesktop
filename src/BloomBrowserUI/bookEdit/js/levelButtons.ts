import { isLiveEditTabPage } from "./workspaceFrames";
import {
    kLevelAttribute,
    listenForGames,
    loadGamesOfBook,
    numberLevelButtons,
} from "../toolbox/games/gamesOfBook";

/** Keep the numbers on the buttons of the page being edited those of the levels that they start. */
export function setupLevelButtons(): void {
    if (!isLiveEditTabPage()) return;
    const page = document.querySelector<HTMLElement>(".bloom-page");
    if (!page) return;
    const showNumbers = () => numberLevelButtons(page);
    // The author can move the levels, or have a button start another one.
    listenForGames(showNumbers);
    new MutationObserver(showNumbers).observe(page, {
        subtree: true,
        attributes: true,
        attributeFilter: [kLevelAttribute],
    });
    if (page.querySelector(`[${kLevelAttribute}]`)) void loadGamesOfBook();
}
