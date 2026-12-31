// In a motion book, the recordings of a comic speech bubble and of a text block on the moving
// picture each play once, with their text highlighted, in the Motion tool's Preview and in the
// BloomPUB preview of the book as a Motion Book. Both previews show a copy of the picture, with its
// bubble and text block, that moves over the page; BL-15210 once had each of them play the
// original's recording and the copy's, so each recording played twice.
//
// Automates the manual test "BL-15210 - Comic bubble audio plays once" (Test Case ID 697), with
// the steps of its older form (bloom-test-cases TC614): a Device 16x9 Portrait book with two
// "Just an Image" pages, each with a picture, a Text Block and a speech bubble on it. Page 1 is
// recorded By Sentence and page 2 By Whole Text Box; then the Motion tool's Preview plays each page.
//
// Recording needs a microphone, which a test has not got. On page 1, the test puts a recording
// under each id the Talking Book tool gave a sentence, where Bloom's own recording would go. On page
// 2, it gives each box its recording through the tool's Import Recording, which is how Bloom
// records a whole text box from a file. Each recording is a different length, so the test can tell
// which one played. The case's car and flower pictures from the Image Toolbox's online search are
// replaced by pictures of the suite's own.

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
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    playMotionPreview,
    waitForMotionOnPage,
    type IMotionPreviewEvent,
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
    importNarrationIntoCurrentBox,
    narrationFilePath,
    sampleNarrationFile,
    setRecordingMode,
    waitForNarrationSentencesToCover,
    waitForSentencesMarked,
    waitForWholeBoxRecording,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-comic-bubble-audio-plays-once",
        languages: ["en"],
        // The case grants a subscription before it starts; the Motion tool, speech bubbles and
        // whole-text-box recording are done under one.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);

/** The picture box of a "Just an Image" page, which the Text Block and the bubble are put on. */
const PICTURE_BOX = ".bloom-canvas";
/** The text boxes of the picture's canvas elements: the Text Block's, then the bubble's. */
const CANVAS_ELEMENT_GROUP = ".bloom-canvas-element .bloom-translationGroup";

/** One recording on a page: the id that names its file in audio/, and the text it reads. */
interface IRecording {
    id: string;
    text: string;
}

/** What one page of the book holds. */
interface IPageSpec {
    picture: string;
    textBlock: string;
    bubble: string;
}

const PAGE_1: IPageSpec = {
    picture: "bird.png",
    textBlock: "It's a car",
    bubble: "This is a car",
};
const PAGE_2: IPageSpec = {
    picture: "house-landscape.png",
    textBlock: "It's a Flower",
    bubble: "This is a Flower",
};

/** A recording made of `copies` copies of the suite's sample, so that no two are alike. */
function makeRecording(copies: number): Buffer {
    return Buffer.concat(
        Array(copies).fill(fs.readFileSync(sampleNarrationFile)),
    );
}

/**
 * Check that a Motion preview played each of `recordings` once, to its end, while the page
 * highlighted that recording's text in the moving copy of the picture, and played nothing else.
 */
function expectEachPlayedOnceHighlighted(
    events: IMotionPreviewEvent[],
    recordings: IRecording[],
    what: string,
): void {
    const ids = recordings.map((r) => r.id).sort();
    expect(
        events.filter((e) => e.event === "error").map((e) => e.id),
        `no recording should fail to load in the Motion preview of ${what}`,
    ).toEqual([]);
    expect(
        events
            .filter((e) => e.event === "play")
            .map((e) => e.id)
            .sort(),
        `the Motion preview of ${what} should play each recording once, and nothing else`,
    ).toEqual(ids);
    expect(
        events
            .filter((e) => e.event === "ended")
            .map((e) => e.id)
            .sort(),
        `each recording should play to its end once in the Motion preview of ${what}`,
    ).toEqual(ids);
    for (const recording of recordings)
        expect(
            events
                .filter((e) => e.id === recording.id)
                .map(
                    (e) =>
                        `${e.event}: "${e.highlighted}"${e.highlightInAnimation ? " in the moving picture" : " NOT in the moving picture"}`,
                ),
            `"${recording.text}" should be highlighted in the moving picture while its recording starts and ends, in the Motion preview of ${what}`,
        ).toEqual([
            `play: "${recording.text}" in the moving picture`,
            `ended: "${recording.text}" in the moving picture`,
        ]);
}

