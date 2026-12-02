// Recordings in a mixture of formats (mono and stereo, 44100 Hz and 48000 Hz) play correctly in the
// Edit tab, in an ePUB and in a BloomPUB, even when one page mixes them. An ePUB joins a page's
// recordings into one file, so publishing has to bring them all to one format first
// (AudioProcessor.cs MakeCompatibleFiles); played as they are, joined recordings of another rate or
// channel count come out at the wrong speed, or garbled.
//
// Automates the manual test "Mixed Audio Formats Play Correctly" (Test Case ID 506), in the form its
// steps allow instead of the shared "Various audio rates" book: "import your own mixture across
// several text boxes on one page: mono and stereo, and 44100 Hz and 48000 Hz". The book has two
// "Image in Middle" pages of two text boxes each, and every text box takes a recording of its own
// through the Talking Book tool's Import Recording:
//
// - page 1: mono at 44100 Hz (the suite's sample, twice over), then stereo at 48000 Hz;
// - page 2: stereo at 44100 Hz, then mono at 48000 Hz.
//
// Each page's second recording is silent for its first kSilence seconds and then sounds, and each
// page's first sounds all through, so where each recording lies in the page's joined ePUB audio,
// and whether it lasts as long as it should, shows in how loud that audio is when. The three
// fixtures in fixtures/audio were made from sample.mp3 with ffmpeg:
//
//   ffmpeg -f lavfi -t 1.6 -i anullsrc=r=48000:cl=stereo -i sample.mp3 -filter_complex
//     "[1:a]aresample=48000,aformat=channel_layouts=stereo[s];[0:a][s]concat=n=2:v=0:a=1"
//     -c:a libmp3lame -b:a 128k stereo-48000-silent-start.mp3
//   (the same with r=48000:cl=mono, channel_layouts=mono and -b:a 64k for mono-48000-silent-start.mp3)
//   ffmpeg -i sample.mp3 -i sample.mp3 -filter_complex
//     "[0:a][1:a]concat=n=2:v=0:a=1,aformat=channel_layouts=stereo[o]" -map "[o]" -ar 44100
//     -c:a libmp3lame -b:a 128k stereo-44100.mp3
//
// "Plays correctly" is a person listening. What decides it here is data the test reads: each
// recording plays once, to its end, without an error, and for as long as it lasts, in the Talking
// Book tool's "Listen to the whole page" and in the BloomPUB screen's preview (Bloom Player, which
// is what Bloom Reader shows a BloomPUB with); and in the ePUB, the page's joined audio lasts as
// long as its recordings together, has each recording's sound and silence where they belong, and
// plays through the page in the ePUB screen's preview, reading each text box in turn. The case's
// note to turn on Performance Measuring and watch it is left to a person, as are the phone and
// Bloom Reader themselves.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGet, apiPost } from "../helpers/api";
import { goToPreviewPage } from "../helpers/bloomPlayer";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    epubPreviewHasFile,
    getEpubPreviewAudioDuration,
    getEpubPreviewAudioLoudness,
    getEpubPreviewPageReadAloud,
    idInEpub,
    openEpubPublishScreen,
    playEpubPreviewReadAlong,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import {
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    clickTalkingBookButton,
    importNarration,
    narrationFilePath,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
} from "../helpers/talkingBook";
import { toolboxFrame } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "talking-book-mixed-audio-formats",
        languages: ["en"],
        // Import Recording, recording whole text boxes, and publishing a talking book need a
        // subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const kGroup = ".bloom-translationGroup";
const AUDIO = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "audio",
);

/** How long the second recording of each page is silent before its sound starts, in seconds. */
const kSilence = 1.6;

/**
 * How far, in seconds, a recording's length as a player decodes it may be from the length the test
 * expects: decoders differ by a frame or two over where an mp3's padding ends.
 */
const kLengthAllowance = 0.15;

/** One text box's recording: what it is, the file imported for it, and how long it lasts. */
interface IRecordingSpec {
    format: string;
    file: string;
    /** In seconds. */
    length: number;
    /** Whether it is silent for its first kSilence seconds. */
    silentStart: boolean;
}

/** What each text box of a page says. */
const kTexts = [
    ["The cat sat down.", "A dog came by."],
    ["The bird sang.", "The fish swam away."],
];

/** One text box of the book, with its recording. */
interface IBox {
    id: string;
    text: string;
    recording: IRecordingSpec;
}

/** One page of the book. */
interface IPageInfo {
    id: string;
    boxes: IBox[];
}

/**
 * The recordings, page by page: each page mixes mono and stereo, and 44100 Hz and 48000 Hz. The
 * suite's sample is mono at 44100 Hz and lasts 1.646 s, so twice over it lasts 3.292 s; the
 * fixtures' lengths are as ffmpeg made them.
 */
