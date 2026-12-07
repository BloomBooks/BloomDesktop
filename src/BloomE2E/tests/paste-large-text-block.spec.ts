// Four paragraphs of plain text (about 1,500 characters, copied as from Notepad), pasted into the
// text box of a "Just Text" page, show as four paragraphs that each run across the whole width of
// the box, and the paste does not keep Bloom busy. Once, such a paste left the text wrapped
// vertically, a word or a few letters to a line (BL-4579). The test pastes the block on two
// pages, as the case does, and checks that both pages save it.
// Automates the manual test "Paste Large Text Block" (Test Case ID 679).
//
// The case watches Bloom's performance page for "slow performance" while it pastes. The test
// times the paste instead: from the paste until the box shows all four paragraphs, and from a key
// pressed right after it until the key's letter shows, each against the same step for one short
// line pasted on the same page.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { readSavedTextBoxTexts } from "../helpers/bookHtml";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { getStatusOfFocusedEditor } from "../helpers/ckeditorStartup";
import { copyToClipboard, pasteFromClipboard } from "../helpers/clipboard";
import { moveCaretToEnd, pressKey } from "../helpers/keys";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-large-text-block", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";

/** Four paragraphs from lipsum.com (216 words), as the case copies them. */
const PARAGRAPHS = [
    "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam. Sed nisi. Nulla quis sem at nibh elementum imperdiet. Duis sagittis ipsum. Praesent mauris. Fusce nec tellus sed augue semper porta. Mauris massa. Vestibulum lacinia arcu eget nulla. Class aptent taciti sociosqu ad litora torquent per conubia nostra.",
    "Curabitur sodales ligula in libero. Sed dignissim lacinia nunc. Curabitur tortor. Pellentesque nibh. Aenean quam. In scelerisque sem at dolor. Maecenas mattis. Sed convallis tristique sem. Proin ut ligula vel nunc egestas porttitor. Morbi lectus risus, iaculis vel, suscipit quis, luctus non, massa. Fusce ac turpis quis ligula lacinia aliquet.",
    "Mauris ipsum. Nulla metus metus, ullamcorper vel, tincidunt sed, euismod in, nibh. Quisque volutpat condimentum velit. Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos. Nam nec ante. Sed lacinia, urna non tincidunt mattis, tortor neque adipiscing diam, a cursus ipsum ante quis turpis. Nulla facilisi. Ut fringilla.",
    "Suspendisse potenti. Nunc feugiat mi a tellus consequat imperdiet. Vestibulum sapien. Proin quam. Etiam ultrices. Suspendisse in justo eu magna luctus suscipit. Sed lectus. Integer euismod lacus luctus magna. Quisque cursus, metus vitae pharetra auctor, sem massa mattis sem, at interdum magna augue eget diam. Vestibulum ante ipsum primis in faucibus orci luctus.",
];

/** One short line, pasted first on each page, whose paste and key press are what the large paste is timed against. */
const SHORT_LINE = "A short line.";

/**
 * How much longer than the short line's the large paste may take to show, and a key pressed after
 * it to show its letter. A paste that keeps Bloom busy for longer than this is the "slow
 * performance" that the case looks for.
 */
const SLOWER_BY_AT_MOST_MS = 3000;

/** The fewest characters that a line of a pasted paragraph may hold on average. One word to a line (BL-4579) is about 7. */
const FEWEST_CHARACTERS_PER_LINE = 25;

