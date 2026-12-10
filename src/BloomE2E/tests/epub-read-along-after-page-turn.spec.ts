// The ePUB preview's reader highlights the text it reads aloud on a page it has turned to, as it
// does on the page it opened at: after the cover has been read aloud, turning to the next page and
// pressing Play at once highlights each sentence of that page while its recording plays.
//
// A page turn makes the reader set up the page's read-aloud twice, once as it turns and once as the
// page's frame loads, a few hundred milliseconds later. The second setup takes the reader's
// highlighting listener off the audio, so a Play pressed between the two highlights the page only
// if the reader puts that listener back on the audio that is already playing (BL-17189).
// turnEpubPreviewPageAndPlayAtOnce presses Play as soon as the reader has loaded the page's first
// clip, which is in that window. The page has two sentences, so that its second clip plays only
// after both setups, whenever Play came.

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
    getEpubPreviewPageAddress,
    getEpubPreviewSpine,
    idInEpub,
    openEpubPublishScreen,
    playEpubPreviewReadAlong,
    showEpubPreview,
    showEpubPreviewPage,
    turnEpubPreviewPageAndPlayAtOnce,
    type EpubReadAlongEvent,
} from "../helpers/epubPublish";
import { kImageDescriptionGroup } from "../helpers/imageDescription";
import { addNarration, waitForSentencesMarked } from "../helpers/talkingBook";
import { expandToolByHeader } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "epub-read-along-after-page-turn",
        languages: ["en"],
        // Publishing an ePUB needs a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
const TITLE = "The Bird";
const SENTENCES = ["The bird sings.", "Then it flies away."];
const PAGE_TEXT_GROUP = `.bloom-translationGroup:not(${kImageDescriptionGroup})`;

/** The ids of the elements that the read-aloud highlighted while its audio was playing. */
function highlightedWhilePlaying(events: EpubReadAlongEvent[]): string[] {
    return events.flatMap((e) =>
        e.kind === "highlighted" && e.audioPlaying ? [e.id] : [],
    );
}

test("a flowable ePUB's preview highlights the text it reads aloud on the page after the cover, with Play pressed as the page turns", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(480000));

    const book = await step(
        "Make a Basic Book with a text page of two sentences, and record the cover's title and each sentence",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            const cover = (await getPages(page))[0];
            const [textPage] = await getContentPages(page);

            await goToPage(page, cover.id);
            await typeInGroup(page, ".bookTitle", L1, TITLE);
            await goToPage(page, textPage.id);
            await typeInGroup(page, PAGE_TEXT_GROUP, L1, SENTENCES.join(" "));
            // Leaving the cover saved the title, and Bloom renamed the book's folder to match.
            const folder = await findBookFolder(page, TITLE);

            await expandToolByHeader(page, "talkingBook");
            await waitForSentencesMarked(page, PAGE_TEXT_GROUP, L1, SENTENCES);
            const textIds = await addNarration(page, folder, L1);
            expect(
                textIds.length,
                "test setup: each sentence of the page has its own recording",
            ).toBe(SENTENCES.length);
            await goToPage(page, cover.id);
            await waitForSentencesMarked(page, ".bookTitle", L1, [TITLE]);
            await addNarration(page, folder, L1);
            return { cover, textPage, textIds };
        },
    );
    if (!book) throw new Error("The book was not made.");

    const nextPageUrl = await step(
        "Publish as a flowable ePUB, preview it, and play the cover's read-aloud to its end",
        async () => {
            await openEpubPublishScreen(page);
            await chooseEpubMode(page, "flowable");
            await showEpubPreview(page);
            const shown = await showEpubPreviewPage(page, book.cover.id);
            const events = await playEpubPreviewReadAlong(page, shown.frame);
            expect(
                highlightedWhilePlaying(events).length,
                `test setup: the cover's title should be highlighted while it is read. What happened: ${JSON.stringify(events)}`,
            ).toBeGreaterThan(0);

            const coverUrl = await getEpubPreviewPageAddress(page);
            const { pages } = await getEpubPreviewSpine(page);
            const next = pages[pages.indexOf(coverUrl!) + 1];
            expect(
                next,
                `test setup: the ePUB should have a page after the cover (${coverUrl}) in ${JSON.stringify(pages)}`,
            ).toBeDefined();
            return next;
        },
    );
    if (!nextPageUrl)
        throw new Error("The ePUB preview never showed the cover.");

    await step(
        "Turn to the next page with the arrow, press Play at once, and see each sentence highlighted while it is read",
        async () => {
            const { clips, events } = await turnEpubPreviewPageAndPlayAtOnce(
                page,
                "right",
                nextPageUrl,
            );
            expect(
                clips.map((c) => c.textId),
                "test setup: the page after the cover should read each sentence's recording",
            ).toEqual(book.textIds.map(idInEpub));
            expect(
                highlightedWhilePlaying(events),
                `while it reads the page after the cover aloud, the preview should highlight each ` +
                    `sentence. What happened: ${JSON.stringify(events)}`,
            ).toEqual(expect.arrayContaining(clips.map((c) => c.textId)));
        },
    );
});
