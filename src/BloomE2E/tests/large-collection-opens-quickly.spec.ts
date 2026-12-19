// A collection of many long books opens about as quickly as a collection of one, and in it a book
// previews, opens for editing and duplicates without delay. Bloom once read every book's whole
// HTML while it drew the collection's tiles, so a collection of a few picture dictionaries kept
// the splash screen up for half a minute (BL-8376). The manual cases used the team's "very large
// collection" (English Bible Stories, kept in Google Drive); the test makes its own collection of
// long books instead, from one book copied on disk, each copy with a title and id of its own.
//
// Automates "Open Very Large Collection" (Test Case ID 672) and "Very Large Collection
// Performance" (Test Case ID 677). Test Case ID 677 also names BL-12437 (the preview shows another
// book's cover when two books' cover pictures share a file name), a separate fault that this test
// does not check.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPage,
    editablePageFrame,
    getPages,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditablePage,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import {
    bookPaneEditButton,
    chooseFromSelectedBookMenuByTestId,
    clickBookTile,
    expectBookInPreview,
    listEditableBooks,
    readBookId,
    scrollToBookTile,
    waitForCollectionReady,
    type IBookInfo,
} from "../helpers/collection";
import { duplicateCurrentPage } from "../helpers/pageList";
import { realClick } from "../helpers/realClick";
import { switchTab, waitForActiveTab } from "../helpers/workspace";
import { copyFolder } from "../helpers/folders";

test.use({
    collectionSpec: { name: "large-collection", languages: ["en"] },
});

/** The title of the book the test makes, which every copy carries with its number after it. */
const kTitle = "Long Story";
/** How many books the large collection holds. */
const kBookCount = 25;
/** How many pages of text each book has besides its front and back matter. */
const kTextPages = 80;
/**
 * How much longer the collection of kBookCount books may take to open than the collection of one.
 * On a developer's machine the difference is under a second. When Bloom reads each book's whole
 * HTML as it lists the collection, the difference here is several seconds; with the complex books
 * of BL-8376 it was half a minute.
 */
const kMoreTimeToOpenMs = 4000;
/**
 * How many times the test opens each collection, comparing the quickest opens. On the nightly's
 * runner a single open of the same collection takes anywhere from about 6 to 10.5 seconds, so one
 * slow open can make up the whole of kMoreTimeToOpenMs. A Bloom that reads every book's HTML is
 * slow on every open, so the quickest of several still shows it.
 */
const kOpens = 3;
/** How long a book may take to show in the preview, or in the Edit tab, or to be duplicated. */
const kActionMs = 10000;

/** The title of copy `n` of the book. */
function copyTitle(n: number): string {
    return `${kTitle} ${n}`;
}

/**
 * Copy the book in `bookFolder` into the same collection as `title`: a folder of that name, its
 * HTML file renamed to match, every mention of the original title changed to `title`, and a new
 * bookInstanceId, so that Bloom takes it for a different book. Returns the copy's folder.
 */
function copyBook(bookFolder: string, title: string): string {
    const copy = Path.join(Path.dirname(bookFolder), title);
    copyFolder(bookFolder, copy);
    const oldName = Path.basename(bookFolder);
    for (const file of fs.readdirSync(copy)) {
        const path = Path.join(copy, file);
        if (file === `${oldName}.htm`) {
            const html = fs.readFileSync(path, "utf8");
            fs.rmSync(path);
            fs.writeFileSync(
                Path.join(copy, `${title}.htm`),
                html.split(kTitle).join(title),
            );
        }
    }
    const metaPath = Path.join(copy, "meta.json");
    const meta = JSON.parse(
        fs.readFileSync(metaPath, "utf8").split(kTitle).join(title),
    ) as Record<string, unknown>;
    meta.bookInstanceId = randomUUID();
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    return copy;
}

/**
 * Quit Bloom and start it again on the same collection, running `betweenStopAndStart` while no
 * Bloom holds the folder, and return how long Bloom took from starting to show the collection with
 * the tile of the book that was selected and that book in the preview, with the new page and the
 * collection's books.
 */
