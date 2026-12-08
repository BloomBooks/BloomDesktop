// BL-17397: when a page finishes loading in the All Pages view, the Edit tab asks Bloom for the zoom
// and then fits a spread to the page frame (fitSpreadUnlessUserZoomedIn in PageViewChooser.tsx).
// If the user leaves the Edit tab while Bloom's answer is on its way, the page frame is gone by the
// time the answer comes, and Bloom must not report a JavaScript error about it.
//
// The test holds Bloom's answer back for a few seconds, as a slow computer or a busy Bloom would,
// so that the tab change lands inside that window every time. Under --e2e, Bloom records the
// JavaScript error as a non-fatal problem instead of showing the "Bloom had a problem" dialog that
// a user sees, so the test reads those problems.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { choosePageView } from "../helpers/pageView";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "leave-edit-tab-while-all-pages-zoom-fits",
        languages: ["en"],
    },
});

const kZoomAnswerDelayMs = 4000;

test("leaving the Edit tab while All Pages fits the zoom raises no problem", async ({
    page,
    bloomApp,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image", 2);
    await choosePageView(page, "all");
    const contentPages = await getContentPages(page);
    await goToPage(page, contentPages[0].id);
    bloomApp.takeNonFatalProblems();

    // Hold back Bloom's answer to the Edit tab's question about the zoom.
    let heldBack = 0;
    await page
        .context()
        .route("**/bloom/api/workspace/zoom*", async (route) => {
            if (route.request().method() !== "GET") return route.continue();
            heldBack++;
            await new Promise((resolve) =>
                setTimeout(resolve, kZoomAnswerDelayMs),
            );
            await route.continue().catch(() => {});
        });

    // The new page shows in All Pages, so the Edit tab asks for the zoom to fit a spread to it.
    await goToPage(page, contentPages[1].id);
    // Leave the Edit tab before the answer comes.
    await switchTab(page, "collection");
    expect(
        heldBack,
        "The Edit tab never asked for the zoom, so the test did not test anything.",
    ).toBeGreaterThan(0);
    // Let the held-back answer arrive, and the zoom fit run after it.
    await page.waitForTimeout(kZoomAnswerDelayMs + 3000);
    expect(bloomApp.takeNonFatalProblems()).toEqual([]);
});
