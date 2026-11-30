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
// recording is twice as long as the page text's, so the length of each clip of the page's joined
// audio shows whose recording the reader plays for it. "You can hear the audio" is a person
// listening; what the test reads instead is that each clip is sound, not silence.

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
    getEpubPreviewAudioLoudness,
    getEpubPreviewImageDescriptions,
    getEpubPreviewLayout,
    getEpubPreviewPageItems,
    getEpubPreviewPageReadAloud,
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
    waitForSentencesMarked,
    writeSecondSampleNarration,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";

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
    test.setTimeout(600000);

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
            const longRecording = test.info().outputPath("description.mp3");
            writeSecondSampleNarration(longRecording);
            await addNarrationToSentences(
                page,
                titledFolder,
                descriptionIds,
                longRecording,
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
 * `frame` (showEpubPreviewPage): it reads
 * the description and the page's text, each once; each clip plays a stretch of an audio file in
 * the ePUB that is sound, not silence; and the description's clip lasts twice as long as the
 * text's, as the description's recording does, so the reader plays each text's own recording.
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

    const lengths: Record<string, number> = {};
    for (const clip of clips) {
        expect(
            await epubPreviewHasFile(page, clip.audioUrl),
            `the ePUB should have the audio file ${clip.audioUrl} that ${where} plays`,
        ).toBe(true);
        expect(
            clip.clipEnd,
            `the clip of ${where} that reads ${clip.textId} should have some audio`,
        ).toBeGreaterThan(clip.clipBegin);
        const [loudness] = await getEpubPreviewAudioLoudness(
            page,
            clip.audioUrl,
            [{ start: clip.clipBegin, end: clip.clipEnd }],
        );
        // The suite's sample is quiet speech, about 0.006 as root mean square, and the silent
        // frames an mp3 can hold decode to 0.
        expect(
            loudness,
            `the clip of ${where} that reads ${clip.textId} should be sound, not silence (loudness as root mean square)`,
        ).toBeGreaterThan(0.001);
        lengths[clip.textId] = clip.clipEnd - clip.clipBegin;
    }
    expect(
        lengths[descriptionId] / lengths[textId],
        `${where} should play the description's recording, twice as long as the page text's, ` +
            `while it reads the description (clip lengths in seconds: ${JSON.stringify(lengths)})`,
    ).toBeCloseTo(2, 1);
}
