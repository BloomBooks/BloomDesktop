// The Collections tab's preview draws only a book's first few pages as it loads, and the rest
// afterwards, so that a long book with many pictures does not keep Bloom's window from taking a
// click while the whole book is laid out (BL-13495). Bloom marks the later pages as deferred
// (Book.DeferPreviewOfLaterPages), and the preview's script (deferredPreviewPages.ts) draws each
// one when it comes near the part of the preview that is showing, and the others one at a time
// while the window has nothing else to do. So every page must be drawn in the end, without the
// user scrolling to it.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { collectionBookPreview } from "../helpers/collection";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "preview-every-page", languages: ["en"] },
});

test("the Collections tab's preview of a long book draws every page, the last one too, without scrolling", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;
    const lastPageText = "The words on the last page";

    await step(
        "Make a book with many pages and words on the last",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text", 8);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                lastPageText,
            );
            await switchTab(page, "collection");
        },
    );

    await step(
        "See every page of the preview drawn, the last page's words included",
        async () => {
            const preview = collectionBookPreview(page);
            // The book has its front matter, nine content pages and its back matter, so most
            // of its pages start out deferred.
            await expect(
                preview.locator(".bloom-page"),
                "Sanity check: the preview should hold the whole book",
            ).not.toHaveCount(0, { timeout: slowed(60000) });
            expect(
                await preview.locator(".bloom-page").count(),
            ).toBeGreaterThan(10);
            await expect(
                preview.locator(".bloom-page.bloom-previewDeferred"),
                "No page of the preview should stay undrawn",
            ).toHaveCount(0, { timeout: slowed(30000) });
            const lastWords = preview
                .locator(".bloom-page")
                .getByText(lastPageText)
                .first();
            await expect(
                lastWords,
                "The last content page's words should be drawn in the preview",
            ).toBeVisible();
        },
    );
});
