// After the Motion tool's Preview plays a page whose text box is recorded By Whole Text Box, the
// box keeps the paragraphs it had. BL-15293 once had the preview leave the Talking Book tool's
// marker for the current recording inside the hidden page's box, where it got wrapped in a new,
// blank paragraph at the start of the text once the page was left and shown again.
//
// Automates the manual test "BL-15293 - No paragraph after motion preview" (Test Case ID 704),
// with the steps of the card's "New Basic Book" form: a Basic Book with a "Basic Text & Image"
// page, which has text and a picture, and a "Just an Image" page, in Device 16x9 Portrait; the text
// box is recorded By Whole Text Box, the Motion tool previews the first page, and the test goes to
// the second page and back.
//
// Recording needs a microphone, which a test has not got, so the box gets its recording through the
// Talking Book tool's Import Recording, which is how Bloom records a whole text box from a file.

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
import { bookHtmlPath } from "../helpers/bookHtml";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import { playMotionPreview, waitForMotionOnPage } from "../helpers/motionTool";
import { setPageSize } from "../helpers/pageSize";
import {
    clickTalkingBookButton,
    importNarration,
    waitForWholeBoxRecording,
} from "../helpers/talkingBook";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-preview-leaves-no-paragraph",
        languages: ["en"],
        // The Motion tool and Import Recording are offered only under a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
/** The picture that the case sets on the text page. */
const PICTURE = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);
const TEXT = "Text is here";
/** The text box of a "Basic Text & Image" page. */
const TEXT_GROUP = ".bloom-translationGroup:not(.bloom-imageDescription)";

/** The paragraphs of the text box on the page being edited, as the page shows them. */
async function readShownParagraphs(page: Page): Promise<string[]> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .evaluate(
            (pageDiv, { group, lang }) => {
                const box = pageDiv
                    .querySelector(group)
                    ?.querySelector(`.bloom-editable[lang="${lang}"]`);
                if (!box)
                    throw new Error(
                        `There is no ${lang} text box in "${group}".`,
                    );
                return Array.from(box.querySelectorAll("p")).map((p) =>
                    (p.textContent ?? "").replace(/\s+/g, " ").trim(),
                );
            },
            { group: TEXT_GROUP, lang: L1 },
        );
}

/** The paragraphs of the text box on the page `pageId`, as the book saved in `bookFolder` has them. */
async function readSavedParagraphs(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<string[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id, group, lang }) => {
            const doc = new DOMParser().parseFromString(source, "text/html");
            const pageDiv = doc.getElementById(id);
            if (!pageDiv)
                throw new Error(`The saved book has no page with id ${id}.`);
            const box = pageDiv
                .querySelector(group)
                ?.querySelector(`.bloom-editable[lang="${lang}"]`);
            if (!box)
                throw new Error(`There is no ${lang} text box in "${group}".`);
            return Array.from(box.querySelectorAll("p")).map((p) =>
                (p.textContent ?? "").replace(/\s+/g, " ").trim(),
            );
        },
        { source: html, id: pageId, group: TEXT_GROUP, lang: L1 },
    );
}

test("after a Motion preview of a page recorded By Whole Text Box, leaving the page and coming back adds no blank paragraph to its text [Test Case ID 704]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    // The Talking Book helpers find the recording modes by their English labels.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        `Make a Device 16x9 Portrait Basic Book with a "Basic Text & Image" page saying "${TEXT}" with a picture, then a "Just an Image" page`,
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const [first] = await getContentPages(page);
            await goToPage(page, first.id);
            await setPageSize(page, "Device16x9Portrait");
            await typeInGroup(page, TEXT_GROUP, L1, TEXT);
            await chooseImageFile(page, PICTURE);
            await addPage(page, "Just an Image");
            // The case turns on the Motion tool in the toolbox's More... menu.
            await enableToolForBook(page, bookFolder, "motion");
            const pages = await getContentPages(page);
            expect(
                pages.map((p) => p.id),
                "test setup: the book should have two content pages, the text page first",
            ).toEqual([first.id, expect.any(String)]);
            return { bookFolder, pageIds: pages.map((p) => p.id) };
        },
    );
    if (!book) throw new Error("The book was not made.");
    const [textPageId, otherPageId] = book.pageIds;

    const recordingId = await step(
        "On page 1, record the text box By Whole Text Box in the Talking Book tool",
        async () => {
            await goToPage(page, textPageId);
            await expandToolByHeader(page, "talkingBook");
            // Chooses By Whole Text Box for the box, and imports the suite's sample recording.
            await importNarration(page, book.bookFolder, TEXT_GROUP, L1);
            const id = await waitForWholeBoxRecording(
                page,
                book.bookFolder,
                TEXT_GROUP,
                L1,
            );
            // The Motion preview lasts as long as the page's recordings add up to
            // (calculateDuration), which the Talking Book tool notes on the box as data-duration
            // once its player has loaded the recording; Listen loads it, as it does after a real
            // recording.
            await clickTalkingBookButton(page, "Listen");
            await expect(
                editablePageFrame(page).locator(`[id="${id}"][data-duration]`),
                "The Talking Book tool never noted how long the text box's recording lasts.",
            ).toHaveCount(1, { timeout: slowed(60000) });
            expect(
                await readShownParagraphs(page),
                "test setup: before the Motion preview, the text box should hold one paragraph with its text",
            ).toEqual([TEXT]);
            return id;
        },
    );
    if (!recordingId) throw new Error("The text box was not recorded.");

    await step(
        "Open the Motion tool on page 1 and press Preview; it plays the text box's recording",
        async () => {
            await expandToolByHeader(page, "motion");
            await waitForMotionOnPage(page);
            const events = await playMotionPreview(page);
            // The marker that BL-15293 left behind is put in while a recording plays, so the
            // preview has to have played it for this test to check anything.
            expect(
                events
                    .filter((e) => e.event !== "error")
                    .map((e) => `${e.event}: ${e.id}`),
                "the Motion preview should play the text box's recording to its end",
            ).toEqual([`play: ${recordingId}`, `ended: ${recordingId}`]);
        },
    );

    await step(
        "Go to page 2 and back to page 1, and check that the text box holds only its one paragraph, on the page and in the saved book",
        async () => {
            // Leaving the page saves it.
            await goToPage(page, otherPageId);
            expect(
                await readSavedParagraphs(page, book.bookFolder, textPageId),
                "after the Motion preview, the saved page 1 should keep its text box's one paragraph, with no blank paragraph before it",
            ).toEqual([TEXT]);
            await goToPage(page, textPageId);
            expect(
                await readShownParagraphs(page),
                "after the Motion preview, page 1's text box should hold only its one paragraph, with no blank paragraph at its start",
            ).toEqual([TEXT]);
        },
    );
});
