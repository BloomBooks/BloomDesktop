// A flowable ePUB of a Talking Book reads a picture's description aloud with its own recording,
// whether or not the description is on the page: with "Include image descriptions on page" ticked
// the description is shown under the picture, and unticked it is not, and either way the page's
// read-aloud plays the description's recording while it reads the description, and the page
// text's recording while it reads the page text.
//
// Automates the manual test "Flowable Image Description Audio" (Test Case ID 245).
//
// The ePUB is read from the ePUB screen's preview, which shows the very files that Save... zips.
// Save... itself opens the operating system's save dialog, which no test can answer. Recording
// needs a microphone, which a test has not got: addNarrationToSentences puts a recording under each
// id the Talking Book tool gave a sentence, where Bloom's own recording would go. The description's
// recording starts with kDescriptionSilence of silence before the suite's sample, and the page
// text's is the sample alone, so the length of each clip of the page's joined audio, and where in
// it the sound falls, show whose recording the reader plays for it. "You can hear the audio" is a
// person listening; what the test reads instead is that each clip sounds where its recording does.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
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
import {
    chooseEpubMode,
    epubPreviewHasFile,
    getEpubPreviewAudioDuration,
    getEpubPreviewAudioLoudness,
    getEpubPreviewImageDescriptions,
    getEpubPreviewLayout,
    getEpubPreviewPageItems,
    getEpubPreviewPageReadAloud,
    getEpubPreviewTextReadByClip,
    idInEpub,
    openEpubPublishScreen,
    setIncludeImageDescriptionsOnPage,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    addNarrationToSentences,
    sampleNarrationFile,
    silentMp3Frames,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "epub-flowable-image-description-audio",
        languages: ["en"],
        // Publishing an ePUB needs a subscription.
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

const TITLE = "The Bird";
const DESCRIPTION = "A small bird sits on a branch.";
const PAGE_TEXT = "The bird sings.";
/** Seconds of silence at the start of the description's recording, before the sample. */
const kDescriptionSilence = 1.6;
const PAGE_TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;

/** The described page of the book, and the ids Bloom gave the recordings on it. */
interface IDescribedPage {
    pageId: string;
    descriptionIds: string[];
    textIds: string[];
}

test("a flowable ePUB reads a picture's description aloud with its own recording, shown on the page or not [Test Case ID 245]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const described = await step(
        "Make a book with a page that has a picture with a description, and text, and record both",
        async (): Promise<IDescribedPage> => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await enableToolForBook(page, bookFolder, "imageDescription");
            const cover = (await getPages(page))[0];
            const [contentPage] = await getContentPages(page);

            await goToPage(page, cover.id);
            await typeInGroup(page, ".bookTitle", L1, TITLE);
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, PICTURE);
            await typeInGroup(page, PAGE_TEXT_GROUP, L1, PAGE_TEXT);
            await openImageDescriptionTool(page);
            await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);

            await expandToolByHeader(page, "talkingBook");
            const descriptionIds = await waitForSentencesMarked(
                page,
                kImageDescriptionGroup,
                L1,
                [DESCRIPTION],
            );
            const textIds = await waitForSentencesMarked(
                page,
                PAGE_TEXT_GROUP,
                L1,
                [PAGE_TEXT],
            );
            // Leaving the cover saved the title, and Bloom renamed the book's folder to match it.
            const titledFolder = await findBookFolder(page, TITLE);
            const descriptionRecording = test
                .info()
                .outputPath("description.mp3");
            fs.writeFileSync(
                descriptionRecording,
                Buffer.concat([
                    silentMp3Frames(kDescriptionSilence),
                    fs.readFileSync(sampleNarrationFile),
                ]),
            );
            await addNarrationToSentences(
                page,
                titledFolder,
                descriptionIds,
                descriptionRecording,
            );
            await addNarrationToSentences(
                page,
                titledFolder,
                textIds,
                sampleNarrationFile,
            );
            return { pageId: contentPage.id, descriptionIds, textIds };
        },
    );
    if (!described) throw new Error("The book was not made.");

    await step(
        'Publish as a flowable ePUB with "Include image descriptions on page" ticked',
        async () => {
            await openEpubPublishScreen(page);
            await chooseEpubMode(page, "flowable");
            await setIncludeImageDescriptionsOnPage(page, true);
            await showEpubPreview(page);
        },
    );
    await step(
        "Check that the page shows the description under the picture, and reads it aloud with its own recording",
        async () => {
            const { frame } = await showEpubPreviewPage(page, described.pageId);
            const descriptions = getEpubPreviewImageDescriptions(frame);
            await expect(
                descriptions,
                "the page of the ePUB should show the picture's description",
            ).toHaveCount(1);
            await expect(descriptions).toBeVisible();
            expect(
                await getEpubPreviewPageItems(frame),
                "the page of the ePUB should show the picture, then its description under it, then the page's text",
            ).toEqual([
                {
                    kind: "picture",
                    content: expect.stringMatching(/^bird\d*\.png$/),
                },
                { kind: "description", content: DESCRIPTION },
                { kind: "text", content: PAGE_TEXT },
            ]);
            await expectEachTextReadWithItsRecording(
                page,
                frame,
                described,
                "with the descriptions on the page",
            );
        },
    );

    await step(
        'Publish the flowable ePUB again with "Include image descriptions on page" unticked',
        async () => {
            await setIncludeImageDescriptionsOnPage(page, false);
            await showEpubPreview(page);
        },
    );
    await step(
        "Check that the page does not show the description, but still reads it aloud with its own recording",
        async () => {
            const { frame } = await showEpubPreviewPage(page, described.pageId);
            await expect(
                getEpubPreviewImageDescriptions(frame),
                "the page of the ePUB should not show the picture's description",
            ).toHaveCount(0);
            expect(
                await getEpubPreviewPageItems(frame),
                "the page of the ePUB should show the picture and the page's text, and not the description",
            ).toEqual([
                {
                    kind: "picture",
                    content: expect.stringMatching(/^bird\d*\.png$/),
                },
                { kind: "text", content: PAGE_TEXT },
            ]);
            await expectEachTextReadWithItsRecording(
                page,
                frame,
                described,
                "without the descriptions on the page",
            );
        },
    );
});

