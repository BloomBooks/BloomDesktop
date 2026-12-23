// In a book with more pages than the page list can show at once, dragging the list's scroll bar
// moves through the thumbnails, and clicking a thumbnail selects that page without the list
// jumping back toward the front cover (BL-11528). The list used to jump most often on the first
// click after coming back to the Edit tab with the front cover selected, and after several quick
// clicks on the cover followed by a click near the end, so the test does both.
//
// Automates "Many-Page Thumbnail Scrolling" (Test Case ID 137).

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getPages,
    makeBookFromTemplate,
    waitForEditablePage,
    waitForEditTabSettled,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    clickPageThumbnail,
    dragPageListScrollBar,
    duplicateCurrentPage,
    getPageListScroll,
    recordPageListScrolling,
} from "../helpers/pageList";
import {
    selectPage,
    waitForEditablePage as waitForPageToBeEditable,
    waitForPageCount,
    waitForThumbnailSelected,
} from "../helpers/pageThumbnails";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "page-list-many-pages", languages: ["en"] },
});

/**
 * Click a page's thumbnail and check that it is selected and the page is shown for editing, and that the page list did
 * not scroll at all from the first click until the Edit tab settled on the page: the thumbnail was
 * already in view, so any scrolling is the list jumping. With `clicks` above 1, the clicks come
 * one straight after another, as fast as a person clicking repeatedly, without waiting for Bloom to
 * show the page in between.
 */
async function selectPageWithoutScrolling(
    page: Page,
    pageId: string,
    clicks = 1,
) {
    const before = await getPageListScroll(page);
    const stopRecording = await recordPageListScrolling(page);
    if (clicks === 1) await selectPage(page, pageId);
    else {
        for (let i = 0; i < clicks; i++) await clickPageThumbnail(page, pageId);
        await waitForPageToBeEditable(page, pageId);
        await waitForThumbnailSelected(page, pageId);
    }
    await waitForEditTabSettled(page);
    const positions = await stopRecording();
    const after = await getPageListScroll(page);
    expect(
        positions,
        `The page list scrolled from ${before.scrollTop} while selecting a page that was already in view.`,
    ).toEqual([]);
    expect(after.scrollTop).toBe(before.scrollTop);
    expect(after.pageIdsFullyShown).toContain(pageId);
}

test("a long book's page list scrolls by its scroll bar and stays put when a page is selected [Test Case ID 137]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const pages = (await step(
        "Make a book with more pages than the page list can show",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await duplicateCurrentPage(page, 60);
            return getPages(page);
        },
    ))!;
    const frontCover = pages[0];
    const backCover = pages[pages.length - 1];
    const indexOf = (p: IBookPage) => pages.findIndex((q) => q.id === p.id);

    await step(
        "Select the front cover, go to the Collection tab and come back to Edit",
        async () => {
            await selectPage(page, frontCover.id);
            await switchTab(page, "collection");
            await switchTab(page, "edit");
            await waitForEditablePage(page);
            await waitForPageCount(page, pages.length);
            const scroll = await getPageListScroll(page);
            expect(
                scroll.maxScrollTop,
                "The page list can show every thumbnail at once, so it cannot test scrolling.",
            ).toBeGreaterThan(0);
            expect(scroll.pageIdsFullyShown).toContain(frontCover.id);
        },
    );

    const shownNearTheEnd = (await step(
        "Drag the scroll bar toward the end of the book",
        async () => {
            const scroll = await dragPageListScrollBar(page, 0.9);
            expect(scroll.scrollTop).toBeGreaterThan(0);
            expect(scroll.pageIdsFullyShown).not.toContain(frontCover.id);
            // The thumbnails now showing are from late in the book.
            const shown = scroll.pageIdsFullyShown.map(
                (id) => pages.find((p) => p.id === id)!,
            );
            expect(shown.length).toBeGreaterThan(1);
            expect(indexOf(shown[0])).toBeGreaterThan(pages.length / 2);
            return shown;
        },
    ))!;

    await step(
        "Click a page there and check the list does not jump",
        async () => {
            await selectPageWithoutScrolling(page, shownNearTheEnd[0].id);
        },
    );

    await step("Click another page there and check again", async () => {
        await selectPageWithoutScrolling(
            page,
            shownNearTheEnd[shownNearTheEnd.length - 1].id,
        );
    });

    await step(
        "Drag the scroll bar to the top and click the front cover three times quickly",
        async () => {
            const scroll = await dragPageListScrollBar(page, 0);
            expect(scroll.scrollTop).toBe(0);
            await selectPageWithoutScrolling(page, frontCover.id, 3);
        },
    );

    await step(
        "Drag the scroll bar to the bottom and click the back cover twice",
        async () => {
            const scroll = await dragPageListScrollBar(page, 1);
            // The two heights that maxScrollTop comes from are whole numbers, but at a display scaling
            // such as 150% the list itself ends at a fraction of a pixel.
            expect(
                Math.abs(scroll.scrollTop - scroll.maxScrollTop),
                `The page list should be at its end, ${scroll.maxScrollTop}, but is at ${scroll.scrollTop}.`,
            ).toBeLessThan(1);
            expect(scroll.pageIdsFullyShown).toContain(backCover.id);
            for (let i = 0; i < 2; i++)
                await selectPageWithoutScrolling(page, backCover.id);
        },
    );
});
