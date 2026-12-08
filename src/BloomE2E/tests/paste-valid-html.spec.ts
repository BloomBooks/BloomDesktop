// Text that looks like HTML, pasted into a text box as plain text (as from a text editor), shows
// as the characters that were pasted: Bloom must not turn it into elements. The pasted text goes
// through CKEditor's paste filter and BloomField's own paste handling, which escapes each line of
// a plain-text paste of several lines itself (reconstituteParagraphsOnPlainTextPaste, BL-16982),
// so the test pastes one line, as the case does, and then several.
// Automates the manual test "Paste Valid HTML" (Test Case ID 680).

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { readBook } from "../helpers/bookHtml";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
} from "../helpers/bookMaking";
import { copyToClipboard, pasteFromClipboard } from "../helpers/clipboard";
import { moveCaretToEnd, pressKey } from "../helpers/keys";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-valid-html", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";
/** What the case pastes, word for word. */
const ONE_LINE = "<div>blah&</notdiv>";
/** Markup over several lines, as copied from a text editor. */
const SEVERAL_LINES = [
    "<ul>",
    '<li><a href="/language:en">English</a></li>',
    "</ul>",
];
/** Elements that the pasted text names, which the box must not come to hold anywhere in it. */
const PASTED_ELEMENTS = "div, notdiv, ul, li, a";

test("text that looks like HTML pastes as the characters themselves [Test Case ID 680]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    let bookFolder = "";
    await step("Make a book with a page of text", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 1);
    });
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);

    const box = await clickInGroup(page, GROUP, L1);
    await step("Paste one line of markup", async () => {
        await copyToClipboard(page, { text: ONE_LINE });
        await pasteFromClipboard(page);
        await expect(
            box,
            "the box should show the markup that was pasted, not just its text",
        ).toContainText(ONE_LINE, {
            timeout: slowed(15000),
            useInnerText: true,
        });
        expect(await countPastedElements(box)).toBe(0);
        expect(await paragraphTexts(box)).toEqual([ONE_LINE]);
    });

    await step("Paste several lines of markup", async () => {
        // Start a new paragraph, so that each pasted line should become a paragraph of its own.
        await moveCaretToEnd(box);
        await pressKey(page, "Enter");
        await copyToClipboard(page, { text: SEVERAL_LINES.join("\n") });
        await pasteFromClipboard(page);
        await expect
            .poll(() => paragraphTexts(box), {
                message:
                    "each pasted line should show as it is, in its own paragraph, in order",
                timeout: slowed(15000),
            })
            .toEqual([ONE_LINE, ...SEVERAL_LINES]);
        expect(await countPastedElements(box)).toBe(0);
    });

    await step(
        "The markup is still text once the page is saved and shown again",
        async () => {
            await reloadPageBeingEdited(page);
            const shownAgain = await clickInGroup(page, GROUP, L1);
            expect(await paragraphTexts(shownAgain)).toEqual([
                ONE_LINE,
                ...SEVERAL_LINES,
            ]);
            expect(await countPastedElements(shownAgain)).toBe(0);

            await switchTab(page, "collection");
            const saved = (await readBook(page, bookFolder)).pages.find(
                (p) => p.id === textPage.id,
            );
            // The saved text is the boxes' text content, so markup that became elements would be
            // missing its tags here.
            for (const text of [ONE_LINE, ...SEVERAL_LINES])
                expect(
                    saved?.text,
                    `the saved page should hold ${text} as text`,
                ).toContain(text);
        },
    );
});

/** How many elements that the pasted text names the box holds. */
async function countPastedElements(box: Locator): Promise<number> {
    return box.evaluate(
        (element, selector) => element.querySelectorAll(selector).length,
        PASTED_ELEMENTS,
    );
}

/**
 * The text of each paragraph of the box, in order, as it shows on screen: innerText gives a line
 * break inside a paragraph as a newline, so a pasted line that is shown split does not match.
 * The editor may end a paragraph with a filler line break, which adds one newline at its end.
 */
async function paragraphTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) =>
        Array.from(element.querySelectorAll("p")).map((p) =>
            p.innerText.replace(/\n$/, ""),
        ),
    );
}
