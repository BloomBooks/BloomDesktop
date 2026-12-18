// Put a video into a video box on the page being edited.
//
// The production route is: click the video box, which switches the toolbox to the Sign Language
// tool; open that tool's Advanced section; press Import; choose a file in a native file picker;
// Bloom then copies and re-encodes the file into the book's video folder behind a progress dialog,
// and puts the result in the box.
//
// A test can drive all of that except the picker, which would hang the run (see E2eTestingApi's
// nextFileToChoose). So instead of skipping the route, the picker alone is
// removed: e2e/nextFileToChoose arms Bloom with the path the picker would have returned, and the
// next file chooser Bloom opens (here, the Sign Language tool's) answers with it rather than
// putting up a dialog. Everything after that -- the re-encode, the progress dialog, the copy into
// the book, the update of the box, the save -- runs exactly as it does for a person. Only Bloom
// under --e2e will accept the arming call; see E2eTestingApi.cs and BloomOpenFileDialog.cs. The
// same hook answers every other file or folder chooser in Bloom, so a helper for importing a
// spreadsheet or choosing an image file arms it the same way.

import { expect, type Locator, type Page } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { apiPost } from "./api";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    getShownPageId,
    type IBookPage,
    waitForEditTabSettled,
} from "./bookMaking";
import { clickCanvasElementMenuItem } from "./canvasElements";
import { markEditablePage, waitForEditablePageReload } from "./pageThumbnails";
import { expectExpandedTool, toolboxFrame } from "./toolbox";
import { confirmRecycleBox } from "./winformsConfirmRecycle";
import { slowed } from "../fixtures/slowMode";

/** A one-second, 160x120 video that ships with the suite, for filling a video box. */
export const SHORT_VIDEO = Path.join(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "videos",
    "short.mp4",
);

/** Every video box on the page being edited. */
export function videoBoxes(page: Page): Locator {
    return editablePageFrame(page).locator(".bloom-videoContainer");
}

/**
 * Put the video file at `filePath` into `videoBox`, through the Sign Language tool, and wait until
 * the box shows it.
 *
 * `videoBox` is the `.bloom-videoContainer` to fill; see videoBoxes for every one on the page.
 * Bloom re-encodes the file, so this takes a few seconds even for a one-second video, and the file
 * that ends up in the book is not byte-for-byte the one passed in.
 */
export async function chooseVideoFile(
    page: Page,
    videoBox: Locator,
    filePath: string,
): Promise<string> {
    if (!fs.existsSync(filePath))
        throw new Error(`There is no video file at ${filePath}.`);
    await apiPost(
        page,
        "e2e/nextFileToChoose",
        Path.resolve(filePath),
        "text/plain",
    );

    // Clicking the box is what takes Bloom to the Sign Language tool, and it is also what tells the
    // tool which box to import into, so it cannot be skipped by opening the tool directly.
    await openSignLanguageToolOnVideoBox(page, videoBox);
    await openSignLanguageAdvancedSection(page);
    await toolboxFrame(page).locator("#videoImport").click();
    return waitForVideoInBox(videoBox, filePath);
}

/**
 * Put the video file at `filePath` into the video box of the selected canvas element, with the
 * "Choose Video from your Computer..." command of the element's "..." menu, and wait until the box
 * shows it. This is how a person fills a video on a Canvas page, where clicking the box selects
 * the element rather than opening the Sign Language tool.
 *
 * Once the box shows the video, Bloom saves the page and rebuilds it (doVideoCommand in
 * bloomVideo.ts calls saveChangesAndRethinkPage). This waits for the rebuilt page and returns the
 * src that it shows. The src first put in the box carries a cache-busting
 * bloomVideoTransientTimestamp, which the save leaves out, so only the rebuilt page's src stays the
 * same for the rest of a test.
 */
export async function chooseVideoFileFromCanvasMenu(
    page: Page,
    videoBox: Locator,
    filePath: string,
): Promise<string> {
    if (!fs.existsSync(filePath))
        throw new Error(`There is no video file at ${filePath}.`);
    const pageId = await getShownPageId(page);
    if (!pageId)
        throw new Error(
            "The page in the Edit tab has no id, so its rebuild after the import cannot be awaited.",
        );
    await apiPost(
        page,
        "e2e/nextFileToChoose",
        Path.resolve(filePath),
        "text/plain",
    );
    await markEditablePage(page);
    await clickCanvasElementMenuItem(
        page,
        "EditTab.Toolbox.ComicTool.Options.ChooseVideo",
    );
    // The rebuild comes only after the import, which Bloom re-encodes with ffmpeg, so allow this
    // wait as long as waitForVideoInBox allows the import.
    await waitForEditablePageReload(page, pageId, slowed(120000));
    await waitForEditTabSettled(page);
    return waitForVideoInBox(videoBox, filePath);
}

/**
 * Wait until Bloom has put the imported `filePath` into `videoBox`, and return the video's src.
 */
