// Page comes from the same re-export as test/expect, so that we resolve Playwright out of
// the component-tester's own node_modules (see playwrightTest.ts).
import { expect, test, type Page } from "../../component-tester/playwrightTest";
import { prepareGetResponse } from "../../component-tester/apiInterceptors";
import { gotoDevServer } from "../../component-tester/gotoDevServer";
import type { FeatureStatus } from "../../featureStatus";

// Tests of the toolbox sidebar UI (ToolboxRoot.tsx) and the state store the rest of the
// toolbox drives it through (toolboxState.ts). ToolboxRootTestHarness.tsx stands in for
// toolbox.ts: it registers a few tools and populates the toolbox through the real store.
// See that file for which tools it offers and which one it restores as expanded.

const harnessUrl = "/?component=ToolboxRootTestHarness";

// The header of one tool. AccordionSummary is the clickable header, and it is what
// carries aria-expanded.
const getToolHeader = (page: Page, label: string) =>
    page.locator(".MuiAccordionSummary-root", { hasText: label });

// The labels of all the tool headers, in the order the toolbox shows them.
const getToolHeaderTexts = async (page: Page): Promise<string[]> => {
    return await page
        .locator(".MuiAccordionSummary-content .MuiTypography-root")
        .allTextContents();
};

// The icon of one tool's header. ToolboxRoot puts the tool's canonical id on it and
// shows the tool's iconPath() as its background image.
const getToolHeaderIcon = (page: Page, toolId: string) =>
    page.locator(`.MuiAccordionSummary-root span[data-toolid="${toolId}"]`);

// The subscription badges in the tool headers. (The "More..." tool has badges of its
// own beside its checkboxes, so these assertions must not look at the whole page.)
const getHeaderSubscriptionBadges = (page: Page) =>
    page.locator(
        '.MuiAccordionSummary-root img[src*="bloom-enterprise-badge.svg"]',
    );

// Goes to the harness and waits until the toolbox has finished populating itself.
const gotoHarness = async (page: Page): Promise<void> => {
    await gotoDevServer(page, harnessUrl);

    await expect(page.getByText("Loading component…")).toHaveCount(0, {
        timeout: 15000,
    });
    await expect(getToolHeader(page, "More...")).toBeVisible({
        timeout: 10000,
    });
};

// Does what toolbox.ts does when the user turns a tool on: tells the toolbox to offer a
// tool for it, and expands it.
const addToolAndExpandIt = async (
    page: Page,
    toolId: string,
): Promise<void> => {
    await page.evaluate((idOfToolToAdd) => {
        // The harness publishes these store mutators for us; see
        // ToolboxRootTestHarness.tsx.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const store = (window as any).toolboxStoreForTests;
        store.offerTool(idOfToolToAdd);
        store.setExpandedTool(idOfToolToAdd);
    }, toolId);
};

