// What becomes of a book's Pro features when its collection loses its subscription: motion and
// background music, a game page, and an overlay (a canvas element on a page). Each was added while
// the collection had a subscription; once it has none, the Edit tab covers the tool that makes the
// feature with a notice, and publishing leaves the feature out. Motion is left off the BloomPUB,
// music is stripped from the pages, a game page is removed with a warning, and a book with an
// overlay cannot be published at all.
//
// Test Case ID 794 ("Subscription Downgrade"). The case changes the subscription in Collection
// Settings; Bloom reads the subscription code from the .bloomCollection only as it opens the
// collection, so here it is taken away by rewriting that file and restarting Bloom
// (restartWithCollectionSettings), as the other tier tests do. The Subscription page itself is
// tested in collection-settings-subscription.spec.ts.
//
// The three books are built in the first test, with the subscription, and Bloom is restarted once
// without it; the other tests each look at one book. They run in order on one Bloom, so after the
// restart they use `bloomApp.page`: the page object from before it is dead.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPageAndGetId,
    editBook,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { dragPaletteItemOntoCanvas } from "../helpers/canvasElements";
import {
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
    restartWithCollectionSettings,
} from "../helpers/collectionSettings";
import { makeBookWithGamePage } from "../helpers/games";
import { chooseImageFile } from "../helpers/images";
import { chooseMusicFile, getEditedPageMusic } from "../helpers/music";
import { setPageSize } from "../helpers/pageSize";
import {
    closePublishProgressDialog,
    expectGameFeature,
    getGameTooltipText,
    getPublishDestinationsOffered,
    getPublishingBlockedNoticeText,
    isPublishingBlockedNoticeShowing,
    openPublishTab,
    selectPublishDestination,
    showBloomPubPreview,
    stageBloomPub,
} from "../helpers/publish";
import {
    expectMotionFeature,
    expectToolCoveredBySubscriptionNotice,
    getMotionPreviewOffered,
    getMotionTooltipText,
    readFeatureContent,
} from "../helpers/subscriptionFeatures";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "subscription-downgrade",
        languages: ["en"],
        // The books have to be built while the collection may use these features.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test.describe.configure({ mode: "serial" });

const FIXTURES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
);
const PICTURE = Path.join(FIXTURES, "images", "bird.png");
const MUSIC = Path.join(FIXTURES, "audio", "sample.mp3");

/** The Motion & Music book: a Device portrait book with motion on one page and music on its cover. */
let motionBook: { folder: string; motionPageId: string; coverId: string };
/** The Games book: a Device landscape book with one game page. */
let gameBook: { folder: string; gamePageId: string };
/** The Overlay book: a Device landscape book with a speech bubble on a page. */
let overlayBook: { folder: string; overlayPageId: string };

/** The id of a book's front cover, the first page of the page list. */
async function getFrontCoverId(page: Page): Promise<string> {
    const [cover] = await getPages(page);
    if (!cover || cover.isContentPage)
        throw new Error("The book's first page is not its front cover.");
    return cover.id;
}

/**
 * Go to the Publish tab's BloomPUB screen and wait until it offers its Preview button. Not
 * openPublishDestination, which waits for the Text Languages list: these books have no text in
 * any language, and the screen shows no such list for them.
 */
async function openBloomPubScreen(page: Page): Promise<void> {
    await selectPublishDestination(page, "BloomPUB");
    await page
        .locator('[aria-label="refresh preview"]')
        .waitFor({ state: "visible", timeout: slowed(60000) });
}

/**
 * The text of the progress dialog the BloomPUB screen shows while it makes the preview. Bloom
 * leaves it open when making the preview gave a warning, so a test reads it after the preview
 * shows.
 */
async function getBloomPubProgressText(page: Page): Promise<string> {
    const dialog = page.locator(".MuiDialog-root.progress-dialog");
    await dialog.waitFor({ state: "visible", timeout: slowed(60000) });
    return (await dialog.innerText()).replace(/\s+/g, " ").trim();
}

/**
 * Wait for the BloomPUB progress dialog to warn that making the BloomPUB removed pages that need a
 * higher subscription tier, then close it. Bloom leaves the dialog open because of the warning; a
 * person closes it to go on.
 */
async function closeRemovingPagesWarning(
    page: Page,
    message: string,
): Promise<void> {
    const removing = await getUiString(
        page,
        "Publish.RemovingDisallowedPages",
        "Removing one or more pages which require a higher subscription tier",
    );
    await expect
        .poll(() => getBloomPubProgressText(page), {
            timeout: slowed(30000),
            message,
        })
        .toContain(removing);
    await closePublishProgressDialog(page, "BloomPUB");
}

