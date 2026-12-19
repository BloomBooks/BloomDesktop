// The Talking Book tool's playback order on a book's cover: the order set with the playback order
// buttons is the order "Listen to the whole page" plays the cover in, on the standard cover with
// its picture's image description among the recordings, and on a cover switched to a custom
// layout, with a text block added there.
//
// Automates part of the manual test "Cover Page Audio Reorder" (Test Case ID 492). What stays
// manual: on the custom cover, the image description in "Listen to the whole page", and the
// custom cover in the BloomPUB preview. Both wait for BL-16824: switching the cover to a custom
// layout leaves out the image description and its recording (customXmatterPage.tsx
// convertXmatterPageToCustom skips bloom-imageDescription).
//
// Recording needs a microphone (AUTOMATION-DEBT.md), so each sentence gets the suite's sample mp3
// under the name Bloom gives it (addNarration in helpers/talkingBook.ts), which is what a recording
// leaves behind. Which sentence Listen played is read from the file each play() finishes: Bloom
// names a narration file after the id of the sentence it narrates.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    findBookFolder,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import {
    clickPlaybackOrderButton,
    getGroupsInDocumentOrder,
    getPlaybackOrderNumber,
    hidePlaybackOrderButtons,
    listenToWholePage,
    showPlaybackOrderButtons,
} from "../helpers/playbackOrder";
import {
    addNarration,
    addNarrationToSentences,
    getNarrationSentences,
    waitForSentencesMarked,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "talking-book-cover-playback-order",
        languages: ["en"],
        // The image description tool and a custom cover layout need a subscription.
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

const TITLE = "The Bird Book";
const DESCRIPTION = "A bird sits on a branch.";
const NEW_TEXT = "Birds can fly.";
const TITLE_GROUP = ".bookTitle";

test("the playback order set on a cover is the order Listen plays it in, on a standard and on a custom cover [Test Case ID 492]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const made = await step(
        "Make a book, give its cover a title and a picture with a description, and record both",
        async () => {
            await enableToolForBook(
                page,
                await makeBookFromTemplate(page, "Basic Book"),
                "imageDescription",
            );
            // A content page, to step off the cover and back so that the tool finds the
            // recordings that the test puts in place.
            await addPage(page, "Basic Text & Image");
            const [contentPage] = await getContentPages(page);
            const cover = (await getPages(page))[0];
            await goToPage(page, cover.id);
            await typeInGroup(page, TITLE_GROUP, L1, TITLE);
            // Bloom renames the book's folder after its new title once the cover is saved.
            await goToPage(page, contentPage.id);
            const bookFolder = await findBookFolder(page, TITLE);
            await goToPage(page, cover.id);
            await chooseImageFile(page, PICTURE);
            await openImageDescriptionTool(page);
            await typeInGroup(page, kImageDescriptionGroup, L1, DESCRIPTION);

            await expandToolByHeader(page, "talkingBook");
            const [titleId] = await waitForSentencesMarked(
                page,
                TITLE_GROUP,
                L1,
                [TITLE],
            );
            const [descriptionId] = await waitForSentencesMarked(
                page,
                kImageDescriptionGroup,
                L1,
                [DESCRIPTION],
            );
            const narrated = await addNarration(page, bookFolder, L1);
            expect(
                [...narrated].sort(),
                "test setup: the cover's recordings should be the title's and the description's",
            ).toEqual([titleId, descriptionId].sort());
            await goToPage(page, contentPage.id);
            await goToPage(page, cover.id);
            return {
                bookFolder,
                coverId: cover.id,
                contentPageId: contentPage.id,
                textById: new Map([
                    [titleId, TITLE],
                    [descriptionId, DESCRIPTION],
                ]),
            };
        },
    );
    if (!made) throw new Error("The book was not made.");
    const { bookFolder, coverId, contentPageId, textById } = made;

    await step(
        "Turn on Show playback order buttons, and move the image description before the title",
        async () => {
            expect(
                await getGroupsInDocumentOrder(page, [
                    TITLE_GROUP,
                    kImageDescriptionGroup,
                ]),
                "test setup: on the standard cover the title should come before the picture and its description, so that the order set differs from the page's own",
            ).toEqual([TITLE_GROUP, kImageDescriptionGroup]);
            await expandToolByHeader(page, "talkingBook");
            await showPlaybackOrderButtons(page, await countCoverGroups(page));
            const descriptionBefore = await getPlaybackOrderNumber(
                page,
                kImageDescriptionGroup,
            );
            expect(
                descriptionBefore,
                "test setup: the image description should come after the title in the playback order",
            ).toBeGreaterThan(await getPlaybackOrderNumber(page, TITLE_GROUP));
            while (
                (await getPlaybackOrderNumber(page, kImageDescriptionGroup)) >
                (await getPlaybackOrderNumber(page, TITLE_GROUP))
            )
                await clickPlaybackOrderButton(
                    page,
                    kImageDescriptionGroup,
                    "earlier",
                );
            await hidePlaybackOrderButtons(page);
        },
    );

    await step(
        "Click Listen to the whole page, and hear the description and then the title",
        async () => {
            expect(
                await listenToWholePage(page, textById, 2),
                "Listen should play the standard cover in the order set: the description, then the title",
            ).toEqual([DESCRIPTION, TITLE]);
        },
    );

    const customTextById = await step(
        "Switch the cover to a custom layout, add a text block, and record it",
        async () => {
            await choosePageLayout(page, "Custom");
            const index = await dragPaletteItemOntoCanvas(page, "none", {
                xFraction: 0.5,
                yFraction: 0.8,
            });
            await selectCanvasElement(page, index);
            await typeInCanvasElement(page, NEW_TEXT);
            await expandToolByHeader(page, "talkingBook");
            let sentences: Awaited<ReturnType<typeof getNarrationSentences>> =
                [];
            await expect
                .poll(
                    async () => {
                        sentences = await getNarrationSentences(page);
                        return sentences.map((s) => s.text);
                    },
                    {
                        timeout: slowed(60000),
                        message:
                            "The Talking Book tool did not mark the new text block's sentence on the custom cover.",
                    },
                )
                .toContain(NEW_TEXT);
            const title = sentences.filter((s) => s.text === TITLE);
            expect(
                title.map((s) => s.id),
                "the title on the custom cover should keep the sentence id, and so the recording, it had on the standard cover",
            ).toEqual(
                [...textById].filter(([, t]) => t === TITLE).map(([id]) => id),
            );
            const newText = sentences.find((s) => s.text === NEW_TEXT)!;
            await addNarrationToSentences(page, bookFolder, [newText.id]);
            await goToPage(page, contentPageId);
            await goToPage(page, coverId);
            return new Map([
                [title[0].id, TITLE],
                [newText.id, NEW_TEXT],
            ]);
        },
    );
    if (!customTextById) throw new Error("The custom cover was not made.");

    await step(
        "Turn on Show playback order buttons, and move the new text before the title",
        async () => {
            await expandToolByHeader(page, "talkingBook");
            await showPlaybackOrderButtons(page, await countCoverGroups(page));
            const newTextGroup = groupHolding(NEW_TEXT);
            expect(
                await getPlaybackOrderNumber(page, newTextGroup),
                "test setup: the new text block should come after the title in the playback order",
            ).toBeGreaterThan(await getPlaybackOrderNumber(page, TITLE_GROUP));
            while (
                (await getPlaybackOrderNumber(page, newTextGroup)) >
                (await getPlaybackOrderNumber(page, TITLE_GROUP))
            )
                await clickPlaybackOrderButton(page, newTextGroup, "earlier");
            await hidePlaybackOrderButtons(page);
        },
    );

    await step(
        "Click Listen to the whole page, and hear the new text and then the title",
        async () => {
            expect(
                await listenToWholePage(page, customTextById, 2),
                "Listen should play the custom cover in the order set: the new text, then the title",
            ).toEqual([NEW_TEXT, TITLE]);
        },
    );
});

/** A selector for the one translation group of the page whose text is `text`. */
function groupHolding(text: string): string {
    return `.bloom-translationGroup:has-text("${text}")`;
}

/** How many translation groups the cover being edited has. The playback order buttons number each. */
async function countCoverGroups(page: Page): Promise<number> {
    return editablePageFrame(page).locator(".bloom-translationGroup").count();
}
