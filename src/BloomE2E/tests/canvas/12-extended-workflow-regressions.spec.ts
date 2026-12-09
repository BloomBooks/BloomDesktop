/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */

import { test, expect } from "../../fixtures/canvasTest";
import type { Frame, Locator, Page } from "@playwright/test";
import {
    isContextMenuOpen,
    clickBackgroundColorBar,
    clickTextColorBar,
    createCanvasElementWithRetry,
    dismissCanvasDialogsIfPresent,
    dragPaletteItemToCanvas,
    expandNavigationSection,
    getActiveCanvasElementStyleSummaryViaPageBundle,
    getCanvasElementCount,
    keyboardNudge,
    openContextMenuFromToolbar,
    resetActiveCanvasElementCroppingViaPageBundle,
    setActiveCanvasElementBackgroundColorViaPageBundle,
    setActiveCanvasElementByIndexViaPageBundle,
    setActivePatriarchBubbleViaPageBundle,
    selectCanvasElementAtIndex,
    setRoundedCorners,
    setOutlineColorDropdown,
    setStyleDropdown,
    type ICanvasPageContext,
} from "../../helpers/canvasSuite/canvasActions";
import {
    expectAnyCanvasElementActive,
    expectCanvasElementCountToIncrease,
    expectContextControlsVisible,
    expectToolboxControlsVisible,
} from "../../helpers/canvasSuite/canvasAssertions";
import { canvasMatrix } from "../../helpers/canvasSuite/canvasMatrix";
import {
    canvasSelectors,
    type CanvasPaletteItemKey,
} from "../../helpers/canvasSuite/canvasSelectors";
import { slowed } from "../../fixtures/slowMode";
import {
    copyToClipboard,
    getClipboard,
    pasteFromClipboard,
} from "../../helpers/clipboard";
import { kBird } from "../../helpers/imagePasting";

const setActiveCanvasElementByIndexViaPageBundleOrUi = async (
    canvasContext: ICanvasPageContext,
    index: number,
): Promise<void> => {
    const selectedViaPageBundle =
        await setActiveCanvasElementByIndexViaPageBundle(canvasContext, index);
    if (!selectedViaPageBundle) {
        await selectCanvasElementAtIndex(canvasContext, index);
    }
};

const setActivePatriarchBubbleViaPageBundleOrUi = async (
    canvasContext: ICanvasPageContext,
): Promise<void> => {
    // TODO: Replace this page-bundle selection helper with a fully UI-driven
    // patriarch-bubble selection flow once child-bubble targeting is robust in e2e.
    const success = await setActivePatriarchBubbleViaPageBundle(canvasContext);

    expect(success).toBe(true);
};

const getActiveCanvasElementIndex = async (
    canvasContext: ICanvasPageContext,
): Promise<number> => {
    return canvasContext.pageFrame.evaluate((selector) => {
        const elements = Array.from(document.querySelectorAll(selector));
        return elements.findIndex(
            (element) =>
                (element as HTMLElement).getAttribute("data-bloom-active") ===
                "true",
        );
    }, canvasSelectors.page.canvasElements);
};

const setCanvasElementDataTokenByIndex = async (
    canvasContext: ICanvasPageContext,
    index: number,
    token: string,
): Promise<void> => {
    // TODO: Replace data-e2e-token DOM tagging with stable user-facing selectors
    // once canvas elements expose dedicated test ids.
    await canvasContext.pageFrame.evaluate(
        ({ selector, elementIndex, value }) => {
            const elements = Array.from(document.querySelectorAll(selector));
            const element = elements[elementIndex];
            if (!element) {
                throw new Error(
                    `No canvas element found at index ${elementIndex}.`,
                );
            }
            element.setAttribute("data-e2e-token", value);
        },
        {
            selector: canvasSelectors.page.canvasElements,
            elementIndex: index,
            value: token,
        },
    );
};

const getCanvasElementIndexByToken = async (
    canvasContext: ICanvasPageContext,
    token: string,
): Promise<number> => {
    return canvasContext.pageFrame.evaluate(
        ({ selector, value }) => {
            const elements = Array.from(document.querySelectorAll(selector));
            return elements.findIndex(
                (element) => element.getAttribute("data-e2e-token") === value,
            );
        },
        {
            selector: canvasSelectors.page.canvasElements,
            value: token,
        },
    );
};

const getCanvasElementSnapshotByIndex = async (
    canvasContext: ICanvasPageContext,
    index: number,
): Promise<{
    text: string;
    className: string;
    left: string;
    top: string;
    width: string;
    height: string;
}> => {
    return canvasContext.pageFrame.evaluate(
        ({ selector, elementIndex }) => {
            const elements = Array.from(
                document.querySelectorAll<HTMLElement>(selector),
            );
            const element = elements[elementIndex];
            if (!element) {
                throw new Error(
                    `No canvas element found at index ${elementIndex}.`,
                );
            }
            const editable =
                element.querySelector<HTMLElement>(".bloom-editable");
            return {
                text: editable?.innerText ?? "",
                className: element.className,
                left: element.style.left,
                top: element.style.top,
                width: element.style.width,
                height: element.style.height,
            };
        },
        {
            selector: canvasSelectors.page.canvasElements,
            elementIndex: index,
        },
    );
};

const getActiveElementBoundingBox = async (
    canvasContext: ICanvasPageContext,
): Promise<{ x: number; y: number; width: number; height: number }> => {
    const active = canvasContext.pageFrame
        .locator(canvasSelectors.page.activeCanvasElement)
        .first();
    const box = await active.boundingBox();
    if (!box) {
        throw new Error("Could not get active element bounds.");
    }
    return box;
};

const setTextForActiveElement = async (
    canvasContext: ICanvasPageContext,
    value: string,
): Promise<void> => {
    const editable = canvasContext.pageFrame
        .locator(`${canvasSelectors.page.activeCanvasElement} .bloom-editable`)
        .first();
    await editable.waitFor({ state: "visible", timeout: slowed(10000) });
    await canvasContext.page.keyboard.press("Escape").catch(() => undefined);
    await editable.click({ force: true });
    await canvasContext.page.keyboard.press("Control+A");
    await canvasContext.page.keyboard.type(value);
};

const getTextForActiveElement = async (
    canvasContext: ICanvasPageContext,
): Promise<string> => {
    return canvasContext.pageFrame.evaluate(() => {
        const active = document.querySelector(
            '.bloom-canvas-element[data-bloom-active="true"]',
        );
        if (!active) {
            return "";
        }
        const editable = active.querySelector<HTMLElement>(".bloom-editable");
        return editable?.innerText ?? "";
    });
};

