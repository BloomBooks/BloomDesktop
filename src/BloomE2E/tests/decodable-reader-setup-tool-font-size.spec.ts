// The language's "Font size when displayed in tools" (Collection Settings > Languages > More)
// sizes the language's letters and words in the Decodable Reader's Set Up Stages dialog, as it
// does in the tool's own panel, so that a script that needs a larger size is legible there too.
// On Auto, the dialog keeps its own sizes. (BL-17243)

import { expect, test } from "../fixtures/bloomTest";
import type { Locator, Page } from "@playwright/test";
import { selectBook } from "../helpers/collection";
import { restartWithCollectionSettings } from "../helpers/collectionSettings";
import { cssPxToPt } from "../helpers/cssValues";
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
import { slowed } from "../fixtures/slowMode";

const kToolFontSize = 26;

test.use({
    collectionSpec: {
        name: "reader-setup-tool-font-size",
        languages: ["en"],
        toolFontSizes: [kToolFontSize],
    },
});

/** An element's font size, in points, as the browser lays it out. */
async function fontSizeOf(element: Locator): Promise<number> {
    return cssPxToPt(
        await element.evaluate((e) => getComputedStyle(e).fontSize),
    );
}

/** The size of the language's text, in points, in each part of the Set Up Stages dialog. */
async function readDialogSizes(page: Page) {
    await openDecodableStagesSetup(page);
    await selectStage(page, 0);
    // "a" is a letter of the first known stage, so its button is in the grid.
    const letterButton = page.locator('[data-testid="reader-setup-letter-a"]');
    const letterButtonSize = await fontSizeOf(letterButton);
    // Whether the letter's button is big enough to show the whole letter.
    const letterFitsItsButton = await letterButton.evaluate((button) => {
        const letter = document.createRange();
        letter.selectNodeContents(button);
        const shown = letter.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        return shown.width <= box.width && shown.height <= box.height;
    });
    // Whether every letter button shows whole. A grid too wide for its column runs under the
    // matching words panel beside it, so check that a click near each edge of a button reaches
    // that button. Only the first row: lower rows may be scrolled out of view.
    const letterGridFits = await letterButton.evaluate((button) => {
        const top = button.getBoundingClientRect().top;
        return Array.from(button.parentElement!.children)
            .filter(
                (other) =>
                    Math.abs(other.getBoundingClientRect().top - top) < 1,
            )
            .every((other) => {
                const box = other.getBoundingClientRect();
                const reaches = (x: number) => {
                    const hit = document.elementFromPoint(
                        x,
                        box.top + box.height / 2,
                    );
                    return !!hit && other.contains(hit);
                };
                return reaches(box.left + 3) && reaches(box.right - 3);
            });
    });
    // Larger buttons take more rows: the user must be able to scroll the grid's last letter
    // into view with the mouse wheel and click it.
    await letterButton.hover();
    await page.mouse.wheel(0, 2000);
    await expect
        .poll(
            () =>
                letterButton.evaluate((button) => {
                    const last = button.parentElement!.lastElementChild!;
                    const box = last.getBoundingClientRect();
                    const hit = document.elementFromPoint(
                        box.left + box.width / 2,
                        box.top + box.height / 2,
                    );
                    return !!hit && last.contains(hit);
                }),
            {
                message:
                    "The grid's last letter could not be scrolled into view to click it.",
            },
        )
        .toBe(true);
    const sightWordsBox = await fontSizeOf(
        page.locator('[data-testid="reader-setup-sight-words-box"]'),
    );
    // The second column of a stage's row is its letters.
    const stageListLetters = await fontSizeOf(
        page
            .locator('[data-testid="reader-setup-phase-row"]')
            .first()
            .locator(":scope > span")
            .nth(1),
    );
    await openReaderSetupTab(page, "letters");
    const lettersBox = await fontSizeOf(
        page.locator('[data-testid="reader-setup-letters-box"]'),
    );
    await openReaderSetupTab(page, "sampleWords");
    const sampleWordsBox = await fontSizeOf(
        page.locator('[data-testid="reader-setup-sample-words-box"]'),
    );
    await cancelReaderSetup(page);
    return {
        letterButton: letterButtonSize,
        letterFitsItsButton,
        letterGridFits,
        sightWordsBox,
        stageListLetters,
        lettersBox,
        sampleWordsBox,
    };
}

/** The size, in points, of the letters that the tool's panel shows for the current stage. */
async function readToolPanelLetterSize(page: Page): Promise<number> {
    await expandDecodableReaderTool(page);
    const letter = toolboxFrame(page)
        .locator(".lang1InATool")
        .filter({ visible: true })
        .first();
    await expect(
        letter,
        "The Decodable Reader tool shows no letters of the stage.",
    ).toBeVisible({ timeout: slowed(30000) });
    return fontSizeOf(letter);
}

test("the dialog shows the language's letters and words at its tool font size, and its own sizes on Auto", async ({
    page,
    bloomApp,
}) => {
    const bookFolder = await makeDecodableBookWithKnownStages(page);

    // sanity check: the setting reached Bloom, as the tool's panel shows
    expect(await readToolPanelLetterSize(page)).toBe(kToolFontSize);

    expect(await readDialogSizes(page)).toEqual({
        letterButton: kToolFontSize,
        letterFitsItsButton: true,
        letterGridFits: true,
        sightWordsBox: kToolFontSize,
        stageListLetters: kToolFontSize,
        lettersBox: kToolFontSize,
        sampleWordsBox: kToolFontSize,
    });

    // Back to Auto: the tool's panel goes back to 10pt, and the dialog to its own sizes.
    const autoPage = await restartWithCollectionSettings(bloomApp, {
        languages: ["en"],
    });
    await selectBook(autoPage, bookFolder);
    await switchTab(autoPage, "edit");
    expect(await readToolPanelLetterSize(autoPage)).toBe(10);
    expect(await readDialogSizes(autoPage)).toEqual({
        letterButton: 14,
        letterFitsItsButton: true,
        // On Auto the grid keeps its seven columns, which a narrow window hides part of
        // (BL-17343); that is not what this test is about.
        letterGridFits: expect.any(Boolean),
        sightWordsBox: 10,
        stageListLetters: 11,
        lettersBox: 10,
        sampleWordsBox: 10,
    });
});
