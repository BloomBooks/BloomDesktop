// Two quick clicks on the Leveled Reader's next arrow move the book up two levels, and both
// stay (BL-17486). Saving a level makes Bloom save the book and reload the page so that the
// level on the book's body is right (EditingModel.EnsureLevelAttrCorrect). A second click
// while that reload was on its way used to be undone: the restore after the reload read the
// toolbox settings as they stood before the second click's save, put the tool back one level,
// and the next save stored that old level over the user's choice.

import { expect, test } from "../fixtures/bloomTest";
import { holdNextRequest, holdNextResponse } from "../helpers/heldRequest";
import {
    getReaderPhase,
    getReaderPhaseCount,
    getSavedReaderPhase,
    makeLeveledBookWithTextPage,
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

test("two quick clicks on the Leveled Reader's next arrow move the book up two levels, and both stay (BL-17486)", async ({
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

    const next = toolboxFrame(page).locator(
        '[data-testid="leveled-reader-level-next"]',
    );
    // The first click's save makes Bloom reload the page, and the toolbox then asks for the
    // book's toolbox settings again. Holding Bloom's answer puts the second click in the moment
    // when the settings have been read but the page has not had them yet. Holding the page's
    // report that it has loaded keeps Bloom in the middle of that reload, so that, as when a
    // person's quick second click lands there, Bloom stores the second click's level but does
    // not reload the page for it ("Ignoring save then navigate() request while in Navigating
    // state").
    const settings = await holdNextResponse(
        page,
        "**/bloom/api/toolbox/settings*",
    );
    const pageLoaded = await holdNextRequest(
        page,
        "**/bloom/api/editView/pageDomLoaded*",
    );
    try {
        await next.click();
        await settings.answered;
        await next.click();
        await waitForReaderPhaseToBeSaved(page, "leveledReader", target);
    } finally {
        await settings.release();
        await pageLoaded.stop();
    }

    // Let the saves and reloads that the clicks started finish before reading where the level
    // ended up.
    await waitForLevelToBeRecordedInTheBook(page, bookFolder);

    expect(
        await getReaderPhase(page, "leveledReader"),
        `After two clicks on next from level ${start}, the Leveled Reader should show level ${target}.`,
    ).toBe(target);
    expect(
        await getSavedReaderPhase(bookFolder, "leveledReader"),
        `The book should have saved level ${target}, the level the user clicked to.`,
    ).toBe(target);
});