async function waitForVideoInBox(
    videoBox: Locator,
    filePath: string,
): Promise<string> {
    const source = videoBox.locator("video source");
    await expect
        .poll(
            async () =>
                (await source.count()) > 0
                    ? ((await source.first().getAttribute("src")) ?? "")
                    : "",
            {
                timeout: slowed(120000),
                message:
                    `Importing ${Path.basename(filePath)} never put a video in the box. Bloom ` +
                    `re-encodes the file with ffmpeg, so this is slow, but not this slow.`,
            },
        )
        .not.toBe("");
    await expect(
        videoBox,
        "The video box still says it has no video selected.",
    ).not.toHaveClass(/bloom-noVideoSelected/, { timeout: slowed(30000) });
    return (await source.first().getAttribute("src")) ?? "";
}

/**
 * Delete the video in `videoBox` with the Delete command of the Sign Language tool, the way a
 * person does: click the box, which opens the tool on that video, open the tool's Advanced
 * section, press Delete, and answer Delete in the box where Bloom asks whether to move the video to
 * the Recycle Bin. Waits until the video box says it has no video.
 *
 * That box is a native WinForms window, which helpers/winformsConfirmRecycle.ts answers over UI
 * Automation; `bloomPid` is the Bloom that shows it (bloomApp.bloomPid).
 */
export async function deleteVideo(
    page: Page,
    bloomPid: number,
    videoBox: Locator,
): Promise<void> {
    await expect(
        videoBox,
        "There is no video in the box to delete.",
    ).not.toHaveClass(/bloom-noVideoSelected/);
    await openSignLanguageToolOnVideoBox(page, videoBox);
    await openSignLanguageAdvancedSection(page);
    const toolbox = toolboxFrame(page);
    // The tool turns Delete on only once it has read the selected video and is idle.
    await expect(
        toolbox.locator("#deleteRecordingWrapper"),
        "The Sign Language tool never turned on its Delete command for the selected video.",
    ).not.toHaveClass(/\bdisabled\b/, { timeout: slowed(30000) });
    await toolbox.locator("#videoDelete").click();
    await confirmRecycleBox(bloomPid, slowed(30000));
    await expect(
        videoBox,
        "Pressing Delete never took the video out of the box.",
    ).toHaveClass(/bloom-noVideoSelected/, { timeout: slowed(30000) });
    await expect(videoBox.locator("video")).toHaveCount(0);
}

/**
 * Press the Sign Language tool's "Show in Folder" command for the video in `videoBox`, the way a
 * person does: click the box, which opens the tool on that video, open the tool's Advanced section,
 * and press Show in Folder. Bloom then opens the book's video folder in File Explorer with the
 * video selected; helpers/fileExplorer.ts reads and closes that window.
 */
export async function showVideoInFolder(
    page: Page,
    videoBox: Locator,
): Promise<void> {
    await expect(
        videoBox,
        "There is no video in the box to show.",
    ).not.toHaveClass(/bloom-noVideoSelected/);
    await openSignLanguageToolOnVideoBox(page, videoBox);
    await openSignLanguageAdvancedSection(page);
    const toolbox = toolboxFrame(page);
    // The tool turns Show in Folder on only once it has read the selected video and is idle.
    await expect(
        toolbox.locator("#showInFolderWrapper"),
        "The Sign Language tool never turned on its Show in Folder command for the selected video.",
    ).not.toHaveClass(/\bdisabled\b/, { timeout: slowed(30000) });
    await toolbox.locator("#showInFolder").click();
}

/**
 * Record a video into `videoBox` with the Sign Language tool's record button, the way a person
 * does: click the box (which opens the tool and turns the camera on), press record, wait out the
 * three-second countdown and about a second of recording, press stop, and wait until the box
 * shows the recording. Returns its source.
 *
 * Needs a Bloom launched with a fake camera, test.use({ fakeCamera: true }): otherwise Bloom
 * refuses the camera under --e2e and the record button never comes on.
 */
export async function recordVideo(
    page: Page,
    videoBox: Locator,
): Promise<string> {
    await openSignLanguageToolOnVideoBox(page, videoBox);
    return recordWithOpenSignLanguageTool(page, videoBox);
}

/**
 * Record a video into `videoBox` with the Sign Language tool that is already open on it: press
 * record, wait out the countdown and about a second of recording, press stop, and wait until the
 * box shows the recording. Returns its source. recordVideo opens the tool by clicking the box
 * first; this is for a test that opened it another way, such as a canvas video's "Record
 * yourself..." button.
 *
 * Needs a Bloom launched with a fake camera, as recordVideo does.
 */
