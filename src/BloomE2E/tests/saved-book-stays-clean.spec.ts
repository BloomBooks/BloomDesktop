// What editing leaves in the saved book: nothing at all when the user only looks, and no editing
// leftovers when they do edit.
//
// Saving builds the page from a copy of the live page with the editor's markup taken off, and
// Bloom writes a page only when that copy says something the book does not already say
// (Book.UpdateDomFromEditedPage). Two ways that can go wrong: something the
// editor adds makes an untouched page look edited, so merely looking at a book rewrites it; or
// something the editor adds is not taken off, and ends up in the book.
//
// The leftovers test automates "Clean Saved Book HTML" (Test Case ID 663); the unchanged-book tests
// automate "Looking at Pages Does Not Rewrite the Book" (Test Case ID 842).
//
// What they do NOT catch. The leftovers test looks for a fixed list of known leftovers (see
// findEditorLeftovers), with three particular tools open, so it cannot notice markup that a new
// tool or feature adds under a name of its own. The unchanged-book tests need no list: anything
// that showing a page adds and saving does not take off makes the visit write, whatever it is
// called. But they open no tools, so they say nothing about what a tool adds when it is opened,
// and nothing about markup that only appears when the user does something.
//
// The tests are serial because each one works on the book the first one builds.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForBloomToHaveTyping,
    waitForPageToSettle,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    bookHtmlPath,
    findEditorLeftovers,
    readBookIgnoringOrder,
} from "../helpers/bookHtml";
import {
    holdCkEditorStartup,
    waitForEditorsToBeReady,
} from "../helpers/ckeditorStartup";
import { selectBook } from "../helpers/collection";
import { clickPageThumbnail } from "../helpers/pageList";
import {
    readUnlessDocumentReplaced,
    selectPage,
    waitForThumbnailSelected,
} from "../helpers/pageThumbnails";
import { expandReaderTool } from "../helpers/readerTools";
import { openToolboxWithTalkingBook } from "../helpers/talkingBook";
import { enableToolForBook, expandTool } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "saved-book-stays-clean", languages: ["en"] },
});

test.describe.configure({ mode: "serial" });

// Leftovers tracked by BL-9992, which Test Case ID 663 says to ignore.
const BL_9992_CLASSES = [
    "ui-draggable",
    "ui-resizable",
    "hoverUp",
    "ui-audioCurrent",
];

let bookFolder: string;

/** Select a page in the Edit tab and wait for it to settle. */
async function selectAndSettle(page: Page, bookPage: IBookPage) {
    await selectPage(page, bookPage.id);
    await waitForPageToSettle(page);
}

/**
 * Visit `pagesToVisit` in the Edit tab, touching nothing, then go back to the Collection tab. Each of
 * them is visited by `visitPage`. The round starts and ends on a content page, so that entering and
 * leaving the Edit tab only ever leaves a page that is being visited.
 */
async function visitPages(
    page: Page,
    pagesToVisit: (pages: IBookPage[]) => IBookPage[],
    visitPage: (
        page: Page,
        bookPage: IBookPage,
    ) => Promise<void> = selectAndSettle,
) {
    await switchTab(page, "edit");
    const pages = await getPages(page);
    const [firstContentPage] = pages.filter((p) => p.isContentPage);
    await selectAndSettle(page, firstContentPage);
    for (const p of pagesToVisit(pages)) await visitPage(page, p);
    await selectAndSettle(page, firstContentPage);
    await switchTab(page, "collection");
}

/**
 * Check that `visit` leaves the book file as it was: nothing in it changes, and Bloom does not
 * write it at all. `what` names what was looked at, for the failure messages.
 */
async function expectLookingToWriteNothing(
    page: Page,
    what: string,
    visit: () => Promise<void>,
) {
    const before = await readBookIgnoringOrder(page, bookFolder);
    const writtenBefore = fs.statSync(bookHtmlPath(bookFolder)).mtimeMs;
    await visit();
    expect(
        await readBookIgnoringOrder(page, bookFolder),
        `Looking at ${what} changed what the book says.`,
    ).toBe(before);
    expect(
        fs.statSync(bookHtmlPath(bookFolder)).mtimeMs,
        `Looking at ${what} made Bloom write the book file, though nothing in it changed.`,
    ).toBe(writtenBefore);
}

/**
 * Visit `pagesToVisit` twice, and check that the second round leaves the book file as it was. The
 * first round is allowed to settle things that legitimately change once when a page is first
 * shown (the cover's title padding, for example).
 */
async function expectVisitingWritesNothing(
    page: Page,
    pagesToVisit: (pages: IBookPage[]) => IBookPage[],
) {
    await selectBook(page, bookFolder);
    await visitPages(page, pagesToVisit);
    await expectLookingToWriteNothing(page, "the pages", () =>
        visitPages(page, pagesToVisit),
    );
}

/**
 * Whether the front cover being edited has its picture fitted to the room that the picture has
 * now: "fitted" when its bloom-canvas's record of the size it was fitted to matches the size it
 * has, and otherwise a description of what is wrong.
 */