test.describe("ToolboxRoot", () => {
    test("clicking a tool header expands that tool", async ({ page }) => {
        await gotoHarness(page);

        const impairmentVisualizer = getToolHeader(
            page,
            "Impairment Visualizer",
        );
        const more = getToolHeader(page, "More...");

        await impairmentVisualizer.click();
        await expect(impairmentVisualizer).toHaveAttribute(
            "aria-expanded",
            "true",
        );

        await more.click();
        await expect(more).toHaveAttribute("aria-expanded", "true");
        await expect(impairmentVisualizer).toHaveAttribute(
            "aria-expanded",
            "false",
        );
    });

    test("expands the tool the book was last using, not just the first one", async ({
        page,
    }) => {
        await gotoHarness(page);

        // The harness restores Motion as the expanded tool, and Impairment Visualizer sorts
        // ahead of it, so this only passes if the store's expanded tool was honored.
        await expect(getToolHeader(page, "Motion Tool")).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        await expect(
            getToolHeader(page, "Impairment Visualizer"),
        ).toHaveAttribute("aria-expanded", "false");
    });

    test("a tool added later gets its own row and can be expanded", async ({
        page,
    }) => {
        await gotoHarness(page);

        await expect(getToolHeader(page, "Canvas Tool")).toHaveCount(0);

        await addToolAndExpandIt(page, "canvas");

        const canvas = getToolHeader(page, "Canvas Tool");
        await expect(canvas).toBeVisible({ timeout: 10000 });
        await expect(canvas).toHaveAttribute("aria-expanded", "true");
    });

    test("tools are alphabetical with More last", async ({ page }) => {
        await gotoHarness(page);

        expect(await getToolHeaderTexts(page)).toEqual([
            "Impairment Visualizer",
            "Motion Tool",
            "More...",
        ]);
    });

    test("tools stay alphabetical with More last after a tool is added", async ({
        page,
    }) => {
        await gotoHarness(page);

        await addToolAndExpandIt(page, "canvas");
        await expect(getToolHeader(page, "Canvas Tool")).toBeVisible({
            timeout: 10000,
        });

        expect(await getToolHeaderTexts(page)).toEqual([
            "Canvas Tool",
            "Impairment Visualizer",
            "Motion Tool",
            "More...",
        ]);
    });

    test("header labels are the ones derived from the tool ids", async ({
        page,
    }) => {
        await gotoHarness(page);

        // "Impairment Visualizer" (rather than "Impairment Visualizer Tool") is the one
        // exception to the "<Tool Name> Tool" convention; see toolIds.getToolLabelInfo.
        // The Settings tool is labelled "More...".
        expect(await getToolHeaderTexts(page)).toEqual([
            "Impairment Visualizer",
            "Motion Tool",
            "More...",
        ]);
    });

    test("headers show each tool's icon", async ({ page }) => {
        await gotoHarness(page);

        // Which icon a header shows is asserted through data-icon-src, the value the
        // component exposes for the purpose. AGENTS.md says not to read computed styles
        // to decide UI state, so this does not also assert the background-image the
        // component builds from that same value, one line away from it.
        await expect(
            getToolHeaderIcon(page, "impairmentVisualizer"),
        ).toHaveAttribute("data-icon-src", /blind-eye-white\.svg/);
        await expect(getToolHeaderIcon(page, "motion")).toHaveAttribute(
            "data-icon-src",
            /motion\.svg/,
        );
    });

    test("headers show a subscription badge only where the tool needs one, and no expand chevrons", async ({
        page,
    }) => {
        await gotoHarness(page);

        // Motion requires a subscription; Impairment Visualizer and "More..." do not.
        await expect(getHeaderSubscriptionBadges(page)).toHaveCount(1);
        await expect(
            getToolHeader(page, "Motion Tool").locator(
                'img[src*="bloom-enterprise-badge.svg"]',
            ),
        ).toHaveCount(1);

        // Adding Canvas, which also requires a subscription, adds a second badge.
        await addToolAndExpandIt(page, "canvas");
        await expect(getToolHeader(page, "Canvas Tool")).toBeVisible({
            timeout: 10000,
        });
        await expect(getHeaderSubscriptionBadges(page)).toHaveCount(2);

        // ToolboxRoot deliberately gives its AccordionSummaries no expandIcon.
        await expect(
            page.locator(".MuiAccordionSummary-expandIconWrapper"),
        ).toHaveCount(0);
    });

    // Canvas, Motion and Music are the tools that need a subscription, so each of their
    // headers carries a badge; Talking Book and Impairment Visualizer do not. Every enabled
    // tool's header carries an icon. Which image each icon shows is a static lookup table
    // and is not asserted.
    test("header shows icons and subscription badges", async ({ page }) => {
        await gotoHarness(page);

        // The harness starts with Impairment Visualizer, Motion and "More..."; offer the
        // other tools this test is about, the way ticking their checkboxes would.
        await page.evaluate(() => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const store = (window as any).toolboxStoreForTests;
            store.offerTool("canvas");
            store.offerTool("music");
            store.offerTool("talkingBook");
        });
        await expect(getToolHeader(page, "Canvas Tool")).toBeVisible({
            timeout: 10000,
        });

        // Six headers: the five tools plus the "More..." (settings) header. The component
        // exposes each header's icon path as data-icon-src; "More..." has no icon of its own.
        const icons = page.getByTestId("toolbox-header-icon");
        await expect(icons).toHaveCount(6);
        const icon = (toolId: string) =>
            icons.and(page.locator(`[data-toolid='${toolId}']`));
        for (const toolId of [
            "canvas",
            "motion",
            "music",
            "talkingBook",
            "impairmentVisualizer",
        ]) {
            await expect(icon(toolId)).toHaveCount(1);
            await expect(icon(toolId)).toHaveAttribute(
                "data-icon-src",
                /svg|png/,
            );
        }
        await expect(icon("settings")).toHaveCount(1);
        await expect(icon("settings")).not.toHaveAttribute("data-icon-src");

        // Scoped to the headers: the "More..." panel lists the tools with their own
        // badges, which are not what this test is about.
        const headerBadges = (toolId: string) =>
            page
                .locator(".MuiAccordionSummary-root", {
                    has: icon(toolId),
                })
                .getByTestId("subscription-badge");
        for (const toolId of ["canvas", "motion", "music"]) {
            await expect(headerBadges(toolId)).toHaveCount(1);
        }
        for (const toolId of [
            "talkingBook",
            "impairmentVisualizer",
            "settings",
        ]) {
            await expect(headerBadges(toolId)).toHaveCount(0);
        }
    });
});