async function reopenOnce(
    bloomApp: IBloomApp,
    bookCount: number,
    selectedTitle: string,
    betweenStopAndStart: () => void,
): Promise<{ page: Page; ms: number; books: IBookInfo[] }> {
    let started = 0;
    const page = await bloomApp.restart(() => {
        betweenStopAndStart();
        started = Date.now();
    });
    await waitForCollectionReady(page, slowed(120000));
    const books = await listEditableBooks(page);
    expect(
        books.length,
        "Sanity check: the reopened collection should hold every book",
    ).toBe(bookCount);
    // The tab draws only the tiles in view until the person scrolls (scrollToBookTile), so the
    // time to open ends when the selected book's tile is drawn and the book is in the preview.
    await scrollToBookTile(page, bookTitled(books, selectedTitle).id);
    await expectBookInPreview(page, selectedTitle);
    return { page, ms: Date.now() - started, books };
}

/**
 * Reopen the collection kOpens times, running `betweenStopAndStart` before the first, and return
 * the time of the quickest open and of each. Then check that the tab draws a tile for every book
 * of the collection, scrolling to each. Returns the last page too.
 */
async function reopenAndTime(
    bloomApp: IBloomApp,
    bookCount: number,
    selectedTitle: string,
    betweenStopAndStart: () => void = () => {},
): Promise<{ page: Page; ms: number; each: number[] }> {
    const each: number[] = [];
    let last = await reopenOnce(
        bloomApp,
        bookCount,
        selectedTitle,
        betweenStopAndStart,
    );
    each.push(last.ms);
    while (each.length < kOpens) {
        last = await reopenOnce(bloomApp, bookCount, selectedTitle, () => {});
        each.push(last.ms);
    }
    for (const book of last.books) await scrollToBookTile(last.page, book.id);
    return { page: last.page, ms: Math.min(...each), each };
}

/** The book of the collection Bloom has open titled `title`. */
function bookTitled(books: IBookInfo[], title: string): IBookInfo {
    const book = books.find((b) => b.title === title);
    if (!book)
        throw new Error(
            `The collection has no book titled "${title}"; it has ${books.map((b) => b.title).join(", ")}.`,
        );
    return book;
}

/**
 * Wait until the Edit tab shows a page of the book in the folder named `title`. A copy opens on the
 * page the original was left on, so the page frame's address, which is a file in the book's
 * folder, is what says which book it is.
 */
async function waitForEditTabShowing(page: Page, title: string) {
    await waitForActiveTab(page, "edit");
    await expect
        .poll(
            () => decodeURIComponent(page.frame({ name: "page" })?.url() ?? ""),
            {
                timeout: slowed(60000),
                message: `the Edit tab should show a page of "${title}"`,
            },
        )
        .toContain(`/${title}/`);
    await waitForEditablePage(page);
}

