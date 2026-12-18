// Trimming a sign language video with the Sign Language tool's Trim slider: while a person drags
// the slider's end handle, the edited video shows the frame at the end handle, and while they drag
// the start handle, the frame at the start handle. The .bloompub that Bloom then makes carries a
// video that plays for the trimmed length, not the length of the whole video.
//
// Test Case ID 583 ("Trim Sign Language Video"). What the test checks of each of the case's lines:
// - "As you drag the "end" control, you should see the last frame change, ... same for the "start"
//   control": the test drags each handle with the mouse, stops twice on the way, and checks at
//   each stop, with the mouse still down, that the video box's video is at the time the handle
//   shows. That time is the frame that the box shows; how the frame looks is left to a person.
// - "Save the BloomPUB and unzip it": the Save button opens a native save dialog, which no test
//   can answer (AUTOMATION-DEBT.md, "Save commands ask for the file in a plain SaveFileDialog that
//   `nextFileToChoose` does not answer"). The test makes the .bloompub with "Make All BloomPUBs
//   from Collection" instead, which writes the same file with no dialog, and reads it as a zip.
//   That command needs an enterprise subscription, which is why the collection has one.
// - "The length of the video should reflect the trimmed length": the length in the movie header
//   of the .bloompub's one video is the trim's end minus its start.