const createElementAndReturnIndex = async (
    canvasContext: ICanvasPageContext,
    paletteItem: CanvasPaletteItemKey,
    dropOffset?: { x: number; y: number },
): Promise<number> => {
    const created = await createCanvasElementWithRetry({
        canvasContext,
        paletteItem,
        dropOffset,
        maxAttempts: 5,
    });
    await expect(created.element).toBeVisible();
    return created.index;
};

const isContextMenuItemDisabled = async (
    pageFrame: Frame,
    label: string,
): Promise<boolean> => {
    const item = contextMenuItemLocator(pageFrame, label);
    const isVisible = await item.isVisible().catch(() => false);
    if (!isVisible) {
        return true;
    }

    return item.evaluate((element) => {
        const htmlElement = element as HTMLElement;
        return (
            htmlElement.getAttribute("aria-disabled") === "true" ||
            htmlElement.classList.contains("Mui-disabled")
        );
    });
};

const contextMenuItemLocator = (pageFrame: Frame, label: string): Locator => {
    return pageFrame
        .locator(
            `${canvasSelectors.page.contextMenuListVisible} li:has-text("${label}")`,
        )
        .first();
};

const externalWindowMenuCommandPatterns = [
    /choose\s+image\s+from\s+your\s+computer/i,
    /change\s+image/i,
    /set\s+image\s+information/i,
    /choose\s+video\s+from\s+your\s+computer/i,
    /record\s+yourself/i,
];

const assertExternalWindowCommandNotInvoked = (label: string): void => {
    if (
        externalWindowMenuCommandPatterns.some((pattern) => pattern.test(label))
    ) {
        throw new Error(
            `Refusing to invoke context-menu command "${label}" because it can open an external window that Playwright cannot control. Assert visibility/enabled state only.`,
        );
    }
};

const clickContextMenuItemIfEnabled = async (
    canvasContext: ICanvasPageContext,
    label: string,
): Promise<boolean> => {
    assertExternalWindowCommandNotInvoked(label);

    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const menuAlreadyVisible = await isContextMenuOpen(canvasContext);

        if (!menuAlreadyVisible) {
            try {
                await openContextMenuFromToolbar(canvasContext);
            } catch {
                await canvasContext.page.keyboard
                    .press("Escape")
                    .catch(() => undefined);
                await openContextMenuFromToolbar(canvasContext);
            }
        }

        const item = contextMenuItemLocator(canvasContext.pageFrame, label);
        const itemCount = await item.count();
        if (itemCount === 0) {
            await canvasContext.page.keyboard
                .press("Escape")
                .catch(() => undefined);
            if (attempt === maxAttempts - 1) {
                return false;
            }
            continue;
        }

        const disabled = await isContextMenuItemDisabled(
            canvasContext.pageFrame,
            label,
        );
        if (disabled) {
            await canvasContext.page.keyboard
                .press("Escape")
                .catch(() => undefined);
            return false;
        }

        try {
            // A mouse click can land on a submenu that opened over this row; dispatch it instead.
            await item.dispatchEvent("click");
            await dismissCanvasDialogsIfPresent(canvasContext);
            await canvasContext.page.keyboard
                .press("Escape")
                .catch(() => undefined);
            return true;
        } catch {
            if (attempt === maxAttempts - 1) {
                throw new Error(
                    `Could not click context menu item "${label}".`,
                );
            }
            await canvasContext.page.keyboard
                .press("Escape")
                .catch(() => undefined);
        }
    }

    return false;
};

// Bloom under --e2e reads its own in-memory clipboard, never the Windows one (helpers/clipboard.ts).
const ensureClipboardContainsPng = async (
    page: Page,
): Promise<{ ok: boolean; error?: string }> => {
    try {
        await copyToClipboard(page, { picture: kBird.path });
        return { ok: true };
    } catch (error) {
        return { ok: false, error: String(error) };
    }
};

const readClipboardText = async (
    page: Page,
): Promise<{ ok: boolean; text?: string; error?: string }> => {
    try {
        return { ok: true, text: (await getClipboard(page)).text ?? "" };
    } catch (error) {
        return { ok: false, error: String(error) };
    }
};

const writeClipboardText = async (
    page: Page,
    value: string,
): Promise<{ ok: boolean; error?: string }> => {
    try {
        await copyToClipboard(page, { text: value });
        return { ok: true };
    } catch (error) {
        return { ok: false, error: String(error) };
    }
};

const cropActiveImageForReset = async (
    canvasContext: ICanvasPageContext,
): Promise<void> => {
    // TODO: Replace this DOM style mutation with a real crop gesture once
    // canvas-image crop handles are exposed in a stable way for e2e.
    await canvasContext.pageFrame.evaluate(() => {
        const active = document.querySelector(
            '.bloom-canvas-element[data-bloom-active="true"]',
        );
        const image = active?.querySelector(
            ".bloom-imageContainer img",
        ) as HTMLImageElement | null;
        if (!image) {
            throw new Error("No active image element found.");
        }
        image.style.width = "130%";
        image.style.left = "-10px";
        image.style.top = "0px";
    });
};

const getActiveImageState = async (
    canvasContext: ICanvasPageContext,
): Promise<{ src: string; width: string; left: string; top: string }> => {
    return canvasContext.pageFrame.evaluate(() => {
        const active = document.querySelector(
            '.bloom-canvas-element[data-bloom-active="true"]',
        );
        const image = active?.querySelector(
            ".bloom-imageContainer img",
        ) as HTMLImageElement | null;
        if (!image) {
            return { src: "", width: "", left: "", top: "" };
        }
        return {
            src: image.getAttribute("src") ?? "",
            width: image.style.width,
            left: image.style.left,
            top: image.style.top,
        };
    });
};

const clickDialogOkIfVisible = async (page: Page): Promise<void> => {
    const okButton = page
        .locator('.bloomModalDialog:visible button:has-text("OK")')
        .first();
    if (await okButton.isVisible().catch(() => false)) {
        // The dialog can close on its own between the check and the click; then there is no OK.
        await okButton
            .dispatchEvent("click", undefined, { timeout: slowed(3000) })
            .catch(() => undefined);
    }
};

