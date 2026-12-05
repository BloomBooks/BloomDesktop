// The language's "Font size when displayed in tools" (Collection Settings > Languages > More)
// sizes the language's letters and words in the Decodable Reader's Set Up Stages dialog, as it
// does in the tool's own panel, so that a script that needs a larger size is legible there too.
// On Auto, the dialog keeps its own sizes. (BL-17243)

import { expect, test } from "../fixtures/bloomTest";
import type { Locator, Page } from "@playwright/test";
import { selectBook } from "../helpers/collection";
import { restartWithCollectionSettings } from "../helpers/collectionSettings";
import {
    cancelReaderSetup,
    expandDecodableReaderTool,
    makeDecodableBookWithKnownStages,
    openDecodableStagesSetup,
    openReaderSetupTab,
    selectStage,
} from "../helpers/readerSetup";
import { toolboxFrame } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

const kToolFontSize = 26;

test.use({
    collectionSpec: {
        name: "reader-setup-tool-font-size",
        languages: ["en"],
        toolFontSizes: [kToolFontSize],
    },
});

/** An element's font size, in CSS px, as the browser lays it out. */
async function fontSizeOf(element: Locator): Promise<number> {
    return element.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
}

interface IDialogSizes {
    letterButton: number;
    /** Whether the letter's button is big enough to show the whole letter. */
    letterFitsItsButton: boolean;
    /** Whether every letter button shows whole, not cut off at the edge of the grid. */
    letterGridFits: boolean;
    sightWordsBox: number;
    stageListLetters: number;
    lettersBox: number;
    sampleWordsBox: number;
}

/** The size of the language's text in each part of the Set Up Stages dialog. */
async function readDialogSizes(page: Page): Promise<IDialogSizes> {
    await openDecodableStagesSetup(page);
    await selectStage(page, 0);
    // "a" is a letter of the first known stage, so its button is in the grid.
    const letterButton = page.locator('[data-testid="reader-setup-letter-a"]');
    const sizes = {
        letterButton: await fontSizeOf(letterButton),
        letterFitsItsButton: await letterButton.evaluate((button) => {
            const letter = document.createRange();
            letter.selectNodeContents(button);
            const shown = letter.getBoundingClientRect();
            const box = button.getBoundingClientRect();
            return shown.width <= box.width && shown.height <= box.height;
        }),
        letterGridFits: await letterButton.evaluate((button) => {
            // A grid too wide for its column runs under the matching words panel beside it,
            // or is cut off, so check that a click near each button's far edge reaches that
            // button. Only the first row: lower rows may be scrolled out of view.
            const top = button.getBoundingClientRect().top;
            return Array.from(button.parentElement!.children)
                .filter(
                    (other) =>
                        Math.abs(other.getBoundingClientRect().top - top) < 1,
                )
                .every((other) => {
                    const box = other.getBoundingClientRect();
                    const leftEdge = document.elementFromPoint(
                        box.left + 3,
                        box.top + box.height / 2,
                    );
                    const rightEdge = document.elementFromPoint(
                        box.right - 3,
                        box.top + box.height / 2,
                    );
                    return (
                        !!leftEdge &&
                        !!rightEdge &&
                        other.contains(leftEdge) &&
                        other.contains(rightEdge)
                    );
                });
        }),
        sightWordsBox: await fontSizeOf(
            page.locator('[data-testid="reader-setup-sight-words-box"]'),
        ),
        // The second column of a stage's row is its letters.
        stageListLetters: await fontSizeOf(
            page
                .locator('[data-testid="reader-setup-phase-row"]')
                .first()
                .locator(":scope > span")
                .nth(1),
        ),
        lettersBox: 0,
        sampleWordsBox: 0,
    };
    await openReaderSetupTab(page, "letters");
    sizes.lettersBox = await fontSizeOf(
        page.locator('[data-testid="reader-setup-letters-box"]'),
    );
    await openReaderSetupTab(page, "sampleWords");
    sizes.sampleWordsBox = await fontSizeOf(
        page.locator('[data-testid="reader-setup-sample-words-box"]'),
    );
    await cancelReaderSetup(page);
    return sizes;
}

/** The size of the letters that the tool's panel shows for the current stage. */
async function readToolPanelLetterSize(page: Page): Promise<number> {
    await expandDecodableReaderTool(page);
    const letter = toolboxFrame(page)
        .locator(".lang1InATool")
        .filter({ visible: true })
        .first();
    await expect(
        letter,
        "The Decodable Reader tool shows no letters of the stage.",
    ).toBeVisible({ timeout: 30000 });
    return fontSizeOf(letter);
}

test("the dialog shows the language's letters and words at its tool font size, and its own sizes on Auto", async ({
    page,
    bloomApp,
}) => {
    const bookFolder = await makeDecodableBookWithKnownStages(page);

    const pxForToolSize = (kToolFontSize * 4) / 3;
    // sanity check: the setting reached Bloom, as the tool's panel shows
    expect(await readToolPanelLetterSize(page)).toBeCloseTo(pxForToolSize, 1);

    const sized = await readDialogSizes(page);
    expect(sized).toEqual({
        letterButton: expect.closeTo(pxForToolSize, 1),
        letterFitsItsButton: true,
        letterGridFits: true,
        sightWordsBox: expect.closeTo(pxForToolSize, 1),
        stageListLetters: expect.closeTo(pxForToolSize, 1),
        lettersBox: expect.closeTo(pxForToolSize, 1),
        sampleWordsBox: expect.closeTo(pxForToolSize, 1),
    });

    // Back to Auto: the tool's panel goes back to 10pt, and the dialog to its own sizes.
    const autoPage = await restartWithCollectionSettings(bloomApp, {
        languages: ["en"],
    });
    await selectBook(autoPage, bookFolder);
    await switchTab(autoPage, "edit");
    expect(await readToolPanelLetterSize(autoPage)).toBeCloseTo(
        (10 * 4) / 3,
        1,
    );
    const auto = await readDialogSizes(autoPage);
    expect(auto).toEqual({
        letterButton: expect.closeTo((14 * 4) / 3, 1),
        letterFitsItsButton: true,
        // On Auto the grid keeps its seven columns, which a narrow window hides part of
        // (BL-17343); that is not what this test is about.
        letterGridFits: expect.any(Boolean),
        sightWordsBox: expect.closeTo((10 * 4) / 3, 1),
        stageListLetters: expect.closeTo((11 * 4) / 3, 1),
        lettersBox: expect.closeTo((10 * 4) / 3, 1),
        sampleWordsBox: expect.closeTo((10 * 4) / 3, 1),
    });
});
