// The fixture the canvas suite (tests/canvas) builds on: `import { test, expect } from
// "../../fixtures/canvasTest"`.
//
// It extends bloomTest, so each worker launches its own Bloom on an empty Enterprise collection
// (below Pro, the Canvas tool's palette sits behind a subscription notice). The first test makes
// a Basic Book with one Canvas page, and every test after it works on that same page: page loads
// are the slow part of this suite, so a test does not get a page of its own. Instead each test
// removes the canvas elements it added, back to the count the page had before the first test
// (shared mode). BLOOM_CANVAS_E2E_MODE=isolated gives each test a new Canvas page instead.
//
// bloomTest starts each spec file on the Collection tab, so the first test of a file brings Bloom
// back to the canvas page in the Edit tab.

import type { Frame, Page, TestInfo } from "@playwright/test";
import { expect, test as base } from "./bloomTest";
import {
    addPageAndGetId,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { openCanvasTool } from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { getTabs, switchTab } from "../helpers/workspace";
import {
    clearActiveCanvasElementViaPageBundle,
    dismissCanvasDialogsIfPresent,
    getCanvasElementCount,
    openCanvasToolOnCurrentPage,
    removeCanvasElementsDownToCount,
    type ICanvasPageContext,
} from "../helpers/canvasSuite/canvasActions";

type CanvasE2eMode = "shared" | "isolated";

interface ICanvasFixtures {
    canvasTestContext: ICanvasPageContext;
    _showTestNameBanner: void;
}

const getCanvasMode = (): CanvasE2eMode => {
    return process.env.BLOOM_CANVAS_E2E_MODE === "isolated"
        ? "isolated"
        : "shared";
};

// What this worker's Bloom holds for the suite. A worker process keeps one launched Bloom for its
// life (bloomTest), so these last as long as that Bloom does.
let canvasBookMade = false;
let sharedCanvasPageId: string | undefined;
let sharedCanvasBaselineCount = 0;

/**
 * Bring Bloom to a Canvas page in the Edit tab, with the Canvas tool open, and return the frames
 * the suite's helpers work in. In shared mode the page is the one the first test made; in isolated
 * mode it is a new Canvas page.
 */
const goToCanvasPage = async (
    page: Page,
    mode: CanvasE2eMode,
): Promise<ICanvasPageContext> => {
    if (!canvasBookMade) {
        await makeBookFromTemplate(page, "Basic Book");
        canvasBookMade = true;
    } else if ((await getTabs(page)).tabStates.edit !== "active") {
        await switchTab(page, "edit");
    }

    if (mode === "isolated" || !sharedCanvasPageId) {
        const pageId = await addPageAndGetId(page, "Canvas");
        await goToPage(page, pageId);
        await openCanvasTool(page);
        const context = await openCanvasToolOnCurrentPage(page);
        // A new Canvas page opens with its background picture selected; each test starts with
        // nothing selected, as the shared page is left after each test.
        await clearActiveCanvasElementViaPageBundle(context);
        if (mode === "shared") {
            sharedCanvasPageId = pageId;
            sharedCanvasBaselineCount = await getCanvasElementCount(context);
        }
        return context;
    }

    await goToPage(page, sharedCanvasPageId);
    await openCanvasTool(page);
    return openCanvasToolOnCurrentPage(page);
};

const testNameBannerId = "__canvas-e2e-test-name-banner";

const getDisplayTestName = (testInfo: TestInfo): string => {
    const fileName = testInfo.file.split(/[\\/]/).pop();
    if (!fileName) {
        return testInfo.title;
    }

    return `${fileName} › ${testInfo.title}`;
};

const setTestNameBanner = async (
    target: Page | Frame,
    testName: string,
): Promise<void> => {
    await target.evaluate(
        ({ bannerId, bannerText }) => {
            let banner = document.getElementById(bannerId);
            if (!banner) {
                banner = document.createElement("div");
                banner.id = bannerId;
                banner.setAttribute(
                    "data-testid",
                    "canvas-e2e-test-name-banner",
                );
                document.body.appendChild(banner);
            }

            banner.textContent = bannerText;
            Object.assign(banner.style, {
                position: "fixed",
                top: "8px",
                left: "8px",
                right: "8px",
                zIndex: "2147483647",
                padding: "8px 12px",
                borderRadius: "6px",
                background: "#202124",
                color: "#ffffff",
                fontFamily: "sans-serif",
                fontSize: "18px",
                fontWeight: "700",
                textAlign: "center",
                pointerEvents: "none",
                opacity: "0.92",
            });
        },
        {
            bannerId: testNameBannerId,
            bannerText: testName,
        },
    );
};

export const test = base.extend<ICanvasFixtures>({
    collectionSpec: [
        {
            name: "canvas-suite",
            languages: ["en"],
            subscriptionCode: kEnterpriseSubscriptionCode,
        },
        { scope: "worker" },
    ],

    // Depends on startOnCollectionTab so that it runs after bloomTest has put the first test of a
    // file on the Collection tab, and not before.
    canvasTestContext: async ({ page, startOnCollectionTab }, use) => {
        void startOnCollectionTab;
        const mode = getCanvasMode();
        const canvasContext = await goToCanvasPage(page, mode);

        await use(canvasContext);

        if (mode === "isolated") {
            return;
        }

        const afterContext = await openCanvasToolOnCurrentPage(page);
        await removeCanvasElementsDownToCount(
            afterContext,
            sharedCanvasBaselineCount,
        );
        // TODO: Replace this E2E bundle deselection call with a stable
        // UI deselection gesture once shared-mode click interception is resolved.
        await clearActiveCanvasElementViaPageBundle(afterContext);
        await dismissCanvasDialogsIfPresent(afterContext);
    },

    // A banner naming the test, over the page, for a person watching a run
    // (BLOOM_CANVAS_E2E_SHOW_TEST_NAME=true).
    _showTestNameBanner: [
        async ({ page }, use, testInfo) => {
            if (process.env.BLOOM_CANVAS_E2E_SHOW_TEST_NAME !== "true") {
                await use(undefined);
                return;
            }

            await setTestNameBanner(page, getDisplayTestName(testInfo));
            await use(undefined);
        },
        { auto: true },
    ],
});

export { expect };
