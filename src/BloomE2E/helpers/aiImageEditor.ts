// Driving the AI image editor ("Edit with AI..." on a picture), which Bloom shows in an iframe
// over the whole window. The editor is another repository's app (bloom-ai-image-tools), so what
// it offers a test is that repository's contract: its test ids where it has them, and otherwise
// the shape of its Material UI markup. See "AI-image-editor selectors are an untested cross-repo
// contract" in AUTOMATION-DEBT.md.

import {
    expect,
    type FrameLocator,
    type Locator,
    type Page,
} from "@playwright/test";
import { apiPost, getUiString } from "./api";
import { editablePageFrame } from "./bookMaking";
import {
    clickCanvasElementMenuItem,
    getCanvasElementMenuItems,
} from "./canvasElements";
import { realRightClick } from "./realClick";
import { slowed } from "../fixtures/slowMode";

/** The localization id, and so the test id, of the picture menu's "Edit with AI..." command. */
export const kEditWithAiCommand = "EditTab.Image.EditWithAI";

/**
 * The name the editor gives the model that runs in the browser without AI or OpenRouter. Bloom
 * has the editor offer it only on a developer or alpha build (AiImageEditorApi.HandleLaunch), and
 * the suite always runs one: a Bloom.dll under output/Debug or output/Release is a developer build.
 */
const kLocalDummyModelName = "Local Dummy (No AI)";

/** The editor's app, inside the overlay Bloom puts over the window. */
export function aiImageEditorFrame(page: Page): FrameLocator {
    return page.frameLocator("#ai-image-editor-overlay iframe");
}

/**
 * Right-click the first picture of the page being edited and choose "Edit with AI..." from the
 * menu that comes up, the way a person does. Returns once the editor is showing the book's
 * pictures, which it does only after Bloom has handed it the book (its init message). Before
 * that, Bloom may bring every page of the book up to date behind its "Update Book" progress
 * dialog, which takes minutes on a long book that has not been brought up to date yet
 * (BL-16852); `waitForPicturesMs` is how long the caller allows for all of that.
 */
export async function openAiImageEditorFromPicture(
    page: Page,
    waitForPicturesMs = slowed(60000),
): Promise<void> {
    await realRightClick(
        editablePageFrame(page).locator(".bloom-imageContainer img").first(),
    );
    // The menu leaves "Edit with AI..." out until Bloom has answered whether the AI Image Editing
    // feature is on, and it asks only once the menu's page has loaded, so a menu opened soon
    // after a new book shows can lack the command for a moment.
    await expect
        .poll(
            async () =>
                (await getCanvasElementMenuItems(page)).find(
                    (item) => item.id === kEditWithAiCommand,
                )?.enabled,
            {
                timeout: slowed(30000),
                message: `The picture's menu has no enabled "Edit with AI..." command (${kEditWithAiCommand}).`,
            },
        )
        .toBe(true);
    await clickCanvasElementMenuItem(page, kEditWithAiCommand);
    await aiImageEditorFrame(page)
        .getByTestId("thumbnail-strip-bookImages")
        .waitFor({ state: "visible", timeout: waitForPicturesMs });
}

/**
 * Make every later launch of the editor in this page start as it does for a user who has not
 * connected Bloom to OpenRouter, whatever key the Windows user running the test has stored.
 * Bloom hands the editor the stored key in its launch reply, and that store belongs to the Windows
 * user, not to the test's collection or settings folder, so without this the editor would start
 * connected on a developer's machine and unconnected on the nightly runner.
 */
export async function launchAiImageEditorWithoutOpenRouterKey(
    page: Page,
): Promise<void> {
    await page.route("**/api/aiImageEditor/launch", async (route) => {
        const response = await route.fetch();
        const launchData = await response.json();
        await route.fulfill({
            response,
            json: { ...launchData, apiKey: null },
        });
    });
}

/**
 * Close the welcome that offers to connect the editor to OpenRouter, the way a person who only
 * wants to look around does, and wait until it has gone. The editor puts it up once its state has
 * loaded, which can be after its book pictures show. The welcome has no test id, so its button is
 * found by its label in Bloom's UI language.
 */