import type { Locator, Page } from "@playwright/test";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    getBloomPubPageVideos,
    getBloomPubVideos,
    makeAllBloomPubs,
    openMakeAllBloomPubsDialog,
    setMakeAllBloomPubsOption,
} from "../helpers/bulkBloomPub";
import {
    kEnterpriseSubscriptionCode,
    kTestBookshelves,
} from "../helpers/collectionSettings";
import { toolboxFrame } from "../helpers/toolbox";
import {
    addPageWithVideo,
    getMp4DurationSeconds,
    getVideoTrim,
    openTrimSliderOnVideoBox,
    SHORT_VIDEO,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

/** An eight-second video, long enough to trim from both ends. */
const LONG_VIDEO = Path.join(Path.dirname(SHORT_VIDEO), "long-8s.mp4");

test.use({
    collectionSpec: {
        name: "sign-language-trim-video-bloompub",
        languages: ["en"],
        signLanguage: "ase",
        // Make All BloomPUBs from Collection, which makes the .bloompub file, needs it.
        subscriptionCode: kEnterpriseSubscriptionCode,
        // In a collection with no bookshelf, Make All BloomPUBs fails (BL-17197): it tries to make
        // a .bloomshelf file that the dialog cannot turn off. With a bookshelf the test turns it
        // off, since the case is about one book and no bookshelf.
        bookshelf: kTestBookshelves[0],
    },
});

/** The time, in seconds, at which the video in `videoBox` stands. */
async function getVideoCurrentTime(videoBox: Locator): Promise<number> {
    return videoBox
        .locator("video")
        .first()
        .evaluate((video: HTMLVideoElement) => video.currentTime);
}

/** The value, in seconds, that a handle of the Trim slider shows. */
async function getHandleSeconds(handle: Locator): Promise<number> {
    return Number(await handle.getAttribute("aria-valuenow"));
}

/**
 * Drag `handle` of the Trim slider with the mouse, the way a person does: press on it, move to
 * each time in `stops` in turn, and release only after the last. At each stop, with the mouse still
 * down, wait until the handle shows that time and then call `atStop` with it.
 */
async function dragTrimHandle(
    page: Page,
    handle: Locator,
    stops: number[],
    atStop: (seconds: number) => Promise<void>,
): Promise<void> {
    const rail = toolboxFrame(page).locator(".videoTrimSlider .rc-slider-rail");
    const railBox = await rail.boundingBox();
    const handleBox = await handle.boundingBox();
    if (!railBox || !handleBox)
        throw new Error("The Trim slider or its handle is not on the screen.");
    const max = Number(await handle.getAttribute("aria-valuemax"));
    const y = handleBox.y + handleBox.height / 2;
    await page.mouse.move(handleBox.x + handleBox.width / 2, y);
    await page.mouse.down();
    try {
        for (const seconds of stops) {
            await page.mouse.move(
                railBox.x + (railBox.width * seconds) / max,
                y,
                { steps: 10 },
            );
            await expect
                .poll(() => getHandleSeconds(handle), {
                    timeout: slowed(10000),
                    message: `Dragging the Trim slider's handle to ${seconds} seconds did not move it there.`,
                })
                .toBeCloseTo(seconds, 1);
            await atStop(await getHandleSeconds(handle));
        }
    } finally {
        await page.mouse.up();
    }
}

test("dragging the Trim handles shows the frame at each, and the .bloompub's video lasts the trimmed length [Test Case ID 583]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(420000));

    const book = await step(
        "Make a book with a page that has a sign language video",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            const videoPage = await addPageWithVideo(page, LONG_VIDEO);
            return { folder, videoPageId: videoPage.id };
        },
    );
    if (!book) throw new Error("The book was not made.");
    const videoBox = videoBoxes(page).first();

    const handles = await step(
        "Open the Trim slider on the video",
        async () => {
            const start = await openTrimSliderOnVideoBox(page, videoBox);
            const end = toolboxFrame(page).locator(
                ".videoTrimSlider .rc-slider-handle-2",
            );
            expect(
                Number(await end.getAttribute("aria-valuemax")),
                "sanity check: the Trim slider should run to the end of the eight-second video",
            ).toBeCloseTo(8, 0);
            expect(
                await getHandleSeconds(end),
                "sanity check: the untrimmed video's end handle should be at its end",
            ).toBeCloseTo(8, 0);
            return { start, end };
        },
    );
    if (!handles) throw new Error("The Trim slider did not open.");

    const expectVideoAt = (seconds: number, message: string) =>
        expect
            .poll(() => getVideoCurrentTime(videoBox), {
                timeout: slowed(10000),
                message,
            })
            .toBeCloseTo(seconds, 1);

    await step(
        "Drag the end handle: the video shows the frame at the end handle",
        async () => {
            await dragTrimHandle(page, handles.end, [7, 6], (seconds) =>
                expectVideoAt(
                    seconds,
                    `While the end handle was dragged to ${seconds} seconds, the video did not show the frame there.`,
                ),
            );
        },
    );

    await step(
        "Drag the start handle: the video shows the frame at the start handle",
        async () => {
            await dragTrimHandle(page, handles.start, [1, 2], (seconds) =>
                expectVideoAt(
                    seconds,
                    `While the start handle was dragged to ${seconds} seconds, the video did not show the frame there.`,
                ),
            );
        },
    );

    const trim = await step("The video box records the trim", async () => {
        await expect
            .poll(async () => await getVideoTrim(videoBox), {
                timeout: slowed(15000),
                message:
                    "The video box did not record the trim that the handles show.",
            })
            .toEqual({
                start: await getHandleSeconds(handles.start),
                end: await getHandleSeconds(handles.end),
            });
        return (await getVideoTrim(videoBox))!;
    });
    if (!trim) throw new Error("The video was not trimmed.");
    expect(
        trim.end - trim.start,
        "sanity check: the trim should leave about four of the video's eight seconds",
    ).toBeCloseTo(4, 0);

    const made = await step("Make the .bloompub file", async () => {
        await openMakeAllBloomPubsDialog(page);
        await setMakeAllBloomPubsOption(page, "bookshelfFile", false);
        await setMakeAllBloomPubsOption(page, "bloomBundle", false);
        return makeAllBloomPubs(page);
    });
    if (!made) throw new Error("The .bloompub file was not made.");

    await step(
        "Unzip the .bloompub: its video lasts the trimmed length",
        async () => {
            const bloomPubName = `${Path.basename(book.folder)}.bloompub`;
            const bloomPub = made.files.get(bloomPubName);
            if (!bloomPub)
                throw new Error(
                    `Bloom made no ${bloomPubName}. It made: ${[...made.files.keys()].join(", ")}. ` +
                        `The progress box said:\n${made.log}`,
                );
            const videos = getBloomPubVideos(bloomPub);
            expect(
                videos.map((video) => video.name),
                "The .bloompub should carry one video, in its video folder.",
            ).toHaveLength(1);
            const pageVideos = await getBloomPubPageVideos(page, bloomPub);
            expect(
                pageVideos.map((p) => ({
                    pageId: p.pageId,
                    files: p.sources.map((source) => source.split("#")[0]),
                })),
                "Only the video page of the .bloompub should play a video, and it should play the file that the .bloompub carries.",
            ).toEqual([{ pageId: book.videoPageId, files: [videos[0].name] }]);
            const seconds = getMp4DurationSeconds(videos[0].content);
            expect(
                Math.abs(seconds - (trim.end - trim.start)),
                `The .bloompub's video lasts ${seconds} seconds. It should last the trimmed length, ${trim.end - trim.start} seconds (from ${trim.start} to ${trim.end} of the whole video).`,
            ).toBeLessThan(0.15);
        },
    );
});
