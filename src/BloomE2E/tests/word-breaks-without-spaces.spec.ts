// Lao, Thai, Khmer and Myanmar are written without spaces between words. Their keyboards put an
// invisible word break between words instead, the character U+200B ZERO WIDTH SPACE, and the text
// needs every one of them: the reader tools count words by them, and lines may wrap only there.
// Automates the manual test "Word Breaks in Languages Written Without Spaces" (Test Case ID 848):
// the word breaks stay through typing, the Leveled Reader's count, line wrapping, bold, undo, copy
// and paste, saving, restarting Bloom, the Talking Book tool and the BloomPUB preview.
//
// The words of a paragraph are checked as the stretches between its word breaks. CKEditor keeps a
// U+200B of its own at the caret at times (its "filling character"), so the live text is not
// compared character for character; but a lost word break joins two words, which this sees. The
// saved file holds no filling character, so it is compared character for character.
//
// Not checked:
// - Typing after Ctrl+B with nothing selected, then pressing an arrow key. CKEditor then deletes
//   the word breaks typed since Ctrl+B (BL-17021, closed because it will go away when Bloom stops
//   using CKEditor).
// - Undo while a reader tool is open, which can put a hidden CKEditor bookmark into a word, and
//   Bloom saves it there (BL-17041, closed until Bloom's new undo lands). The undo here is made
//   with the reader tools closed.

import * as fs from "node:fs";
import type { Frame, Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    clickInGroup,
    editBook,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    groupTextBox,
    typeInGroup,
    waitForBloomToHavePageAsItIs,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { copyTextInAnotherProgram } from "../helpers/clipboard";
import { pressKey } from "../helpers/keys";
import {
    openPublishDestinationScreen,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import {
    leveledReaderStat,
    makeLeveledBookWithTextPage,
} from "../helpers/readerTools";
import { getNarrationSentences } from "../helpers/talkingBook";
import { expandToolByHeader } from "../helpers/toolbox";
import { clickUndoButton } from "../helpers/undo";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "word-breaks-without-spaces",
        languages: ["th"],
    },
});

const LANG = "th";
const GROUP = ".bloom-translationGroup";
const WORD_BREAK = String.fromCharCode(0x200b);

/** The words of each paragraph that the test types, in order. */
const THAI = ["ภาษา", "ไทย", "ง่าย"];
const LAO = ["ພາສາ", "ລາວ", "ງ່າຍ"];
const KHMER = ["ភាសា", "ខ្មែរ", "ងាយ"];
const MYANMAR = ["မြန်မာ", "ဘာသာ", "စကား"];
/**
 * Three words too long for two to fit on one line of the text box, so the paragraph must wrap,
 * and a line may end only at a word break.
 */
const LONG_WORDS = [
    "Supercalifragilisticexpialidocious",
    "Supercalifragilisticexpialidocious",
    "Supercalifragilisticexpialidocious",
];
const PARAGRAPHS = [THAI, LAO, KHMER, MYANMAR, LONG_WORDS];
const WRAPPING_PARAGRAPH = 4;

function joinWords(words: string[]): string {
    return words.join(WORD_BREAK);
}

/**
 * The words of one paragraph as it is shown: the stretches of its text between word breaks,
 * leaving out the empty stretch that a filling character of CKEditor's next to a word break makes.
 * `shownText` is the paragraph's innerText, which ends in a newline when the paragraph ends in the
 * <br> that CKEditor puts there; that newline is not part of the last word.
 */
function wordsOf(shownText: string): string[] {
    return shownText
        .replace(/\n$/, "")
        .split(WORD_BREAK)
        .filter((word) => word !== "");
}

/** The words of each paragraph of a text box on the page being edited (see wordsOf). */
async function readWordsOfParagraphs(box: Locator): Promise<string[][]> {
    const texts = await box
        .locator("p")
        .evaluateAll((paragraphs) =>
            paragraphs.map((p) => (p as HTMLElement).innerText),
        );
    return texts.map(wordsOf);
}

/** The text box that the test types in, on the book's text page. */
function textBox(page: Page): Locator {
    return groupTextBox(page, GROUP, LANG);
}

/**
 * For each word of one paragraph of the text box, the tops of the lines it is shown on. A word
 * that the paragraph's wrapping splits is shown on two lines.
 */
