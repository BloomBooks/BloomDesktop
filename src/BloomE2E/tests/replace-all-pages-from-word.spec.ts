// Replacing the text of every page of a book with text copied from Word: on each page, click in the
// text box, Ctrl+A to select what is there, and paste. Each paste must replace the box's formatted
// text with Word's formatted text, every page must keep what was pasted, and Bloom must not slow
// down or keep growing as it goes. In Bloom 5.0, doing this through a book made Bloom's memory climb
// with every page until it stopped responding (BL-9757): a range selection replaced on each page
// leaked, and it leaked most when both the text replaced and the text pasted had character
// formatting such as bold and superscript.
// Automates the manual test "Replace All Pages From Word" (Test Case ID 379).
//
// Word itself is not run. The test puts on Bloom's clipboard what Word puts on the Windows
// clipboard for a copied paragraph (its HTML, with Word's office markup and a verse number as
// superscript, and the same text as plain text), and pastes it as Ctrl+V does (see
// pasteFromClipboard in helpers/clipboard.ts). The Ctrl+A is the real key press.
//
// "Monitor performance" is checked by numbers the Performance tool also shows: the time each page
// takes, from asking for it to its paste being in place, and the private memory of Bloom and the
// processes it started, read after the page's garbage is collected. The case's pass through the book is followed by two more, so that a cost
// that grows with each replacement has room to show: the later passes must not be much slower than
// the first, and memory must not keep climbing once the first pass has warmed Bloom up.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    waitForSnapshotStreamIdle,
    type IBookPage,
} from "../helpers/bookMaking";
import { bookHtmlPath } from "../helpers/bookHtml";
import { copyToClipboard, pasteFromClipboard } from "../helpers/clipboard";
import { getProcessTreePrivateMegabytes } from "../helpers/processMemory";
import * as fs from "node:fs";

test.use({
    collectionSpec: { name: "replace-all-pages-from-word", languages: ["en"] },
});

const L1 = "en";
const GROUP = ".bloom-translationGroup";
/** Pages of text in the book, besides any the template starts with. */
const PAGES_ADDED = 12;
/** The case's own pass through the book, and the two that follow it to show a growing cost. */
const PASSES = 3;
/** The most private memory, in MB, that the passes after the first may add. */
const MAX_GROWTH_MB = 200;

/** A paragraph as Word formats it: a verse number in superscript, and one word in bold. */
interface IWordParagraph {
    verse: string;
    before: string;
    boldWord: string;
    after: string;
}

/** The text a shell book's pages hold before they are replaced. */
const SHELL_TEXT: IWordParagraph = {
    verse: "1",
    before: "Long ago a ",
    boldWord: "farmer",
    after: " lived beside the river.",
};
/** The text copied from Word to replace it. */
const WORD_TEXT: IWordParagraph = {
    verse: "2",
    before: "One morning the ",
    boldWord: "rain",
    after: " came down to the valley.",
};

function plainText(p: IWordParagraph): string {
    return p.verse + p.before + p.boldWord + p.after;
}

/**
 * The HTML that Word 2016 puts on the clipboard when a paragraph is copied, reduced to one
 * paragraph: its office namespaces and style sheet, the fragment markers, and spans that carry the
 * font size.
 */
function wordClipboardHtml(p: IWordParagraph): string {
    return (
        `<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" ` +
        `xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">` +
        `<head><meta http-equiv=Content-Type content="text/html; charset=utf-8">` +
        `<meta name=ProgId content=Word.Document><meta name=Generator content="Microsoft Word 15">` +
        `<style><!-- p.MsoNormal, li.MsoNormal, div.MsoNormal {mso-style-parent:""; margin:0in; ` +
        `font-size:12.0pt; font-family:"Calibri",sans-serif;} --></style></head>` +
        `<body lang=EN-US style='tab-interval:.5in;word-wrap:break-word'><!--StartFragment-->` +
        `<p class=MsoNormal><sup><span style='font-size:14.0pt;line-height:107%'>${p.verse}</span></sup>` +
        `<span style='font-size:14.0pt;line-height:107%'>${p.before}</span>` +
        `<b><span style='font-size:14.0pt;line-height:107%'>${p.boldWord}</span></b>` +
        `<span style='font-size:14.0pt;line-height:107%'>${p.after}<o:p></o:p></span></p>` +
        `<!--EndFragment--></body></html>`
    );
}

/** Put a paragraph on the clipboard as copying it in Word does. */
async function copyFromWord(page: Page, p: IWordParagraph): Promise<void> {
    await copyToClipboard(page, {
        text: plainText(p),
        html: wordClipboardHtml(p),
    });
}

