// What a collection's subscription tier lets a book keep, seen from two sides: the Edit tab, where a
// tool above the tier is covered by a notice, and a BloomPUB, where a feature above the tier is
// taken out of the book's HTML or the page holding it is removed.
//
// A tool's notice is drawn by RequiresSubscriptionOverlayWrapper (react_components/
// requiresSubscription.tsx): the wrapper always holds the tool's own controls in one child div,
// and adds a second child div, the notice, only once Bloom has said the tier falls short. The
// wrapper names the feature it guards in data-feature-name, so a tool is found by that and not by
// any of the notice's words, which are localized.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { apiGetJson, getUiString } from "./api";
import { getGameTooltipText, hoverForTooltip } from "./publish";
import { toolboxFrame } from "./toolbox";
import { slowed } from "../fixtures/slowMode";

/** The wrapper RequiresSubscriptionOverlayWrapper draws around one tool's controls. */
function toolSubscriptionWrapper(page: Page, featureName: string): Locator {
    return toolboxFrame(page).locator(
        `[data-testid="requires-subscription-overlay-wrapper"][data-feature-name="${featureName}"]`,
    );
}

/**
 * Whether the tool guarded by `featureName` ("motion", "game", "canvas", "music") is covered by the
 * notice that says the collection's subscription does not include it. The tool must be expanded,
 * since only an expanded tool's controls are drawn.
 */
export async function isToolCoveredBySubscriptionNotice(
    page: Page,
    featureName: string,
): Promise<boolean> {
    const wrapper = toolSubscriptionWrapper(page, featureName);
    await wrapper
        .first()
        .waitFor({ state: "attached", timeout: slowed(30000) })
        .catch(() => {
            throw new Error(
                `The toolbox has no subscription wrapper for "${featureName}"; is that tool expanded?`,
            );
        });
    return (await wrapper.first().locator(":scope > div").count()) === 2;
}

/**
 * Wait until the tool guarded by `featureName` is covered by the subscription notice. The notice
 * appears only once features/status has answered, a moment after the tool is drawn, so one look
 * could be too early. The tool must be expanded.
 */
export async function expectToolCoveredBySubscriptionNotice(
    page: Page,
    featureName: string,
    message: string,
): Promise<void> {
    await expect
        .poll(() => isToolCoveredBySubscriptionNotice(page, featureName), {
            timeout: slowed(30000),
            message,
        })
        .toBe(true);
}

/** The Motion Book row of the BloomPUB screen's Features list, as a person sees it. */
export interface IMotionFeature {
    /** Whether its check box is ticked. */
    checked: boolean;
    /** Whether the check box can be changed. */
    enabled: boolean;
    /**
     * The words of its tooltip. The row starts out unticked and disabled, with the tooltip for a
     * book without motion, until the screen hears whether the book has motion and what the
     * subscription allows; so the tooltip is what tells a loaded row from a loading one.
     */
    tooltip: string;
}

/**
 * The Motion Book row of the Features list on the Publish screen showing. Unlike the Game row, it
 * is a real check box (an ApiCheckbox in PublishFeaturesGroup.tsx), found by its label in Bloom's
 * UI language.
 */
export async function getMotionFeature(page: Page): Promise<IMotionFeature> {
    const label = await getUiString(
        page,
        "PublishTab.Android.MotionBookMode",
        "Motion Book",
    );
    const box = page.getByRole("checkbox", { name: label, exact: true });
    await box.waitFor({ state: "attached", timeout: slowed(30000) });
    const tooltip = await hoverForTooltip(
        page,
        page.getByText(label, { exact: true }),
    );
    return {
        checked: await box.isChecked(),
        enabled: await box.isEnabled(),
        tooltip: (await tooltip.innerText()).trim(),
    };
}

/**
 * What the Motion Book row's tooltip says, in the UI language: that motion can be turned on, or
 * that the feature needs the subscription tier `needsTier`, e.g. { needsTier: "Pro" }.
 */
export async function getMotionTooltipText(
    page: Page,
    tooltip: "possible" | { needsTier: string },
): Promise<string> {
    if (tooltip === "possible")
        return getUiString(
            page,
            "PublishTab.Feature.Motion.Possible",
            "Select this if you want to show motion when the book is read in landscape mode.",
        );
    // The same sentence the Game row uses for a feature above the tier.
    return getGameTooltipText(page, tooltip);
}

