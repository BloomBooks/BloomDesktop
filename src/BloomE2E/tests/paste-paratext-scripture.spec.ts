// Scripture copied from Paratext's Unformatted view arrives as plain text with standard format
// verse markers ("\v 1"). When it is pasted into a text box, Bloom turns each marker into the
// verse number as a superscript (convertStandardFormatVerseMarkersToSuperscript in
// BloomField.ts), pastes the text once, makes each copied line a paragraph, and leaves the
// superscripts as ordinary ones that the selection toolbar's superscript button can take off.
// Automates the manual test "Paste Paratext Scripture" (Test Case ID 378).

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
} from "../helpers/bookMaking";
import { getStatusOfFocusedEditor } from "../helpers/ckeditorStartup";
import { copyToClipboard, pasteFromClipboard } from "../helpers/clipboard";
import { moveCaretToEnd, pressKey } from "../helpers/keys";
import {
    selectTextIn,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-paratext-scripture", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";

/** One line of Scripture with two verses, as Paratext's Unformatted view copies it. */
const ONE_LINE =
    "\\v 1 In the beginning God created the heavens and the earth. \\v 2 The earth was formless and empty.";
/** The same line as the box should show it, the verse numbers in place of the markers. */
const ONE_LINE_SHOWN =
    "1 In the beginning God created the heavens and the earth. 2 The earth was formless and empty.";
/** Two lines, as copied from two paragraphs of a Paratext project. */
const TWO_LINES = [
    "\\v 3 God said, Let there be light, and there was light.",
    "\\v 4 God saw the light, and saw that it was good.",
];
const TWO_LINES_SHOWN = [
    "3 God said, Let there be light, and there was light.",
    "4 God saw the light, and saw that it was good.",
];

/** A verse as a copy that offers HTML holds it: the HTML, and the plain text beside it. */
const HTML_COPY =
    '<p class="p"><span class="v">5</span> God called the light Day.</p>';
const HTML_COPY_TEXT = "\\v 5 God called the light Day.";
const HTML_COPY_SHOWN = "5 God called the light Day.";

test("Scripture with verse markers pastes once, with the verse numbers as superscripts [Test Case ID 378]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await step("Make a book with a page of text", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 1);
    });
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);

    const box = await clickInGroup(page, GROUP, L1);
    // A paste that comes before the box's editor has started is handled by nothing and inserts
    // nothing, so wait for the editor first.
    await expect
        .poll(() => getStatusOfFocusedEditor(page), {
            message: "the text box's editor should be ready before the paste",
            timeout: slowed(15000),
        })
        .toBe("ready");
    await step("Paste one line of Scripture as plain text", async () => {
        await copyToClipboard(page, { text: ONE_LINE });
        await pasteFromClipboard(page);
        await expect
            .poll(() => paragraphTexts(box), {
                message:
                    "the line should show once, in one paragraph, with numbers in place of the verse markers",
                timeout: slowed(15000),
            })
            .toEqual([ONE_LINE_SHOWN]);
        expect(
            await superscriptTexts(box),
            "each verse number should be a superscript",
        ).toEqual(["1", "2"]);
    });

    await step(
        "The selection toolbar's superscript button takes a verse number's superscript off",
        async () => {
            await selectTextIn(page, box, "1");
            const on = await toggleSelectionFormatting(page, "superscript");
            expect(on, "the superscript button should now be off").toBe(false);
            expect(
                await superscriptTexts(box),
                "only verse 2's number should still be a superscript",
            ).toEqual(["2"]);
            // The number stays, as ordinary text where it was.
            expect(await paragraphTexts(box)).toEqual([ONE_LINE_SHOWN]);
        },
    );

    await step("Paste two lines of Scripture as plain text", async () => {
        // Start a new paragraph, so that each pasted line should become a paragraph of its own.
        await moveCaretToEnd(box);
        await pressKey(page, "Enter");
        await copyToClipboard(page, { text: TWO_LINES.join("\n") });
        await pasteFromClipboard(page);
        await expect
            .poll(() => paragraphTexts(box), {
                message:
                    "each pasted line should show once, in its own paragraph, in order",
                timeout: slowed(15000),
            })
            .toEqual([ONE_LINE_SHOWN, ...TWO_LINES_SHOWN]);
        expect(await superscriptTexts(box)).toEqual(["2", "3", "4"]);
    });

    await step(
        "A copy that offers both HTML and plain text pastes its text once",
        async () => {
            // Paratext's Ctrl+C offers the copy as HTML as well as plain text, and the paste
            // takes the HTML. Its markup keeps Bloom from finding verse markers, so this checks
            // only that the text arrives once.
            await moveCaretToEnd(box);
            await pressKey(page, "Enter");
            await copyToClipboard(page, {
                text: HTML_COPY_TEXT,
                html: HTML_COPY,
            });
            await pasteFromClipboard(page);
            await expect
                .poll(() => paragraphTexts(box), {
                    message:
                        "the copied verse should show once, in a paragraph of its own",
                    timeout: slowed(15000),
                })
                .toEqual([ONE_LINE_SHOWN, ...TWO_LINES_SHOWN, HTML_COPY_SHOWN]);
        },
    );

    await step(
        "The verse numbers are still superscripts once the page is saved and shown again",
        async () => {
            await reloadPageBeingEdited(page);
            const shownAgain = await clickInGroup(page, GROUP, L1);
            expect(await paragraphTexts(shownAgain)).toEqual([
                ONE_LINE_SHOWN,
                ...TWO_LINES_SHOWN,
                HTML_COPY_SHOWN,
            ]);
            expect(await superscriptTexts(shownAgain)).toEqual(["2", "3", "4"]);
        },
    );
});

/**
 * The text of each paragraph of the box, in order, as it shows on screen. The editor may end a
 * paragraph with a filler line break, which adds one newline at its end. Text that lies outside
 * every paragraph (a stray copy of a paste, say) comes last, marked as such, so that comparing
 * the result with the paragraphs expected also catches it.
 */
async function paragraphTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) => {
        const texts = Array.from(element.querySelectorAll("p")).map((p) =>
            p.innerText.replace(/\n$/, ""),
        );
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let outside = "";
        for (let node = walker.nextNode(); node; node = walker.nextNode())
            if (!node.parentElement?.closest("p"))
                outside += node.textContent ?? "";
        if (outside.trim())
            texts.push(`(outside any paragraph) ${outside.trim()}`);
        return texts;
    });
}

/** The text of each superscript in the box, in order. */
async function superscriptTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) =>
        Array.from(element.querySelectorAll("sup")).map(
            (sup) => sup.textContent ?? "",
        ),
    );
}
