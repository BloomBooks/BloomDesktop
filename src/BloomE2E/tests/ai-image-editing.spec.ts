// "Edit with AI..." on a picture opens the AI image editor, which only a collection with a
// subscription may use. These tests run the editor's tools with its Local Dummy model, which makes
// its result in the browser, so nothing reaches OpenRouter or costs anything.
// Automates the manual test "AI Image Editing (basic tests)" (Test Case ID 805).
//
// Not checked (see the pull request): the two runs with a real AI model, whose results (a drawing
// coloured in, people drawn with another ethnicity) only a person can judge, and the "creative
// play" and "ways to break the tool" that the case leaves to the tester.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    aiImageReplacementSlot,
    aiImageResultPanel,
    cancelAiImageEditor,
    chooseLocalDummyModel,
    commitAiImageEditor,
    declineOpenRouterWelcome,
    dragAiImageResultOntoReplacement,
    getAiImageBookImageIds,
    kEditWithAiCommand,
    launchAiImageEditorWithoutOpenRouterKey,
    openAiImageEditorFromPicture,
    readDummyBanner,
    selectAiImageTool,
    showAllAiImageTools,
    tickAiImageBookImage,
    typeAiImagePrompt,
} from "../helpers/aiImageEditor";
import { apiGetJson, apiPost } from "../helpers/api";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getShownPageId,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import {
    getCanvasElementMenuItems,
    getOpenCanvasElementMenuCount,
} from "../helpers/canvasElements";
import {
    kEnterpriseSubscriptionCode,
    kLocalCommunitySubscriptionCode,
    kProSubscriptionCode,
    restartWithCollectionSettings,
    type SubscriptionTier,
} from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    markEditablePage,
    waitForEditablePageReload,
} from "../helpers/pageThumbnails";
import { realRightClick } from "../helpers/realClick";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const BIRD = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

// The editor's Custom Edit tool, which follows the instructions typed for it and can run on
// several pictures at once.
const CUSTOM_EDIT = "custom";

// The credits the test gives the picture it edits, which the edited picture must keep.
const CREDITS = {
    imageCreator: "TC805 Illustrator",
    copyrightYear: "2024",
    copyrightHolder: "TC805 Rights Holder",
};

// Every tier of subscription, and whether it lets a person edit a picture with AI. Pro is the
// lowest tier that does; the case asks for "any Bloom subscription". Pro comes first, because the
// collection is launched on it.
const TIERS: { tier: SubscriptionTier; code?: string; editWithAi: boolean }[] =
    [
        { tier: "Pro", code: kProSubscriptionCode, editWithAi: true },
        { tier: "Basic", editWithAi: false },
        {
            tier: "LocalCommunity",
            code: kLocalCommunitySubscriptionCode,
            editWithAi: true,
        },
        {
            tier: "Enterprise",
            code: kEnterpriseSubscriptionCode,
            editWithAi: true,
        },
    ];

/** The picture element of the page being edited. */
function pictureOnPage(page: Page) {
    return editablePageFrame(page).locator(".bloom-imageContainer img").first();
}

/** The file name the picture on the page being edited shows, without any query. */
async function pictureFileName(page: Page): Promise<string> {
    const src = (await pictureOnPage(page).getAttribute("src")) ?? "";
    return decodeURIComponent(src.split("?")[0].split("/").pop() ?? "");
}

/**
 * Give the picture on the page being edited these credits, by the same calls the Image Credits
 * dialog makes when a person fills it in and presses OK, and return once the Edit tab has settled
 * on the page again.
 *
 * Bloom answers the credits by saving the book and then showing the page again
 * (EditingModel.UpdateMetaData), and the save also renames the book's folder when the title has
 * changed since the last save. Until the page has come back, a right-click on its picture lands on
 * the page being replaced, and no menu comes up.
 */