export async function declineOpenRouterWelcome(page: Page): Promise<void> {
    const label = await getUiString(
        page,
        "AiImageEditor.Welcome.JustLookAround",
        "I just want to look around",
    );
    const button = aiImageEditorFrame(page).getByRole("button", {
        name: label,
    });
    await expect(
        button,
        "The AI image editor did not offer to connect to OpenRouter, though it had no key.",
    ).toBeVisible({ timeout: slowed(30000) });
    await button.click();
    await expect(button).toBeHidden({ timeout: slowed(30000) });
}

/**
 * Press the button of the welcome that leads to the settings, where a person chooses what makes the
 * images, and wait until the settings show.
 */
export async function openSettingsFromAiImageEditorWelcome(
    page: Page,
): Promise<void> {
    const label = await getUiString(
        page,
        "AiImageEditor.Welcome.Connect",
        "Connect to AI Image Generators",
    );
    // The page behind the welcome has a button of the same name.
    await aiImageEditorFrame(page)
        .getByRole("dialog")
        .getByRole("button", { name: label })
        .click({ timeout: slowed(30000) });
    await expect(aiImagePlanCard(page, "openrouter")).toBeVisible({
        timeout: slowed(30000),
    });
}

/** Open the settings of the editor with the button at its top, when something is connected already. */
export async function openAiImageEditorSettings(page: Page): Promise<void> {
    await aiImageEditorFrame(page)
        .getByRole("button", { name: /^Settings •/ })
        .click({ timeout: slowed(30000) });
    await expect(aiImagePlanCard(page, "openrouter")).toBeVisible({
        timeout: slowed(30000),
    });
}

/**
 * The card in the settings for one way to make images. Its data-state says how a plan stands, such as
 * "signed-out" or "ready". There are cards only when Bloom offers plans.
 */
export function aiImagePlanCard(
    page: Page,
    connection: "chatgpt" | "google" | "openrouter",
): Locator {
    return aiImageEditorFrame(page).getByTestId(`plan-card-${connection}`);
}

/** Close the settings of the editor, and wait until they have gone. */
export async function closeAiImageEditorSettings(page: Page): Promise<void> {
    await aiImageEditorFrame(page)
        .getByRole("button", { name: "Close settings dialog" })
        .click();
    await expect(aiImagePlanCard(page, "openrouter")).toBeHidden({
        timeout: slowed(30000),
    });
}

/**
 * The dialog the editor puts up as it opens in "look-around" mode, which says that nothing can be
 * made or changed here.
 */
export function lookAroundNotice(page: Page): Locator {
    return aiImageEditorFrame(page).getByTestId("playground-notice-dialog");
}

/** Close the look-around notice with its own button, and wait until it has gone. */
export async function dismissLookAroundNotice(page: Page): Promise<void> {
    await aiImageEditorFrame(page)
        .getByTestId("playground-notice-dismiss")
        .click();
    await expect(lookAroundNotice(page)).toBeHidden({ timeout: slowed(30000) });
}

/**
 * Open every group of tools in the editor's tool column, so that every tool's card is showing,
 * and return the ids of the tools (their data-tool-id), in the order they show.
 *
 * The groups ("Enhance", "Games" and so on) have no test id, and their names are localized, so a
 * group's button is told apart by its shape: a button whose own label is a caption. Each opens
 * its group and leaves the others as they are, so every click must add at least one card. That
 * shows each button found opened a group; a caller that must know no group was missed checks the
 * ids returned for a tool of each group it expects.
 */
export async function showAllAiImageTools(page: Page): Promise<string[]> {
    const editor = aiImageEditorFrame(page);
    const groupButtons = editor.locator(
        "button:has(> span.MuiTypography-caption)",
    );
    const groupCount = await groupButtons.count();
    expect(
        groupCount,
        "The editor's tool column shows no groups of tools to open.",
    ).toBeGreaterThan(0);
    const toolCards = editor.locator("[data-tool-id]");
    for (let i = 0; i < groupCount; i++) {
        const cardsBefore = await toolCards.count();
        await groupButtons.nth(i).click();
        await expect
            .poll(() => toolCards.count(), {
                timeout: slowed(30000),
                message: `Group ${i + 1} of the editor's tools showed no tools when opened.`,
            })
            .toBeGreaterThan(cardsBefore);
    }
    return toolCards.evaluateAll((cards) =>
        cards.map((card) => card.getAttribute("data-tool-id") ?? ""),
    );
}

