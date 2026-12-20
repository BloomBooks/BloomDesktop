// A Bloom Pack of many real books must install, and Bloom must keep answering promptly while a
// person moves from book to book among them, sometimes only clicking a book and sometimes making a
// book from it. The test makes a Bloom Pack of many real books, installs it by opening it with
// Bloom, as a person does, and restarts Bloom. Then it clicks every book of the installed
// collection in Sources For New Books, timing each click until the book pane previews that book:
// twice over, then once more while making a book from every few books, timing that until the new
// book's cover is ready to edit in the Edit tab, and then once more again. Each of those answers
// has a limit of its own, and the last pass must not be much slower than the second, which clicked
// the same books in the same order.
//
// Automates the part of the manual test "SBC BloomPack Responsiveness" (Test Case ID 674) that a
// script can check. The case installs "SBC E1&E2 English books RISE 1.1 (July 2019).bloompack", a
// pack on the team's shared drive that is not in bloom-testing-inputs; until it is, the test packs
// the real books that bloom-testing-inputs has: each reference book (comics, talking books, a sign
// language book, a game, a widget, motion, right-to-left and Telugu text), twice over, the second
// copy as a book of its own. Whether Bloom feels responsive to a person is left to a person.
//
// Bloom keeps installed collections in its per-user data, so the pack is installed with USERPROFILE
// moved to a folder of the test's, whose per-user data starts empty, and Bloom is restarted with
// the same folder. The person's own installed collections are never read or changed. The test
// makes the pack itself, as a zip of a collection folder (BloomPackInstallDialog reads nothing
// else), so it shows no Save As dialog and runs under --dont-disturb.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    makeBookFromSourceBookWithItsButton,
    waitForEditablePage,
} from "../helpers/bookMaking";
import { installBloomPack } from "../helpers/bloomPackInstall";
import {
    clickBookTile,
    collectionBookPreviewOf,
    listEditableBooks,
    readBookId,
    scrollToBookTile,
    setBookId,
    type IBookInfo,
    type ICollectionInfo,
} from "../helpers/collection";
import { makeDownloadProfile } from "../helpers/downloadedBooks";
import { copyFolder } from "../helpers/folders";
import {
    findOnlyBookFolder,
    listReferenceCollections,
} from "../helpers/referenceBooks";
import { getSourceCollectionsRoot } from "../fixtures/launchBloom";
import { writeZip, type IZipEntry } from "../helpers/spreadsheetEditing";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "many-book-pack", languages: ["en"] },
});

/** The name of the collection in the pack, which Bloom lists under Sources For New Books. */
const kPackCollection = "TC674 Many Books";

/** How many copies of each reference book the pack holds. */
const kCopies = 2;

/** Make a book from every this-many-th book that the test clicks. */
const kMakeEvery = 5;

/** The longest that a click on a book may take to show the book in the book pane, in seconds. */
const kMaxSecondsToPreview = slowed(15000) / 1000;

/**
 * The longest that making a book from the selected one may take, from the click on MAKE A BOOK
 * USING THIS SOURCE until the new book's cover is ready to edit, in seconds.
 */
const kMaxSecondsToMakeBook = slowed(45000) / 1000;

/**
 * Make the collection that the pack holds, in `collectionFolder`: `kCopies` copies of the one book
 * of each reference collection, each copy after the first in a folder of its own with an id of its
 * own, as a book of its own. The reference collections' screenshots are baselines for other
 * tests, not part of the books, and stay out. Returns the books' folders.
 */
function makePackCollection(collectionFolder: string): string[] {
    const folders: string[] = [];
    for (const reference of listReferenceCollections()) {
        const source = findOnlyBookFolder(
            Path.join(getSourceCollectionsRoot(), reference),
        );
        for (let copy = 1; copy <= kCopies; copy++) {
            const name =
                copy === 1
                    ? Path.basename(source)
                    : `${Path.basename(source)} ${copy}`;
            const folder = Path.join(collectionFolder, name);
            copyFolder(source, folder, {
                filter: (path) =>
                    !(
                        Path.basename(path) === "screenshots" &&
                        fs.statSync(path).isDirectory()
                    ),
            });
            if (copy > 1) {
                // Bloom finds a book's HTML by its folder's name.
                fs.renameSync(
                    Path.join(folder, `${Path.basename(source)}.htm`),
                    bookHtmlPath(folder),
                );
                setBookId(folder, crypto.randomUUID());
            }
            folders.push(folder);
        }
    }
    return folders;
}

