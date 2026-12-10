// Making a video of a sign language book in Publish > Audio or Video. Bloom plays the book in
// Bloom Player while it records the screen, and Bloom Player plays each page's sign language video
// and turns the page only once the video has ended. So a page whose video lasts longer than the
// page-turn delay stays in the recording for the whole of its video.
//
// Automates the manual test "Sign Language Video Books" (Test Case ID 235), whose one step is
// "Make videos of Sign Language books". The test makes a book in a collection that has a sign
// language, with a page whose sign language video lasts 8 s, and records that page as a video, the
// way a person does with the Record button. It checks that Bloom finished the video and said
// nothing failed, and that the video lasts as long as the sign language video: had Bloom Player
// not played the video to its end, the page would have turned after the 3 s page-turn delay.
//
// Left to a person: that the recorded video shows the sign language video playing smoothly, at a
// size that a signer can be read at.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    recordAudioVideo,
    setAudioVideoSettings,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
import {
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import {
    addPageWithVideo,
    getMp4DurationSeconds,
    getVideoFileName,
    readVideoFile,
    videoBoxes,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-sign-language-book",
        languages: ["en"],
        signLanguage: "ase",
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    // Bloom records the video into its temp folder; a folder of its own lets the test find it.
    tempFolderName: "Temp-sign-language-video",
});

const BOOK_TITLE = "Sign Language Video Book";
/** An 8 s video with no sound, much longer than the page-turn delay. */
const LONG_VIDEO = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "videos",
    "long-8s.mp4",
);
/** The seconds after which the video turns a page that has nothing left to play. */
const PAGE_TURN_DELAY = 3;

/** Every MP4 file under `folder`, at any depth. */
function videosUnder(folder: string): string[] {
    return fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".mp4"))
        .map((entry) => Path.join(entry.parentPath, entry.name));
}

test("Bloom records a sign language book as a video, keeping each page until its sign language video has played [Test Case ID 235]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    const tempDir = bloomApp.tempDir!;
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const videoSeconds = await step(
        "Make a book with a page whose sign language video lasts 8 s",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
            await addPageWithVideo(page, LONG_VIDEO);
            const fileName = await getVideoFileName(videoBoxes(page).first());
            // Leave the page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            return getMp4DurationSeconds(
                readVideoFile(await findBookFolder(page, BOOK_TITLE), fileName),
            );
        },
    );
    if (videoSeconds === undefined)
        throw new Error("The book with the sign language video was not made.");
    expect(
        videoSeconds,
        "test setup: the book's sign language video should last much longer than the page-turn delay",
    ).toBeGreaterThan(PAGE_TURN_DELAY + 3);

    const recordedSeconds = await step(
        "Record the page with the sign language video",
        async () => {
            // Only the video page, so that the recording's length is that page's. The page-turn
            // delay is set up through the API; its slider is not what the case tests.
            await setAudioVideoSettings(page, {
                pageTurnDelay: PAGE_TURN_DELAY,
                motion: false,
                pageRange: [1, 1],
            });
            await showAudioVideoPreview(page);
            const videosBefore = new Set(videosUnder(tempDir));
            await recordAudioVideo(page);
            // With no sound to mix in, Bloom's finished video is a copy of the screen recording,
            // so every new video in the temp folder is the recording.
            const recordings = videosUnder(tempDir).filter(
                (f) => !videosBefore.has(f),
            );
            expect(
                recordings,
                `Bloom made no video in its temp folder ${tempDir}`,
            ).not.toEqual([]);
            return Math.max(
                ...recordings.map((f) =>
                    getMp4DurationSeconds(fs.readFileSync(f)),
                ),
            );
        },
    );
    if (recordedSeconds === undefined)
        throw new Error(
            "The page with the sign language video was not recorded.",
        );
    test.info().annotations.push({
        type: "recording",
        description: `${recordedSeconds} s for a ${videoSeconds} s sign language video`,
    });

    // The page stays until its video has ended, then for the page-turn delay, and the recording
    // runs about a second more: in this test's runs an 8 s video made a recording of 12.3 s, and
    // a 2 s video one of 6.2 s. A page that turned after the page-turn delay without waiting for
    // its video would have made a recording of about 4 s. Half a second below the video's length
    // allows for the recording starting a little after the video does, and the upper bound
    // allows a slow machine a few seconds more.
    expect(
        recordedSeconds,
        `The video of the page should last at least its ${videoSeconds} s sign language video, but lasts ${recordedSeconds} s`,
    ).toBeGreaterThan(videoSeconds - 0.5);
    expect(
        recordedSeconds,
        `The video of the page should last about its ${videoSeconds} s sign language video, but lasts ${recordedSeconds} s`,
    ).toBeLessThan(videoSeconds + PAGE_TURN_DELAY + 5);
});
