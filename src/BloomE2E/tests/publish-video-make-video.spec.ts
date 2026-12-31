// Making a video of a book in Publish > Audio or Video: the preview highlights each sentence while
// its recording plays and scrolls a long text to keep it in view, reading a picture's description
// after the page's text with the picture highlighted; closing the recording window with its X
// stops the recording; Record makes a recording that Play Recording can then play, the "Record
// These Pages" slider limits the recording to the pages it selects, ticking "Motion Book" records
// the book in landscape with the picture moving and unticking it in portrait with the sentences
// highlighted and nothing moving, and Save... writes the video to an .mp4 file named for the
// book's title, in Documents the first time.
//
// Automates part of the manual test "Make video" (Test Case ID 232). The case starts from books
// downloaded for editing from Bloom Library, which no test can do (AUTOMATION-DEBT.md, "Download
// for Editing cannot be driven"), so the tests make their own books.
//
// What the tests check of each of the case's "Verify" lines:
// - "you see smooth, accurate highlighting and scrolling": in the preview of a Device 16x9
//   Portrait page whose text is too long for its box, Bloom Player highlights the sentences one
//   at a time, in order, each as its own recording starts and for as long as it plays; and it
//   scrolls the box down, never back, through positions in between rather than in one jump, so
//   that each sentence is in view while it is highlighted.
// - "a separate window opens and starts the recording": Record opens the recording window, with
//   a title bar; a whole recording also finishes, Bloom says nothing failed, and Play Recording
//   comes on.
// - "video window closes": the window's X (the command that the X sends) closes it, Bloom shows
//   Record again, and no recording is offered to play.
// - "the selected pages are recorded": the two pages that the slider chooses are narrated, one
//   for 6.4 s and the other for 9.6 s, and Bloom turns every other page after the 3 s page-turn
//   delay. So the video of the chosen pages lasts 16 s or a little more, where any other two
//   neighboring pages would last about 10 s or 13.5 s.
// - "recording plays accurately" and "the video plays smoothly with good video quality": Play
//   Recording plays the video that Save... saves, so the saved videos are measured, frame by
//   frame: no frame is black, and the picture never stands still for longer than 0.2 s while it
//   is changing (a dropped stretch of the recording).
// - "the file name matches the book title. The saved location is \Documents": the name that the
//   Save As dialog suggests is the book's title; the first save, given only a file name, lands in
//   the user's Documents folder, which is where the dialog opened; and the file saved is a whole
//   MP4 file.
// - "image descriptions are heard after the text audio plays, and the picture is highlighted":
//   with Read Image Descriptions on, the preview of an "Image on Bottom" page plays the page's
//   text, then the description, each sentence as its own recording; the picture has Bloom
//   Player's highlight while, and only while, the description is read.
// - "the book records in landscape orientation with motion" / "in Portrait orientation with no
//   motion and sentence highlighting": the video is wider than it is high with Motion Book ticked,
//   and its picture keeps moving through the first page; it is higher than it is wide with Motion
//   Book unticked, nothing on the page with the picture moves, and Bloom Player's highlight
//   color shows while, and only while, a narrated page plays.
//
// Left to a person: how the video and its sound look and sound overall, beyond what these
// measures catch.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import {
    audioVideoScreenButton,
    getAudioVideoSettings,
    motionBookCheckbox,
    playAudioVideoPreviewToTheEnd,
    recordAudioVideo,
    setAudioVideoSettings,
    showAudioVideoPreview,
    tickMotionBook,
} from "../helpers/audioVideoPublish";
import {
    addPage,
    editablePageFrame,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import { waitForMotionOnPage } from "../helpers/motionTool";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { setPageSize } from "../helpers/pageSize";
import {
    closeWindowAsItsCloseButtonDoes,
    findRecordingWindow,
    getRecordingWindowTitles,
    getWindowFrame,
} from "../helpers/recordingWindow";
import {
    addNarration,
    addNarrationToSentences,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import {
    frameChange,
    framesBetween,
    type IVideoFrames,
    kAudioHighlightColor,
    meanBrightness,
    readVideoFrames,
    shareOfColor,
} from "../helpers/videoFrames";
import { getMp4DurationSeconds, getMp4VideoSize } from "../helpers/videos";
import {
    restoreWindowAnimations,
    turnOnWindowAnimations,
} from "../helpers/windowAnimations";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-make-video",
        languages: ["en"],
        // Publishing as Audio or Video, and the Motion tool, need a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Make Video Book";
const L1 = "en";
/** The picture on the first page, which the Motion tool moves. */
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
/** The text box of a page that also has a picture. */
const TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;
/**
 * The seconds after which the video turns a page that has no narration, which sets how long each
 * such page lasts in the video.
 */
const PAGE_TURN_DELAY = 3;
/** The suite's sample narration, and how long it plays. */
const SAMPLE_NARRATION = sampleNarrationFile;
const SAMPLE_SECONDS = 1.6;
/**
 * How many copies of the sample make the narration of the first and of the second content page.
 * They give the two pages that the slider chooses lengths of their own (6.4 s and 9.6 s, beside
 * PAGE_TURN_DELAY for every other page), so that the length of the video of two neighboring pages
 * says which two they were.
 */
const FIRST_PAGE_COPIES = 4;
const SECOND_PAGE_COPIES = 6;
/**
 * The share of a frame's pixels in Bloom Player's highlight color above which the frame shows a
 * highlighted sentence. A highlighted line of the test's books covers about 0.3% of a frame
 * shrunk to 128 pixels across; a frame without one has none.
 */
const HIGHLIGHT_SHARE = 0.001;
/**
 * The longest that a video may hold one frame while its picture is changing, in seconds. Bloom
 * records at 30 frames a second, and a frame or two missed now and then (67 ms or 100 ms) is not
 * seen; a stretch of the recording that is missing shows as a jerk.
 */
const LONGEST_HOLD = 0.2;
/** Under this mean brightness (of 255), a frame is black. */
const BLACK = 20;

/** The user's Documents folder, as Bloom finds it (Environment.SpecialFolder.MyDocuments). */
function getDocumentsFolder(): Promise<string> {
    return new Promise<string>((resolve, reject) =>
        execFile(
            "powershell",
            [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Environment]::GetFolderPath('MyDocuments')",
            ],
            { encoding: "utf8", timeout: slowed(60000) },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        ),
    );
}

/**
 * Press Save..., answer the Save As dialog by typing `typed` (a whole path, or only a file name,
 * which saves in the folder that the dialog shows), and return the name that the dialog suggested
 * and the bytes of the video that Bloom saved at `savedPath`. `savedPath` must not exist yet.
 */
async function saveVideo(
    page: Page,
    bloomPid: number,
    typed: string,
    savedPath: string = typed,
): Promise<{ suggested: string; video: Buffer }> {
    if (fs.existsSync(savedPath))
        throw new Error(`test setup: ${savedPath} exists already.`);
    const foregroundBefore = await getForegroundWindow();
    await (
        await audioVideoScreenButton(page, "PublishTab.Save", "Save...")
    ).click();
    const suggested = await answerSaveAsDialog(
        bloomPid,
        typed,
        slowed(120000),
        foregroundBefore,
    );
    // Bloom copies the video there after the dialog closes (RecordVideoWindow.SaveVideo). The
    // movie header is read only once the copy is whole.
    await expect
        .poll(
            () => {
                if (!fs.existsSync(savedPath)) return "no file";
                try {
                    getMp4DurationSeconds(fs.readFileSync(savedPath));
                    return "whole";
                } catch (e) {
                    return String(e);
                }
            },
            {
                timeout: slowed(60000),
                message: `Bloom did not finish writing the video at ${savedPath}.`,
            },
        )
        .toBe("whole");
    return { suggested, video: fs.readFileSync(savedPath) };
}

/**
 * Check what a person sees when they play `video`: that no frame is black, and that the picture
 * never stands still for longer than LONGEST_HOLD while it is changing. A frame held longer while
 * nothing on the page moves looks the same as a steady picture, so only a hold after which the
 * picture has changed counts. `name` says which video it is, in the messages.
 */
function expectVideoToPlaySmoothly(video: IVideoFrames, name: string): void {
    const darkest = video.frames
        .map((frame, index) => ({
            index,
            brightness: meanBrightness(frame),
        }))
        .sort((a, b) => a.brightness - b.brightness)[0];
    expect(
        darkest.brightness,
        `The ${name} video should have no black frame, but the frame at ${video.times[darkest.index].toFixed(2)} s has a mean brightness of ${darkest.brightness.toFixed(1)}`,
    ).toBeGreaterThan(BLACK);
    const steps = video.times.slice(1).map((time, i) => time - video.times[i]);
    const median = [...steps].sort((a, b) => a - b)[
        Math.floor(steps.length / 2)
    ];
    expect(
        median,
        `The ${name} video should show 30 frames a second, but its frames come every ${median.toFixed(4)} s`,
    ).toBeCloseTo(1 / 30, 3);
    const jerks = steps
        .map((step, i) => ({ step, i }))
        .filter(
            ({ step, i }) =>
                step > LONGEST_HOLD &&
                frameChange(video.frames[i], video.frames[i + 1]) > 0.05,
        )
        .map(
            ({ step, i }) =>
                `${(step * 1000).toFixed(0)} ms at ${video.times[i].toFixed(2)} s`,
        );
    expect(
        jerks,
        `The ${name} video should never hold its picture longer than ${LONGEST_HOLD} s while the picture changes`,
    ).toEqual([]);
}

/** The times, in seconds, of the frames of `video` that show Bloom Player's highlight. */
function highlightedTimes(video: IVideoFrames): number[] {
    return video.frames
        .map((frame, index) => ({ frame, index }))
        .filter(
            ({ frame }) =>
                shareOfColor(frame, kAudioHighlightColor) > HIGHLIGHT_SHARE,
        )
        .map(({ index }) => video.times[index]);
}

test("a book records as a video, of only the pages chosen, in landscape with motion when Motion Book is ticked and in portrait with highlighting when not, the recording window closes with its X, and the video saves under its title in Documents [Test Case ID 232]", async ({
    bloomApp,
    step,
}, testInfo) => {
    // Save... asks for the file in the native Save As dialog, which Windows activates whatever
    // --dont-disturb says, so this would take the developer's keyboard. It runs where Bloom
    // behaves as it does for a user: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
    test.skip(
        launchWithDontDisturb(),
        "The Save As dialog would take the developer's keyboard; set BLOOM_E2E_DONT_DISTURB=0 to run it.",
    );
    test.setTimeout(slowed(900000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const outputFolder = testInfo.outputPath("saved-videos");
    fs.mkdirSync(outputFolder, { recursive: true });

    /**
     * Give the text of the page being shown a narration of `copies` copies of the sample, as a
     * person who recorded it would have, through the Talking Book tool's own sentence ids.
     */
    const narratePage = async (copies: number) => {
        const mp3 = testInfo.outputPath(`narration-${copies}.mp3`);
        fs.writeFileSync(
            mp3,
            Buffer.concat(
                Array(copies).fill(fs.readFileSync(SAMPLE_NARRATION)),
            ),
        );
        // The toolbox may be showing the Motion tool, which marks no sentences.
        await expandToolByHeader(page, "talkingBook");
        await openToolboxWithTalkingBook(page);
        await addNarration(
            page,
            await findBookFolder(page, BOOK_TITLE),
            L1,
            mp3,
        );
    };

    await step(
        `Make a Device 16x9 Portrait book titled "${BOOK_TITLE}" whose first page has a picture that the Motion tool moves, then two pages of text`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            // Before the title is typed: the title renames the book's folder, and this reopens
            // the book from the folder that it is given.
            await enableToolForBook(page, bookFolder, "motion");
            await typeInGroup(page, ".bookTitle", L1, BOOK_TITLE);
            await addPage(page, "Basic Text & Image");
            await addPage(page, "Just Text", 2);
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "test setup: the book should have three content pages",
            ).toBe(3);
            await goToPage(page, contentPages[0].id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(page, TEXT_GROUP, L1, "The bird sings.");
            await chooseImageFile(page, PICTURE);
            // The Motion tool gives the picture its start and end rectangles when it opens on the
            // page, which is what makes Bloom offer Motion Book.
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
            await narratePage(FIRST_PAGE_COPIES);
            await goToPage(page, contentPages[1].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                L1,
                "The bird flies.",
            );
            await narratePage(SECOND_PAGE_COPIES);
            await goToPage(page, contentPages[2].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                L1,
                "The bird rests.",
            );
            // Leave the last page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
        },
    );

    // The page-turn delay is set up through the API; its slider is not what the case tests.
    await setAudioVideoSettings(page, {
        pageTurnDelay: PAGE_TURN_DELAY,
        motion: false,
        pageRange: [],
    });

    const record = await audioVideoScreenButton(
        page,
        "PublishTab.RecordVideo.Record",
        "Record",
    );
    const playRecording = await audioVideoScreenButton(
        page,
        "PublishTab.RecordVideo.Play",
        "Play Recording",
    );

    await step(
        "Press Record, and close the recording window with its X",
        async () => {
            await showAudioVideoPreview(page);
            await expect(
                await motionBookCheckbox(page),
                "Motion Book should be offered for a book with motion, and start unticked",
            ).not.toBeChecked();
            await expect(record, "Record is not enabled").toBeEnabled({
                timeout: slowed(60000),
            });
            // The book is portrait, so on a landscape screen too short for it (as on CI) Bloom
            // records it sideways, under the window's other title.
            const titles = await getRecordingWindowTitles(page);
            await record.click();
            let hwnd = 0;
            await expect
                .poll(
                    async () =>
                        (hwnd = await findRecordingWindow(
                            bloomApp.bloomPid,
                            titles,
                        )),
                    {
                        timeout: slowed(60000),
                        message: `Record did not open a window titled "${titles.join('" or "')}"`,
                    },
                )
                .not.toBe(0);
            expect(
                (await getWindowFrame(hwnd)).hasTitleBar,
                "The recording window should have a title bar, which holds its X",
            ).toBe(true);
            await expect(
                record,
                "Record should be off while the recording window records",
            ).toBeDisabled();
            await closeWindowAsItsCloseButtonDoes(hwnd);
            await expect
                .poll(() => findRecordingWindow(bloomApp.bloomPid, titles), {
                    timeout: slowed(30000),
                    message: "The recording window did not close",
                })
                .toBe(0);
            await expect(
                record,
                "Bloom should offer Record again once the recording window is closed",
            ).toBeEnabled({ timeout: slowed(30000) });
            await expect(
                playRecording,
                "Closing the recording window should leave no recording to play",
            ).toBeDisabled();
        },
    );

    const documents = await getDocumentsFolder();
    // A name of this run's own, so that the test never touches a file of the user's.
    const documentsName = `${BOOK_TITLE} ${Date.now()}.mp4`;
    const whole = await step(
        "Record the whole book with Motion Book unticked, and save it, giving only a file name",
        async () => {
            await recordAudioVideo(page);
            const inDocuments = Path.join(documents, documentsName);
            try {
                return await saveVideo(
                    page,
                    bloomApp.bloomPid,
                    documentsName,
                    inDocuments,
                );
            } finally {
                // Kept with the test's other output, and out of the user's Documents.
                if (fs.existsSync(inDocuments)) {
                    fs.copyFileSync(
                        inDocuments,
                        Path.join(outputFolder, "whole book.mp4"),
                    );
                    fs.rmSync(inDocuments);
                }
            }
        },
    );
    if (!whole) throw new Error("The whole book was not recorded.");
    // Windows leaves the extension out of the box where Explorer hides known extensions.
    expect(
        whole.suggested.replace(/\.mp4$/i, ""),
        "The Save As dialog should suggest the book's title as the video's name",
    ).toBe(BOOK_TITLE);
    const wholeSize = getMp4VideoSize(whole.video);
    expect(
        wholeSize.height,
        `With Motion Book unticked, a portrait book should record in portrait, but the video is ${wholeSize.width}x${wholeSize.height}`,
    ).toBeGreaterThan(wholeSize.width);
    const wholeSeconds = getMp4DurationSeconds(whole.video);

    await step(
        "Play the whole book's video: smooth, with each narrated page highlighted, and nothing moving",
        async () => {
            const video = await readVideoFrames(
                Path.join(outputFolder, "whole book.mp4"),
            );
            expectVideoToPlaySmoothly(video, "whole book's");
            // The cover lasts PAGE_TURN_DELAY and has no narration; the two narrated pages come
            // next, for their narrations' 16 s.
            const highlighted = highlightedTimes(video);
            const narrated =
                (FIRST_PAGE_COPIES + SECOND_PAGE_COPIES) * SAMPLE_SECONDS;
            expect(
                highlighted.length,
                "The portrait video should show the highlight of the sentence being read",
            ).toBeGreaterThan(0);
            expect(
                highlighted[0],
                `The cover has no narration, so nothing should be highlighted in its first ${PAGE_TURN_DELAY - 0.5} s`,
            ).toBeGreaterThan(PAGE_TURN_DELAY - 0.5);
            const highlightedSeconds = highlighted.length / 30;
            expect(
                highlightedSeconds,
                `A sentence should be highlighted for as long as the narrated pages play (${narrated} s), and only then`,
            ).toBeGreaterThan(narrated - 1.5);
            expect(
                highlightedSeconds,
                `A sentence should be highlighted for as long as the narrated pages play (${narrated} s), and only then`,
            ).toBeLessThan(narrated + 2.5);
            // The first content page, with the picture that the Motion tool would move, from just
            // after it is turned to until just before its narration ends: nothing moves.
            const firstPage = framesBetween(
                video,
                highlighted[0] + 0.5,
                highlighted[0] + FIRST_PAGE_COPIES * SAMPLE_SECONDS - 0.5,
            );
            const moved = Math.max(
                ...firstPage.map((i) =>
                    frameChange(video.frames[firstPage[0]], video.frames[i]),
                ),
            );
            expect(
                moved,
                "With Motion Book unticked, the picture on the first page should not move",
            ).toBeLessThan(0.5);
        },
    );

    const slider = page.locator(
        '.MuiSlider-root:has(input[type="range"][data-index="1"])',
    );
    const lastIndex = Number(
        await slider.locator('input[data-index="1"]').getAttribute("max"),
    );
    // The video version of the book has its cover, the three content pages, and maybe end pages.
    expect(
        lastIndex,
        "test setup: the slider should offer at least the cover and the three content pages",
    ).toBeGreaterThanOrEqual(3);
    const pageCount = lastIndex + 1;

    const range = await step(
        "Move the Record These Pages slider to just the first two content pages, record, and save",
        async () => {
            // A person drags the thumbs; the keyboard moves them a page at a time in the same way.
            await slider.locator('input[data-index="0"]').press("ArrowRight");
            const upper = slider.locator('input[data-index="1"]');
            for (let i = lastIndex; i > 2; i--) await upper.press("ArrowLeft");
            await expect
                .poll(
                    async () => (await getAudioVideoSettings(page)).pageRange,
                    {
                        timeout: slowed(30000),
                        message:
                            "Bloom did not keep the pages chosen with the slider",
                    },
                )
                .toEqual([1, 2]);
            await recordAudioVideo(page);
            return saveVideo(
                page,
                bloomApp.bloomPid,
                Path.join(outputFolder, "two pages.mp4"),
            );
        },
    );
    if (!range) throw new Error("The chosen pages were not recorded.");
    const rangeSeconds = getMp4DurationSeconds(range.video);
    // Each page that the slider leaves out takes PAGE_TURN_DELAY seconds off the video. Half that
    // leaves room for the recording starting and stopping a little earlier or later each time.
    const pagesLeftOut = pageCount - 2;
    expect(
        wholeSeconds - rangeSeconds,
        `The video of 2 of the book's ${pageCount} pages lasts ${rangeSeconds} s and the whole book's ${wholeSeconds} s; ` +
            `leaving out ${pagesLeftOut} pages of ${PAGE_TURN_DELAY} s each should have shortened it by about ${pagesLeftOut * PAGE_TURN_DELAY} s`,
    ).toBeGreaterThan(pagesLeftOut * PAGE_TURN_DELAY * 0.5);
    // The two narrated pages and no others. Their narrations last 16 s together, and a narrated
    // page runs a little past its narration (about 0.7 s a page in this test's runs), so the
    // video lasts from 16 s to about 17.5 s. The cover and the first content page would last
    // about 10 s, the second and third content pages about 13.5 s: under the lower bound, which
    // allows 1 s for the recording's unevenness.
    const chosenSeconds =
        (FIRST_PAGE_COPIES + SECOND_PAGE_COPIES) * SAMPLE_SECONDS;
    expect(
        rangeSeconds,
        `The video of the first two content pages should last at least their narrations' ${chosenSeconds} s, but lasts ${rangeSeconds} s`,
    ).toBeGreaterThan(chosenSeconds - 1);
    expect(
        rangeSeconds,
        `The video of the first two content pages should last about their narrations' ${chosenSeconds} s, but lasts ${rangeSeconds} s`,
    ).toBeLessThan(chosenSeconds + 3);

    const motion = await step(
        "Tick Motion Book, record, and save",
        async () => {
            await tickMotionBook(page);
            await recordAudioVideo(page);
            return saveVideo(
                page,
                bloomApp.bloomPid,
                Path.join(outputFolder, "motion.mp4"),
            );
        },
    );
    if (!motion) throw new Error("The motion book was not recorded.");
    const motionSize = getMp4VideoSize(motion.video);
    expect(
        motionSize.width,
        `With Motion Book ticked, the book should record in landscape, but the video is ${motionSize.width}x${motionSize.height}`,
    ).toBeGreaterThan(motionSize.height);

    await step(
        "Play the motion video: smooth, with the picture on the first page moving all the while",
        async () => {
            const video = await readVideoFrames(
                Path.join(outputFolder, "motion.mp4"),
            );
            expectVideoToPlaySmoothly(video, "motion");
            // The slider still chooses the first two content pages, so the video starts on the
            // page with the moving picture, which lasts as long as its narration. The Motion tool
            // slows the picture down at the end of its move, so only the first part is taken.
            const moving = framesBetween(
                video,
                0.3,
                FIRST_PAGE_COPIES * SAMPLE_SECONDS * 0.6,
            );
            expect(
                moving.length,
                "test setup: the motion video should have frames on its first page",
            ).toBeGreaterThan(30);
            expect(
                frameChange(
                    video.frames[moving[0]],
                    video.frames[moving.at(-1)!],
                ),
                "With Motion Book ticked, the picture on the first page should move",
            ).toBeGreaterThan(2);
            // How long the moving picture shows each position: from one frame that changes it to
            // the next. A frame that repeats the one before it (the screen was not repainted in
            // time) holds the picture for one more frame, as a missing frame does.
            // The stretch's first and last frames bound the holds at its ends.
            const changes = [
                moving[0],
                ...moving.filter(
                    (frame) =>
                        frameChange(
                            video.frames[frame - 1],
                            video.frames[frame],
                        ) >= 0.05,
                ),
                moving.at(-1)!,
            ];
            const holds = changes
                .slice(1)
                .map((frame, i) => ({
                    at: video.times[changes[i]],
                    seconds: video.times[frame] - video.times[changes[i]],
                }))
                .filter((hold) => hold.seconds > LONGEST_HOLD)
                .map(
                    (hold) =>
                        `${(hold.seconds * 1000).toFixed(0)} ms at ${hold.at.toFixed(2)} s`,
                );
            expect(
                holds,
                `The moving picture should never stand still for longer than ${LONGEST_HOLD} s`,
            ).toEqual([]);
        },
    );
});

/** Whether the test that is running turned Windows' window animations on, to turn them off again. */
let windowAnimationsTurnedOn = false;
test.afterEach(async ({ bloomApp }) => {
    if (!windowAnimationsTurnedOn) return;
    windowAnimationsTurnedOn = false;
    await restoreWindowAnimations();
    // The worker's later tests get a Bloom whose browsers started with the machine's own setting,
    // as they would have without this test.
    await bloomApp.restart();
});

/** The long text of the preview's first page: too much for its box, so that it must scroll. */
const LONG_SENTENCES = Array.from(
    { length: 18 },
    (_, i) =>
        `Sentence ${i + 1} tells how the little brown bird flew over the green hills to look for its mother.`,
);
/** The text of the page with a described picture, and the description, one sentence each. */
const PICTURE_PAGE_SENTENCES = ["The bird sat on a branch.", "It sang a song."];
const DESCRIPTION = "A small brown bird sits on a branch.";
/** How far ahead of or behind its sentence's recording a highlight may start, in seconds. */
const HIGHLIGHT_MARGIN = 0.3;
/**
 * The same for the first sentence of the preview. Its sound came 0.47 to 0.49 s after its highlight
 * in each of five runs on a developer's machine, in the foreground and under --dont-disturb alike,
 * while every later sentence's came within 0.02 s of its highlight.
 */
const FIRST_SENTENCE_MARGIN = 0.8;
/**
 * How long, in seconds, a scrolling text may stand still and still be in the same move. A smooth
 * scroll moves the text at every frame, a sixtieth of a second apart.
 */
const SCROLL_PAUSE = 0.1;
/** How many pixels of a sentence may stick out of its text box while it counts as in view. */
const IN_VIEW_SLACK = 1;

/** What Bloom Player shows of its narration at one moment of the preview. */
interface IPreviewSample {
    /** Seconds since the page loaded (performance.now). */
    t: number;
    /** The id of the page shown. */
    pageId: string;
    /** The ids of the sentences painted as highlighted (ui-audioCurrent, not held back). */
    painted: string[];
    /** Whether a picture on the page shown has the highlight (ui-audioCurrentImg). */
    pictureHighlighted: boolean;
    /** The file name of the recording that the narration player is playing, or "" when paused. */
    playing: string;
    /** How far the text box of the first painted sentence is scrolled, and how far it can be. */
    scrollTop: number;
    scrollRoom: number;
    /**
     * How many pixels of the first painted sentence lie above or below what its text box shows
     * (0 or less when the whole sentence shows).
     */
    overhang: number;
}

/**
 * Start noting, in the preview, at every frame that the browser paints, what Bloom Player
 * highlights, which recording it plays, and how far the box of the highlighted sentence is
 * scrolled (IPreviewSample), keeping a sample whenever any of them changes. The samples live in
 * the player's document.
 */
async function startSamplingPreview(player: Frame): Promise<void> {
    await player.evaluate(() => {
        const samples: unknown[] = [];
        (window as unknown as { e2eSamples: unknown[] }).e2eSamples = samples;
        let last = "";
        // Bloom Player scrolls a text box that its text overflows itself (with niceScroll, which
        // hides the box's own scroll bar), so the box that scrolls a sentence is its text box.
        const scroller = (element: Element): HTMLElement | null =>
            element.closest<HTMLElement>(".bloom-editable");
        const sample = () => {
            const slide = document.querySelector(".swiper-slide-active");
            const painted = Array.from(
                slide?.querySelectorAll<HTMLElement>(".ui-audioCurrent[id]") ??
                    [],
            ).filter(
                (e) =>
                    !e.classList.contains("ui-suppressHighlight") &&
                    !e.classList.contains("ui-disableHighlight"),
            );
            const audio = document.getElementById(
                "bloom-audio-player",
            ) as HTMLAudioElement | null;
            const box = painted[0] ? scroller(painted[0]) : null;
            let overhang = 0;
            if (painted[0] && box) {
                const r = painted[0].getBoundingClientRect();
                const b = box.getBoundingClientRect();
                overhang = Math.round(
                    Math.max(b.top - r.top, r.bottom - b.bottom),
                );
            }
            const now = {
                pageId: slide?.querySelector(".bloom-page")?.id ?? "",
                painted: painted.map((e) => e.id),
                pictureHighlighted: !!slide?.querySelector(
                    ".ui-audioCurrentImg",
                ),
                // Only once the recording has begun to play: after play() the player is not
                // paused, but the first sound can come a third of a second later.
                playing:
                    audio && !audio.paused && audio.currentTime > 0
                        ? decodeURIComponent(
                              (audio.currentSrc || audio.src)
                                  .split("?")[0]
                                  .split("/")
                                  .pop() ?? "",
                          )
                        : "",
                scrollTop: box ? box.scrollTop : 0,
                scrollRoom: box ? box.scrollHeight - box.clientHeight : 0,
                overhang,
            };
            const key = JSON.stringify(now);
            if (key !== last) {
                last = key;
                samples.push({ t: performance.now() / 1000, ...now });
            }
            requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
    });
}

async function getPreviewSamples(player: Frame): Promise<IPreviewSample[]> {
    return player.evaluate(
        () =>
            (window as unknown as { e2eSamples: IPreviewSample[] }).e2eSamples,
    );
}

/** One sentence's turn at being highlighted: the samples from its first to the next's first. */
interface ITurn {
    id: string;
    samples: IPreviewSample[];
    /** When the next sentence's turn started, or the last sample's time for the last turn. */
    end: number;
}

/** The turns that `samples` show, one for each time a sentence takes the highlight. */
function turnsOf(samples: IPreviewSample[]): ITurn[] {
    const turns: ITurn[] = [];
    for (const s of samples) {
        if (s.painted.length === 0) {
            turns.at(-1)?.samples.push(s);
            continue;
        }
        const current = turns.at(-1);
        if (current && current.id === s.painted.join(" "))
            current.samples.push(s);
        else turns.push({ id: s.painted.join(" "), samples: [s], end: 0 });
    }
    turns.forEach(
        (turn, i) =>
            (turn.end =
                i + 1 < turns.length
                    ? turns[i + 1].samples[0].t
                    : turn.samples.at(-1)!.t),
    );
    return turns;
}

/**
 * How long the ids of a box's sentences must stay the same before the test records them. The
 * toolbox sets a tool up on a page twice, the second time 600 ms after the first
 * (useToolLifecycle.ts), and the second time the Talking Book tool can mark a box again with new
 * ids. A recording made for an id that is gone is no recording: Bloom drops the sentence's markup
 * when it saves the page (Book.RemoveObsoleteAudioMarkup), and the preview then has nothing to
 * play for that box.
 */
const SENTENCE_IDS_QUIET_MS = 1500;

/**
 * Wait until the Talking Book tool has marked each of `sentences` in the `L1` box of the first
 * translation group that `groupSelector` picks, and their ids have stayed the same for
 * SENTENCE_IDS_QUIET_MS, and return those ids.
 */
async function waitForSettledSentenceIds(
    page: Page,
    groupSelector: string,
    sentences: string[],
): Promise<string[]> {
    await waitForSentencesMarked(page, groupSelector, L1, sentences);
    const marked = editablePageFrame(page)
        .locator(groupSelector)
        .first()
        .locator(`.bloom-editable[lang="${L1}"] .audio-sentence[id]`);
    let ids: string[] = [];
    let sameSince = 0;
    await expect
        .poll(
            async () => {
                const now = await marked.evaluateAll((elements) =>
                    elements.map((e) => e.id),
                );
                if (now.join(" ") !== ids.join(" ")) {
                    ids = now;
                    sameSince = Date.now();
                }
                return (
                    ids.length === sentences.length &&
                    Date.now() - sameSince >= SENTENCE_IDS_QUIET_MS
                );
            },
            {
                intervals: [100],
                timeout: slowed(30000),
                message: `The Talking Book tool kept marking the sentences of "${groupSelector}" again with new ids.`,
            },
        )
        .toBe(true);
    return ids;
}

test("the preview highlights each sentence as its recording plays, scrolls a long text smoothly to keep it in view, and reads a picture's description after the text with the picture highlighted [Test Case ID 232]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(900000));
    // Bloom Player scrolls the long text smoothly only where Windows animates controls inside
    // windows, which the nightly's runner seems not to do (helpers/windowAnimations.ts). Its
    // browsers read that when they start, so Bloom starts again after it is turned on.
    windowAnimationsTurnedOn = await turnOnWindowAnimations();
    if (windowAnimationsTurnedOn) await bloomApp.restart();
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const title = "Preview Highlight Book";
    fs.mkdirSync(testInfo.outputDir, { recursive: true });

    const book = await step(
        "Make a Device 16x9 Portrait book with a page of long text and an Image on Bottom page with a described picture, every sentence recorded",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await enableToolForBook(page, bookFolder, "imageDescription");
            await typeInGroup(page, ".bookTitle", L1, title);
            await addPage(page, "Just Text");
            await addPage(page, "Image on Bottom");
            const [longPage, picturePage] = await getContentPages(page);
            const folder = await findBookFolder(page, title);

            await goToPage(page, longPage.id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                L1,
                LONG_SENTENCES.join(" "),
            );
            await expandToolByHeader(page, "talkingBook");
            const longIds = await waitForSettledSentenceIds(
                page,
                ".bloom-translationGroup",
                LONG_SENTENCES,
            );
            await addNarrationToSentences(page, folder, longIds);

            await goToPage(page, picturePage.id);
            await chooseImageFile(page, PICTURE);
            await typeInGroup(
                page,
                TEXT_GROUP,
                L1,
                PICTURE_PAGE_SENTENCES.join(" "),
            );
            await openImageDescriptionTool(page);
            await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);
            await expandToolByHeader(page, "talkingBook");
            const textIds = await waitForSettledSentenceIds(
                page,
                TEXT_GROUP,
                PICTURE_PAGE_SENTENCES,
            );
            const descriptionIds = await waitForSettledSentenceIds(
                page,
                kImageDescriptionGroup,
                [DESCRIPTION],
            );
            await addNarrationToSentences(page, folder, [
                ...textIds,
                ...descriptionIds,
            ]);
            // Leave the page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            const narratedIds = [...longIds, ...textIds, ...descriptionIds];
            const bookFile = Path.join(folder, `${Path.basename(folder)}.htm`);
            await expect
                .poll(
                    () => {
                        const html = fs.readFileSync(bookFile, "utf8");
                        return narratedIds.filter(
                            (id) => !html.includes(`id="${id}"`),
                        );
                    },
                    {
                        timeout: slowed(30000),
                        message:
                            "test setup: the saved book should keep every recorded sentence",
                    },
                )
                .toEqual([]);
            return {
                longPageId: longPage.id,
                picturePageId: picturePage.id,
                longIds,
                textIds,
                descriptionIds,
            };
        },
    );
    if (!book) throw new Error("The book was not made.");

    // The shortest page-turn delay that the screen offers keeps the pages with no narration short.
    await setAudioVideoSettings(page, {
        pageTurnDelay: 1,
        motion: false,
        pageRange: [],
    });

    const player = await step(
        "Show the preview, and turn on Read Image Descriptions",
        async () => {
            const player = await showAudioVideoPreview(page);
            // Bloom Player's red button above the book labels its icon with what it does now:
            // "Read image descriptions" or "Ignore image descriptions". A preview that has no
            // choice from Bloom reads them; a person who finds them ignored presses the button.
            const reading = player.locator(
                "[aria-label='Read image descriptions']",
            );
            const ignoring = player.locator(
                "button:has([aria-label='Ignore image descriptions'])",
            );
            await expect(
                reading.or(ignoring),
                "Bloom Player should offer Read Image Descriptions for a book with a described picture",
            ).toBeVisible({ timeout: slowed(30000) });
            if (await ignoring.isVisible()) await ignoring.click();
            await expect(
                reading,
                "Bloom Player should show that it reads image descriptions",
            ).toBeVisible({ timeout: slowed(15000) });
            return player;
        },
    );
    if (!player) throw new Error("The preview did not show.");

    const samples = await step(
        "Play the preview to its end, noting at every painted frame what is highlighted, playing and scrolled",
        async () => {
            await startSamplingPreview(player);
            await playAudioVideoPreviewToTheEnd(page);
            return getPreviewSamples(player);
        },
    );
    if (!samples) throw new Error("The preview was not played.");
    fs.writeFileSync(
        testInfo.outputPath("preview-samples.json"),
        JSON.stringify(samples, null, 1),
    );
    const turns = turnsOf(samples);
    const expectedOrder = [
        ...book.longIds,
        ...book.textIds,
        ...book.descriptionIds,
    ];

    await step(
        "Check that each sentence is highlighted in order, as its own recording plays and for as long",
        () => {
            expect(
                turns.map((turn) => turn.id),
                "The preview should highlight the sentences one at a time, in the order of the pages, the picture's description after the page's text",
            ).toEqual(expectedOrder);
            turns.forEach((turn, i) => {
                const what = `sentence ${i + 1} of ${turns.length} (${turn.id})`;
                const start = turn.samples[0].t;
                const ownStart = turn.samples.find(
                    (s) => s.playing === `${turn.id}.mp3`,
                );
                const before = samples.filter(
                    (s) => s.t < start && s.playing === `${turn.id}.mp3`,
                );
                expect(
                    ownStart !== undefined || before.length > 0,
                    `${what}: its recording should play while it is highlighted`,
                ).toBe(true);
                const recordingStart = (before[0] ?? ownStart)!.t;
                expect(
                    Math.abs(recordingStart - start),
                    `${what}: the highlight should start with its recording, but they were ${(recordingStart - start).toFixed(2)} s apart`,
                ).toBeLessThan(
                    i === 0 ? FIRST_SENTENCE_MARGIN : HIGHLIGHT_MARGIN,
                );
                // Between two sentences, for a frame or two, the next recording starts before its
                // sentence is painted; those moments show no highlight, so they are left out.
                const others = turn.samples
                    .filter(
                        (s) =>
                            s.painted.length > 0 &&
                            s.playing !== "" &&
                            s.playing !== `${turn.id}.mp3`,
                    )
                    .map((s) => s.playing);
                expect(
                    others,
                    `${what}: no other recording should play while it is highlighted`,
                ).toEqual([]);
                // The last sentence of a page holds its highlight through the page turn.
                const nextOnSamePage =
                    i + 1 < turns.length &&
                    turns[i + 1].samples[0].pageId === turn.samples[0].pageId;
                // From the later of the highlight and the first sound, so that a highlight
                // that came before its sound is not counted as one that stayed too long.
                const shownWithSound =
                    turn.end - Math.max(start, recordingStart);
                // How long the sentence was painted as highlighted: a sample holds until the
                // next one, so a highlight that went away part way through its recording counts
                // only for the time that it showed.
                const paintedSeconds = turn.samples
                    .filter((s) => s.painted.length > 0)
                    .reduce((sum, s) => {
                        const next = samples[samples.indexOf(s) + 1];
                        return sum + (next ? next.t : turn.end) - s.t;
                    }, 0);
                if (nextOnSamePage)
                    expect(
                        paintedSeconds,
                        `${what}: it should stay highlighted for as long as its ${SAMPLE_SECONDS} s recording plays`,
                    ).toBeGreaterThan(SAMPLE_SECONDS - HIGHLIGHT_MARGIN);
                if (nextOnSamePage)
                    expect(
                        shownWithSound,
                        `${what}: it should stay highlighted for as long as its ${SAMPLE_SECONDS} s recording plays`,
                    ).toBeLessThan(SAMPLE_SECONDS + 2 * HIGHLIGHT_MARGIN);
            });
        },
    );

    await step(
        "Check that the long text scrolls down smoothly, keeping each highlighted sentence in view",
        () => {
            const longTurns = turns.filter((turn) =>
                book.longIds.includes(turn.id),
            );
            expect(
                Math.max(
                    ...longTurns.flatMap((t) =>
                        t.samples.map((s) => s.scrollRoom),
                    ),
                ),
                "test setup: the long text should be too long for its box",
            ).toBeGreaterThan(0);
            const inView = (s: IPreviewSample) => s.overhang <= IN_VIEW_SLACK;
            expect(
                longTurns.some((turn) => !inView(turn.samples[0])),
                "test setup: a sentence of the long text should start out of view",
            ).toBe(true);
            longTurns.forEach((turn, i) => {
                const painted = turn.samples.filter(
                    (s) => s.painted.length > 0,
                );
                const start = painted[0].t;
                // A sample is taken only when something changes, so the last one of the turn
                // holds until the next sentence takes over.
                const firstInView = painted.find(inView);
                expect(
                    firstInView && firstInView.t - start < 1,
                    `Long-text sentence ${i + 1} should be scrolled into view within a second of being highlighted; it stuck out of its box by ${JSON.stringify(painted.map((s) => s.overhang))} px`,
                ).toBe(true);
                expect(
                    painted.filter((s) => s.t >= firstInView!.t).every(inView),
                    `Long-text sentence ${i + 1} should stay in view while it is highlighted; it stuck out of its box by ${JSON.stringify(painted.map((s) => s.overhang))} px`,
                ).toBe(true);
            });
            const paintedSamples = longTurns.flatMap((turn) =>
                turn.samples.filter((s) => s.painted.length > 0),
            );
            const positions = paintedSamples.map((s) => s.scrollTop);
            const backwards = positions.filter(
                (top, i) => i > 0 && top < positions[i - 1] - 1,
            );
            expect(
                backwards,
                "The long text should only scroll down while it is read",
            ).toEqual([]);
            // Each move of the text: from where it stood to where it next stands still for longer
            // than SCROLL_PAUSE. A smooth scroll passes through positions in between, a frame or
            // so apart; a jump goes there in one frame, and the next jump comes after a pause.
            const moves: number[][] = [];
            let lastChange = -Infinity;
            paintedSamples.forEach((sample, i) => {
                if (i === 0 || sample.scrollTop === positions[i - 1]) return;
                const move = moves.at(-1);
                if (move && sample.t - lastChange <= SCROLL_PAUSE)
                    move.push(sample.scrollTop);
                else moves.push([positions[i - 1], sample.scrollTop]);
                lastChange = sample.t;
            });
            expect(
                moves.length,
                "test setup: the long text should have scrolled",
            ).toBeGreaterThan(0);
            moves.forEach((move) =>
                expect(
                    move.length,
                    `The text should scroll smoothly, but moved from ${move[0]} to ${move.at(-1)} through only ${JSON.stringify(move)}`,
                ).toBeGreaterThan(2),
            );
        },
    );

    await step(
        "Check that the picture is highlighted while, and only while, its description is read",
        () => {
            const pictureTurns = turns.filter(
                (turn) =>
                    book.textIds.includes(turn.id) ||
                    book.descriptionIds.includes(turn.id),
            );
            for (const turn of pictureTurns) {
                const isDescription = book.descriptionIds.includes(turn.id);
                const painted = turn.samples.filter(
                    (s) => s.painted.length > 0,
                );
                expect(
                    painted.map((s) => s.pictureHighlighted),
                    isDescription
                        ? "The picture should be highlighted while its description is read"
                        : "The picture should not be highlighted while the page's text is read",
                ).toEqual(painted.map(() => isDescription));
            }
        },
    );
});
