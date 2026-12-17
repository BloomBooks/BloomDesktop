// Recording a Motion Book as a video in Publish > Audio or Video, from a portrait book and from a
// landscape book: with Motion Book ticked, Bloom plays the book in landscape, so the video it makes
// of either book is wider than it is high.
//
// Automates part of the manual test "Motion Book Video Transitions" (Test Case ID 236). The case
// asks a tester to make videos of Motion Books, portrait and landscape, and to check that the
// pages turn smoothly and that a portrait book reorients to landscape when Motion Book is ticked.
//
// What the test checks of the case's "Verify" line:
// - "[Portrait books reorient to landscape when Motion Book is checked.]": each book records with
//   Motion Book ticked, Bloom finishes the video and says nothing failed, and the video that it
//   made is wider than it is high, for the portrait book as for the landscape one.
//
// Left to a person: that the video moves smoothly from page to page.
//
// The video is read from Bloom's temp folder, where Bloom leaves it until Save... copies it, so
// the test needs no Save As dialog.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import {
    getAudioVideoSettings,
    motionBookCheckbox,
    recordAudioVideo,
    setAudioVideoSettings,
    showAudioVideoPreview,
    tickMotionBook,
} from "../helpers/audioVideoPublish";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { waitForMotionOnPage } from "../helpers/motionTool";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { getMp4VideoSize } from "../helpers/videos";
import {
    frameChange,
    meanBrightness,
    readVideoFrames,
} from "../helpers/videoFrames";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-motion-book",
        languages: ["en"],
        // Publishing as Audio or Video, and the Motion tool, need a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    // A temp folder of Bloom's own, where the test finds the video that Bloom made.
    tempFolderName: "Bloom temp",
});

const L1 = "en";
/** The picture on the first content page, which the Motion tool moves. */
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
/** The text box of a "Basic Text & Image" page. */
const TEXT_GROUP = ".bloom-translationGroup:not(.bloom-imageDescription)";
/**
 * The seconds after which the video turns a page that has no narration. The shortest that the
 * screen offers keeps the recording short.
 */
const PAGE_TURN_DELAY = 1;

/** Every .mp4 file directly in `folder`, which is where Bloom's TempFile puts its videos. */
function videosIn(folder: string): string[] {
    return fs
        .readdirSync(folder)
        .filter((name) => name.toLowerCase().endsWith(".mp4"))
        .map((name) => Path.join(folder, name));
}

for (const orientation of [
    { name: "portrait", layout: "Device16x9Portrait" },
    { name: "landscape", layout: "Device16x9Landscape" },
]) {
    test(`a ${orientation.name} book records as a landscape video with Motion Book ticked [Test Case ID 236]`, async ({
        bloomApp,
        step,
    }) => {
        // Record opens the window that ffmpeg captures, which RecordVideoWindow shows topmost and
        // activated whatever --dont-disturb says, so this would take the developer's keyboard. It
        // runs where Bloom behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
        test.skip(
            launchWithDontDisturb(),
            "The recording window would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
        );
        test.setTimeout(slowed(600000));
        // The Publish tab's destinations are found by their English names, and a fresh Bloom
        // takes the operating system's UI language.
        if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
            await setUiStateViaApi(bloomApp, "en", false);
        const page = bloomApp.page;
        const tempDir = bloomApp.tempDir!;
        const title = `Motion ${orientation.name}`;

        await step(
            `Make a ${orientation.layout} book whose first page has a picture that the Motion tool moves, then a page of text`,
            async () => {
                const bookFolder = await makeBookFromTemplate(
                    page,
                    "Basic Book",
                );
                // Before the title is typed: the title renames the book's folder, and this
                // reopens the book from the folder that it is given.
                await enableToolForBook(page, bookFolder, "motion");
                await typeInGroup(page, ".bookTitle", L1, title);
                await addPage(page, "Basic Text & Image");
                await addPage(page, "Just Text");
                const contentPages = await getContentPages(page);
                expect(
                    contentPages.length,
                    "test setup: the book should have two content pages",
                ).toBe(2);
                await goToPage(page, contentPages[0].id);
                await setPageSize(page, orientation.layout);
                await typeInGroup(page, TEXT_GROUP, L1, "The bird sings.");
                await chooseImageFile(page, PICTURE);
                // The Motion tool gives the picture its start and end rectangles when it opens
                // on the page, which is what makes Bloom offer Motion Book.
                await expandToolByHeader(page, "motion");
                await waitForMotionOnPage(page);
                await goToPage(page, contentPages[1].id);
                await typeInGroup(
                    page,
                    ".bloom-translationGroup",
                    L1,
                    "The bird flies.",
                );
                expect(
                    await getPageSize(page),
                    "test setup: the book should be at the page size it was given",
                ).toBe(orientation.layout);
                // Leave the last page, which makes Bloom write it to the file.
                const cover = (await getPages(page)).find(
                    (p) => !p.isContentPage,
                );
                await goToPage(page, cover!.id);
            },
        );

        await step("Tick Motion Book and record the book", async () => {
            // The page-turn delay is set up through the API; its slider is not what the case
            // tests. Before the screen opens: the screen posts back the settings that it loaded
            // whenever one of its controls changes, such as Motion Book.
            await setAudioVideoSettings(page, {
                pageTurnDelay: PAGE_TURN_DELAY,
                motion: false,
                pageRange: [],
            });
            await showAudioVideoPreview(page);
            expect(
                (await getAudioVideoSettings(page)).pageTurnDelay,
                "test setup: the screen should keep the page-turn delay that the test gave it",
            ).toBe(PAGE_TURN_DELAY);
            await expect(
                await motionBookCheckbox(page),
                "Motion Book should be offered for a book with motion, and start unticked",
            ).not.toBeChecked();
            await tickMotionBook(page);
            expect(
                (await getAudioVideoSettings(page)).pageTurnDelay,
                "Ticking Motion Book should keep the page-turn delay",
            ).toBe(PAGE_TURN_DELAY);
            const videosBefore = new Set(videosIn(tempDir));
            await recordAudioVideo(page);

            // Bloom records the screen into one temp file and copies it, or mixes it with the
            // book's sound, into another, which Play Recording and Save... use: the file that
            // Bloom made last.
            const newVideos = videosIn(tempDir).filter(
                (f) => !videosBefore.has(f),
            );
            expect(
                newVideos,
                `Bloom made no video in its temp folder ${tempDir}`,
            ).not.toEqual([]);
            const finalVideo = newVideos.reduce((a, b) =>
                fs.statSync(a).birthtimeMs >= fs.statSync(b).birthtimeMs
                    ? a
                    : b,
            );
            const size = getMp4VideoSize(fs.readFileSync(finalVideo));
            expect(
                size.width,
                `With Motion Book ticked, a ${orientation.name} book should record in landscape, but the video is ${size.width}x${size.height}`,
            ).toBeGreaterThan(size.height);
            // PROBE (to be replaced): log each frame's change from the one before.
            const video = await readVideoFrames(finalVideo);
            const rows = video.times.map((t, i) => {
                const change =
                    i === 0 ? 0 : frameChange(video.frames[i - 1], video.frames[i]);
                return `${t.toFixed(3)} ${change.toFixed(2)} ${meanBrightness(video.frames[i]).toFixed(0)}`;
            });
            console.log(
                `PROBE ${orientation.name} ${size.width}x${size.height} frames=${rows.length}\n${rows.join("\n")}`,
            );
        });
    });
}
