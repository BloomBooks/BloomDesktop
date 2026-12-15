// An ePUB of a Talking Book shows every picture's description, the front cover's included, and its
// preview reads each one aloud with the description highlighted while its recording plays, whether
// the cover was recorded by sentence or by whole text box.
//
// Automates the manual test "ePUB Image Description Audio" (Test Case ID 572).
//
// The ePUB is read from the ePUB screen's preview, which shows the very files that Save... zips.
// Recording needs a microphone, which a test has not got. By sentence, addNarrationToSentences puts
// a recording under each id the Talking Book tool gave a sentence, where Bloom's own recording would
// go; by whole text box, the tool's own Import Recording gives each cover box its recording. "The
// audio should be heard" is a person listening; what the test reads instead is that the reader
// plays each description's clip of an audio file that the ePUB has, and has the description
// highlighted while that clip plays. The case's Play click in Readium is the preview's Play button.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiPost } from "../helpers/api";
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
    getEpubPreviewImageDescriptions,
    getEpubPreviewPageReadAloud,
    idInEpub,
    openEpubPublishScreen,
    playEpubPreviewReadAlong,
    setIncludeImageDescriptionsOnPage,
    showEpubPreview,
    showEpubPreviewPage,
    type EpubReadAlongEvent,
    type IEpubReadAloudClip,
} from "../helpers/epubPublish";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    addNarrationToSentences,
    importNarration,
    waitForSentencesMarked,
    waitForWholeBoxRecording,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "epub-image-description-audio",
        languages: ["en"],
        // Publishing an ePUB, and recording by whole text box, need a subscription.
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

const COVER_DESCRIPTION = "A bird flies over a hill.";
const PAGE_DESCRIPTION = "A small bird sits on a branch.";
const PAGE_TEXT = "The bird sings.";
const PAGE_TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;

/** How the cover's title and description are recorded. */
type CoverRecording = "By Sentence" | "By Whole Text Box";

/** A page of the book, with the ids that its description and its other text are read under. */
interface IRecordedPage {
    pageId: string;
    descriptionIds: string[];
    otherIds: string[];
}

// Both tests make their book in one collection, so each book has a title of its own: a second book
// of the same title would get a folder named "<title> - <id>", and findBookFolder would find the
// first book's.
const kVariants: { coverRecording: CoverRecording; TITLE: string }[] = [
    { coverRecording: "By Sentence", TITLE: "The Bird" },
    { coverRecording: "By Whole Text Box", TITLE: "The Hill" },
];

for (const { coverRecording, TITLE } of kVariants) {
    test(`an ePUB shows every picture's description and highlights each while it reads it aloud, with the cover recorded ${coverRecording.toLowerCase()} [Test Case ID 572]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(600000));

        const book = await step(
            "Make a book with a described picture on the cover and on a text page",
            async () => {
                const firstFolder = await makeBookFromTemplate(
                    page,
                    "Basic Book",
                );
                await addPage(page, "Basic Text & Image");
                await enableToolForBook(page, firstFolder, "imageDescription");
                const cover = (await getPages(page))[0];
                const [contentPage] = await getContentPages(page);

                await goToPage(page, cover.id);
                await typeInGroup(page, ".bookTitle", L1, TITLE);
                await chooseImageFile(page, PICTURE);
                await openImageDescriptionTool(page);
                await typeInGroup(
                    page,
                    kImageDescriptionGroup,
                    L1,
                    COVER_DESCRIPTION,
                );

                await goToPage(page, contentPage.id);
                await chooseImageFile(page, PICTURE);
                await typeInGroup(page, PAGE_TEXT_GROUP, L1, PAGE_TEXT);
                await typeInGroup(
                    page,
                    kImageDescriptionGroup,
                    L1,
                    PAGE_DESCRIPTION,
                );
                // Leaving the cover saved the title, and Bloom renamed the book's folder to match.
                const folder = await findBookFolder(page, TITLE);
                return { folder, coverId: cover.id, pageId: contentPage.id };
            },
        );
        if (!book) throw new Error("The book was not made.");

        const textPage = await step(
            "Record the text page's description and text by sentence",
            async (): Promise<IRecordedPage> => {
                await expandToolByHeader(page, "talkingBook");
                const descriptionIds = await waitForSentencesMarked(
                    page,
                    kImageDescriptionGroup,
                    L1,
                    [PAGE_DESCRIPTION],
                );
                const otherIds = await waitForSentencesMarked(
                    page,
                    PAGE_TEXT_GROUP,
                    L1,
                    [PAGE_TEXT],
                );
                await addNarrationToSentences(page, book.folder, [
                    ...descriptionIds,
                    ...otherIds,
                ]);
                return { pageId: book.pageId, descriptionIds, otherIds };
            },
        );
        if (!textPage) throw new Error("The text page was not recorded.");

        const cover = await step(
            `Record the cover's title and description ${coverRecording.toLowerCase()}`,
            async (): Promise<IRecordedPage> => {
                if (coverRecording === "By Sentence") {
                    await goToPage(page, book.coverId);
                    const otherIds = await waitForSentencesMarked(
                        page,
                        ".bookTitle",
                        L1,
                        [TITLE],
                    );
                    const descriptionIds = await waitForSentencesMarked(
                        page,
                        kImageDescriptionGroup,
                        L1,
                        [COVER_DESCRIPTION],
                    );
                    await addNarrationToSentences(page, book.folder, [
                        ...otherIds,
                        ...descriptionIds,
                    ]);
                    return { pageId: book.coverId, descriptionIds, otherIds };
                }
                // Make whole-text-box recording the collection's default before the cover is
                // shown, as choosing that mode in the tool does: the toolbox tells the tool about
                // a page a second time 600 ms after showing it (useToolLifecycle.ts), and that
                // second pass takes the mode from the box, or from this default, so a mode chosen
                // in the tool just before it can be lost. A person, slower than that, is not.
                await apiPost(
                    page,
                    "talkingBook/defaultAudioRecordingMode",
                    "TextBox",
                    "application/json",
                );
                await goToPage(page, book.coverId);
                await importNarration(page, book.folder, ".bookTitle", L1);
                await importNarration(
                    page,
                    book.folder,
                    kImageDescriptionGroup,
                    L1,
                );
                return {
                    pageId: book.coverId,
                    otherIds: [
                        await waitForWholeBoxRecording(
                            page,
                            book.folder,
                            ".bookTitle",
                            L1,
                        ),
                    ],
                    descriptionIds: [
                        await waitForWholeBoxRecording(
                            page,
                            book.folder,
                            kImageDescriptionGroup,
                            L1,
                        ),
                    ],
                };
            },
        );
        if (!cover) throw new Error("The cover was not recorded.");

        await step(
            'Publish as a flowable ePUB with "Include image descriptions on page" ticked, and preview it',
            async () => {
                await openEpubPublishScreen(page);
                await chooseEpubMode(page, "flowable");
                await setIncludeImageDescriptionsOnPage(page, true);
                await showEpubPreview(page);
            },
        );

        await step(
            "Press Play on the cover, and see its description shown, read aloud and highlighted",
            async () => {
                await expectDescriptionReadAndHighlighted(
                    page,
                    cover,
                    COVER_DESCRIPTION,
                    `the cover, recorded ${coverRecording.toLowerCase()}`,
                );
            },
        );
        await step(
            "Go to the text page, press Play, and see its description shown, read aloud and highlighted",
            async () => {
                await expectDescriptionReadAndHighlighted(
                    page,
                    textPage,
                    PAGE_DESCRIPTION,
                    "the text page",
                );
            },
        );
    });
}