/**
 * Select one tool's card, the way a person does, and return the button that runs the tool (the
 * one labelled "Go"). A card shows that button only while it is the selected one.
 */
export async function selectAiImageTool(
    page: Page,
    toolId: string,
): Promise<Locator> {
    const card = aiImageEditorFrame(page).locator(`[data-tool-id="${toolId}"]`);
    // The card's heading is the button that selects it; it is the card's first full-size button.
    await card.locator("button:not(.MuiIconButton-root)").first().click();
    // The run button is the card's only full-width contained button; while a run is under way the
    // same button becomes an outlined "Click to Cancel".
    const runButton = card.locator(
        "button.MuiButton-fullWidth.MuiButton-contained",
    );
    await runButton.waitFor({ state: "visible", timeout: slowed(30000) });
    return runButton;
}

/**
 * Choose the editor's Local Dummy model for one tool, from the tool's model picker, the way a
 * person does, and wait until the picker says it is the tool's model. The dummy makes its result
 * in the browser: the picture it was given, darkened, with a "DUMMY EDIT (no AI)" banner along its
 * bottom.
 */
export async function chooseLocalDummyModel(
    page: Page,
    toolId: string,
): Promise<void> {
    const editor = aiImageEditorFrame(page);
    const picker = editor.getByTestId(`tool-model-picker-${toolId}`);
    await picker.click();
    const dummy = editor.getByRole("menuitem").filter({
        hasText: kLocalDummyModelName,
    });
    await expect(
        dummy,
        `The ${toolId} tool's model picker does not offer the ${kLocalDummyModelName} model.`,
    ).toBeVisible({ timeout: slowed(30000) });
    await dummy.click();
    await expect(
        picker,
        `The ${toolId} tool's model picker did not take the ${kLocalDummyModelName} model.`,
    ).toHaveAttribute("aria-label", `Model: ${kLocalDummyModelName}`, {
        timeout: slowed(30000),
    });
}

/** Type the instructions for the selected tool, in its prompt box. */
export async function typeAiImagePrompt(
    page: Page,
    prompt: string,
): Promise<void> {
    await aiImageEditorFrame(page).getByTestId("input-prompt").fill(prompt);
}

/** The editor's Result pane, which shows what the last run made. */
export function aiImageResultPanel(page: Page): Locator {
    return aiImageEditorFrame(page).getByTestId("result-panel");
}

/**
 * The book's pictures as the editor's Book Images strip lists them, by the id the editor knows
 * each one by ("<page id>:<ordinal>", which Bloom gives it), in the strip's order.
 */
export async function getAiImageBookImageIds(page: Page): Promise<string[]> {
    const prefix = "book-image-current-slot-";
    const slots = aiImageEditorFrame(page).locator(
        `[data-testid^="${prefix}"]`,
    );
    const testIds = await slots.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("data-testid") ?? ""),
    );
    return testIds
        .map((testId) => testId.substring(prefix.length))
        .filter((id) => id !== "new");
}

/**
 * The Replacement slot under one of the book's pictures in the Book Images strip: what Replace
 * will put in that picture's place.
 */
export function aiImageReplacementSlot(page: Page, imageId: string): Locator {
    return aiImageEditorFrame(page).getByTestId(
        `book-image-outgoing-slot-${imageId}`,
    );
}

/**
 * Drag the picture in the Result pane onto the Replacement slot of one of the book's pictures,
 * with the mouse, the way a person does, and wait until the slot shows it. The editor drags with
 * dnd-kit, which follows the pointer, so the drag moves in steps.
 */