async function setPictureCredits(page: Page): Promise<void> {
    const fileName = await pictureFileName(page);
    const pageId = await getShownPageId(page);
    if (!pageId)
        throw new Error(
            "The Edit tab is not showing a page, so there is no picture to give credits to.",
        );
    const current = await apiGetJson<{
        copyrightInfo: typeof CREDITS;
        licenseInfo: unknown;
    }>(
        page,
        `copyrightAndLicense/imageCopyrightAndLicense?imageUrl=${encodeURIComponent(fileName)}`,
    );
    await markEditablePage(page);
    await apiPost(
        page,
        "copyrightAndLicense/imageCopyrightAndLicense",
        JSON.stringify({ ...current, copyrightInfo: CREDITS }),
        "application/json",
    );
    await waitForEditablePageReload(page, pageId);
    await waitForEditTabSettled(page);
    await expect
        .poll(
            async () =>
                pictureOnPage(page).evaluate((img) => ({
                    creator: img.getAttribute("data-creator"),
                    copyright: img.getAttribute("data-copyright"),
                })),
            {
                timeout: slowed(30000),
                message: "Bloom did not put the credits on the picture.",
            },
        )
        .toEqual({
            creator: CREDITS.imageCreator,
            copyright: `Copyright © ${CREDITS.copyrightYear}, ${CREDITS.copyrightHolder}`,
        });
}

/** The credits that Bloom reads out of a picture file of the book. */
async function readCreditsOfFile(
    page: Page,
    fileName: string,
): Promise<typeof CREDITS> {
    const metadata = await apiGetJson<{ copyrightInfo: typeof CREDITS }>(
        page,
        `copyrightAndLicense/imageMetadataForFile?fileName=${encodeURIComponent(fileName)}`,
    );
    return metadata.copyrightInfo;
}

/**
 * Check whether a picture is one that the dummy model made: whether it has the dummy's banner,
 * a dark band along its bottom with white lettering in it.
 */
async function expectDummyBanner(
    image: Locator,
    expected: boolean,
    message: string,
): Promise<void> {
    const banner = await readDummyBanner(image);
    const hasBanner = banner.darkShare > 0.9 && banner.whiteShare > 0.02;
    expect(
        hasBanner,
        `${message} (Of the bottom band, ${Math.round(banner.darkShare * 100)}% is dark; ` +
            `of the banner's middle line, ${Math.round(banner.whiteShare * 100)}% is white.)`,
    ).toBe(expected);
}

/** Make a book with a title and the bird on its cover, and return once the Edit tab shows it. */
async function makeBookWithPicture(page: Page, title: string): Promise<void> {
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", title);
    await chooseImageFile(page, BIRD);
}

// Pro is the lowest tier that may edit pictures with AI. The test of the other tiers restarts
// Bloom on each, so it comes last.
test.use({
    collectionSpec: {
        name: "ai-image-editing",
        languages: ["en"],
        subscriptionCode: kProSubscriptionCode,
    },
});