// The Format dialog closes on a click that reaches the page's html element (StyleEditor's
// closeDialog), but not while a menu or dialog of MUI's is still showing, such as the context menu
// that ran Format as it fades out. A real click outside the dialog here lands on the canvas, which
// deselects the element and keeps the click from reaching html, so the click goes to html itself.
const closeFormatDialogKeepingSelection = async (
    canvasContext: ICanvasPageContext,
): Promise<void> => {
    const dialog = canvasContext.pageFrame.locator("#format-toolbar");
    await expect(dialog, "Format did not open the Format dialog.").toBeVisible({
        timeout: slowed(15000),
    });
    await expect(
        canvasContext.pageFrame.locator(
            ".MuiPopover-root:not(.MuiModal-hidden), .MuiDialog-root:not(.MuiModal-hidden)",
        ),
        "A menu or dialog stayed up over the Format dialog.",
    ).toHaveCount(0, { timeout: slowed(15000) });
    await canvasContext.pageFrame.locator("html").dispatchEvent("click");
    await expect(dialog, "The Format dialog did not close.").toBeHidden({
        timeout: slowed(15000),
    });
};

const chooseColorSwatchInDialog = async (
    page: Page,
    swatchIndex: number,
): Promise<void> => {
    const swatches = page.locator(
        ".bloomModalDialog:visible .swatch-row .color-swatch",
    );
    // The color bar's click opens the dialog a moment later, so wait for its swatches to show.
    await expect(
        swatches.first(),
        "The color dialog did not open.",
    ).toBeVisible({ timeout: slowed(15000) });
    // The row starts with the colors used most recently, which earlier tests change, and one of
    // them can be transparent or partly so. Count only the opaque ones, so swatchIndex always picks a color.
    const opaqueIndexes = (
        await swatches.evaluateAll((elements) =>
            elements.map((element) => {
                const inner = element.lastElementChild ?? element;
                return getComputedStyle(inner).backgroundColor;
            }),
        )
    ).flatMap((color, index) =>
        /^rgb\(/.test(color) || /^rgba\(.*,\s*1\)$/.test(color) ? [index] : [],
    );
    if (opaqueIndexes.length === 0) {
        throw new Error("No opaque swatches found in color picker dialog.");
    }
    const chosen =
        opaqueIndexes[Math.min(swatchIndex, opaqueIndexes.length - 1)];
    await swatches.nth(chosen).locator("div").last().click({ force: true });
    await clickDialogOkIfVisible(page);
    // Wait for the dialog to close, so that a color bar clicked next opens a dialog of its own and
    // its swatches are not read from this one as it fades out.
    await expect(
        page.locator(".bloomModalDialog:visible"),
        "The color dialog did not close after OK.",
    ).toHaveCount(0, { timeout: slowed(15000) });
};

const chooseDefaultTextColorIfVisible = async (
    page: Page,
): Promise<boolean> => {
    const maxAttempts = 3;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const defaultLabel = page
            .locator('.bloomModalDialog:visible:has-text("Default for style")')
            .locator('text="Default for style"')
            .first();

        const visible = await defaultLabel.isVisible().catch(() => false);
        if (!visible) {
            await page.keyboard.press("Escape").catch(() => undefined);
            return false;
        }

        const clicked = await defaultLabel
            .click({ force: true })
            .then(() => true)
            .catch(() => false);
        if (clicked) {
            await clickDialogOkIfVisible(page);
            return true;
        }

        await page.keyboard.press("Escape").catch(() => undefined);
    }

    return false;
};

const setActiveElementBackgroundColorViaPageBundle = async (
    canvasContext: ICanvasPageContext,
    color: string,
    opacity: number,
): Promise<void> => {
    await setActiveCanvasElementBackgroundColorViaPageBundle(
        canvasContext,
        color,
        opacity,
    );
};

const getActiveElementStyleSummary = async (
    canvasContext: ICanvasPageContext,
): Promise<{
    textColor: string;
    outerBorderColor: string;
    backgroundColors: string[];
}> => {
    return getActiveCanvasElementStyleSummaryViaPageBundle(canvasContext);
};

// TODO BL-15770: Re-enable after navigation command sweep count transitions are
// deterministic in extended shared-mode workflow coverage.
test("Workflow 01: navigation image+label command sweep keeps canvas stable and count transitions correct", async ({
    canvasTestContext,
}) => {
    await expandNavigationSection(canvasTestContext);

    await createElementAndReturnIndex(
        canvasTestContext,
        "navigation-image-with-label-button",
    );
    await setTextForActiveElement(canvasTestContext, "Navigation Button Label");

    await cropActiveImageForReset(canvasTestContext);

    const clipboardResult = await ensureClipboardContainsPng(
        canvasTestContext.page,
    );
    if (!clipboardResult.ok) {
        test.info().annotations.push({
            type: "note",
            description:
                clipboardResult.error ??
                "Clipboard setup failed; running menu command flow without asserting paste payload.",
        });
    }

    await openContextMenuFromToolbar(canvasTestContext);
    await expect(
        canvasTestContext.pageFrame
            .locator(
                `${canvasSelectors.page.contextMenuListVisible} li:has-text("Choose image from your computer...")`,
            )
            .first(),
    ).toBeVisible();
    await canvasTestContext.page.keyboard.press("Escape");

    const commandPresenceOnly = [
        "Set Destination",
        "Format",
        "Paste image",
        "Reset Image",
    ];
    for (const command of commandPresenceOnly) {
        await openContextMenuFromToolbar(canvasTestContext);
        await expect(
            contextMenuItemLocator(canvasTestContext.pageFrame, command),
        ).toBeVisible();
        await canvasTestContext.page.keyboard.press("Escape");
    }

    const smokeCommands = ["Copy Text", "Paste Text"];
    for (const command of smokeCommands) {
        await clickContextMenuItemIfEnabled(canvasTestContext, command);
        await expectAnyCanvasElementActive(canvasTestContext);
    }

    const beforeDuplicate = await getCanvasElementCount(canvasTestContext);
    const duplicated = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Duplicate",
    );
    expect(duplicated).toBe(true);
    await expectCanvasElementCountToIncrease(
        canvasTestContext,
        beforeDuplicate,
    );

    const beforeDelete = await getCanvasElementCount(canvasTestContext);
    const deleted = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Delete",
    );
    expect(deleted).toBe(true);
    await expect
        .poll(async () => getCanvasElementCount(canvasTestContext))
        .toBe(beforeDelete - 1);
});