// A tool's Help link must take a click even while the tool itself can't be used, so that a
// person can read what the tool does before subscribing, or find out why the tool is greyed
// out (BL-17220). A tool is unavailable when its feature needs a higher subscription, which
// puts an overlay over its panel. The Motion Tool is also greyed out on a page with no picture
// to animate, and the harness has no page at all, so its panel is always greyed out here.
test.describe("a tool's Help link while the tool is unavailable", () => {
    // The expanded panel of one tool.
    const toolPanel = (page: Page, toolId: string) =>
        page.locator(".MuiAccordionDetails-root", {
            has: page.locator(`[data-toolid="${toolId}"]`),
        });

    // Answers features/status for every feature, saying whether the subscription allows it.
    const answerFeatureStatus = (page: Page, enabled: boolean): void => {
        prepareGetResponse<FeatureStatus>(page, /\/features\/status\?/, {
            localizedFeature: "Some Tool",
            localizedTier: "Pro",
            subscriptionTier: "Pro",
            enabled,
            visible: true,
        });
    };

    // Presses a tool's Help link with the mouse, and checks that Bloom was asked for the tool's
    // help topic. The click refuses, until its timeout, while an overlay would take the press
    // or the link ignores pointer events.
    const expectHelpLinkToOpenTopic = async (
        page: Page,
        toolId: string,
        topic: string,
    ): Promise<void> => {
        const helpRequest = page.waitForRequest(/\/api\/help\?/);
        await toolPanel(page, toolId)
            .getByRole("link", { name: "Help" })
            .click({ timeout: 5000 });
        expect(decodeURIComponent((await helpRequest).url())).toContain(
            `topic=${topic}`,
        );
    };

    const cases = [
        {
            name: "the Canvas Tool, under a subscription overlay",
            toolId: "canvas",
            subscribed: false,
            topic: "Tasks/Edit_tasks/Canvas_Tool/Canvas_Tool_overview.htm",
        },
        {
            name: "the Motion Tool, greyed out and under a subscription overlay",
            toolId: "motion",
            subscribed: false,
            topic: "Tasks/Edit_tasks/Motion_Tool/Motion_Tool_overview.htm",
        },
        {
            name: "the Motion Tool, greyed out for want of a picture",
            toolId: "motion",
            subscribed: true,
            topic: "Tasks/Edit_tasks/Motion_Tool/Motion_Tool_overview.htm",
        },
    ];
    for (const c of cases) {
        test(`opens its topic from ${c.name}`, async ({ page }) => {
            answerFeatureStatus(page, c.subscribed);
            await gotoHarness(page);
            // The harness starts with the Motion Tool expanded.
            if (c.toolId !== "motion") await addToolAndExpandIt(page, c.toolId);

            const panel = toolPanel(page, c.toolId);
            await expect(
                panel.getByTestId("requires-subscription-overlay-wrapper"),
                "test setup: the overlay is up exactly when the subscription doesn't allow the tool",
            ).toHaveAttribute(
                "data-feature-status",
                c.subscribed ? "enabled" : "disabled",
            );
            if (c.toolId === "motion") {
                await expect(
                    panel.locator(".ui-motionBody"),
                    "test setup: with no picture to animate, the Motion Tool is greyed out",
                ).toHaveClass(/\bdisabled\b/);
            }

            await expectHelpLinkToOpenTopic(page, c.toolId, c.topic);
        });
    }
});
