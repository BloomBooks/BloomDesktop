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
// Each gate is checked by what it does, not by how it looks: a tool is "open" when no subscription
// notice lies over it and using it does its work (motion on a picture, music on a page, a speech
// bubble on a canvas); a publish screen is "open" when no notice lies over it and a click on it
// reaches its controls; a control is "enabled" when a person's click on it takes effect; a
// template page is "allowed" when the Add Page dialog adds it to the book.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { addPageFromDialog, openAddPageDialog } from "../helpers/addPageDialog";
import { getUiString } from "../helpers/api";
import { type StepFunction } from "../helpers/caption";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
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
import { addCanvasPageWithElement } from "../helpers/canvasElements";
import { choosePageLayout } from "../helpers/customCover";
import { chooseImageFile } from "../helpers/images";
import { openPublishToWeb } from "../helpers/libraryPublish";
import { chooseMusicFile, getEditedPageMusic } from "../helpers/music";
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
    expectToStay,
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
import { slowed } from "../fixtures/slowMode";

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

/** The picture given to the picture page and to the front cover's custom layout. */
const kPicture = Path.join(FIXTURES, "images", "house-landscape.png");

/** The music file the Music tool is given. */
const kMusicFile = Path.join(FIXTURES, "audio", "sample.mp3");

/** The text box of a Just Text page. */
const kTextGroup = ".bloom-translationGroup";

/** The Motion tool's "Enable motion on this page" check box. */
const kMotionCheckbox =
    ".ui-motionBody .enable-checkbox input[type='checkbox']";

/** The tools the case says carry the subscription badge, and what the test does with each. */
const kTools: { id: ToolId; name: string; use: string }[] = [
    { id: "motion", name: "Motion", use: "it sets motion on the picture" },
    { id: "music", name: "Music", use: "it gives the page music" },
    { id: "canvas", name: "Canvas", use: "it adds a speech bubble" },
];

/**
 * Use the tool as a person with full access does, and check it did its work: Motion turns motion
 * on for the picture page, Music gives that page music, and Canvas drags a speech bubble onto a
 * new Canvas page. The page being edited must be the picture page, with the tool expanded.
 */
async function useTool(page: Page, tool: ToolId): Promise<void> {
    switch (tool) {
        case "motion": {
            const box = toolboxFrame(page).locator(kMotionCheckbox);
            const picture = editablePageFrame(page)
                .locator(".bloom-canvas")
                .first();
            await expect(
                box,
                "The Motion tool did not turn motion on for the picture page.",
            ).toBeChecked({ timeout: slowed(30000) });
            await expect(
                picture,
                "The Motion tool did not give the picture a start rectangle.",
            ).toHaveAttribute("data-initialrect", /\S/, {
                timeout: slowed(30000),
            });
            // Motion comes on by itself for a picture, so the check box is also clicked: off
            // takes the picture's motion away, and on brings it back.
            await box.click();
            await expect(
                picture,
                "Unticking Enable Motion did not take the picture's motion away.",
            ).not.toHaveAttribute("data-initialrect", /\S/, {
                timeout: slowed(30000),
            });
            await box.click();
            await expect(
                picture,
                "Ticking Enable Motion again did not give the picture its motion back.",
            ).toHaveAttribute("data-initialrect", /\S/, {
                timeout: slowed(30000),
            });
            return;
        }
        case "music": {
            await chooseMusicFile(page, kMusicFile);
            await expect
                .poll(() => getEditedPageMusic(page), {
                    timeout: slowed(30000),
                    message:
                        "The Music tool did not give the picture page its music.",
                })
                .toBe(Path.basename(kMusicFile));
            return;
        }
        case "canvas": {
            // Fails unless dragging the palette's speech bubble adds an element to the canvas.
            await addCanvasPageWithElement(page, "speech");
            return;
        }
        default:
            throw new Error(`The test does not know how to use "${tool}".`);
    }
}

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