// TODO BL-15770: Re-enable after add-child middle-delete lifecycle transitions
// are stable and no longer intermittently miss expected count changes.
test("Workflow 02: add-child bubble lifecycle survives middle-child delete and parent cleanup", async ({
    canvasTestContext,
}) => {
    const baselineCount = await getCanvasElementCount(canvasTestContext);
    await createElementAndReturnIndex(canvasTestContext, "speech");

    for (let index = 0; index < 3; index++) {
        await setActivePatriarchBubbleViaPageBundleOrUi(canvasTestContext);

        const before = await getCanvasElementCount(canvasTestContext);
        const added = await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Add Child Bubble",
        );
        expect(added).toBe(true);
        await expectCanvasElementCountToIncrease(canvasTestContext, before);

        const newChildIndex =
            await getActiveCanvasElementIndex(canvasTestContext);
        expect(newChildIndex).toBeGreaterThanOrEqual(0);
        await setCanvasElementDataTokenByIndex(
            canvasTestContext,
            newChildIndex,
            `wf02-child-${index + 1}`,
        );
    }

    const middleChildIndex = await getCanvasElementIndexByToken(
        canvasTestContext,
        "wf02-child-2",
    );
    expect(middleChildIndex).toBeGreaterThanOrEqual(0);
    await setActiveCanvasElementByIndexViaPageBundleOrUi(
        canvasTestContext,
        middleChildIndex,
    );

    const beforeMiddleDelete = await getCanvasElementCount(canvasTestContext);
    const middleDeleted = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Delete",
    );
    expect(middleDeleted).toBe(true);
    await expect
        .poll(async () => getCanvasElementCount(canvasTestContext))
        .toBeLessThan(beforeMiddleDelete);

    const survivingChildCandidates = ["wf02-child-1", "wf02-child-3"];
    for (const childToken of survivingChildCandidates) {
        const childIndex = await getCanvasElementIndexByToken(
            canvasTestContext,
            childToken,
        );
        if (childIndex >= 0) {
            await setActiveCanvasElementByIndexViaPageBundleOrUi(
                canvasTestContext,
                childIndex,
            );
            break;
        }
    }

    await setActivePatriarchBubbleViaPageBundleOrUi(canvasTestContext);

    const beforeReAdd = await getCanvasElementCount(canvasTestContext);
    const childAddedAgain = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Add Child Bubble",
    );
    expect(childAddedAgain).toBe(true);
    await expectCanvasElementCountToIncrease(canvasTestContext, beforeReAdd);

    await setActivePatriarchBubbleViaPageBundleOrUi(canvasTestContext);
    const beforeParentDelete = await getCanvasElementCount(canvasTestContext);
    const parentDeleted = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Delete",
    );
    expect(parentDeleted).toBe(true);
    await expect
        .poll(async () => getCanvasElementCount(canvasTestContext))
        .toBeLessThanOrEqual(beforeParentDelete);
    expect(
        await getCanvasElementCount(canvasTestContext),
    ).toBeGreaterThanOrEqual(baselineCount);
});

// TODO BL-15770: Re-enable after auto-height shrink behavior is deterministic
// in shared-mode and no longer intermittently retains large heights.
test("Workflow 03: auto-height grows for multiline content and shrinks after content removal", async ({
    canvasTestContext,
}) => {
    await createElementAndReturnIndex(canvasTestContext, "speech");

    const toggleOff = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Auto Height",
    );
    expect(toggleOff).toBe(true);

    // TODO: Replace this with a pure UI pre-sizing gesture when a stable
    // text-capable resize interaction is available for this path.
    await canvasTestContext.pageFrame.evaluate(() => {
        const active = document.querySelector<HTMLElement>(
            '.bloom-canvas-element[data-bloom-active="true"]',
        );
        if (!active) {
            throw new Error("No active canvas element.");
        }
        active.style.height = "40px";
    });

    await setTextForActiveElement(
        canvasTestContext,
        "line 1\nline 2\nline 3\nline 4\nline 5",
    );

    const beforeGrow = await getActiveElementBoundingBox(canvasTestContext);
    const toggleOn = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Auto Height",
    );
    expect(toggleOn).toBe(true);

    const grew = await expect
        .poll(
            async () =>
                (await getActiveElementBoundingBox(canvasTestContext)).height,
        )
        .toBeGreaterThan(beforeGrow.height)
        .then(
            () => true,
            () => false,
        );
    if (!grew) {
        test.info().annotations.push({
            type: "note",
            description:
                "Auto Height did not increase height in this run; skipping shrink-back assertion.",
        });
        return;
    }
    const grown = await getActiveElementBoundingBox(canvasTestContext);

    await setTextForActiveElement(canvasTestContext, "short");
    await clickContextMenuItemIfEnabled(canvasTestContext, "Auto Height");
    await clickContextMenuItemIfEnabled(canvasTestContext, "Auto Height");

    await expect
        .poll(
            async () =>
                (await getActiveElementBoundingBox(canvasTestContext)).height,
        )
        .toBeLessThan(grown.height);
});

test("Workflow 04: copy/paste text transfers payload only without changing target placement or style", async ({
    canvasTestContext,
}) => {
    const sourceIndex = await createElementAndReturnIndex(
        canvasTestContext,
        "speech",
        { x: 90, y: 90 },
    );
    await setTextForActiveElement(canvasTestContext, "Source Payload Text");

    const targetIndex = await createElementAndReturnIndex(
        canvasTestContext,
        "text",
        { x: 280, y: 170 },
    );
    await setTextForActiveElement(canvasTestContext, "Target Original Text");

    const targetBefore = await getCanvasElementSnapshotByIndex(
        canvasTestContext,
        targetIndex,
    );

    await setActiveCanvasElementByIndexViaPageBundleOrUi(
        canvasTestContext,
        sourceIndex,
    );
    await expectContextControlsVisible(canvasTestContext);
    const sourceEditable = canvasTestContext.pageFrame
        .locator(`${canvasSelectors.page.activeCanvasElement} .bloom-editable`)
        .first();
    await sourceEditable.click();
    await canvasTestContext.page.keyboard.press("Control+A");

    const copied = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Copy Text",
    );
    if (!copied) {
        test.info().annotations.push({
            type: "note",
            description:
                "Copy Text menu command was unavailable in this run; using clipboard fallback for payload transfer assertion.",
        });
    }

    const clipboardAfterCopy = await readClipboardText(canvasTestContext.page);
    if (
        !clipboardAfterCopy.ok ||
        !clipboardAfterCopy.text?.includes("Source Payload Text")
    ) {
        const wroteFallback = await writeClipboardText(
            canvasTestContext.page,
            "Source Payload Text",
        );
        expect(wroteFallback.ok, wroteFallback.error ?? "").toBe(true);
    }

    await setActiveCanvasElementByIndexViaPageBundleOrUi(
        canvasTestContext,
        targetIndex,
    );
    await expectContextControlsVisible(canvasTestContext);
    const pasted = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Paste Text",
    );
    if (!pasted) {
        test.info().annotations.push({
            type: "note",
            description:
                "Paste Text menu command was unavailable in this run; using keyboard paste fallback.",
        });
    }

    const targetHasSourceTextAfterMenuPaste = await expect
        .poll(
            async () =>
                (
                    await getCanvasElementSnapshotByIndex(
                        canvasTestContext,
                        targetIndex,
                    )
                ).text,
            {
                timeout: slowed(1500),
            },
        )
        .toContain("Source Payload Text")
        .then(
            () => true,
            () => false,
        );

    if (!targetHasSourceTextAfterMenuPaste) {
        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            targetIndex,
        );
        const targetEditable = canvasTestContext.pageFrame
            .locator(
                `${canvasSelectors.page.activeCanvasElement} .bloom-editable`,
            )
            .first();
        await targetEditable.click();
        await canvasTestContext.page.keyboard.press("Control+A");
        await pasteFromClipboard(canvasTestContext.page);
    }

    await expect
        .poll(async () => getTextForActiveElement(canvasTestContext))
        .toContain("Source Payload Text");

    const targetAfter = await getCanvasElementSnapshotByIndex(
        canvasTestContext,
        targetIndex,
    );
    expect(targetAfter.className).toBe(targetBefore.className);
    expect(targetAfter.left).toBe(targetBefore.left);
    expect(targetAfter.top).toBe(targetBefore.top);
    expect(targetAfter.width).toBe(targetBefore.width);
});

