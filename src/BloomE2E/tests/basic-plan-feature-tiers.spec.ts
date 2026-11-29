// What a collection with no subscription (the Basic plan) withholds, and the one rule that lets a
// Basic user localize what someone with a subscription made. Test Case ID 793 ("Feature Tiers
// Basic Plan").
//
// The first test works on an original book in a Basic collection whose first language is not
// English, and checks every gate the case lists: the Motion, Music and Canvas tools, Talking Book's
// whole-text-box recording and Import Recording, Team Collections, full bleed, the premium page
// templates, and the ePUB, Apps and Audio or Video screens.
//
// The second test is the localisation rule. Someone with Enterprise makes a book with motion,
// music, a speech bubble, a game page and a widget page; the collection then drops to Basic, and a
// derivative of that book is made, as a person who downloaded it for translation would. The
// derivative keeps the Motion, Music, Canvas and Game tools covered, but publishes to BloomPUB with its
// motion, music, bubble and game, and leaves out the widget, which cannot be localized; and it may
// go to the Web screen. The case downloads a separate book from Bloom Library for each kind of
// page; one book holding all of them is made here instead, so nothing comes from the network.
//
// The second test also holds the Talking Book check that the first cannot make: in By Sentence
// mode Import Recording is off whatever the tier, and below Pro a text box stays in whole-text-box
// mode only while it has such a recording. So the author records the picture page's text as a
// whole text box, and the derivative's Import Recording must be off in that mode.
//
// The case's checks of the harvested books, of the book uploaded to Bloom Library, and of a new
// overlay added to the downloaded book are not made here; the pull request that added this file
// says why.
//
// Each gate is checked by what it does, not by how it looks: a tool or publish screen is "disabled"
// when the subscription notice lies over its controls, so that a click there lands on the notice;
// a control is "disabled" when it cannot be operated; a template page is "not allowed" when the Add
// Page dialog offers no Add Page button for it.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Frame, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    closeAddPageDialog,
    getAddPageOffer,
    getAddPageSubscriptionNoticeText,
    openAddPageDialog,
    selectPageInAddPageDialog,
} from "../helpers/addPageDialog";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    bookSettingsCheckbox,
    cancelBookSettings,
    openBookSettings,
} from "../helpers/bookSettings";
import {
    cancelCollectionSettings,
    getCollectionSettingsCheckbox,
    getFeatureStatus,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    restartWithCollectionSettings,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";
import {
    addCanvasPageWithElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { chooseImageFile } from "../helpers/images";
import { openPublishToWeb } from "../helpers/libraryPublish";
import { chooseMusicFile } from "../helpers/music";
import { setPageSize } from "../helpers/pageSize";
import {
    getGameFeature,
    getPublishingBlockedNoticeText,
    isPublishingBlockedNoticeShowing,
    openPublishDestination,
    openPublishTab,
    selectPublishDestination,
    stageBloomPub,
    type PublishDestination,
} from "../helpers/publish";
import {
    closeSubscriptionDialog,
    waitForSubscriptionDialog,
} from "../helpers/requiresSubscription";
import {
    getRecordingMode,
    getTextBoxRecordingMode,
    importNarration,
    isCheckEnabled,
    isImportRecordingEnabled,
    openAdvancedSection,
    openToolboxWithTalkingBook,
    setRecordingMode,
} from "../helpers/talkingBook";
import {
    enableToolForBook,
    expandTool,
    getExpandedTool,
    setToolTurnedOn,
    toolboxFrame,
    toolHeaderLocator,
    type ToolId,
} from "../helpers/toolbox";
import { putWidgetOnPage } from "../helpers/widgets";
import { switchTab } from "../helpers/workspace";

// French first: the case wants a collection whose first language is not English.
test.use({
    collectionSpec: {
        name: "basic-plan-feature-tiers",
        languages: ["fr", "en"],
    },
});

/** The wrapper that lays a subscription notice over a tool or screen whose feature is withheld. */
function overlayWrapperSelector(featureName: string): string {
    return `[data-testid="requires-subscription-overlay-wrapper"][data-feature-name="${featureName}"]`;
}

interface ISubscriptionCover {
    /** Whether the wrapper has laid a notice over what it wraps. */
    noticeShowing: boolean;
    /** Whether a click on what the wrapper wraps lands on the notice instead. */
    clickLandsOnNotice: boolean;
    /** What the notice says. */
    noticeText: string;
}

/**
 * How RequiresSubscriptionOverlayWrapper covers what it wraps for this feature, in this frame.
 * The wrapper's first child holds the controls; when the tier lacks the feature it adds a second
 * child, the notice, laid over the first. The click test asks the browser which element is at a
 * point inside the controls, which is where a person's click would go.
 */
async function getSubscriptionCover(
    frame: Frame | Page,
    featureName: string,
): Promise<ISubscriptionCover> {
    const wrapper = frame.locator(overlayWrapperSelector(featureName)).first();
    await wrapper.waitFor({ state: "visible", timeout: 30000 });
    return wrapper.evaluate((w) => {
        const content = w.children[0] as HTMLElement | undefined;
        const notice = w.children[1] as HTMLElement | undefined;
        if (!content || !notice)
            return {
                noticeShowing: false,
                clickLandsOnNotice: false,
                noticeText: "",
            };
        const r = content.getBoundingClientRect();
        const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + Math.min(r.height / 2, 60),
        );
        return {
            noticeShowing: true,
            clickLandsOnNotice: !!hit && notice.contains(hit),
            noticeText: notice.innerText.replace(/\s+/g, " ").trim(),
        };
    });
}

/** Wait until the wrapper for this feature covers its controls with a notice naming `tier`. */
async function expectCoveredBySubscriptionNotice(
    frame: Frame | Page,
    featureName: string,
    tier: string,
    what: string,
): Promise<void> {
    await expect
        .poll(() => getSubscriptionCover(frame, featureName), {
            timeout: 30000,
            message: `${what} should be covered by a notice that names the ${tier} subscription, so that nothing under it can be clicked.`,
        })
        .toEqual({
            noticeShowing: true,
            clickLandsOnNotice: true,
            noticeText: expect.stringContaining(tier),
        });
}

/** The frame among Bloom's that holds a wrapper for this feature. */
async function frameWithOverlayWrapper(
    page: Page,
    featureName: string,
): Promise<Frame> {
    let found: Frame | undefined;
    await expect
        .poll(
            async () => {
                for (const frame of page.frames()) {
                    const count = await frame
                        .locator(overlayWrapperSelector(featureName))
                        .count()
                        .catch(() => 0);
                    if (count > 0) {
                        found = frame;
                        return true;
                    }
                }
                return false;
            },
            {
                timeout: 30000,
                message: `No frame of Bloom's shows the subscription wrapper for "${featureName}".`,
            },
        )
        .toBe(true);
    return found!;
}

test("in a Basic collection, the tools, settings, page templates and publish screens that need a subscription are withheld [Test Case ID 793]", async ({
    page,
    step,
}) => {
    test.setTimeout(600000);

    await step("Make a book with a text page", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        // A5 portrait can be printed full bleed, so only the tier can stop it below.
        await setPageSize(page, "A5Portrait");
        await addPage(page, "Just Text", 1);
        await setContentLanguages(page, ["fr"]);
        const contentPage = (await getContentPages(page))[0];
        await goToPage(page, contentPage.id);
        await typeInGroup(
            page,
            ".bloom-translationGroup",
            "fr",
            "Le chat dort sur le lit.",
        );
    });

    await step(
        "In the Talking Book tool, By Whole Text Box and Import Recording cannot be used",
        async () => {
            const wholeTextBox = await getFeatureStatus(
                page,
                "WholeTextBoxAudio",
            );
            expect(
                wholeTextBox.enabled,
                `Sanity check: whole-text-box recording should be above the Basic tier. Bloom's whole answer: ${JSON.stringify(wholeTextBox)}`,
            ).toBe(false);
            await openToolboxWithTalkingBook(page);
            await openAdvancedSection(page);
            expect(await getRecordingMode(page)).toBe("By Sentence");

            // The radio is left enabled but made inert under a dimmed wrapper, so the question is
            // whether a person's click can choose it.
            const radio = toolboxFrame(page).locator(
                'input[type="radio"][value="TextBox"]',
            );
            // Showing, so that the click below fails only because the radio cannot be operated.
            await expect(
                radio,
                "The By Whole Text Box radio is not showing in the Talking Book tool.",
            ).toBeVisible({ timeout: 30000 });
            // Playwright clicks only where the radio would receive the click, so on an inert radio
            // it gives up; either way, what counts is whether the radio was chosen.
            await radio.click({ timeout: 5000 }).catch(() => undefined);
            await expect
                .poll(() => radio.isChecked(), {
                    timeout: 3000,
                    message:
                        "Clicking By Whole Text Box in a Basic collection chose it.",
                })
                .toBe(false);
            expect(
                await getRecordingMode(page),
                "Clicking By Whole Text Box in a Basic collection changed the recording mode.",
            ).toBe("By Sentence");
            expect(
                await isImportRecordingEnabled(page),
                "Import Recording should be disabled in a Basic collection.",
            ).toBe(false);
        },
    );

    const tools: { id: ToolId; name: string }[] = [
        { id: "motion", name: "Motion" },
        { id: "music", name: "Music" },
        { id: "canvas", name: "Canvas" },
    ];

    await step(
        "Check the Motion, Music and Canvas tools need Pro",
        async () => {
            for (const tool of tools) {
                const status = await getFeatureStatus(page, tool.id);
                expect(
                    { enabled: status.enabled, tier: status.subscriptionTier },
                    `Sanity check: a collection with no subscription should not reach the ${tool.name} tool, which needs Pro. Bloom's whole answer: ${JSON.stringify(status)}`,
                ).toEqual({ enabled: false, tier: "Pro" });
            }
        },
    );

    for (const tool of tools) {
        await step(
            `The ${tool.name} tool shows the subscription badge, and opening it shows it needs Pro and covers its controls`,
            async () => {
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
                await expectCoveredBySubscriptionNotice(
                    frame,
                    tool.id,
                    "Pro",
                    `The ${tool.name} tool`,
                );

                // The badge itself answers a click with the dialog that names the tier.
                await toolHeaderLocator(page, tool.id)
                    .getByTestId("subscription-badge")
                    .click();
                await waitForSubscriptionDialog(
                    page,
                    `Clicking the ${tool.name} tool's badge`,
                );
                await closeSubscriptionDialog(page);
            },
        );
    }

    await step(
        "Team Collections cannot be turned on without a subscription",
        async () => {
            const teamCollection = await getFeatureStatus(
                page,
                "TeamCollection",
            );
            expect(
                teamCollection.enabled,
                `Sanity check: Team Collections should be above the Basic tier. Bloom's whole answer: ${JSON.stringify(teamCollection)}`,
            ).toBe(false);
            await switchTab(page, "collection");
            await openCollectionSettings(page);
            await showCollectionSettingsPage(page, "Experimental");
            expect(
                await getCollectionSettingsCheckbox(page, "Team Collections"),
                "On the Experimental page, the Team Collections box should be unticked and disabled.",
            ).toEqual({ checked: false, enabled: false });
            await cancelCollectionSettings(page);
        },
    );

    await step("Full bleed cannot be turned on in Book Settings", async () => {
        const printShop = await getFeatureStatus(page, "PrintshopReady");
        expect(
            printShop.enabled,
            `Sanity check: full bleed (Print Shop Ready) should be above the Basic tier. Bloom's whole answer: ${JSON.stringify(printShop)}`,
        ).toBe(false);
        await switchTab(page, "edit");
        await openBookSettings(page, "Print Publishing");
        const fullBleed = bookSettingsCheckbox(page, "appearance.fullBleed");
        await expect(
            fullBleed,
            "The Print Publishing page has no full bleed check box.",
        ).toHaveCount(1);
        expect(
            {
                checked: await fullBleed.isChecked(),
                enabled: await fullBleed.isEnabled(),
            },
            "Full bleed should be unticked and disabled in a Basic collection.",
        ).toEqual({ checked: false, enabled: false });
        await cancelBookSettings(page);
    });

    const premiumPages: {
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

    await step(
        "The premium page templates (Comic, Widget, Games) cannot be added",
        async () => {
            const before = (await getContentPages(page)).length;
            await openAddPageDialog(page);
            for (const premium of premiumPages) {
                const status = await getFeatureStatus(page, premium.feature);
                await selectPageInAddPageDialog(
                    page,
                    premium.label,
                    premium.templateBook,
                );
                await expect
                    .poll(() => getAddPageOffer(page), {
                        timeout: 15000,
                        message: `The Add Page dialog should offer no Add Page button for "${premium.label}", only the subscription notice.`,
                    })
                    .toEqual({
                        addButtonOffered: false,
                        requiresSubscriptionNotice: true,
                    });
                await expect
                    .poll(() => getAddPageSubscriptionNoticeText(page), {
                        timeout: 15000,
                        message: `The notice for "${premium.label}" should name the subscription it needs.`,
                    })
                    .toContain(status.subscriptionTier);
            }
            await closeAddPageDialog(page);
            expect(
                (await getContentPages(page)).length,
                "A page was added to the book, although none should have been.",
            ).toBe(before);
        },
    );

    const screens: {
        destination: PublishDestination;
        feature: string;
    }[] = [
        { destination: "ePUB", feature: "ExportEPUB" },
        { destination: "Apps", feature: "AppBuilder" },
        { destination: "Audio or Video", feature: "ExportAudioVideo" },
    ];

    for (const screen of screens) {
        await step(
            `Publishing to ${screen.destination} is not allowed`,
            async () => {
                const status = await getFeatureStatus(page, screen.feature);
                expect(
                    status.enabled,
                    `Sanity check: ${screen.destination} should be above the Basic tier. Bloom's whole answer: ${JSON.stringify(status)}`,
                ).toBe(false);
                await selectPublishDestination(page, screen.destination);
                const frame = await frameWithOverlayWrapper(
                    page,
                    screen.feature,
                );
                await expectCoveredBySubscriptionNotice(
                    frame,
                    screen.feature,
                    status.subscriptionTier,
                    `The ${screen.destination} screen`,
                );
            },
        );
    }

    await switchTab(page, "collection");
});

const FIXTURES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
);

