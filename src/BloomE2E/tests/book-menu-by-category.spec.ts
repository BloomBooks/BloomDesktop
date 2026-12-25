// The menu that a right-click on a book's tile in the Collections tab opens, for each kind of
// collection that the tab shows: a book of the editable collection gets the commands that change
// it and a More submenu; a book of Templates or Sample Shells gets no menu at all; a book in
// "Books From BloomLibrary.org" gets Show in File Explorer and Delete Book; and a book of a
// collection added with "Show another collection..." gets Show in File Explorer and Move into the
// editable collection.
//
// Automates the manual test "Thumbnail Menu By Category" (Test Case ID 385). The case's notes on a
// Team Collection (Rename Book and Delete Book only for a book checked out to you) are checked by
// team-collection-forget-menu-rename.spec.ts (Test Case ID 809).

import * as Path from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "../fixtures/bloomTest";
import { writeNewCollection } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiGet, apiGetJson, apiPost, getUiString } from "../helpers/api";
import { findSourceBook, makeBookFromTemplate } from "../helpers/bookMaking";
import {
    clickBookTile,
    findCollectionFile,
    getBooksShowingMenuTriangle,
    readSelectedBookMenu,
    scrollToBookTile,
    setBookId,
    type IBookInfo,
    type IBookMenu,
    type ICollectionInfo,
} from "../helpers/collection";
import { copyFolder } from "../helpers/folders";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import { realClick } from "../helpers/realClick";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";

test.use({
    collectionSpec: { name: "book-menu-by-category", languages: ["en"] },
});

/** The collection that the test adds with "Show another collection...". */
const kOtherCollectionName = "tc385-other-collection";

/** The test ids of a menu's entries, in the order shown. */
function testIds(menu: IBookMenu): string[] {
    return menu.entries.map((e) => e.testId);
}

/** The books of the collection whose folder is `collectionId`, once Bloom lists one or more. */
async function booksOfCollection(
    page: Page,
    collectionId: string,
): Promise<IBookInfo[]> {
    let books: IBookInfo[] = [];
    await expect
        .poll(
            async () => {
                const collections = await apiGetJson<ICollectionInfo[]>(
                    page,
                    "collections/list",
                );
                if (
                    !collections.some(
                        (c) =>
                            Path.resolve(c.id).toLowerCase() ===
                            Path.resolve(collectionId).toLowerCase(),
                    )
                )
                    return 0;
                books = await apiGetJson<IBookInfo[]>(
                    page,
                    `collections/books?collection-id=${encodeURIComponent(collectionId)}`,
                );
                return books.length;
            },
            {
                timeout: slowed(60000),
                message: `Bloom never listed the books of ${collectionId}`,
            },
        )
        .toBeGreaterThan(0);
    return books;
}

/**
 * Select the book `bookId` by clicking its tile, right-click the tile, and check that no menu
 * opens: neither the menu's entries nor the tile's triangle, which shows only when the book has a
 * menu.
 */
async function expectNoMenuOnRightClick(
    page: Page,
    bookId: string,
    what: string,
): Promise<void> {
    await clickBookTile(page, bookId);
    expect(
        await getBooksShowingMenuTriangle(page),
        `the selected book of ${what} should show no triangle, since it has no menu`,
    ).toEqual([]);
    const tile = (await scrollToBookTile(page, bookId)).locator(".bookButton");
    // The tile handles the right-click in its contextmenu event, and React draws the menu before
    // the event's dispatch returns, so the menu would be showing by the time the click returns.
    await tile.click({ button: "right", timeout: slowed(15000) });
    await expect(
        page.locator('[role="menuitem"]:visible'),
        `a right-click on a book of ${what} should open no menu`,
    ).toHaveCount(0);
}

