// What an open Bloom does when a book is downloaded from Bloom Library (BL-17523).
//
// Bloom Library's "Download into Bloom" button hands Windows a bloom:// book order, and Windows
// starts a second Bloom.exe on it. That Bloom puts the book in the "Books from BloomLibrary.org"
// collection and exits (download-no-second-instance.spec.ts tests that Bloom). The Bloom that was
// already open watches the collection's folder, and is what these tests are about: on the
// Collections tab it selects the book that arrived, on another tab it leaves the person's work
// alone, and it reports no problem. Before it downloads, the second Bloom writes a test file in
// that folder and deletes it (FolderWriteCheck), which the open Bloom notices too.
//
// The books are real ones that testers keep on the sandbox, dev.bloomlibrary.org. The website's
// button and the trip through the system browser are not part of the tests: they start the second
// Bloom on the order themselves, as Windows does. Both Blooms keep their per-user data in a folder
// of the test's, so nothing lands in the person's own "Books from BloomLibrary.org".

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import {
    prepareDownloadsWhileBloomRuns,
    type IReadingDownload,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import {
    bookOrderForUpload,
    findBooksOnDevServer,
    folderNameOfUploadedBook,
    getLatestUploadBaseUrl,
} from "../helpers/bloomLibraryServer";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    expectBookTileSelected,
    getSelectedBookId,
} from "../helpers/collection";
import {
    listDownloadedBookIds,
    makeDownloadProfile,
    watchForDownloads,
    type IDownloadWatch,
} from "../helpers/downloadedBooks";
import { getTabs, switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "download-while-bloom-open", languages: ["en"] },
});

/** A sandbox book to download, by bookInstanceId: "TC147 Text Languages Test Book". */
const kBookId = "f44843af-abc1-440b-91c2-043e898f00a0";
/** Another: "Source Bubble Test Book 1 (from 6.2.1233 Alpha)". */
const kOtherBookId = "f2760750-e70f-45c8-9d61-ac0c22ee236a";

/** The open Bloom, and how to download books while it is open. */
interface IOpenBloom {
    page: Page;
    watch: IDownloadWatch;
    /** Download the sandbox book, check that the download succeeded, and return its folder. */
    downloadBook: (bookId: string) => Promise<string>;
    /** Start a download of whatever `bookOrder` names, and say what it did. */
    download: (bookOrder: string) => Promise<IReadingDownload>;
}

/** Run `body` with the fixture's Bloom open on its own, empty, collection of downloaded books. */
async function withOpenBloom(
    bloomApp: IBloomApp,
    body: (bloom: IOpenBloom) => Promise<void>,
): Promise<void> {
    // Beside the collection, in the temp folder that the fixture deletes once Bloom has exited.
    const { environment, downloadFolder } = makeDownloadProfile(
        fs.mkdtempSync(
            Path.join(Path.dirname(bloomApp.collectionDir), "profile-"),
        ),
    );
    const page = await bloomApp.restart(undefined, { environment });
    expect(
        fs.existsSync(downloadFolder),
        `Sanity check: Bloom should have made ${downloadFolder} as it started.`,
    ).toBe(true);
    const downloads = prepareDownloadsWhileBloomRuns(bloomApp, environment);
    const watch = await watchForDownloads(bloomApp.httpPort, downloadFolder);
    try {
        await body({
            page,
            watch,
            download: downloads.download,
            downloadBook: async (bookId) => {
                const [book] = await findBooksOnDevServer([bookId]);
                expect(
                    book?.bookInstanceId,
                    "The sandbox should still hold the book that the test downloads.",
                ).toBe(bookId);
                const baseUrl = await getLatestUploadBaseUrl(book);
                const download = await downloads.download(
                    bookOrderForUpload(baseUrl, book.title),
                );
                expect(
                    download.completeMessage,
                    `The download should have succeeded. Its problems: ${download.problems.join("; ")}`,
                ).toBeDefined();
                return Path.join(
                    downloadFolder,
                    folderNameOfUploadedBook(baseUrl),
                );
            },
        });
    } finally {
        watch.stop();
        await downloads.dispose();
    }
}