/**
 * Check the read-aloud of the described page of the flowable ePUB the preview is showing, in
 * `frame` (showEpubPreviewPage): it reads the description and the page's text, each once, and
 * each clip points at that text on the page; each clip plays a stretch of an audio file in the
 * ePUB; the description's clip lasts kDescriptionSilence longer than the text's and is silent for
 * that long before it sounds, while the text's sounds all through, as their recordings do, so the
 * reader plays each text's own recording while it reads that text, loud enough to hear; and each
 * clip ends within its audio file.
 */
async function expectEachTextReadWithItsRecording(
    page: Page,
    frame: Frame,
    described: IDescribedPage,
    how: string,
): Promise<void> {
    const where = `the described page of the flowable ePUB ${how}`;
    expect(
        await getEpubPreviewLayout(page),
        "the ePUB should be laid out as flowable",
    ).toBe("flowable");
    const clips = await getEpubPreviewPageReadAloud(page, frame);
    const descriptionId = idInEpub(described.descriptionIds[0]);
    const textId = idInEpub(described.textIds[0]);
    expect(
        clips.map((clip) => clip.textId).sort(),
        `${where} should read aloud the description and the page's text, each once`,
    ).toEqual([descriptionId, textId].sort());

    for (const clip of clips) {
        expect(
            await getEpubPreviewTextReadByClip(frame, clip.textId),
            `the clip of ${where} that reads ${clip.textId} should point at that text on the page`,
        ).toBe(clip.textId === descriptionId ? DESCRIPTION : PAGE_TEXT);
        expect(
            await epubPreviewHasFile(page, clip.audioUrl),
            `the ePUB should have the audio file ${clip.audioUrl} that ${where} plays`,
        ).toBe(true);
        expect(
            clip.clipEnd,
            `the clip of ${where} that reads ${clip.textId} should have some audio`,
        ).toBeGreaterThan(clip.clipBegin);
        // The browser and Bloom may measure an mp3's length a frame apart (26 ms).
        expect(
            clip.clipEnd,
            `the clip of ${where} that reads ${clip.textId} should end within its audio file`,
        ).toBeLessThanOrEqual(
            (await getEpubPreviewAudioDuration(page, clip.audioUrl)) + 0.03,
        );
    }
    const description = clips.find((clip) => clip.textId === descriptionId)!;
    const text = clips.find((clip) => clip.textId === textId)!;
    // Bloom joins a page's recordings into one file, so each clip must be a stretch of its own:
    // two clips that overlap would play one recording, or part of it, for both texts.
    if (description.audioUrl === text.audioUrl)
        expect(
            description.clipEnd <= text.clipBegin ||
                text.clipEnd <= description.clipBegin,
            `on ${where}, the description's clip and the page text's should not overlap ` +
                `(${JSON.stringify({ description, text })})`,
        ).toBe(true);
    const lengths = {
        description: description.clipEnd - description.clipBegin,
        text: text.clipEnd - text.clipBegin,
    };
    expect(
        lengths.description - lengths.text,
        `${where} should play, while it reads the description, a clip as much longer than the ` +
            `page text's as the description's recording is (clip lengths in seconds: ${JSON.stringify(lengths)})`,
    ).toBeCloseTo(kDescriptionSilence, 1);

    // Each span is kept a little inside the silence or the sound it measures, so that where the
    // two meet does not blur it.
    const [descriptionSilence] = await getEpubPreviewAudioLoudness(
        page,
        description.audioUrl,
        [
            {
                start: description.clipBegin + 0.2,
                end: description.clipBegin + kDescriptionSilence - 0.3,
            },
        ],
    );
    const [descriptionSound] = await getEpubPreviewAudioLoudness(
        page,
        description.audioUrl,
        [
            {
                start: description.clipBegin + kDescriptionSilence + 0.3,
                end: description.clipEnd - 0.2,
            },
        ],
    );
    const [textOpening, textRest] = await getEpubPreviewAudioLoudness(
        page,
        text.audioUrl,
        [
            {
                start: text.clipBegin + 0.1,
                end: text.clipBegin + lengths.text / 2,
            },
            {
                start: text.clipBegin + lengths.text / 2,
                end: text.clipEnd - 0.2,
            },
        ],
    );
    const loudness = JSON.stringify({
        descriptionSilence,
        descriptionSound,
        textOpening,
        textRest,
    });
    // The suite's sample is quiet speech, about 0.006 as root mean square, so a part played at a
    // third of that is too quiet to be the recording.
    expect(
        [descriptionSound, textOpening, textRest].every(
            (sound) => sound > 0.002 && descriptionSilence * 20 < sound,
        ),
        `${where} should play the description's recording, silent and then sounding, while it ` +
            `reads the description, and the page text's, sounding all through, while it reads the ` +
            `text (loudness, as root mean square, of each part: ${loudness})`,
    ).toBe(true);
}