/** Whether the text in a box shows the paragraph's verse number raised and its word in bold. */
interface IShownFormatting {
    verseIsSuperscript: boolean;
    boldWordIsBold: boolean;
    beforeIsBold: boolean;
}

async function getShownFormatting(
    box: Locator,
    p: IWordParagraph,
): Promise<IShownFormatting> {
    return box.evaluate((boxElement, wanted) => {
        const runOf = (text: string): Element => {
            const walker = document.createTreeWalker(
                boxElement,
                NodeFilter.SHOW_TEXT,
            );
            for (let node = walker.nextNode(); node; node = walker.nextNode())
                if (node.textContent === text) return node.parentElement!;
            throw new Error(
                `No run of the box is exactly "${text}". The box holds: ${boxElement.innerHTML}`,
            );
        };
        // vertical-align is not inherited: look at each element out to the box.
        const isRaised = (run: Element): boolean => {
            for (
                let e: Element | null = run;
                e && boxElement.contains(e);
                e = e.parentElement
            )
                if (getComputedStyle(e).verticalAlign === "super") return true;
            return false;
        };
        const isBold = (run: Element) =>
            parseInt(getComputedStyle(run).fontWeight, 10) >= 600;
        return {
            verseIsSuperscript: isRaised(runOf(wanted.verse)),
            boldWordIsBold: isBold(runOf(wanted.boldWord)),
            beforeIsBold: isBold(runOf(wanted.before)),
        };
    }, p);
}

const RIGHTLY_FORMATTED: IShownFormatting = {
    verseIsSuperscript: true,
    boldWordIsBold: true,
    beforeIsBold: false,
};

/**
 * On the page being edited, click in the text box, select all its text with Ctrl+A, and paste what
 * the clipboard holds, `replacing` with `pasted`. Returns once the box shows the pasted text with
 * its formatting and Bloom has the page with it.
 */
async function replaceTextOnPage(
    page: Page,
    replacing: IWordParagraph | undefined,
    pasted: IWordParagraph,
): Promise<void> {
    const box = await clickInGroup(page, GROUP, L1);
    // Sanity check: the box holds the text it should, so what it holds next came from the paste.
    await expect(box).toHaveText(replacing ? plainText(replacing) : "", {
        useInnerText: true,
    });
    await box.press("Control+a");
    await pasteFromClipboard(page);
    await expect(box, "The paste did not replace the box's text.").toHaveText(
        plainText(pasted),
        { timeout: 15000, useInnerText: true },
    );
    expect(await getShownFormatting(box, pasted)).toEqual(RIGHTLY_FORMATTED);
    await waitForSnapshotStreamIdle(page);
}

/** What one page's L1 text box holds in the book's file on disk. */
interface ISavedText {
    text: string;
    superscript: string[];
    bold: string[];
}

/** Read each page's L1 text, and which parts of it are superscript and bold, from the saved book. */
async function readSavedTexts(
    page: Page,
    bookFolder: string,
    pageIds: string[],
): Promise<ISavedText[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, ids, group, lang }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const marked = (box: Element, test: (e: Element) => boolean) => {
                const parts: string[] = [];
                const walker = document.createTreeWalker(
                    box,
                    NodeFilter.SHOW_TEXT,
                );
                for (
                    let node = walker.nextNode();
                    node;
                    node = walker.nextNode()
                ) {
                    for (
                        let e = node.parentElement;
                        e && box.contains(e);
                        e = e.parentElement
                    )
                        if (test(e)) {
                            parts.push(node.textContent!);
                            break;
                        }
                }
                return parts;
            };
            return ids.map((id) => {
                const pageDiv = document.getElementById(id);
                if (!pageDiv)
                    throw new Error(`The saved book has no page ${id}.`);
                const box = pageDiv.querySelector(
                    `${group} .bloom-editable[lang="${lang}"]`,
                );
                if (!box)
                    throw new Error(
                        `Page ${id} of the saved book has no "${lang}" text box.`,
                    );
                return {
                    text: box.textContent!.trim(),
                    superscript: marked(
                        box,
                        (e) =>
                            e.tagName === "SUP" ||
                            (e as HTMLElement).style.verticalAlign === "super",
                    ),
                    bold: marked(
                        box,
                        (e) =>
                            e.tagName === "B" ||
                            e.tagName === "STRONG" ||
                            ["bold", "700"].includes(
                                (e as HTMLElement).style.fontWeight,
                            ),
                    ),
                };
            });
        },
        { source: html, ids: pageIds, group: GROUP, lang: L1 },
    );
}