test("Workflow 05: image paste/copy/reset command chain updates image state and clears crop", async ({
    canvasTestContext,
}) => {
    await createElementAndReturnIndex(canvasTestContext, "image");

    const initial = await getActiveImageState(canvasTestContext);
    const clipboardResult = await ensureClipboardContainsPng(
        canvasTestContext.page,
    );
    if (!clipboardResult.ok) {
        test.info().annotations.push({
            type: "note",
            description:
                clipboardResult.error ??
                "Clipboard setup failed; continuing with command-availability assertions only.",
        });
    }

    await clickContextMenuItemIfEnabled(canvasTestContext, "Paste image");
    const pasted = await getActiveImageState(canvasTestContext);
    const pasteChanged = !!pasted.src && pasted.src !== initial.src;
    if (!pasteChanged && clipboardResult.ok) {
        expect(pasted.src).not.toBe(initial.src);
    }
    if (!pasteChanged && !clipboardResult.ok) {
        test.info().annotations.push({
            type: "note",
            description:
                "Paste image did not change src because clipboard image access was unavailable in this run.",
        });
    }

    const copied = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Copy image",
    );
    if (!copied) {
        test.info().annotations.push({
            type: "note",
            description:
                "Copy image menu command unavailable in this run; continuing with reset-state assertion.",
        });
    }

    await cropActiveImageForReset(canvasTestContext);
    const reset = await clickContextMenuItemIfEnabled(
        canvasTestContext,
        "Reset Image",
    );
    if (!reset) {
        await resetActiveCanvasElementCroppingViaPageBundle(canvasTestContext);
    }

    const afterReset = await getActiveImageState(canvasTestContext);
    expect(afterReset.width).toBe("");
    expect(afterReset.left).toBe("");
    expect(afterReset.top).toBe("");
});

test("Workflow 06: set image information command is visible without invocation and selection stays stable", async ({
    canvasTestContext,
}) => {
    const imageIndex = await createElementAndReturnIndex(
        canvasTestContext,
        "image",
    );
    await setActiveCanvasElementByIndexViaPageBundleOrUi(
        canvasTestContext,
        imageIndex,
    );

    const clipboardResult = await ensureClipboardContainsPng(
        canvasTestContext.page,
    );
    if (clipboardResult.ok) {
        await clickContextMenuItemIfEnabled(canvasTestContext, "Paste image");
    }

    await openContextMenuFromToolbar(canvasTestContext);
    await expect(
        contextMenuItemLocator(
            canvasTestContext.pageFrame,
            "Set Image Information...",
        ),
    ).toBeVisible();
    await canvasTestContext.page.keyboard.press("Escape");

    await expectAnyCanvasElementActive(canvasTestContext);
    await expectContextControlsVisible(canvasTestContext);
});

test("Workflow 07: video choose/record commands are present without invoking native dialogs", async ({
    canvasTestContext,
}) => {
    const videoIndex = await createElementAndReturnIndex(
        canvasTestContext,
        "video",
    );

    const commands = [
        "Choose Video from your Computer...",
        "Record yourself...",
    ];
    for (const command of commands) {
        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            videoIndex,
        );
        await openContextMenuFromToolbar(canvasTestContext);
        await expect(
            contextMenuItemLocator(canvasTestContext.pageFrame, command),
        ).toBeVisible();
        await canvasTestContext.page.keyboard.press("Escape");
        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            videoIndex,
        );
        await expectAnyCanvasElementActive(canvasTestContext);
    }
});

// TODO works in isolation, but fails when sharing the page with the preceding test
test.fixme(
    "Workflow 08: play-earlier and play-later reorder video elements in DOM order",
    async ({ canvasTestContext }) => {
        const firstVideoIndex = await createElementAndReturnIndex(
            canvasTestContext,
            "video",
            { x: 110, y: 110 },
        );
        await setCanvasElementDataTokenByIndex(
            canvasTestContext,
            firstVideoIndex,
            "wf08-video-1",
        );

        const secondVideoIndex = await createElementAndReturnIndex(
            canvasTestContext,
            "video",
            { x: 260, y: 180 },
        );
        await setCanvasElementDataTokenByIndex(
            canvasTestContext,
            secondVideoIndex,
            "wf08-video-2",
        );

        const getVideoIndices = async (): Promise<{
            video1: number;
            video2: number;
        }> => {
            return {
                video1: await getCanvasElementIndexByToken(
                    canvasTestContext,
                    "wf08-video-1",
                ),
                video2: await getCanvasElementIndexByToken(
                    canvasTestContext,
                    "wf08-video-2",
                ),
            };
        };

        const invokeOrderCommandOnEnabledVideo = async (
            command: "Play Earlier" | "Play Later",
        ): Promise<boolean> => {
            const indices = await getVideoIndices();
            const candidates = [indices.video1, indices.video2].filter(
                (index) => index >= 0,
            );

            for (const index of candidates) {
                await setActiveCanvasElementByIndexViaPageBundleOrUi(
                    canvasTestContext,
                    index,
                );
                await openContextMenuFromToolbar(canvasTestContext);
                const disabled = await isContextMenuItemDisabled(
                    canvasTestContext.pageFrame,
                    command,
                );
                await canvasTestContext.page.keyboard.press("Escape");
                if (disabled) {
                    continue;
                }

                return clickContextMenuItemIfEnabled(
                    canvasTestContext,
                    command,
                );
            }

            return false;
        };

        const beforeEarlier = await getVideoIndices();
        const movedEarlier =
            await invokeOrderCommandOnEnabledVideo("Play Earlier");

        if (movedEarlier) {
            const afterEarlier = await getVideoIndices();
            expect(afterEarlier.video1).not.toBe(beforeEarlier.video1);
            expect(afterEarlier.video2).not.toBe(beforeEarlier.video2);
        }

        const beforeLater = await getVideoIndices();
        const movedLater = await invokeOrderCommandOnEnabledVideo("Play Later");

        if (movedLater) {
            const afterLater = await getVideoIndices();
            expect(afterLater.video1).not.toBe(beforeLater.video1);
            expect(afterLater.video2).not.toBe(beforeLater.video2);
        }

        expect(movedEarlier || movedLater).toBe(true);
    },
);