export async function dragAiImageResultOntoReplacement(
    page: Page,
    imageId: string,
): Promise<void> {
    const from = aiImageResultPanel(page).locator("img").first();
    const to = aiImageReplacementSlot(page, imageId);
    await to.scrollIntoViewIfNeeded();
    const fromBox = await from.boundingBox();
    const toBox = await to.boundingBox();
    if (!fromBox || !toBox)
        throw new Error(
            `The Result pane's picture or the Replacement slot of ${imageId} has no box to drag between.`,
        );
    await page.mouse.move(
        fromBox.x + fromBox.width / 2,
        fromBox.y + fromBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
        toBox.x + toBox.width / 2,
        toBox.y + toBox.height / 2,
        { steps: 12 },
    );
    await page.mouse.up();
    await expect(
        to.locator("img").first(),
        `The Replacement slot of ${imageId} did not take the dragged result.`,
    ).toBeVisible({ timeout: slowed(30000) });
}

/**
 * Tick one of the book's pictures in the Book Images strip, which adds it to the pictures that
 * the next run of the selected tool works on, one result each.
 */
export async function tickAiImageBookImage(
    page: Page,
    imageId: string,
): Promise<void> {
    const tick = aiImageEditorFrame(page).getByTestId(`batch-tick-${imageId}`);
    await tick.click();
    await expect(tick, `The tick on ${imageId} did not take.`).toBeChecked({
        timeout: slowed(30000),
    });
}

/**
 * Close the editor with one of its buttons that hand results to Bloom ("Use this Image" or
 * "Replace"), and wait until Bloom has taken its overlay down.
 */
export async function commitAiImageEditor(
    page: Page,
    button: "Use this Image" | "Replace",
): Promise<void> {
    const testId =
        button === "Use this Image"
            ? "bloom-host-commit-current-result"
            : "bloom-host-commit-book-images";
    const commit = aiImageEditorFrame(page).getByTestId(testId);
    await expect(
        commit,
        `The AI image editor offers no "${button}" button.`,
    ).toBeVisible({ timeout: slowed(60000) });
    await commit.click();
    await expect(
        page.locator("#ai-image-editor-overlay"),
        `Bloom did not close the AI image editor after "${button}".`,
    ).toHaveCount(0, { timeout: slowed(60000) });
}

/**
 * Whether a picture shown in the editor carries the Local Dummy model's banner: a dark band
 * across the bottom eighth or so of the picture, with white lettering in it. Reads the picture's
 * own pixels, not how it is drawn on screen. Returns what it measured, so that a failure says how
 * far the picture was from a banner.
 */
export async function readDummyBanner(
    image: Locator,
): Promise<{ darkShare: number; whiteShare: number; width: number }> {
    return image.evaluate(async (element) => {
        const img = element as HTMLImageElement;
        if (!img.complete) await img.decode();
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d")!;
        context.drawImage(img, 0, 0);
        // The dummy's banner is max(48, 12% of the height) tall; the bottom 5% is inside it
        // either way, and so is its middle line, where the lettering is.
        const bandTop = Math.floor(height * 0.95);
        let dark = 0;
        let white = 0;
        let count = 0;
        const data = context.getImageData(
            0,
            bandTop,
            width,
            height - bandTop,
        ).data;
        for (let i = 0; i < data.length; i += 4) {
            count++;
            const [r, g, b, a] = [
                data[i],
                data[i + 1],
                data[i + 2],
                data[i + 3],
            ];
            // Opaque as well as dark: a transparent pixel reads as black, and a picture with a
            // transparent bottom edge (the suite's bird) would pass for a banner. The banner
            // is about 88% opaque even over a transparent picture.
            if (a > 150 && r < 70 && g < 80 && b < 80) dark++;
        }
        const bannerHeight = Math.max(48, Math.round(height * 0.12));
        const textRow = context.getImageData(
            0,
            Math.round(height - bannerHeight / 2),
            width,
            1,
        ).data;
        for (let i = 0; i < textRow.length; i += 4)
            if (
                textRow[i + 3] > 200 &&
                textRow[i] > 200 &&
                textRow[i + 1] > 200 &&
                textRow[i + 2] > 200
            )
                white++;
        return { darkShare: dark / count, whiteShare: white / width, width };
    });
}

/** How Bloom answered aiImageEditor/launch. */
export interface IAiImageEditorLaunch {
    status: number;
    /** Where the editor app is served, relative to Bloom's own origin. */
    editorUrl?: string;
    /** The token that every later call of the editor to Bloom's file endpoint presents. */
    sessionToken?: string;
    /** The whole reply, so that a failure can say what Bloom sent. */
    body: string;
}