/**
 * The private memory of Bloom and the processes it started, read once the page's JavaScript has
 * had its garbage collected. Without the collection, what the browser has not yet freed swings
 * the reading by 50 MB or more from one pass to the next, which hides how much each pass kept.
 */
async function getMegabytesAfterGarbageCollection(
    page: Page,
    bloomPid: number,
): Promise<number> {
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send("HeapProfiler.collectGarbage");
    } finally {
        await cdp.detach();
    }
    return getProcessTreePrivateMegabytes(bloomPid);
}

function average(values: number[]): number {
    return values.reduce((sum, v) => sum + v, 0) / values.length;
}

test("replacing every page's text with formatted text from Word keeps each paste, and Bloom does not slow down or keep growing [Test Case ID 379]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(900000);
    let bookFolder = "";
    let pages: IBookPage[] = [];

    await step(
        "Make a shell book: pages whose text has a superscript verse number and a bold word",
        async () => {
            bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", PAGES_ADDED);
            pages = await getContentPages(page);
            expect(pages.length).toBeGreaterThanOrEqual(PAGES_ADDED);
            await copyFromWord(page, SHELL_TEXT);
            for (const p of pages) {
                await goToPage(page, p.id);
                await replaceTextOnPage(page, undefined, SHELL_TEXT);
            }
        },
    );

    // Each pass replaces what the one before it pasted, so every paste replaces formatted text
    // with other formatted text. The last pass pastes WORD_TEXT.
    const texts = [WORD_TEXT, SHELL_TEXT, WORD_TEXT];
    expect(texts.length).toBe(PASSES);
    const secondsPerPage: number[][] = [];
    const megabytesAfterPass: number[] = [];

    for (let pass = 0; pass < PASSES; pass++) {
        const pasted = texts[pass];
        const replacing = pass === 0 ? SHELL_TEXT : texts[pass - 1];
        await step(
            pass === 0
                ? "Copy a paragraph in Word, then on every page select all the text and paste over it"
                : `Do it again through the whole book (pass ${pass + 1} of ${PASSES})`,
            async () => {
                await copyFromWord(page, pasted);
                const times: number[] = [];
                for (const p of pages) {
                    const start = Date.now();
                    await goToPage(page, p.id);
                    await replaceTextOnPage(page, replacing, pasted);
                    times.push((Date.now() - start) / 1000);
                }
                secondsPerPage.push(times);
                megabytesAfterPass.push(
                    await getMegabytesAfterGarbageCollection(
                        page,
                        bloomApp.bloomPid,
                    ),
                );
            },
        );
    }

    await step(
        "Check that the book's file has the pasted text on every page",
        async () => {
            // Leaving the last page saves it.
            await goToPage(page, pages[0].id);
            const saved = await readSavedTexts(
                page,
                bookFolder,
                pages.map((p) => p.id),
            );
            for (const [index, s] of saved.entries())
                expect(s, `page ${index + 1} of the saved book`).toEqual({
                    text: plainText(WORD_TEXT),
                    superscript: [WORD_TEXT.verse],
                    bold: [WORD_TEXT.boldWord],
                });
        },
    );

    await step(
        "Check that Bloom did not slow down or keep growing",
        async () => {
            const averages = secondsPerPage.map(average);
            test.info().annotations.push({
                type: "performance",
                description:
                    `seconds per page, by pass: ${averages.map((a) => a.toFixed(2)).join(", ")}; ` +
                    `private MB after each pass: ${megabytesAfterPass.map((m) => m.toFixed(0)).join(", ")}`,
            });
            // A cost that grows with each replacement makes the last pass the slowest. Allow
            // twice the first pass's time, and a second more, for an unlucky moment on a busy
            // machine.
            expect(
                averages[PASSES - 1],
                `seconds per page in the last pass, against ${averages[0].toFixed(2)} in the first`,
            ).toBeLessThan(averages[0] * 2 + 1);
            // The first pass warms Bloom up (caches, the editor's code); after it, two more passes
            // of replacing every page must not add much. BL-9757's leak added hundreds of MB over
            // a book of this length.
            const growth =
                megabytesAfterPass[PASSES - 1] - megabytesAfterPass[0];
            expect(
                growth,
                `MB of private memory added by passes 2 to ${PASSES} (${megabytesAfterPass.map((m) => m.toFixed(0)).join(" -> ")})`,
            ).toBeLessThan(MAX_GROWTH_MB);
        },
    );
});
