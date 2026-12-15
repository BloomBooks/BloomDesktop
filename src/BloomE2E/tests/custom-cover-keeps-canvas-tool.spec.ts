// A cover with a custom layout opens the toolbox on the Canvas tool every time it loads
// (customXmatterPage.tsx calls showCanvasTool), because that is the tool its canvas elements are
// edited with. When the page is ready, the toolbox also restores the tool that the book remembers;
// it must leave the page's own tool expanded. BL-17497: reloading the cover of the 109-page
// dictionary in large-dictionary-book.spec.ts left the Image Description tool expanded instead,
// which lays the picture out beside its description boxes and takes "Edit with AI..." off the
// picture's menu.
//
// A custom layout needs an Enterprise subscription, so the collection has one.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import {
    expectExpandedTool,
    getExpandedTool,
    rememberToolForBook,
} from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "custom-cover-keeps-canvas-tool",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * The tools other than Canvas that the toolbox expands during the few seconds after a page loads.
 * The restore of the book's settings comes a moment after the page is ready, so a single look
 * straight after the load could come before it. Nothing expanded, for a moment while the page
 * loads, is not another tool.
 */
async function otherToolsExpandedWhileSettling(page: Page): Promise<string[]> {
    const seen = new Set<string>();
    const deadline = Date.now() + slowed(5000);
    while (Date.now() < deadline) {
        const tool = await getExpandedTool(page);
        if (tool !== undefined && tool !== "canvas") seen.add(tool);
        await page.waitForTimeout(250);
    }
    return [...seen];
}

test("a cover with a custom layout keeps the Canvas tool expanded when it loads, though the book remembers another tool", async ({
    bloomApp,
    step,
}) => {
    const page = bloomApp.page;
    let pageIds: string[] = [];
    await step("Give a new book's cover a custom layout", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        pageIds = (await getPages(page)).map((p) => p.id);
        await goToPage(page, pageIds[0]);
        await choosePageLayout(page, "Custom");
        await expectExpandedTool(
            page,
            "canvas",
            "A cover with a custom layout did not open on the Canvas tool.",
        );
    });

    await step(
        "Have the book remember the Talking Book tool, then load the cover again",
        async () => {
            // The toolbox goes on showing the Canvas tool, as it did on the dictionary's cover.
            await rememberToolForBook(page, "talkingBook");
            await goToPage(page, pageIds[0]);
        },
    );

    await step(
        "The Canvas tool is still the expanded one once the cover has settled",
        async () => {
            expect(
                await otherToolsExpandedWhileSettling(page),
                "After the custom cover loaded, the toolbox expanded another tool than Canvas.",
            ).toEqual([]);
        },
    );

    await step(
        "The book now remembers the Canvas tool: the next page keeps it expanded",
        async () => {
            await goToPage(page, pageIds[1]);
            expect(
                await otherToolsExpandedWhileSettling(page),
                "On the page after the custom cover, the toolbox expanded another tool than Canvas.",
            ).toEqual([]);
        },
    );
});