test.describe("the AI image editor with its dummy model [Test Case ID 805]", () => {
    test.beforeEach(async ({ page }) => {
        // Whatever OpenRouter key the Windows user running the test has, the editor starts as it
        // does for someone who has none, so that it starts the same way everywhere.
        await launchAiImageEditorWithoutOpenRouterKey(page);
    });

    test.afterEach(async ({ page }) => {
        // The next test starts on whatever tab this one leaves showing.
        await switchTab(page, "collection");
    });

    /** Open the editor on the page's picture and pick Custom Edit with the dummy model. */
    async function openCustomEditWithDummy(page: Page): Promise<void> {
        await openAiImageEditorFromPicture(page);
        await declineOpenRouterWelcome(page);
        await showAllAiImageTools(page);
        await selectAiImageTool(page, CUSTOM_EDIT);
        await chooseLocalDummyModel(page, CUSTOM_EDIT);
        await typeAiImagePrompt(page, "Colour it in");
    }

    test("Use this Image puts the result in the book and keeps the picture's credits [Test Case ID 805]", async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(600000));
        await makeBookWithPicture(page, "TC805 Use this Image");
        await setPictureCredits(page);
        const before = await pictureFileName(page);
        // Sanity check: the bird has no banner, so the check of the result below can fail.
        await expectDummyBanner(
            pictureOnPage(page),
            false,
            "The bird already looks like a dummy result.",
        );

        await step(
            "Run Custom Edit on the picture with the dummy model",
            async () => {
                await openCustomEditWithDummy(page);
                const run = await selectAiImageTool(page, CUSTOM_EDIT);
                await run.click();
                const result = aiImageResultPanel(page).locator("img").first();
                await expect(
                    result,
                    "The dummy model's result never showed in the Result pane.",
                ).toBeVisible({ timeout: slowed(60000) });
            },
        );

        await step("Press Use this Image", async () => {
            await commitAiImageEditor(page, "Use this Image");
        });

        await step(
            "Check the page shows the new picture with the old credits",
            async () => {
                await expect
                    .poll(() => pictureFileName(page), {
                        timeout: slowed(60000),
                        message:
                            "The page still shows the picture from before the edit.",
                    })
                    .not.toBe(before);
                const after = await pictureFileName(page);
                await expect(pictureOnPage(page)).toHaveAttribute(
                    "data-creator",
                    CREDITS.imageCreator,
                );
                await expect(pictureOnPage(page)).toHaveAttribute(
                    "data-copyright",
                    `Copyright © ${CREDITS.copyrightYear}, ${CREDITS.copyrightHolder}`,
                );
                // What the file itself carries is what Bloom reads again whenever the book is opened.
                expect(
                    await readCreditsOfFile(page, after),
                    `The new picture file ${after} does not carry the credits of the picture it replaced.`,
                ).toEqual(CREDITS);
                // The page's picture is the dummy's result, not some other picture.
                await expectDummyBanner(
                    pictureOnPage(page),
                    true,
                    "The picture on the page is not the dummy model's result.",
                );
            },
        );
    });

    test("Replace puts one result in place of several pictures [Test Case ID 805]", async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(600000));
        await makeBookWithPicture(page, "TC805 Replace");
        await addPage(page, "Basic Text & Image", 2);
        const contentPages = await getContentPages(page);
        expect(contentPages.length).toBe(2);
        for (const contentPage of contentPages) {
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, BIRD);
        }
        const coverPage = (
            await apiGetJson<{ id: string; isContentPage: boolean }[]>(
                page,
                "e2e/pages",
            )
        )[0];
        await goToPage(page, coverPage.id);
        await waitForEditTabSettled(page);

        let targets: string[] = [];
        await step(
            "Run Custom Edit with the dummy model and drag the result onto two other pictures",
            async () => {
                await openCustomEditWithDummy(page);
                const ids = await getAiImageBookImageIds(page);
                // The cover, then one picture on each content page.
                const contentPageIds = contentPages.map((p) => p.id);
                targets = ids.filter((id) =>
                    contentPageIds.includes(id.split(":")[0]),
                );
                expect(
                    targets.length,
                    `The editor's Book Images strip lists ${ids.join(", ")}: not a picture on each content page.`,
                ).toBe(2);
                const run = await selectAiImageTool(page, CUSTOM_EDIT);
                await run.click();
                await expect(
                    aiImageResultPanel(page).locator("img").first(),
                    "The dummy model's result never showed in the Result pane.",
                ).toBeVisible({ timeout: slowed(60000) });
                for (const id of targets)
                    await dragAiImageResultOntoReplacement(page, id);
            },
        );

        await step("Press Replace", async () => {
            await commitAiImageEditor(page, "Replace");
        });

        await step(
            "Check each content page shows the result, and the cover does not",
            async () => {
                await expectDummyBanner(
                    pictureOnPage(page),
                    false,
                    "Replace changed the cover's picture, which was not one of its targets.",
                );
                for (const contentPage of contentPages) {
                    await goToPage(page, contentPage.id);
                    await expectDummyBanner(
                        pictureOnPage(page),
                        true,
                        `The picture on content page ${contentPage.caption} was not replaced by the dummy result.`,
                    );
                }
            },
        );
    });

    test("a batch run gives every ticked picture a dummy result in its Replacement slot [Test Case ID 805]", async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(600000));
        await makeBookWithPicture(page, "TC805 Batch");
        await addPage(page, "Basic Text & Image", 2);
        for (const contentPage of await getContentPages(page)) {
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, BIRD);
        }

        await step(
            "Tick every picture and run Custom Edit on them with the dummy model",
            async () => {
                await openCustomEditWithDummy(page);
                const ids = await getAiImageBookImageIds(page);
                expect(
                    ids.length,
                    `The editor's Book Images strip lists ${ids.join(", ")}: not the cover and two content pages.`,
                ).toBe(3);
                for (const id of ids) {
                    // Sanity check: the bird has no banner, so the check of the results can fail.
                    await expectDummyBanner(
                        aiImageEditorBookImage(page, id),
                        false,
                        `The original picture ${id} already looks like a dummy result.`,
                    );
                    await tickAiImageBookImage(page, id);
                }
                const run = await selectAiImageTool(page, CUSTOM_EDIT);
                await run.click();
                for (const id of ids)
                    await expect(
                        aiImageReplacementSlot(page, id).locator("img").first(),
                        `The batch run left the Replacement slot of ${id} empty.`,
                    ).toBeVisible({ timeout: slowed(120000) });
                for (const id of ids)
                    await expectDummyBanner(
                        aiImageReplacementSlot(page, id).locator("img").first(),
                        true,
                        `The result in the Replacement slot of ${id} does not carry the dummy's "DUMMY EDIT (no AI)" banner.`,
                    );
            },
        );

        await step("Close the editor without replacing anything", async () => {
            await cancelAiImageEditor(page);
        });
    });
});

