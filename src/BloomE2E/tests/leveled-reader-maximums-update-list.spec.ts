// Ticking or unticking a maximum in the Leveled Reader's "Set Up Levels" dialog changes the level
// list down the left of the Reader Levels tab at once, before OK. Automates the manual test
// "Maximums Update Table" (Test Case ID 467): "Check/unchecking various maximums should update the
// table at left, immediately." Its prior issue, BL-9002, was that the list kept showing a maximum
// that had been unticked.
//
// The collection has two levels, and the test works on the second, which it selects in the list,
// so a change that lands on whichever row comes first would show. Half of that level's maximums
// start on and half off. For each one that starts on, the test unticks it (its number stays in its
// box) and then ticks it again; for each one that starts off, it ticks it and types a number, then
// unticks it. After every step it reads the whole list once, with no waiting, and expects the
// changed maximum to show its new state, every other maximum of the level to be as it was, and
// the first level's row not to change. While the dialog is still open, Bloom's saved settings
// must not have changed, so the list is showing the dialog's own changes, not a save.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    changeSavedReaderSettings,
    closeLeveledReaderSetup,
    enableLeveledReaderTool,
    getLevelListMaximums,
    getSavedReaderSettings,
    getShownLevelMaximums,
    type IReaderLevel,
    LEVEL_MAXIMUMS,
    type LevelMaximum,
    openLeveledReaderLevels,
    retickLevelMaximum,
    selectLevelInList,
    setLevelMaximum,
} from "../helpers/readerSetup";

test.use({
    collectionSpec: {
        name: "leveled-reader-maximums-update-list",
        languages: ["en"],
    },
});

/** Which field of a saved level holds each maximum. */
const SAVED_FIELD: Record<LevelMaximum, keyof IReaderLevel> = {
    "glyphs-per-word": "maxGlyphsPerWord",
    "average-glyphs-per-word": "maxAverageGlyphsPerWord",
    "words-per-sentence": "maxWordsPerSentence",
    "average-words-per-sentence": "maxAverageWordsPerSentence",
    "words-per-page": "maxWordsPerPage",
    "average-words-per-page": "maxAverageWordsPerPage",
    "words-per-book": "maxWordsPerBook",
    "unique-words-per-book": "maxUniqueWordsPerBook",
    "sentences-per-page": "maxSentencesPerPage",
    "average-sentences-per-page": "maxAverageSentencesPerPage",
};

/** The first level, which the test never selects. Every maximum is on, so any change shows. */
const FIRST_LEVEL: IReaderLevel = {
    name: "1",
    thingsToRemember: [],
    maxGlyphsPerWord: 31,
    maxAverageGlyphsPerWord: 32,
    maxWordsPerSentence: 33,
    maxAverageWordsPerSentence: 34,
    maxWordsPerPage: 35,
    maxAverageWordsPerPage: 36,
    maxWordsPerBook: 37,
    maxUniqueWordsPerBook: 38,
    maxSentencesPerPage: 39,
    maxAverageSentencesPerPage: 40,
};

/** The level the test changes. A maximum of 0 starts off. */
const SECOND_LEVEL: IReaderLevel = {
    name: "2",
    thingsToRemember: [],
    maxGlyphsPerWord: 7,
    maxAverageGlyphsPerWord: 0,
    maxWordsPerSentence: 0,
    maxAverageWordsPerSentence: 9,
    maxWordsPerPage: 21,
    maxAverageWordsPerPage: 0,
    maxWordsPerBook: 0,
    maxUniqueWordsPerBook: 23,
    maxSentencesPerPage: 4,
    maxAverageSentencesPerPage: 0,
};

/** The numbers the test types into the second level's maximums that start off. */
const TYPED: Partial<Record<LevelMaximum, number>> = {
    "average-glyphs-per-word": 5,
    "words-per-sentence": 12,
    "average-words-per-page": 15,
    "words-per-book": 180,
    "average-sentences-per-page": 3,
};

/** A level's maximums as the level list shows them: the number, or "" for none. */
function listed(level: IReaderLevel): Record<LevelMaximum, string> {
    const shown = {} as Record<LevelMaximum, string>;
    for (const maximum of LEVEL_MAXIMUMS) {
        const value = level[SAVED_FIELD[maximum]] as number;
        shown[maximum] = value ? value.toString() : "";
    }
    return shown;
}

test("ticking and unticking a level's maximums updates the level list at once (Test Case ID 467)", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    await enableLeveledReaderTool(page);
    // A new collection may arrive with levels copied from this machine's app-data folder, so the
    // test states the levels it works with.
    await changeSavedReaderSettings(page, (settings) => {
        settings.levels = [{ ...FIRST_LEVEL }, { ...SECOND_LEVEL }];
    });
    const savedBefore = (await getSavedReaderSettings(page)).levels;

    await openLeveledReaderLevels(page);
    await selectLevelInList(page, 1);

    // Sanity checks: the list shows both levels as saved, and the check boxes show the second
    // level, so each step below starts from a known state.
    const firstLevelListed = listed(FIRST_LEVEL);
    expect(
        await getLevelListMaximums(page, 0),
        "Before any change, the list should show level 1 as saved.",
    ).toEqual(firstLevelListed);
    const expected = listed(SECOND_LEVEL);
    expect(
        await getLevelListMaximums(page, 1),
        "Before any change, the list should show level 2 as saved.",
    ).toEqual(expected);
    const shown = await getShownLevelMaximums(page);
    for (const maximum of LEVEL_MAXIMUMS) {
        expect(
            shown[maximum].checked,
            `With level 2 selected, "${maximum}" should be ${expected[maximum] ? "ticked" : "unticked"}.`,
        ).toBe(expected[maximum] !== "");
    }

    /**
     * Read the list once, without waiting: the dialog changes it in the same event that changes
     * the check box or the text box, so "at once" means it has already changed when the step
     * returns.
     */
    async function expectListAfter(step: string): Promise<void> {
        expect(
            await getLevelListMaximums(page, 1),
            `After ${step}, the list's row for level 2 did not show it.`,
        ).toEqual(expected);
        expect(
            await getLevelListMaximums(page, 0),
            `After ${step}, the list's row for level 1 changed, though level 1 is not selected.`,
        ).toEqual(firstLevelListed);
    }

    for (const maximum of LEVEL_MAXIMUMS) {
        const startingValue = expected[maximum];
        if (startingValue) {
            await setLevelMaximum(page, maximum, null);
            expected[maximum] = "";
            await expectListAfter(`unticking "${maximum}"`);

            await retickLevelMaximum(page, maximum);
            expected[maximum] = startingValue;
            await expectListAfter(
                `ticking "${maximum}" again, with ${startingValue} still in its box`,
            );
        } else {
            const typed = TYPED[maximum];
            if (typed === undefined) {
                throw new Error(
                    `The test gives no number to type for "${maximum}".`,
                );
            }
            await setLevelMaximum(page, maximum, typed);
            expected[maximum] = typed.toString();
            await expectListAfter(`ticking "${maximum}" and typing ${typed}`);

            await setLevelMaximum(page, maximum, null);
            expected[maximum] = "";
            await expectListAfter(`unticking "${maximum}"`);
        }
    }

    // The list changed while nothing was saved: it shows the dialog's own changes.
    expect(
        (await getSavedReaderSettings(page)).levels,
        "Bloom saved the levels while the setup dialog was still open.",
    ).toEqual(savedBefore);

    await closeLeveledReaderSetup(page);
});
