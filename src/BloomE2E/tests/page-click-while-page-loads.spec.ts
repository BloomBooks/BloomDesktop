// A page clicked while the page clicked before it is still loading (BL-17258).
//
// Bloom cannot leave a page that has not finished loading, so it used to drop such a click: the
// user clicked quickly through the page list and ended on the page before the one they clicked
// last. Now Bloom loads the page clicked last in place of the one still loading.
//
// To be sure that the second click reaches Bloom while the first page is still loading, the test
// holds back the first page's report that it has loaded (editView/pageDomLoaded) until the second
// click is in. The clicks themselves are the page list's own request, pageList/pageClicked (see
// sendPageThumbnailClick), since a test cannot hold a real click until a request has been held.
// The nightly's "clicking quickly through ten pages" tests in
// all-pages-typing-after-a-page-change.spec.ts click the page list itself.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getEditTabState,
    getShownPageId,
    makeBookFromTemplate,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { holdNextRequest } from "../helpers/heldRequest";
import { sendPageThumbnailClick } from "../helpers/pageList";
import { waitForPageToBeShown } from "../helpers/pageView";

test.use({
    collectionSpec: { name: "page-click-while-loading", languages: ["en"] },
});

test("a page clicked while the page clicked before it is still loading is the one Bloom ends on", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text", 3);
    const [first, second, third] = await getContentPages(page);
    expect(
        third,
        "test setup: the book should have three content pages",
    ).toBeDefined();
    // The last page added is the one being edited, so both clicks are on other pages.
    const startingPage = await getShownPageId(page);
    expect([first.id, second.id]).not.toContain(startingPage);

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
        const whileLoading = await getEditTabState(page);
        expect(
            `${whileLoading.state} ${whileLoading.pageId}`,
            "test setup: the first page clicked should still be loading",
        ).toBe(`Navigating ${first.id}`);

        // THE ACTION UNDER TEST: a click on another page before the first has loaded.
        expect(
            await sendPageThumbnailClick(page, second.id, "second quick click"),
            "Bloom told the page list it would not open the page clicked while another was loading.",
        ).toBe(true);

        await firstPageLoaded.release();
    } finally {
        await firstPageLoaded.stop();
    }

    await waitForPageToBeShown(page, second.id);
    await waitForEditTabSettled(page);
    expect(
        await getShownPageId(page),
        "Bloom went on to the page clicked last, but did not stay there.",
    ).toBe(second.id);
});