test("Edit with AI is on offer with every subscription and greyed out without one [Test Case ID 805]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(900000));
    let shell = page;
    for (const { tier, code, editWithAi } of TIERS) {
        await step(
            `Check Edit with AI on a picture in a ${tier} collection`,
            async () => {
                // The collection was launched on Pro; every other tier takes a restart, which is the
                // only way Bloom takes a new tier (see kEnterpriseSubscriptionCode).
                if (code !== kProSubscriptionCode)
                    shell = await restartWithCollectionSettings(bloomApp, {
                        languages: ["en"],
                        subscriptionCode: code,
                    });
                await makeBookWithPicture(shell, `TC805 ${tier}`);
                await realRightClick(pictureOnPage(shell));
                // The menu learns whether a command is on offer only after it opens, so wait for the
                // answer rather than read the menu as it first shows.
                await expect
                    .poll(
                        async () =>
                            (await getCanvasElementMenuItems(shell)).find(
                                (item) => item.id === kEditWithAiCommand,
                            )?.enabled,
                        {
                            timeout: slowed(30000),
                            message: `The picture's menu in a ${tier} collection does not have Edit with AI ${editWithAi ? "enabled" : "greyed out"}.`,
                        },
                    )
                    .toBe(editWithAi);
                // The cover's picture is not on a canvas, so the canvas helper that closes the menu
                // (it moves the pointer off the menu onto the canvas) does not fit; Escape does.
                await shell.keyboard.press("Escape");
                await expect
                    .poll(() => getOpenCanvasElementMenuCount(shell), {
                        timeout: slowed(30000),
                        message:
                            "Pressing Escape did not close the picture's menu.",
                    })
                    .toBe(0);
                await switchTab(shell, "collection");
            },
        );
    }
});

/** One of the book's pictures in the editor's Book Images strip, as the book has it now. */
function aiImageEditorBookImage(page: Page, id: string) {
    return page
        .frameLocator("#ai-image-editor-overlay iframe")
        .getByTestId(`book-image-current-slot-${id}`)
        .locator("img")
        .first();
}
