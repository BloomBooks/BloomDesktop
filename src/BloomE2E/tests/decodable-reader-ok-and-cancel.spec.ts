// What the Decodable Reader setup dialog writes when you press OK, and what it leaves alone when
// you press Cancel.
//
// This is the part of the dialog where a mistake costs a user their work rather than merely
// looking wrong, and it is all new code. The dialog's pure helpers are unit-tested; what these
// tests add is the whole round trip — dialog, across the toolbox/workspace frame boundary, into
// the collection's settings file, and back out again on reopen. (BL-16607)
//
// These tests share one Bloom, so each starts from the settings the one before it saved.

import { expect, test } from "../fixtures/bloomTest";
import {
    acceptReaderSetup,
    addStage,
    cancelReaderSetup,
    getAlphabetLetters,
    getSavedReaderSettings,
    getStageCount,
    getStageSightWords,
    getTypedSampleWords,
    makeDecodableBookWithKnownStages,
    openDecodableStagesSetup,
    openReaderSetupTab,
    setAlphabetLetters,
    setStageSightWords,
    setTypedSampleWords,
} from "../helpers/readerSetup";

test.use({
    collectionSpec: { name: "reader-ok-and-cancel", languages: ["en"] },
});

test("builds a book with the Decodable Reader tool turned on, and known stages", async ({
    page,
}) => {
    await makeDecodableBookWithKnownStages(page);
});

// Typing words one per line is the natural thing to do, and it used to be saved verbatim: the
// stored list is later split on spaces, so "cat\nsat" became the single nonsense word "cat\nsat"
// and stopped counting as decodable. Newlines must become separators on the way to disk.
test("sample words typed one per line are saved as separate words", async ({
    page,
}) => {
    await openDecodableStagesSetup(page);

    await openReaderSetupTab(page, "sampleWords");
    await setTypedSampleWords(page, "zebra\nquokka\nzebra");

    await acceptReaderSetup(page);

    const saved = await getSavedReaderSettings(page);
    const words = saved.moreWords.split(" ").filter((w) => w);
    // Separate words, and the repeat dropped, as the legacy dialog did.
    expect(words).toEqual(["zebra", "quokka"]);
    expect(saved.moreWords).not.toContain("\n");

    // And the dialog shows them back as words rather than as one run-together string.
    await openDecodableStagesSetup(page);
    await openReaderSetupTab(page, "sampleWords");
    expect(
        (await getTypedSampleWords(page)).split(" ").filter((w) => w),
    ).toEqual(["zebra", "quokka"]);

    // Leave the dialog shut: it is modal, and a test that leaves it up blocks the next one.
    await cancelReaderSetup(page);
});

// The dialog always offers a stage to type into, so it is easy to leave an empty one behind. The
// legacy dialog dropped those on save and renumbered the rest; that rule was deliberately
// restored, and it only shows up in the file that gets written.
test("a stage left empty is dropped on save and the rest renumbered", async ({
    page,
}) => {
    await openDecodableStagesSetup(page);

    const before = await getStageCount(page);
    // sanity check: the collection arrives with stages to renumber around
    expect(before).toBeGreaterThan(0);

    expect(await addStage(page)).toBe(before + 1);
    // deliberately type nothing into it

    await acceptReaderSetup(page);

    const saved = await getSavedReaderSettings(page);
    expect(saved.stages).toHaveLength(before);
    // Renumbered with no gap where the dropped stage was.
    expect(saved.stages.map((stage) => stage.name)).toEqual(
        saved.stages.map((_, index) => (index + 1).toString()),
    );
});

// Cancel has to mean cancel: the dialog edits a copy of the settings, and nothing about that copy
// may reach disk unless OK is pressed.
test("Cancel leaves the saved settings untouched", async ({ page }) => {
    await openDecodableStagesSetup(page);
    const original = await getSavedReaderSettings(page);

    // Change something on every tab, then abandon it all.
    await openReaderSetupTab(page, "letters");
    await setAlphabetLetters(page, "q w x");
    await openReaderSetupTab(page, "sampleWords");
    await setTypedSampleWords(page, "discarded words");
    await openReaderSetupTab(page, "stages");
    await setStageSightWords(page, "discarded sight words");

    await cancelReaderSetup(page);

    const after = await getSavedReaderSettings(page);
    expect(after.letters).toBe(original.letters);
    expect(after.moreWords).toBe(original.moreWords);
    expect(after.stages).toHaveLength(original.stages.length);
    expect(after.stages[0].sightWords).toBe(original.stages[0].sightWords);

    // And reopening shows the original values, not the abandoned edits.
    await openDecodableStagesSetup(page);
    await openReaderSetupTab(page, "letters");
    expect(await getAlphabetLetters(page)).toBe(original.letters);
    await openReaderSetupTab(page, "stages");
    expect(await getStageSightWords(page)).toBe(original.stages[0].sightWords);
});
