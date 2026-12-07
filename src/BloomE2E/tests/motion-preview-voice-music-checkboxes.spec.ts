// The Motion tool's Preview plays the page's narration only while its Voice checkbox is ticked, and
// the page's music only while its Music checkbox is ticked; the picture moves either way
// (motionTool.tsx toggleMotionPreviewPlaying, previewVoice and previewMusic).
//
// Automates the manual test "Motion Voice Music Checkboxes" (Test Case ID 549), whose steps are:
// "Here, preview means checking both Motion Tool Preview and Bloom Reader preview. In Motion Tool
// Preview, verify checkbox functionality of [x] Voice and [x] Music. (But if Music is turned on,
// it's a known issue that Voice will also play. BL-6034)". The checkboxes are only in the Motion
// tool: the BloomPUB preview, which runs Bloom Player as Bloom Reader does, has none, so the test
// checks them in the Motion tool's Preview only. Because of BL-6034, the test does not check that
// the narration stays silent with only Music ticked: the music preview starts the narration itself
// (musicToolControls.tsx previewBackgroundMusic).
//
// Recording needs a microphone, which a test has not got: the test puts a recording under each id
// the Talking Book tool gave a sentence, where Bloom's own recording would go, and presses "Listen
// to the whole page" so that the tool notes how long each lasts, as it does after a real recording.
// The music is a long song, so that it cannot end on its own during a preview. What the preview
// plays is read from the toolbox's audio players' own events (helpers/music.ts startNotingAudio):
// the narration plays through #player and the music through #pzMusicPlayer.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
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
    getMotionTiming,
    kMotionToolMovingPicture,
    playMotionPreview,
    startNotingMotionTiming,
    waitForMotionOnPage,
} from "../helpers/motionTool";
import {
    chooseMusicFile,
    filesHeardFromTheStart,
    getEditedPageMusic,
    getNotedAudio,
    startNotingAudio,
    writeLongSongs,
} from "../helpers/music";
import { setPageSize } from "../helpers/pageSize";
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
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-voice-music-checkboxes",
        languages: ["en"],
        // The Motion tool needs a subscription.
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
const SENTENCES = ["The bird sat on a branch.", "Then it flew away."];
/** The song that the page starts, as the Music tool shows and saves it. */
const SONG = "page-song.mp3";
/** The toolbox's audio element that plays the narration (audioRecording.ts getMediaPlayer). */
const NARRATION_PLAYER = "player";
/** The Motion tool's own audio element for the page's music (motionTool.tsx getPlayer). */
const MUSIC_PLAYER = "pzMusicPlayer";

