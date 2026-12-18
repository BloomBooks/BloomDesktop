// The videos that Publish > Audio or Video saves for Facebook and for YouTube are encoded as
// those services ask for uploads, at every page size and orientation.
//
// Automates part of the manual test "Uploaded Video Quality Check" (Test Case ID 238), which asks
// a person to upload videos to Facebook and YouTube, of "at least A5, 16x9, portrait, landscape",
// and to check that they look correct there on desktop and mobile.
//
// What the test checks: one narrated book with a picture is recorded and saved as a Facebook and
// as a YouTube video at each of A5 Portrait, A5 Landscape, Device 16x9 Portrait and Device 16x9
// Landscape. Each saved file is read and held to what both services' published upload settings
// ask (https://support.google.com/youtube/answer/1722171 and
// https://www.facebook.com/help/1041366099316573/): an MP4 whose video is H.264 with 4:2:0
// chroma at 8 bits (yuv420p), whose width and height are even, whose aspect ratio lies between
// 9:16 and 16:9, and which shows 30 frames a second, each frame lasting exactly one of those (no
// frame dropped while recording); whose moov box comes before its media data (YouTube's "Fast
// Start"), and whose tracks have no edit lists; and whose sound is AAC LC in stereo, at 48 kHz
// for YouTube and 44.1 kHz for Facebook. Bloom's own ffmpeg also decodes the whole file without
// an error.
//
// Not checked: a floor on the bitrate. The services' recommended bitrates are for camera video,
// and a book's page, which mostly stands still, needs far less at the same quality. Nor does AAC
// reach its target bitrate on narration, which has silence between sentences.
//
// Left to a person: how Facebook and YouTube show each video after upload, on desktop and on
// mobile, and adding what they find to the video results spreadsheet. That needs accounts on
// both services and their apps, and both services encode the video again after upload.

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { findBloomExe, launchWithDontDisturb } from "../fixtures/launchBloom";
import {
    audioVideoScreenButton,
    recordAudioVideo,
    setAudioVideoSettings,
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
import { kImageDescriptionGroup } from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import { setPageSize } from "../helpers/pageSize";
import {
    addNarration,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import {
    getMp4DurationSeconds,
    getMp4Encoding,
    getMp4VideoFrameTimes,
    type IMp4Encoding,
} from "../helpers/videos";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-video-upload-specs",
        languages: ["en"],
        // Publishing as Audio or Video needs a Pro subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BOOK_TITLE = "Upload Specs Book";
const L1 = "en";
/** The picture on the book's page. */
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
/** The text box of a page that also has a picture. */
const TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;
/** The page sizes and orientations that the case asks for, by layout id. */
const LAYOUTS = [
    "A5Portrait",
    "A5Landscape",
    "Device16x9Portrait",
    "Device16x9Landscape",
];
/** The formats of the Format menu that make a video for an upload service. */
const FORMATS = ["facebook", "youtube"];
/** The frames a second at which Bloom records, and which both services accept. */
const FRAME_RATE = 30;

/**
 * Press Save..., answer the Save As dialog with `filePath`, and return the video's bytes once
 * Bloom has written the whole file there.
 */
async function saveVideo(
    page: Page,
    bloomPid: number,
    filePath: string,
): Promise<Buffer> {
    const foregroundBefore = await getForegroundWindow();
    await (
        await audioVideoScreenButton(page, "PublishTab.Save", "Save...")
    ).click();
    await answerSaveAsDialog(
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
    return fs.readFileSync(filePath);
}

/**
 * Decode the whole video and sound at `filePath` with the ffmpeg that Bloom ships, as a service
 * does after upload, and return what ffmpeg reported as errors ("" when none). That ffmpeg has no null
 * muxer and no raw audio one, so the decoded pictures go to its standard output raw and the
 * decoded sound goes there encoded again as MP3, and nobody reads either.
 */
function decodeErrors(filePath: string): Promise<string> {
    const ffmpeg = Path.join(Path.dirname(findBloomExe()), "ffmpeg.exe");
    return new Promise<string>((resolve, reject) => {
        const child = spawn(
            ffmpeg,
            [
                "-v",
                "error",
                "-i",
                filePath,
                "-map",
                "0:v",
                "-f",
                "rawvideo",
                "pipe:1",
                "-map",
                "0:a",
                "-f",
                "mp3",
                "pipe:1",
            ],
            { stdio: ["ignore", "ignore", "pipe"] },
        );
        let stderr = "";
        child.stderr.on("data", (data: Buffer) => (stderr += data.toString()));
        const timer = setTimeout(() => child.kill(), slowed(120000));
        child.on("error", reject);
        child.on("close", (code) => {
            clearTimeout(timer);
            if (code === 0) resolve(stderr.trim());
            else
                reject(
                    new Error(
                        `${ffmpeg} could not decode ${filePath} (exit code ${code}):\n${stderr}`,
                    ),
                );
        });
    });
}

/**
 * How long a video shows each of its frames, in seconds: the steps between the times at which
 * its frames are shown (getMp4VideoFrameTimes, which applies the reordering that H.264 does), not
 * between the times at which they are decoded.
 */
function getShownDurations(mp4: Buffer): number[] {
    const times = getMp4VideoFrameTimes(mp4);
    return times.slice(1).map((time, i) => time - times[i]);
}

/**
 * Check that a video's encoding is what YouTube's and Facebook's upload specifications ask for.
 * `shownFor` is how long the video shows each frame (getShownDurations). `format` is the Format
 * menu's id ("facebook" or "youtube"). `name` says which video it is, in the messages. Every
 * check is soft, so that one run reports every way in which a video falls short.
 */
function expectUploadableEncoding(
    encoding: IMp4Encoding,
    shownFor: number[],
    format: string,
    name: string,
): void {
    const { video, audio } = encoding;
    expect
        .soft(encoding.topLevelBoxes[0], `${name}: the file should be an MP4`)
        .toBe("ftyp");
    expect.soft(video.codec, `${name}: the video should be H.264`).toBe("avc1");
    expect
        .soft(
            { chromaFormat: video.chromaFormat, bitDepth: video.bitDepth },
            `${name}: the video's pixels should be yuv420p (4:2:0 chroma, 8 bits)`,
        )
        .toEqual({ chromaFormat: 1, bitDepth: 8 });
    expect
        .soft(
            { width: video.width % 2, height: video.height % 2 },
            `${name}: the video's width and height (${video.width} x ${video.height}) should be even`,
        )
        .toEqual({ width: 0, height: 0 });
    const aspect = video.width / video.height;
    expect
        .soft(
            aspect,
            `${name}: the video's aspect ratio (${video.width} x ${video.height}) should be no narrower than 9:16`,
        )
        .toBeGreaterThanOrEqual(9 / 16 - 0.01);
    expect
        .soft(
            aspect,
            `${name}: the video's aspect ratio (${video.width} x ${video.height}) should be no wider than 16:9`,
        )
        .toBeLessThanOrEqual(16 / 9 + 0.01);
    const durations = [...shownFor].sort((a, b) => a - b);
    expect
        .soft(
            durations[Math.floor(durations.length / 2)],
            `${name}: the video should show ${FRAME_RATE} frames a second`,
        )
        .toBeCloseTo(1 / FRAME_RATE, 4);
    expect
        .soft(
            durations.filter(
                (d) =>
                    Math.abs(d * FRAME_RATE - Math.round(d * FRAME_RATE)) >
                    0.001,
            ),
            `${name}: every frame should last a whole number of frames at ${FRAME_RATE} a second`,
        )
        .toEqual([]);
    expect
        .soft(
            durations.filter((d) => d * FRAME_RATE > 1.001).length,
            `${name}: no frame should be dropped, so every frame should last 1/${FRAME_RATE} s (YouTube asks for a constant frame rate)`,
        )
        .toBe(0);
    expect
        .soft(
            encoding.topLevelBoxes.indexOf("moov") <
                encoding.topLevelBoxes.indexOf("mdat"),
            `${name}: the moov box should come before the media data (YouTube's "Fast Start"), but the boxes are ${encoding.topLevelBoxes.join(", ")}`,
        )
        .toBe(true);
    expect
        .soft(
            encoding.tracksWithEditLists,
            `${name}: no track should have an edit list (both services ask for none)`,
        )
        .toEqual([]);
    expect
        .soft(audio, `${name}: the video should have a sound track`)
        .toBeTruthy();
    if (audio) {
        expect
            .soft(
                { codec: audio.codec, audioObjectType: audio.audioObjectType },
                `${name}: the sound should be AAC LC`,
            )
            .toEqual({ codec: "mp4a", audioObjectType: 2 });
        // YouTube recommends 48 kHz, and Facebook 44.1 kHz; both recommend stereo.
        expect
            .soft(
                { channels: audio.channels, sampleRate: audio.sampleRate },
                `${name}: the sound should be stereo at the sample rate that ${format} recommends`,
            )
            .toEqual({
                channels: 2,
                sampleRate: format === "youtube" ? 48000 : 44100,
            });
    }
}

test("the videos saved for Facebook and YouTube at A5 and 16x9, portrait and landscape, are encoded as the services ask for uploads [Test Case ID 238]", async ({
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
    test.setTimeout(slowed(1800000));
    // The Publish tab's destinations are found by their English names, and a fresh Bloom takes
    // the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    const outputFolder = testInfo.outputPath("saved-videos");

    const contentPageId = await step(
        `Make a book titled "${BOOK_TITLE}" with a page that has a picture and a narrated sentence`,
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await typeInGroup(page, ".bookTitle", L1, BOOK_TITLE);
            await addPage(page, "Basic Text & Image");
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "test setup: the book should have one content page",
            ).toBe(1);
            await goToPage(page, contentPages[0].id);
            await typeInGroup(page, TEXT_GROUP, L1, "The bird sings.");
            await chooseImageFile(page, PICTURE);
            await openToolboxWithTalkingBook(page);
            await addNarration(
                page,
                await findBookFolder(page, BOOK_TITLE),
                L1,
            );
            // Leave the page, which makes Bloom write it to the file.
            const cover = (await getPages(page)).find((p) => !p.isContentPage);
            await goToPage(page, cover!.id);
            return contentPages[0].id;
        },
    );
    if (!contentPageId) throw new Error("The book was not made.");
    // A short page-turn delay keeps each recording short. It is set up through the API, since
    // its slider is not what the case tests.
    await setAudioVideoSettings(page, { pageTurnDelay: 1, pageRange: [] });

    for (const layout of LAYOUTS) {
        await step(`Draw the book at ${layout}`, async () => {
            await switchTab(page, "edit");
            await goToPage(page, contentPageId);
            await setPageSize(page, layout);
        });
        for (const format of FORMATS) {
            const name = `${layout} ${format}`;
            await step(
                `Record the ${layout} book for ${format}, save it, and read how it is encoded`,
                async () => {
                    // The format is set through the API, since the Format menu is not what the
                    // case tests (publish-video-all-formats.spec.ts chooses it as a person does).
                    await setAudioVideoSettings(page, { format });
                    await showAudioVideoPreview(page);
                    await recordAudioVideo(page);
                    const folder = Path.join(outputFolder, layout, format);
                    fs.mkdirSync(folder, { recursive: true });
                    const filePath = Path.join(folder, `${BOOK_TITLE}.mp4`);
                    const video = await saveVideo(
                        page,
                        bloomApp.bloomPid,
                        filePath,
                    );
                    const encoding = getMp4Encoding(video);
                    const shownFor = getShownDurations(video);
                    // What the video measured, for a failure's report, with how many frames
                    // were shown for each length of time.
                    const framesShownFor: Record<string, number> = {};
                    for (const d of shownFor)
                        framesShownFor[d.toFixed(4)] =
                            (framesShownFor[d.toFixed(4)] ?? 0) + 1;
                    await testInfo.attach(`${name} encoding`, {
                        body: JSON.stringify(
                            { ...encoding, framesShownFor },
                            null,
                            2,
                        ),
                        contentType: "application/json",
                    });
                    expectUploadableEncoding(encoding, shownFor, format, name);
                    expect
                        .soft(
                            await decodeErrors(filePath),
                            `${name}: Bloom's ffmpeg should decode the whole video without an error`,
                        )
                        .toBe("");
                },
            );
        }
    }
});