async function readCoverPictureFit(page: Page): Promise<string> {
    const frame = page.frame({ name: "page" });
    if (!frame) return "no page frame";
    const fit = await readUnlessDocumentReplaced(() =>
        frame.evaluate(() => {
            const cover = document.querySelector(
                ".bloom-page.outsideFrontCover",
            );
            if (!cover) return "not the front cover";
            const canvas = cover.querySelector<HTMLElement>(".bloom-canvas");
            if (!canvas) return "no bloom-canvas";
            const size = `${canvas.clientWidth},${canvas.clientHeight}`;
            const fittedTo = canvas.getAttribute("data-imgsizebasedon");
            return fittedTo === size
                ? "fitted"
                : `fitted to ${fittedTo}, but has ${size}`;
        }),
    );
    return fit ?? "page frame changing";
}

async function expectCoverPictureToBeFitted(page: Page, message: string) {
    await expect
        .poll(() => readCoverPictureFit(page), {
            timeout: slowed(30000),
            message,
        })
        .toBe("fitted");
}

/**
 * Visit the front cover, holding CKEditor back until the cover has fitted its picture, and check
 * that once the editors are ready the picture is fitted to the room it has then.
 */
async function visitCoverWithEditorsHeld(page: Page, cover: IBookPage) {
    const hold = await holdCkEditorStartup(page);
    // Not selectPage(), which waits for the page's load event: CKEditor may ask for its config file
    // before that event, and then the hold keeps the event from coming.
    await clickPageThumbnail(page, cover.id);
    await waitForThumbnailSelected(page, cover.id);
    await hold.requested;
    await expectCoverPictureToBeFitted(
        page,
        "test setup: the front cover should fit its picture before its editors are ready",
    );
    expect(
        await page
            .frame({ name: "page" })
            ?.locator(
                ".outsideFrontCover .bookTitle .bloom-editable.cke_editable",
            )
            .count(),
        "test setup: CKEditor should still be held back from the cover's title",
    ).toBe(0);
    await hold.release();
    await waitForEditorsToBeReady(page);
    await waitForPageToSettle(page);
    await expectCoverPictureToBeFitted(
        page,
        "Once the front cover's editors were ready, its picture was not fitted to the room it has.",
    );
}

test.describe("the saved book stays clean", () => {
    test("builds a book with two text and picture pages", async ({ page }) => {
        test.setTimeout(slowed(300000));
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image", 2);
        for (const [index, p] of (await getContentPages(page)).entries()) {
            await goToPage(page, p.id);
            const text = `Page ${index + 1} has some text.`;
            await typeInGroup(page, ".bloom-translationGroup", "en", text);
            await waitForBloomToHaveTyping(page, text);
        }
        await switchTab(page, "collection");
    });

    test("visiting the content pages and the cover without editing does not rewrite the book [Test Case ID 842]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await expectVisitingWritesNothing(page, (pages) =>
            pages.filter(
                (p, index) => p.isContentPage || index === 0, // index 0 is the front cover
            ),
        );
    });

    // The front cover's picture shares the page's height with the title above it. The picture is
    // fitted when the page is set up, while the empty title holds an empty paragraph; then CKEditor
    // gets ready and gives that paragraph a line break, which makes the title a line taller. A
    // picture left fitted to the room it had before makes a later visit that fits it again
    // rewrite the book (BL-17574). This test holds CKEditor back until the picture has been fitted,
    // so that the editors get ready afterwards on every run.
    test("visiting the cover fits its picture again when its editors get ready, and does not rewrite the book [Test Case ID 842]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await selectBook(page, bookFolder);
        // A first visit settles the cover, in case anything about it legitimately changes once.
        const coverOnly = (pages: IBookPage[]) => [pages[0]];
        await visitPages(page, coverOnly);

        await expectLookingToWriteNothing(page, "the cover", () =>
            visitPages(page, coverOnly, visitCoverWithEditorsHeld),
        );
    });

    // The test collection has no branding images, so the outside back cover's branding block is a
    // missing optional image on every visit.
    test("visiting every page, front and back matter included, without editing does not rewrite the book [Test Case ID 842]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await expectVisitingWritesNothing(page, (pages) => pages);
    });

    test("editing with tools open leaves no editor leftovers in the saved book [Test Case ID 663]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await selectBook(page, bookFolder);
        await enableToolForBook(page, bookFolder, "imageDescription");
        await enableToolForBook(page, bookFolder, "leveledReader");
        const [first, second] = await getContentPages(page);

        await goToPage(page, first.id);
        await openToolboxWithTalkingBook(page);
        await typeInGroup(
            page,
            ".bloom-translationGroup",
            "en",
            "Typed with Talking Book open. Two sentences.",
        );
        await waitForBloomToHaveTyping(page, "Two sentences.");

        await selectPage(page, second.id);
        await expandTool(page, "imageDescription", ".imgDescLabelBlock");
        await expandReaderTool(page, "leveledReader");
        // The page's own text box, not the image description group the tool adds in front of it.
        await typeInGroup(
            page,
            ".bloom-translationGroup:not(.bloom-imageDescription)",
            "en",
            "Typed with the image description and reader tools open.",
        );
        await waitForBloomToHaveTyping(page, "reader tools open.");

        await switchTab(page, "collection");
        expect(
            await findEditorLeftovers(page, bookFolder, BL_9992_CLASSES),
        ).toEqual([]);
    });
});
