// Leaving the Edit tab before its page has loaded leaves no change in memory that Bloom has not
// written to disk (BL-17420). The first Edit visit to a book prepares the whole book for editing;
// if that changes the book, and the person leaves before the page loads, nothing writes the
// change. Bloom reports such a change as it leaves Edit, and the fixture fails the test on any
// report, so that is the check here.

import { test } from "../fixtures/bloomTest";
import {
    makeBookFromTemplate,
    selectSourceBook,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    findBookFolderById,
    readBookId,
    selectBook,
} from "../helpers/collection";
import {
    switchTab,
    waitForActiveTab,
    workspaceTab,
} from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "edit-tab-left-before-page-loads",
        languages: ["en"],
    },
});

test("leaving the first Edit visit to a book at once leaves nothing unsaved", async ({
    page,
    bloomApp,
}) => {
    // The book gets a title, and leaving Edit saves it, so its data div holds the cover title.
    const bookId = readBookId(await makeBookFromTemplate(page, "Basic Book"));
    await typeInGroup(page, ".bookTitle", "en", "Quick Visit");
    await switchTab(page, "collection");

    // Selecting another book and then this one again gives Bloom a fresh copy of this book, so
    // the next Edit visit to it is a first one.
    await selectSourceBook(page, "Templates", "Basic Book");
    await selectBook(page, findBookFolderById(bloomApp.collectionDir, bookId));

    // Enter Edit and leave as soon as Bloom says Edit is active, without waiting for the page.
    // switchTab would wait for Bloom to have the page, which is what this must not do.
    await workspaceTab(page, "edit").click();
    await waitForActiveTab(page, "edit");
    await workspaceTab(page, "collection").click();
    await waitForActiveTab(page, "collection");
});
