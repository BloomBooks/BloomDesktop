// Dragging the thumbnail of a page that is not the one showing moves that page, whatever order
// Bloom gets the browser's requests in.
//
// When a drag ends with the pointer over the dragged thumbnail, the browser follows the mouseup
// with a click on that thumbnail. Were the page list to send that click to Bloom as a page click
// (pageList/pageClicked) beside the move (pageList/pageMoved), a click that reached Bloom first
// would start opening the dragged page, and Bloom would then decline the move, because it does
// not save a page in the middle of changing pages (EditingModel.MergeCurrentPageThenSave).
// Nightly runs met that order by chance (BL-17653). This test holds the move until the page list
// has finished handling the drag and every page click that it sent has been answered, so that a
// click, if one is sent, always comes first.

import type { Request } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getPages,
    getShownPageId,
    makeBookFromTemplate,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { holdNextRequest } from "../helpers/heldRequest";
import {
    dragPageOntoSlotOf,
    pageListFrame,
    waitForPageInSlot,
} from "../helpers/pageList";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "page-drag-moves-page", languages: ["en"] },
});

test("dragging a page that is not showing moves it, even when a click would reach Bloom first", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    const contentBefore = (await getPages(page)).filter((p) => p.isContentPage);
    await addPage(page, "Just Text", 3 - contentBefore.length);
    await waitForEditTabSettled(page);
    const pages = await getPages(page);
    const content = pages.filter((p) => p.isContentPage);
    const first = content[0];
    const last = content[content.length - 1];
    expect(
        await getShownPageId(page),
        "the dragged page must not be the one showing, or a click on it would open nothing",
    ).not.toBe(first.id);

    // Every page click that the page list sends, so that the move can wait until each is answered.
    const clicks: Request[] = [];
    const onRequest = (request: Request) => {
        if (request.url().includes("/pageList/pageClicked"))
            clicks.push(request);
    };
    page.context().on("request", onRequest);
    const move = await holdNextRequest(page, "**/pageList/pageMoved*");
    // At the end of a drag, react-grid-layout's placeholder usually sits in the drop slot under the
    // pointer, so the mouseup lands on it and no click follows. When the pointer is over the
    // dragged thumbnail instead (the placeholder has not caught up yet, as in the nightly run, or
    // the person lets go off the slot's middle), the browser clicks the dragged thumbnail. This
    // test-only style lets the pointer through the placeholder, so that every drag here ends that
    // way.
    await pageListFrame(page).addStyleTag({
        content: ".react-grid-placeholder { pointer-events: none !important; }",
    });
    try {
        // THE ACTION UNDER TEST: a real drag of the first content page onto the last one's slot.
        await dragPageOntoSlotOf(page, first.id, last.id, {
            releaseOverDraggedThumbnail: true,
        });
        await move.requested;
        // The browser handles the mouseup that ends a drag, and the click that follows it, in
        // one task, so once a later task has run, any page click has been sent.
        await pageListFrame(page).evaluate(
            () => new Promise<void>((resolve) => window.setTimeout(resolve, 0)),
        );
        await Promise.all(clicks.map((click) => click.response()));
        // A click that reached Bloom makes the move depend on how fast the clicked page loads:
        // the move is refused only while that page is still loading.
        expect(
            clicks.map((click) => click.postDataJSON().pageId),
            "the click that ended the drag reached Bloom as a page click",
        ).toEqual([]);
        await move.release();

        await waitForPageInSlot(
            page,
            first.id,
            pages.findIndex((p) => p.id === last.id),
        );
    } finally {
        await move.stop();
        page.context().off("request", onRequest);
    }
});
