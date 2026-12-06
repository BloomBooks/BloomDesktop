// Importing a spreadsheet that has a title into a new, blank book gives the book that title, and
// Bloom renames the book's folder to match. The book's tile on the Collections tab should then
// show the new title. On master it keeps saying "Title Missing" until Bloom is restarted, although
// collections/books already lists the renamed folder (BL-16756).
//
// This test fails because of that fault. It was written while assessing the card, as the start for
// the worker that fixes it.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate, typeInGroup } from "../helpers/bookMaking";
import {
    clickBookTile,
    findBookFolderById,
    readBookId,
    scrollToBookTile,
    selectBook,
} from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    exportSelectedBookToSpreadsheet,
    importSpreadsheetIntoSelectedBook,
} from "../helpers/spreadsheet";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "spreadsheet-import-retitles-tile",
        languages: ["en"],
        // The spreadsheet commands need a Local Community subscription or better.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kTitle = "Imported Spreadsheet Title";

test("a blank book's tile shows the title that a spreadsheet import gave it", async ({
    page,
    bloomApp,
}, testInfo) => {
    // A book with a title, exported to a spreadsheet.
    const titledFolder = await makeBookFromTemplate(page, "Basic Book");
    const titledId = readBookId(titledFolder);
    await typeInGroup(page, ".bookTitle", "en", kTitle);
    await switchTab(page, "collection");
    await selectBook(
        page,
        findBookFolderById(bloomApp.collectionDir, titledId),
    );
    const exportFolder = testInfo.outputPath("spreadsheets");
    fs.mkdirSync(exportFolder, { recursive: true });
    const spreadsheet = await exportSelectedBookToSpreadsheet(
        page,
        exportFolder,
    );

    // A new, blank book, which has no title yet.
    const blankId = readBookId(await makeBookFromTemplate(page, "Basic Book"));
    await switchTab(page, "collection");
    await clickBookTile(page, blankId);

    const progress = await importSpreadsheetIntoSelectedBook(page, spreadsheet);
    expect(progress.errors, "the import should report no errors").toEqual([]);

    await expect
        .poll(async () => (await scrollToBookTile(page, blankId)).innerText(), {
            message:
                "the book's tile should show the title that the import gave it",
        })
        .toContain(kTitle);
});
