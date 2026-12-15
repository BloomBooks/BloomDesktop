// A cover with a custom layout opens the toolbox on the Canvas tool every time it loads
// (customXmatterPage.tsx calls showCanvasTool), because that is the tool its canvas elements are
// edited with. When the page is ready, the toolbox also restores the tool that the book remembers;
// it must leave the page's own tool expanded. BL-17497: reloading the cover of the 109-page
// dictionary in large-dictionary-book.spec.ts left the Image Description tool expanded instead,
// which lays the picture out beside its description boxes and takes "Edit with AI..." off the
// picture's menu.
//
// A custom layout needs an Enterprise subscription, so the collection has one.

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
    nextToolRememberedForBook,
    rememberToolForBook,
} from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "custom-cover-keeps-canvas-tool",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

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
            // Restoring the book's settings, once the cover is ready, ends with the toolbox
            // having the book remember the tool that it leaves expanded.
            const toolRemembered = nextToolRememberedForBook(page);
            await goToPage(page, pageIds[0]);
            expect(
                await toolRemembered,
                "When the custom cover loaded again, the toolbox restored the tool that the book remembered, not the Canvas tool that the cover asked for, so the next page would expand that tool too.",
            ).toBe("canvas");
            await expectExpandedTool(
                page,
                "canvas",
                "After the custom cover loaded again, the Canvas tool was not the expanded one.",
            );
        },
    );
});
