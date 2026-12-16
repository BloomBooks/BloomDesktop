// Character formatting in a text box of several paragraphs [Test Case ID 364]: bold, italic,
// underline, superscript and text color put on words with the selection toolbar's buttons and with
// Ctrl+B, Ctrl+I and Ctrl+U, singly and in layers; all of it taken off with Ctrl+A then Ctrl+Space,
// and put back with the top bar's Undo button; then the formatting of part of the text taken off
// with the toolbar's Remove Formatting button, and put back with Ctrl+Z.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { pressKey, typeWithKeys } from "../helpers/keys";
import {
    chooseSelectionTextColor,
    clickRemoveFormattingButton,
    getTextRunFormatting,
    isTextRunSuperscript,
    selectTextIn,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import { clickUndoButton } from "../helpers/undo";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "text-formatting-shortcuts", languages: ["en"] },
});

// The page's one text box, in English. It is under the picture, away from the top of the page
// frame: at the top, the controls above the page cover the selection toolbar at the nightly's
// window size (BL-17442).
const TEXT_BOX = ".bloom-translationGroup";

/** Two paragraphs in which every word used below occurs once, so that a word names one place. */
const PARAGRAPHS = [
    "The quick brown fox jumps over the lazy dog.",
    "Pack my box with five dozen liquor jugs.",
];

/** A color of Bloom's text palette (TextColorPalette in bloomPalette.ts). */
const RED = "#ff1616";

/** How a word is drawn. `color` is undefined where the word has the box's own color. */
interface IWordFormatting {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    superscript: boolean;
    color?: string;
}

const PLAIN: IWordFormatting = {
    bold: false,
    italic: false,
    underline: false,
    superscript: false,
};

/**
 * Each formatted word, how it gets its formatting, and how it is drawn afterwards. Between them the
 * words use every toolbar button and every shortcut, alone and in layers, in both paragraphs.
 */
const FORMATTED_WORDS: {
    word: string;
    apply: (page: Page) => Promise<void>;
    expected: IWordFormatting;
}[] = [
    {
        word: "quick",
        apply: (page) => toggleOn(page, "bold"),
        expected: { ...PLAIN, bold: true },
    },
    {
        word: "brown",
        apply: (page) => pressKey(page, "Control+i"),
        expected: { ...PLAIN, italic: true },
    },
    {
        word: "fox",
        apply: (page) => toggleOn(page, "underline"),
        expected: { ...PLAIN, underline: true },
    },
    {
        word: "jumps",
        apply: (page) => toggleOn(page, "superscript"),
        expected: { ...PLAIN, superscript: true },
    },
    {
        word: "lazy",
        apply: (page) => chooseSelectionTextColor(page, RED),
        expected: { ...PLAIN, color: RED },
    },
    {
        word: "Pack",
        apply: async (page) => {
            await pressKey(page, "Control+b");
            await toggleOn(page, "underline");
        },
        expected: { ...PLAIN, bold: true, underline: true },
    },
    {
        word: "dozen",
        apply: async (page) => {
            await toggleOn(page, "italic");
            await pressKey(page, "Control+b");
            await pressKey(page, "Control+u");
        },
        expected: { ...PLAIN, bold: true, italic: true, underline: true },
    },
    {
        word: "liquor",
        apply: async (page) => {
            await chooseSelectionTextColor(page, RED);
            await toggleOn(page, "superscript");
        },
        expected: { ...PLAIN, superscript: true, color: RED },
    },
];

/** Words that are never formatted, one in each paragraph. */
const PLAIN_WORDS = ["over", "with"];

