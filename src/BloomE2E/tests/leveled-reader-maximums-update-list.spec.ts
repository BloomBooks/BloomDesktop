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
// unticks it and ticks it again. After every step it reads the whole list once, with no waiting, and expects the
// changed maximum to show its new state, every other maximum of the level to be as it was, and
// the first level's row not to change. While the dialog is still open, Bloom's saved settings
// must not have changed, so the list is showing the dialog's own changes, not a save.
//
// Each cell is read whole, as it shows: the main maximum ("-" for none) and the one beside it in
// parentheses only when that is set. Every step also reads each maximum's number on its own.
//
// Unticking a maximum shown in parentheses leaves "(-)" in its cell (BL-17238, open). Until that
// is fixed, from such an untick until the maximum is ticked again, the test checks that cell by
// its numbers only and leaves its text out. When BL-17238 is fixed, remove AWAITING_BL_17238's
// uses, so that every cell is read whole again.

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    changeSavedReaderSettings,
    closeLeveledReaderSetup,
    enableLeveledReaderTool,
    getLevelListCellTexts,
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

/** Each cell of the level list: the maximum it leads with, and the one it shows in parentheses. */
const CELLS: [LevelMaximum, LevelMaximum][] = [
    ["glyphs-per-word", "average-glyphs-per-word"],
    ["words-per-sentence", "average-words-per-sentence"],
    ["words-per-page", "average-words-per-page"],
    ["words-per-book", "unique-words-per-book"],
    ["sentences-per-page", "average-sentences-per-page"],
];

/**
 * The text each cell of a level's row should show for these maximums: the main one, or "-" for
 * none, then the other in parentheses only when it is set.
 */
function cellTexts(
    maximums: Record<LevelMaximum, string>,
): Partial<Record<LevelMaximum, string>> {
    const cells: Partial<Record<LevelMaximum, string>> = {};
    for (const [main, beside] of CELLS) {
        cells[main] =
            (maximums[main] || "-") +
            (maximums[beside] ? ` (${maximums[beside]})` : "");
    }
    return cells;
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

    expect(
        await getLevelListCellTexts(page, 1),
        "Before any change, the cells of level 2's row should show its maximums as saved.",
    ).toEqual(cellTexts(expected));

    /**
     * Read the list once, without waiting, each row in one snapshot: the dialog changes it in the
     * same event that changes the check box or the text box, so "at once" means it has already
     * changed when the step returns. Then check that nothing was saved, so the list is showing
     * the dialog's own change, not a save.
     */
    /**
     * The cells of level 2's row, by the maximum each leads with, whose text the test leaves out
     * because a maximum in their parentheses was unticked and BL-17238 leaves "(-)" there.
     */
    const AWAITING_BL_17238 = new Set<LevelMaximum>();

    async function expectListAfter(step: string): Promise<void> {
        const cells = await getLevelListCellTexts(page, 1);
        const wanted = cellTexts(expected);
        for (const main of AWAITING_BL_17238) {
            delete cells[main];
            delete wanted[main];
        }
        expect(
            cells,
            `After ${step}, the cells of level 2's row did not show it.`,
        ).toEqual(wanted);
        expect(
            await getLevelListMaximums(page, 1),
            `After ${step}, the numbers in level 2's row did not show it.`,
        ).toEqual(expected);
        expect(
            await getLevelListCellTexts(page, 0),
            `After ${step}, level 1's row changed, though level 1 is not selected.`,
        ).toEqual(cellTexts(firstLevelListed));
        expect(
            (await getSavedReaderSettings(page)).levels,
            `After ${step}, Bloom had saved the levels while the setup dialog was still open.`,
        ).toEqual(savedBefore);
    }

    /**
     * BL-17238: unticking a maximum shown in parentheses leaves "(-)" in its cell. Until it is
     * ticked again, the cell it is shown in is checked by its numbers only.
     */
    function untickedInParentheses(maximum: LevelMaximum): void {
        const cell = CELLS.find(([, beside]) => beside === maximum);
        if (cell) AWAITING_BL_17238.add(cell[0]);
    }
    function tickedInParentheses(maximum: LevelMaximum): void {
        const cell = CELLS.find(([, beside]) => beside === maximum);
        if (cell) AWAITING_BL_17238.delete(cell[0]);
    }

    for (const maximum of LEVEL_MAXIMUMS) {
        const startingValue = expected[maximum];
        if (startingValue) {
            await setLevelMaximum(page, maximum, null);
            expected[maximum] = "";
            untickedInParentheses(maximum);
            await expectListAfter(`unticking "${maximum}"`);

            await retickLevelMaximum(page, maximum);
            expected[maximum] = startingValue;
            tickedInParentheses(maximum);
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
            tickedInParentheses(maximum);
            await expectListAfter(`ticking "${maximum}" and typing ${typed}`);

            await setLevelMaximum(page, maximum, null);
            expected[maximum] = "";
            untickedInParentheses(maximum);
            await expectListAfter(`unticking "${maximum}"`);

            // Typing updates the list through its own handler, so tick the box once more, with
            // the number still in it, to show that the check box alone brings the number back.
            await retickLevelMaximum(page, maximum);
            expected[maximum] = typed.toString();
            tickedInParentheses(maximum);
            await expectListAfter(
                `ticking "${maximum}" again, with ${typed} still in its box`,
            );
        }
    }

    await closeLeveledReaderSetup(page);
});