export async function recordWithOpenSignLanguageTool(
    page: Page,
    videoBox: Locator,
): Promise<string> {
    const before = await getVideoSource(videoBox);
    const toolbox = toolboxFrame(page);
    const recordButton = toolbox.locator("#videoToggleRecording");
    await expect(
        recordButton,
        "The Sign Language tool's record button never came on: the camera did not start. Was Bloom " +
            "launched with test.use({ fakeCamera: true })?",
    ).toHaveClass(/\benabled\b/, { timeout: slowed(30000) });
    await recordButton.click();
    await expect(
        recordButton,
        "Pressing record never started recording.",
    ).toHaveClass(/\brecordingNow\b/, { timeout: slowed(15000) });
    // A second of recording: the tool's own clock says when.
    await expect(toolbox.locator("#timeWrapper")).toHaveText(
        /\d:(0[1-9]|[1-5]\d)\s*$/,
        { timeout: slowed(15000) },
    );
    await recordButton.click();
    const source = videoBox.locator("video source");
    await expect
        .poll(
            async () =>
                (await source.count()) > 0
                    ? ((await source.first().getAttribute("src")) ?? "")
                    : "",
            {
                timeout: slowed(120000),
                message: "The recording never went into the video box.",
            },
        )
        .not.toBe(before);
    await expect(videoBox).not.toHaveClass(/bloom-noVideoSelected/, {
        timeout: slowed(30000),
    });
    return (await source.first().getAttribute("src")) ?? "";
}

/**
 * Click `videoBox`, which opens the Sign Language tool on its video, and wait for the tool's Trim
 * slider. Returns the slider's start handle, which the arrow keys move a tenth of a second a step.
 */
export async function openTrimSliderOnVideoBox(
    page: Page,
    videoBox: Locator,
): Promise<Locator> {
    await openSignLanguageToolOnVideoBox(page, videoBox);
    const startHandle = toolboxFrame(page).locator(
        ".videoTrimSlider .rc-slider-handle-1",
    );
    await expect(
        startHandle,
        "The Sign Language tool never showed its Trim slider. It shows one only once it has read the selected video's length.",
    ).toBeVisible({ timeout: slowed(30000) });
    return startHandle;
}

/**
 * Trim the start of the video in `videoBox` with the Sign Language tool's Trim slider: click the
 * box, which opens the tool on that video, then move the slider's start handle `tenthsOfASecond`
 * steps to the right with the arrow key (one step is a tenth of a second). Waits until the box's
 * video starts that much later than it did, and returns its trim.
 */
export async function trimVideoStart(
    page: Page,
    videoBox: Locator,
    tenthsOfASecond: number,
): Promise<IVideoTrim> {
    const startBefore = (await getVideoTrim(videoBox))?.start ?? 0;
    const startHandle = await openTrimSliderOnVideoBox(page, videoBox);
    for (let i = 0; i < tenthsOfASecond; i++)
        await startHandle.press("ArrowRight");
    const expectedStart = startBefore + tenthsOfASecond / 10;
    await expect
        .poll(async () => (await getVideoTrim(videoBox))?.start, {
            timeout: slowed(15000),
            message: `Moving the Trim slider's start handle ${tenthsOfASecond} steps did not trim the video's start to ${expectedStart} seconds.`,
        })
        .toBeCloseTo(expectedStart, 5);
    return (await getVideoTrim(videoBox))!;
}

/** Where a trimmed video starts and ends, in seconds from the start of the whole video. */
export interface IVideoTrim {
    start: number;
    end: number;
}

/**
 * The trim of the video in a box, or undefined when the video plays whole. Bloom records a trim as
 * a `#t=start,end` fragment on the video's src.
 */
export async function getVideoTrim(
    videoBox: Locator,
): Promise<IVideoTrim | undefined> {
    const match = /#t=([\d.]+),([\d.]+)/.exec(await getVideoSource(videoBox));
    if (!match) return undefined;
    return { start: Number(match[1]), end: Number(match[2]) };
}

/**
 * The file name of the video in a box, or "" when the box has no video. Leaves out the trim, and
 * the timestamp query Bloom puts on a video just imported so that the browser reloads it.
 */