/** The Motion tool's "Enable motion on this page" check box. */
const kMotionCheckbox =
    ".ui-motionBody .enable-checkbox input[type='checkbox']";

/** The check box of the "Motion Book" row among the BloomPUB screen's features. */
function motionBookCheckbox(page: Page) {
    return page
        .locator(".bloom-checkbox")
        .filter({ has: page.getByText("Motion Book", { exact: true }) })
        .locator('input[type="checkbox"]');
}

/** Whether the BloomPUB screen's Motion Book box is ticked, and whether it is disabled. */
async function getMotionBookFeature(
    page: Page,
): Promise<{ checked: boolean; disabled: boolean }> {
    const box = motionBookCheckbox(page);
    await box.waitFor({ state: "attached", timeout: 30000 });
    return {
        checked: await box.isChecked(),
        disabled: await box.isDisabled(),
    };
}

/** The text box of a Basic Text & Image page, not its picture's description. */
const kTextGroup = ".bloom-translationGroup:not(.bloom-imageDescription)";

/** The music file the source book's picture page plays. */
const kMusicFile = "sample.mp3";

/**
 * What the book file in `bookFolder` (a book's own folder, or a staged BloomPUB) holds of the
 * things a Basic derivative must keep or lose. Music counts only where the page names the music
 * file and that file is in the folder's audio folder.
 */
