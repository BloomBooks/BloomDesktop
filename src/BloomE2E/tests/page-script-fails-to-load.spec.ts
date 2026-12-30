// A page whose script fails to load is loaded again, so that Bloom still gets to edit it
// (BL-17671). The page being edited runs editablePageBundle.js as a module script, and a module
// script runs only if every module that it imports loads. In the nightly of 2026-12-30, WebView2
// failed one of those loads by itself: the toolbox frame and the page frame asked for the same
// 6 MB chunk at once, and the page frame read it from the HTTP cache while the toolbox frame was
// still writing it there (net::ERR_CACHE_READ_FAILURE). The page showed, but none of its code ran,
// so it never told Bloom that it had loaded, and the Edit tab stayed in its Navigating state.
//
// That race cannot be made to happen on demand, so these tests fail the page frame's request for
// its own main chunk, which has the same effect on the page.

import type { ConsoleMessage } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getEditTabState, makeBookFromTemplate } from "../helpers/bookMaking";
import { failPageFrameRequests } from "../helpers/heldRequest";
import { clickPageThumbnail } from "../helpers/pageList";
import {
    getPageIds,
    selectPage,
    waitForEditablePage,
} from "../helpers/pageThumbnails";

test.use({
    collectionSpec: {
        name: "page-script-fails-to-load",
        languages: ["en"],
    },
});

// The page's own main chunk, which editablePageBundle.js imports. A run against a Vite dev server
// (BLOOM_E2E_VITE_PORT) loads the page's code from there instead, under other names, so nothing
// matches; each test checks that it did fail a request.
const kPageChunk = "**/bloom/editablePageBundle-main.js*";

test("a page whose script fails to load once is loaded again, and Bloom edits it", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    const pageIds = await getPageIds(page);
    expect(
        pageIds.length,
        "test setup: a Basic Book should have more than one page",
    ).toBeGreaterThan(1);
    const otherPage = pageIds[1];

    const failure = await failPageFrameRequests(page, kPageChunk, 1);
    try {
        // selectPage waits until Bloom is editing the page.
        await selectPage(page, otherPage);
        expect(
            failure.count(),
            "test setup: the page frame should have asked for its main chunk, and been refused",
        ).toBe(1);
        const state = await getEditTabState(page);
        expect(state.state).toBe("Editing");
        expect(state.pageId).toBe(otherPage);
    } finally {
        await failure.stop();
    }
});

test("a page whose script never loads stops loading again after three tries", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    const pageIds = await getPageIds(page);
    expect(
        pageIds.length,
        "test setup: a Basic Book should have more than two pages",
    ).toBeGreaterThan(2);

    const failure = await failPageFrameRequests(
        page,
        kPageChunk,
        Number.POSITIVE_INFINITY,
    );
    try {
        // The page says that it gives up after its last failure, and only then.
        const gaveUp = page.waitForEvent("console", {
            predicate: (message: ConsoleMessage) =>
                message.type() === "error" &&
                message.text().includes("the page will not work"),
            timeout: slowed(60000),
        });
        await clickPageThumbnail(page, pageIds[1]);
        await gaveUp;
        // The first load and three more.
        expect(failure.count()).toBe(4);
        expect((await getEditTabState(page)).state).toBe("Navigating");
    } finally {
        await failure.stop();
    }

    // Each page counts its own tries, so going to another page still works.
    await clickPageThumbnail(page, pageIds[2]);
    await waitForEditablePage(page, pageIds[2]);
    expect(failure.count()).toBe(4);
});