/**
 * How many destinations the Publish tab has: PDF & Print, Web, BloomPUB, Apps, ePUB, and Audio
 * or Video.
 */
const kDestinationCount = 6;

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
            ).toBeVisible({ timeout: slowed(30000) });
            await radio.click();
            await expect
                .poll(() => getRecordingMode(page), {
                    timeout: slowed(30000),
                    message: `Clicking By Whole Text Box in a ${tier} collection did not choose it.`,
                })
                .toBe("By Whole Text Box");
            await expect
                .poll(() => isImportRecordingEnabled(page), {
                    timeout: slowed(30000),
                    message: `Import Recording should be enabled in whole-text-box mode in a ${tier} collection.`,
                })
                .toBe(true);
        },
    );

    const picturePage = await step(
        "Add a page with a picture, for the Motion and Music tools to work on",
        async () => {
            const before = (await getContentPages(page)).map((p) => p.id);
            await addPage(page, "Basic Text & Image");
            const added = (await getContentPages(page)).find(
                (p) => !before.includes(p.id),
            );
            if (!added) throw new Error("No picture page was added.");
            await goToPage(page, added.id);
            await chooseImageFile(page, kPicture);
            return added.id;
        },
    );
    if (!picturePage) throw new Error("The picture page was never made.");

    for (const tool of kTools) {
        await step(
            `The ${tool.name} tool shows the subscription badge, and opening it gives full access to it: ${tool.use}`,
            async () => {
                const status = await getFeatureStatus(page, tool.id);
                expect(
                    status.enabled,
                    `Sanity check: the ${tool.name} tool should be within the ${tier} tier. Bloom's whole answer: ${JSON.stringify(status)}`,
                ).toBe(true);
                await goToPage(page, picturePage);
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
                await useTool(page, tool.id);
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
            // The box's label is in the UI language.
            const label = await getUiString(
                page,
                "TeamCollection.TeamCollections",
                "Team Collections",
            );
            await switchTab(page, "collection");
            await openCollectionSettings(page);
            await showCollectionSettingsPage(page, "Experimental");
            const expected = { checked: false, enabled: allowed };
            const message = `On the Experimental page, the Team Collections box should be unticked and ${allowed ? "enabled" : "disabled"} in a ${tier} collection.`;
            // The box is disabled until the page hears from features/status, and in Pro it stays
            // disabled after, so a single look could come before the answer: it must stay so.
            await expect
                .poll(() => getCollectionSettingsCheckbox(page, label), {
                    timeout: slowed(30000),
                    message,
                })
                .toEqual(expected);
            await expectToStay(
                () => getCollectionSettingsCheckbox(page, label),
                expected,
                message,
            );
            if (allowed) await setCollectionSettingsCheckbox(page, label, true);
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
            await chooseImageFile(page, kPicture);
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
            // The labels are in the UI language, so the destinations are counted, not named.
            expect(
                await getPublishDestinationsOffered(page),
                "The Publish tab should offer every destination.",
            ).toHaveLength(kDestinationCount);
        },
    );

    await step("Publishing to PDF & Print is allowed", async () => {
        await selectPublishDestination(page, "PDF & Print");
        // Found by its test id: its label is in the UI language.
        await expect(
            page.getByTestId("PublishTab.PrintButton"),
            "The PDF & Print screen did not show its Print button.",
        ).toBeVisible({ timeout: slowed(30000) });
    });

    await step("Publishing to BloomPUB is allowed", async () => {
        await openPublishDestination(page, "BloomPUB");
        await expect(
            publishScreenBannerTitle(page),
            "The BloomPUB screen did not open.",
        ).toBeVisible({ timeout: slowed(30000) });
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
    test.setTimeout(slowed(600000));
    await checkWhatTheTierAllows(page, step, "Pro");
});

test("in a Local Community collection, the same is open, and Team Collections can be turned on [Test Case ID 797]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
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