function describeBookFolder(bookFolder: string): {
    motionPages: number;
    musicPages: number;
    speechBubbles: number;
    gamePages: number;
    widgetPages: number;
} {
    const htm = fs
        .readdirSync(bookFolder)
        .find((name) => name.toLowerCase().endsWith(".htm"));
    if (!htm) throw new Error(`There is no .htm in ${bookFolder}.`);
    const html = fs.readFileSync(Path.join(bookFolder, htm), "utf8");
    const count = (re: RegExp) => (html.match(re) ?? []).length;
    const musicPresent = fs.existsSync(
        Path.join(bookFolder, "audio", kMusicFile),
    );
    return {
        motionPages: count(/data-initialrect="[^"]+"/g),
        musicPages: musicPresent
            ? html.split(`data-backgroundaudio="${kMusicFile}"`).length - 1
            : 0,
        // Game pages' draggables have data-bubble too, with the style "none".
        speechBubbles: count(/data-bubble="[^"]*`style`:`speech`/g),
        gamePages: count(/data-tool-id="game"/g),
        widgetPages: count(/class="[^"]*custom-widget-page/g),
    };
}

test("a Basic collection may localize a book made with Pro features: the tools stay covered, but BloomPUB keeps the motion, music, bubble and game, and drops the widget [Test Case ID 793]", async ({
    bloomApp,
    step,
}, testInfo) => {
    // Building the book, two restarts and staging a BloomPUB.
    test.setTimeout(900000);

    const enterprise = await step("Give the collection Enterprise", async () =>
        restartWithCollectionSettings(bloomApp, {
            languages: ["fr", "en"],
            subscriptionCode: kEnterpriseSubscriptionCode,
        }),
    );
    if (!enterprise) throw new Error("Bloom never restarted with Enterprise.");

    const source = await step(
        "With Enterprise, make a book with motion and music on a picture page, a speech bubble, a game page and a widget page",
        async () => {
            const folder = await makeBookFromTemplate(enterprise, "Basic Book");
            await setContentLanguages(enterprise, ["fr"]);

            await addPage(enterprise, "Basic Text & Image");
            const picturePage = (await getContentPages(enterprise))[0];
            await goToPage(enterprise, picturePage.id);

            // The author records this page's text as a whole text box. Below Pro the Talking Book
            // tool keeps a box in that mode only while it has such a recording, so this puts the
            // derivative's box in the one mode where only the tier can withhold Import Recording.
            await typeInGroup(
                enterprise,
                kTextGroup,
                "fr",
                "La maison est grande.",
            );
            await openToolboxWithTalkingBook(enterprise);
            await clickInGroup(enterprise, kTextGroup, "fr");
            await setRecordingMode(enterprise, "By Whole Text Box");
            expect(
                await isImportRecordingEnabled(enterprise),
                "Sanity check: with Enterprise, Import Recording should be offered in whole-text-box mode.",
            ).toBe(true);
            await importNarration(enterprise, folder, kTextGroup, "fr");
            // The tool enables Check only once it knows the box has a recording.
            await expect
                .poll(() => isCheckEnabled(enterprise), {
                    timeout: 30000,
                    message:
                        "The Talking Book tool never enabled Check after the import, so it does not know the box has a recording.",
                })
                .toBe(true);
            expect(
                await getTextBoxRecordingMode(enterprise, kTextGroup, "fr"),
                "Importing a recording did not leave the text box in whole-text-box mode.",
            ).toBe("TextBox");

            await chooseImageFile(
                enterprise,
                Path.join(FIXTURES, "images", "house-landscape.png"),
            );
            await enableToolForBook(enterprise, folder, "motion");
            await goToPage(enterprise, picturePage.id);
            const motionTool = await expandTool(
                enterprise,
                "motion",
                kMotionCheckbox,
            );
            await expect(
                motionTool.locator(kMotionCheckbox),
                "Sanity check: the Motion tool should turn motion on for a page with a picture.",
            ).toBeChecked({ timeout: 30000 });
            await expect(
                editablePageFrame(enterprise).locator(".bloom-canvas").first(),
                "Sanity check: the Motion tool should give the picture a start rectangle.",
            ).toHaveAttribute("data-initialrect", /\S/, { timeout: 30000 });
            await enableToolForBook(enterprise, folder, "music");
            await goToPage(enterprise, picturePage.id);
            await chooseMusicFile(
                enterprise,
                Path.join(FIXTURES, "audio", kMusicFile),
            );

            // A BloomPUB leaves out blank pages, so the bubble needs words.
            await addCanvasPageWithElement(enterprise, "speech");
            await typeInCanvasElement(enterprise, "Bonjour !");

            const beforeGame = (await getContentPages(enterprise)).map(
                (p) => p.id,
            );
            await addPage(enterprise, "Drag Images to Targets");
            const afterGame = await getContentPages(enterprise);
            expect(
                afterGame.length,
                "Sanity check: adding the game page should add one page.",
            ).toBe(beforeGame.length + 1);

            const beforeWidget = afterGame.map((p) => p.id);
            await addPage(enterprise, "Widget Page");
            const widgetPage = (await getContentPages(enterprise)).find(
                (p) => !beforeWidget.includes(p.id),
            );
            if (!widgetPage)
                throw new Error("The widget page was never added.");
            await putWidgetOnPage(
                enterprise,
                widgetPage.id,
                testInfo.outputPath("widgets"),
                "TierWidget",
                "A widget made with Enterprise",
            );

            // Leaving the page writes the book out; the restart below kills Bloom.
            await goToPage(enterprise, picturePage.id);
            await switchTab(enterprise, "collection");
            return folder;
        },
    );
    if (!source) throw new Error("The book was never made.");

    const basic = await step("Drop the collection to Basic", async () =>
        restartWithCollectionSettings(bloomApp, { languages: ["fr", "en"] }),
    );
    if (!basic) throw new Error("Bloom never restarted on Basic.");

    const derivative = await step(
        "Make a derivative of the book, as someone who downloaded it for translation does",
        async () => makeBookFromBookInCollection(basic, source),
    );
    if (!derivative) throw new Error("The derivative was never made.");

    const derivativeTools: { id: ToolId; name: string }[] = [
        { id: "motion", name: "Motion" },
        { id: "music", name: "Music" },
        { id: "canvas", name: "Canvas" },
    ];
    for (const tool of derivativeTools) {
        await step(
            `In the derivative, the ${tool.name} tool is still covered`,
            async () => {
                await setToolTurnedOn(basic, tool.id, true);
                await expandTool(
                    basic,
                    tool.id,
                    overlayWrapperSelector(tool.id),
                );
                await expectCoveredBySubscriptionNotice(
                    toolboxFrame(basic),
                    tool.id,
                    "Pro",
                    `The derivative's ${tool.name} tool`,
                );
            },
        );
    }

    await step(
        "In the derivative, Import Recording is disabled even for the text box recorded as a whole",
        async () => {
            const picturePage = (await getContentPages(basic))[0];
            await goToPage(basic, picturePage.id);
            if ((await getExpandedTool(basic)) !== "talkingBook")
                await toolHeaderLocator(basic, "talkingBook").click();
            await openAdvancedSection(basic);
            await clickInGroup(basic, kTextGroup, "fr");
            await expect
                .poll(() => getRecordingMode(basic), {
                    timeout: 30000,
                    message:
                        "The derivative's text box should still be in whole-text-box mode, as its author left it.",
                })
                .toBe("By Whole Text Box");
            expect(
                await isImportRecordingEnabled(basic),
                "In a Basic collection, Import Recording should be disabled even in whole-text-box mode.",
            ).toBe(false);
        },
    );

    await step(
        "In the derivative, the Game tool is still covered on its game page",
        async () => {
            // The pages keep the source's order: picture, Canvas, game, widget. The Game tool is
            // the tool a game page asks for, so going to the page brings it.
            const gamePage = (await getContentPages(basic))[2];
            await goToPage(basic, gamePage.id);
            await expandTool(basic, "game", overlayWrapperSelector("game"));
            await expectCoveredBySubscriptionNotice(
                toolboxFrame(basic),
                "game",
                "Pro",
                "The derivative's Game tool",
            );
        },
    );

    await step(
        "The derivative may be published: the Publish tab offers its destinations",
        async () => {
            await openPublishTab(basic);
            expect(
                await isPublishingBlockedNoticeShowing(basic),
                `The Publish tab refused the derivative: ${await getPublishingBlockedNoticeText(basic)}`,
            ).toBe(false);
        },
    );

    await step(
        "BloomPUB keeps the motion, music, bubble and game, with Motion Book and Game checked, and drops the widget",
        async () => {
            await openPublishDestination(basic, "BloomPUB");
            await expect
                .poll(() => getMotionBookFeature(basic), {
                    timeout: 30000,
                    message:
                        "On the BloomPUB screen, Motion Book should be checked and enabled for the derivative.",
                })
                .toEqual({ checked: true, disabled: false });
            await expect
                .poll(
                    async () => {
                        const game = await getGameFeature(basic);
                        return {
                            checked: game.checked,
                            disabled: game.disabled,
                        };
                    },
                    {
                        timeout: 30000,
                        message:
                            "On the BloomPUB screen, the Game feature should be checked and enabled for the derivative.",
                    },
                )
                .toEqual({ checked: true, disabled: false });
            // The derivative itself still has all five, so that what the BloomPUB leaves out is
            // what publishing left out.
            expect(
                describeBookFolder(derivative),
                "The derivative should have the source's motion, music, speech bubble, game page and widget page.",
            ).toEqual({
                motionPages: 1,
                musicPages: 1,
                speechBubbles: 1,
                gamePages: 1,
                widgetPages: 1,
            });
            const staged = await stageBloomPub(basic);
            expect(
                describeBookFolder(staged),
                "The derivative's BloomPUB should keep its motion, music, speech bubble and game page, and leave out its widget page.",
            ).toEqual({
                motionPages: 1,
                musicPages: 1,
                speechBubbles: 1,
                gamePages: 1,
                widgetPages: 0,
            });
        },
    );

    await step("The derivative may go to the Web screen", async () => {
        await openPublishToWeb(basic);
        expect(
            await isPublishingBlockedNoticeShowing(basic),
            `The Web screen refused the derivative: ${await getPublishingBlockedNoticeText(basic)}`,
        ).toBe(false);
    });

    await switchTab(basic, "collection");
});