async function readLinesOfWords(
    box: Locator,
    paragraphIndex: number,
): Promise<number[][]> {
    return box.evaluate(
        (element, { index, wordBreak }) => {
            const paragraph = element.querySelectorAll("p")[index];
            const textNodes: Text[] = [];
            const walker = element.ownerDocument.createTreeWalker(
                paragraph,
                NodeFilter.SHOW_TEXT,
            );
            while (walker.nextNode())
                textNodes.push(walker.currentNode as Text);
            const lines: number[][] = [];
            for (const node of textNodes) {
                const text = node.data;
                let start = 0;
                while (start < text.length) {
                    let end = text.indexOf(wordBreak, start);
                    if (end < 0) end = text.length;
                    if (end > start) {
                        const range = element.ownerDocument.createRange();
                        range.setStart(node, start);
                        range.setEnd(node, end);
                        const tops = Array.from(range.getClientRects())
                            .filter((rect) => rect.width > 0)
                            .map((rect) => Math.round(rect.top));
                        lines.push(Array.from(new Set(tops)));
                    }
                    start = end + 1;
                }
            }
            return lines;
        },
        { index: paragraphIndex, wordBreak: WORD_BREAK },
    );
}

interface ISavedBox {
    /** The text of each paragraph, exactly as the file holds it. */
    paragraphs: string[];
    /** The text of each bold stretch (<strong>), exactly as the file holds it. */
    bold: string[];
}

/** The text box of one page as the saved book file holds it. `page` is used only as a parser. */
async function readSavedBox(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<ISavedBox> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id, lang }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const box = document
                .getElementById(id)
                ?.querySelector(`.bloom-editable[lang="${lang}"]`);
            if (!box)
                throw new Error(
                    `The saved book has no "${lang}" text box on the page with id ${id}.`,
                );
            return {
                paragraphs: Array.from(box.querySelectorAll("p")).map(
                    (p) => p.textContent ?? "",
                ),
                bold: Array.from(box.querySelectorAll("strong")).map(
                    (strong) => strong.textContent ?? "",
                ),
            };
        },
        { source: html, id: pageId, lang: LANG },
    );
}

/** The words of each paragraph of the text box that the BloomPUB preview shows. */
async function readPreviewWords(previewPage: Locator): Promise<string[][]> {
    return readWordsOfParagraphs(
        previewPage.locator(`.bloom-editable[lang="${LANG}"]`).first(),
    );
}

/** Select the first line of the text box with the keys a person uses: Ctrl+Home, Shift+End. */
async function selectFirstLine(page: Page): Promise<void> {
    await clickInGroup(page, GROUP, LANG);
    await pressKey(page, "Control+Home");
    await pressKey(page, "Shift+End");
    const selected = await editablePageFrame(page).evaluate(
        () => document.getSelection()?.toString() ?? "",
    );
    expect(
        selected,
        "Ctrl+Home and Shift+End should select the Thai paragraph, the first line of the box.",
    ).toBe(joinWords(THAI));
}

async function expectBoxWords(
    page: Page,
    expected: string[][],
    when: string,
): Promise<void> {
    await expect
        .poll(() => readWordsOfParagraphs(textBox(page)), {
            timeout: slowed(15000),
            message: `${when}, each paragraph of the text box should still have its words separated by word breaks (U+200B).`,
        })
        .toEqual(expected);
}

