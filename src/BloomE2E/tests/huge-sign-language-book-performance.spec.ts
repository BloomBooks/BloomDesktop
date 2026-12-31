// A sign language book of many pages, each with a video of its own: jumping from page to page far
// apart in the page list must keep showing each page's video, and Bloom must not slow down or keep
// growing as it goes.
// Automates the manual test "Huge SL Book Performance" (Test Case ID 671).
//
// The case has a tester open a huge sign language book (a 180-page book on the team's shared
// drive), watch Bloom's speed, and watch for memory that leaks with various operations. BL-10342 is
// what it guards against: in such a book, scrolling the page list to a part of the book far away
// and choosing a page there made Bloom's memory jump each time, until Bloom said it was short of
// memory and stopped showing videos at all. The page list's thumbnails were loading every page's
// video; since then Bloom takes the videos out of the thumbnails (PageListApi's page content).
//
// The test makes its own huge book instead of the shared drive's. It makes one "Video Over Text"
// page from the Sign Language template, puts a video in it through the Sign Language tool as a
// person does, and duplicates that page until the book is long. Duplicating a page copies its video
// file under a new name, so every page has a video file of its own, as in a real sign language
// book. Then it opens the book again from the Collections tab.
//
// "Monitor performance" is checked by numbers the Performance tool also shows: the time each jump
// takes, from clicking the thumbnail to the page being ready to edit, and the private memory of
// Bloom and the processes it started, read after the page's garbage is collected (see
// processMemory.ts). The jumps go in rounds: the later rounds must not be much slower than the
// first, and memory must not keep climbing once the first round has warmed Bloom up. Each jump
// also checks that the page lands showing its own video, and that the page list holds no video in
// its thumbnails. That last check is what catches BL-10342 coming back: with the suite's short
// test video, putting the videos back in the thumbnails changed the memory readings by no more
// than one run differs from the next.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    editBook,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import { bookHtmlPath } from "../helpers/bookHtml";
import { duplicateCurrentPage } from "../helpers/pageList";
import {
    pageListFrame,
    pageThumbnail,
    selectPage,
} from "../helpers/pageThumbnails";
import { getProcessTreePrivateMegabytes } from "../helpers/processMemory";
import {
    addPageWithVideo,
    getVideoSource,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "huge-sign-language-book-performance",
        languages: ["en"],
    },
});

/** How many pages with a video the book has. */
const VIDEO_PAGES = 80;
/** How many jumps each round makes. */
const JUMPS_PER_ROUND = 6;
/** How many rounds of jumps the test makes, the first included. */
const ROUNDS = 4;
/** The most private memory, in MB, that rounds 2 to ROUNDS of jumping may add. */
const MAX_GROWTH_MB = 100;

/**
 * The page to jump to at each step: indexes into the video pages, each about a third of the book
 * away from the one before, so every jump goes to a part of the book that the page list was not
 * showing. Each round goes to different pages.
 */
function jumpTargets(pageCount: number, count: number): number[] {
    const stride = Math.round(pageCount * 0.37);
    return Array.from(
        { length: count },
        (_, i) => ((i + 1) * stride + Math.floor(i / 3)) % pageCount,
    );
}

