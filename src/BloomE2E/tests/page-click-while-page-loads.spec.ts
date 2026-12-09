// A page clicked while the page clicked before it is still loading (BL-17258).
//
// Bloom cannot leave a page that has not finished loading, so it used to drop such a click: the
// user clicked quickly through the page list and ended on the page before the one they clicked
// last. Now Bloom loads the page clicked last in place of the one still loading, and a click that
// reaches Bloom after a later one (the requests can overtake each other) does not undo it.
//
// To be sure that a click reaches Bloom while the first page is still loading, each test holds back
// the first page's report that it has loaded (editView/pageDomLoaded) until its clicks are in. The
// clicks themselves are the page list's own request, pageList/pageClicked (see
// sendPageThumbnailClick), since a test cannot hold a real click until a request has been held, nor
// choose the order in which two requests reach Bloom. The nightly's "clicking quickly through ten
// pages" tests in all-pages-typing-after-a-page-change.spec.ts click the page list itself.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getEditTabState,
    getShownPageId,
    makeBookFromTemplate,
    waitForEditTabSettled,
    type IBookPage,
} from "../helpers/bookMaking";
import { holdNextRequest } from "../helpers/heldRequest";
import { sendPageThumbnailClick } from "../helpers/pageList";
import { waitForPageToBeShown } from "../helpers/pageView";

test.use({
    collectionSpec: { name: "page-click-while-loading", languages: ["en"] },
});

/**
 * Make a book with three text pages, click the first, and run `whileLoading` with the three pages
 * while the first is still loading: its report that it has loaded is held back until `whileLoading`
 * is done.
 */
async function whileFirstPageLoads(
    page: Page,
    whileLoading: (pages: IBookPage[]) => Promise<void>,
): Promise<void> {
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text", 3);
    const pages = (await getContentPages(page)).slice(0, 3);
    expect(
        pages.length,
        "test setup: the book should have three content pages",
    ).toBe(3);
    const [first] = pages;
    expect(
        await getShownPageId(page),
        "test setup: the first page should not be the one already shown",
    ).not.toBe(first.id);

    const firstPageLoaded = await holdNextRequest(
        page,
        "**/bloom/api/editView/pageDomLoaded*",
    );
    try {
        expect(
            await sendPageThumbnailClick(page, first.id, "first quick click"),
            "test setup: Bloom should start opening the first page clicked",
        ).toBe(true);
        const heldReport = await firstPageLoaded.requested;
        expect(
            (heldReport.postDataJSON() as { pageId: string }).pageId,
            "test setup: the report held back should be the first page's",
        ).toBe(first.id);
        const state = await getEditTabState(page);
        expect(
            `${state.state} ${state.pageId}`,
            "test setup: the first page clicked should still be loading",
        ).toBe(`Navigating ${first.id}`);

        await whileLoading(pages);

        await firstPageLoaded.release();
    } finally {
        await firstPageLoaded.stop();
    }
}

/** Wait until Bloom has settled on `pageId`, and check that it stays there. */
async function expectToEndOn(page: Page, pageId: string): Promise<void> {
    await waitForPageToBeShown(page, pageId);
    await waitForEditTabSettled(page);
    expect(
        await getShownPageId(page),
        "Bloom went to the page clicked last, but did not stay there.",
    ).toBe(pageId);
}

test("a page clicked while the page clicked before it is still loading is the one Bloom ends on", async ({
    page,
}) => {
    let clickedLast = "";
    await whileFirstPageLoads(page, async ([, second]) => {
        // THE ACTION UNDER TEST: a click on another page before the first has loaded.
        expect(
            await sendPageThumbnailClick(page, second.id, "second quick click"),
            "Bloom told the page list it would not open the page clicked while another was loading.",
        ).toBe(true);
        clickedLast = second.id;
    });

    await expectToEndOn(page, clickedLast);
});

test("a page click that reaches Bloom after a click made later does not undo it", async ({
    page,
}) => {
    // Numbered as the page list numbers clicks, in a session of the test's own.
    const session = `e2e-${Date.now()}`;
    let laterClickPage = "";
    await whileFirstPageLoads(page, async ([, second, third]) => {
        expect(
            await sendPageThumbnailClick(page, second.id, "the later click", {
                session,
                number: 2,
            }),
            "test setup: Bloom should open the page clicked while the first was loading",
        ).toBe(true);
        laterClickPage = second.id;

        // THE ACTION UNDER TEST: a click made before that one reaches Bloom after it.
        expect(
            await sendPageThumbnailClick(
                page,
                third.id,
                "the earlier click, arriving late",
                { session, number: 1 },
            ),
            "Bloom acted on a click made before one it had already acted on.",
        ).toBe(false);
    });

    await expectToEndOn(page, laterClickPage);
});