/**
 * Wait until the Motion Book row is as expected. The row is filled in from requests the screen
 * makes after it shows (whether the book has motion, what the subscription allows), so reading it
 * once races them.
 */
export async function expectMotionFeature(
    page: Page,
    expected: IMotionFeature,
    message: string,
): Promise<void> {
    await expect
        .poll(() => getMotionFeature(page), { timeout: slowed(30000), message })
        .toEqual(expected);
}

/**
 * Whether the BloomPUB preview offers to turn the device sideways, which is how a person previews a
 * motion book. Bloom's own answer (publish/bloompub/canRotate) settles it, and the screen is then
 * checked to show the two orientation buttons exactly when that answer is yes: the screen starts
 * with no buttons until the answer comes, so the buttons alone could be read too early.
 */
export async function getMotionPreviewOffered(page: Page): Promise<boolean> {
    const canRotate = await apiGetJson<boolean>(
        page,
        "publish/bloompub/canRotate",
    );
    await expect(
        page.locator(".deviceAndControls .orientation-button"),
        `Bloom says the preview ${canRotate ? "can" : "cannot"} rotate, so the BloomPUB screen ` +
            `should show ${canRotate ? "both" : "neither"} of its orientation buttons.`,
    ).toHaveCount(canRotate ? 2 : 0, { timeout: slowed(30000) });
    return canRotate;
}

/** What a book's HTML holds of the features a subscription tier governs. */
export interface IFeatureContent {
    /** The ids of every page, in order. */
    pageIds: string[];
    /** The ids of the pages that have a picture with motion set up (data-initialrect). */
    motionPageIds: string[];
    /** The ids of the pages that start background music (a non-empty data-backgroundaudio). */
    musicPageIds: string[];
    /** The ids of the game pages (the Game tool's own, data-tool-id="game"). */
    gamePageIds: string[];
    /** How many canvas elements (other than a background picture) the book has. */
    canvasElementCount: number;
}

/**
 * Read what the one .htm file in `folder` holds of the subscription-governed features. The folder
 * is a book's own folder, or the folder a BloomPUB was staged in (stageBloomPub), which holds the
 * same files as an unzipped .bloompub. `page` is used only as a DOM parser.
 */
export async function readFeatureContent(
    page: Page,
    folder: string,
): Promise<IFeatureContent> {
    const htmFiles = fs
        .readdirSync(folder)
        .filter((name) => name.toLowerCase().endsWith(".htm"));
    if (htmFiles.length !== 1)
        throw new Error(
            `Expected one .htm file in ${folder}, found: ${htmFiles.join(", ") || "(none)"}.`,
        );
    const html = fs.readFileSync(Path.join(folder, htmFiles[0]), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        const pages = Array.from(dom.querySelectorAll(".bloom-page[id]"));
        return {
            pageIds: pages.map((p) => p.id),
            motionPageIds: pages
                .filter((p) =>
                    p.querySelector(".bloom-canvas[data-initialrect]"),
                )
                .map((p) => p.id),
            musicPageIds: pages
                .filter(
                    (p) =>
                        (p.getAttribute("data-backgroundaudio") ?? "").length >
                            0 &&
                        p.getAttribute("data-backgroundaudio") !== "none",
                )
                .map((p) => p.id),
            gamePageIds: pages
                .filter((p) => p.getAttribute("data-tool-id") === "game")
                .map((p) => p.id),
            canvasElementCount: dom.querySelectorAll(
                ".bloom-canvas-element:not(.bloom-backgroundImage)",
            ).length,
        };
    }, html);
}

/** The wrapper that lays a subscription notice over a tool or screen whose feature is withheld. */
export function overlayWrapperSelector(featureName: string): string {
    return `[data-testid="requires-subscription-overlay-wrapper"][data-feature-name="${featureName}"]`;
}