test("build a Motion & Music book, a Games book and an Overlay book, then take away the subscription [Test Case ID 794]", async ({
    step,
    bloomApp,
}) => {
    // Three books, two BloomPUB stagings, and a restart.
    test.setTimeout(slowed(600000));

    await step("Show Bloom in English", async () => {
        // The tooltips and labels below are found by what Bloom calls them in the UI language;
        // pinning it keeps the test's words and Bloom's the same on any machine.
        await setUiStateViaApi(bloomApp, "en", false);
    });
    // Changing the UI language reopens Bloom's window, so the page object from before is dead.
    const page = bloomApp.page;

    await step(
        "Check the subscription includes all four features",
        async () => {
            for (const feature of ["motion", "music", "game", "canvas"]) {
                const status = await getFeatureStatus(page, feature);
                expect(
                    status.enabled,
                    `Building the books needs "${feature}" on the collection's tier. Bloom's whole ` +
                        `answer: ${JSON.stringify(status)}`,
                ).toBe(true);
            }
        },
    );

    await step(
        "Make a Device portrait book with motion on a page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await setPageSize(page, "Device16x9Portrait");
            await enableToolForBook(page, folder, "motion");
            await enableToolForBook(page, folder, "music");
            const motionPageId = await addPageAndGetId(
                page,
                "Basic Text & Image",
            );
            await goToPage(page, motionPageId);
            await chooseImageFile(page, PICTURE);
            // The Motion tool turns motion on for a page with a picture as soon as it opens on
            // it, and marks the picture with its start rectangle.
            await expandToolByHeader(page, "motion");
            await expect(
                page
                    .frame({ name: "page" })!
                    .locator(".bloom-canvas[data-initialrect]"),
                "Opening the Motion tool on a page with a picture should turn motion on for it.",
            ).toHaveCount(1, { timeout: slowed(30000) });
            motionBook = { folder, motionPageId, coverId: "" };
        },
    );

    await step("Add music to the front cover", async () => {
        motionBook.coverId = await getFrontCoverId(page);
        await goToPage(page, motionBook.coverId);
        await chooseMusicFile(page, MUSIC);
        expect(
            await getEditedPageMusic(page),
            "The cover should start the chosen music.",
        ).toBe(Path.basename(MUSIC));
        // Leaving the page is what writes it to the book.
        await goToPage(page, motionBook.motionPageId);
    });

    await step(
        "See motion and music in the BloomPUB while the subscription lasts",
        async () => {
            // The checks after the restart look for these to be gone, so first see that the same
            // staging carries them with the subscription.
            await openBloomPubScreen(page);
            await expectMotionFeature(
                page,
                {
                    checked: true,
                    enabled: true,
                    tooltip: await getMotionTooltipText(page, "possible"),
                },
                "With the subscription, Motion Book should be ticked and changeable.",
            );
            expect(
                await getMotionPreviewOffered(page),
                "With the subscription, the preview should offer to turn sideways.",
            ).toBe(true);
            const staged = await readFeatureContent(
                page,
                await stageBloomPub(page),
            );
            expect(staged.motionPageIds).toEqual([motionBook.motionPageId]);
            expect(staged.musicPageIds).toContain(motionBook.coverId);
        },
    );

    await step("Make a Device landscape book with a game page", async () => {
        const made = await makeBookWithGamePage(page, "Drag Images to Targets");
        await setPageSize(page, "Device16x9Landscape");
        await goToPage(page, made.otherPageId);
        await openBloomPubScreen(page);
        expect(
            (await readFeatureContent(page, await stageBloomPub(page)))
                .gamePageIds,
            "With the subscription, the BloomPUB should keep the game page.",
        ).toEqual([made.gamePageId]);
        gameBook = { folder: made.bookFolder, gamePageId: made.gamePageId };
    });

    await step(
        "Make a Device landscape book with an overlay on a page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await setPageSize(page, "Device16x9Landscape");
            await enableToolForBook(page, folder, "canvas");
            const overlayPageId = await addPageAndGetId(
                page,
                "Basic Text & Image",
            );
            await goToPage(page, overlayPageId);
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
            overlayBook = { folder, overlayPageId };
        },
    );

    const basic = await step("Change the subscription to none", async () => {
        await switchTab(page, "collection");
        return restartWithCollectionSettings(bloomApp, { languages: ["en"] });
    });
    if (!basic)
        throw new Error("Bloom never restarted without a subscription.");

    await step("Check the four features are now off the tier", async () => {
        for (const feature of ["motion", "music", "game", "canvas"]) {
            const status = await getFeatureStatus(basic, feature);
            expect(
                status.enabled,
                `Without a subscription, "${feature}" should be off. Bloom's whole answer: ` +
                    `${JSON.stringify(status)}`,
            ).toBe(false);
        }
    });
});

