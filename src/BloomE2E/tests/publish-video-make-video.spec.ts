// Making a video of a book in Publish > Audio or Video: Record makes a recording that Play
// Recording can then play, the "Record These Pages" slider limits the recording to the pages it
// selects, ticking "Motion Book" records the book in landscape and unticking it in portrait, and
// Save... writes the video to an .mp4 file named for the book's title.
//
// Automates part of the manual test "Make video" (Test Case ID 232). The case starts from a book
// downloaded for editing from Bloom Library, which no test can do (AUTOMATION-DEBT.md, "Download
// for Editing cannot be driven"), so the test makes its own book: a Device 16x9 Portrait book whose
// first page has a picture that the Motion tool moves, with two more pages of text.
//
// What the test checks of each of the case's "Verify" lines:
// - "a separate window opens and starts the recording": the recording window is WinForms, which
//   the test cannot see, so it checks the result instead: Bloom finishes the video, says nothing
//   failed, and turns Play Recording on.
// - "the selected pages are recorded": the two pages that the slider chooses are narrated, one
//   for 6.4 s and the other for 9.6 s, and Bloom turns every other page after the 3 s page-turn
//   delay. So the video of the chosen pages lasts 16 s or a little more, where any other two
//   neighboring pages would last about 10 s or 13.5 s.
// - "the file name matches the book title": the name that the Save As dialog suggests is the
//   book's title, and the file saved is a whole MP4 file.
// - "the book records in landscape orientation with motion" / "in Portrait orientation with no
//   motion": the saved video's picture is wider than it is high with Motion Book ticked, and higher
//   than it is wide with it unticked.
//
// Left to a person: smooth, accurate highlighting and scrolling in the preview, closing the
// recording window with its X, that the recording plays accurately and the saved video smoothly
// and with good quality, that image descriptions are heard after the text, that a motion video
// moves and a portrait one highlights sentences, and that the Save As dialog opens in Documents.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { apiGetJson, apiPost, getUiString } from "../helpers/api";
import {
    audioVideoPlayButton,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { waitForMotionOnPage } from "../helpers/motionTool";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { setPageSize } from "../helpers/pageSize";
import { showBloomPubPreview } from "../helpers/publish";
import { realClick } from "../helpers/realClick";
import {
    addNarration,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { getMp4DurationSeconds, getMp4VideoSize } from "../helpers/videos";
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
/** The text box of a "Basic Text & Image" page. */
const TEXT_GROUP = ".bloom-translationGroup:not(.bloom-imageDescription)";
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

/** The Audio or Video screen's settings, as publish/av/settings gives and takes them. */
interface IAudioVideoSettings {
    format: string;
    pageTurnDelay: number;
    pauseAfterNarration: number;
    motion: boolean;
    pageRange: number[];
}

/** The settings that Bloom keeps for recording the selected book's video. */
function getAudioVideoSettings(page: Page): Promise<IAudioVideoSettings> {
    return apiGetJson<IAudioVideoSettings>(page, "publish/av/settings");
}

/** The Audio or Video screen's button with this localization id and English label. */
async function screenButton(page: Page, l10nId: string, english: string) {
    return page.getByRole("button", {
        name: await getUiString(page, l10nId, english),
        exact: true,
    });
}

/**
 * Press Record, wait until Bloom has made the video, check that its progress box reported no
 * problem, close the box, and check that Play Recording came on.
 */
async function recordVideo(page: Page): Promise<void> {
    const record = await screenButton(
        page,
        "PublishTab.RecordVideo.Record",
        "Record",
    );
    await expect(record, "Record is not enabled").toBeEnabled({
        timeout: slowed(60000),
    });
    await record.click();

    // Bloom plays the book in a window of its own while ffmpeg records it, saying what it is doing
    // in a progress box, which offers Close once Bloom is done, whether or not it managed.
    const progressLog = page.getByTestId("progress-box-log");
    const progressDialog = page
        .getByRole("dialog")
        .filter({ has: progressLog });
    const close = progressDialog.getByRole("button", {
        name: await getUiString(page, "Common.Close", "Close"),
        exact: true,
    });
    await expect(close, "Bloom never finished making the video").toBeVisible({
        timeout: slowed(240000),
    });
    const messages = (await progressLog.locator("p").allInnerTexts()).map((m) =>
        m.trim(),
    );
    expect(
        messages.filter((m) => /fail|error|denied/i.test(m)),
        `Making the video reported a problem. The progress box said:\n${messages.join("\n")}`,
    ).toEqual([]);
    await realClick(close);
    await expect(progressDialog, "the progress box did not close").toBeHidden();

    // Play Recording comes on only once Bloom has a whole video to play.
    await expect(
        await screenButton(
            page,
            "PublishTab.RecordVideo.Play",
            "Play Recording",
        ),
        `Bloom has no video to play. The progress box said:\n${messages.join("\n")}`,
    ).toBeEnabled();
}

/**
 * Press Save..., answer the Save As dialog with `filePath`, and return the name that the dialog
 * suggested and the bytes of the video that Bloom saved there. `filePath` must not exist yet.
 */
async function saveVideo(
    page: Page,
    bloomPid: number,
    filePath: string,
): Promise<{ suggested: string; video: Buffer }> {
    const foregroundBefore = await getForegroundWindow();
    await (await screenButton(page, "PublishTab.Save", "Save...")).click();
    const suggested = await answerSaveAsDialog(
        bloomPid,
        filePath,
        slowed(120000),
        foregroundBefore,
    );
    // Bloom copies the video there after the dialog closes (RecordVideoWindow.SaveVideo). The
    // movie header is read only once the copy is whole.
    await expect
        .poll(
            () => {
                if (!fs.existsSync(filePath)) return "no file";
                try {
                    getMp4DurationSeconds(fs.readFileSync(filePath));
                    return "whole";
                } catch (e) {
                    return String(e);
                }
            },
            {
                timeout: slowed(60000),
                message: `Bloom did not finish writing the video at ${filePath}.`,
            },
        )
        .toBe("whole");
    return { suggested, video: fs.readFileSync(filePath) };
}

test("a book records as a video, of only the pages chosen, in landscape with Motion Book ticked and portrait without, and saves under its title [Test Case ID 232]", async ({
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
    const settings = await getAudioVideoSettings(page);
    await apiPost(
        page,
        "publish/av/settings",
        JSON.stringify({
            ...settings,
            pageTurnDelay: PAGE_TURN_DELAY,
            motion: false,
            pageRange: [],
        }),
        "application/json",
    );

    const whole = await step(
        "Record the whole book with Motion Book unticked, and save it",
        async () => {
            await showAudioVideoPreview(page);
            await expect(
                page.getByRole("checkbox", {
                    name: await getUiString(
                        page,
                        "PublishTab.Android.MotionBookMode",
                        "Motion Book",
                    ),
                }),
                "Motion Book should be offered for a book with motion, and start unticked",
            ).not.toBeChecked();
            await recordVideo(page);
            return saveVideo(
                page,
                bloomApp.bloomPid,
                Path.join(outputFolder, "whole book.mp4"),
            );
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
            await recordVideo(page);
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
            await page
                .getByRole("checkbox", {
                    name: await getUiString(
                        page,
                        "PublishTab.Android.MotionBookMode",
                        "Motion Book",
                    ),
                })
                .check();
            await expect
                .poll(async () => (await getAudioVideoSettings(page)).motion, {
                    timeout: slowed(30000),
                    message: "Bloom did not keep Motion Book ticked",
                })
                .toBe(true);
            // A change of Motion Book blanks the preview, which the book must be made again for
            // in its new orientation, until a person presses Preview again; Record waits for it.
            await expect
                .poll(
                    () =>
                        page
                            .frames()
                            .some((f) => f.url().includes("bloomplayer.htm")),
                    {
                        timeout: slowed(30000),
                        message:
                            "The preview did not blank when Motion Book was ticked",
                    },
                )
                .toBe(false);
            await showBloomPubPreview(page);
            await expect(
                audioVideoPlayButton(page),
                "Bloom's Play button under the rebuilt preview never became enabled.",
            ).toBeEnabled({ timeout: slowed(60000) });
            await recordVideo(page);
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
});