test("Ctrl+B/I/U and the toolbar format words; Ctrl+Space and Remove Formatting clear it; Undo and Ctrl+Z restore it [Test Case ID 364]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);

    // Setup: several paragraphs of text in a text box.
    const box = await clickInGroup(page, TEXT_BOX, "en");
    await typeWithKeys(page, PARAGRAPHS[0]);
    await pressKey(page, "Enter");
    await typeWithKeys(page, PARAGRAPHS[1]);
    await expectParagraphs(box);
    const boxColor = (await getTextRunFormatting(box, PLAIN_WORDS[0])).color;
    for (const { word } of FORMATTED_WORDS)
        expect(
            await formattingOf(box, word, boxColor),
            `"${word}" was not plain before the test formatted it.`,
        ).toEqual(PLAIN);

    // Format each word with the toolbar's buttons and the shortcuts.
    for (const { word, apply, expected } of FORMATTED_WORDS) {
        await selectTextIn(page, box, word);
        await apply(page);
        await expectFormatting(box, word, expected, boxColor, "formatting it");
    }

    // Verify that each run of text has the expected combination of properties.
    await expectAllFormattingInPlace(box, boxColor, "formatting the words");
    await expectParagraphs(box);

    // Ctrl+A, Ctrl+Space: all character formatting is removed.
    await box.click();
    await pressKey(page, "Control+a");
    await expect
        .poll(() => selectedText(page), {
            message: "Ctrl+A did not select the whole text of the box.",
            timeout: slowed(15000),
        })
        .toBe(PARAGRAPHS.join(""));
    await pressKey(page, "Control+Space");
    for (const { word } of FORMATTED_WORDS)
        await expectFormatting(box, word, PLAIN, boxColor, "Ctrl+Space");
    await expectParagraphs(box);

    // The Undo button: all character formatting is restored.
    await clickUndoButton(page);
    await expectAllFormattingInPlace(box, boxColor, "the Undo button");
    await expectParagraphs(box);

    // Select a portion of the text, two words formatted differently, and click Remove Formatting:
    // their formatting is removed, and nobody else's.
    await selectTextIn(page, box, "brown fox");
    await clickRemoveFormattingButton(page);
    await expectFormatting(box, "brown", PLAIN, boxColor, "Remove Formatting");
    await expectFormatting(box, "fox", PLAIN, boxColor, "Remove Formatting");
    for (const { word, expected } of FORMATTED_WORDS.filter(
        (f) => f.word !== "brown" && f.word !== "fox",
    ))
        await expectFormatting(
            box,
            word,
            expected,
            boxColor,
            "Remove Formatting on other words",
        );
    await expectParagraphs(box);

    // Ctrl+Z: all character formatting is restored.
    await pressKey(page, "Control+z");
    await expectAllFormattingInPlace(box, boxColor, "Ctrl+Z");
    await expectParagraphs(box);
});

/**
 * Click a selection toolbar button that should turn its formatting on for the selected word, and
 * fail if it turned it off instead.
 */
async function toggleOn(
    page: Page,
    button: "bold" | "italic" | "underline" | "superscript",
): Promise<void> {
    expect(
        await toggleSelectionFormatting(page, button),
        `The ${button} button turned ${button} off rather than on.`,
    ).toBe(true);
}

/** How `word` is drawn in the box, with `color` left out where it is the box's own color. */
async function formattingOf(
    box: Locator,
    word: string,
    boxColor: string,
): Promise<IWordFormatting> {
    const { bold, italic, underline, color } = await getTextRunFormatting(
        box,
        word,
    );
    const formatting: IWordFormatting = {
        bold,
        italic,
        underline,
        superscript: await isTextRunSuperscript(box, word),
    };
    if (color !== boxColor) formatting.color = color;
    return formatting;
}

async function expectFormatting(
    box: Locator,
    word: string,
    expected: IWordFormatting,
    boxColor: string,
    after: string,
): Promise<void> {
    await expect
        .poll(() => formattingOf(box, word, boxColor), {
            message: `After ${after}, "${word}" is not drawn as expected.`,
            timeout: slowed(15000),
        })
        .toEqual(expected);
}

/** Every formatted word has its formatting, and the words never formatted are plain. */
async function expectAllFormattingInPlace(
    box: Locator,
    boxColor: string,
    after: string,
): Promise<void> {
    for (const { word, expected } of FORMATTED_WORDS)
        await expectFormatting(box, word, expected, boxColor, after);
    for (const word of PLAIN_WORDS)
        await expectFormatting(box, word, PLAIN, boxColor, after);
}

/** The box holds the two paragraphs, word for word: formatting changed none of the text. */
async function expectParagraphs(box: Locator): Promise<void> {
    await expect(box.locator("p")).toHaveText(PARAGRAPHS);
}

async function selectedText(page: Page): Promise<string> {
    return editablePageFrame(page).evaluate(() =>
        (document.getSelection()?.toString() ?? "").replace(/\s*\n\s*/g, ""),
    );
}