export async function getVideoFileName(videoBox: Locator): Promise<string> {
    const source = await getVideoSource(videoBox);
    return decodeURIComponent(source.split(/[?#]/)[0].split("/").pop() ?? "");
}

/** The bytes of one of a book's video files, by the name getVideoFileName gives. */
export function readVideoFile(bookFolder: string, fileName: string): Buffer {
    return fs.readFileSync(Path.join(bookFolder, "video", fileName));
}

/**
 * The kind of each track in an MP4 file, in the order the file lists them: "vide" for a video
 * track, "soun" for a sound track, and so on. They are the handler types of the file's `trak`
 * boxes (ISO/IEC 14496-12, `moov/trak/mdia/hdlr`), which is what ffprobe reads to say whether a
 * file has audio. Throws when `mp4` holds no `moov` box, since that is not an MP4 file at all.
 */
export function getMp4TrackKinds(mp4: Buffer): string[] {
    const moov = findMp4Boxes(mp4, 0, mp4.length, "moov");
    if (moov.length === 0)
        throw new Error("The file has no moov box, so it is not an MP4 file.");
    const kinds: string[] = [];
    // After the version and flags (4 bytes) and pre_defined (4 bytes).
    for (const trak of findMp4Boxes(mp4, moov[0].start, moov[0].end, "trak"))
        for (const mdia of findMp4Boxes(mp4, trak.start, trak.end, "mdia"))
            for (const hdlr of findMp4Boxes(mp4, mdia.start, mdia.end, "hdlr"))
                kinds.push(
                    mp4.toString("latin1", hdlr.start + 8, hdlr.start + 12),
                );
    return kinds;
}

/** The `moov` box of an MP4 file; throws when there is none, since that is not an MP4 file. */
function getMp4Movie(mp4: Buffer): { start: number; end: number } {
    const moov = findMp4Boxes(mp4, 0, mp4.length, "moov");
    if (moov.length === 0)
        throw new Error("The file has no moov box, so it is not an MP4 file.");
    return moov[0];
}

/**
 * How long an MP4 file plays, in seconds: the duration in its movie header (`moov/mvhd`), divided
 * by the header's timescale (ISO/IEC 14496-12). This is the length that a player shows.
 */
export function getMp4DurationSeconds(mp4: Buffer): number {
    const moov = getMp4Movie(mp4);
    const mvhd = findMp4Boxes(mp4, moov.start, moov.end, "mvhd")[0];
    if (!mvhd) throw new Error("The MP4 file has no movie header (mvhd).");
    // After the version (1 byte) and flags (3): the creation and modification times, then the
    // timescale and the duration. Version 1 gives the times and the duration 8 bytes each.
    if (mp4.readUInt8(mvhd.start) === 1)
        return (
            Number(mp4.readBigUInt64BE(mvhd.start + 24)) /
            mp4.readUInt32BE(mvhd.start + 20)
        );
    return (
        mp4.readUInt32BE(mvhd.start + 16) / mp4.readUInt32BE(mvhd.start + 12)
    );
}

/**
 * The width and height in pixels at which an MP4 file's video track is shown: the last two fields
 * of the track's header (`moov/trak/tkhd`), each a 16.16 fixed-point number. Throws when the file
 * has no video track.
 */
export function getMp4VideoSize(mp4: Buffer): {
    width: number;
    height: number;
} {
    const trak = getMp4VideoTrack(mp4);
    const tkhd = findMp4Boxes(mp4, trak.start, trak.end, "tkhd")[0];
    if (!tkhd)
        throw new Error("The MP4 file's video track has no header (tkhd).");
    return {
        width: mp4.readUInt32BE(tkhd.end - 8) / 65536,
        height: mp4.readUInt32BE(tkhd.end - 4) / 65536,
    };
}

/**
 * The time in seconds at which each frame of an MP4 file's video track is shown, in the order in
 * which they are shown. Each frame's decoding time is the sum of the durations before it in the
 * track's time-to-sample table (`stbl/stts`); a composition offset (`stbl/ctts`), which an encoder
 * that reorders frames writes, moves it to its showing time (ISO/IEC 14496-12). A player shows each
 * frame until the next one's time, so a long step between two times is a moment in which the
 * picture stands still.
 */
export function getMp4VideoFrameTimes(mp4: Buffer): number[] {
    const trak = getMp4VideoTrack(mp4);
    const mdia = findMp4Boxes(mp4, trak.start, trak.end, "mdia")[0];
    const mdhd = findMp4Boxes(mp4, mdia.start, mdia.end, "mdhd")[0];
    if (!mdhd)
        throw new Error("The MP4 file's video track has no media header.");
    // After the version (1 byte) and flags (3): the creation and modification times, then the
    // timescale. Version 1 gives the times 8 bytes each.
    const timescale = mp4.readUInt32BE(
        mdhd.start + (mp4.readUInt8(mdhd.start) === 1 ? 20 : 12),
    );
    const minf = findMp4Boxes(mp4, mdia.start, mdia.end, "minf")[0];
    const stbl = findMp4Boxes(mp4, minf.start, minf.end, "stbl")[0];
    const stts = findMp4Boxes(mp4, stbl.start, stbl.end, "stts")[0];
    if (!stts) throw new Error("The MP4 file's video track has no stts table.");
    // Each table: version and flags (4 bytes), the entry count (4), then the entries, each a
    // sample count and a value (4 bytes each).
    const readTable = (
        box: { start: number },
        signed: boolean,
    ): { count: number; value: number }[] =>
        Array.from({ length: mp4.readUInt32BE(box.start + 4) }, (_, i) => ({
            count: mp4.readUInt32BE(box.start + 8 + i * 8),
            value: signed
                ? mp4.readInt32BE(box.start + 12 + i * 8)
                : mp4.readUInt32BE(box.start + 12 + i * 8),
        }));
    const times: number[] = [];
    let time = 0;
    for (const { count, value } of readTable(stts, false))
        for (let i = 0; i < count; i++) {
            times.push(time);
            time += value;
        }
    const ctts = findMp4Boxes(mp4, stbl.start, stbl.end, "ctts")[0];
    if (ctts) {
        // Version 1 offsets are signed; version 0 ones are not.
        let frame = 0;
        for (const { count, value } of readTable(
            ctts,
            mp4.readUInt8(ctts.start) === 1,
        ))
            for (let i = 0; i < count; i++) times[frame++] += value;
    }
    return times.sort((a, b) => a - b).map((t) => t / timescale);
}

/** The `trak` box of an MP4 file's video track; throws when the file has none. */
function getMp4VideoTrack(mp4: Buffer): { start: number; end: number } {
    return getMp4Track(mp4, "vide");
}

/**
 * The `trak` box of an MP4 file's first track of a kind, by its handler type (`moov/trak/mdia/hdlr`):
 * "vide" for a video track, "soun" for a sound track. Throws when the file has none.
 */
function getMp4Track(
    mp4: Buffer,
    kind: string,
): { start: number; end: number } {
    const moov = getMp4Movie(mp4);
    for (const trak of findMp4Boxes(mp4, moov.start, moov.end, "trak")) {
        const isOfKind = findMp4Boxes(mp4, trak.start, trak.end, "mdia").some(
            (mdia) =>
                findMp4Boxes(mp4, mdia.start, mdia.end, "hdlr").some(
                    (hdlr) =>
                        mp4.toString(
                            "latin1",
                            hdlr.start + 8,
                            hdlr.start + 12,
                        ) === kind,
                ),
        );
        if (isOfKind) return trak;
    }
    throw new Error(`The MP4 file has no "${kind}" track.`);
}

/**
 * The first sample entry of an MP4 file's first track of a kind ("vide" or "soun"), from the
 * track's sample description (`mdia/minf/stbl/stsd`): its type, which names the codec, such as
 * "s263" for H.263 or "mp4a" for AAC, and the range of its contents (after its 8-byte header).
 */
function getMp4SampleEntry(
    mp4: Buffer,
    kind: string,
): { type: string; start: number; end: number } {
    const trak = getMp4Track(mp4, kind);
    const mdia = findMp4Boxes(mp4, trak.start, trak.end, "mdia")[0];
    const minf = findMp4Boxes(mp4, mdia.start, mdia.end, "minf")[0];
    const stbl = minf && findMp4Boxes(mp4, minf.start, minf.end, "stbl")[0];
    const stsd = stbl && findMp4Boxes(mp4, stbl.start, stbl.end, "stsd")[0];
    if (!stsd)
        throw new Error(
            `The MP4 file's "${kind}" track has no sample description (stsd).`,
        );
    // After the version and flags (4 bytes) and the entry count (4) comes the first entry, a box.
    const entry = stsd.start + 8;
    return {
        type: mp4.toString("latin1", entry + 4, entry + 8),
        start: entry + 8,
        end: entry + mp4.readUInt32BE(entry),
    };
}

/**
 * The codec of an MP4 file's video track, as its sample entry names it ("s263" for H.263), and the
 * width and height in pixels of the pictures that it encodes. Those can differ from the size at
 * which the track is shown (getMp4VideoSize) when its pixels are not square. A visual sample entry
 * (ISO/IEC 14496-12, VisualSampleEntry) has 6 reserved bytes, the data reference index (2), 16
 * bytes of reserved and predefined fields, and then the width and the height, 2 bytes each.
 */
export function getMp4VideoEncoding(mp4: Buffer): {
    codec: string;
    width: number;
    height: number;
} {
    const entry = getMp4SampleEntry(mp4, "vide");
    return {
        codec: entry.type,
        width: mp4.readUInt16BE(entry.start + 24),
        height: mp4.readUInt16BE(entry.start + 26),
    };
}

/**
 * The codec of an MP4 file's sound track, as its sample entry names it ("mp4a" for AAC), and how
 * many samples a second it plays. An audio sample entry (ISO/IEC 14496-12, AudioSampleEntry) has
 * 6 reserved bytes, the data reference index (2), 8 reserved bytes, the channel count (2), the
 * sample size (2), 4 more reserved bytes, and then the sample rate, a 16.16 fixed-point number.
 */
export function getMp4Audio(mp4: Buffer): {
    codec: string;
    sampleRate: number;
} {
    const entry = getMp4SampleEntry(mp4, "soun");
    return {
        codec: entry.type,
        sampleRate: mp4.readUInt32BE(entry.start + 24) / 65536,
    };
}

/**
 * How an MP4 file is encoded, in the terms that the upload specifications of YouTube and Facebook
 * use, read from the file's own boxes (ISO/IEC 14496-12 and 14496-15).
 */
export interface IMp4Encoding {
    /** The types of the file's top-level boxes, in the order of the file, e.g. ftyp, moov, mdat. */
    topLevelBoxes: string[];
    video: {
        /** The type of the track's sample entry, which names its codec: "avc1" for H.264. */
        codec: string;
        /** The size of the pictures that the track holds, in pixels. */
        width: number;
        height: number;
        /** The H.264 profile (avcC's AVCProfileIndication): 66 Baseline, 77 Main, 100 High. */
        profile: number;
        /** The chroma format (as H.264's chroma_format_idc): 1 is 4:2:0. */
        chromaFormat: number;
        /** The bits of each luma and chroma sample. */
        bitDepth: number;
        /** The track's average bitrate, in bits a second. */
        bitsPerSecond: number;
    };
    /** The sound track, when the file has one. */
    audio?: {
        /** The type of the track's sample entry: "mp4a" for MPEG-4 audio, AAC among it. */
        codec: string;
        /** The MPEG-4 audio object type (AudioSpecificConfig): 2 is AAC LC. */
        audioObjectType: number;
        channels: number;
        /** In samples a second. */
        sampleRate: number;
        /** The track's average bitrate, in bits a second. */
        bitsPerSecond: number;
    };
}

/** H.264 profiles whose pictures are always 4:2:0 with 8 bits a sample (ISO/IEC 14496-10, A.2). */
const k420EightBitProfiles = [66, 77, 88];

/**
 * Read how an MP4 file is encoded: the order of its top-level boxes, and the codec, picture
 * size, profile, chroma format and bitrate of its video track, and the codec,
 * channels, sample rate and bitrate of its sound track. Throws when the file has no H.264 video
 * track or its sound track is not MPEG-4 audio.
 */
export function getMp4Encoding(mp4: Buffer): IMp4Encoding {
    const topLevelBoxes: string[] = [];
    for (let offset = 0; offset + 8 <= mp4.length; ) {
        topLevelBoxes.push(mp4.toString("latin1", offset + 4, offset + 8));
        const size = mp4.readUInt32BE(offset);
        if (size === 0) break;
        offset += size === 1 ? Number(mp4.readBigUInt64BE(offset + 8)) : size;
    }

    const videoTrack = readMp4Track(mp4, getMp4VideoTrack(mp4));
    const avc1 = videoTrack.sampleEntry;
    if (avc1.type !== "avc1")
        throw new Error(
            `The video track's sample entry is ${avc1.type}, not avc1 (H.264).`,
        );
    // A visual sample entry: 6 reserved bytes, the data reference index (2), 16 bytes of
    // pre-defined and reserved fields, the width and height (2 each), then 50 more bytes before
    // its child boxes.
    const width = mp4.readUInt16BE(avc1.start + 24);
    const height = mp4.readUInt16BE(avc1.start + 26);
    const avcC = findMp4Boxes(mp4, avc1.start + 78, avc1.end, "avcC")[0];
    if (!avcC) throw new Error("The H.264 sample entry has no avcC box.");
    const profile = mp4.readUInt8(avcC.start + 1);
    let chromaFormat = 1;
    let bitDepth = 8;
    if (!k420EightBitProfiles.includes(profile)) {
        // After the version, profile, compatibility, level and length size (5 bytes) come the
        // sequence parameter sets and the picture parameter sets, each a count and then, for
        // each, a 2-byte length and the set; the High profiles then give the chroma format and
        // the bit depths.
        let offset = avcC.start + 5;
        const spsCount = mp4.readUInt8(offset++) & 0x1f;
        for (let i = 0; i < spsCount; i++)
            offset += 2 + mp4.readUInt16BE(offset);
        const ppsCount = mp4.readUInt8(offset++);
        for (let i = 0; i < ppsCount; i++)
            offset += 2 + mp4.readUInt16BE(offset);
        if (offset + 3 > avcC.end)
            throw new Error(
                `The avcC box of an H.264 profile ${profile} video does not give its chroma format.`,
            );
        chromaFormat = mp4.readUInt8(offset) & 0x03;
        bitDepth = (mp4.readUInt8(offset + 1) & 0x07) + 8;
    }
    const video = {
        codec: avc1.type,
        width,
        height,
        profile,
        chromaFormat,
        bitDepth,
        bitsPerSecond: videoTrack.bitsPerSecond,
    };

    const soundTrak = getMp4Tracks(mp4).find((t) => t.kind === "soun");
    if (!soundTrak) return { topLevelBoxes, video };
    const soundTrack = readMp4Track(mp4, soundTrak);
    const mp4a = soundTrack.sampleEntry;
    if (mp4a.type !== "mp4a")
        throw new Error(
            `The sound track's sample entry is ${mp4a.type}, not mp4a (MPEG-4 audio).`,
        );
    // An audio sample entry: 6 reserved bytes, the data reference index (2), 8 reserved bytes,
    // the channel count and sample size (2 each), 4 more bytes, and the sample rate as a 16.16
    // number, before its child boxes.
    const channels = mp4.readUInt16BE(mp4a.start + 16);
    const sampleRate = mp4.readUInt32BE(mp4a.start + 24) / 65536;
    const esds = findMp4Boxes(mp4, mp4a.start + 28, mp4a.end, "esds")[0];
    if (!esds) throw new Error("The mp4a sample entry has no esds box.");
    return {
        topLevelBoxes,
        video,
        audio: {
            codec: mp4a.type,
            audioObjectType: readAudioObjectType(mp4, esds.start + 4, esds.end),
            channels,
            sampleRate,
            bitsPerSecond: soundTrack.bitsPerSecond,
        },
    };
}

/**
 * The MPEG-4 audio object type in an esds box's descriptors, which start at `from` (ISO/IEC
 * 14496-1): the ES descriptor (tag 3) holds the decoder config descriptor (tag 4), which holds
 * the decoder-specific info (tag 5), whose first 5 bits, of the AudioSpecificConfig, are the
 * object type.
 */
function readAudioObjectType(mp4: Buffer, from: number, to: number): number {
    // Each descriptor is a tag, a length of up to 4 bytes, 7 bits each, and its contents.
    const readDescriptor = (offset: number) => {
        const tag = mp4.readUInt8(offset++);
        let length = 0;
        for (let i = 0; i < 4; i++) {
            const byte = mp4.readUInt8(offset++);
            length = (length << 7) | (byte & 0x7f);
            if (!(byte & 0x80)) break;
        }
        return { tag, start: offset, end: offset + length };
    };
    const es = readDescriptor(from);
    if (es.tag !== 3 || es.end > to)
        throw new Error("The esds box does not start with an ES descriptor.");
    // The ES descriptor's ID (2 bytes) and flags (1), with the optional fields that its flags
    // announce.
    const flags = mp4.readUInt8(es.start + 2);
    let offset = es.start + 3;
    if (flags & 0x80) offset += 2;
    if (flags & 0x40) offset += 1 + mp4.readUInt8(offset);
    if (flags & 0x20) offset += 2;
    const decoderConfig = readDescriptor(offset);
    if (decoderConfig.tag !== 4)
        throw new Error("The ES descriptor has no decoder config descriptor.");
    // The object type, stream type, buffer size, maximum and average bitrates: 13 bytes.
    const specificInfo = readDescriptor(decoderConfig.start + 13);
    if (specificInfo.tag !== 5)
        throw new Error("The decoder config descriptor has no specific info.");
    return mp4.readUInt8(specificInfo.start) >> 3;
}

/** Each track of an MP4 file, with its handler type ("vide", "soun", ...). */
function getMp4Tracks(
    mp4: Buffer,
): { kind: string; start: number; end: number }[] {
    const moov = getMp4Movie(mp4);
    return findMp4Boxes(mp4, moov.start, moov.end, "trak").map((trak) => {
        const mdia = findMp4Boxes(mp4, trak.start, trak.end, "mdia")[0];
        const hdlr = findMp4Boxes(mp4, mdia.start, mdia.end, "hdlr")[0];
        return {
            kind: mp4.toString("latin1", hdlr.start + 8, hdlr.start + 12),
            ...trak,
        };
    });
}

/**
 * Read a track's first sample entry (its type and the range of its contents) and its average
 * bitrate: the sizes of its samples (`stbl/stsz`) over its duration (`mdia/mdhd`).
 */
function readMp4Track(
    mp4: Buffer,
    trak: { start: number; end: number },
): {
    sampleEntry: { type: string; start: number; end: number };
    bitsPerSecond: number;
} {
    const mdia = findMp4Boxes(mp4, trak.start, trak.end, "mdia")[0];
    const mdhd = findMp4Boxes(mp4, mdia.start, mdia.end, "mdhd")[0];
    // After the version and flags: the creation and modification times (4 bytes each, 8 in
    // version 1), the timescale (4) and the duration (4, 8 in version 1).
    const v1 = mp4.readUInt8(mdhd.start) === 1;
    const timescale = mp4.readUInt32BE(mdhd.start + (v1 ? 20 : 12));
    const duration = v1
        ? Number(mp4.readBigUInt64BE(mdhd.start + 24))
        : mp4.readUInt32BE(mdhd.start + 16);
    const minf = findMp4Boxes(mp4, mdia.start, mdia.end, "minf")[0];
    const stbl = findMp4Boxes(mp4, minf.start, minf.end, "stbl")[0];
    const stsd = findMp4Boxes(mp4, stbl.start, stbl.end, "stsd")[0];
    // After the version and flags (4 bytes) and the entry count (4): the first entry, a box.
    const entryStart = stsd.start + 8;
    const sampleEntry = {
        type: mp4.toString("latin1", entryStart + 4, entryStart + 8),
        start: entryStart + 8,
        end: entryStart + mp4.readUInt32BE(entryStart),
    };
    const stsz = findMp4Boxes(mp4, stbl.start, stbl.end, "stsz")[0];
    // The version and flags, a size that every sample has (0 when they differ), the sample
    // count, and then, when they differ, each sample's size.
    const commonSize = mp4.readUInt32BE(stsz.start + 4);
    const sampleCount = mp4.readUInt32BE(stsz.start + 8);
    let bytes = commonSize * sampleCount;
    if (commonSize === 0)
        for (let i = 0; i < sampleCount; i++)
            bytes += mp4.readUInt32BE(stsz.start + 12 + i * 4);
    return {
        sampleEntry,
        bitsPerSecond: (bytes * 8) / (duration / timescale),
    };
}

/**
 * The boxes of type `type` among the boxes that lie one after another from `from` to `to` in an
 * MP4 file, each as the range of its contents (after its header).
 */
function findMp4Boxes(
    mp4: Buffer,
    from: number,
    to: number,
    type: string,
): { start: number; end: number }[] {
    const found: { start: number; end: number }[] = [];
    let offset = from;
    while (offset + 8 <= to) {
        let size = mp4.readUInt32BE(offset);
        let headerSize = 8;
        if (size === 1) {
            size = Number(mp4.readBigUInt64BE(offset + 8));
            headerSize = 16;
        } else if (size === 0) size = to - offset;
        if (size < headerSize || offset + size > to)
            throw new Error(
                `The MP4 box at byte ${offset} claims a size of ${size}, which does not fit.`,
            );
        if (mp4.toString("latin1", offset + 4, offset + 8) === type)
            found.push({ start: offset + headerSize, end: offset + size });
        offset += size;
    }
    return found;
}

/**
 * The book-relative source of the video in a box, trim fragment included, or "" when it has none.
 * Bloom records the trim as a `#t=` fragment on the src, which is why this returns the whole thing.
 */
export async function getVideoSource(videoBox: Locator): Promise<string> {
    const source = videoBox.locator("video source");
    if ((await source.count()) === 0) return "";
    return (await source.first().getAttribute("src")) ?? "";
}

/**
 * Click `videoBox` the way a person does, which expands the Sign Language tool on it, and wait
 * until the toolbox says the Sign Language tool is the expanded one.
 *
 * The click lands just inside the box's top left corner, not at its centre. A box that has a video
 * shows its Play button (or Pause and Replay) in the middle on hover, and a click on one of those
 * buttons plays the video and goes no further (handlePlayClick in bloomVideo.ts stops it), so it
 * would not switch the toolbox to the Sign Language tool.
 */
export async function openSignLanguageToolOnVideoBox(
    page: Page,
    videoBox: Locator,
): Promise<void> {
    await videoBox.click({
        position: { x: 10, y: 10 },
        timeout: slowed(15000),
    });
    await expectExpandedTool(
        page,
        "signLanguage",
        "Clicking the video box did not expand the Sign Language tool.",
    );
}

/**
 * Open the Advanced section of the Sign Language tool, which the toolbox must already be showing
 * (clicking a video box takes it there), and wait until the section is open and still.
 */
async function openSignLanguageAdvancedSection(page: Page): Promise<void> {
    const toolbox = toolboxFrame(page);
    // Import and Delete live in the tool's Advanced section, which starts collapsed to zero
    // height. Its heading label opens it; the triangle beside the label has no size of its own, so
    // a click aimed there has nothing to hit. The section's height is the only honest sign that it is
    // open: Playwright counts the clipped button as visible while the section is still shut.
    // Right after the tool comes up, a click on the heading can be lost (the tool renders again
    // as it settles, and a fresh render starts shut), so open it again until it stays open.
    const advancedHeading = toolbox.locator(".expandable > label");
    const advancedContent = toolbox.locator(".expandable > .contentWrap");
    await advancedHeading.waitFor({ state: "visible", timeout: slowed(30000) });
    const contentHeight = () =>
        advancedContent.evaluate((el) => getComputedStyle(el).height);
    for (let attempt = 1; ; attempt++) {
        if ((await contentHeight()) === "0px") await advancedHeading.click();
        try {
            await expect
                .poll(contentHeight, { timeout: slowed(3000) })
                .not.toBe("0px");
            // Let the 0.3s height animation finish, so the click below lands on a still button.
            await expect
                .poll(contentHeight, { timeout: slowed(3000) })
                .toBe(await advancedContent.evaluate((el) => el.style.height));
            break;
        } catch (e) {
            if (attempt >= 5)
                throw new Error(
                    `The Sign Language tool's Advanced section would not stay open after ${attempt} tries.`,
                    { cause: e },
                );
        }
    }
}

/**
 * Add a "Video Over Text" page to the book being edited, put the video file at `filePath` into its
 * video box through the Sign Language tool (see chooseVideoFile), and return the new page. Bloom is
 * left showing that page.
 *
 * This is the start state of a test about a book with a sign language video.
 */
export async function addPageWithVideo(
    page: Page,
    filePath: string,
): Promise<IBookPage> {
    const before = (await getContentPages(page)).map((p) => p.id);
    await addPage(page, "Video Over Text");
    const added = (await getContentPages(page)).filter(
        (p) => !before.includes(p.id),
    );
    if (added.length !== 1)
        throw new Error(
            `Adding a "Video Over Text" page added ${added.length} content pages, not one.`,
        );
    await goToPage(page, added[0].id);
    await chooseVideoFile(page, videoBoxes(page).first(), filePath);
    return added[0];
}