/** Check that the open Bloom has reported no problem, whether a person would see a dialog or a toast. */
function expectNoProblems(bloomApp: IBloomApp): void {
    expect(
        [
            ...bloomApp.takeWouldBeDialogProblems(),
            ...bloomApp.takeNonFatalProblems(),
        ],
        "The open Bloom should report no problem about the download.",
    ).toEqual([]);
}

test.describe("Downloading a book while Bloom is open", () => {
    // Real downloads, each in a Bloom that starts and stops, and the fixture's Bloom restarting.
    test.beforeEach(() => test.setTimeout(slowed(600000)));

    test("on the Collections tab, Bloom selects each downloaded book and reports no problem", async ({
        bloomApp,
    }) => {
        await withOpenBloom(bloomApp, async ({ page, downloadBook }) => {
            await switchTab(page, "collection");
            expect(await listDownloadedBookIds(page)).toEqual([]);

            for (const bookId of [kBookId, kOtherBookId]) {
                await downloadBook(bookId);
                await expectBookTileSelected(page, bookId);
                expectNoProblems(bloomApp);
            }
            expect((await listDownloadedBookIds(page)).sort()).toEqual(
                [kBookId, kOtherBookId].sort(),
            );
        });
    });

    test("downloading a book again replaces the copy that was there", async ({
        bloomApp,
    }) => {
        await withOpenBloom(bloomApp, async ({ page, downloadBook }) => {
            await switchTab(page, "collection");
            const bookFolder = await downloadBook(kBookId);
            const leftover = Path.join(bookFolder, "from-the-first-copy.txt");
            fs.writeFileSync(leftover, "Only the first copy has this file.");

            expect(await downloadBook(kBookId)).toBe(bookFolder);

            expect(
                fs.existsSync(leftover),
                "The second download should replace the first copy, not add to it.",
            ).toBe(false);
            expect(await listDownloadedBookIds(page)).toEqual([kBookId]);
        });
    });

    test("on the Edit tab, Bloom goes on editing its book and lists the downloaded one", async ({
        bloomApp,
    }) => {
        await withOpenBloom(bloomApp, async ({ page, watch, downloadBook }) => {
            await makeBookFromTemplate(page, "Basic Book");
            const editedBookId = await getSelectedBookId(page);
            expect(editedBookId).toBeDefined();

            await downloadBook(kBookId);
            await watch.waitForNotice(kBookId);

            expect((await getTabs(page)).tabStates.edit).toBe("active");
            await switchTab(page, "collection");
            expect(
                await getSelectedBookId(page),
                "Bloom should still have the book being edited selected.",
            ).toBe(editedBookId);
            expect(await listDownloadedBookIds(page)).toEqual([kBookId]);
            expectNoProblems(bloomApp);
        });
    });

    test("a book that is no longer on Bloom Library gives one message, from the download", async ({
        bloomApp,
    }) => {
        await withOpenBloom(bloomApp, async ({ page, watch, download }) => {
            await switchTab(page, "collection");
            const selectedBefore = await getSelectedBookId(page);

            const failed = await download(
                bookOrderForUpload(
                    "https://s3.amazonaws.com/BloomLibraryBooks-Sandbox/no-such-book/0/No+Such+Book/",
                    "No Such Book",
                ),
            );
            expect(
                failed.completeMessage,
                "Bloom should not say that the download is complete.",
            ).toBeUndefined();
            expect(failed.problems).toHaveLength(1);
            expect(failed.problems[0]).toContain(
                "There was a problem downloading the book.",
            );

            // The open Bloom noticed only the download's test file, which is no book.
            await watch.waitForNotice();
            expect(await listDownloadedBookIds(page)).toEqual([]);
            expect(await getSelectedBookId(page)).toBe(selectedBefore);
            expectNoProblems(bloomApp);
        });
    });
});