/**
 * Ask Bloom to open an AI image editor session for the selected book, as the overlay does first
 * when a person chooses "Edit with AI...". Throws when Bloom refuses, with its status and message:
 * the refusal worth knowing is 503 "The AI Image Editor is not included in this build of Bloom",
 * which means the build did not stage the editor app into browser/aiImageEditor. Each call ends
 * the previous session, as reopening the editor does.
 */
export async function launchAiImageEditorSession(
    page: Page,
): Promise<IAiImageEditorLaunch> {
    const reply = await apiPost(page, "aiImageEditor/launch");
    const launchData = JSON.parse(reply.body) as {
        editorUrl?: string;
        sessionToken?: string;
    };
    return {
        status: reply.status,
        editorUrl: launchData.editorUrl,
        sessionToken: launchData.sessionToken,
        body: reply.body,
    };
}

/**
 * Load the editor app at `editorUrl` in an iframe, as the overlay does (aiImageEditorOverlay.ts
 * adds ?mode=bloom-iframe), and wait for the app's own "ready" message on the
 * "bloom-ai-image-tools" channel. The app posts it only once its HTML and scripts have loaded and
 * its host component has mounted, so it shows that the app booted, where an iframe that loaded a
 * 404 page would stay silent. Returns rather than throws, so that the caller's assertion says why
 * it gave up. The iframe is off-screen and is removed again either way.
 *
 * This stops short of the overlay: it answers no "ready" with "init", so the editor shows no book.
 * Opening the editor the way a person does is openAiImageEditorFromPicture.
 */
export async function bootAiImageEditorInIframe(
    page: Page,
    editorUrl: string,
    timeoutMs = slowed(30000),
): Promise<{ booted: boolean; detail: string }> {
    return page.evaluate(
        async (args: { editorUrl: string; timeoutMs: number }) => {
            const iframeUrl = new URL(args.editorUrl, window.location.href);
            iframeUrl.searchParams.set("mode", "bloom-iframe");
            return new Promise<{ booted: boolean; detail: string }>(
                (resolve) => {
                    const iframe = document.createElement("iframe");
                    iframe.style.cssText =
                        "position:fixed;left:-99999px;top:0;width:1024px;height:768px;border:0;";
                    let settled = false;
                    const finish = (booted: boolean, detail: string) => {
                        if (settled) return;
                        settled = true;
                        window.removeEventListener("message", onMessage);
                        clearTimeout(timer);
                        iframe.remove();
                        resolve({ booted, detail });
                    };
                    const onMessage = (event: MessageEvent) => {
                        if (event.source !== iframe.contentWindow) return;
                        const data = event.data as {
                            channel?: string;
                            type?: string;
                        };
                        if (
                            data?.channel === "bloom-ai-image-tools" &&
                            data?.type === "ready"
                        )
                            finish(true, "the editor posted its ready message");
                    };
                    const timer = setTimeout(
                        () =>
                            finish(
                                false,
                                `The editor app at ${iframeUrl.pathname} posted no ready message within ` +
                                    `${args.timeoutMs} ms, so it did not boot.`,
                            ),
                        args.timeoutMs,
                    );
                    window.addEventListener("message", onMessage);
                    iframe.src = iframeUrl.toString();
                    document.body.appendChild(iframe);
                },
            );
        },
        { editorUrl, timeoutMs },
    );
}

/**
 * Close the editor with the X that Bloom draws over it, and wait until it has gone. It is the only
 * way out while the editor makes an image, because its own Cancel button cannot be pressed then.
 */
export async function closeAiImageEditorWithX(page: Page): Promise<void> {
    await page.locator("#ai-image-editor-overlay > button").click();
    await expect(page.locator("#ai-image-editor-overlay")).toHaveCount(0, {
        timeout: slowed(30000),
    });
}

/** Close the editor with its own Cancel button, and wait until Bloom has taken its overlay down. */
export async function cancelAiImageEditor(page: Page): Promise<void> {
    await aiImageEditorFrame(page).getByTestId("bloom-host-cancel").click();
    await expect(page.locator("#ai-image-editor-overlay")).toHaveCount(0, {
        timeout: slowed(30000),
    });
}