test("four paragraphs pasted into a page show as four full-width paragraphs, without slowing Bloom [Test Case ID 679]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    let bookFolder = "";
    await step("Make a book with two Just Text pages", async () => {
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 2);
    });
    const contentPages = await getContentPages(page);
    expect(contentPages.length, "Sanity check: two pages were added").toBe(2);

    for (const [index, textPage] of contentPages.entries()) {
        await step(
            `Paste the four paragraphs on page ${index + 1}`,
            async () => {
                await goToPage(page, textPage.id);
                const box = await clickInGroup(page, GROUP, L1);
                // A paste that comes before the box's editor has started is handled by nothing,
                // so wait for the editor first.
                await expect
                    .poll(() => getStatusOfFocusedEditor(page), {
                        message:
                            "the text box's editor should be ready before the paste",
                        timeout: slowed(15000),
                    })
                    .toBe("ready");

                const short = await pasteAndTime(page, box, SHORT_LINE, [
                    SHORT_LINE,
                ]);
                // Paste the block into a paragraph of its own after the short line, so that each
                // of its paragraphs should become a paragraph of the box.
                await moveCaretToEnd(box);
                await pressKey(page, "Enter");
                const large = await pasteAndTime(
                    page,
                    box,
                    PARAGRAPHS.join("\n"),
                    [SHORT_LINE, ...PARAGRAPHS],
                );

                expect(
                    large.shownMs,
                    `The four paragraphs took ${large.shownMs} ms to show; the short line took ${short.shownMs} ms.`,
                ).toBeLessThanOrEqual(short.shownMs + SLOWER_BY_AT_MOST_MS);
                expect(
                    large.keyShownMs,
                    `A key pressed after the four paragraphs took ${large.keyShownMs} ms to show; after the short line, ${short.keyShownMs} ms.`,
                ).toBeLessThanOrEqual(short.keyShownMs + SLOWER_BY_AT_MOST_MS);

                const layout = await paragraphLayout(box);
                // The short line is the first paragraph; the pasted ones follow it.
                for (const [i, paragraph] of layout.slice(1).entries()) {
                    expect(
                        paragraph.widthShare,
                        `Pasted paragraph ${i + 1} should run across the box, but it is ${Math.round(paragraph.widthShare * 100)}% of the box's width.`,
                    ).toBeGreaterThan(0.9);
                    expect(
                        paragraph.characters / paragraph.lines,
                        `Pasted paragraph ${i + 1} is wrapped into ${paragraph.lines} lines for ${paragraph.characters} characters.`,
                    ).toBeGreaterThan(FEWEST_CHARACTERS_PER_LINE);
                }
            },
        );
    }

    await step("Both pages save the four paragraphs", async () => {
        // Leaving the second page saves it.
        await goToPage(page, contentPages[0].id);
        for (const textPage of contentPages)
            await expect
                .poll(
                    async () =>
                        (
                            await readSavedTextBoxTexts(
                                page,
                                bookFolder,
                                textPage.id,
                                GROUP,
                            )
                        )[L1],
                    {
                        message: `page ${textPage.id} should be saved with the pasted paragraphs`,
                        timeout: slowed(15000),
                    },
                )
                .toBe([SHORT_LINE, ...PARAGRAPHS].join(" "));
    });
});

interface IPasteTimes {
    /** From the paste until the box shows `expected`. */
    shownMs: number;
    /** From a key pressed after that until the box shows the key's letter. */
    keyShownMs: number;
}

/**
 * Paste `text` as plain text where the caret is in `box`, and time it until the box's paragraphs
 * are `expected`. Then type a letter and time it until it shows, and take it out again.
 */
async function pasteAndTime(
    page: Page,
    box: Locator,
    text: string,
    expected: string[],
): Promise<IPasteTimes> {
    await copyToClipboard(page, { text });
    const pasted = Date.now();
    await pasteFromClipboard(page);
    await expect
        .poll(() => paragraphTexts(box), {
            message: "each pasted paragraph should show once, in order",
            timeout: slowed(30000),
            intervals: [50],
        })
        .toEqual(expected);
    const shownMs = Date.now() - pasted;

    const before = await box.innerText();
    const typed = Date.now();
    await pressKey(page, "x");
    await expect
        .poll(async () => (await box.innerText()).length, {
            message: "the letter typed after the paste should show",
            timeout: slowed(30000),
            intervals: [50],
        })
        .toBe(before.length + 1);
    const keyShownMs = Date.now() - typed;
    await pressKey(page, "Backspace");
    await expect
        .poll(() => paragraphTexts(box), {
            message: "Backspace should take the typed letter out again",
            timeout: slowed(15000),
        })
        .toEqual(expected);
    return { shownMs, keyShownMs };
}

/** The text of each paragraph in the box, without the empty ones. */
function paragraphTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) =>
        Array.from(element.querySelectorAll("p"))
            .map((p) => (p.textContent ?? "").replace(/\s+/g, " ").trim())
            .filter((t) => t !== ""),
    );
}

interface IParagraphLayout {
    /** The paragraph's shown width as a share of the box's content width. */
    widthShare: number;
    /** How many lines the paragraph's text is shown on. */
    lines: number;
    characters: number;
}

/** How each non-empty paragraph of the box is laid out: its width and how many lines its text takes. */
function paragraphLayout(box: Locator): Promise<IParagraphLayout[]> {
    return box.evaluate((element) => {
        const style = getComputedStyle(element);
        const contentWidth =
            element.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight);
        return Array.from(element.querySelectorAll("p"))
            .filter((p) => (p.textContent ?? "").trim() !== "")
            .map((p) => {
                const range = p.ownerDocument.createRange();
                range.selectNodeContents(p);
                // Each line's text gives at least one rectangle; lines differ in their tops.
                const tops = new Set(
                    Array.from(range.getClientRects())
                        .filter((r) => r.width > 0)
                        .map((r) => Math.round(r.top)),
                );
                return {
                    widthShare: p.getBoundingClientRect().width / contentWidth,
                    lines: tops.size,
                    characters: (p.textContent ?? "").trim().length,
                };
            });
    });
}
