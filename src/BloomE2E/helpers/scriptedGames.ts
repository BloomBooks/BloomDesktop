// Make a game page that a script plays (data-game-script), and read what the script is doing in
// Play. The Game tool has no controls for scripts yet, so whoever makes such a page writes its
// attributes by hand; the helpers here write the same attributes on the page being edited, and
// Bloom saves them with it:
// - on the page, data-game-script names an ES module in the book's folder, and data-game-tasks
//   holds the values of its tasks;
// - on the elements that the script must find, data-game-role and other data-game-* attributes.
// Everything else on the page is made with the Game tool, as an author does.
//
// The scripts are the worked examples of the make-bloom-game skill, which came from real books.

import { expect, type Locator, type Page } from "@playwright/test";
import * as fs from "fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { bookHtmlPath } from "./bookHtml";
import { editablePageFrame } from "./bookMaking";
import { canvasElement, type PaletteItem } from "./canvasElements";
import { clickGameTab, dragGamePaletteItemOntoPage } from "./games";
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

/** An element of the page being edited that says it plays this part in the script's game. */
export function elementWithGameRole(page: Page, role: string): Locator {
    return editablePageFrame(page).locator(
        `.bloom-page [data-game-role="${role}"]`,
    );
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
 * Have the script at `scriptPath` play the page being edited: copy it into the book's folder, name
 * it on the page, and give the page the script's tasks, one set of values for each.
 */
export async function giveGamePageAScript(
    page: Page,
    bookFolder: string,
    scriptPath: string,
    tasks: Record<string, number>[] = [],
): Promise<void> {
    const fileName = Path.basename(scriptPath);
    fs.copyFileSync(scriptPath, Path.join(bookFolder, fileName));
    await editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate(
            (pageElement, script) => {
                pageElement.setAttribute("data-game-script", script.fileName);
                if (script.tasks.length)
                    pageElement.setAttribute(
                        "data-game-tasks",
                        JSON.stringify(
                            script.tasks.map((values) => ({ values })),
                        ),
                    );
            },
            { fileName, tasks },
        );
}

/**
 * Have the Game tool, in its Start tab, offer what `uses` names on the scripted page being edited, such
 * as "rounds". Whoever writes the script writes this in the book's file; Bloom does not save it from the
 * page, so it lasts until the page is left.
 */
export async function offerInGameTool(page: Page, uses: string): Promise<void> {
    await editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate(
            (pageElement, value) =>
                pageElement.setAttribute("data-game-script-uses", value),
            uses,
        );
    // The tool reads the page again when its tab changes.
    await clickGameTab(page, "Correct");
    await clickGameTab(page, "Start");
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
    const refusal = editablePageFrame(page).locator(".game-script-refusal");
    await expect(
        editablePageFrame(page).locator(sign).first().or(refusal),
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
        editablePageFrame(page).locator("[data-in-bowl]"),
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