/** The files under `folder`, as zip entries named from `prefix`, with forward slashes. */
function zipEntriesOf(folder: string, prefix: string): IZipEntry[] {
    return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = Path.join(folder, entry.name);
        const name = `${prefix}/${entry.name}`;
        return entry.isDirectory()
            ? zipEntriesOf(path, name)
            : [{ name, data: fs.readFileSync(path) }];
    });
}

/**
 * Click the tile of `book` on the Collections tab, which must be showing, and wait until the book
 * pane previews that book; check that this took less than kMaxSecondsToPreview. Returns the
 * seconds from the click to the preview. The tab draws tiles only as they scroll into view, so the
 * tile is scrolled to first, outside the time, which is then Bloom's answer to the click alone.
 */
async function clickBookAndWaitForPreview(
    page: Page,
    book: IBookInfo,
): Promise<number> {
    await scrollToBookTile(page, book.id);
    const start = Date.now();
    await clickBookTile(page, book.id);
    await expect(
        collectionBookPreviewOf(page, book.id).locator(".bloom-page").first(),
        `the book pane should preview "${book.title}" (${book.id}) after a click on its tile`,
    ).toBeVisible({ timeout: slowed(60000) });
    const seconds = (Date.now() - start) / 1000;
    expect(
        seconds,
        `seconds from the click on "${book.title}" to its preview`,
    ).toBeLessThan(kMaxSecondsToPreview);
    return seconds;
}

/** Click each of `books` in turn, as clickBookAndWaitForPreview does; returns the seconds of each. */
async function clickEachBook(
    page: Page,
    books: IBookInfo[],
): Promise<number[]> {
    await switchTab(page, "collection");
    const seconds: number[] = [];
    for (const book of books)
        seconds.push(await clickBookAndWaitForPreview(page, book));
    return seconds;
}

function average(values: number[]): number {
    return values.reduce((sum, v) => sum + v, 0) / values.length;
}

