// Print waits for the preview to load its PDF (BL-17450). Print calls the print() of the iframe
// that shows the PDF. A print() while that iframe is still loading the PDF opens no print dialog,
// and the preview then stays blank ("0 of 0" pages), so a person who clicks Print as soon as it
// turns on gets nothing. So Print stays disabled until the preview has loaded the PDF.

import type { Route } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { cancelPrintDialog, clickPrint } from "../helpers/pdfPrint";
import { selectPublishDestination } from "../helpers/publish";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "pdf-print-waits-for-preview", languages: ["en"] },
});

test("Print stays disabled until the preview has loaded the PDF", async ({
    page,
    bloomApp,
}) => {
    test.setTimeout(slowed(180000));
    await makeBookFromTemplate(page, "Basic Book");
    await selectPublishDestination(page, "PDF & Print");
    const printButton = page.getByRole("button", { name: "Print..." });
    await printButton.waitFor({ state: "visible", timeout: slowed(30000) });

    // Hold the preview's request for the PDF, so that Bloom has made the PDF and sent its path
    // while the preview has not loaded it yet.
    let heldRoute: Route | undefined;
    await page.context().route("**/*.pdf", (route) => {
        heldRoute = route;
    });
    await page.getByText("Simple", { exact: true }).click();
    await expect
        .poll(() => heldRoute !== undefined, {
            timeout: slowed(120000),
            message:
                "Bloom never finished the Simple PDF, or the preview never asked for it.",
        })
        .toBe(true);

    // The preview asks for the PDF only once Bloom has sent its path, which is when Print used to
    // turn on. Give the screen time to turn it on, if it were going to.
    await page.waitForTimeout(1000);
    await expect(
        printButton,
        "Print turned on while the preview was still loading the PDF.",
    ).toBeDisabled();

    await heldRoute!.continue();
    await expect(
        printButton,
        "Print never turned on after the preview loaded the PDF.",
    ).toBeEnabled({ timeout: slowed(30000) });

    await clickPrint(page, bloomApp.bloomPid);
    await cancelPrintDialog(bloomApp.bloomPid);
});
