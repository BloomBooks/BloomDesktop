// Playing the Motion tool's Preview must not stop Bloom from saving the page (BL-17213).
//
// The preview shows a copy of the page's bloom-canvas in a black box at the top of the page's
// body, outside the .bloom-page. Bloom keeps saving the page while the preview plays: after each
// change to the page's document, the page gathers its content to save
// (getPageContentForSaveWhenReady in bloomEditing.ts) and sends it to C#. Whether such a save
// falls inside the preview depends on timing, so the test asks the page to gather its content
// while the preview plays, as every save does, and checks that it gets the page.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile, makeJpegFile } from "../helpers/images";
import { enableToolForBook, expandTool } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "motion-preview-saves-page",
        languages: ["en"],
        // The Motion tool needs a subscription that includes it.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The Motion tool's "Enable motion on this page" check box. */
const kMotionCheckbox =
    ".ui-motionBody .enable-checkbox input[type='checkbox']";

/** A bloom-canvas outside the .bloom-page: the copy that the preview shows. */
const kPreviewCopy = "body > .bloom-ui .bloom-canvas";

/** The HTML that the page being edited gives a save. Rejects with the error that stops a save. */
function gatherPageForSave(page: Page): Promise<string> {
    return editablePageFrame(page)
        .locator("body")
        .evaluate(() =>
            (
                window as unknown as {
                    editablePageBundle: {
                        getPageContentForSaveWhenReady: () => Promise<string>;
                    };
                }
            ).editablePageBundle.getPageContentForSaveWhenReady(),
        );
}

test("the page can be saved while its Motion preview plays", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;
    const picturePath = testInfo.outputPath("motion-picture.jpg");

    const made = await step(
        "Make a book with a picture page that has motion",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await makeJpegFile(page, picturePath, 800, 600);
            await enableToolForBook(page, folder, "motion");
            const id = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, id);
            await chooseImageFile(page, picturePath);
            const motionTool = await expandTool(
                page,
                "motion",
                kMotionCheckbox,
            );
            await expect(
                motionTool.locator(kMotionCheckbox),
                'Sanity check: the Motion tool should have "Enable motion on this page" checked for a page with a picture.',
            ).toBeChecked();
            await expect(
                editablePageFrame(page).locator(".bloom-canvas").first(),
                "Sanity check: the Motion tool should give the picture a start rectangle.",
            ).toHaveAttribute("data-initialrect", /\S/, {
                timeout: slowed(30000),
            });
            return { motionPageId: id, tool: motionTool };
        },
    );
    if (!made) throw new Error("The page with motion was never made.");
    const { motionPageId, tool } = made;
    expect(
        bloomApp.takeNonFatalProblems(),
        "Sanity check: Bloom should report no problem while the book is made",
    ).toEqual([]);

    await step(
        "Play the preview, and save the page while it plays",
        async () => {
            const previewCopy = editablePageFrame(page).locator(kPreviewCopy);
            await tool.locator("#motion-preview").click();
            await expect(
                previewCopy,
                "Sanity check: Preview should show a copy of the picture",
            ).toHaveCount(1, { timeout: slowed(30000) });

            const html = await gatherPageForSave(page);

            await expect(
                previewCopy,
                "Sanity check: the preview should still have been playing when the page was saved",
            ).toHaveCount(1);
            expect(
                html,
                "the saved page should be the page with motion",
            ).toContain(motionPageId);
            expect(
                html,
                "the saved page should keep the picture's start rectangle",
            ).toMatch(/data-initialrect="[^"]+"/);
        },
    );

    expect(
        bloomApp.takeNonFatalProblems(),
        "Bloom should report no problem while the preview plays",
    ).toEqual([]);
});
