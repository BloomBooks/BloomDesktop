// Print waits for the preview to load its PDF (BL-17450). Print calls the print() of the iframe
// that shows the PDF. A print() while that iframe is still loading the PDF opens no print dialog,
// and the preview then stays blank ("0 of 0" pages), so a person who clicks Print as soon as it
// turns on gets nothing. So Print stays disabled until the preview has loaded the PDF.

import type { Page, Request } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { holdNextRequest, type IHeldRequest } from "../helpers/heldRequest";
import {
    cancelPrintDialog,
    clickPrint,
    type PdfMode,
} from "../helpers/pdfPrint";
import { selectPublishDestination } from "../helpers/publish";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "pdf-print-waits-for-preview", languages: ["en"] },
});

const printButton = (page: Page) =>
    page.getByRole("button", { name: "Print..." });

/**
 * Choose a booklet mode while holding the preview's request for the PDF, and return once the
 * preview has asked for it: Bloom has made the PDF and sent its path, and the preview has not
 * loaded it yet.
 */
async function chooseModeWithPdfHeld(
    page: Page,
    mode: PdfMode,
): Promise<{ held: IHeldRequest; request: Request }> {
    const held = await holdNextRequest(page, "**/*.pdf");
    const [request] = await Promise.all([
        page.waitForRequest("**/*.pdf", { timeout: slowed(120000) }),
        page.getByText(mode, { exact: true }).click(),
    ]);
    return { held, request };
}

/**
 * The preview asks for the PDF in the same render that gives it the PDF's path, so a Print that
 * went by the path alone would be on by now. Check that it is not, then let the PDF through and
 * check that Print turns on and opens the print dialog.
 */
async function expectPrintToWaitFor(
    page: Page,
    bloomPid: number,
    held: IHeldRequest,
): Promise<void> {
    await expect(
        printButton(page),
        "Print turned on while the preview was still loading the PDF.",
    ).toBeDisabled();
    await held.release();
    await expect(
        printButton(page),
        "Print never turned on after the preview loaded the PDF.",
    ).toBeEnabled({ timeout: slowed(30000) });
    await clickPrint(page, bloomPid);
    await cancelPrintDialog(bloomPid);
}

test("Print stays disabled until the preview has loaded the PDF, also when a cancel brings back an earlier PDF's path", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    await selectPublishDestination(page, "PDF & Print");
    await printButton(page).waitFor({
        state: "visible",
        timeout: slowed(30000),
    });

    const first = await chooseModeWithPdfHeld(page, "Simple");
    await expectPrintToWaitFor(page, bloomApp.bloomPid, first.held);

    // Bloom never gives two PDFs in a row the same path, but a cancelled PDF takes a path too, so
    // the PDF after it can get the path of the one before it.
    await page.getByText("Booklet Cover", { exact: true }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(
        printButton(page),
        "Print stayed on after the PDF was cancelled.",
    ).toBeDisabled({ timeout: slowed(30000) });

    const third = await chooseModeWithPdfHeld(page, "Booklet Insides");
    expect(
        third.request.url(),
        "The PDF after the cancelled one did not get the first PDF's path, so this test checks nothing.",
    ).toBe(first.request.url());
    await expectPrintToWaitFor(page, bloomApp.bloomPid, third.held);
});
