// The Choose Link Target dialog, where a person says where a link goes: a web address typed or
// pasted into its address box, a book of the collection, or a page of one. Bloom opens it from the
// selection toolbar's hyperlink button (setUpHyperlinkOnSelection in helpers/selectionToolbar.ts)
// and from a navigation button's Set Destination command (setCanvasElementDestination in
// helpers/canvasElements.ts).
//
// The dialog is React (react_components/LinkTargetChooser). Bloom shows it from the workspace root,
// so its backdrop covers the page list too, which puts its controls on `page`, not in the frame of
// the page being edited.

import { expect, type Locator, type Page } from "@playwright/test";
import { copyToClipboard } from "./clipboard";
import { slowed } from "../fixtures/slowMode";

/** Where a link made in the dialog goes. */
export type LinkTarget =
    /** A web address, typed into the dialog's address box. */
    | { typeUrl: string }
    /** A web address, copied from another program and pasted with the dialog's Paste button. */
    | { pasteUrl: string }
    /** A book of the collection, by its id; the link opens the book at its cover. */
    | { bookId: string }
    /** A page of the book being edited, by its id, chosen in the dialog's list of its pages. */
    | { pageIdInThisBook: string };

/** The dialog, while it is showing. Its address box is what tells it from Bloom's other dialogs. */
export function linkTargetDialog(page: Page): Locator {
    return page.locator('[role="dialog"]:has([data-testid="url-input"])');
}

/**
 * In the Choose Link Target dialog, which must be opening or open, choose `target` the way a
 * person does, then press OK and wait until the dialog has closed. Returns the address the dialog
 * showed in its address box when OK was pressed, which is the link Bloom then makes.
 */
export async function chooseLinkTarget(
    page: Page,
    target: LinkTarget,
): Promise<string> {
    const dialog = linkTargetDialog(page);
    await expect(
        dialog,
        "The Choose Link Target dialog did not open.",
    ).toBeVisible({ timeout: slowed(30000) });
    const addressBox = dialog.locator('[data-testid="url-input"] input');

    if ("typeUrl" in target) {
        await addressBox.fill(target.typeUrl);
        await expect(addressBox).toHaveValue(target.typeUrl);
    } else if ("pasteUrl" in target) {
        // Under --e2e, Bloom's clipboard is its own, so this copy leaves the Windows clipboard alone.
        await copyToClipboard(page, { text: target.pasteUrl });
        await dialog.locator('[data-testid="paste-button"]').click();
        await expect(
            addressBox,
            "The dialog's Paste button did not put the copied address in its address box.",
        ).toHaveValue(target.pasteUrl, { timeout: slowed(15000) });
    } else if ("bookId" in target) {
        const book = dialog.locator(
            `.link-target-book[data-book-id="${target.bookId}"]`,
        );
        await book.locator(".MuiCard-root").first().click();
        await expect(
            book,
            `Clicking the book ${target.bookId} in the dialog's list of books did not select it.`,
        ).toHaveAttribute("data-selected", "true", { timeout: slowed(15000) });
        await expect(addressBox).toHaveValue(`/book/${target.bookId}`, {
            timeout: slowed(15000),
        });
    } else {
        // The dialog opens with the book being edited chosen, and lists its pages.
        const pageInList = dialog.locator(
            `[data-testid="page-${target.pageIdInThisBook}"]`,
        );
        await pageInList.click({ timeout: slowed(30000) });
        await expect(
            addressBox,
            `Clicking the page ${target.pageIdInThisBook} in the dialog's list of pages did not make the link go to it.`,
        ).toHaveValue(`#${target.pageIdInThisBook}`, {
            timeout: slowed(15000),
        });
    }

    const address = await addressBox.inputValue();
    const ok = dialog.locator('[data-testid="Common.OK"]');
    await expect(ok, "The dialog's OK button is not enabled.").toBeEnabled({
        timeout: slowed(15000),
    });
    await ok.click();
    await expect(
        dialog,
        "The Choose Link Target dialog did not close when OK was pressed.",
    ).toHaveCount(0, { timeout: slowed(30000) });
    return address;
}