function recordingsByPage(
    outputPath: (name: string) => string,
): IRecordingSpec[][] {
    const sample = fs.readFileSync(sampleNarrationFile);
    const monoFile = outputPath("mono-44100.mp3");
    fs.writeFileSync(monoFile, Buffer.concat([sample, sample]));
    return [
        [
            {
                format: "mono, 44100 Hz",
                file: monoFile,
                length: 3.292,
                silentStart: false,
            },
            {
                format: "stereo, 48000 Hz",
                file: Path.join(AUDIO, "stereo-48000-silent-start.mp3"),
                length: 3.24,
                silentStart: true,
            },
        ],
        [
            {
                format: "stereo, 44100 Hz",
                file: Path.join(AUDIO, "stereo-44100.mp3"),
                length: 3.239,
                silentStart: false,
            },
            {
                format: "mono, 48000 Hz",
                file: Path.join(AUDIO, "mono-48000-silent-start.mp3"),
                length: 3.24,
                silentStart: true,
            },
        ],
    ];
}

/**
 * One thing a media element did in a frame being noted: it started playing a file, played it to
 * its end, or failed to load it.
 */
interface IMediaEvent {
    event: "play" | "ended" | "error";
    /** The id of the text the file is the recording of, which names the file; its address when it is not a recording. */
    id: string;
    /** How long the media element reported the file to be, in seconds (NaN before it knows). */
    duration: number;
    /** When it happened, in milliseconds, by the frame's clock. */
    at: number;
}

/**
 * Start noting, in `frame`, each IMediaEvent from here on. Called again, it empties the record.
 * Pass the toolbox's frame for the Talking Book tool, whose audio element lives there, or Bloom
 * Player's frame for the BloomPUB preview.
 */
async function startNotingMedia(frame: Frame): Promise<void> {
    await frame.evaluate(() => {
        const w = window as unknown as { e2eMedia?: unknown[] };
        if (w.e2eMedia) {
            w.e2eMedia.length = 0;
            return;
        }
        const events: unknown[] = [];
        w.e2eMedia = events;
        // A media element's events do not bubble, so they are caught on their way down.
        for (const type of ["play", "ended", "error"])
            document.addEventListener(
                type,
                (e) => {
                    const media = e.target;
                    if (!(media instanceof HTMLMediaElement)) return;
                    // Bloom Player plays audio/<id>.mp3; the Talking Book tool plays
                    // .../wavFile?id=<book folder>audio/<id>.wav, which Bloom answers with the
                    // recording it has (audioRecording.ts currentAudioUrl).
                    const url = decodeURIComponent(
                        media.currentSrc || media.src || "",
                    );
                    const match =
                        /audio\/([^/?&]+)\.(?:wav|mp3)(?:[?&]|$)/.exec(url);
                    events.push({
                        event: type,
                        id: match ? match[1] : url,
                        duration: media.duration,
                        at: performance.now(),
                    });
                },
                true,
            );
    });
}

async function getMediaEvents(frame: Frame): Promise<IMediaEvent[]> {
    return frame.evaluate(
        () => (window as unknown as { e2eMedia: IMediaEvent[] }).e2eMedia,
    );
}

/**
 * Wait until `frame` has played each of `boxes`' recordings to its end (or one failed to load), and
 * check that each played once, in page order, to its end, without an error, and for as long as it
 * lasts: a recording played at the wrong rate ends early or late.
 */
async function expectRecordingsToPlay(
    frame: Frame,
    boxes: IBox[],
    what: string,
): Promise<void> {
    const ids = boxes.map((box) => box.id);
    await expect
        .poll(
            async () => {
                const events = await getMediaEvents(frame);
                if (events.some((e) => e.event === "error")) return "error";
                return ids.every((id) =>
                    events.some((e) => e.event === "ended" && e.id === id),
                )
                    ? "finished"
                    : `waiting for ${ids.join(", ")}; so far: ${JSON.stringify(events)}`;
            },
            {
                timeout: 60000,
                message: `${what} never played each of the page's recordings to its end.`,
            },
        )
        .toMatch(/^(finished|error)$/);
    const events = await getMediaEvents(frame);
    const log = JSON.stringify(events);
    expect(
        events.filter((e) => e.event === "error").map((e) => e.id),
        `${what}: no recording should fail to load. What happened: ${log}`,
    ).toEqual([]);
    expect(
        events.map((e) => `${e.event} ${e.id}`),
        `${what} should play each recording once, to its end, one after another in page order. What happened: ${log}`,
    ).toEqual(ids.flatMap((id) => [`play ${id}`, `ended ${id}`]));
    for (const box of boxes) {
        const play = events.find((e) => e.event === "play" && e.id === box.id)!;
        const ended = events.find(
            (e) => e.event === "ended" && e.id === box.id,
        )!;
        expect(
            Math.abs(ended.duration - box.recording.length),
            `${what}: the ${box.recording.format} recording of "${box.text}" should last ` +
                `${box.recording.length} s. What happened: ${log}`,
        ).toBeLessThanOrEqual(kLengthAllowance);
        // From the call to play to the end takes at least as long as the recording lasts at the
        // right speed; a little longer, since playing starts once the file has loaded.
        const played = (ended.at - play.at) / 1000;
        expect(
            played,
            `${what}: the ${box.recording.format} recording of "${box.text}" should take its ` +
                `${box.recording.length} s to play, not less. What happened: ${log}`,
        ).toBeGreaterThanOrEqual(box.recording.length - kLengthAllowance);
        expect(
            played,
            `${what}: the ${box.recording.format} recording of "${box.text}" should take about ` +
                `its ${box.recording.length} s to play. What happened: ${log}`,
        ).toBeLessThan(box.recording.length + 5);
    }
}

