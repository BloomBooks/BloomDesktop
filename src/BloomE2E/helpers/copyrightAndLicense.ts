// Drive the Copyright and License dialog.
//
// The dialog is reached from more than one place (the Edit tab's copyright button, and the
// "Click to fix" link on the Missing Copyright warning in Publish: Web), and it is a React
// dialog rendered into whichever page opened it, so a test drives it on the page it is already
// holding.

import { expect, type Locator, type Page } from "@playwright/test";

// There is deliberately no direct-API "set the copyright" helper. The obvious endpoint,
// copyrightAndLicense/bookCopyrightAndLicense, is handled on Bloom's UI thread and deadlocks when a
// test posts it (the fetch comes from the WebView2 whose UI thread the handler then blocks), on the
// Edit tab and off it alike. A test sets copyright the way a person does, through the dialog below.

/** The open dialog, whichever page opened it. */
function dialog(page: Page): Locator {
    return page
        .getByRole("dialog")
        .filter({ hasText: "Copyright and License" });
}

/** Wait until the Copyright and License dialog is open and ready to type in. */
export async function waitForCopyrightDialog(page: Page): Promise<void> {
    await dialog(page)
        .getByLabel("Copyright Holder")
        .waitFor({ state: "visible", timeout: 60000 });
}

/**
 * Give the book a copyright holder in the open Copyright and License dialog, and click OK.
 *
 * The year is left as the dialog offers it (this year), because that is what a user accepts. OK
 * stays disabled until both fields are valid, so this waits for it rather than clicking blind.
 * Returns once the dialog has closed; whoever opened it decides what to check next.
 */
export async function setCopyrightHolder(
    page: Page,
    holder: string,
): Promise<void> {
    await waitForCopyrightDialog(page);
    const holderField = dialog(page).getByLabel("Copyright Holder");
    await holderField.click();
    await holderField.fill(holder);
    await expect(holderField).toHaveValue(holder, { timeout: 15000 });

    const ok = dialog(page).getByRole("button", { name: "OK", exact: true });
    await expect(ok).toBeEnabled({ timeout: 15000 });
    await ok.click();
    await expect(dialog(page)).toHaveCount(0, { timeout: 30000 });
}

/** The open Copyright and License dialog, for pictures (saveScreenshotIfAsked). */
export function copyrightAndLicenseDialog(page: Page): Locator {
    return dialog(page);
}

/**
 * In the open Copyright and License dialog of a derivative book, tick or untick "Not a translation
 * or new version" (which makes the book use the original book's copyright and license as its own),
 * and click OK. The dialog offers the check box only for a derivative; asking for it on another
 * book fails here. Returns once the dialog has closed.
 */
export async function setNotATranslation(
    page: Page,
    notATranslation: boolean,
): Promise<void> {
    await waitForCopyrightDialog(page);
    const checkbox = dialog(page).getByRole("checkbox", {
        name: "Not a translation or new version",
    });
    try {
        await checkbox.waitFor({ state: "visible", timeout: 15000 });
    } catch {
        throw new Error(
            'The Copyright and License dialog has no "Not a translation or new version" check box, ' +
                "which it offers only for a derivative book.",
        );
    }
    await checkbox.setChecked(notATranslation);
    await expect(checkbox).toBeChecked({
        checked: notATranslation,
        timeout: 15000,
    });

    const ok = dialog(page).getByRole("button", { name: "OK", exact: true });
    await expect(ok).toBeEnabled({ timeout: 15000 });
    await ok.click();
    await expect(dialog(page)).toHaveCount(0, { timeout: 30000 });
}

/** The "Not a translation or new version" check box of the open dialog (a derivative book's only). */
function notATranslationCheckbox(page: Page): Locator {
    return dialog(page).getByRole("checkbox", {
        name: "Not a translation or new version",
    });
}

/**
 * In the open Copyright and License dialog, tick or untick "Not a translation or new version"
 * and leave the dialog open (setNotATranslation also clicks OK).
 */
export async function tickNotATranslationInOpenDialog(
    page: Page,
    notATranslation: boolean,
): Promise<void> {
    await waitForCopyrightDialog(page);
    const checkbox = notATranslationCheckbox(page);
    await checkbox.setChecked(notATranslation);
    await expect(checkbox).toBeChecked({
        checked: notATranslation,
        timeout: 15000,
    });
}

/** Type a copyright holder into the open dialog, leaving it open. */
export async function typeCopyrightHolderInOpenDialog(
    page: Page,
    holder: string,
): Promise<void> {
    const holderField = dialog(page).getByLabel("Copyright Holder");
    await expect(holderField).toBeEditable({ timeout: 15000 });
    await holderField.fill(holder);
    await expect(holderField).toHaveValue(holder, { timeout: 15000 });
}

/** Click one of the open dialog's two tabs, and wait for it to be the one shown. */
export async function chooseCopyrightDialogTab(
    page: Page,
    tab: "Copyright" | "License",
): Promise<void> {
    const tabLocator = dialog(page).getByRole("tab", {
        name: tab,
        exact: true,
    });
    await expect(tabLocator).toBeEnabled({ timeout: 15000 });
    await tabLocator.click();
    await expect(tabLocator).toHaveAttribute("aria-selected", "true", {
        timeout: 15000,
    });
}

/**
 * What the open dialog's Copyright tab shows now: whether "Not a translation or new version" is
 * ticked, and the Copyright Holder field's value and whether it can be typed in.
 */
export async function readCopyrightTab(page: Page): Promise<{
    notATranslation: boolean;
    holder: string;
    holderEditable: boolean;
}> {
    const holderField = dialog(page).getByLabel("Copyright Holder");
    await holderField.waitFor({ state: "visible", timeout: 15000 });
    return {
        notATranslation: await notATranslationCheckbox(page).isChecked(),
        holder: await holderField.inputValue(),
        holderEditable: await holderField.isEditable(),
    };
}

/** Click OK in the open dialog, and wait for it to close. */
export async function pressCopyrightDialogOk(page: Page): Promise<void> {
    const ok = dialog(page).getByRole("button", { name: "OK", exact: true });
    await expect(ok).toBeEnabled({ timeout: 15000 });
    await ok.click();
    await expect(dialog(page)).toHaveCount(0, { timeout: 30000 });
}