/** The file name in the "video" folder that a video's src names, without a `#t=` fragment or query. */
function videoFileOfSource(source: string): string {
    return decodeURIComponent(Path.basename(source.replace(/[#?].*$/, "")));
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
 * Check that the page being edited shows its video: its video box names `expectedFile`, and the
 * video has loaded far enough to know how long it is, which a Bloom short of memory never got to
 * (BL-10342's pages showed only the empty video placeholder).
 */
async function expectPageShowsItsVideo(
    page: Page,
    bookPage: IBookPage,
    expectedFile: string,
): Promise<void> {
    const box = videoBoxes(page).first();
    expect(
        videoFileOfSource(await getVideoSource(box)),
        `page ${bookPage.caption} (${bookPage.id}) should show its own video`,
    ).toBe(expectedFile);
    await expect
        .poll(
            () =>
                box
                    .locator("video")
                    .evaluate((video: HTMLVideoElement) => video.duration),
            {
                message: `The video on page ${bookPage.id} never loaded.`,
                timeout: slowed(30000),
            },
        )
        .toBeGreaterThan(0);
}

function average(values: number[]): number {
    return values.reduce((sum, v) => sum + v, 0) / values.length;
}

test("in a huge sign language book, jumping far apart in the page list keeps showing each page's video, keeps videos out of the thumbnails, and Bloom does not slow down or keep growing [Test Case ID 671]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(1500000));
    let bookFolder = "";
    let videoPages: IBookPage[] = [];
    // Which video file each page's box names, by page id.
    const fileOfPage = new Map<string, string>();

    await step(
        `Make a sign language book of ${VIDEO_PAGES} pages, each with a video of its own`,
        async () => {
            bookFolder = await makeBookFromTemplate(page, "Sign Language");
            await addPageWithVideo(page, SHORT_VIDEO);
            await duplicateCurrentPage(page, VIDEO_PAGES - 1);
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            await editBook(page, bookFolder, slowed(120000));
            videoPages = await getContentPages(page);
            expect(
                videoPages.length,
                "Sanity check: the book should have one content page for each video",
            ).toBe(VIDEO_PAGES);
            const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
            for (const p of videoPages) {
                const pageStart = html.indexOf(`id="${p.id}"`);
                const match = /<source\b[^>]*\bsrc="([^"]+)"/.exec(
                    html.slice(pageStart),
                );
                if (pageStart < 0 || !match)
                    throw new Error(
                        `The saved book has no video on page ${p.id}.`,
                    );
                const file = videoFileOfSource(match[1]);
                expect(
                    fs.existsSync(Path.join(bookFolder, "video", file)),
                    `Sanity check: the book should have the video file ${file} of page ${p.id}`,
                ).toBe(true);
                fileOfPage.set(p.id, file);
            }
            expect(
                new Set(fileOfPage.values()).size,
                "Sanity check: no two pages should share a video file",
            ).toBe(VIDEO_PAGES);
            await goToPage(page, videoPages[0].id);
        },
    );

    const targets = jumpTargets(VIDEO_PAGES, JUMPS_PER_ROUND * ROUNDS);
    const secondsPerJump: number[][] = [];
    const megabytesAfterRound: number[] = [];
    for (let round = 0; round < ROUNDS; round++) {
        await step(
            round === 0
                ? "Scroll the page list far away and choose a page there, again and again"
                : `Do it again (round ${round + 1} of ${ROUNDS})`,
            async () => {
                const times: number[] = [];
                for (const index of targets.slice(
                    round * JUMPS_PER_ROUND,
                    (round + 1) * JUMPS_PER_ROUND,
                )) {
                    const target = videoPages[index];
                    const thumbnail = pageThumbnail(page, target.id);
                    const start = Date.now();
                    // The page list draws a thumbnail's content, and the cover that takes its
                    // click, only once it scrolls into view, so scroll there as a person does.
                    // selectPage then clicks it and waits until the page is ready to edit.
                    await thumbnail.scrollIntoViewIfNeeded();
                    await selectPage(page, target.id);
                    times.push((Date.now() - start) / 1000);
                    await expectPageShowsItsVideo(
                        page,
                        target,
                        fileOfPage.get(target.id)!,
                    );
                    // The thumbnail shows the page's content, with its video box, but no video.
                    await expect(
                        thumbnail.locator(".bloom-videoContainer"),
                        "Sanity check: the thumbnail should show the page's video box",
                    ).toHaveCount(1);
                    await expect(
                        pageListFrame(page).locator("#pageGridWrapper video"),
                        "The page list's thumbnails should hold no videos (BL-10342).",
                    ).toHaveCount(0);
                }
                secondsPerJump.push(times);
                megabytesAfterRound.push(
                    await getMegabytesAfterGarbageCollection(
                        page,
                        bloomApp.bloomPid,
                    ),
                );
            },
        );
    }

    await step(
        "Check that Bloom did not slow down or keep growing",
        async () => {
            const averages = secondsPerJump.map(average);
            const readings = megabytesAfterRound.map((m) => m.toFixed(0));
            test.info().annotations.push({
                type: "performance",
                description:
                    `seconds per jump, by round: ${averages.map((a) => a.toFixed(2)).join(", ")}; ` +
                    `private MB after each round: ${readings.join(", ")}`,
            });
            // A cost that grows with each jump makes the last round the slowest. Allow twice the
            // first round's time, and a second more, for an unlucky moment on a busy machine.
            expect(
                averages[ROUNDS - 1],
                `seconds per jump in the last round, against ${averages[0].toFixed(2)} in the first`,
            ).toBeLessThan(averages[0] * 2 + 1);
            // The first round warms Bloom up; after it, the later rounds must not add much.
            expect(
                megabytesAfterRound[ROUNDS - 1] - megabytesAfterRound[0],
                `MB of private memory added by rounds 2 to ${ROUNDS} (${readings.join(" -> ")})`,
            ).toBeLessThan(MAX_GROWTH_MB);
        },
    );
});
