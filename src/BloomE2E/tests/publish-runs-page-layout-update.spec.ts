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
// When the update fails, its progress dialog turns red and stays up with the problem, the chosen
// Publish tool waits until the person closes it, and the book still needs the update, so the next
// Publish tool tries again. A script in one page of the book makes the update fail there
// (makePageLayoutUpdateFailOnPage).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { selectBook } from "../helpers/collection";
import { switchTab } from "../helpers/workspace";
import {
    addPageAndGetId,
    makeBookFromSourceBook,
    makeBookFromTemplate,
    reopenBookAsIfAnOlderBloomSavedIt,
} from "../helpers/bookMaking";
import { setBookAppearance } from "../helpers/bookSettings";
import {
    closeUpdateBookProgressBox,
    getUpdateBookButtonLabels,
    getUpdateBookProgressCount,
    isUpdateBookProgressShowing,
    makeBookLookOlder,
    makePageLayoutUpdateFailOnPage,
    readPageLayoutUpdateLevel,
    startCountingUpdateBookProgress,
    waitForPageLayoutUpdateRecorded,
    waitForUpdateBookProblem,
} from "../helpers/pageLayoutUpdate";
import { setPageSize } from "../helpers/pageSize";
import {
    openPublishDestinationScreen,
    publishDestinationTab,
    selectPublishDestination,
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

test("a failed update turns its dialog red with Report and Close, the Publish tool waits for Close, and the next tool tries again [Test Case ID 834]", async ({
    page: firstPage,
    bloomApp,
}) => {
    // Each of the two updates waits a minute for the page that never gets ready.
    test.setTimeout(slowed(8 * 60_000));
    const bookFolder = await makeBookFromTemplate(firstPage, "Basic Book");
    // A book made from a template has no content page of its own.
    const failingPageId = await addPageAndGetId(firstPage, "Just Text");
    await switchTab(firstPage, "collection");
    const page = await bloomApp.restart(() => {
        makeBookLookOlder(bookFolder);
        makePageLayoutUpdateFailOnPage(bookFolder, failingPageId);
    });
    // Straight to Publish, without the Edit tab, which could save the failing page without its
    // script.
    await selectBook(page, bookFolder);

    for (const destination of ["PDF & Print", "Web"] as const) {
        await startCountingUpdateBookProgress(page);
        await selectPublishDestination(page, destination);
        const shown = await waitForUpdateBookProblem(page);
        expect(
            await getUpdateBookProgressCount(page),
            `Choosing ${destination} should have tried the update, behind the Update Book dialog, once.`,
        ).toBe(1);
        expect(
            shown.titleBackground,
            `The Update Book dialog's title should have turned red when the update for ${destination} failed.`,
        ).toBe("rgb(255, 0, 0)");
        const failure = shown.problems.find((p) =>
            p.text.includes(failingPageId),
        );
        expect(
            failure,
            `The Update Book dialog should show the failure on page ${failingPageId}; it showed ${JSON.stringify(shown.problems)}.`,
        ).toBeDefined();
        expect(
            failure!.color,
            "The Update Book dialog should show the failure in red.",
        ).toBe("rgb(255, 0, 0)");
        const labels = await getUpdateBookButtonLabels(page);
        expect(
            shown.buttons.map((label) => label.toLocaleUpperCase()),
            "The failed Update Book dialog should offer Report and Close.",
        ).toEqual([labels.report, labels.close]);
        expect(
            await publishDestinationTab(page, destination).getAttribute(
                "aria-selected",
            ),
            `${destination} opened while the failed Update Book dialog was still up.`,
        ).not.toBe("true");
        expect(
            readPageLayoutUpdateLevel(bookFolder),
            "A failed update should leave the book needing the update, so that the next Publish tool tries again.",
        ).toBe("missing");

        await closeUpdateBookProgressBox(page);
        await expect(
            publishDestinationTab(page, destination),
            `${destination} should open once the failed Update Book dialog is closed.`,
        ).toHaveAttribute("aria-selected", "true", { timeout: slowed(60000) });
    }
});
