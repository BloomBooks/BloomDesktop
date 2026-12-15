// When choosing a Publish tool makes Bloom bring every page of a book up to date (the page layout
// update, BookProcessor.UpdatePageLayoutIfNeededThen, behind its "Update Book" progress dialog), and
// when it does not.
//
// A book that an older Bloom saved records no pageLayoutUpdateLevel, so it needs the update, and
// the Edit tab showing it one page at a time leaves the update for the next Publish tool, which runs
// it before it opens. A change of page size or of the book's theme in the Edit tab also leaves the
// book needing the update, but the Edit tab runs that update at once (PageLayoutUpdateTrigger), so a
// Publish tool chosen afterwards opens without it. A book that is up to date, such as a new book
// made from one of Bloom's templates or Sample Shells, opens a Publish tool without it. Each test
// counts the times the progress dialog appears, however briefly it shows, and reads the level from
// the saved book.
//
// Not checked here: the manual case's last step, what Bloom shows when the update fails. A test
// cannot make the update fail without a hook in Bloom for that.

import { expect, test } from "../fixtures/bloomTest";
import {
    makeBookFromSourceBook,
    makeBookFromTemplate,
    reopenBookAsIfAnOlderBloomSavedIt,
} from "../helpers/bookMaking";
import { setBookAppearance } from "../helpers/bookSettings";
import {
    getUpdateBookProgressCount,
    isUpdateBookProgressShowing,
    readPageLayoutUpdateLevel,
    startCountingUpdateBookProgress,
    waitForPageLayoutUpdateRecorded,
} from "../helpers/pageLayoutUpdate";
import { setPageSize } from "../helpers/pageSize";
import {
    openPublishDestinationScreen,
    type PublishDestination,
} from "../helpers/publish";
import type { Page } from "@playwright/test";

test.use({
    collectionSpec: { name: "publish-page-layout-update", languages: ["en"] },
});

/**
 * Choose a Publish tool, wait until Publish shows it, and return how many times the Update Book
 * progress dialog appeared on the way.
 */
async function choosePublishToolCountingUpdates(
    page: Page,
    destination: PublishDestination,
): Promise<number> {
    await startCountingUpdateBookProgress(page);
    await openPublishDestinationScreen(page, destination);
    return getUpdateBookProgressCount(page);
}

/**
 * Check, at the moment a Publish tool has just opened, that the page layout update had already
 * finished: its progress dialog has closed, and the saved book records the update. Bloom saves the
 * book at the end of the update, before the dialog closes, and opens the tool only once the dialog
 * has closed, so neither of these needs a wait. (The dialog may still be fading out; see
 * isUpdateBookProgressShowing.)
 */
async function expectUpdateFinishedBeforeToolOpened(
    page: Page,
    bookFolder: string,
): Promise<void> {
    expect(
        await isUpdateBookProgressShowing(page),
        "The Publish tool opened while the Update Book dialog was still showing.",
    ).toBe(false);
    expect(
        Number(readPageLayoutUpdateLevel(bookFolder)),
        "The Publish tool opened before the saved book recorded that its pages were brought up to date.",
    ).toBeGreaterThan(0);
}

test("a book that an older Bloom saved makes PDF & Print update it first, and Web then does not [Test Case ID 834]", async ({
    page: firstPage,
    bloomApp,
}) => {
    const bookFolder = await makeBookFromTemplate(firstPage, "Basic Book");
    const page = await reopenBookAsIfAnOlderBloomSavedIt(
        firstPage,
        bloomApp,
        bookFolder,
    );

    expect(
        await choosePublishToolCountingUpdates(page, "PDF & Print"),
        "PDF & Print should have brought the book's pages up to date, behind the Update Book dialog, before it opened.",
    ).toBeGreaterThan(0);
    await expectUpdateFinishedBeforeToolOpened(page, bookFolder);

    expect(
        await choosePublishToolCountingUpdates(page, "Web"),
        "Web should open without updating pages that PDF & Print has just brought up to date.",
    ).toBe(0);
});

for (const change of [
    {
        name: "page size",
        make: (page: Page) => setPageSize(page, "A5Landscape"),
    },
    {
        name: "theme",
        make: (page: Page) =>
            setBookAppearance(page, { cssThemeName: "rounded-border-ebook" }),
    },
]) {
    test(`a ${change.name} change is brought up to date in the Edit tab, so PDF & Print then opens without an update [Test Case ID 834]`, async ({
        page,
    }) => {
        const bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await startCountingUpdateBookProgress(page);
        await change.make(page);
        await waitForPageLayoutUpdateRecorded(bookFolder);
        expect(
            await getUpdateBookProgressCount(page),
            `The Edit tab should have brought the book's pages up to date, behind the Update Book dialog, after the ${change.name} change.`,
        ).toBeGreaterThan(0);

        expect(
            await choosePublishToolCountingUpdates(page, "PDF & Print"),
            `PDF & Print should open without updating pages that the Edit tab brought up to date after the ${change.name} change.`,
        ).toBe(0);
    });
}

for (const source of [
    { collection: "Templates", book: "Basic Book" },
    { collection: "Sample Shells", book: "The Moon and the Cap" },
]) {
    test(`a new book from ${source.book} opens PDF & Print without an update [Test Case ID 834]`, async ({
        page,
    }) => {
        const bookFolder = await makeBookFromSourceBook(
            page,
            source.collection,
            source.book,
        );
        expect(
            Number(readPageLayoutUpdateLevel(bookFolder)),
            `A new book made from ${source.book} should record that its pages are up to date.`,
        ).toBeGreaterThan(0);

        expect(
            await choosePublishToolCountingUpdates(page, "PDF & Print"),
            `A new book made from ${source.book} should open PDF & Print without the Update Book dialog.`,
        ).toBe(0);
    });
}
