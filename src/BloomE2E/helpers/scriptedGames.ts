// Make a game page that a script plays, and read what the script is doing in Play. The Game tool has no
// controls that give a page a script: the Assistant writes the script, and changes the book's file while
// Bloom has given the book away. The helpers here do the same:
// - the page's game, in the book's list of games, names an ES module in the book's folder, and has the
//   values of its rounds (helpers/gameRecords.ts); the page says that the script plays it;
// - the elements that the script must find have data-game-role and other data-game-* attributes, which
//   the helpers write on the page being edited, and Bloom saves them with it.
// Play shows such a page in Bloom Player, as a copy of the saved book (gamePageShown in gamePlay.ts).
// Everything else on the page is made with the Game tool, as an author does.
//
// The scripts are the worked examples of the make-bloom-game skill, which came from real books.

import { expect, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { bookHtmlPath } from "./bookHtml";
import { editablePageFrame, waitForEditTabSettled } from "./bookMaking";
import { canvasElement, type PaletteItem } from "./canvasElements";
import { readBookId } from "./collection";
import { lockBook, sayBookIsChanged } from "./externalProgram";
import { gamePageShown } from "./gamePlay";
import { changeSavedGameOfPage } from "./gameRecords";
import {
    dragGamePaletteItemOntoPage,
    goToGamePage,
    type IBookWithGamePage,
} from "./games";
import { chooseImageFile } from "./images";
import { slowed } from "../fixtures/slowMode";

const kSkillFolder = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "../../../.claude/skills/make-bloom-game",
);

/**
 * Drag beans into a bowl and press Check: the script counts them, one by one, and says whether they
 * are as many as the task's `count`. Its page needs a picture with the role "bowl" and some with
 * the role "bean".
 */
export const kFillTheBowlScript = Path.join(
    kSkillFolder,
    "example-fillTheBowl.js",
);

/**
 * Drag a picture onto one of several places: each drop is an answer, so the page has no Check
 * button. Its page needs a picture with the role "mover" and others with the role "place", one of
 * them marked data-game-right="true".
 */
export const kFindMouseABedScript = Path.join(
    kSkillFolder,
    "example-findMouseABed.js",
);

/** An element of the game page that shows (gamePageShown) that says it plays this part in the script's game. */
export function elementWithGameRole(page: Page, role: string): Locator {
    return gamePageShown(page).locator(`[data-game-role="${role}"]`);
}

/** Where to put an element of a game page: its middle's place on the canvas, as fractions. */
export interface IPlaceOnPage {
    xFraction: number;
    yFraction: number;
}

/**
 * Add a picture that the player cannot drag by Bloom's own dragging (the Game tool's "Objects that
 * do not Move"), show the file `picture` in it, and give it the attributes that the script reads,
 * such as { "data-game-role": "bean" }. In the Correct and Wrong tabs the picture belongs to that
 * tab. Returns nothing: find the element by its role.
 */
export async function addPictureForScript(
    page: Page,
    picture: string,
    at: IPlaceOnPage,
    attributes: Record<string, string>,
): Promise<void> {
    const item: PaletteItem = "image";
    const index = await dragGamePaletteItemOntoPage(page, item, at, {
        fixedInPlace: true,
    });
    const element = canvasElement(page, index);
    await element.evaluate((e, attributes) => {
        for (const [name, value] of Object.entries(attributes))
            e.setAttribute(name, value);
    }, attributes);
    await chooseImageFile(page, picture, element);
}

/**
 * Have the script at `scriptPath` play the game page of the book, as the Assistant does: lock the book,
 * which saves it, copy the script into its folder, write the script and its rounds in the record of the
 * page's game, and give the book back to Bloom. `rounds` has the values of each round, and `uses` names what
 * the Game tool may offer because the script uses it, such as "rounds". Ends on the game page, in Start.
 */
export async function giveGamePageAScript(
    page: Page,
    book: IBookWithGamePage,
    scriptPath: string,
    options: { rounds?: Record<string, number>[]; uses?: string } = {},
): Promise<void> {
    const fileName = Path.basename(scriptPath);
    const levelId = randomUUID();
    expect(
        await lockBook(page, book.bookFolder),
        "Saving the book should not have renamed its folder",
    ).toBe(book.bookFolder);
    fs.copyFileSync(scriptPath, Path.join(book.bookFolder, fileName));
    changeSavedGameOfPage(
        book.bookFolder,
        book.gamePageId,
        (game) => {
            game.script = fileName;
            game.scriptUses = options.uses ?? "";
            game.levels = [
                {
                    id: levelId,
                    // A script that takes no values still has one round.
                    rounds: options.rounds?.map((values) => ({
                        id: randomUUID(),
                        values,
                    })) ?? [{ id: randomUUID() }],
                },
            ];
        },
        { "data-played-by-script": "true", "data-game-level": levelId },
    );
    await sayBookIsChanged(page, readBookId(book.bookFolder));
    await waitForEditTabSettled(page);
    await goToGamePage(page, book.gamePageId);
}

/**
 * In Play, wait until the page's script has started. Bloom loads the script when Play is chosen, and
 * the page takes no taps or drags until it has started. `sign` is what the script does to the page
 * as it starts, since Bloom marks the page with nothing.
 */
export async function waitForScriptToStart(
    page: Page,
    sign: string,
): Promise<void> {
    const refusal = gamePageShown(page).locator(".game-script-refusal");
    await expect(
        gamePageShown(page).locator(sign).first().or(refusal),
        "The page's script never started.",
    ).toBeVisible({ timeout: slowed(20000) });
    expect(
        await refusal.allTextContents(),
        "Bloom should not have refused to play the page",
    ).toEqual([]);
}

/**
 * On a page that kFillTheBowlScript plays, wait until `count` beans lie in the bowl, at rest. The
 * script moves copies of the page's beans, and marks each one that is in the bowl.
 */
export async function expectBeansInBowl(
    page: Page,
    count: number,
): Promise<void> {
    await expect(
        gamePageShown(page).locator("[data-in-bowl]"),
        `The bowl should hold ${count} bean(s).`,
    ).toHaveCount(count, { timeout: slowed(15000) });
}

/**
 * Everything a page of the book's file holds, as lines of text that can be compared: each element
 * with its attributes, and each text. The order of an element's attributes and classes is left out,
 * since Bloom writes the same page in another order from one save to the next; and so is
 * data-bloom-active, which says only which element the author had selected.
 */
export async function readSavedPageForComparison(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<string[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return editablePageFrame(page).evaluate(
        (saved) => {
            const bookPage = new DOMParser()
                .parseFromString(saved.html, "text/html")
                .getElementById(saved.pageId);
            if (!bookPage)
                throw new Error(
                    `The saved book has no page with id ${saved.pageId}.`,
                );
            const lines: string[] = [];
            const add = (node: Node, depth: number) => {
                const indent = " ".repeat(depth);
                if (node.nodeType === Node.TEXT_NODE) {
                    const text = (node.nodeValue ?? "").trim();
                    if (text) lines.push(indent + text);
                    return;
                }
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const element = node as Element;
                const attributes = Array.from(element.attributes)
                    .filter((a) => a.name !== "data-bloom-active")
                    .map((a) =>
                        a.name === "class"
                            ? `class=${Array.from(element.classList).sort().join(" ")}`
                            : `${a.name}=${a.value}`,
                    )
                    .sort();
                lines.push(
                    `${indent}<${[element.tagName.toLowerCase(), ...attributes].join(" ")}>`,
                );
                element.childNodes.forEach((child) => add(child, depth + 1));
            };
            add(bookPage, 0);
            return lines;
        },
        { html, pageId },
    );
}
