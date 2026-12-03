// Three lines typed into a text box, selected with Ctrl+A, copied with the Copy button in Bloom's
// top bar and pasted with Ctrl+V into a second text box on the same page show there as the same
// three paragraphs, with no empty paragraph between them. Bloom's Copy button once put an empty
// paragraph between each pasted line (BL-14080).
// Automates the manual test "Copy Paste Empty Paragraphs" (Test Case ID 728).
//
// The Copy button is pressed for real: what it puts on the clipboard is what this test measures.
// The Ctrl+V is the paste event that a real Ctrl+V produces from that clipboard
// (pasteFromClipboard in helpers/clipboard.ts), because under --e2e Bloom's Copy button writes to
// Bloom's own clipboard, which a real Ctrl+V cannot read.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { getStatusOfFocusedEditor } from "../helpers/ckeditorStartup";
import { getClipboard, pasteFromClipboard } from "../helpers/clipboard";
import {
    chooseSectionType,
    setChangeLayoutMode,
    splitSection,
} from "../helpers/origami";

test.use({
    collectionSpec: { name: "copy-button-paste-paragraphs", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const L1 = "en";

/** The three sentences that the case types, one to a line. */
const SENTENCES = [
    "God creates the heavens and the earth, which were initially formless and void.",
    "God speaks light into existence, separating it from the darkness and calling them Day and Night.",
    "A dome is created to separate the waters above from the waters below, forming the sky.",
];

test("three lines copied with Bloom's Copy button paste into another text box with no empty paragraphs [Test Case ID 728]", async ({
    page,
    step,
}) => {
    test.setTimeout(300000);
    await step(
        "Make a book with a Just Text page that has two text boxes",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text");
            const [textPage] = await getContentPages(page);
            await goToPage(page, textPage.id);
            await setChangeLayoutMode(page, true);
            // The "+" on the top edge puts a new, empty section above the page's text box.
            await splitSection(page, "top", 0);
            await chooseSectionType(page, "text", 0);
            await setChangeLayoutMode(page, false);
            await expect(
                textBoxes(page),
                "the page should have two text boxes",
            ).toHaveCount(2, { timeout: 30000 });
        },
    );

    let first: Locator | undefined;
    await step("Type the three lines into the first text box", async () => {
        await typeInGroup(page, GROUP, L1, SENTENCES.join("\n"), 0);
        first = textBoxes(page).nth(0);
        expect(
            await paragraphTexts(first),
            "Sanity check: the first text box holds the three lines as three paragraphs",
        ).toEqual(SENTENCES);
    });

    await step(
        "Select all three lines with Ctrl+A and press the Copy button",
        async () => {
            await clickInGroup(page, GROUP, L1, 0);
            await first!.press("Control+a");
            await expect
                .poll(() => selectedText(first!), {
                    message: "Ctrl+A should select all three lines",
                    timeout: 15000,
                })
                .toContain(SENTENCES[2]);
            const label = await getUiString(page, "EditTab.CopyButton", "Copy");
            const copyButton = page.getByRole("button", {
                name: label,
                exact: true,
            });
            await expect(copyButton).toBeEnabled({ timeout: 15000 });
            await copyButton.click();
            // The clipboard holds what the button copied once it holds all three lines.
            await expect
                .poll(async () => (await getClipboard(page)).text ?? "", {
                    message:
                        "the Copy button should put the three lines on the clipboard",
                    timeout: 15000,
                })
                .toContain(SENTENCES[2]);
        },
    );

    await step(
        "Paste with Ctrl+V into the second text box: the same three lines, with no empty paragraph between them",
        async () => {
            const second = await clickInGroup(page, GROUP, L1, 1);
            // A paste that comes before the box's editor has started is handled by nothing, so
            // wait for the editor first.
            await expect
                .poll(() => getStatusOfFocusedEditor(page), {
                    message:
                        "the second text box's editor should be ready before the paste",
                    timeout: 15000,
                })
                .toBe("ready");
            await pasteFromClipboard(page);
            await expect
                .poll(() => nonEmptyParagraphTexts(second), {
                    message:
                        "the three lines should show in the second text box",
                    timeout: 15000,
                })
                .toEqual(SENTENCES);
            // The case's "no space between the three sentences" and "the same format as in the
            // first text box": every paragraph, empty ones included, is as the first box has it.
            expect(
                await paragraphTexts(second),
                "the second text box should hold the three lines as the first does, with no empty paragraph between them",
            ).toEqual(await paragraphTexts(first!));
        },
    );
});

/** The page's text boxes in the collection's language, top to bottom in document order. */
function textBoxes(page: Page): Locator {
    return editablePageFrame(page).locator(
        `${GROUP} .bloom-editable[lang="${L1}"]`,
    );
}

/** The text of each paragraph in the box, the empty ones included. */
function paragraphTexts(box: Locator): Promise<string[]> {
    return box.evaluate((element) =>
        Array.from(element.querySelectorAll("p")).map((p) =>
            (p.textContent ?? "").replace(/\s+/g, " ").trim(),
        ),
    );
}

/** The text of each paragraph in the box, without the empty ones. */
async function nonEmptyParagraphTexts(box: Locator): Promise<string[]> {
    return (await paragraphTexts(box)).filter((t) => t !== "");
}

/** The text that the selection in the box's document holds. */
function selectedText(box: Locator): Promise<string> {
    return box.evaluate(
        (element) => element.ownerDocument.getSelection()?.toString() ?? "",
    );
}
