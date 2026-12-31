// The Ethiopian Money Game (BL-17589), a real book of 23 pages that uses nearly all that game pages
// can do: a menu whose four buttons go to the first page of each level; three Multiple Choice pages
// in level 1; and in levels 2 to 4 pages where the player drags bank notes from piles onto a table
// until they make an amount, which the book's own script (makeAnAmount.js) adds up.

import { expect, type Locator, type Page } from "@playwright/test";
import * as fs from "fs";
import * as Path from "node:path";
import { bookHtmlPath } from "./bookHtml";
import { dragInPlay, gamePageShown, gamePieces } from "./gamePlay";
import { readSavedGameOfPage } from "./gameRecords";
import { elementWithGameRole } from "./scriptedGames";
import { slowed } from "../fixtures/slowMode";

/** The prepared collection that holds the book, under the testing inputs' collections folder. */
export const kMoneyGameCollection = "ethiopian-money-game";

/** The folder of the book in a copy of that collection: its only book. */
export function findMoneyGame(collectionDir: string): string {
    const books = fs
        .readdirSync(collectionDir)
        .map((name) => Path.join(collectionDir, name))
        .filter((folder) =>
            fs.existsSync(Path.join(folder, "makeAnAmount.js")),
        );
    expect(
        books.length,
        `${collectionDir} should hold the Ethiopian Money Game`,
    ).toBe(1);
    return books[0];
}

/** The ids of the pages that the menu's buttons go to, level 1 first, as the book's file has them. */
export function readMenuDestinations(bookFolder: string): string[] {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return Array.from(html.matchAll(/data-href="#([^"]+)"/g)).map((m) => m[1]);
}

/**
 * The amount that this page asks for: the value of the only round of the level that the page starts, as the
 * book's file has it.
 */
async function readAmount(
    pageElement: Locator,
    bookFolder: string,
): Promise<number> {
    const pageId = (await pageElement.getAttribute("id"))!;
    const levelId = await pageElement.getAttribute("data-game-level");
    const level = readSavedGameOfPage(bookFolder, pageId).levels?.find(
        (one) => one.id === levelId,
    );
    expect(
        level?.rounds.length,
        `The page ${pageId} should start a level with one round`,
    ).toBe(1);
    return level!.rounds[0].values!.target as number;
}

/** Which notes make the amount that the page being played asks for: a note id for each. */
export async function findNotesForAmount(
    page: Page,
    bookFolder: string,
): Promise<string[]> {
    const pageElement = gamePageShown(page);
    const amount = await readAmount(pageElement, bookFolder);
    const notes = await pageElement
        .locator('[data-game-role="note"]')
        .evaluateAll((elements) =>
            elements.map((note) => ({
                id: note.getAttribute("data-draggable-id")!,
                value: Number(note.getAttribute("data-game-value")),
            })),
        );
    notes.sort((a, b) => b.value - a.value);
    const choose = (from: number, left: number): string[] | undefined => {
        if (left === 0) return [];
        if (from >= notes.length || left < 0) return undefined;
        const withThis = choose(from + 1, left - notes[from].value);
        return withThis
            ? [notes[from].id, ...withThis]
            : choose(from + 1, left);
    };
    const chosen = choose(0, amount);
    if (!chosen)
        throw new Error(`No notes on the page add up to ${amount} birr.`);
    return chosen;
}

/** The notes that lie on the table of the page being played. */
function notesOnTable(page: Page): Locator {
    return gamePageShown(page).locator(
        '[data-game-role="note"].bloom-draggedToTarget',
    );
}

/** In Play, drag these notes onto the table, one after another, each from the top of its pile. */
export async function putNotesOnTable(
    page: Page,
    noteIds: string[],
): Promise<void> {
    const table = elementWithGameRole(page, "table");
    const onTable = notesOnTable(page);
    let count = await onTable.count();
    for (const id of noteIds) {
        // Later notes lie on top of earlier ones, so the last one still in the pile is on top.
        const inPile = gamePieces(page, id).and(
            gamePageShown(page).locator(":not(.bloom-draggedToTarget)"),
        );
        await dragInPlay(page, inPile.last(), table);
        count++;
        await expect(
            onTable,
            `The table should have taken a note (${id}).`,
        ).toHaveCount(count, { timeout: slowed(10000) });
    }
}

/** How many notes lie on the table of the page being played. */
export async function countNotesOnTable(page: Page): Promise<number> {
    return notesOnTable(page).count();
}
