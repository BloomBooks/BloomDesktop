// Typing a character over a selection that starts in one paragraph of a text box and ends in the
// next joins the two paragraphs into one. The joined paragraph should hold only the text, with no
// inline style: a text box's styles come from its classes. BL-17652: on master, Chromium joins the
// two blocks itself (CKEditor leaves this case to the browser) and wraps the text that moved up
// from the second paragraph in <span style="text-wrap-mode: initial;">, which Bloom then saves
// into the book. The span is there also when a person types the steps with a pause before each key.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    clickInGroup,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { findBookHtmlPath } from "../helpers/bookHtml";

test.use({
    collectionSpec: {
        name: "typing-over-two-paragraphs",
        languages: ["en"],
    },
});

const L1 = "en";
/** The text box of a "Just Text" page. */
const TEXT_GROUP = ".bloom-translationGroup";

/** The inner HTML of the L1 text box on the page being edited. */
async function readBoxHtml(page: Page): Promise<string> {
    return editablePageFrame(page)
        .locator(`${TEXT_GROUP} .bloom-editable[lang="${L1}"]`)
        .first()
        .evaluate((box) => box.innerHTML);
}

test("typing over a selection across two paragraphs joins them with no styled span", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const textPageId = await addPageAndGetId(page, "Just Text");
    const otherPageId = await addPageAndGetId(page, "Just Text");
    await goToPage(page, textPageId);

    // Type the two paragraphs as a person does: "one", Enter, "two".
    await clickInGroup(page, TEXT_GROUP, L1);
    await page.keyboard.type("one");
    await page.keyboard.press("Enter");
    await page.keyboard.type("two");
    await expect
        .poll(() => readBoxHtml(page))
        .toMatch(/<p>one<\/p>\s*<p>two<\/p>/);

    // Select from just before the "e" of "one" to just after the "w" of "two", with Shift and the
    // arrow keys, and type "x" over the selection.
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.type("x");

    await expect.poll(() => readBoxHtml(page)).toContain("onx");
    const shown = await readBoxHtml(page);
    expect
        .soft(shown, "the box's HTML straight after typing")
        .not.toContain("<span");
    expect.soft(shown).toMatch(/<p>onxo<\/p>/);

    // Leave the page, so that Bloom saves it, and read the saved book.
    await goToPage(page, otherPageId);
    const html = fs.readFileSync(findBookHtmlPath(bookFolder), "utf8");
    expect(html.replace(/<[^>]*>/g, ""), "the saved book").toContain("onxo");
    expect(html, "the saved book").not.toContain("text-wrap-mode");
});
