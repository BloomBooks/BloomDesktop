// Importing a .bloomSource of a book into a collection, in each of the four ways that Bloom offers.
// With the book still in the collection, Bloom says so and offers to replace it or to add the
// imported book as a new copy; Replace brings back the title and folder name that the book had
// when the .bloomSource was made. With the book gone, Bloom offers to import it for editing,
// which brings it back with its own title, folder name and id, or as a derivative, a new book with
// an id of its own. Add as a new copy also gives the copy an id of its own.
//
// Automates the manual test "Import/Export BloomSource Files" (Test Case ID 800), all but its Team
// Collection steps, which are in import-bloomsource-team-collection.spec.ts. The .bloomSource is
// written by the test as Bloom's Save as Single File writes it, since that command asks for the
// file in a native save dialog (see helpers/bloomSource.ts).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import type { IBloomApp } from "../fixtures/bloomTest";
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
    chooseFromSelectedBookMenuByTestId,
    clickBookTile,
    expectBookInPreview,
    findBookFolderById,
    listEditableBooks,
    readBookId,
} from "../helpers/collection";
import { confirmRecycleBox } from "../helpers/winformsConfirmRecycle";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "import-bloomsource", languages: ["en"] },
});

// The book's title when the .bloomSource is made, which also names its folder, and the title it is
// given afterwards.
const kOriginalTitle = "Original title";
const kChangedTitle = "Changed title";

/** The words under the book's tile on the Collections tab. */
function tileLabel(page: Page, bookId: string) {
    return page.locator(`.book-button[data-book-id="${bookId}"] .bookButton`);
}

/** The title that the meta.json of the book in `bookFolder` holds. */
function readMetaTitle(bookFolder: string): string {
    return JSON.parse(
        fs.readFileSync(Path.join(bookFolder, "meta.json"), "utf8"),
    ).title;
}

/** The ids of the books in the collection, sorted. */
async function bookIds(page: Page): Promise<string[]> {
    return (await listEditableBooks(page)).map((b) => b.id).sort();
}

/**
 * Delete the book with id `bookId` as a person does: select its tile, choose Delete Book from its
 * menu and confirm that it goes to the Recycle Bin. Returns once it has left the collection.
 */
async function deleteBook(
    page: Page,
    bloomApp: IBloomApp,
    bookId: string,
): Promise<void> {
    await clickBookTile(page, bookId);
    await chooseFromSelectedBookMenuByTestId(
        page,
        "CollectionTab.BookMenu.DeleteBook",
    );
    await confirmRecycleBox(bloomApp.bloomPid, 30000);
    await expect
        .poll(() => bookIds(page), {
            timeout: 30000,
            message: "the deleted book should leave the collection",
        })
        .not.toContain(bookId);
}

/**
 * Check that the book with id `bookId` has the title `title` everywhere a person or Bloom sees it:
 * its folder and the collection's list of books, its meta.json, the words under its tile, and the
 * preview of the selected book.
 */
async function expectBookTitled(
    page: Page,
    bloomApp: IBloomApp,
    bookId: string,
    title: string,
): Promise<void> {
    await expect
        .poll(
            () =>
                Path.basename(
                    findBookFolderById(bloomApp.collectionDir, bookId),
                ),
            {
                timeout: 30000,
                message: `the book's folder should be named "${title}"`,
            },
        )
        .toBe(title);
    const folder = findBookFolderById(bloomApp.collectionDir, bookId);
    expect(
        fs.existsSync(Path.join(folder, `${title}.htm`)),
        `the book's .htm file should be named "${title}.htm"`,
    ).toBe(true);
    expect(readMetaTitle(folder), "the title in the book's meta.json").toBe(
        title,
    );
    await expect
        .poll(
            async () =>
                (await listEditableBooks(page)).find((b) => b.id === bookId)
                    ?.title,
            {
                timeout: 30000,
                message: "the book's title in the collection",
            },
        )
        .toBe(title);
    await expect(
        tileLabel(page, bookId),
        "the words under the book's tile on the Collections tab",
    ).toHaveText(title, { timeout: 30000 });
    await clickBookTile(page, bookId);
    await expectBookInPreview(page, title);
}