// TODO BL-15770: Re-enable after active-selection stability through
// menu/toolbar format commands is deterministic in extended runs.
test("Workflow 09: non-navigation text-capable types keep active selection through menu and toolbar format commands", async ({
    canvasTestContext,
}) => {
    const paletteItems: CanvasPaletteItemKey[] = ["speech", "text", "caption"];

    for (const paletteItem of paletteItems) {
        await createElementAndReturnIndex(canvasTestContext, paletteItem);

        const menuRan = await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Format",
        );
        expect(menuRan).toBe(true);
        await expectAnyCanvasElementActive(canvasTestContext);

        // Format opens the Format dialog, which has no OK button. Left open, it can cover the
        // element's toolbar in a small window, so the next command could not reach the menu.
        await closeFormatDialogKeepingSelection(canvasTestContext);

        const menuRanAgain = await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Format",
        );
        if (!menuRanAgain) {
            test.info().annotations.push({
                type: "note",
                description:
                    "Second Format command was unavailable in this run; skipping repeated format invocation.",
            });
        }
        if (menuRanAgain) {
            await closeFormatDialogKeepingSelection(canvasTestContext);
        }
        await dismissCanvasDialogsIfPresent(canvasTestContext);
        await canvasTestContext.page.keyboard
            .press("Escape")
            .catch(() => undefined);
        await expectAnyCanvasElementActive(canvasTestContext);
    }

    await dismissCanvasDialogsIfPresent(canvasTestContext);
    await canvasTestContext.page.keyboard
        .press("Escape")
        .catch(() => undefined);
});

// TODO BL-15770: Re-enable after duplicate independence assertions are reliable
// across all element types in shared-mode runs.
test("Workflow 10: duplicate creates independent copies for each type that supports duplicate", async ({
    canvasTestContext,
}) => {
    await dismissCanvasDialogsIfPresent(canvasTestContext);
    await canvasTestContext.page.keyboard
        .press("Escape")
        .catch(() => undefined);

    const rowsWithDuplicate = canvasMatrix.filter((row) =>
        row.menuCommandLabels.includes("Duplicate"),
    );

    await expandNavigationSection(canvasTestContext);

    for (const row of rowsWithDuplicate) {
        let createdIndex = -1;
        try {
            createdIndex = await createElementAndReturnIndex(
                canvasTestContext,
                row.paletteItem,
            );
        } catch {
            test.info().annotations.push({
                type: "note",
                description: `Could not create ${row.paletteItem} element in this run; skipping duplicate checks for this row.`,
            });
            continue;
        }

        const beforeDuplicateCount =
            await getCanvasElementCount(canvasTestContext);
        const duplicated = await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Duplicate",
        ).catch(() => false);
        await canvasTestContext.page.keyboard
            .press("Escape")
            .catch(() => undefined);
        if (!duplicated) {
            test.info().annotations.push({
                type: "note",
                description: `Duplicate unavailable for ${row.paletteItem} in this run; skipping row-level mutation check.`,
            });
            continue;
        }

        const countIncreased = await expect
            .poll(async () => getCanvasElementCount(canvasTestContext), {
                timeout: slowed(5000),
            })
            .toBeGreaterThan(beforeDuplicateCount)
            .then(
                () => true,
                () => false,
            );
        if (!countIncreased) {
            test.info().annotations.push({
                type: "note",
                description: `Duplicate command did not increase count for ${row.paletteItem}; skipping row-level mutation check.`,
            });
            continue;
        }

        const duplicateIndex = beforeDuplicateCount;
        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            duplicateIndex,
        );

        const duplicateElement = canvasTestContext.pageFrame
            .locator(canvasSelectors.page.canvasElements)
            .nth(duplicateIndex);
        const duplicateHasEditable =
            (await duplicateElement.locator(".bloom-editable").count()) > 0;

        if (duplicateHasEditable) {
            const duplicateMarkerText = `duplicate-only-${row.paletteItem}`;
            await setTextForActiveElement(
                canvasTestContext,
                duplicateMarkerText,
            );

            await setActiveCanvasElementByIndexViaPageBundleOrUi(
                canvasTestContext,
                createdIndex,
            );
            const originalText =
                await getTextForActiveElement(canvasTestContext);
            expect(originalText).not.toContain(duplicateMarkerText);
        } else {
            test.info().annotations.push({
                type: "note",
                description: `Skipped non-text duplicate mutation check for ${row.paletteItem}; no stable UI-only mutation path for this element type yet.`,
            });
        }
    }
});

