// A page whose script fails to load is loaded again, so that Bloom still gets to edit it
// (BL-17671). The page being edited runs editablePageBundle.js as a module script, and a module
// script runs only if every module that it imports loads; otherwise the page never tells Bloom
// that it has loaded, and the Edit tab stays in its Navigating state. WebView2 can fail such a load
// by itself, in a race between two frames over its HTTP cache (see
// HtmlDom.AddScriptToReloadIfAScriptFailsToLoad). That race cannot be made to happen on demand, so
// these tests fail the page frame's request for its own main chunk, which has the same effect on
// the page.

import type { ConsoleMessage } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    editablePageFrame,
    getEditTabState,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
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

test("a script that Bloom did not put in the page does not make it load again when it fails", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    const reloadMessages: string[] = [];
    page.on("console", (message) => {
        if (message.text().includes("the page will load again"))
            reloadMessages.push(message.text());
    });

    // Once the page is being edited, CKEditor adds scripts of its own, and a game page may carry
    // its own too. A reload for one of those would only lose what the user typed. The page's
    // listener runs, if at all, before the script's own error handler, so by the time this
    // evaluate returns, any reload would already have been announced. The request fails before it
    // reaches Bloom, which would otherwise report the missing file as a problem.
    const failure = await failPageFrameRequests(
        page,
        "**/bloom/script-added-by-this-test.js",
        1,
    );
    let loadedAfterFailure: boolean;
    try {
        loadedAfterFailure = await editablePageFrame(page).evaluate(
            () =>
                new Promise<boolean>((resolve) => {
                    const script = document.createElement("script");
                    script.src = "/bloom/script-added-by-this-test.js";
                    script.onerror = () => resolve(false);
                    script.onload = () => resolve(true);
                    document.head.appendChild(script);
                }),
        );
    } finally {
        await failure.stop();
    }
    expect(
        loadedAfterFailure,
        "test setup: the test's script should have failed to load",
    ).toBe(false);
    expect(failure.count()).toBe(1);
    expect(reloadMessages).toEqual([]);
    expect((await getEditTabState(page)).state).toBe("Editing");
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