test("after the downgrade, the Motion tool is disabled and the BloomPUB has neither motion nor music [Test Case ID 794]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;

    await step("See the Motion tool disabled in Edit", async () => {
        await editBook(page, motionBook.folder);
        await goToPage(page, motionBook.motionPageId);
        await expandToolByHeader(page, "motion");
        await expectToolCoveredBySubscriptionNotice(
            page,
            "motion",
            "Without a subscription, a notice should cover the Motion tool.",
        );
    });

    await step("Publish to BloomPUB", async () => {
        await openBloomPubScreen(page);
    });

    await step(
        "See Motion Book not ticked, and no motion preview offered",
        async () => {
            await expectMotionFeature(
                page,
                {
                    checked: false,
                    enabled: false,
                    tooltip: await getMotionTooltipText(page, {
                        needsTier: "Pro",
                    }),
                },
                "Without a subscription, Motion Book should be unticked and disabled, and say it needs Pro.",
            );
            expect(
                await getMotionPreviewOffered(page),
                "Without a subscription, the preview should not offer to turn sideways.",
            ).toBe(false);
        },
    );

    await step("See the BloomPUB carry none of the cover's music", async () => {
        const staged = await readFeatureContent(
            page,
            await stageBloomPub(page),
        );
        expect(
            staged.musicPageIds,
            "Without a subscription, no page of the BloomPUB should start background music.",
        ).toEqual([]);
        expect(
            staged.pageIds,
            "Sanity check: the cover itself should still be in the BloomPUB.",
        ).toContain(motionBook.coverId);
        expect(
            (await readFeatureContent(page, motionBook.folder)).musicPageIds,
            "Publishing leaves the music out of the BloomPUB only; the book itself should keep it " +
                "on its cover.",
        ).toEqual([motionBook.coverId]);
    });
});

test("after the downgrade, the Game tool is disabled and the BloomPUB leaves the game out with a warning [Test Case ID 794]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;

    await step("See the Game tool disabled in Edit", async () => {
        await editBook(page, gameBook.folder);
        await goToPage(page, gameBook.gamePageId);
        await expandToolByHeader(page, "game");
        await expectToolCoveredBySubscriptionNotice(
            page,
            "game",
            "Without a subscription, a notice should cover the Game tool.",
        );
    });

    await step("Publish to BloomPUB", async () => {
        await openBloomPubScreen(page);
    });

    await step("See the Game feature not ticked", async () => {
        await expectGameFeature(
            page,
            {
                checked: false,
                disabled: true,
                tooltip: await getGameTooltipText(page, { needsTier: "Pro" }),
            },
            "Without a subscription, the Game feature should be off and say it needs Pro.",
        );
    });

    await step("See the warning that the game page was removed", async () => {
        await showBloomPubPreview(page);
        await closeRemovingPagesWarning(
            page,
            "Making the BloomPUB should warn that it removed the game page.",
        );
    });

    await step("See the game page really gone from the BloomPUB", async () => {
        const staged = await readFeatureContent(
            page,
            await stageBloomPub(page),
        );
        expect(
            staged.pageIds,
            "Without a subscription, the BloomPUB should not have the game page.",
        ).not.toContain(gameBook.gamePageId);
        expect(staged.gamePageIds).toEqual([]);
        // Staging makes the BloomPUB again, so it gives the same warning over the same progress
        // channel, and the BloomPUB screen opens its progress dialog again to show it. Close it,
        // so that the next test does not find it covering the tabs.
        await closeRemovingPagesWarning(
            page,
            "Staging the BloomPUB again should warn again that it removed the game page.",
        );
    });
});

test("after the downgrade, the Canvas tool is disabled and a book with an overlay cannot be published [Test Case ID 794]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;

    await step("See the Canvas tool disabled in Edit", async () => {
        await editBook(page, overlayBook.folder);
        await goToPage(page, overlayBook.overlayPageId);
        await expandToolByHeader(page, "canvas");
        await expectToolCoveredBySubscriptionNotice(
            page,
            "canvas",
            "Without a subscription, a notice should cover the Canvas tool.",
        );
    });

    await step("See publishing completely blocked", async () => {
        await openPublishTab(page);
        expect(
            await isPublishingBlockedNoticeShowing(page),
            "The Publish tab should say this book uses a feature the subscription does not include.",
        ).toBe(true);
        const destinations = await getPublishDestinationsOffered(page);
        expect(
            destinations,
            `No destination should be reachable, but the tab offers: ${destinations.join(", ")}.`,
        ).toEqual([]);
        expect(
            (await getPublishingBlockedNoticeText(page)).length,
            "The notice should say something.",
        ).toBeGreaterThan(0);
    });
});