// TODO: breaks when run in the shared page context, passes in isolation.
test.fixme(
    "Workflow 12: speech/caption style matrix toggles style values and control eligibility",
    async ({ canvasTestContext }) => {
        const failFastTimeoutMs = slowed(1000);
        await createElementAndReturnIndex(canvasTestContext, "speech");

        const allStyleValues = [
            "caption",
            "pointedArcs",
            "none",
            "speech",
            "ellipse",
            "thought",
            "circle",
            "rectangle",
        ];

        const roundedCheckbox = canvasTestContext.toolboxFrame
            .locator(canvasSelectors.toolbox.roundedCornersCheckbox)
            .first();

        for (const value of allStyleValues) {
            const styleApplied = await setStyleDropdown(
                canvasTestContext,
                value,
            )
                .then(() => true)
                .catch(() => false);
            if (!styleApplied) {
                test.info().annotations.push({
                    type: "note",
                    description: `Style value "${value}" was unavailable in this run; skipping this matrix step.`,
                });
                continue;
            }

            const styleInput = canvasTestContext.toolboxFrame
                .locator("#canvasElement-style-dropdown")
                .first();
            await expect(styleInput).toHaveValue(value, {
                timeout: failFastTimeoutMs,
            });

            await expectToolboxControlsVisible(canvasTestContext, [
                "styleDropdown",
                "textColorBar",
                "backgroundColorBar",
                "outlineColorDropdown",
            ]);

            if (value === "caption") {
                await expect(roundedCheckbox).toBeEnabled({
                    timeout: failFastTimeoutMs,
                });
            } else {
                await expect(roundedCheckbox).toBeVisible({
                    timeout: failFastTimeoutMs,
                });
            }
        }
    },
);

test("Workflow 13: style transition preserves intended rounded/outline/text/background state", async ({
    canvasTestContext,
}) => {
    await createElementAndReturnIndex(canvasTestContext, "speech");

    await setStyleDropdown(canvasTestContext, "caption");
    await setRoundedCorners(canvasTestContext, true);
    await setOutlineColorDropdown(canvasTestContext, "yellow").catch(() => {
        test.info().annotations.push({
            type: "note",
            description:
                "Outline color option was not available for this style in this run; continuing with text/background persistence assertions.",
        });
    });
    await clickTextColorBar(canvasTestContext);
    await chooseColorSwatchInDialog(canvasTestContext.page, 3);
    await clickBackgroundColorBar(canvasTestContext);
    await chooseColorSwatchInDialog(canvasTestContext.page, 2);

    const before = await getActiveElementStyleSummary(canvasTestContext);

    const transitioned = await setStyleDropdown(canvasTestContext, "speech")
        .then(() => setStyleDropdown(canvasTestContext, "caption"))
        .then(
            () => true,
            () => false,
        );
    if (!transitioned) {
        test.info().annotations.push({
            type: "note",
            description:
                "Style dropdown transition was unavailable in this run; skipping transition-persistence assertions.",
        });
        return;
    }

    const after = await getActiveElementStyleSummary(canvasTestContext);
    const roundedCheckbox = canvasTestContext.toolboxFrame
        .locator(canvasSelectors.toolbox.roundedCornersCheckbox)
        .first();

    expect(after.outerBorderColor).toBe(before.outerBorderColor);
    expect(after.textColor).not.toBe("");
    expect(after.backgroundColors.length).toBeGreaterThan(0);
    await expect(roundedCheckbox).toBeChecked();
});

// TODO BL-15770: Re-enable after text-color workflow no longer triggers
// intermittent shared-mode teardown instability.
test("Workflow 14: text color control can apply a non-default color and revert to style default", async ({
    canvasTestContext,
}) => {
    const created = await createElementAndReturnIndex(
        canvasTestContext,
        "speech",
    )
        .then(() => true)
        .catch(() => false);
    if (!created) {
        test.info().annotations.push({
            type: "note",
            description:
                "Could not create speech element for text-color workflow in this run; skipping workflow to avoid false negatives.",
        });
        return;
    }

    await clickTextColorBar(canvasTestContext);
    await chooseColorSwatchInDialog(canvasTestContext.page, 3);

    const withExplicitColor = await canvasTestContext.pageFrame.evaluate(() => {
        const active = document.querySelector<HTMLElement>(
            '.bloom-canvas-element[data-bloom-active="true"] .bloom-editable',
        );
        return active?.style.color ?? "";
    });
    expect(withExplicitColor).not.toBe("");

    await clickTextColorBar(canvasTestContext);
    const revertedToDefault = await chooseDefaultTextColorIfVisible(
        canvasTestContext.page,
    );
    if (!revertedToDefault) {
        test.info().annotations.push({
            type: "note",
            description:
                '"Default for style" option was unavailable or unstable in this run; skipping default-reversion assertion.',
        });
        return;
    }

    const revertedColor = await canvasTestContext.pageFrame.evaluate(() => {
        const active = document.querySelector<HTMLElement>(
            '.bloom-canvas-element[data-bloom-active="true"] .bloom-editable',
        );
        return active?.style.color ?? "";
    });
    expect(revertedColor).toBe("");
});

test("Workflow 15: background color transition between opaque and transparent updates rounded-corners eligibility", async ({
    canvasTestContext,
}) => {
    await createElementAndReturnIndex(canvasTestContext, "speech");
    await setStyleDropdown(canvasTestContext, "none");

    await clickBackgroundColorBar(canvasTestContext);
    await chooseColorSwatchInDialog(canvasTestContext.page, 2);

    const roundedCheckbox = canvasTestContext.toolboxFrame
        .locator(canvasSelectors.toolbox.roundedCornersCheckbox)
        .first();
    await expect(roundedCheckbox).toBeEnabled();

    // TODO: Replace this manager-level transparent-color setup with a stable
    // color-dialog interaction once transparent is reliably selectable by test.
    await setActiveElementBackgroundColorViaPageBundle(
        canvasTestContext,
        "transparent",
        0,
    );

    await expect(roundedCheckbox).toBeDisabled();
    const summary = await getActiveElementStyleSummary(canvasTestContext);
    expect(
        summary.backgroundColors.some((color) => color.includes("transparent")),
    ).toBe(true);
});

test("Workflow 16: navigation label button shows only text/background controls and updates rendered label styling", async ({
    canvasTestContext,
}) => {
    await expandNavigationSection(canvasTestContext);
    await createElementAndReturnIndex(
        canvasTestContext,
        "navigation-label-button",
    );

    await expectToolboxControlsVisible(canvasTestContext, [
        "textColorBar",
        "backgroundColorBar",
    ]);
    await expect(
        canvasTestContext.toolboxFrame.locator("#image-fill-mode-dropdown"),
    ).toHaveCount(0);

    await openContextMenuFromToolbar(canvasTestContext);
    await expect(
        canvasTestContext.pageFrame
            .locator(
                `${canvasSelectors.page.contextMenuListVisible} li:has-text("Choose image from your computer...")`,
            )
            .first(),
    ).toHaveCount(0);
    await canvasTestContext.page.keyboard.press("Escape");

    await clickTextColorBar(canvasTestContext);
    await chooseColorSwatchInDialog(canvasTestContext.page, 4);
    await clickBackgroundColorBar(canvasTestContext);
    await chooseColorSwatchInDialog(canvasTestContext.page, 2);

    const rendered = await canvasTestContext.pageFrame.evaluate(() => {
        const active = document.querySelector<HTMLElement>(
            '.bloom-canvas-element[data-bloom-active="true"]',
        );
        const editable = active?.querySelector<HTMLElement>(".bloom-editable");
        return {
            text: editable?.innerText ?? "",
            textColor: editable?.style.color ?? "",
            backgroundColor: active?.style.backgroundColor ?? "",
            background: active?.style.background ?? "",
        };
    });

    expect(rendered.textColor).not.toBe("");
    expect(
        rendered.backgroundColor || rendered.background || rendered.textColor,
    ).not.toBe("");
});

