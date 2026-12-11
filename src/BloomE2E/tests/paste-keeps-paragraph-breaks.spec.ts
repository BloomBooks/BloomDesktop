// Text with paragraph breaks, copied from another program and pasted into a text box, keeps its
// paragraphs: each paragraph that was copied becomes a paragraph of its own in the box, and stays
// one once the page is saved. Notepad puts only plain text on the clipboard, with a line break
// (CR LF) between paragraphs; Word puts HTML too, with each paragraph a <p class=MsoNormal> that
// ends in an empty <o:p></o:p>. That <o:p> once left CKEditor's filling char at the caret, and the
// page then never stopped saving itself (BL-17186, fixed by BL-17292), so the Word paste also
// leaves the page, which waited for that saving to end.
// Automates the manual test "Paste Retains Paragraph Breaks" (Test Case ID 89).

import type { Locator, Page } from "@playwright/test";
import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { copyToClipboard, pasteFromClipboard } from "../helpers/clipboard";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-paragraph-breaks", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";

/** The paragraphs that each paste copies, a different set for each program. */
const NOTEPAD_PARAGRAPHS = [
    "The goat climbed the hill.",
    "At the top it found grass.",
    "Then it slept in the sun.",
];
const WORD_PARAGRAPHS = [
    "The fish swam in the river.",
    "A heron watched it from the bank.",
    "The fish swam away.",
];

/** What Notepad puts on the clipboard: plain text only, with CR LF between the paragraphs. */
const NOTEPAD_TEXT = NOTEPAD_PARAGRAPHS.join("\r\n");

/**
 * What Word puts on the clipboard for three paragraphs of Normal text, as a browser's paste event
 * offers it: the HTML document that Word writes, and the plain text beside it.
 */
const WORD_TEXT = WORD_PARAGRAPHS.join("\r\n") + "\r\n";
const WORD_HTML =
    '<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    'xmlns:w="urn:schemas-microsoft-com:office:word" xmlns:m="http://schemas.microsoft.com/office/2004/12/omml" ' +
    'xmlns="http://www.w3.org/TR/REC-html40">\r\n<head>\r\n' +
    '<meta http-equiv=Content-Type content="text/html; charset=utf-8">\r\n' +
    '<meta name=ProgId content=Word.Document>\r\n<meta name=Generator content="Microsoft Word 15">\r\n' +
    "<style>\r\n<!--\r\n p.MsoNormal, li.MsoNormal, div.MsoNormal\r\n" +
    "\t{margin-top:0in;margin-right:0in;margin-bottom:8.0pt;margin-left:0in;\r\n" +
    '\tline-height:107%;font-size:11.0pt;font-family:"Calibri",sans-serif;}\r\n-->\r\n</style>\r\n' +
    "</head>\r\n<body lang=EN-US style='tab-interval:.5in;word-wrap:break-word'>\r\n<!--StartFragment-->\r\n" +
    WORD_PARAGRAPHS.map(
        (paragraph) => `<p class=MsoNormal>${paragraph}<o:p></o:p></p>\r\n`,
    ).join("") +
    "<!--EndFragment-->\r\n</body>\r\n</html>";

for (const source of [
    {
        program: "Notepad",
        copied: { text: NOTEPAD_TEXT },
        paragraphs: NOTEPAD_PARAGRAPHS,
    },
    {
        program: "Word",
        copied: { text: WORD_TEXT, html: WORD_HTML },
        paragraphs: WORD_PARAGRAPHS,
    },
]) {
    test(`text pasted from ${source.program} keeps its paragraph breaks [Test Case ID 89]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(300000));
        let bookFolder = "";
        await step("Make a book with two pages of text", async () => {
            bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 1);
            await addPage(page, "Just Text", 2);
        });
        const [textPage, otherPage] = await getContentPages(page);
        await goToPage(page, textPage.id);

        await step(
            `Paste three paragraphs from ${source.program}`,
            async () => {
                const box = await clickInGroup(page, GROUP, L1);
                await copyToClipboard(page, source.copied);
                await pasteFromClipboard(page);
                await expect
                    .poll(() => paragraphTexts(box), {
                        message:
                            "each pasted paragraph should be a paragraph of its own in the box, in order",
                        timeout: slowed(15000),
                    })
                    .toEqual(source.paragraphs);
            },
        );

        await step(
            "The paragraphs are still there after leaving the page and coming back",
            async () => {
                // Leaving the page waits until the page has saved itself.
                await goToPage(page, otherPage.id);
                await goToPage(page, textPage.id);
                const box = await clickInGroup(page, GROUP, L1);
                expect(await paragraphTexts(box)).toEqual(source.paragraphs);
            },
        );

        await step("The saved book has the paragraphs", async () => {
            await switchTab(page, "collection");
            expect(
                await readSavedParagraphs(page, bookFolder, textPage.id),
            ).toEqual(source.paragraphs);
        });
    });
}

/**
 * The text of each paragraph of the box that is not empty, in order, as it shows on screen. A
 * paragraph's text that is shown on more than one line has a newline in it, so it would not match.
 * The editor may end a paragraph with a filler line break, which adds one newline at its end.
 */
async function paragraphTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) =>
        Array.from(element.querySelectorAll("p"))
            .map((p) => p.innerText.replace(/\n$/, ""))
            .filter((text) => text.trim() !== ""),
    );
}

/**
 * The text of each paragraph that is not empty in the L1 box of the page with this id, in the book
 * as saved in `bookFolder`, in order. `page` is used only as a DOM parser.
 */
async function readSavedParagraphs(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<string[]> {
    const source = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, pageId, group, lang }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const pageDiv = document.getElementById(pageId);
            if (!pageDiv)
                throw new Error(
                    `The saved book has no page with id ${pageId}.`,
                );
            const box = pageDiv.querySelector(
                `${group} .bloom-editable[lang="${lang}"]`,
            );
            if (!box)
                throw new Error(
                    `The saved page ${pageId} has no ${lang} text box.`,
                );
            return Array.from(box.querySelectorAll("p"))
                .map((p) => (p.textContent ?? "").replace(/\s+/g, " ").trim())
                .filter((text) => text !== "");
        },
        { source, pageId, group: GROUP, lang: L1 },
    );
}