/**
 * Show `recorded`'s page in the ePUB preview and check it: the page shows the picture's
 * description, `description`; its read-aloud reads the description and the page's other recorded
 * text, from audio files that the ePUB has; and pressing Play plays each clip, with its text
 * highlighted while its audio is playing.
 */
async function expectDescriptionReadAndHighlighted(
    page: Page,
    recorded: IRecordedPage,
    description: string,
    where: string,
): Promise<void> {
    const { frame } = await showEpubPreviewPage(page, recorded.pageId);
    const shownDescriptions = getEpubPreviewImageDescriptions(frame);
    await expect(
        shownDescriptions,
        `${where} of the ePUB should show the picture's description`,
    ).toHaveCount(1);
    await expect(shownDescriptions).toBeVisible();
    await expect(shownDescriptions).toHaveText(description);

    const clips = await getEpubPreviewPageReadAloud(page, frame);
    const descriptionIds = recorded.descriptionIds.map(idInEpub);
    const expectedIds = [...descriptionIds, ...recorded.otherIds.map(idInEpub)];
    expect(
        clips.map((clip) => clip.textId).sort(),
        `${where} should read aloud its description and its other text, each once`,
    ).toEqual(expectedIds.sort());
    for (const id of descriptionIds)
        expect(
            await textOf(frame, id),
            `the clip of ${where} that reads ${id} should point at the description`,
        ).toBe(description);
    for (const clip of clips) {
        expect(
            await epubPreviewHasFile(page, clip.audioUrl),
            `the ePUB should have the audio file ${clip.audioUrl} that ${where} plays`,
        ).toBe(true);
        expect(
            clip.clipEnd,
            `the clip of ${where} that reads ${clip.textId} should have some audio`,
        ).toBeGreaterThan(clip.clipBegin);
    }

    const events = await playEpubPreviewReadAlong(page, frame);
    const log = JSON.stringify(events);
    expect(
        events.some((e) => e.kind === "playing"),
        `pressing Play on ${where} should play its audio. What happened: ${log}`,
    ).toBe(true);
    for (const clip of clips)
        expect(
            highlightedDuringClip(events, clip),
            `while it reads ${where} aloud, the preview should highlight ${clip.textId} while ` +
                `its own clip (${clip.audioUrl} from ${clip.clipBegin} s to ${clip.clipEnd} s) ` +
                `plays. What happened: ${log}`,
        ).toBe(true);
}

/** How far, in seconds, the reader may be from a clip's edges when it puts the highlight on. */
const kHighlightAllowance = 0.3;

/**
 * Whether the read-aloud highlighted the text that `clip` reads while that clip was playing: with
 * its audio playing, from the clip's own file, at a time within the clip.
 */
function highlightedDuringClip(
    events: EpubReadAlongEvent[],
    clip: IEpubReadAloudClip,
): boolean {
    return events.some(
        (e) =>
            e.kind === "highlighted" &&
            e.id === clip.textId &&
            e.audioPlaying &&
            e.audioUrl === clip.audioUrl &&
            e.audioTime >= clip.clipBegin - kHighlightAllowance &&
            e.audioTime <= clip.clipEnd + kHighlightAllowance,
    );
}

/** The words of the element whose id is `id` on a page of the ePUB preview. */
async function textOf(frame: Frame, id: string): Promise<string | undefined> {
    return frame
        .locator(`[id="${id}"]`)
        .evaluate((element) => element.textContent?.trim());
}
