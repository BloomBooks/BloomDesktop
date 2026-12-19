// Several sign language books downloaded from Bloom Library: Bloom lists each one, shows its videos
// when it is selected, makes a book from it that opens in the Edit tab with the videos in place,
// and does not keep growing while a person selects the books made from them one after another.
// Automates the part of the manual test "Download Sign Language Books" (Test Case ID 593) that a
// script can check; how responsive Bloom feels stays with a person.
//
// The case has a tester download several sign language books into a collection, try how
// responsive the Collections tab is with them, and edit them. BL-9845 is what it guards against:
// with two sign language books in a collection, selecting one and then the other, again and
// again, made Bloom's memory climb steadily. So the test selects the books made from the
// downloads in turn, round after round, and checks that the rounds after the first add little
// memory. processMemory.ts reads the memory the way Bloom's Performance tool counts it, after a
// garbage collection in the page.
//
// The test does not check memory while it selects the downloaded books themselves: selecting a
// book in "Books From BloomLibrary.org" adds about 6 MB each time, with or without videos
// (BL-17573).
//
// The books are real sign language books on the sandbox, dev.bloomlibrary.org. Each is downloaded
// by a Bloom started on its bloom:// book order, as Bloom Library's "Download into Bloom" button
// starts one, while the test's Bloom is open, like download-while-bloom-open.spec.ts. The website's
// button and the trip through the system browser are not part of the test. Both Blooms keep their
// per-user data in a folder of the test's, so nothing lands in the person's own "Books from
// BloomLibrary.org".

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    getPages,
    goToPage,
    makeBookFromBookInCollection,
} from "../helpers/bookMaking";
import { findBookHtmlPath } from "../helpers/bookHtml";
import {
    clickBookTile,
    collectionBookPreviewOf,
    expectBookTileSelected,
    readBookId,
} from "../helpers/collection";
import {
    listDownloadedBookIds,
    withBloomOpenForDownloads,
} from "../helpers/downloadedBooks";
import { getProcessTreePrivateMegabytes } from "../helpers/processMemory";
import { getVideoSource, videoBoxes } from "../helpers/videos";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "download-sign-language-books", languages: ["en"] },
});

/**
 * Sign language books on the sandbox (Bloom Library lists them with the "signLanguage" feature),
 * by bookInstanceId.
 */
const kSignLanguageBooks = [
    // "SL Test 2 : all page types, with audio"
    "6e647286-e34d-48f8-8483-04e1e004c4e7",
    // "Sign language"
    "59eb6a36-3ad4-45e7-a30c-b557bdbbab7c",
    // "English title for ASL book"
    "39ce6c56-bf0c-40b8-b816-362e4c7f29be",
];

/** How many times the test selects every book made from the downloads in turn, the first included. */
const ROUNDS = 5;

/**
 * The most private memory, in MB, that rounds 2 to ROUNDS of selecting the books may add to what
 * Bloom used after the first round. While the test selected the books made from the downloads,
 * Bloom never rose more than 20 MB above the first round's reading. The 6 MB per selection of
 * BL-17573 would add 72 MB over those rounds, which this catches.
 */
const MAX_GROWTH_MB = 60;

/** The video files of the book in `bookFolder`, which Bloom keeps in its "video" folder. */
function listVideoFiles(bookFolder: string): string[] {
    const videoFolder = Path.join(bookFolder, "video");
    return fs.existsSync(videoFolder)
        ? fs.readdirSync(videoFolder).filter((name) => /\.mp4$/i.test(name))
        : [];
}

/**
 * The file name in the "video" folder that a video's src names, without the trim fragment
 * (`#t=...`) or query that Bloom may add to it.
 */
