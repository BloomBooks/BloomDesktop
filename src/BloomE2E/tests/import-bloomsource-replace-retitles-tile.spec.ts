// Import .bloomSource > Replace on a book whose title changed after the .bloomSource was made.
// Replace overwrites the book in place under its current folder name, and selecting the book then
// renames the folder back to the title in the .bloomSource. The Collections tab must follow that
// rename: the book's tile shows the imported title, and the tile moves to where that title sorts
// among the other books (BL-17307). In a batch, Bloom selects only the last book it imported; the
// others are renamed when a person clicks them, and their tiles must follow then.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { apiPost } from "../helpers/api";
import {
    chooseImport,
    expectImportShown,
    makeBloomSourceFile,
    startImport,
} from "../helpers/bloomSource";
import {
    editBook,
    findBookFolder,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    bookTileLabel,
    clickBookTile,
    findBookFolderById,
    readBookId,
} from "../helpers/collection";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "import-replace-retitles", languages: ["en"] },
});

// The imported book's title when the .bloomSource is made, the title it is given afterwards (which
// sorts before the other book), and the other book's title (which sorts between the two).
const kImportedTitle = "Original title";
const kChangedTitle = "Alpha title";
const kOtherTitle = "Middle title";

/** The ids of the given books, in the order their tiles appear on the Collections tab. */
async function tileOrder(page: Page, bookIds: string[]): Promise<string[]> {
    const shown = await page
        .locator(".book-button[data-book-id]")
        .evaluateAll((tiles) =>
            tiles.map((t) => t.getAttribute("data-book-id") ?? ""),
        );
    return shown.filter((id) => bookIds.includes(id));
}

test("Replace on a retitled book gives its tile the imported title and sorts it by that title", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    const bloomSource = testInfo.outputPath(`${kImportedTitle}.bloomSource`);
    let importedId = "";
    let otherId = "";

    await step(
        "Make the book, a .bloomSource of it, and another book",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", kImportedTitle);
            await switchTab(page, "collection");
            const folder = await findBookFolder(page, kImportedTitle);
            importedId = readBookId(folder);
            makeBloomSourceFile(folder, bloomApp.collectionDir, bloomSource);

            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", kOtherTitle);
            await switchTab(page, "collection");
            otherId = readBookId(await findBookFolder(page, kOtherTitle));
        },
    );

    await step("Retitle the book so that it sorts first", async () => {
        await editBook(
            page,
            findBookFolderById(bloomApp.collectionDir, importedId),
        );
        await typeInGroup(page, ".bookTitle", "en", kChangedTitle);
        await switchTab(page, "collection");
        await expect(
            bookTileLabel(page, importedId),
            "Sanity check: the tile should show the new title",
        ).toHaveText(kChangedTitle, { timeout: slowed(30000) });
        await expect
            .poll(() => tileOrder(page, [importedId, otherId]), {
                timeout: slowed(30000),
                message: `Sanity check: "${kChangedTitle}" should sort before "${kOtherTitle}"`,
            })
            .toEqual([importedId, otherId]);
    });

    await step("Import the .bloomSource and choose Replace", async () => {
        await startImport(page, bloomSource);
        await chooseImport(page, "replace");
        await expectImportShown(page, importedId);
        await expect(
            bookTileLabel(page, importedId),
            "the tile should show the title in the .bloomSource",
        ).toHaveText(kImportedTitle, { timeout: slowed(30000) });
        await expect
            .poll(() => tileOrder(page, [importedId, otherId]), {
                timeout: slowed(30000),
                message: `the tile should move after "${kOtherTitle}", where "${kImportedTitle}" sorts`,
            })
            .toEqual([otherId, importedId]);
    });
});

test("Replace of several retitled books in one import retitles the selected book's tile, and each other tile when its book is clicked", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    const books = [
        { imported: "Batch first", changed: "Batch first changed", id: "" },
        { imported: "Batch second", changed: "Batch second changed", id: "" },
    ];
    const bloomSources: string[] = [];

    await step(
        "Make each book and a .bloomSource of it, then retitle it",
        async () => {
            for (const book of books) {
                await makeBookFromTemplate(page, "Basic Book");
                await typeInGroup(page, ".bookTitle", "en", book.imported);
                await switchTab(page, "collection");
                const folder = await findBookFolder(page, book.imported);
                book.id = readBookId(folder);
                const bloomSource = testInfo.outputPath(
                    `${book.imported}.bloomSource`,
                );
                makeBloomSourceFile(
                    folder,
                    bloomApp.collectionDir,
                    bloomSource,
                );
                bloomSources.push(bloomSource);
            }
            for (const book of books) {
                await editBook(
                    page,
                    findBookFolderById(bloomApp.collectionDir, book.id),
                );
                await typeInGroup(page, ".bookTitle", "en", book.changed);
                await switchTab(page, "collection");
                await expect(
                    bookTileLabel(page, book.id),
                    "Sanity check: the tile should show the new title",
                ).toHaveText(book.changed, { timeout: slowed(30000) });
            }
        },
    );

    const [first, last] = books;
    await step(
        "Import both .bloomSource files at once, replacing the books: the last one is selected and retitled",
        async () => {
            // This is what the collection screen posts once a person has chosen both files and
            // "Replace the existing books" (CollectionsTabPane.tsx); under --e2e the file chooser
            // answers with only one file.
            const response = await apiPost(
                page,
                "collections/importBloomSource?mode=edit&onDuplicate=replace",
                JSON.stringify(bloomSources),
                "application/json",
            );
            expect(
                response.status,
                "Bloom should have imported both files",
            ).toBe(200);
            await expectImportShown(page, last.id);
            await expect(
                bookTileLabel(page, last.id),
                `the tile of the selected book should show "${last.imported}", the title in its .bloomSource`,
            ).toHaveText(last.imported, { timeout: slowed(30000) });
        },
    );

    await step(
        "Click the other book: selecting it renames it, and its tile follows",
        async () => {
            await clickBookTile(page, first.id);
            await expect(
                bookTileLabel(page, first.id),
                `the tile of the clicked book should show "${first.imported}", the title in its .bloomSource`,
            ).toHaveText(first.imported, { timeout: slowed(30000) });
        },
    );
});