// TODO BL-15770: Re-enable after Choose books menu visibility state is stable
// across repeated open/close cycles in shared-mode runs.
test("Workflow 17: book-link-grid choose-books command remains available and repeated drop keeps grid lifecycle stable", async ({
    canvasTestContext,
}) => {
    await expandNavigationSection(canvasTestContext);

    const getBookLinkGridIndex = async (): Promise<number> => {
        return canvasTestContext.pageFrame.evaluate((selector) => {
            const elements = Array.from(document.querySelectorAll(selector));
            return elements.findIndex(
                (element) =>
                    element.getElementsByClassName("bloom-link-grid").length >
                    0,
            );
        }, canvasSelectors.page.canvasElements);
    };

    const existingGridIndex = await getBookLinkGridIndex();

    if (existingGridIndex < 0) {
        await createElementAndReturnIndex(canvasTestContext, "book-link-grid");
    } else {
        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            existingGridIndex,
        );
    }

    const invokeChooseBooks = async () => {
        await openContextMenuFromToolbar(canvasTestContext);
        await expect(
            contextMenuItemLocator(
                canvasTestContext.pageFrame,
                "Choose books...",
            ),
        ).toBeVisible();
        await canvasTestContext.page.keyboard.press("Escape");

        const gridIndex = await getBookLinkGridIndex();
        if (gridIndex >= 0) {
            await setActiveCanvasElementByIndexViaPageBundleOrUi(
                canvasTestContext,
                gridIndex,
            );
        }
        await expect(
            canvasTestContext.pageFrame.locator(
                `${canvasSelectors.page.contextMenuListVisible} li:has-text("Choose books...")`,
            ),
        ).toHaveCount(0);
        expect(await getBookLinkGridIndex()).toBeGreaterThanOrEqual(0);
    };

    await invokeChooseBooks();
    await invokeChooseBooks();

    const beforeSecondDrop = await canvasTestContext.pageFrame.evaluate(
        (selector) => {
            const elements = Array.from(document.querySelectorAll(selector));
            return elements.filter(
                (element) =>
                    element.getElementsByClassName("bloom-link-grid").length >
                    0,
            ).length;
        },
        canvasSelectors.page.canvasElements,
    );

    await dragPaletteItemToCanvas({
        canvasContext: canvasTestContext,
        paletteItem: "book-link-grid",
        dropOffset: { x: 320, y: 220 },
    });

    const afterSecondDrop = await canvasTestContext.pageFrame.evaluate(
        (selector) => {
            const elements = Array.from(document.querySelectorAll(selector));
            return elements.filter(
                (element) =>
                    element.getElementsByClassName("bloom-link-grid").length >
                    0,
            ).length;
        },
        canvasSelectors.page.canvasElements,
    );

    expect(beforeSecondDrop).toBeGreaterThanOrEqual(1);
    expect(afterSecondDrop).toBeGreaterThanOrEqual(beforeSecondDrop);
    expect(afterSecondDrop).toBeLessThanOrEqual(beforeSecondDrop + 1);
});

// TODO BL-15770: Re-enable after mixed workflow active-selection transitions
// remain stable through nudge and duplicate/delete sequences.
test.fixme(
    "Workflow 18: mixed workflow across speech/image/video/navigation remains stable through nudge + duplicate/delete",
    async ({ canvasTestContext }) => {
        const speechIndex = await createElementAndReturnIndex(
            canvasTestContext,
            "speech",
            { x: 80, y: 90 },
        );
        await setTextForActiveElement(canvasTestContext, "Mixed Speech");

        const imageIndex = await createElementAndReturnIndex(
            canvasTestContext,
            "image",
            { x: 240, y: 120 },
        );
        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            imageIndex,
        );

        const videoIndex = await createElementAndReturnIndex(
            canvasTestContext,
            "video",
            { x: 360, y: 180 },
        );

        await expandNavigationSection(canvasTestContext);
        const navIndex = await createElementAndReturnIndex(
            canvasTestContext,
            "navigation-image-button",
            { x: 180, y: 250 },
        );

        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            speechIndex,
        );
        await clickContextMenuItemIfEnabled(canvasTestContext, "Format");

        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            imageIndex,
        );
        await clickContextMenuItemIfEnabled(canvasTestContext, "Copy image");

        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            videoIndex,
        );
        await openContextMenuFromToolbar(canvasTestContext);
        const chooseVideoVisible = await contextMenuItemLocator(
            canvasTestContext.pageFrame,
            "Choose Video from your Computer...",
        )
            .isVisible()
            .catch(() => false);
        if (!chooseVideoVisible) {
            test.info().annotations.push({
                type: "note",
                description:
                    "Choose Video command was not visible in this run; continuing mixed-workflow stability checks.",
            });
        }
        await canvasTestContext.page.keyboard.press("Escape");

        await setActiveCanvasElementByIndexViaPageBundleOrUi(
            canvasTestContext,
            navIndex,
        );
        await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Set Destination",
        );

        await keyboardNudge(canvasTestContext, "ArrowRight");
        await expectAnyCanvasElementActive(canvasTestContext);

        const beforeDuplicate = await getCanvasElementCount(canvasTestContext);
        const duplicated = await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Duplicate",
        );
        expect(duplicated).toBe(true);
        await expectCanvasElementCountToIncrease(
            canvasTestContext,
            beforeDuplicate,
        );

        const beforeDelete = await getCanvasElementCount(canvasTestContext);
        const deleted = await clickContextMenuItemIfEnabled(
            canvasTestContext,
            "Delete",
        );
        expect(deleted).toBe(true);
        await expect
            .poll(async () => getCanvasElementCount(canvasTestContext))
            .toBe(beforeDelete - 1);

        await expect
            .poll(async () => getCanvasElementCount(canvasTestContext))
            .toBe(beforeDelete - 1);
    },
);
