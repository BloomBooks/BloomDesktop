// Pasting a picture with Ctrl+V or the top bar's Paste button onto a picture that is already in
// place, with no subscription. Automates the "No Subscription" part of "Image Pasting" (Test Case
// ID 269); image-pasting.spec.ts covers the rest of the case, with an Enterprise subscription.
//
// With nothing selected and a picture already in the background image, a paste by method 1 or 2
// (helpers/imagePasting.ts) would add the picture as a new image element. That needs the canvas
// feature, which no subscription has, so on an interior page Bloom shows its subscription dialog
// instead and leaves the page as it was (CanvasElementClipboard.finishPasteImageFromClipboard,
// BL-14720). The manual case says the picture replaces the background image there; Bloom
// replaces it only when the background image is selected, which is what methods 3 to 5 do. A
// Standard Layout cover cannot hold canvas elements at all, so there the paste does replace the
// background image, whatever the subscription (BL-16542).

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { chooseImageFile } from "../helpers/images";
import {
    expectBackgroundShows,
    kBird,
    kHouse,
    kPasteMethodsWithoutSelection,
    overlays,
    pastePicture,
    readBackground,
} from "../helpers/imagePasting";
import {
    closeSubscriptionDialog,
    waitForSubscriptionDialog,
} from "../helpers/requiresSubscription";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "image-pasting-basic", languages: ["en"] },
});

/** Make a book, show the page `pageType` names, and put a picture in its background image. */
async function goToPageWithPicture(
    page: Page,
    pageType: "an interior page" | "the Standard Layout front cover",
): Promise<string> {
    await makeBookFromTemplate(page, "Basic Book");
    if (pageType === "an interior page") {
        await addPage(page, "Basic Text & Image");
        await goToPage(page, (await getContentPages(page))[0].id);
    } else {
        await goToPage(page, (await getPages(page))[0].id);
    }
    await chooseImageFile(page, kBird.path);
    const fileName = await expectBackgroundShows(page, kBird, "test setup");
    await expect(
        overlays(page),
        "test setup: the picture area holds nothing but its background image",
    ).toHaveCount(0);
    return fileName;
}

test("with no subscription, Ctrl+V and the Paste button onto an interior page's picture show the subscription dialog and leave the picture [Test Case ID 269]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const backgroundFile = await goToPageWithPicture(page, "an interior page");
    for (const method of kPasteMethodsWithoutSelection) {
        await step(`Paste another picture with ${method}`, async () => {
            await pastePicture(page, kHouse, method);
            await waitForSubscriptionDialog(page);
            await closeSubscriptionDialog(page);
            expect(
                (await readBackground(page)).fileName,
                `Pasting with ${method} changed the background image.`,
            ).toBe(backgroundFile);
            await expect(
                overlays(page),
                `Pasting with ${method} added an image element with no subscription.`,
            ).toHaveCount(0);
        });
    }
});

test("with no subscription, Ctrl+V and the Paste button replace the picture on the Standard Layout front cover [Test Case ID 269]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await goToPageWithPicture(page, "the Standard Layout front cover");
    for (const method of kPasteMethodsWithoutSelection) {
        await step(`Paste another picture with ${method}`, async () => {
            await pastePicture(page, kHouse, method);
            await expectBackgroundShows(page, kHouse, method);
            await expect(
                overlays(page),
                `Pasting with ${method} added an element to the cover, which cannot hold one.`,
            ).toHaveCount(0);
        });
        await step("Put the cover's picture back", async () => {
            await chooseImageFile(page, kBird.path);
            await expectBackgroundShows(page, kBird, "test setup");
        });
    }
});
