import { kGameScriptAttribute } from "bloom-player";
import { kDraggableIdAttribute } from "../canvas/canvasElementDraggables";

// A scripted game is a game page that names a script (data-game-script), which carries out the game's
// own rules. Bloom's rules for the games know nothing of it, so the Game tool offers on such a page
// only what cannot break the script, and what the page says that its script uses.

// Names, separated by spaces, of what the Game tool can offer on this page because the script uses it:
// "theme", "rounds" for the dialog that edits the page's rounds, and the names of settings in
// data-game-settings, such as "allowTriesPerTask".
export const kGameScriptUsesAttribute = "data-game-script-uses";

// The part that an object plays in the game, by which the script finds it.
export const kGameRoleAttribute = "data-game-role";

export function isScriptedGamePage(page: Element | null | undefined): boolean {
    return !!page?.hasAttribute(kGameScriptAttribute);
}

// What the page says that its script uses (see kGameScriptUsesAttribute).
export function getWhatGameScriptUses(page: Element): string[] {
    return parseWhatGameScriptUses(page.getAttribute(kGameScriptUsesAttribute));
}

// The names in the value of that attribute, or in the scriptUses of a game (gamesOfBook.ts).
export function parseWhatGameScriptUses(
    names: string | null | undefined,
): string[] {
    return (names ?? "").split(/\s+/).filter((name) => name);
}

// True for a canvas element that the script of its page needs, so that the author must neither delete
// it nor make another: one with a role, a piece to drag, or an answer. Anything else on the page, such
// as a signing video that the author added, is unknown to the script.
export function isNeededByGameScript(canvasElement: HTMLElement): boolean {
    return (
        isScriptedGamePage(canvasElement.closest(".bloom-page")) &&
        (canvasElement.hasAttribute(kGameRoleAttribute) ||
            canvasElement.hasAttribute(kDraggableIdAttribute) ||
            canvasElement.classList.contains("game-choice"))
    );
}