test("a collection of many long books opens, previews, edits and duplicates books without delay [Test Case ID 672] [Test Case ID 677]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(900000));

    let bookFolder = "";
    await step(
        `Make a book of ${kTextPages} pages of text titled "${kTitle}"`,
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await waitForEditablePage(page);
            await editablePageFrame(page)
                .locator(".bookTitle")
                .first()
                .evaluate((e) => e.scrollIntoView({ block: "center" }));
            await typeInGroup(page, ".bookTitle", "en", kTitle);
            await addPage(page, "Just Text");
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                "Once upon a time there was a very long story, which went on page after page. ".repeat(
                    6,
                ),
            );
            await duplicateCurrentPage(page, kTextPages - 1);
            expect(
                (await getPages(page)).length,
                "Sanity check: the book should have its pages of text",
            ).toBeGreaterThan(kTextPages);
            await waitForEditTabSettled(page);
            await switchTab(page, "collection");
            const books = await listEditableBooks(page);
            expect(
                books.map((b) => b.title),
                "Sanity check: the collection should hold only the book just made",
            ).toEqual([kTitle]);
            bookFolder = books[0].folderPath;
        },
    );

    let one = { page, ms: 0, each: [0] };
    await step(
        `Reopen the collection of one book ${kOpens} times, and time how long it takes to show`,
        async () => {
            one = await reopenAndTime(bloomApp, 1, kTitle);
        },
    );

    let many = { page, ms: 0, each: [0] };
    await step(
        `Copy the book into a collection of ${kBookCount} books, reopen it ${kOpens} times, and time how long it takes to show`,
        async () => {
            many = await reopenAndTime(bloomApp, kBookCount, kTitle, () => {
                for (let n = 2; n <= kBookCount; n++)
                    copyBook(bookFolder, copyTitle(n));
                expect(
                    new Set(
                        fs
                            .readdirSync(Path.dirname(bookFolder))
                            .filter((f) =>
                                fs.existsSync(
                                    Path.join(
                                        Path.dirname(bookFolder),
                                        f,
                                        "meta.json",
                                    ),
                                ),
                            )
                            .map((f) =>
                                readBookId(
                                    Path.join(Path.dirname(bookFolder), f),
                                ),
                            ),
                    ).size,
                    "Sanity check: every copy should have an id of its own",
                ).toBe(kBookCount);
            });
        },
    );
    page = many.page;
    const times = (opens: { ms: number; each: number[] }) =>
        `${opens.ms} ms (quickest of ${opens.each.join(", ")} ms)`;
    test.info().annotations.push({
        type: "time to open",
        description: `1 book: ${times(one)}; ${kBookCount} books: ${times(many)}`,
    });
    expect(
        many.ms - one.ms,
        `the collection of ${kBookCount} long books took ${times(many)} to open, against ${times(one)} for the collection of one`,
    ).toBeLessThan(slowed(kMoreTimeToOpenMs));

    const books = await listEditableBooks(page);

    for (const n of [11, 7, 19, 3]) {
        const title = copyTitle(n);
        await step(
            `Click the tile of "${title}" and see its preview`,
            async () => {
                const started = Date.now();
                await clickBookTile(page, bookTitled(books, title).id);
                await expectBookInPreview(page, title);
                const ms = Date.now() - started;
                expect(
                    ms,
                    `"${title}" took ${ms} ms to show in the preview`,
                ).toBeLessThan(slowed(kActionMs));
            },
        );
    }

    for (const n of [7, 19, 3]) {
        const title = copyTitle(n);
        await step(`Open "${title}" in the Edit tab`, async () => {
            await switchTab(page, "collection");
            await clickBookTile(page, bookTitled(books, title).id);
            await expectBookInPreview(page, title);
            const started = Date.now();
            await realClick(bookPaneEditButton(page));
            await waitForEditTabShowing(page, title);
            const ms = Date.now() - started;
            expect(
                ms,
                `"${title}" took ${ms} ms to open in the Edit tab`,
            ).toBeLessThan(slowed(kActionMs));
            await waitForEditTabSettled(page);
        });
    }

    await step("Duplicate one book several times", async () => {
        await switchTab(page, "collection");
        const original = bookTitled(books, copyTitle(23));
        await clickBookTile(page, original.id);
        for (let i = 1; i <= 3; i++) {
            const idsBefore = new Set(
                (await listEditableBooks(page)).map((b) => b.id),
            );
            const started = Date.now();
            await chooseFromSelectedBookMenuByTestId(
                page,
                "CollectionTab.BookMenu.DuplicateBook",
            );
            let newIds: string[] = [];
            await expect
                .poll(
                    async () => {
                        newIds = (await listEditableBooks(page))
                            .map((b) => b.id)
                            .filter((id) => !idsBefore.has(id));
                        return newIds.length;
                    },
                    {
                        timeout: slowed(60000),
                        message: `Bloom never added duplicate number ${i} to the collection`,
                    },
                )
                .toBe(1);
            // Bloom's list of books and the tiles drawn from it are updated separately, so the
            // duplicate counts as made only once its tile shows.
            await expect(
                await scrollToBookTile(page, newIds[0]),
                `the Collections tab should show a tile for duplicate number ${i}`,
            ).toBeVisible({ timeout: slowed(60000) });
            const ms = Date.now() - started;
            expect(ms, `duplicate number ${i} took ${ms} ms`).toBeLessThan(
                slowed(kActionMs),
            );
            await clickBookTile(page, original.id);
        }
    });
});
