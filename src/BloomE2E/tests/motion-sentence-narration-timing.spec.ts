// In a page recorded By Sentence, the pan and zoom of the page's picture lasts as long as all of the
// page's recordings together, in the Motion tool's Preview and in the BloomPUB preview of the book
// as a Motion Book. The Motion tool works out how long to move the picture from the length of each
// sentence's recording (motionTool.tsx calculateDuration), and Bloom Player from the page's
// narration, so a page of several recordings has to move for their sum, not for one of them.
//
// Automates the manual test "Sentence Voice Motion Timing" (Test Case ID 546), whose steps are:
// "Add voice (sentence-mode). Check 1) Motion Tool Preview, 2) Bloom Reader Preview, and 3) Bloom
// Reader display. Observe pan and zoom which should be timed to complete audio for the entire
// page." The Bloom Reader preview is the BloomPUB screen's preview, which runs Bloom Player, as
// Bloom Reader does. "Bloom Reader display", the book on a phone, is not checked here.
//
// Recording needs a microphone, which a test has not got: the test puts a recording under each id
// the Talking Book tool gave a sentence, where Bloom's own recording would go, and presses "Listen
// to the whole page" so that the tool notes how long each lasts, as it does after a real recording.
// The two recordings differ in length, so a pan and zoom timed to only one of them would show.
// "Observe" is read from the picture itself: both previews move it by giving it a new CSS transform
// each animation frame, and the test notes when each one comes (helpers/motionTool.ts
// startNotingMotionTiming).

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
    kBloomPlayerMovingPicture,
    kMotionToolMovingPicture,
    playMotionPreview,
    startNotingMotionTiming,
    waitForMotionOnPage,
    waitForMotionToFinish,
} from "../helpers/motionTool";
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
        name: "motion-sentence-narration-timing",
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

test("on a page recorded By Sentence, the picture's pan and zoom lasts as long as all of the page's recordings, in the Motion preview and the BloomPUB preview [Test Case ID 546]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(400000));
    // The Talking Book helpers find the recording modes and buttons by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a Device 16x9 Portrait book with a "Basic Text & Image" page that has a picture and two sentences, with the Motion tool turned on`,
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
        "Open the Motion tool, press Preview, and check that the picture's pan and zoom lasts until both sentences have been read",
        async () => {
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
            // The preview moves a copy of the picture in the page, and plays the recordings in the
            // toolbox.
            await startNotingMotionTiming(
                editablePageFrame(page),
                kMotionToolMovingPicture,
            );
            await startNotingMotionTiming(
                toolboxFrame(page),
                kMotionToolMovingPicture,
            );
            const played = await playMotionPreview(page);
            expect(
                played
                    .filter((e) => e.event !== "error")
                    .map((e) => `${e.event}: ${e.id}`),
                "the Motion preview should play each sentence's recording, in order, to its end",
            ).toEqual(
                recorded.ids.flatMap((id) => [`play: ${id}`, `ended: ${id}`]),
            );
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
        "Turn the BloomPUB preview to the page, and check that Bloom Player reads both sentences while it moves the picture, and that the pan and zoom lasts until both have been read",
        async () => {
            await startNotingMotionTiming(player, kBloomPlayerMovingPicture);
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
        },
    );
});
