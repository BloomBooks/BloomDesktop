// A book whose title is full of characters that are unsafe in a file name still records as a video
// in Publish > Audio or Video, and saves: Save As suggests a name that Windows accepts, made from
// the title with each unsafe character left out, and Bloom writes the whole video there.
//
// Automates the manual test "Video of book with unsafe characters in title" (Test Case ID 237),
// the video twin of "Unsafe Title Bloom Reader" (Test Case ID 395), whose spec this one follows.
// The case's title is typed as the case gives it, "&amp;" included. As BL-9040 notes for the ePUB,
// trouble with such titles showed only with a cover picture, so the book has one.
//
// The case's one "Verify" line, "it creates fine and saves fine", is checked as: Bloom finishes the
// recording and its progress box reports no problem, Play Recording comes on, Save As suggests a
// safe file name, the saved file is a whole MP4 with a picture track, and Bloom reported no problem
// along the way.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import {
    audioVideoScreenButton,
    getAudioVideoRecordingLanguage,
    recordAudioVideo,
    setAudioVideoSettings,
    showAudioVideoPreview,
} from "../helpers/audioVideoPublish";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { findBookFolderById, readBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { getMp4DurationSeconds, getMp4TrackKinds } from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-unsafe-title",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

// The title as the case has it.
const kTitle = "Unsafe ~!@#$%^&amp;*()_-+={}[]|\\:;\"'<>.?/";

// Characters that Windows refuses in a file name, and those that Bloom keeps out of file names
// besides because they trouble Bloom Player, JSON and URLs.
const kWindowsInvalid = '<>:"/\\|?*';
const kBloomUnsafe = "&'{},;()$@";

const kPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);

/** Expect `name` to hold no unsafe character and neither start nor end with a space or period. */
function expectSafeFileName(name: string, what: string): void {
    for (const c of kWindowsInvalid + kBloomUnsafe)
        expect(
            name.includes(c),
            `${what} "${name}" should not hold "${c}".`,
        ).toBe(false);
    expect(
        name,
        `${what} should neither start nor end with a space or a period.`,
    ).toMatch(/^[^\s.](.*[^\s.])?$/);
}

test("A book with an unsafe title records as a video and saves under a safe file name [Test Case ID 237]", async ({
    bloomApp,
    step,
}, testInfo) => {
    // Save... asks for the file in the native Save As dialog, which Windows activates whatever
    // --dont-disturb says, and recording captures the real screen. It runs where Bloom may take
    // the foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
    test.skip(
        launchWithDontDisturb(),
        "Save As takes the foreground, so this runs only where Bloom may take the foreground: on " +
            "CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );
    test.setTimeout(slowed(600000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const collectionDir = bloomApp.collectionDir;
    let bookId = "";

    await step(
        "Make a Basic Book with a cover picture, a page of text and the unsafe title",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            bookId = readBookId(bookFolder);
            await goToPage(page, (await getPages(page))[0].id);
            await chooseImageFile(page, kPicture);
            await typeInGroup(page, ".bookTitle", "en", kTitle);
            await addPage(page, "Just Text", 1);
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "test setup: the book should have one content page",
            ).toBe(1);
            await goToPage(page, contentPages[0].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                "The house stands on the hill.",
            );
            // Leave the page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
        },
    );

    await step("Make a video of it", async () => {
        // A short page-turn delay keeps the recording short; its slider is not what the case tests.
        await setAudioVideoSettings(page, { pageTurnDelay: 2 });
        // Leaving the Edit tab saves the book, and Bloom renames its folder after the new title.
        await showAudioVideoPreview(page);
        await expect
            .poll(
                () => Path.basename(findBookFolderById(collectionDir, bookId)),
                {
                    timeout: slowed(60000),
                    message:
                        "Bloom should have renamed the book's folder after its new title.",
                },
            )
            .toMatch(/^Unsafe/);
        await recordAudioVideo(page);
    });

    const saveFolder = testInfo.outputPath("saved-video");
    fs.mkdirSync(saveFolder, { recursive: true });
    const savedPath = Path.join(saveFolder, "unsafe title video.mp4");

    await step(
        "Save the video: Save As suggests a safe file name, and Bloom writes the whole video there",
        async () => {
            const recordingLanguage =
                await getAudioVideoRecordingLanguage(page);
            const foregroundBefore = await getForegroundWindow();
            await (
                await audioVideoScreenButton(page, "PublishTab.Save", "Save...")
            ).click();
            const suggested = await answerSaveAsDialog(
                bloomApp.bloomPid,
                savedPath,
                slowed(120000),
                foregroundBefore,
            );
            // Windows leaves ".mp4" out of the box where Explorer hides known extensions.
            const suggestedBase = suggested.replace(/\.mp4$/i, "");
            expect(
                suggestedBase,
                `Save As should suggest a name made from the title (recording language: ${recordingLanguage ?? "none"}).`,
            ).toMatch(/^Unsafe/);
            expectSafeFileName(
                suggestedBase,
                `The name Save As suggested (recording language: ${recordingLanguage ?? "none"})`,
            );
            // Bloom copies the video there after the dialog closes (RecordVideoWindow.SaveVideo).
            // The movie header is read only once the copy is whole.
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
            const video = fs.readFileSync(savedPath);
            expect(
                getMp4TrackKinds(video),
                "The saved video should have a picture track.",
            ).toContain("vide");
            expect(
                getMp4DurationSeconds(video),
                "The saved video should last some seconds: the cover and the page of text.",
            ).toBeGreaterThan(1);
        },
    );

    // Under --e2e Bloom reports a problem with NonFatalProblem only on stderr.
    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom should have made and saved the video without reporting a problem.",
    ).toEqual([]);
});
