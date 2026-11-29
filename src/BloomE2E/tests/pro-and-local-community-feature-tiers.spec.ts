// What a collection with a Pro subscription, and one with a Local Community subscription, lets a
// person use. Test Case ID 797 ("Feature Tiers Pro & Community Subscription").
//
// The first test opens a Pro collection whose first language is not English and checks every gate
// the case lists: the Motion, Music and Canvas tools, Talking Book's whole-text-box recording and
// Import Recording, Team Collections (which Pro does not include), a custom layout on the front
// cover, the premium page templates, and every publish screen. The second test drops the same
// collection to Local Community and makes the same checks on a new book, except that Team
// Collections can now be turned on.
//
// Each gate is checked by what it does, not by how it looks: a tool or publish screen is "open"
// when no subscription notice lies over its controls and a click on them reaches them; a control
// is "enabled" when a person's click on it takes effect; a template page is "allowed" when the Add
// Page dialog adds it to the book.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { addPageFromDialog, openAddPageDialog } from "../helpers/addPageDialog";
import { type StepFunction } from "../helpers/caption";
import {
    addPage,
    clickInGroup,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    cancelCollectionSettings,
    getCollectionSettingsCheckbox,
    getFeatureStatus,
    kLocalCommunitySubscriptionCode,
    kProSubscriptionCode,
    openCollectionSettings,
    restartWithCollectionSettings,
    setCollectionSettingsCheckbox,
    showCollectionSettingsPage,
    type SubscriptionTier,
} from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { chooseImageFile } from "../helpers/images";
import { openPublishToWeb } from "../helpers/libraryPublish";
import { setPageSize } from "../helpers/pageSize";
import {
    getPublishDestinationsOffered,
    getPublishingBlockedNoticeText,
    isPublishingBlockedNoticeShowing,
    openPublishDestination,
    openPublishTab,
    publishScreenBannerTitle,
    selectPublishDestination,
    type PublishDestination,
} from "../helpers/publish";
import {
    expectNotCoveredBySubscriptionNotice,
    frameWithOverlayWrapper,
    overlayWrapperSelector,
} from "../helpers/subscriptionFeatures";
import {
    getRecordingMode,
    isImportRecordingEnabled,
    openAdvancedSection,
    openToolboxWithTalkingBook,
} from "../helpers/talkingBook";
import {
    expandTool,
    setToolTurnedOn,
    toolboxFrame,
    toolHeaderLocator,
    type ToolId,
} from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

// French first: the case wants a collection whose first language is not English.
const kLanguages = ["fr", "en"];

test.use({
    collectionSpec: {
        name: "pro-and-local-community-feature-tiers",
        languages: kLanguages,
        subscriptionCode: kProSubscriptionCode,
    },
});

const FIXTURES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
);

/** The picture the front cover's custom layout is given. */
const kCoverPicture = Path.join(FIXTURES, "images", "house-landscape.png");

/** The text box of a Just Text page. */
const kTextGroup = ".bloom-translationGroup";

/** The tools the case says carry the subscription badge, with the feature that gates each. */
const kTools: { id: ToolId; name: string }[] = [
    { id: "motion", name: "Motion" },
    { id: "music", name: "Music" },
    { id: "canvas", name: "Canvas" },
];

/** The premium page templates the case names: Comic, Widgets and Games. */
const kPremiumPages: {
    label: string;
    templateBook: string;
    feature: string;
}[] = [
    {
        label: "Comic",
        templateBook: "Digital Comic Book",
        feature: "canvas",
    },
    { label: "Widget Page", templateBook: "Activity", feature: "widget" },
    {
        label: "Drag Images to Targets",
        templateBook: "Activity",
        feature: "game",
    },
];

/** The publish screens that a tier can withhold, each behind its own subscription wrapper. */
const kGatedScreens: { destination: PublishDestination; feature: string }[] = [
    { destination: "ePUB", feature: "ExportEPUB" },
    { destination: "Apps", feature: "AppBuilder" },
    { destination: "Audio or Video", feature: "ExportAudioVideo" },
];

/** Every destination the Publish tab has. */
const kAllDestinations: PublishDestination[] = [
    "PDF & Print",
    "Web",
    "BloomPUB",
    "Apps",
    "ePUB",
    "Audio or Video",
];

/**
 * Make the checks the case makes for a collection on `tier`, which must be Pro or Local Community,
 * on a new book. They are the same for both tiers but for Team Collections, which only Local
 * Community includes.
 */