test("word breaks (U+200B) in Lao, Thai, Khmer and Myanmar text survive editing, saving, restarting, Talking Book and the BloomPUB preview (Test Case ID 848)", async ({
    page: firstPage,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    let page: Page = firstPage;

    let bookFolder = "";
    await step("Make a Leveled Reader book with a page of text", async () => {
        bookFolder = await makeLeveledBookWithTextPage(page);
    });
    const [cover] = await getPages(page);
    const [textPage] = await getContentPages(page);
    const textPageId = textPage.id;

    await step(
        "Type a paragraph each of Thai, Lao, Khmer and Myanmar, and one of long words",
        async () => {
            await typeInGroup(
                page,
                GROUP,
                LANG,
                PARAGRAPHS.map(joinWords).join("\n"),
            );
            await expectBoxWords(page, PARAGRAPHS, "After typing");
        },
    );

    await step("The Leveled Reader counts every word", async () => {
        const wordCount = PARAGRAPHS.flat().length;
        await expect(
            leveledReaderStat(page, "words-this-page"),
            `The Leveled Reader should count ${wordCount} words on the page: the word breaks separate them.`,
        ).toHaveText(String(wordCount), { timeout: slowed(15000) });
    });

    await step("Lines wrap only at word breaks", async () => {
        const lines = await readLinesOfWords(textBox(page), WRAPPING_PARAGRAPH);
        expect(lines, "Each long word should be shown").toHaveLength(
            LONG_WORDS.length,
        );
        for (const [index, tops] of lines.entries())
            expect(
                tops,
                `Long word ${index + 1} should be shown whole on one line: a line may end only at a word break.`,
            ).toHaveLength(1);
        expect(
            new Set(lines.flat()).size,
            "The long words should not all fit on one line, so the paragraph should wrap.",
        ).toBeGreaterThan(1);
    });

    await step(
        "Leave the reader tools for the toolbox's More tool",
        async () => {
            // While a reader tool is open, Undo goes through that tool's own history, which can put
            // a hidden CKEditor bookmark back into the text, and Bloom then saves it (BL-17041, left
            // until Bloom's new undo replaces that history). That is not about word breaks, so the
            // undo below is made with no reader tool open.
            await expandToolByHeader(page, "settings");
        },
    );

    await step(
        "Make the Thai paragraph bold, undo that, and make it bold again",
        async () => {
            const boldTexts = async () =>
                (
                    await textBox(page)
                        .locator("strong")
                        .evaluateAll((elements) =>
                            elements.map((e) => (e as HTMLElement).innerText),
                        )
                ).map(wordsOf);
            await selectFirstLine(page);
            await pressKey(page, "Control+b");
            await expect
                .poll(boldTexts, {
                    timeout: slowed(15000),
                    message:
                        "Ctrl+B should make the Thai paragraph bold, keeping its word breaks.",
                })
                .toEqual([THAI]);
            await expectBoxWords(
                page,
                PARAGRAPHS,
                "After making a paragraph bold",
            );

            await clickUndoButton(page);
            await expect
                .poll(boldTexts, {
                    timeout: slowed(15000),
                    message: "Undo should take the bold away again.",
                })
                .toEqual([]);
            await expectBoxWords(page, PARAGRAPHS, "After undoing the bold");

            await selectFirstLine(page);
            await pressKey(page, "Control+b");
            await expect
                .poll(boldTexts, {
                    timeout: slowed(15000),
                    message:
                        "Ctrl+B should make the Thai paragraph bold again.",
                })
                .toEqual([THAI]);
        },
    );

    const withPastedCopy = [...PARAGRAPHS, THAI];
    await step(
        "Copy the Thai paragraph and paste it into a new paragraph at the end",
        async () => {
            // Something else on the clipboard first, so that the paste can only bring what this
            // run copied.
            await copyTextInAnotherProgram("not the copied paragraph");
            await selectFirstLine(page);
            await pressKey(page, "Control+c");
            await pressKey(page, "Control+End");
            await pressKey(page, "Enter");
            await pressKey(page, "Control+v");
            await expectBoxWords(page, withPastedCopy, "After copy and paste");
            await waitForSnapshotStreamIdle(page);
        },
    );

    const expectedSaved = {
        paragraphs: withPastedCopy.map(joinWords),
        // The bold of the copy comes with it.
        bold: [joinWords(THAI), joinWords(THAI)],
    };
    await step(
        "Leave the page so that Bloom saves it, and read the saved book",
        async () => {
            await waitForBloomToHavePageAsItIs(page);
            await goToPage(page, cover.id);
            expect(
                await readSavedBox(page, bookFolder, textPageId),
                "The saved book should hold every word break (U+200B), and no other character, between the words.",
            ).toEqual(expectedSaved);
        },
    );

    await step("Quit Bloom, start it again, and look at the page", async () => {
        page = await bloomApp.quitAndRestart();
        await editBook(page, bookFolder);
        await goToPage(page, textPageId);
        await expectBoxWords(page, withPastedCopy, "After restarting Bloom");
    });

    await step(
        "Open the Talking Book tool, which marks each sentence for recording",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await expect
                .poll(
                    async () =>
                        (await getNarrationSentences(page)).filter(
                            (sentence) => sentence.languageTag === LANG,
                        ).length,
                    {
                        timeout: slowed(30000),
                        message:
                            "The Talking Book tool should mark the text box's sentences for recording.",
                    },
                )
                .toBeGreaterThan(0);
            const markedText = (await getNarrationSentences(page))
                .filter((sentence) => sentence.languageTag === LANG)
                .map((sentence) => sentence.text)
                .join(WORD_BREAK);
            expect(
                markedText.split(WORD_BREAK).filter((word) => word !== ""),
                "The sentences that the Talking Book tool marks should keep the words apart.",
            ).toEqual(withPastedCopy.flat());
            await expectBoxWords(
                page,
                withPastedCopy,
                "With the Talking Book tool open",
            );
            await waitForBloomToHavePageAsItIs(page);
            await goToPage(page, cover.id);
            expect(
                await readSavedBox(page, bookFolder, textPageId),
                "After the Talking Book tool marked the sentences, the saved book should still hold every word break.",
            ).toEqual(expectedSaved);
        },
    );

    await step("The BloomPUB preview shows the words apart", async () => {
        await openPublishDestinationScreen(page, "BloomPUB");
        const player: Frame = await showBloomPubPreview(page);
        const previewPage = await showPreviewPage(player, textPageId);
        expect(
            await readPreviewWords(previewPage),
            "Each paragraph in the BloomPUB preview should keep its word breaks.",
        ).toEqual(withPastedCopy);
    });
});