/** How RequiresSubscriptionOverlayWrapper treats what it wraps, seen as a person would. */
export interface ISubscriptionCover {
    /** Whether the wrapper has laid a notice over what it wraps. */
    noticeShowing: boolean;
    /** Whether a click on what the wrapper wraps lands on the notice. */
    clickLandsOnNotice: boolean;
    /** Whether a click on what the wrapper wraps lands on the controls themselves. */
    clickLandsOnControls: boolean;
    /** What the notice says; empty when there is none. */
    noticeText: string;
}

/**
 * How RequiresSubscriptionOverlayWrapper treats what it wraps for this feature, in this frame.
 * The wrapper's first child holds the controls; when the tier lacks the feature it adds a second
 * child, the notice, laid over the first. The click test asks the browser which element is at a
 * point inside the controls, which is where a person's click would go.
 */
export async function getSubscriptionCover(
    frame: Frame | Page,
    featureName: string,
): Promise<ISubscriptionCover> {
    const wrapper = frame.locator(overlayWrapperSelector(featureName)).first();
    await wrapper.waitFor({ state: "visible", timeout: slowed(30000) });
    return wrapper.evaluate((w) => {
        const content = w.children[0] as HTMLElement | undefined;
        const notice = w.children[1] as HTMLElement | undefined;
        if (!content)
            return {
                noticeShowing: false,
                clickLandsOnNotice: false,
                clickLandsOnControls: false,
                noticeText: "",
            };
        const r = content.getBoundingClientRect();
        const hit = document.elementFromPoint(
            r.left + r.width / 2,
            r.top + Math.min(r.height / 2, 60),
        );
        return {
            noticeShowing: !!notice,
            clickLandsOnNotice: !!hit && !!notice && notice.contains(hit),
            clickLandsOnControls: !!hit && content.contains(hit),
            noticeText: notice
                ? notice.innerText.replace(/\s+/g, " ").trim()
                : "",
        };
    });
}

/** Wait until the wrapper for this feature covers its controls with a notice naming `tier`. */
export async function expectCoveredBySubscriptionNotice(
    frame: Frame | Page,
    featureName: string,
    tier: string,
    what: string,
): Promise<void> {
    await expect
        .poll(() => getSubscriptionCover(frame, featureName), {
            timeout: slowed(30000),
            message: `${what} should be covered by a notice that names the ${tier} subscription, so that nothing under it can be clicked.`,
        })
        .toEqual({
            noticeShowing: true,
            clickLandsOnNotice: true,
            clickLandsOnControls: false,
            noticeText: expect.stringContaining(tier),
        });
}

/**
 * Check that the wrapper for this feature leaves its controls open: no notice over them, and a
 * click on them reaches them. Until its own features/status request answers, the wrapper looks
 * the same as when the feature is enabled, so this first waits for the wrapper to say it has the
 * answer (data-feature-status). A caller should also have asked Bloom that the feature is enabled
 * (getFeatureStatus), so that a failure says whether the tier or the wrapper is at fault.
 */
export async function expectNotCoveredBySubscriptionNotice(
    frame: Frame | Page,
    featureName: string,
    what: string,
): Promise<void> {
    await expect(
        frame.locator(overlayWrapperSelector(featureName)).first(),
        `${what} never heard from Bloom that its feature is enabled.`,
    ).toHaveAttribute("data-feature-status", "enabled", {
        timeout: slowed(30000),
    });
    expect(
        await getSubscriptionCover(frame, featureName),
        `${what} should have no subscription notice over it, and a click on it should reach its controls.`,
    ).toEqual({
        noticeShowing: false,
        clickLandsOnNotice: false,
        clickLandsOnControls: true,
        noticeText: "",
    });
}

/** The frame among Bloom's that holds a subscription wrapper for this feature. */
export async function frameWithOverlayWrapper(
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
                timeout: slowed(30000),
                message: `No frame of Bloom's shows the subscription wrapper for "${featureName}".`,
            },
        )
        .toBe(true);
    return found!;
}

/**
 * Check that `read` gives `expected` now and on each of six more looks over the next three
 * seconds. For a state that is also the state a control starts in before Bloom has answered, and
 * that gives no other sign of the answer, one look could be too early.
 */
export async function expectToStay<T>(
    read: () => Promise<T>,
    expected: T,
    message: string,
): Promise<void> {
    expect((await read()) as unknown, message).toEqual(expected);
    for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect((await read()) as unknown, message).toEqual(expected);
    }
}
