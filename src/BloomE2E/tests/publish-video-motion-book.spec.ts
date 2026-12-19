// Recording a Motion Book as a video in Publish > Audio or Video, from a portrait book and from a
// landscape book: with Motion Book ticked, Bloom plays the book in landscape, so the video it makes
// of either book is wider than it is high, and its pages turn smoothly.
//
// Automates part of the manual test "Motion Book Video Transitions" (Test Case ID 236). The case
// asks a tester to make videos of Motion Books, portrait and landscape, and to check that the
// pages turn smoothly and that a portrait book reorients to landscape when Motion Book is ticked.
//
// What the test checks of the case's "Verify" line:
// - "Ensure smooth transition between pages": the video's frames are read with Bloom's own
//   ffmpeg (helpers/videoFrames.ts), and at each page turn, found where one frame differs much
//   from the one before it: the new page slides in over several frames rather than replacing the
//   old one in one frame; no frame of the turn is darker than the pages on either side of it; the
//   frames come evenly, with none missing; and the sliding picture never stands still. The test
//   also shows that these measures catch a cut, by leaving out the middle of the first turn.
// - "[Portrait books reorient to landscape when Motion Book is checked.]": each book records with
//   Motion Book ticked, Bloom finishes the video and says nothing failed, and the video that it
//   made is wider than it is high, for the portrait book as for the landscape one.
//
// Left to a person: whether a turn that passes these measures looks smooth to the eye. The limits
// were set from CI runs of this test, and a person approves them once.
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
    findPageTurns,
    findStallsMidSlide,
    IPageTurn,
    readVideoFrames,
    withoutFramesBetween,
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

/**
 * The largest share of a page turn's whole change that one frame may make. Bloom Player slides the
 * new page in over about 0.3 s, so in the CI runs that this was measured on, the frame that
 * changes most made 0.3 to 0.5 of it; a cut makes all of it in one frame.
 */
const LARGEST_SHARE_OF_TURN = 0.75;
/**
 * How much darker (in mean brightness, of 255) than the darker of the two pages a frame of a turn
 * may be. The page whose picture moves is mostly black, so a dark frame is not wrong in itself;
 * one much darker than both pages is a flash of black between them. The page whose picture moves
 * also gets darker and lighter as the picture moves: in the CI runs, by up to 16 within a turn.
 */
const DARKER_MARGIN = 30;
/**
 * The longest time between two frames of a turn. Bloom records 30 frames a second, but in the CI
 * runs a frame or two was often missed (gaps of up to 81 ms); a longer gap is a dropped stretch.
 */
const LONGEST_GAP = 0.15;
/**
 * The longest that a sliding page may stand still, as for the videos of case 232
 * (publish-video-make-video.spec.ts): a frame or two missed is not seen, a stall of 0.2 s is.
 */
const LONGEST_HOLD = 0.2;

/** A page turn's measures, for messages and the log. */
function describeTurn(turn: IPageTurn): string {
    return `at ${turn.at.toFixed(2)} s: largest step ${turn.largestStep.toFixed(1)} of a whole change of ${turn.whole.toFixed(1)}, brightness ${turn.endsBrightness.map((b) => b.toFixed(0)).join(" to ")} with ${turn.darkest.toFixed(0)} at the darkest, longest gap ${(turn.longestGap * 1000).toFixed(0)} ms, longest hold ${(turn.longestHold * 1000).toFixed(0)} ms`;
}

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

        const finalVideo = await step(
            "Tick Motion Book and record the book",
            async () => {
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
                return finalVideo;
            },
        );

        await step(
            "Play the video: at each page turn the new page slides in, with no cut, no darker frame, no frame missing and no stall",
            async () => {
                if (!finalVideo) throw new Error("The book was not recorded.");
                const video = await readVideoFrames(finalVideo);
                const turns = findPageTurns(video);
                console.log(
                    `TC 236 ${orientation.name} video, ${video.times.length} frames over ${video.times.at(-1)!.toFixed(2)} s; page turns:\n` +
                        turns.map(describeTurn).join("\n"),
                );
                // From the cover to the page whose picture moves, and from that page, on black,
                // to the white page of text: the turns that change the picture most, which every
                // measure below can see.
                expect(
                    turns.length,
                    "The video should show at least the turn to the page whose picture moves and the turn from it",
                ).toBeGreaterThanOrEqual(2);
                // The measures must catch a cut: the same video, with the middle of its first turn
                // left out.
                const cut = findPageTurns(
                    withoutFramesBetween(
                        video,
                        turns[0].at - 0.15,
                        turns[0].at + 0.15,
                    ),
                ).find((turn) => Math.abs(turn.at - turns[0].at) < 0.3);
                expect(
                    cut && cut.largestStep / cut.whole,
                    `test setup: a cut at ${turns[0].at.toFixed(2)} s should change the picture in one frame by more than ${LARGEST_SHARE_OF_TURN} of the turn's whole change`,
                ).toBeGreaterThan(LARGEST_SHARE_OF_TURN);
                for (const turn of turns) {
                    const where = `At the page turn at ${turn.at.toFixed(2)} s (${describeTurn(turn)})`;
                    expect(
                        turn.largestStep,
                        `${where}, the new page should slide in over several frames, not replace the old one in one frame`,
                    ).toBeLessThan(LARGEST_SHARE_OF_TURN * turn.whole);
                    expect(
                        turn.darkest,
                        `${where}, no frame should be darker than the pages on either side of the turn`,
                    ).toBeGreaterThan(
                        Math.min(...turn.endsBrightness) - DARKER_MARGIN,
                    );
                    expect(
                        turn.longestGap,
                        `${where}, the frames should come evenly, 30 a second, with none missing`,
                    ).toBeLessThan(LONGEST_GAP);
                    expect(
                        turn.longestHold,
                        `${where}, the slide should never stand still`,
                    ).toBeLessThan(LONGEST_HOLD);
                }
                // A slide that stops for long enough can show as two turns, with the stop
                // between them, so stops are also looked for over the whole video.
                // That search must catch a stop: the same video, with the frame that changes most in
                // its first turn shown for 0.3 s more.
                const peak = video.times.findIndex(
                    (time) => time >= turns[0].at,
                );
                const stalledFrames = [
                    ...video.frames.slice(0, peak + 1),
                    ...Array(9).fill(video.frames[peak]),
                    ...video.frames.slice(peak + 1),
                ];
                expect(
                    findStallsMidSlide(
                        {
                            ...video,
                            frames: stalledFrames,
                            times: stalledFrames.map((_, i) => i / 30),
                        },
                        undefined,
                        LONGEST_HOLD,
                    ),
                    `test setup: a stop of 0.3 s in the slide at ${turns[0].at.toFixed(2)} s should be found`,
                ).not.toEqual([]);
                expect(
                    findStallsMidSlide(video, undefined, LONGEST_HOLD),
                    "No page should stop in the middle of its slide",
                ).toEqual([]);
            },
        );
    });
}
