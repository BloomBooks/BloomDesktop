// On a page whose text box is recorded as a whole (the Talking Book tool's "By Whole Text Box"
// mode, which the manual case calls paragraph mode) and that also starts music, the picture's pan
// and zoom, the page's music and the box's recording all play together, in the Motion tool's
// Preview and in the BloomPUB preview of the book as a Motion Book. The Motion tool's Preview starts
// the motion, the narration and the music side by side (motionTool.tsx toggleMotionPreviewPlaying),
// and the music preview starts a narration player of its own (musicToolControls.tsx
// previewBackgroundMusic), so the recording should still be read once, to its end, while the music
// plays under it.
//
// Automates the manual test "Motion Music Paragraph Voice" (Test Case ID 550), whose steps are:
// "Here, preview means checking both Motion Tool Preview and Bloom Reader preview. For voice
// (paragraph-mode), add music. Previews & BR should now have motion plus music plus voice." The
// Bloom Reader preview is the BloomPUB screen's preview, which runs Bloom Player, as Bloom Reader
// does. "BR", the book in Bloom Reader on a phone, is not checked here. Test Case 548 is the same
// case for a book recorded By Sentence (motion-music-voice-together.spec.ts).
//
// Recording needs a microphone, which a test has not got: the test puts a recording under the id
// the Talking Book tool gave the text box, where Bloom's own recording would go, and presses
// "Listen to the whole page" so that the tool notes how long it lasts, as it does after a real
// recording.
// The music is a long song, so that it cannot end on its own while the page is read. "Motion" is
// read from the picture itself: both previews move it by giving it a new CSS transform each
// animation frame, and the test notes when each one comes (helpers/motionTool.ts
// startNotingMotionTiming); "music" from the music player's own events (helpers/music.ts
// startNotingAudio).

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost } from "../helpers/api";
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
    getRecordingMode,
    getTextBoxRecordingMode,
    narrationFilePath,
    sampleNarrationFile,
    setRecordingMode,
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
        name: "motion-music-paragraph-voice",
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
/** The page's text, which is recorded as a whole. */
const TEXT = "The bird sat on a branch. Then it flew away over the hill.";
/** The second page's text, which is not recorded. */
const OTHER_TEXT = "The hill was green.";
/** How many copies of the suite's sample the text box's recording is. */
const COPIES = 3;

/** The song that the page starts, as the Music tool shows and saves it. */
const SONG = "page-song.mp3";