test("the Motion tool's Preview plays the narration only with Voice ticked and the music only with Music ticked, and moves the picture either way [Test Case ID 549]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));
    // The Talking Book helpers and the Motion tool's checkboxes are found by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a book with a "Basic Text & Image" page that has a picture and two sentences, with the Motion and Music tools turned on`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const [first] = await getContentPages(page);
            await goToPage(page, first.id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(page, TEXT_GROUP, L1, SENTENCES.join(" "));
            await chooseImageFile(page, PICTURE);
            await enableToolForBook(page, bookFolder, "motion");
            await enableToolForBook(page, bookFolder, "music");
            return { bookFolder };
        },
    );
    if (!book) throw new Error("The book was not made.");

    const recordingIds = await step(
        "Record the page By Sentence in the Talking Book tool, a recording for each sentence, and Listen to the whole page",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await setRecordingMode(page, "By Sentence");
            const ids = await waitForSentencesMarked(
                page,
                TEXT_GROUP,
                L1,
                SENTENCES,
            );
            const sample = fs.readFileSync(sampleNarrationFile);
            for (const id of ids) {
                const file = narrationFilePath(book.bookFolder, id);
                fs.mkdirSync(Path.dirname(file), { recursive: true });
                fs.writeFileSync(file, sample);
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
                .toBe(SENTENCES[1]);
            // The tool notes how long each recording lasts (data-duration) once its player has
            // loaded it; the Motion preview lasts as long as those add up to.
            await clickTalkingBookButton(page, "Listen");
            for (const [index, id] of ids.entries())
                await expect(
                    editablePageFrame(page).locator(
                        `[id="${id}"][data-duration]`,
                    ),
                    `The Talking Book tool never noted how long the recording of "${SENTENCES[index]}" lasts.`,
                ).toHaveCount(1, { timeout: slowed(60000) });
            await waitForAudioToStop(page);
            return ids;
        },
    );
    if (!recordingIds) throw new Error("The page was not recorded.");
    const recordings = recordingIds.map((id) => `${id}.wav`);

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
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
        },
    );

    const combinations: {
        voice: boolean;
        music: boolean;
        expectNarration: boolean | "not checked";
        expectMusic: boolean;
    }[] = [
        { voice: true, music: true, expectNarration: true, expectMusic: true },
        {
            voice: true,
            music: false,
            expectNarration: true,
            expectMusic: false,
        },
        {
            voice: false,
            music: false,
            expectNarration: false,
            expectMusic: false,
        },
        // With Music ticked, the narration plays whatever Voice says (BL-6034, which the case
        // names as a known issue), so only the music is checked here.
        {
            voice: false,
            music: true,
            expectNarration: "not checked",
            expectMusic: true,
        },
    ];
    for (const c of combinations) {
        const ticked = `Voice ${c.voice ? "ticked" : "not ticked"}, Music ${c.music ? "ticked" : "not ticked"}`;
        await step(
            `With ${ticked}, press the Motion tool's Preview and check what it plays`,
            async () => {
                await setPreviewCheckbox(page, "Voice", c.voice);
                await setPreviewCheckbox(page, "Music", c.music);
                await waitForAudioToStop(page);
                await startNotingMotionTiming(
                    editablePageFrame(page),
                    kMotionToolMovingPicture,
                );
                await startNotingAudio(toolboxFrame(page));
                await playMotionPreview(page);
                const audio = await getNotedAudio(toolboxFrame(page));
                const whatPlayed = `the toolbox's players did: ${JSON.stringify(
                    audio.map((e) => [
                        e.player,
                        e.event,
                        e.file,
                        `${Math.round(e.currentTime * 1000)} ms in`,
                    ]),
                )}`;
                const moves = (
                    await getMotionTiming(editablePageFrame(page))
                ).filter((e) => e.event === "move");
                expect(
                    moves.length,
                    `with ${ticked}, the Preview should still move the picture (the Motion checkbox is always ticked)`,
                ).toBeGreaterThan(2);
                const narrationHeard = [
                    ...new Set(filesHeardFromTheStart(audio, NARRATION_PLAYER)),
                ];
                if (c.expectNarration === true)
                    expect(
                        narrationHeard,
                        `with ${ticked}, the Preview should read the page's recordings; ${whatPlayed}`,
                    ).toEqual(recordings);
                else if (c.expectNarration === false)
                    expect(
                        audio.filter((e) => e.player === NARRATION_PLAYER),
                        `with ${ticked}, the Preview should not play the page's recordings at all; ${whatPlayed}`,
                    ).toEqual([]);
                const musicHeard = filesHeardFromTheStart(audio, MUSIC_PLAYER);
                if (c.expectMusic)
                    expect(
                        musicHeard,
                        `with ${ticked}, the Preview should play the page's music; ${whatPlayed}`,
                    ).toEqual([SONG]);
                else
                    expect(
                        audio.filter((e) => e.player === MUSIC_PLAYER),
                        `with ${ticked}, the Preview should not play the page's music at all; ${whatPlayed}`,
                    ).toEqual([]);
            },
        );
    }
});

/** The Motion tool's Voice or Music checkbox, under its Preview button. */
function previewCheckbox(page: Page, label: "Voice" | "Music") {
    return toolboxFrame(page)
        .locator(".MuiAccordionDetails-root:has(#motion-preview)")
        .getByRole("checkbox", { name: label, exact: true });
}

/** Tick or untick the Motion tool's Voice or Music checkbox, and wait until it shows that. */
async function setPreviewCheckbox(
    page: Page,
    label: "Voice" | "Music",
    checked: boolean,
): Promise<void> {
    const box = previewCheckbox(page, label);
    if ((await box.isChecked()) !== checked) await box.click();
    if (checked) await expect(box).toBeChecked();
    else await expect(box).not.toBeChecked();
}

/**
 * Wait until neither of the toolbox's players is playing: the Talking Book tool's Listen goes on
 * reading the page after it has noted the lengths, and a Motion preview's narration and music go
 * through the same players, so a preview must start from quiet.
 */
async function waitForAudioToStop(page: Page): Promise<void> {
    await expect
        .poll(
            () =>
                toolboxFrame(page).evaluate(
                    (ids) =>
                        ids.filter((id) => {
                            const audio = document.getElementById(
                                id,
                            ) as HTMLAudioElement | null;
                            return !!audio && !audio.paused && !audio.ended;
                        }),
                    [NARRATION_PLAYER, MUSIC_PLAYER],
                ),
            {
                timeout: slowed(30000),
                message:
                    "The toolbox's audio players never went quiet before the Motion preview.",
            },
        )
        .toEqual([]);
}
