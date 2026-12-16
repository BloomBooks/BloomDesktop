// A page's motion is still there, and still plays, after Bloom is closed and started again: the pan
// and zoom goes between the rectangles that were set before, with the page's recording and music,
// in the Motion tool's Preview and in the BloomPUB preview of the book as a Motion Book.
//
// Automates the manual test "Motion Survives Restart" (Test Case ID 551), whose steps are: "Here,
// preview means checking both Motion Tool Preview and Bloom Reader preview. Exit Bloom, start again.
// Motion should still work properly on targeted page." The Bloom Reader preview is the BloomPUB
// screen's preview, which runs Bloom Player, as Bloom Reader does. The case goes on from Test Case
// 550 (motion-music-paragraph-voice.spec.ts), so its page has a text box recorded as a whole and
// music too.
//
// The Motion tool gives a picture that has no rectangles a default pair when it opens on its page,
// so a page that lost its motion in the restart would still move. The test therefore drags both
// rectangles away from the defaults first, and checks that the motion uses the dragged ones. It
// quits Bloom straight from the page, with the Motion tool open, so the rectangles have to be saved
// on the way out.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { expectMotionBookPreviewToReadPages } from "../helpers/bloomPlayer";
import {
    addPageAndGetId,
    editablePageFrame,
    editBook,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    dragMotionRectangle,
    expectMotionToSpanNarration,
    getMotionRectangles,
    getMotionTiming,
    type IMotionTimingEvent,
    kBloomPlayerMovingPicture,
    kMotionToolMovingPicture,
    narrationSpan,
    playMotionPreview,
    startNotingMotionTiming,
    waitForMotionOnPage,
    waitForMotionToFinish,
} from "../helpers/motionTool";
import {
    chooseMusicFile,
    expectMusicThroughNarration,
    getEditedPageMusic,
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
    clickTalkingBookButton,
    getWholeBoxRecordedLength,
    importNarration,
    openToolboxWithTalkingBook,
    sampleNarrationFile,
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
        name: "motion-survives-restart",
        languages: ["en"],
        // The Motion tool, whole-text-box recording and publishing a Motion Book need a subscription.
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
const TEXT = "The bird sat on a branch. Then it flew away over the hill.";
/** How many copies of the suite's sample (about a second) the text box's recording is. */
const COPIES = 3;
/** The song that the page starts, as the Music tool saves it. */
const SONG = "page-song.mp3";

test("after Bloom is closed and started again, a page's motion still plays between the rectangles it was given, with its recording and music, in the Motion preview and the BloomPUB preview [Test Case ID 551]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    // The Talking Book helpers find their buttons, and the Publish helpers their screens, by their
    // English labels.
    await setUiStateViaApi(bloomApp, "en", false);

    const made = await step(
        "Make a book with a page that has a picture, a text box recorded as a whole, and music",
        async () => {
            const page = bloomApp.page;
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await setPageSize(page, "Device16x9Portrait");
            await enableToolForBook(page, bookFolder, "motion");
            await enableToolForBook(page, bookFolder, "music");
            const pageId = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, pageId);
            await chooseImageFile(page, PICTURE);
            await typeInGroup(page, TEXT_GROUP, L1, TEXT);

            const recording = test.info().outputPath("recording.mp3");
            fs.writeFileSync(
                recording,
                Buffer.concat(
                    Array(COPIES).fill(fs.readFileSync(sampleNarrationFile)),
                ),
            );
            await openToolboxWithTalkingBook(page);
            await importNarration(page, bookFolder, TEXT_GROUP, L1, recording);
            // Coming back to the page makes the Talking Book tool look for its recording again, and
            // listening to it makes the tool note how long it lasts, as after a real recording.
            const [cover] = await getPages(page);
            await goToPage(page, cover.id);
            await goToPage(page, pageId);
            await clickTalkingBookButton(page, "Listen");
            await expect
                .poll(() => getWholeBoxRecordedLength(page, TEXT_GROUP, L1), {
                    timeout: slowed(30000),
                    message:
                        "Listening to the page never noted how long its recording lasts.",
                })
                .toBeGreaterThan(2);
            const seconds = await getWholeBoxRecordedLength(
                page,
                TEXT_GROUP,
                L1,
            );
            const recordingId = await editablePageFrame(page)
                .locator(TEXT_GROUP)
                .first()
                .locator(`.bloom-editable[lang="${L1}"]`)
                .getAttribute("id");
            if (!recordingId || !seconds)
                throw new Error("The recorded text box has no id or length.");

            const [song] = writeLongSongs(test.info().outputPath("songs"), [
                SONG,
            ]);
            await chooseMusicFile(page, song);
            expect(
                await getEditedPageMusic(page),
                "test setup: the page should start the song as its music",
            ).toBe(SONG);
            return { bookFolder, pageId, recordingId, seconds };
        },
    );
    if (!made) throw new Error("The book was never made.");
    const { bookFolder, pageId, recordingId, seconds } = made;

    const rectangles = await step(
        "Open the Motion tool and drag both of its rectangles to new places",
        async () => {
            const page = bloomApp.page;
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
            const defaults = await getMotionRectangles(page);
            await dragMotionRectangle(page, "start", 0.15, 0.2);
            await dragMotionRectangle(page, "end", -0.2, 0.3);
            const dragged = await getMotionRectangles(page);
            expect(
                dragged.start,
                "test setup: the start rectangle should have left its default place",
            ).not.toBe(defaults.start);
            expect(
                dragged.end,
                "test setup: the end rectangle should have left its default place",
            ).not.toBe(defaults.end);
            return dragged;
        },
    );
    if (!rectangles) throw new Error("The rectangles were never dragged.");

    await step("Exit Bloom and start it again", async () => {
        await bloomApp.quitAndRestart();
        await setUiStateViaApi(bloomApp, "en", false);
    });

    /**
     * Check that one preview moved the page's picture to the end rectangle that was dragged, for as
     * long as the page's recording, with the page's music under it.
     */
    const expectMotionWithVoiceAndMusic = (
        moves: IMotionTimingEvent[],
        narration: IMotionTimingEvent[],
        audio: Awaited<ReturnType<typeof getNotedAudio>>,
        what: string,
    ) => {
        expect(
            [...new Set(moves.map((m) => m.finalRect))],
            `${what} should move the picture to the end rectangle set before the restart`,
        ).toEqual([rectangles.end]);
        expectMotionToSpanNarration(
            moves,
            narration,
            [recordingId],
            seconds,
            what,
        );
        const span = narrationSpan(narration, [recordingId]);
        expectMusicThroughNarration(audio, SONG, span.start, span.end, what);
    };

    await step(
        "Go back to the page, open the Motion tool, and check its rectangles and its Preview",
        async () => {
            const page = bloomApp.page;
            await editBook(page, bookFolder);
            await goToPage(page, pageId);
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
            expect(
                await getMotionRectangles(page),
                "after the restart, the page's motion should start and end where it was set to before",
            ).toEqual(rectangles);

            // The preview moves a copy of the picture in the page, and plays the recording and the
            // music in the toolbox.
            const pageFrame = editablePageFrame(page);
            const toolbox = toolboxFrame(page);
            await startNotingMotionTiming(pageFrame, kMotionToolMovingPicture);
            await startNotingMotionTiming(toolbox, kMotionToolMovingPicture);
            await startNotingAudio(toolbox);
            await playMotionPreview(page);
            expectMotionWithVoiceAndMusic(
                (await getMotionTiming(pageFrame)).filter(
                    (e) => e.event === "move",
                ),
                (await getMotionTiming(toolbox)).filter(
                    (e) => e.what === recordingId,
                ),
                await getNotedAudio(toolbox),
                "the Motion tool's Preview",
            );
        },
    );

    await step(
        "Show the book in the BloomPUB preview, in landscape, and check the page there",
        async () => {
            const page = bloomApp.page;
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            await turnBloomPubPreviewToLandscape(page);
            await startNotingMotionTiming(player, kBloomPlayerMovingPicture);
            await startNotingAudio(player);
            await expectMotionBookPreviewToReadPages(page, player, [
                {
                    pageId,
                    recordings: [{ id: recordingId, text: TEXT }],
                    what: "the page",
                },
            ]);
            await waitForMotionToFinish(player, pageId);
            const timing = (await getMotionTiming(player)).filter(
                (e) => e.pageId === pageId,
            );
            expectMotionWithVoiceAndMusic(
                timing.filter((e) => e.event === "move"),
                timing.filter((e) => e.what === recordingId),
                await getNotedAudio(player),
                "the BloomPUB preview",
            );
        },
    );
});
