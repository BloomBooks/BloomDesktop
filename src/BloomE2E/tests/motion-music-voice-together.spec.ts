// On a page recorded By Sentence that also starts music, the picture's pan and zoom, the page's
// music and each sentence's recording all play together, in the Motion tool's Preview and in the
// BloomPUB preview of the book as a Motion Book. The Motion tool's Preview starts the motion, the
// narration and the music side by side (motionTool.tsx toggleMotionPreviewPlaying), so each
// sentence should be read once, in order, to its end, while the music plays under it.
//
// Automates the manual test "Motion Music Voice Together" (Test Case ID 548), whose steps are:
// "Here, preview means checking both Motion Tool Preview and Bloom Reader preview. For voice
// (sentence-mode) book, add music. Previews & BR should now have motion plus music plus voice." The
// Bloom Reader preview is the BloomPUB screen's preview, which runs Bloom Player, as Bloom Reader
// does. "BR", the book in Bloom Reader on a phone, is not checked here.
//
// Recording needs a microphone, which a test has not got: the test puts a recording under each id
// the Talking Book tool gave a sentence, where Bloom's own recording would go, and presses "Listen
// to the whole page" so that the tool notes how long each lasts, as it does after a real recording.
// The music is a long song, so that it cannot end on its own while the page is read. "Motion" is
// read from the picture itself: both previews move it by giving it a new CSS transform each
// animation frame, and the test notes when each one comes (helpers/motionTool.ts
// startNotingMotionTiming); "music" from the music player's own events (helpers/music.ts
// startNotingAudio).

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { expectMotionBookPreviewToReadPages } from "../helpers/bloomPlayer";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    expectMotionToSpanNarration,
    getMotionTiming,
    type IMotionTimingEvent,
    kBloomPlayerMovingPicture,
    kMotionToolMovingPicture,
    playMotionPreview,
    startNotingMotionTiming,
    waitForMotionOnPage,
    waitForMotionToFinish,
} from "../helpers/motionTool";
import {
    chooseMusicFile,
    expectMusicThroughNarration,
    getEditedPageMusic,
    filesHeardFromTheStart,
    getNotedAudio,
    startNotingAudio,
    writeLongSongs,
} from "../helpers/music";
import { setPageSize } from "../helpers/pageSize";
import {
    openPublishDestination,
    showBloomPubPreview,
    turnBloomPubPreviewToLandscape,
} from "../helpers/publish";
import {
    getMotionFeature,
    getMotionPreviewOffered,
} from "../helpers/subscriptionFeatures";
import {
    clickTalkingBookButton,
    getCurrentAudioSegmentText,
    narrationFilePath,
    sampleNarrationFile,
    setRecordingMode,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import {
    enableToolForBook,
    expandToolByHeader,
    toolboxFrame,
} from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-music-voice-together",
        languages: ["en"],
        // The Motion tool, and a BloomPUB published as a Motion Book, need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
/** The text box of a "Basic Text & Image" page. */
const TEXT_GROUP = ".bloom-translationGroup:not(.bloom-imageDescription)";
/** The page's two sentences, and how many copies of the suite's sample each one's recording is. */
const SENTENCES = [
    { text: "The bird sat on a branch.", copies: 1 },
    { text: "Then it flew away over the hill.", copies: 2 },
];

/** The song that the page starts, as the Music tool shows and saves it. */
const SONG = "page-song.mp3";

test("on a page recorded By Sentence that starts music, the picture moves, the music plays and each sentence is read once, together, in the Motion preview and the BloomPUB preview [Test Case ID 548]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));
    // The Talking Book helpers find the recording modes and buttons by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a Device 16x9 Portrait book with a "Basic Text & Image" page that has a picture and two sentences, with the Motion and Music tools turned on`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const [first] = await getContentPages(page);
            await goToPage(page, first.id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(
                page,
                TEXT_GROUP,
                L1,
                SENTENCES.map((s) => s.text).join(" "),
            );
            await chooseImageFile(page, PICTURE);
            await enableToolForBook(page, bookFolder, "motion");
            await enableToolForBook(page, bookFolder, "music");
            return { bookFolder, pageId: first.id };
        },
    );
    if (!book) throw new Error("The book was not made.");

    const recorded = await step(
        "Record the page By Sentence in the Talking Book tool, a recording for each sentence, and Listen to the whole page",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await setRecordingMode(page, "By Sentence");
            const ids = await waitForSentencesMarked(
                page,
                TEXT_GROUP,
                L1,
                SENTENCES.map((s) => s.text),
            );
            const sample = fs.readFileSync(sampleNarrationFile);
            for (const [index, id] of ids.entries()) {
                const file = narrationFilePath(book.bookFolder, id);
                fs.mkdirSync(Path.dirname(file), { recursive: true });
                fs.writeFileSync(
                    file,
                    Buffer.concat(Array(SENTENCES[index].copies).fill(sample)),
                );
            }
            // The tool tried to load the first sentence's recording when it made that sentence
            // current, before the file was there, and does not load it again while the sentence
            // stays current (audioRecording.ts setSoundAndHighlightAsync). A real recording loads
            // it as it is made; here Next moves the tool on, so that Listen loads it afresh.
            await clickTalkingBookButton(page, "Next");
            await expect
                .poll(() => getCurrentAudioSegmentText(page), {
                    timeout: slowed(30000),
                    message:
                        "Next never made the second sentence the Talking Book tool's current one.",
                })
                .toBe(SENTENCES[1].text);
            // The tool notes how long each recording lasts (data-duration) once its player has
            // loaded it (audioRecording.ts durationChanged); a real recording gets its length the
            // same way.
            await clickTalkingBookButton(page, "Listen");
            const durations: number[] = [];
            for (const [index, id] of ids.entries()) {
                const sentence = editablePageFrame(page).locator(
                    `[id="${id}"][data-duration]`,
                );
                await expect(
                    sentence,
                    `The Talking Book tool never noted how long the recording of "${SENTENCES[index].text}" lasts.`,
                ).toHaveCount(1, { timeout: slowed(60000) });
                durations.push(
                    Number(await sentence.getAttribute("data-duration")),
                );
            }
            expect(
                durations[1],
                "test setup: the second sentence's recording should be the longer one, so a pan and zoom timed to either recording alone would show",
            ).toBeGreaterThan(durations[0] + 1);
            // Listen goes on reading the page through the toolbox's #player after the lengths are
            // noted; the Motion preview uses the same player, so it must be quiet first.
            await expect
                .poll(
                    () =>
                        toolboxFrame(page)
                            .locator("#player")
                            .evaluate(
                                (audio: HTMLAudioElement, lastId) =>
                                    audio.ended &&
                                    decodeURIComponent(audio.src).includes(
                                        lastId,
                                    ),
                                ids[ids.length - 1],
                            ),
                    {
                        timeout: slowed(30000),
                        message:
                            "The Talking Book tool's Listen never finished reading the page.",
                    },
                )
                .toBe(true);
            return {
                ids,
                seconds:
                    Math.round(durations.reduce((a, b) => a + b, 0) * 100) /
                    100,
            };
        },
    );
    if (!recorded) throw new Error("The page was not recorded.");

    await step(
        "Add music to the page: Start new music in the Music tool with a long song",
        async () => {
            const [song] = writeLongSongs(test.info().outputPath("songs"), [
                SONG,
            ]);
            await chooseMusicFile(page, song);
            expect(
                await getEditedPageMusic(page),
                "the page should start the song as its music",
            ).toBe(SONG);
        },
    );

    await step(
        "Open the Motion tool, press Preview, and check that the picture moves, the music plays and each sentence is read once, together",
        async () => {
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
            // The preview moves a copy of the picture in the page, and plays the recordings and
            // the music in the toolbox.
            await startNotingMotionTiming(
                editablePageFrame(page),
                kMotionToolMovingPicture,
            );
            await startNotingMotionTiming(
                toolboxFrame(page),
                kMotionToolMovingPicture,
            );
            await startNotingAudio(toolboxFrame(page));
            const played = await playMotionPreview(page);
            // What a person hears is each recording that began to sound from its start: one
            // stopped before any sound came is not heard, and one heard and then started over is
            // heard twice.
            const audio = await getNotedAudio(toolboxFrame(page));
            const start = audio[0]?.at ?? 0;
            const whatPlayed = `the toolbox's players did: ${JSON.stringify(
                audio.map((e) => [
                    e.player,
                    e.event,
                    e.file,
                    `at ${Math.round(e.at - start)} ms`,
                    `${Math.round(e.currentTime * 1000)} ms in`,
                ]),
            )}`;
            expect(
                filesHeardFromTheStart(audio, "player"),
                `the Motion preview should read each sentence's recording once, in order; ${whatPlayed}`,
            ).toEqual(recorded.ids.map((id) => `${id}.wav`));
            expect(
                played
                    .filter((e) => e.event === "ended" || e.event === "error")
                    .map((e) => `${e.event}: ${e.id}`),
                `the Motion preview should play each sentence's recording to its end, in order (Bloom noted that they last ${recorded.seconds} s together); ${whatPlayed}`,
            ).toEqual(recorded.ids.map((id) => `ended: ${id}`));
            const moves = (
                await getMotionTiming(editablePageFrame(page))
            ).filter((e) => e.event === "move");
            const narration = (
                await getMotionTiming(toolboxFrame(page))
            ).filter((e) => recorded.ids.includes(e.what));
            expectMotionToSpanNarration(
                moves,
                narration,
                recorded.ids,
                recorded.seconds,
                "the Motion tool's Preview",
            );
            const span = narrationSpan(narration, recorded.ids);
            expectMusicThroughNarration(
                audio,
                SONG,
                span.start,
                span.end,
                "the Motion tool's Preview",
            );
        },
    );

    const player = await step(
        "Show the book in the BloomPUB preview as a Motion Book, in landscape, where its pictures move",
        async () => {
            await switchTab(page, "collection");
            await openPublishDestination(page, "BloomPUB");
            await expect
                .poll(
                    async () => {
                        const { checked, enabled } =
                            await getMotionFeature(page);
                        return { checked, enabled };
                    },
                    {
                        timeout: slowed(30000),
                        message:
                            "the BloomPUB screen should publish the book as a Motion Book: its Motion Book row ticked and enabled",
                    },
                )
                .toEqual({ checked: true, enabled: true });
            const shown = await showBloomPubPreview(page);
            expect(
                await getMotionPreviewOffered(page),
                "the BloomPUB preview should offer to turn the device sideways for a Motion Book",
            ).toBe(true);
            await turnBloomPubPreviewToLandscape(page);
            return shown;
        },
    );
    if (!player) throw new Error("The BloomPUB preview never opened.");

    await step(
        "Turn the BloomPUB preview to the page, and check that Bloom Player moves the picture, plays the music and reads each sentence once, together",
        async () => {
            await startNotingMotionTiming(player, kBloomPlayerMovingPicture);
            await startNotingAudio(player);
            await expectMotionBookPreviewToReadPages(page, player, [
                {
                    pageId: book.pageId,
                    recordings: recorded.ids.map((id, index) => ({
                        id,
                        text: SENTENCES[index].text,
                    })),
                    what: "the page",
                },
            ]);
            await waitForMotionToFinish(player, book.pageId);
            const timing = (await getMotionTiming(player)).filter(
                (e) => e.pageId === book.pageId,
            );
            expectMotionToSpanNarration(
                timing.filter((e) => e.event === "move"),
                timing.filter((e) => recorded.ids.includes(e.what)),
                recorded.ids,
                recorded.seconds,
                "the BloomPUB preview",
            );
            // expectMotionBookPreviewToReadPages checks that each sentence is read once, but not in
            // which order, so check the order in which Bloom Player started the recordings.
            const started = timing
                .filter(
                    (e) => e.event === "play" && recorded.ids.includes(e.what),
                )
                .map((e) => e.what);
            expect(
                started.filter((id, index) => started.indexOf(id) === index),
                `the BloomPUB preview should read the sentences in order; Bloom Player started: ${JSON.stringify(started)}`,
            ).toEqual(recorded.ids);
            const span = narrationSpan(
                timing.filter((e) => recorded.ids.includes(e.what)),
                recorded.ids,
            );
            // Bloom Player sets the page's music afresh (with a ?nocache= query) when the page shows,
            // so it fetches and buffers the song while the first recording starts, and the music
            // begins to sound up to about a second behind the narration. So this check allows 1.5 s
            // here, not half a second.
            expectMusicThroughNarration(
                await getNotedAudio(player),
                SONG,
                span.start,
                span.end,
                "the BloomPUB preview",
                1500,
            );
        },
    );
});

/**
 * When the first of a page's recordings (`recordingIds`, in reading order) started, and when the
 * last one ended, from the "play" and "ended" events that startNotingMotionTiming noted.
 */
function narrationSpan(
    narration: IMotionTimingEvent[],
    recordingIds: string[],
): { start: number; end: number } {
    const start = narration.find(
        (e) => e.event === "play" && e.what === recordingIds[0],
    );
    const end = [...narration]
        .reverse()
        .find(
            (e) =>
                e.event === "ended" &&
                e.what === recordingIds[recordingIds.length - 1],
        );
    if (!start || !end)
        throw new Error(
            "The page's narration never started or never ended; the motion check should have said so.",
        );
    return { start: start.at, end: end.at };
}