test("on a page whose text box is recorded as a whole and that starts music, the picture moves, the music plays and the recording is read once, together, in the Motion preview and the BloomPUB preview [Test Case ID 550]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));
    // The Talking Book helpers find the recording modes and buttons by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a Device 16x9 Portrait book with a "Basic Text & Image" page that has a picture and two sentences, and a second page after it, with the Motion and Music tools turned on`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await addPage(page, "Basic Text & Image");
            const [first, second] = await getContentPages(page);
            // The second page has text of its own, so that the Talking Book tool makes it current
            // when the page is shown (see the recording step).
            await goToPage(page, second.id);
            await typeInGroup(page, TEXT_GROUP, L1, OTHER_TEXT);
            await goToPage(page, first.id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(page, TEXT_GROUP, L1, TEXT);
            await chooseImageFile(page, PICTURE);
            await enableToolForBook(page, bookFolder, "motion");
            await enableToolForBook(page, bookFolder, "music");
            return { bookFolder, pageId: first.id, otherPageId: second.id };
        },
    );
    if (!book) throw new Error("The book was not made.");

    const recorded = await step(
        "Record the page's text box as a whole in the Talking Book tool (By Whole Text Box), and Listen to the whole page",
        async () => {
            // Make whole-text-box recording the collection's default first, as choosing that mode
            // in the tool does. The toolbox tells the tool about the page a second time 600 ms
            // after opening it (useToolLifecycle.ts), and that second pass takes the mode from the
            // box, or from this default: a mode chosen in the tool just before it can be lost. A
            // person, slower than that, is not.
            await apiPost(
                page,
                "talkingBook/defaultAudioRecordingMode",
                "TextBox",
                "application/json",
            );
            await expandToolByHeader(page, "talkingBook");
            await setRecordingMode(page, "By Whole Text Box");
            expect(
                await getRecordingMode(page),
                "test setup: the Talking Book tool should record the text box as a whole",
            ).toBe("By Whole Text Box");
            // In this mode the tool marks the text box itself as the one thing to record, and its
            // id names the recording.
            const box = editablePageFrame(page)
                .locator(TEXT_GROUP)
                .first()
                .locator(`.bloom-editable[lang="${L1}"]`);
            await expect(
                box,
                "The Talking Book tool never marked the text box as one recording.",
            ).toHaveClass(/\baudio-sentence\b/, { timeout: slowed(30000) });
            await expect(
                box.locator(".audio-sentence"),
                "The Talking Book tool still marks sentences inside the text box.",
            ).toHaveCount(0);
            expect(
                await getTextBoxRecordingMode(page, TEXT_GROUP, L1),
                "test setup: the text box should be recorded as a whole",
            ).toBe("TextBox");
            const id = (await box.getAttribute("id")) ?? "";
            expect(id, "test setup: the text box should have an id").not.toBe(
                "",
            );
            const file = narrationFilePath(book.bookFolder, id);
            fs.mkdirSync(Path.dirname(file), { recursive: true });
            fs.writeFileSync(
                file,
                Buffer.concat(
                    Array(COPIES).fill(fs.readFileSync(sampleNarrationFile)),
                ),
            );
            // The tool tried to load the box's recording when it made the box current, before
            // the file was there, and does not load it again while the box stays current
            // (audioRecording.ts setCurrentAudioId ignores the id that is already current). A real
            // recording loads it as it is made; here a visit to the next page, whose text box the
            // tool then makes current, and back makes the tool load it afresh.
            await goToPage(page, book.otherPageId);
            await expect
                .poll(() => getCurrentAudioSegmentText(page), {
                    timeout: slowed(30000),
                    message:
                        "The Talking Book tool never made the second page's text current.",
                })
                .toBe(OTHER_TEXT);
            await goToPage(page, book.pageId);
            await expect
                .poll(() => getCurrentAudioSegmentText(page), {
                    timeout: slowed(30000),
                    message:
                        "The Talking Book tool never made the page's text box current again.",
                })
                .toBe(TEXT);
            // The tool notes how long the recording lasts (data-duration) once its player has
            // loaded it (audioRecording.ts durationChanged); a real recording gets its length the
            // same way.
            await clickTalkingBookButton(page, "Listen");
            const timed = editablePageFrame(page).locator(
                `[id="${id}"][data-duration]`,
            );
            await expect(
                timed,
                "The Talking Book tool never noted how long the text box's recording lasts.",
            ).toHaveCount(1, { timeout: slowed(60000) });
            const seconds = Number(await timed.getAttribute("data-duration"));
            expect(
                seconds,
                "test setup: the recording should last a few seconds",
            ).toBeGreaterThan(2);
            // Listen goes on reading the page through the toolbox's #player after the length is
            // noted; the Motion preview uses the same player, so it must be quiet first.
            await expect
                .poll(
                    () =>
                        toolboxFrame(page)
                            .locator("#player")
                            .evaluate(
                                (audio: HTMLAudioElement, boxId) =>
                                    audio.ended &&
                                    decodeURIComponent(audio.src).includes(
                                        boxId,
                                    ),
                                id,
                            ),
                    {
                        timeout: slowed(30000),
                        message:
                            "The Talking Book tool's Listen never finished reading the page.",
                    },
                )
                .toBe(true);
            return { ids: [id], seconds: Math.round(seconds * 100) / 100 };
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
        "Open the Motion tool, press Preview, and check that the picture moves, the music plays and the recording is read once, together",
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
            // The Motion tool starts the narration, and so does the music preview that it starts
            // with it (musicToolControls.tsx previewBackgroundMusic), both through the toolbox's
            // #player, so the recording is told to play twice. What a person hears is each
            // recording that began to sound from its start: one stopped before any sound came is
            // not heard, and one heard and then started over is heard twice.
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
                `the Motion preview should read the text box's recording once; ${whatPlayed}`,
            ).toEqual(recorded.ids.map((id) => `${id}.wav`));
            expect(
                played
                    .filter((e) => e.event === "ended" || e.event === "error")
                    .map((e) => `${e.event}: ${e.id}`),
                `the Motion preview should play the text box's recording to its end (Bloom noted that it lasts ${recorded.seconds} s); ${whatPlayed}`,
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
        "Turn the BloomPUB preview to the page, and check that Bloom Player moves the picture, plays the music and reads the recording once, together",
        async () => {
            await startNotingMotionTiming(player, kBloomPlayerMovingPicture);
            await startNotingAudio(player);
            await expectMotionBookPreviewToReadPages(page, player, [
                {
                    pageId: book.pageId,
                    recordings: recorded.ids.map((id) => ({ id, text: TEXT })),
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
            const span = narrationSpan(
                timing.filter((e) => recorded.ids.includes(e.what)),
                recorded.ids,
            );
            expectMusicThroughNarration(
                await getNotedAudio(player),
                SONG,
                span.start,
                span.end,
                "the BloomPUB preview",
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
