// Put a table in the text of a text box (BL-17178) and read the text around it.
//
// Such a table is a child of one language's text box (`.bloom-editable`), between its paragraphs,
// with the class `bloom-tableInText`. Its cells are ordinary table cells, so the cell helpers in
// tables.ts (typeInCellKeyByKey, getCellText) work on it as on any other table.
//
// Coordinates measured inside the page are relative to the page's frame; mouse coordinates are
// relative to Bloom's window. clickAfterText adds the frame's offset.
//
// Bloom has no command yet that puts such a table into a page, so putTableInTextInSavedBook writes
// one into the book's file, as a book made by a newer Bloom would hold it. That lets a test start
// from a page that already has a table in its text.

import * as fs from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { groupTextBox } from "./bookMaking";
import { bookHtmlPath } from "./bookHtml";
import { pageFrameOffset } from "./tables";

const kTableInTextClass = "bloom-tableInText";

/**
 * A table in text as Bloom saves it: two rows of two text cells, each cell holding a text box in
 * `languageTag` with an empty paragraph.
 */
function tableInTextHtml(languageTag: string): string {
    const cell =
        `<div class="bloom-cell" data-content-type="text">` +
        `<div class="bloom-translationGroup bloom-trailingElement normal-style" data-default-languages="CL1">` +
        `<div class="bloom-editable normal-style bloom-content1 bloom-visibility-code-on" lang="${languageTag}"><p></p></div>` +
        `</div></div>`;
    return (
        `<div class="bloom-table ${kTableInTextClass}" tabindex="0" contenteditable="false" data-column-widths="fill,fill" data-row-heights="hug,hug">` +
        cell.repeat(4) +
        `</div>`
    );
}

/**
 * In the book saved in `bookFolder`, put a table into the text of the page with id `pageId`, just
 * after the paragraph that holds `paragraphText`, and a paragraph holding `textBelow` after the
 * table, so that the table sits between two paragraphs of the box's text. `paragraphText` must be
 * text that the page's own text box holds, and nothing earlier on the page.
 *
 * Only while Bloom is stopped (see bloomApp.restart), since a running Bloom would write the book
 * over this. Throws if the page or the text is not where it should be.
 */
export function putTableInTextInSavedBook(
    bookFolder: string,
    pageId: string,
    paragraphText: string,
    textBelow: string,
    languageTag: string,
): void {
    const path = bookHtmlPath(bookFolder);
    const html = fs.readFileSync(path, "utf8");
    const pageStart = html.indexOf(`id="${pageId}"`);
    if (pageStart < 0)
        throw new Error(`The book in ${bookFolder} has no page ${pageId}.`);
    const nextPage = html.indexOf('class="bloom-page', pageStart);
    const textAt = html.indexOf(paragraphText, pageStart);
    if (textAt < 0 || (nextPage >= 0 && textAt > nextPage))
        throw new Error(
            `Page ${pageId} of the saved book does not hold the text "${paragraphText}".`,
        );
    const box = html.lastIndexOf("bloom-editable", textAt);
    if (
        box < pageStart ||
        !html.slice(box, textAt).includes(`lang="${languageTag}"`)
    )
        throw new Error(
            `"${paragraphText}" on page ${pageId} is not in a "${languageTag}" text box.`,
        );
    const paragraphEnd = html.indexOf("</p>", textAt);
    if (paragraphEnd < 0)
        throw new Error(
            `The paragraph holding "${paragraphText}" on page ${pageId} has no end.`,
        );
    const insertAt = paragraphEnd + "</p>".length;
    fs.writeFileSync(
        path,
        html.slice(0, insertAt) +
            tableInTextHtml(languageTag) +
            `<p>${textBelow}</p>` +
            html.slice(insertAt),
        "utf8",
    );
}

/**
 * The text box's children as a list a test can compare: "[table]" for a table in the text, and
 * for a paragraph (or heading) its tag and text, e.g. "P:Some words." The tables' cells are not
 * listed; read them with getCellText in tables.ts.
 */
export async function getTextBoxLayout(
    page: Page,
    groupSelector: string,
    languageTag: string,
): Promise<string[]> {
    return groupTextBox(page, groupSelector, languageTag).evaluate(
        (box, tableClass) =>
            Array.from(box.children)
                .filter((child) => !child.classList.contains("bloom-ui"))
                .map((child) =>
                    child.classList.contains(tableClass)
                        ? "[table]"
                        : `${child.tagName}:${(child.textContent ?? "").trim()}`,
                ),
        kTableInTextClass,
    );
}

/**
 * Where in the frame the text just after the first `text` in the box's own text is (outside its
 * tables): the middle of the right half of its last letter, where a click puts the caret after it.
 */
async function pointAfterText(
    box: Locator,
    text: string,
): Promise<{ x: number; y: number }> {
    await box.waitFor({ state: "visible", timeout: 30000 });
    const found = await box.evaluate(
        (element, args) => {
            const walker = document.createTreeWalker(
                element,
                NodeFilter.SHOW_TEXT,
            );
            while (walker.nextNode()) {
                const node = walker.currentNode as Text;
                if (node.parentElement?.closest("." + args.tableClass))
                    continue;
                const at = node.data.indexOf(args.text);
                if (at < 0) continue;
                // To the middle of the view, not just into it: in a short window, text scrolled
                // only into view sits at the top, under the bar that holds the Change Layout switch.
                node.parentElement!.scrollIntoView({ block: "center" });
                const range = document.createRange();
                const end = at + args.text.length;
                range.setStart(node, end - 1);
                range.setEnd(node, end);
                const rect = range.getBoundingClientRect();
                return {
                    x: rect.right - rect.width / 4,
                    y: rect.top + rect.height / 2,
                };
            }
            return undefined;
        },
        { text, tableClass: kTableInTextClass },
    );
    if (!found)
        throw new Error(
            `The text box's own text (outside its tables) has no "${text}" to point after.`,
        );
    return found;
}

/**
 * Click just after `text` in one language's text box, outside its tables, with a real mouse click,
 * which puts the caret there. Returns once the box has the focus.
 */
export async function clickAfterText(
    page: Page,
    groupSelector: string,
    languageTag: string,
    text: string,
): Promise<void> {
    const box = groupTextBox(page, groupSelector, languageTag);
    const point = await pointAfterText(box, text);
    const offset = await pageFrameOffset(page);
    await page.mouse.click(offset.x + point.x, offset.y + point.y);
    await expect(
        box,
        `Clicking after "${text}" did not put the caret in the "${languageTag}" text box.`,
    ).toBeFocused({ timeout: 15000 });
}