async function checkWhatTheTierAllows(
    page: Page,
    step: StepFunction,
    tier: SubscriptionTier,
): Promise<void> {
    await step("Make a book with a text page", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await setPageSize(page, "A5Portrait");
        await addPage(page, "Just Text", 1);
        await setContentLanguages(page, ["fr"]);
        const contentPage = (await getContentPages(page))[0];
        await goToPage(page, contentPage.id);
        await typeInGroup(page, kTextGroup, "fr", "Le chat dort sur le lit.");
    });

    await step(
        "In the Talking Book tool, By Whole Text Box can be chosen, and Import Recording is then enabled",
        async () => {
            const wholeTextBox = await getFeatureStatus(
                page,
                "WholeTextBoxAudio",
            );
            expect(
                wholeTextBox.enabled,
                `Sanity check: whole-text-box recording should be within the ${tier} tier. Bloom's whole answer: ${JSON.stringify(wholeTextBox)}`,
            ).toBe(true);
            await openToolboxWithTalkingBook(page);
            await openAdvancedSection(page);
            await clickInGroup(page, kTextGroup, "fr");
            expect(await getRecordingMode(page)).toBe("By Sentence");
            // In By Sentence mode Import Recording is off whatever the tier, so it is checked
            // only once a person's click has chosen whole-text-box mode.
            expect(
                await isImportRecordingEnabled(page),
                "Sanity check: Import Recording should be off in By Sentence mode.",
            ).toBe(false);
            const radio = toolboxFrame(page).locator(
                'input[type="radio"][value="TextBox"]',
            );
            await expect(
                radio,
                "The By Whole Text Box radio is not showing in the Talking Book tool.",
            ).toBeVisible({ timeout: 30000 });
            await radio.click();
            await expect
                .poll(() => getRecordingMode(page), {
                    timeout: 30000,
                    message: `Clicking By Whole Text Box in a ${tier} collection did not choose it.`,
                })
                .toBe("By Whole Text Box");
            await expect
                .poll(() => isImportRecordingEnabled(page), {
                    timeout: 30000,
                    message: `Import Recording should be enabled in whole-text-box mode in a ${tier} collection.`,
                })
                .toBe(true);
        },
    );

    for (const tool of kTools) {
        await step(
            `The ${tool.name} tool shows the subscription badge, and opening it gives full access to its controls`,
            async () => {
                const status = await getFeatureStatus(page, tool.id);
                expect(
                    status.enabled,
                    `Sanity check: the ${tool.name} tool should be within the ${tier} tier. Bloom's whole answer: ${JSON.stringify(status)}`,
                ).toBe(true);
                await setToolTurnedOn(page, tool.id, true);
                const frame = toolboxFrame(page);
                await expect(
                    frame.locator(
                        `[data-testid="toolbox-tool-checkbox-${tool.id}"] [data-testid="subscription-badge"]`,
                    ),
                    `The ${tool.name} tool's row under "More..." should show the subscription badge.`,
                ).toHaveCount(1);
                await expect(
                    toolHeaderLocator(page, tool.id).getByTestId(
                        "subscription-badge",
                    ),
                    `The ${tool.name} tool's header should show the subscription badge.`,
                ).toHaveCount(1);
                await expandTool(
                    page,
                    tool.id,
                    overlayWrapperSelector(tool.id),
                );
                await expectNotCoveredBySubscriptionNotice(
                    frame,
                    tool.id,
                    `The ${tool.name} tool`,
                );
            },
        );
    }

    await step(
        tier === "Pro"
            ? "Team Collections cannot be turned on: it needs a higher tier than Pro"
            : "Team Collections can be turned on",
        async () => {
            const teamCollection = await getFeatureStatus(
                page,
                "TeamCollection",
            );
            const allowed = tier !== "Pro";
            expect(
                {
                    enabled: teamCollection.enabled,
                    tier: teamCollection.subscriptionTier,
                },
                `Sanity check: Team Collections should need Local Community. Bloom's whole answer: ${JSON.stringify(teamCollection)}`,
            ).toEqual({ enabled: allowed, tier: "LocalCommunity" });
            await switchTab(page, "collection");
            await openCollectionSettings(page);
            await showCollectionSettingsPage(page, "Experimental");
            // The box stays disabled until the page hears from features/status.
            await expect
                .poll(
                    () =>
                        getCollectionSettingsCheckbox(page, "Team Collections"),
                    {
                        timeout: 30000,
                        message: `On the Experimental page, the Team Collections box should be unticked and ${allowed ? "enabled" : "disabled"} in a ${tier} collection.`,
                    },
                )
                .toEqual({ checked: false, enabled: allowed });
            if (allowed)
                await setCollectionSettingsCheckbox(
                    page,
                    "Team Collections",
                    true,
                );
            // Nothing is saved: the collection must stay as it is for the rest of the test.
            await cancelCollectionSettings(page);
        },
    );

    await step(
        "The front cover can be given a custom layout, and a picture put on it",
        async () => {
            const customCover = await getFeatureStatus(
                page,
                "CustomXMatterPage",
            );
            expect(
                customCover.enabled,
                `Sanity check: a custom cover layout should be within the ${tier} tier. Bloom's whole answer: ${JSON.stringify(customCover)}`,
            ).toBe(true);
            await switchTab(page, "edit");
            const cover = (await getPages(page))[0];
            await goToPage(page, cover.id);
            await choosePageLayout(page, "Custom");
            await chooseImageFile(page, kCoverPicture);
        },
    );

    await step(
        "The premium page templates (Comic, Widget, Games) can be added",
        async () => {
            for (const premium of kPremiumPages) {
                const status = await getFeatureStatus(page, premium.feature);
                expect(
                    status.enabled,
                    `Sanity check: the "${premium.label}" page should be within the ${tier} tier. Bloom's whole answer: ${JSON.stringify(status)}`,
                ).toBe(true);
                const before = (await getContentPages(page)).length;
                await openAddPageDialog(page);
                // Fails unless the dialog offers Add Page for the template and the page is added.
                await addPageFromDialog(
                    page,
                    premium.label,
                    premium.templateBook,
                );
                expect(
                    (await getContentPages(page)).length,
                    `Adding "${premium.label}" should have added one page to the book.`,
                ).toBe(before + 1);
            }
        },
    );

    await step(
        "The Publish tab offers every destination, and the book may be published",
        async () => {
            await openPublishTab(page);
            expect(
                await isPublishingBlockedNoticeShowing(page),
                `The Publish tab refused the book: ${await getPublishingBlockedNoticeText(page)}`,
            ).toBe(false);
            expect(
                [...(await getPublishDestinationsOffered(page))].sort(),
            ).toEqual([...kAllDestinations].sort());
        },
    );

    await step("Publishing to PDF & Print is allowed", async () => {
        await selectPublishDestination(page, "PDF & Print");
        await expect(
            page.getByRole("button", { name: "Print..." }),
            "The PDF & Print screen did not open.",
        ).toBeVisible({ timeout: 30000 });
    });

    await step("Publishing to BloomPUB is allowed", async () => {
        await openPublishDestination(page, "BloomPUB");
        await expect(
            publishScreenBannerTitle(page),
            "The BloomPUB screen did not open.",
        ).toBeVisible({ timeout: 30000 });
    });

    await step("Publishing to the Web is allowed", async () => {
        await openPublishToWeb(page);
        expect(
            await isPublishingBlockedNoticeShowing(page),
            `The Web screen refused the book: ${await getPublishingBlockedNoticeText(page)}`,
        ).toBe(false);
    });

    for (const screen of kGatedScreens) {
        await step(
            `Publishing to ${screen.destination} is allowed`,
            async () => {
                const status = await getFeatureStatus(page, screen.feature);
                expect(
                    status.enabled,
                    `Sanity check: ${screen.destination} should be within the ${tier} tier. Bloom's whole answer: ${JSON.stringify(status)}`,
                ).toBe(true);
                await selectPublishDestination(page, screen.destination);
                const frame = await frameWithOverlayWrapper(
                    page,
                    screen.feature,
                );
                await expectNotCoveredBySubscriptionNotice(
                    frame,
                    screen.feature,
                    `The ${screen.destination} screen`,
                );
            },
        );
    }

    await switchTab(page, "collection");
}

test("in a Pro collection, the tools, page templates, cover layout and publish screens are open, but Team Collections is not [Test Case ID 797]", async ({
    page,
    step,
}) => {
    test.setTimeout(600000);
    await checkWhatTheTierAllows(page, step, "Pro");
});

test("in a Local Community collection, the same is open, and Team Collections can be turned on [Test Case ID 797]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(600000);
    const localCommunity = await step(
        "Give the collection Local Community",
        async () =>
            restartWithCollectionSettings(bloomApp, {
                languages: kLanguages,
                subscriptionCode: kLocalCommunitySubscriptionCode,
            }),
    );
    if (!localCommunity)
        throw new Error("Bloom never restarted with Local Community.");
    await checkWhatTheTierAllows(localCommunity, step, "LocalCommunity");
});