test("each kind of collection gives its books' tiles the right right-click menu [Test Case ID 385]", async ({
    page: firstPage,
    bloomApp,
    step,
}, testInfo) => {
    let page = firstPage;
    let editableBook = "";
    const profile = makeDownloadProfile(testInfo.outputPath("profile"));
    const otherCollectionDir = writeNewCollection(
        testInfo.outputPath("other collections"),
        { name: kOtherCollectionName, languages: ["en"] },
    );
    const downloadedBookId = randomUUID();
    const otherBookId = randomUUID();

    await step(
        "Make a book, and put copies of it in Books From BloomLibrary.org and in another collection",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await switchTab(page, "collection");
            const books = await booksOfCollection(page, bloomApp.collectionDir);
            expect(
                books.length,
                "Sanity check: the editable collection should hold the book just made",
            ).toBe(1);
            editableBook = books[0].id;
            page = await bloomApp.restart(
                async () => {
                    for (const [collectionDir, id] of [
                        [profile.downloadFolder, downloadedBookId],
                        [otherCollectionDir, otherBookId],
                    ]) {
                        const copy = Path.join(
                            collectionDir,
                            Path.basename(bookFolder),
                        );
                        copyFolder(bookFolder, copy);
                        setBookId(copy, id);
                    }
                },
                { environment: profile.environment },
            );
            await switchTab(page, "collection");
        },
    );

    await step("Right-click a book of the editable collection", async () => {
        await clickBookTile(page, editableBook);
        const menu = await readSelectedBookMenu(page, "right-click");
        const ids = testIds(menu);
        for (const id of [
            "CollectionTab.BookMenu.RenameBook",
            "CollectionTab.BookMenu.DuplicateBook",
            "CollectionTab.BookMenu.ShowInFileExplorer",
            "CollectionTab.BookMenu.DeleteBook",
            "CollectionTab.ContextMenu.More",
        ])
            expect(
                ids,
                `a book of the editable collection should offer ${id}`,
            ).toContain(id);
        expect(
            ids,
            "a book already in the editable collection should not offer to move it there",
        ).not.toContain("CollectionTab.BookMenu.MoveToCurrentCollection");
        expect(
            menu.entries.filter((e) => !e.enabled).map((e) => e.testId),
            "every entry of an editable book's menu should be enabled outside a Team Collection",
        ).toEqual([]);
        expect(
            menu.more.length,
            "Sanity check: the More submenu should offer commands",
        ).toBeGreaterThan(0);
    });

    for (const [collectionName, bookTitle] of [
        ["Templates", "Basic Book"],
        ["Sample Shells", "The Moon and the Cap"],
    ]) {
        await step(`Right-click a book of ${collectionName}`, async () => {
            const { book } = await findSourceBook(
                page,
                collectionName,
                bookTitle,
            );
            await expectNoMenuOnRightClick(page, book.id, collectionName);
        });
    }

    await step(
        "Right-click a book of Books From BloomLibrary.org",
        async () => {
            const books = await booksOfCollection(page, profile.downloadFolder);
            expect(
                books.map((b) => b.id),
                "Sanity check: Bloom should list the book put among the downloaded books",
            ).toEqual([downloadedBookId]);
            await clickBookTile(page, downloadedBookId);
            const menu = await readSelectedBookMenu(page, "right-click");
            expect(
                testIds(menu),
                "a downloaded book should offer only Show in File Explorer and Delete Book",
            ).toEqual([
                "CollectionTab.BookMenu.ShowInFileExplorer",
                "CollectionTab.BookMenu.DeleteBook",
            ]);
            expect(
                menu.entries.filter((e) => !e.enabled).map((e) => e.testId),
                "both entries of a downloaded book's menu should be enabled",
            ).toEqual([]);
        },
    );

    await step(
        'Add another collection with "Show another collection..."',
        async () => {
            const linkLabel = await getUiString(
                page,
                "CollectionTab.AddSourceCollection",
                "Show another collection...",
            );
            // Bloom unescapes a text/plain body as it would a URL, so the path goes escaped.
            await apiPost(
                page,
                "e2e/nextFileToChoose",
                encodeURIComponent(findCollectionFile(otherCollectionDir)),
                "text/plain",
            );
            await realClick(page.getByText(linkLabel, { exact: true }));
            const books = await booksOfCollection(page, otherCollectionDir);
            expect(
                books.map((b) => b.id),
                "Sanity check: Bloom should list the book of the collection just added",
            ).toEqual([otherBookId]);
        },
    );

    await step("Right-click a book of the other collection", async () => {
        await clickBookTile(page, otherBookId);
        const menu = await readSelectedBookMenu(page, "right-click");
        expect(
            testIds(menu),
            "a book of another collection should offer only Show in File Explorer and Move into the editable collection",
        ).toEqual([
            "CollectionTab.BookMenu.ShowInFileExplorer",
            "CollectionTab.BookMenu.MoveToCurrentCollection",
        ]);
        const editableCollectionName = (
            await apiGet(page, "collections/getCurrentEditableCollectionName")
        ).body;
        expect(
            menu.entries[1].label,
            "the Move entry should name the editable collection",
        ).toContain(editableCollectionName);
        expect(
            menu.entries.filter((e) => !e.enabled).map((e) => e.testId),
            "both entries of the other collection's book menu should be enabled",
        ).toEqual([]);
    });
});
