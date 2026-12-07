// A bilingual Talking Book plays correctly when it is published: a page whose text and image
// description are each in two languages, with Language 1 recorded by sentence and Language 2
// recorded as whole text boxes, plays every recording, in the order the page shows its texts and
// each under its own text, in the ePUB and in the BloomPUB that Bloom Reader shows.
//
// Automates the manual test "Bilingual Recording Playback" (Test Case ID 512).
//
// Recording needs a microphone, which a test has not got. Language 1's sentences get their
// recordings the way addNarration does: a file under each id the Talking Book tool gave a
// sentence, where Bloom's own recording would go. Language 2's boxes get theirs through the tool's
// real Import Recording, which Bloom offers only in whole-text-box mode, so the two languages are
// recorded in different modes as the case asks. Every recording starts with a stretch of silence
// of its own length, so the length of each clip of the ePUB's page audio, and where sound starts
// in it, show whose recording the reader plays there.
//
// "Confirm playback is correct" is a person listening while the texts light up. What the test
// reads instead is which recording each text plays, in what order, and what is highlighted while
// it plays. The ePUB is read from the ePUB screen's preview, which shows the very files that
// Save... zips. Bloom Reader shows a BloomPUB with Bloom Player, which is what the BloomPUB
// screen's preview runs, so the test plays the book there; the phone itself is left unchecked.
//
// The case's note to turn on Performance Measuring and watch it is for the tester watching Bloom's
// memory and speed while they work; it is not something the published book does, so the test does
// not check it.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    expectPreviewPageToPlayRecordings,
    type IPreviewRecording,
} from "../helpers/bloomPlayer";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getEpubAudioSoundOnsets,
    getEpubPreviewPageReadAloud,
    idInEpub,
    openEpubPublishScreen,
    playEpubPreviewReadAlong,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    expectLanguageRows,
    openPublishDestination,
    showBloomPubPreview,
} from "../helpers/publish";
import {
    importNarration,
    narrationFilePath,
    sampleNarrationFile,
    setRecordingMode,
    silentMp3Frames,
    waitForSentencesMarked,
    waitForWholeBoxRecording,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "bilingual-recording-playback",
        languages: ["en", "fr"],
        // The image description tool, whole-text-box recording (and so Import Recording) and
        // publishing a Talking Book ePUB need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en" as const;
const L2 = "fr" as const;
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

const TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;

/**
 * What each box says. Each has two sentences, so that recording by sentence and recording the
 * whole box differ.
 */
const TEXTS = {
    description: {
        [L1]: ["A bird sits on a branch.", "It is singing."],
        [L2]: ["Un oiseau est sur une branche.", "Il chante."],
    },
    page: {
        [L1]: ["The bird likes the sun.", "It sings all day."],
        [L2]: ["L'oiseau aime le soleil.", "Il chante toute la journée."],
    },
};

/** How much longer, in seconds, the silence that opens each recording is than the one before. */
const SILENCE_STEP = 0.5;
/** How far, in seconds, a part of the ePUB's page audio may be from its recording's length. */
const LENGTH_ALLOWANCE = 0.15;
/**
 * How far, in seconds, sound may start from where a clip's own recording puts it in the ePUB's
 * joined page audio. Under half of SILENCE_STEP, so it still tells each recording from the next.
 */
const ONSET_ALLOWANCE = 0.2;

/** One recording on the page: what Bloom Player should highlight while it plays, and its id. */
interface IRecording extends IPreviewRecording {
    /** Which language's box it is in, and whether by sentence or the whole box. */
    what: string;
}

/**
 * A recording that opens with `index` steps of silence before the sample, so that its length is
 * its own.
 */
function recordingContent(index: number): Buffer {
    return Buffer.concat([
        silentMp3Frames(SILENCE_STEP * index),
        fs.readFileSync(sampleNarrationFile),
    ]);
}

test("a bilingual page recorded in a different mode for each language plays correctly in the ePUB and the BloomPUB [Test Case ID 512]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));

    const book = await step(
        "Make a bilingual book with a Basic Text & Image page, and type its text and its picture's description in both languages",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await setContentLanguages(page, [L1, L2]);
            await chooseImageFile(page, PICTURE);
            for (const language of [L1, L2])
                await typeInGroup(
                    page,
                    TEXT_GROUP,
                    language,
                    TEXTS.page[language].join(" "),
                );
            await enableToolForBook(page, bookFolder, "imageDescription");
            await openImageDescriptionTool(page);
            for (const language of [L1, L2])
                await typeInGroup(
                    page,
                    kImageDescriptionGroup,
                    language,
                    TEXTS.description[language].join(" "),
                );
            return { bookFolder, pageId: contentPage.id };
        },
    );
    if (!book) throw new Error("The book was not made.");

    const recordings = await step(
        `Record ${L1} by sentence and ${L2} as whole text boxes, both the text and the description`,
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await clickInGroup(page, TEXT_GROUP, L1);
            await setRecordingMode(page, "By Sentence");
            const ids = {
                description: await waitForSentencesMarked(
                    page,
                    kImageDescriptionGroup,
                    L1,
                    TEXTS.description[L1],
                ),
                page: await waitForSentencesMarked(
                    page,
                    TEXT_GROUP,
                    L1,
                    TEXTS.page[L1],
                ),
            };

            // The order the page shows its texts in, and a reader hears them: the picture, with
            // its description, comes before the page's text on this page, and in each box
            // Language 1 comes before Language 2.
            const order: IRecording[] = [];
            for (const group of ["description", "page"] as const) {
                const selector =
                    group === "description"
                        ? kImageDescriptionGroup
                        : TEXT_GROUP;
                TEXTS[group][L1].forEach((text, i) =>
                    order.push({
                        id: ids[group][i],
                        text,
                        what: `${L1} ${group} sentence ${i + 1}`,
                    }),
                );
                const index = order.length;
                const file = testInfo.outputPath(`${L2}-${group}.mp3`);
                fs.writeFileSync(file, recordingContent(index));
                await importNarration(
                    page,
                    book.bookFolder,
                    selector,
                    L2,
                    file,
                );
                order.push({
                    id: await waitForWholeBoxRecording(
                        page,
                        book.bookFolder,
                        selector,
                        L2,
                    ),
                    text: TEXTS[group][L2].join(" "),
                    what: `${L2} ${group} box`,
                });
            }
            order.forEach((recording, index) => {
                if (recording.what.startsWith(L1))
                    fs.writeFileSync(
                        narrationFilePath(book.bookFolder, recording.id),
                        recordingContent(index),
                    );
            });
            expect(
                new Set(order.map((r) => r.id)).size,
                `test setup: each recording should have an id of its own: ${JSON.stringify(order)}`,
            ).toBe(order.length);
            return order;
        },
    );
    if (!recordings) throw new Error("The page was not recorded.");
    const log = JSON.stringify(recordings);

    const shown = await step(
        "Publish as an ePUB and preview the page",
        async () => {
            await openEpubPublishScreen(page);
            await showEpubPreview(page);
            return showEpubPreviewPage(page, book.pageId);
        },
    );
    if (!shown) throw new Error("The ePUB preview never showed the page.");

    await step(
        "Check that the ePUB reads every recording of both languages in the page's order, each under its own text",
        async () => {
            const clips = await getEpubPreviewPageReadAloud(page, shown.frame);
            const clipLog = JSON.stringify(clips);
            expect(
                clips.map((clip) => clip.textId),
                `the ePUB's read-aloud of the page should list both languages' recordings, in the order the page shows them (${log}): ${clipLog}`,
            ).toEqual(recordings.map((r) => idInEpub(r.id)));
            // Each recording opens with silence SILENCE_STEP longer than the one before it, so
            // each clip of the page's joined audio must be that much longer than the first one:
            // a clip that played another text's recording would have that recording's length.
            const lengths = clips.map((clip) => clip.clipEnd - clip.clipBegin);
            lengths.forEach((length, index) =>
                expect(
                    Math.abs(length - lengths[0] - SILENCE_STEP * index),
                    `the ePUB should play the ${recordings[index].what}'s own recording for it, ${SILENCE_STEP * index} s longer than the first one's: ${clipLog}`,
                ).toBeLessThan(LENGTH_ALLOWANCE),
            );
            // Those lengths are what the media overlay says. What the joined audio really plays
            // in each clip shows in the silence that opens it: sound starts SILENCE_STEP later
            // in each clip than in the one before it, counted from where the clip begins.
            expect(
                new Set(clips.map((clip) => clip.audioUrl)).size,
                `the ePUB should join the page's recordings into one audio file: ${clipLog}`,
            ).toBe(1);
            const onsets = await getEpubAudioSoundOnsets(
                page,
                clips[0].audioUrl,
                clips.map((clip) => clip.clipBegin),
            );
            const onsetLog = `sound starts at ${JSON.stringify(onsets)} s, after clips that begin at ${JSON.stringify(clips.map((clip) => clip.clipBegin))} s`;
            if (onsets[0] === null)
                throw new Error(
                    `The ePUB's joined page audio has no sound in its first clip: ${onsetLog}`,
                );
            const lead = onsets[0] - clips[0].clipBegin;
            onsets.forEach((onset, index) =>
                expect(
                    Math.abs(
                        (onset ?? Infinity) -
                            clips[index].clipBegin -
                            lead -
                            SILENCE_STEP * index,
                    ),
                    `in the ePUB's joined page audio, the ${recordings[index].what}'s clip should open with its own recording, whose sound starts ${SILENCE_STEP * index} s later than the first one's: ${onsetLog}`,
                ).toBeLessThan(ONSET_ALLOWANCE),
            );

            const events = await playEpubPreviewReadAlong(page, shown.frame);
            const read: string[] = [];
            // The reader marks each text as it reads it; the order of those marks is the order it
            // read.
            for (const event of events)
                if (
                    event.kind === "highlighted" &&
                    read[read.length - 1] !== event.id
                )
                    read.push(event.id);
            expect(
                read,
                `after Play, the ePUB preview should read aloud both languages' texts in the page's order (${log})`,
            ).toEqual(recordings.map((r) => idInEpub(r.id)));
        },
    );

    const player = await step(
        "Publish the book as a BloomPUB, check that both languages' narration goes in, and show it in the preview",
        async () => {
            await switchTab(page, "collection");
            await openPublishDestination(page, "BloomPUB");
            await expectLanguageRows(
                page,
                "audio",
                [
                    {
                        name: "English",
                        incomplete: false,
                        checked: true,
                        disabled: false,
                    },
                    {
                        name: "French",
                        incomplete: false,
                        checked: true,
                        disabled: false,
                    },
                ],
                "The BloomPUB screen did not offer both languages' narration, ticked.",
            );
            return showBloomPubPreview(page);
        },
    );
    if (!player) throw new Error("The BloomPUB preview never opened.");

    await step(
        "Turn to the page in the BloomPUB preview and check that it plays every recording of both languages in the page's order, each under its own text",
        async () => {
            const played = await expectPreviewPageToPlayRecordings(
                page,
                player,
                book.pageId,
                recordings,
                "the bilingual page",
            );
            expect(
                played,
                `Bloom Player should play both languages' recordings in the order the page shows them (${log})`,
            ).toEqual(recordings.map((r) => r.id));
        },
    );
});