/** The ids of the English text boxes of the page being shown, in page order. */
async function readBoxIds(page: Page): Promise<string[]> {
    return editablePageFrame(page)
        .locator(`${kGroup} .bloom-editable[lang="${L1}"]`)
        .evaluateAll((boxes) => boxes.map((box) => box.id));
}

test("recordings in mono and stereo, at 44100 Hz and 48000 Hz, play correctly in the Edit tab, an ePUB and a BloomPUB [Test Case ID 506]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(600000);

    const recordings = recordingsByPage((name) => testInfo.outputPath(name));

    const book = await step(
        'Make a Basic Book with two "Image in Middle" pages, and type in each of their text boxes',
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Image in Middle");
            await addPage(page, "Image in Middle");
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "test setup: the book should have two content pages",
            ).toBe(2);
            for (const [p, contentPage] of contentPages.entries()) {
                await goToPage(page, contentPage.id);
                await expect(
                    editablePageFrame(page).locator(kGroup),
                    "test setup: each page should have two text boxes",
                ).toHaveCount(2);
                for (const [index, text] of kTexts[p].entries())
                    await typeInGroup(page, kGroup, L1, text, index, false);
                await waitForSnapshotStreamIdle(page);
            }
            return { folder, pageIds: contentPages.map((p) => p.id) };
        },
    );
    if (!book) throw new Error("The book was not made.");

    const pages = await step(
        "In the Talking Book tool, import a recording into each text box: page 1 mono at 44100 Hz and stereo at 48000 Hz, page 2 stereo at 44100 Hz and mono at 48000 Hz",
        async () => {
            // Make whole-text-box recording the collection's default first, as choosing that
            // mode in the tool does. The toolbox tells the tool about the page a second time
            // 600 ms after opening it (useToolLifecycle.ts), and that second pass takes the
            // mode from the box, or from this default: a mode chosen in the tool just before it
            // can be lost. A person, slower than that, is not.
            await apiPost(
                page,
                "talkingBook/defaultAudioRecordingMode",
                "TextBox",
                "application/json",
            );
            expect(
                (await apiGet(page, "talkingBook/defaultAudioRecordingMode"))
                    .body,
                "test setup: the collection should now record whole text boxes by default",
            ).toContain("TextBox");
            const result: IPageInfo[] = [];
            for (const [p, pageId] of book.pageIds.entries()) {
                await goToPage(page, pageId);
                await openToolboxWithTalkingBook(page);
                for (const [index, recording] of recordings[p].entries())
                    await importNarration(
                        page,
                        book.folder,
                        kGroup,
                        L1,
                        recording.file,
                        index,
                    );
                const ids = await readBoxIds(page);
                const boxes = ids.map((id, index) => ({
                    id,
                    text: kTexts[p][index],
                    recording: recordings[p][index],
                }));
                for (const box of boxes) {
                    expect(
                        box.id,
                        "test setup: each text box should have an id to name its recording",
                    ).not.toBe("");
                    expect(
                        fs
                            .readFileSync(
                                narrationFilePath(book.folder, box.id),
                            )
                            .equals(fs.readFileSync(box.recording.file)),
                        `the book's recording of "${box.text}" should be the ${box.recording.format} file imported for it`,
                    ).toBe(true);
                }
                result.push({ id: pageId, boxes });
            }
            return result;
        },
    );
    if (!pages) throw new Error("The recordings were not imported.");

    for (const [p, info] of pages.entries())
        await step(
            `On page ${p + 1}, click "Listen to the whole page", and check that its ${info.boxes.map((b) => b.recording.format).join(" and ")} recordings each play, to their end, for as long as they last`,
            async () => {
                await goToPage(page, info.id);
                await openToolboxWithTalkingBook(page);
                const toolbox = toolboxFrame(page);
                await startNotingMedia(toolbox);
                await clickTalkingBookButton(page, "Listen");
                await expectRecordingsToPlay(
                    toolbox,
                    info.boxes,
                    `"Listen to the whole page" on page ${p + 1}`,
                );
            },
        );

    await step(
        "Publish as an ePUB, and check that each page's joined audio holds each of its recordings, in order, at its own length, and that the preview plays it through the page",
        async () => {
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            await openEpubPublishScreen(page);
            await showEpubPreview(page);
            for (const [p, info] of pages.entries()) {
                const shown = await showEpubPreviewPage(page, info.id);
                const read = await getEpubPreviewPageReadAloud(
                    page,
                    shown.frame,
                );
                const log = JSON.stringify(read);
                expect(
                    read.map((clip) => clip.textId),
                    `page ${p + 1} should read each of its two text boxes aloud, in page order: ${log}`,
                ).toEqual(info.boxes.map((box) => idInEpub(box.id)));
                // Publishing joins a page's recordings into one file, in page order
                // (PublishEpubApi sets EpubMaker.OneAudioPerPage).
                const pageFile = read[0].audioUrl;
                expect(
                    read.map((clip) => clip.audioUrl),
                    `page ${p + 1}'s text boxes should play from the page's one audio file: ${log}`,
                ).toEqual(read.map(() => pageFile));
                expect(
                    await epubPreviewHasFile(page, pageFile),
                    `the ePUB should have page ${p + 1}'s audio file ${pageFile}`,
                ).toBe(true);

                const [first, second] = info.boxes.map(
                    (box) => box.recording.length,
                );
                const total = await getEpubPreviewAudioDuration(page, pageFile);
                expect(
                    Math.abs(total - (first + second)),
                    `page ${p + 1}'s joined audio should last as long as its ` +
                        `${info.boxes[0].recording.format} and ${info.boxes[1].recording.format} ` +
                        `recordings together, ${first + second} s, but lasts ${total} s`,
                ).toBeLessThanOrEqual(2 * kLengthAllowance);
                expect(
                    Math.abs(read[0].clipBegin) +
                        Math.abs(read[0].clipEnd - first) +
                        Math.abs(read[1].clipBegin - first) +
                        Math.abs(read[1].clipEnd - (first + second)),
                    `page ${p + 1} should read its first box for the first ${first} s of its ` +
                        `audio, and its second box for the next ${second} s: ${log}`,
                ).toBeLessThanOrEqual(4 * kLengthAllowance);

                // The first recording sounds all through, and the second is silent for kSilence
                // and then sounds. Played at the wrong rate, the silence would fall elsewhere; and
                // a recording of another channel count joined as it is plays as noise or not at
                // all.
                const [firstsSound, secondsSilence, secondsSound] =
                    await getEpubPreviewAudioLoudness(page, pageFile, [
                        { start: 0.1, end: first - 0.2 },
                        { start: first + 0.2, end: first + kSilence - 0.3 },
                        {
                            start: first + kSilence + 0.3,
                            end: first + second - 0.3,
                        },
                    ]);
                const loudness = JSON.stringify({
                    firstsSound,
                    secondsSilence,
                    secondsSound,
                });
                expect(
                    [firstsSound, secondsSound].every(
                        (sound) => secondsSilence * 20 < sound,
                    ),
                    `page ${p + 1}'s audio should be its first recording, which sounds all through, ` +
                        "then its second, which starts silent and then sounds (loudness, as root " +
                        `mean square, of each part: ${loudness})`,
                ).toBe(true);

                const events = await playEpubPreviewReadAlong(
                    page,
                    shown.frame,
                );
                const played = JSON.stringify(events);
                expect(
                    events
                        .filter((e) => e.kind === "highlighted")
                        .map((e) => (e as { id: string }).id),
                    `Play on page ${p + 1} should read each text box once, in order. What happened: ${played}`,
                ).toEqual(read.map((clip) => clip.textId));
                expect(
                    events.some(
                        (e) => e.kind === "playing" && e.audioUrl === pageFile,
                    ),
                    `Play on page ${p + 1} should play the page's audio file. What happened: ${played}`,
                ).toBe(true);
            }
        },
    );

    await step(
        "Publish as a BloomPUB, turn its preview to each page, and check that Bloom Player plays each recording, to its end, for as long as it lasts",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            for (const [p, info] of pages.entries()) {
                await startNotingMedia(player);
                await goToPreviewPage(page, player, info.id);
                await expectRecordingsToPlay(
                    player,
                    info.boxes,
                    `Bloom Player, on page ${p + 1},`,
                );
            }
        },
    );
});
