// Publishing one book that uses an overlay (a canvas element on a page) is refused in a collection
// without a subscription. Choosing another book of the same collection, one with no overlay, must
// let that one be published: the Publish tab decides again for the book that is selected.
//
// Test Case ID 337 ("Problem Publishing one book because of canvas use should not prevent
// another"), from BL-10418, where the second book got the first book's error until Bloom was
// closed.
//
// The overlay can only be added while the collection has a subscription, so both books are made
// with one, and Bloom is then restarted without it (restartWithCollectionSettings), as the other
// tier tests do. The books are chosen and the Publish tab opened by clicking, as a person does,
// because what the case tests is that sequence.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { dragPaletteItemOntoCanvas } from "../helpers/canvasElements";
import { clickBookTile, readBookId } from "../helpers/collection";
import {
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
    restartWithCollectionSettings,
} from "../helpers/collectionSettings";
import {
    getPublishDestinationsOffered,
    getPublishingBlockedNoticeText,
    isPublishingBlockedNoticeShowing,
    openPublishTab,
    publishingBlockedNotice,
} from "../helpers/publish";
import { readFeatureContent } from "../helpers/subscriptionFeatures";
import { enableToolForBook } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "publish-blocked-book",
        languages: ["en"],
        // The overlay has to be added while the collection may use the Canvas tool.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test("a book that cannot be published because of its overlay does not stop another book from being published [Test Case ID 337]", async ({
    step,
    bloomApp,
}) => {
    // Two books and a restart.
    test.setTimeout(slowed(400000));
    const page = bloomApp.page;

    const overlayFolder = await step(
        "Make a book with an overlay on a page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await enableToolForBook(page, folder, "canvas");
            const pageId = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, pageId);
            await dragPaletteItemOntoCanvas(
                page,
                "speech",
                { xFraction: 0.4, yFraction: 0.4 },
                ".bloom-canvas",
            );
            await switchTab(page, "collection");
            expect(
                (await readFeatureContent(page, folder)).canvasElementCount,
                "The saved book should have the speech bubble.",
            ).toBe(1);
            return folder;
        },
    );

    const plainFolder = await step(
        "Make a book with no overlay in the same collection",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await switchTab(page, "collection");
            expect(
                (await readFeatureContent(page, folder)).canvasElementCount,
                "Sanity check: the second book should have no overlay.",
            ).toBe(0);
            return folder;
        },
    );

    const basic = await step("Take away the subscription", async () => {
        return restartWithCollectionSettings(bloomApp, { languages: ["en"] });
    });
    if (!overlayFolder || !plainFolder || !basic)
        throw new Error("A setup step returned nothing.");
    expect(
        (await getFeatureStatus(basic, "canvas")).enabled,
        "Without a subscription, the Canvas tool should be off the tier.",
    ).toBe(false);

    await step(
        "Select the overlay book and see the Publish tab refuse it",
        async () => {
            await switchTab(basic, "collection");
            await clickBookTile(basic, readBookId(overlayFolder));
            await openPublishTab(basic);
            await expect(
                publishingBlockedNotice(basic),
                "The Publish tab should show a notice that the overlay book uses a feature the " +
                    "collection's subscription does not include.",
            ).toBeVisible();
            expect(
                (await getPublishingBlockedNoticeText(basic)).length,
                "The notice should say something.",
            ).toBeGreaterThan(0);
            expect(
                await getPublishDestinationsOffered(basic),
                "No destination should be offered for the overlay book.",
            ).toEqual([]);
        },
    );

    await step(
        "Select the book with no overlay and see the Publish tab offer to publish it",
        async () => {
            await switchTab(basic, "collection");
            await clickBookTile(basic, readBookId(plainFolder));
            await switchTab(basic, "publish");
            await expect
                .poll(() => getPublishDestinationsOffered(basic), {
                    timeout: slowed(60000),
                    message:
                        "The Publish tab should offer destinations for the book with no overlay.",
                })
                .not.toEqual([]);
            expect(
                await isPublishingBlockedNoticeShowing(basic),
                "The book with no overlay got the overlay book's notice: " +
                    (await getPublishingBlockedNoticeText(basic)),
            ).toBe(false);
        },
    );
});
