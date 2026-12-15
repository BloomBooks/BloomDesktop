// Two quick clicks on the Leveled Reader's next arrow move the book up two levels, and both
// stay, with the page left where it is (BL-17486). Bloom records a new level on the book's
// body and writes the book (EditingModel.EnsureLevelAttrCorrect). If it reloaded the page to do
// that, the toolbox would restore the tool from settings that a quick second click's save had
// not reached yet, putting the level back one step, and the next save would store that old
// level over the user's choice.

import { expect, test } from "../fixtures/bloomTest";
import {
    isEditablePageStillMarked,
    markEditablePage,
} from "../helpers/pageThumbnails";
import {
    getReaderPhase,
    getReaderPhaseCount,
    getSavedReaderPhase,
    makeLeveledBookWithTextPage,
    stepper,
    waitForLevelToBeRecordedInTheBook,
    waitForReaderPhaseToBeSaved,
} from "../helpers/readerTools";
import { toolboxFrame } from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "leveled-reader-quick-clicks",
        languages: ["en"],
    },
});

test("two quick clicks on the Leveled Reader's next arrow move the book up two levels, and both stay, without reloading the page (BL-17486)", async ({
    page,
}) => {
    const bookFolder = await makeLeveledBookWithTextPage(page);
    const start = await getReaderPhase(page, "leveledReader");
    const target = start + 2;
    // sanity check: the collection has a level two above the one the book starts on
    expect(
        await getReaderPhaseCount(page, "leveledReader"),
        "The collection needs at least two levels above the book's for this test.",
    ).toBeGreaterThanOrEqual(target);

    await markEditablePage(page);

    const next = toolboxFrame(page).locator(stepper("leveledReader", "-next"));
    await next.click();
    await next.click();
    await waitForReaderPhaseToBeSaved(page, "leveledReader", target);
    await waitForLevelToBeRecordedInTheBook(page, bookFolder);

    expect(
        await isEditablePageStillMarked(page),
        "Bloom reloaded the page after a change of level. The page already shows the level, and the restore after a reload can undo a quick second click.",
    ).toBe(true);
    expect(
        await getReaderPhase(page, "leveledReader"),
        `After two clicks on next from level ${start}, the Leveled Reader should show level ${target}.`,
    ).toBe(target);
    expect(
        await getSavedReaderPhase(bookFolder, "leveledReader"),
        `The book should have saved level ${target}, the level the user clicked to.`,
    ).toBe(target);
});