test("in a motion book, a speech bubble's and a text block's recordings each play once, highlighted, in the Motion preview and the BloomPUB preview [Test Case ID 697]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    // The Talking Book helpers find the recording modes by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a Device 16x9 Portrait book with two "Just an Image" pages`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just an Image");
            const [firstPage] = await getContentPages(page);
            await goToPage(page, firstPage.id);
            await setPageSize(page, "Device16x9Portrait");
            await addPage(page, "Just an Image");
            // The case turns on the Canvas tool (once called the Overlay tool) and the Motion tool
            // in the toolbox's More... menu.
            await enableToolForBook(page, bookFolder, "canvas");
            await enableToolForBook(page, bookFolder, "motion");
            const pages = await getContentPages(page);
            expect(
                pages.map((p) => p.id),
                "test setup: the book should have two content pages, the first one first",
            ).toEqual([firstPage.id, expect.any(String)]);
            return { bookFolder, pageIds: pages.map((p) => p.id) };
        },
    );
    if (!book) throw new Error("The book was not made.");

    /**
     * On the page `pageId`, choose its picture and put a Text Block and then a speech bubble on
     * it, with their text.
     */
    const fillPage = async (pageId: string, spec: IPageSpec) => {
        await goToPage(page, pageId);
        await chooseImageFile(page, Path.join(IMAGES, spec.picture));
        const textBlock = await dragPaletteItemOntoCanvas(
            page,
            "none",
            { xFraction: 0.3, yFraction: 0.7 },
            PICTURE_BOX,
        );
        await selectCanvasElement(page, textBlock);
        await typeInCanvasElement(page, spec.textBlock);
        const bubble = await dragPaletteItemOntoCanvas(
            page,
            "speech",
            { xFraction: 0.4, yFraction: 0.25 },
            PICTURE_BOX,
        );
        await selectCanvasElement(page, bubble);
        await typeInCanvasElement(page, spec.bubble);
    };

    /** Wait until the text of the Talking Book tool's current box or sentence is `text`. */
    const expectCurrentText = async (text: string, message: string) => {
        await expect
            .poll(() => getCurrentAudioSegmentText(page), {
                timeout: slowed(30000),
                message,
            })
            .toBe(text);
    };

    /**
     * Click the text of the `index`th canvas element's box, and wait until the Talking Book tool's
     * current box or sentence is that box's text, `text`.
     */
    const clickBoxForTalkingBook = async (index: number, text: string) => {
        await editablePageFrame(page)
            .locator(CANVAS_ELEMENT_GROUP)
            .nth(index)
            .locator(`.bloom-editable[lang="${L1}"]`)
            .click();
        await expectCurrentText(
            text,
            `Clicking the box that says "${text}" never made it the Talking Book tool's current box.`,
        );
    };

    /**
     * Press the Talking Book tool's "Listen to the whole page", as the case's Check does after each
     * recording, and wait until the tool has noted how long each of `recordings` lasts
     * (data-duration, which it sets once its player has loaded a recording,
     * audioRecording.ts durationChanged). A real recording gets its length the same way; the Motion
     * tool's Preview lasts as long as the page's recordings add up to (calculateDuration).
     */
    const listenToWholePage = async (recordings: IRecording[]) => {
        await clickTalkingBookButton(page, "Listen");
        for (const recording of recordings)
            await expect(
                editablePageFrame(page).locator(
                    `[id="${recording.id}"][data-duration]`,
                ),
                `The Talking Book tool never noted how long the recording of "${recording.text}" lasts.`,
            ).toHaveCount(1, { timeout: slowed(60000) });
    };

    const firstPage = await step(
        `On page 1, add a Text Block saying "${PAGE_1.textBlock}" and a speech bubble saying "${PAGE_1.bubble}" on the picture, and record both By Sentence`,
        async () => {
            await fillPage(book.pageIds[0], PAGE_1);
            await expandToolByHeader(page, "talkingBook");
            await setRecordingMode(page, "By Sentence");
            const [textBlockId] = await waitForSentencesMarked(
                page,
                CANVAS_ELEMENT_GROUP,
                L1,
                [PAGE_1.textBlock],
            );
            const [bubbleId] = await waitForSentencesMarked(
                page,
                `${CANVAS_ELEMENT_GROUP} >> nth=1`,
                L1,
                [PAGE_1.bubble],
            );
            const recordings = [
                { id: textBlockId, text: PAGE_1.textBlock, copies: 1 },
                { id: bubbleId, text: PAGE_1.bubble, copies: 2 },
            ];
            for (const r of recordings) {
                const file = narrationFilePath(book.bookFolder, r.id);
                fs.mkdirSync(Path.dirname(file), { recursive: true });
                fs.writeFileSync(file, makeRecording(r.copies));
            }
            // The tool enables "Listen to the whole page" only after it asks whether the page has
            // a recording, which it does when its current sentence changes (audioRecording.ts
            // updateListenButtonStateAsync), and it may have asked before these files were there.
            // Moving from the bubble to the Text Block makes it ask again.
            await expectCurrentText(
                PAGE_1.bubble,
                "test setup: the bubble that was typed in last should be the Talking Book tool's current sentence, so that clicking the Text Block changes it.",
            );
            await clickBoxForTalkingBook(0, PAGE_1.textBlock);
            const result = recordings.map(({ id, text }) => ({ id, text }));
            await listenToWholePage(result);
            return result;
        },
    );
    if (!firstPage) throw new Error("Page 1 was not recorded.");

    const secondPage = await step(
        `On page 2, add a Text Block saying "${PAGE_2.textBlock}" and a speech bubble saying "${PAGE_2.bubble}" on the picture, and record both By Whole Text Box`,
        async () => {
            await fillPage(book.pageIds[1], PAGE_2);
            await expandToolByHeader(page, "talkingBook");
            // The tool marks the page's boxes for recording a moment after it opens, and a click in a
            // box that it has not marked yet makes no box current (audioRecording.ts
            // moveRecordingHighlightToElement).
            await waitForNarrationSentencesToCover(
                page,
                PAGE_2.textBlock + PAGE_2.bubble,
            );
            const recordings: IRecording[] = [];
            for (const [index, text, copies] of [
                [0, PAGE_2.textBlock, 3],
                [1, PAGE_2.bubble, 4],
            ] as const) {
                const mp3 = test
                    .info()
                    .outputPath(`page-2-recording-${index}.mp3`);
                fs.writeFileSync(mp3, makeRecording(copies));
                // The case clicks the box: the tool's current box is where a recording goes.
                await clickBoxForTalkingBook(index, text);
                // Chooses By Whole Text Box for the box before it imports.
                await importNarrationIntoCurrentBox(page, book.bookFolder, mp3);
                const id = await waitForWholeBoxRecording(
                    page,
                    book.bookFolder,
                    `${CANVAS_ELEMENT_GROUP} >> nth=${index}`,
                    L1,
                );
                recordings.push({ id, text });
            }
            await listenToWholePage(recordings);
            return recordings;
        },
    );
    if (!secondPage) throw new Error("Page 2 was not recorded.");

    for (const [index, recordings] of [firstPage, secondPage].entries()) {
        await step(
            `Open the Motion tool on page ${index + 1}, press Preview, and check that each recording plays once, highlighted in the moving picture`,
            async () => {
                await goToPage(page, book.pageIds[index]);
                await expandToolByHeader(page, "motion");
                await waitForMotionOnPage(page);
                const events = await playMotionPreview(page);
                expectEachPlayedOnceHighlighted(
                    events,
                    recordings,
                    `page ${index + 1}`,
                );
            },
        );
    }

    const player = await step(
        "Show the book in the BloomPUB preview as a Motion Book, in landscape, where its pictures move",
        async () => {
            // Leaving the Edit tab saves the book.
            await switchTab(page, "collection");
            await openPublishDestination(page, "BloomPUB");
            // The Motion Book row is drawn from answers that the screen asks for once it shows.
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
            // A person turns the preview's device sideways to see a Motion Book move, as a phone
            // turned sideways shows it.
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
        "Turn the BloomPUB preview to page 1, and check that it plays each recording once, highlighted, on page 1 and then on page 2, while it moves each picture",
        async () => {
            // Bloom Player reads a Motion Book in landscape the way it plays on a phone turned
            // sideways: it moves a copy of each page's picture, with its bubble and text block
            // (the copy that BL-15210 played a second time), and turns to the next page by itself
            // once a page's narration is over.
            await expectMotionBookPreviewToReadPages(page, player, [
                {
                    pageId: book.pageIds[0],
                    recordings: firstPage,
                    what: "page 1",
                },
                {
                    pageId: book.pageIds[1],
                    recordings: secondPage,
                    what: "page 2",
                },
            ]);
        },
    );
});