function videoFileOfSource(source: string): string {
    return decodeURIComponent(Path.basename(source.replace(/[#?].*$/, "")));
}

/** The video files that the pages of the book in `bookFolder` use, sorted, each once. */
function listVideosUsedByPages(bookFolder: string): string[] {
    const html = fs.readFileSync(findBookHtmlPath(bookFolder), "utf8");
    const used = new Set<string>();
    for (const match of html.matchAll(/<source\b[^>]*\bsrc="([^"]+)"/g))
        used.add(videoFileOfSource(match[1]));
    return [...used].sort();
}

/**
 * Bloom's private memory, in MB, once the page has had its garbage collected. Without the
 * collection, what the browser has not yet freed swings the reading from one round to the next,
 * which hides how much each round kept.
 */
async function getMegabytesAfterGarbageCollection(
    page: Page,
    bloomPid: number,
): Promise<number> {
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send("HeapProfiler.collectGarbage");
    } finally {
        await cdp.detach();
    }
    return getProcessTreePrivateMegabytes(bloomPid);
}

/**
 * Select the book by its tile on the Collections tab, and wait until the tab's preview shows that
 * book with its videos.
 */
async function selectAndExpectVideosInPreview(
    page: Page,
    bookId: string,
): Promise<void> {
    await clickBookTile(page, bookId);
    await expect(
        collectionBookPreviewOf(page, bookId)
            .locator(".bloom-videoContainer video source")
            .first(),
        `the preview of book ${bookId} should show its videos`,
    ).toBeAttached({ timeout: slowed(60000) });
}

test("downloading several sign language books lists them, shows their videos in the preview and the Edit tab, and selecting the books made from them in turn does not keep growing Bloom [Test Case ID 593]", async ({
    bloomApp,
    step,
}) => {
    // Three real downloads, each in a Bloom that starts and stops, the fixture's Bloom restarting,
    // and many rounds of previews of books full of videos.
    test.setTimeout(slowed(1200000));

    await withBloomOpenForDownloads(
        bloomApp,
        async ({ page, downloadBook }) => {
            await switchTab(page, "collection");
            expect(await listDownloadedBookIds(page)).toEqual([]);

            const downloadedFolders: string[] = [];
            await step(
                "Download several sign language books from Bloom Library into a collection",
                async () => {
                    for (const bookId of kSignLanguageBooks) {
                        const folder = await downloadBook(bookId);
                        expect(
                            listVideoFiles(folder),
                            `Sanity check: the book downloaded into ${folder} should be a sign language book, with videos.`,
                        ).not.toEqual([]);
                        await expectBookTileSelected(page, bookId);
                        downloadedFolders.push(folder);
                    }
                    expect((await listDownloadedBookIds(page)).sort()).toEqual(
                        [...kSignLanguageBooks].sort(),
                    );
                },
            );

            await step(
                "Select the downloaded books one after another in the Collections tab",
                async () => {
                    for (const bookId of kSignLanguageBooks)
                        await selectAndExpectVideosInPreview(page, bookId);
                },
            );

            const madeBookIds: string[] = [];
            await step(
                "Edit: make a book from each one and go through its pages",
                async () => {
                    for (const downloaded of downloadedFolders) {
                        const made = await makeBookFromBookInCollection(
                            page,
                            downloaded,
                        );
                        madeBookIds.push(readBookId(made));
                        const used = listVideosUsedByPages(downloaded);
                        expect(
                            used,
                            `Sanity check: the pages of ${Path.basename(downloaded)} should use videos.`,
                        ).not.toEqual([]);

                        // Every page loads in the Edit tab, and between them the pages show every
                        // video that the downloaded book's pages use.
                        const shown = new Set<string>();
                        for (const bookPage of await getPages(page)) {
                            await goToPage(page, bookPage.id);
                            for (const box of await videoBoxes(page).all()) {
                                const source = await getVideoSource(box);
                                if (source)
                                    shown.add(videoFileOfSource(source));
                            }
                        }
                        expect(
                            [...shown].sort(),
                            `The Edit tab should show every video that the pages of ${Path.basename(downloaded)} use.`,
                        ).toEqual(used);
                        for (const file of used)
                            expect(
                                fs.existsSync(Path.join(made, "video", file)),
                                `The book made from ${Path.basename(downloaded)} should have the video file ${file}.`,
                            ).toBe(true);
                    }
                },
            );

            await step(
                "Leave the Edit tab, and select the books made from them one after another (BL-9845)",
                async () => {
                    await switchTab(page, "collection");
                    // The first round warms Bloom up (caches, the preview's code), so it is the
                    // baseline.
                    const megabytesAfterRound: number[] = [];
                    for (let round = 0; round < ROUNDS; round++) {
                        for (const bookId of madeBookIds)
                            await selectAndExpectVideosInPreview(page, bookId);
                        megabytesAfterRound.push(
                            await getMegabytesAfterGarbageCollection(
                                page,
                                bloomApp.bloomPid,
                            ),
                        );
                    }
                    const readings = megabytesAfterRound
                        .map((m) => m.toFixed(0))
                        .join(" -> ");
                    test.info().annotations.push({
                        type: "performance",
                        description: `private MB after each round of selecting the books made from the downloads: ${readings}`,
                    });
                    expect(
                        megabytesAfterRound[ROUNDS - 1] -
                            megabytesAfterRound[0],
                        `MB of private memory added by rounds 2 to ${ROUNDS} (${readings})`,
                    ).toBeLessThan(MAX_GROWTH_MB);
                },
            );
        },
    );
});