test("a .bloomSource imports by replacing the book, for editing, as a new copy, and as a derivative [Test Case ID 800]", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    const bloomSource = testInfo.outputPath(`${kOriginalTitle}.bloomSource`);
    let originalId = "";

    await step("Make a book and a .bloomSource of it", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", kOriginalTitle);
        await switchTab(page, "collection");
        const folder = await findBookFolder(page, kOriginalTitle);
        expect(
            Path.basename(folder),
            "Sanity check: Bloom should have named the book's folder after its title",
        ).toBe(kOriginalTitle);
        originalId = readBookId(folder);
        makeBloomSourceFile(folder, bloomApp.collectionDir, bloomSource);
    });

    await step("Change the book's title", async () => {
        await editBook(
            page,
            findBookFolderById(bloomApp.collectionDir, originalId),
        );
        await typeInGroup(page, ".bookTitle", "en", kChangedTitle);
        await switchTab(page, "collection");
        await expectBookTitled(page, bloomApp, originalId, kChangedTitle);
    });

    await step(
        "Import it again: Bloom says the book is already here, and Replace brings back its title and folder name",
        async () => {
            const dialog = await startImport(page, bloomSource);
            expect(dialog).toEqual({
                choices: ["replace", "addCopy"],
                disabledChoices: [],
                saysSomeAreAlreadyHere: true,
                saysAllMustBeCheckedOut: false,
            });
            await chooseImport(page, "replace");
            expect(
                await bookIds(page),
                "Replace should leave the one book, with its id",
            ).toEqual([originalId]);
            await expectImportShown(page, originalId);
            await expectBookTitled(page, bloomApp, originalId, kOriginalTitle);
        },
    );

    await step(
        "Delete the book and import it again for editing: it comes back with its title, folder name and id",
        async () => {
            await deleteBook(page, bloomApp, originalId);
            expect(
                await bookIds(page),
                "Sanity check: the collection should be empty",
            ).toEqual([]);
            const dialog = await startImport(page, bloomSource);
            expect(dialog).toEqual({
                choices: ["edit", "derivative"],
                disabledChoices: [],
                saysSomeAreAlreadyHere: false,
                saysAllMustBeCheckedOut: false,
            });
            await chooseImport(page, "edit");
            await expect
                .poll(() => bookIds(page), {
                    timeout: 60000,
                    message:
                        "the book should come back with the id it had when the .bloomSource was made",
                })
                .toEqual([originalId]);
            await expectImportShown(page, originalId);
            await expectBookTitled(page, bloomApp, originalId, kOriginalTitle);
        },
    );

    let copyId = "";
    await step(
        "Import it again as a new copy: a second book, with an id of its own",
        async () => {
            const dialog = await startImport(page, bloomSource);
            expect(dialog.choices).toEqual(["replace", "addCopy"]);
            expect(dialog.saysSomeAreAlreadyHere).toBe(true);
            await chooseImport(page, "addCopy");
            await expect
                .poll(async () => (await bookIds(page)).length, {
                    timeout: 60000,
                    message: "a second book should join the collection",
                })
                .toBe(2);
            const books = await listEditableBooks(page);
            const copy = books.find((b) => b.id !== originalId);
            expect(
                books.map((b) => b.id),
                "the original book should still be there",
            ).toContain(originalId);
            expect(
                copy,
                "the copy should have a new bookInstanceId",
            ).toBeDefined();
            copyId = copy!.id;
            await expectImportShown(page, copyId);
            expect(
                readBookId(copy!.folderPath),
                "the copy's meta.json should hold its new id",
            ).toBe(copyId);
        },
    );

    await step(
        "Delete the original and import it again as a derivative: a new book, with an id unlike both",
        async () => {
            await deleteBook(page, bloomApp, originalId);
            expect(
                await bookIds(page),
                "Sanity check: only the copy should be left",
            ).toEqual([copyId]);
            const dialog = await startImport(page, bloomSource);
            expect(
                dialog,
                "with the original gone, Bloom should report no conflict, and offer edit or derivative",
            ).toEqual({
                choices: ["edit", "derivative"],
                disabledChoices: [],
                saysSomeAreAlreadyHere: false,
                saysAllMustBeCheckedOut: false,
            });
            await chooseImport(page, "derivative");
            await expect
                .poll(async () => (await bookIds(page)).length, {
                    timeout: 60000,
                    message: "the derivative should join the collection",
                })
                .toBe(2);
            const derivative = (await listEditableBooks(page)).find(
                (b) => b.id !== copyId,
            );
            expect(
                derivative,
                "the derivative should be a book besides the copy",
            ).toBeDefined();
            expect(
                derivative!.id,
                "the derivative's id should differ from the original's",
            ).not.toBe(originalId);
            await expectImportShown(page, derivative!.id);
            expect(
                readBookId(derivative!.folderPath),
                "the derivative's meta.json should hold its own id",
            ).toBe(derivative!.id);
        },
    );
});
