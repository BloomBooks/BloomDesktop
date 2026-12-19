// BL-17397: when a page finishes loading in the All Pages view, the Edit tab asks Bloom for the zoom
// and then fits a spread to the page frame (fitSpreadUnlessUserZoomedIn in PageViewChooser.tsx).
// If the user leaves the Edit tab while Bloom's answer is on its way, the page frame is gone by the
// time the answer comes, and Bloom must not report a JavaScript error about it.
//
// The test holds Bloom's answer about the zoom back until it has left the Edit tab, as a slow
// computer or a busy Bloom would, so that the tab change lands inside that window every time. The
// workspace's scripts report a JavaScript error by posting it to Bloom, which under --e2e records
// it as a non-fatal problem instead of showing the "Bloom had a problem" dialog that a user sees.
// So the test watches for those posts (watchForScriptErrors), and reads Bloom's non-fatal problems
// too.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { holdNextRequest } from "../helpers/heldRequest";
import { choosePageView } from "../helpers/pageView";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "leave-edit-tab-while-all-pages-zoom-fits",
        languages: ["en"],
    },
});

// What the workspace window counts, once the test starts counting.
type ZoomCountingWindow = Window & {
    e2eZoomAsked: number;
    e2eZoomAnswered: number;
};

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

    // Count, in the workspace window, its questions about the zoom and the answers that have
    // reached its scripts. Playwright sees an answer arrive before the scripts have acted on it,
    // so only the window itself can say that they have.
    await page.evaluate(() => {
        const w = window as unknown as ZoomCountingWindow;
        w.e2eZoomAsked = 0;
        w.e2eZoomAnswered = 0;
        const open = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function (
            this: XMLHttpRequest,
            ...args: [string, string | URL, ...unknown[]]
        ) {
            const [method, url] = args;
            if (
                method.toUpperCase() === "GET" &&
                String(url).includes("/bloom/api/workspace/zoom")
            ) {
                w.e2eZoomAsked++;
                this.addEventListener("loadend", () => w.e2eZoomAnswered++);
            }
            return Reflect.apply(open, this, args);
        } as typeof XMLHttpRequest.prototype.open;
    });
    const scriptErrors = watchForScriptErrors(page);
    const heldZoomQuestion = await holdNextRequest(
        page,
        "**/bloom/api/workspace/zoom*",
    );
    try {
        let asked = false;
        void heldZoomQuestion.requested.then(() => {
            asked = true;
        });
        // The new page shows in All Pages, so the Edit tab asks for the zoom to fit a spread to it.
        await goToPage(page, contentPages[1].id);
        await expect
            .poll(() => asked, {
                message:
                    "The Edit tab never asked for the zoom, so the test did not test anything.",
                timeout: slowed(30000),
            })
            .toBe(true);
        // Leave the Edit tab before the answer comes.
        await switchTab(page, "collection");
        await heldZoomQuestion.release();
    } finally {
        await heldZoomQuestion.stop();
    }

    // Wait until the answer has reached the workspace's scripts.
    await page.waitForFunction(
        () => {
            const w = window as unknown as ZoomCountingWindow;
            return w.e2eZoomAnswered === w.e2eZoomAsked;
        },
        undefined,
        { timeout: slowed(30000) },
    );
    // What the scripts do with an answer, the zoom fit and the report of any error that it
    // raised, runs in promise callbacks, and those all run before the next task of the window.
    // Any report has then been sent, and Playwright hears of a request before this returns.
    await page.evaluate(
        () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    scriptErrors.stop();
    expect(scriptErrors.errors()).toEqual([]);
    expect(bloomApp.takeNonFatalProblems()).toEqual([]);
});