test("a Bloom Pack of many real books installs, and Bloom answers promptly while a person clicks from book to book and makes books from some [Test Case ID 674]", async ({
    page,
    bloomApp,
    step,
}, testInfo) => {
    // Bloom starts three times: the test's own, the one that installs the pack, and the restart.
    test.setTimeout(slowed(1200000));

    const stagingFolder = testInfo.outputPath("pack-source", kPackCollection);
    const packPath = testInfo.outputPath("Many books.BloomPack");
    let bookFolders: string[] = [];
    await step("Make a Bloom Pack of many real books", async () => {
        bookFolders = makePackCollection(stagingFolder);
        expect(
            new Set(bookFolders.map((f) => readBookId(f))).size,
            "Sanity check: every book in the pack should have an id of its own",
        ).toBe(bookFolders.length);
        fs.writeFileSync(
            packPath,
            writeZip(zipEntriesOf(stagingFolder, kPackCollection)),
        );
    });

    // Some of the books have long names in scripts that take many characters, and Bloom reports a
    // path over Windows' limit as a problem, so the profile goes beside the test's collection, in
    // the short temp folder that the fixture deletes once Bloom has stopped, not in the test's
    // output folder.
    const profile = makeDownloadProfile(
        Path.join(Path.dirname(bloomApp.collectionDir), "profile"),
    );
    const installedFolder = Path.join(
        profile.environment.USERPROFILE,
        "AppData",
        "Local",
        "SIL",
        "Bloom",
        "Collections",
        kPackCollection,
    );
    await step("Install the pack by opening it with Bloom", async () => {
        const installed = await installBloomPack(packPath, profile.environment);
        expect(
            installed.message,
            "The Bloom Pack Installation box should say that the collection is ready to use",
        ).toContain(kPackCollection);
        for (const folder of bookFolders)
            expect(
                fs.existsSync(
                    bookHtmlPath(
                        Path.join(installedFolder, Path.basename(folder)),
                    ),
                ),
                `Installing should have put "${Path.basename(folder)}" in ${installedFolder}`,
            ).toBe(true);
    });

    let books: IBookInfo[] = [];
    await step(
        "After a restart, Bloom lists every book of the pack under Sources For New Books",
        async () => {
            page = await bloomApp.restart(undefined, {
                environment: profile.environment,
            });
            const folder = Path.resolve(installedFolder).toLowerCase();
            let installedCollection: ICollectionInfo | undefined;
            // Bloom reads the source collections in the background after the collection opens,
            // and lists one only once it has read its books.
            await expect
                .poll(
                    async () => {
                        installedCollection = (
                            await apiGetJson<ICollectionInfo[]>(
                                page,
                                "collections/list",
                            )
                        ).find(
                            (c) => Path.resolve(c.id).toLowerCase() === folder,
                        );
                        return !!installedCollection;
                    },
                    {
                        timeout: slowed(120000),
                        message: `Bloom should list the collection installed in ${installedFolder}`,
                    },
                )
                .toBe(true);
            books = await apiGetJson<IBookInfo[]>(
                page,
                `collections/books?collection-id=${encodeURIComponent(installedCollection!.id)}`,
            );
            expect(
                books.map((b) => Path.basename(b.folderPath)).sort(),
                "The installed collection should offer every book of the pack",
            ).toEqual(bookFolders.map((f) => Path.basename(f)).sort());
        },
    );

    // The first preview of each book is Bloom's first look at it, which can cost more than a later
    // one, so the first pass only warms up; the second is what the last pass is compared with.
    let firstLook: number[] = [];
    let before: number[] = [];
    await step("Click every book of the pack, twice over", async () => {
        firstLook = await clickEachBook(page, books);
        before = await clickEachBook(page, books);
    });

    const secondsToPreview: number[] = [];
    const secondsToMakeBook: number[] = [];
    const madeFrom: IBookInfo[] = [];
    await step(
        `Click every book of the pack again, and make a book from every ${kMakeEvery}th`,
        async () => {
            await switchTab(page, "collection");
            for (const [index, book] of books.entries()) {
                secondsToPreview.push(
                    await clickBookAndWaitForPreview(page, book),
                );
                if ((index + 1) % kMakeEvery !== 0) continue;

                const before = (await listEditableBooks(page)).length;
                const start = Date.now();
                const made = await makeBookFromSourceBookWithItsButton(
                    page,
                    Path.dirname(book.folderPath),
                    book.folderPath,
                );
                await waitForEditablePage(page);
                const makeSeconds = (Date.now() - start) / 1000;
                secondsToMakeBook.push(makeSeconds);
                expect(
                    makeSeconds,
                    `seconds to make a book from "${book.title}" and show its cover ready to edit`,
                ).toBeLessThan(kMaxSecondsToMakeBook);
                expect(
                    Path.resolve(Path.dirname(made)).toLowerCase(),
                    `the book made from "${book.title}" should be in the editable collection`,
                ).toBe(Path.resolve(bloomApp.collectionDir).toLowerCase());
                expect(
                    readBookId(made),
                    `the book made from "${book.title}" should be a book of its own`,
                ).not.toBe(book.id);
                expect(
                    (await listEditableBooks(page)).length,
                    `making a book from "${book.title}" should add one book to the editable collection`,
                ).toBe(before + 1);
                madeFrom.push(book);
                await switchTab(page, "collection");
            }
        },
    );

    let after: number[] = [];
    await step("Click every book of the pack once more", async () => {
        after = await clickEachBook(page, books);
    });

    await step(
        "Check that Bloom did not slow down as it went from book to book",
        async () => {
            const seconds = (values: number[]) =>
                values.map((s) => s.toFixed(2)).join(", ");
            test.info().annotations.push({
                type: "performance",
                description:
                    `seconds to preview each book, first look: ${seconds(firstLook)}; ` +
                    `second pass: ${seconds(before)}; while making books: ${seconds(secondsToPreview)}; ` +
                    `last pass: ${seconds(after)}; seconds to make each book: ${seconds(secondsToMakeBook)}`,
            });
            expect(
                madeFrom.length,
                "Sanity check: the test should have made books from some of the pack's books",
            ).toBe(Math.floor(books.length / kMakeEvery));
            // The second and last passes click the same books in the same order, so a cost that
            // grows with each book, or with each book made, makes the last pass the slower. Allow
            // twice the second pass's time, and a second more, for an unlucky moment on a busy
            // machine.
            expect(
                average(after),
                `average seconds to preview a book in the last pass, against ${average(before).toFixed(2)} in the second (${seconds(before)} -> ${seconds(after)})`,
            ).toBeLessThan(average(before) * 2 + 1);
        },
    );
});
