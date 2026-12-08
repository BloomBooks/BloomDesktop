// Save PDF... on the PDF & Print screen, with and without a CMYK colour profile chosen.
// Automates "CMYK PDF Output" (Test Case ID 155) in the Notion test inventory.
//
// Bloom's PDF maker puts a book's pictures into the PDF in RGB. With the screen's CMYK box left at
// None, Save PDF... copies that file. With a CMYK profile chosen (U.S. Web Coated (SWOP) v2 is the
// one Bloom ships), Save PDF... runs it through Ghostscript, which converts every colour to CMYK, as
// a print shop wants it. If Ghostscript is missing or fails, Bloom quietly saves the RGB file
// instead (ProcessPdfWithGhostscript.ProcessPdfFile), so only the saved file can tell which
// happened.
//
// The manual case opens each saved file in an online PDF inspector to see its colour spaces. This
// reads the colour space of each picture from the saved files themselves.
//
// The first save of a CMYK PDF asks the person to accept Adobe's licence for its colour profiles,
// in a WinForms dialog with a browser in it. A test must not open that dialog (AUTOMATION-DEBT.md,
// "WinForms surfaces are invisible to CDP"), so the test records the licence as accepted in
// Bloom's user settings, as Bloom does once a person accepts it, while Bloom is stopped.
//
// Save PDF... opens Windows' Save As dialog, which takes the foreground, so the test runs only
// where Bloom may take the foreground: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
//
// CMYK is the subscription feature "PrintshopReady", so the collection has an Enterprise subscription.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { apiGet } from "../helpers/api";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile, readImageFileSize } from "../helpers/images";
import {
    answerSaveAsDialog,
    getForegroundWindow,
} from "../helpers/nativeDialogs";
import {
    getPdfImageColors,
    type PdfColorModel,
} from "../helpers/pdfColorSpaces";
import { choosePdfMode } from "../helpers/pdfPrint";
import { selectPublishDestination } from "../helpers/publish";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { putSavedUserSetting } from "../helpers/userSettings";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "cmyk-pdf-output",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

// A coloured picture shipped with the suite.
const kPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);

/** The colour profile that Bloom ships, as the CMYK box names it and as Bloom's API names it. */
const kSwop = { label: "U.S. Web Coated (SWOP) v2", value: "USWebCoatedSWOP" };

/** The CMYK box of the PDF & Print screen, which chooses the colour profile. */
function cmykBox(page: Page) {
    return page
        .getByText("CMYK", { exact: true })
        .locator("xpath=ancestor::div[.//*[@role='combobox']][1]")
        .getByRole("combobox");
}

/**
 * Press Save PDF... on the PDF & Print screen, answer the Save As dialog with `filePath`, and wait
 * until Bloom has written the file.
 */
async function savePdf(page: Page, bloomPid: number, filePath: string) {
    const save = page.getByTestId("PublishTab.SaveButton");
    await expect(save, "Save PDF... should be enabled.").toBeEnabled({
        timeout: slowed(180000),
    });
    const foregroundBefore = await getForegroundWindow();
    const answered = page.waitForResponse(
        (response) =>
            response.request().method() === "POST" &&
            new URL(response.url()).pathname.endsWith("/publish/pdf/save"),
        { timeout: slowed(300000) },
    );
    await save.click();
    await answerSaveAsDialog(
        bloomPid,
        filePath,
        slowed(60000),
        foregroundBefore,
    );
    expect(
        (await answered).ok(),
        "Bloom should have finished saving the PDF.",
    ).toBe(true);
    await expect
        .poll(
            () => (fs.existsSync(filePath) ? fs.statSync(filePath).size : 0),
            {
                timeout: slowed(120000),
                message: `Bloom should have saved the PDF to ${filePath}`,
            },
        )
        .toBeGreaterThan(0);
}

/**
 * Check that every picture of the PDF at `filePath` is stored in `model`, and that the picture the
 * test put in the book is among them (found by its size in pixels, which the PDF keeps), so that
 * the check covers the book's own picture and not only the images Bloom adds, such as a branding
 * logo.
 */
function expectPicturesIn(filePath: string, model: PdfColorModel) {
    const images = getPdfImageColors(filePath);
    const size = readImageFileSize(kPicture);
    expect(
        images.some(
            (image) =>
                image.width === size.width && image.height === size.height,
        ),
        `${filePath} should hold the book's ${size.width}x${size.height} picture; its pictures are ${JSON.stringify(images)}`,
    ).toBe(true);
    const notInModel = images.filter((image) => image.model !== model);
    expect(
        notInModel,
        `Every picture of ${filePath} should be ${model}.`,
    ).toEqual([]);
}

test("Save PDF keeps the pictures in RGB with CMYK set to None, and converts them to CMYK with a CMYK profile chosen [Test Case ID 155]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.skip(
        launchWithDontDisturb(),
        "Save As takes the foreground, so this runs only where Bloom may take the foreground: on " +
            "CI, or with BLOOM_E2E_DONT_DISTURB=0.",
    );
    test.setTimeout(slowed(600000));

    const rgbPdf = testInfo.outputPath("without-cmyk.pdf");
    const cmykPdf = testInfo.outputPath("with-cmyk.pdf");

    // The shell page. Changing the UI language, and a restart, each replace it, so it is read from
    // bloomApp again after either.
    let page = bloomApp.page;
    await step("Make a book with a picture in it", async () => {
        // choosePdfMode and the CMYK box are found by their English labels.
        await setUiStateViaApi(bloomApp, "en", false);
        page = bloomApp.page;
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        await goToPage(page, (await getContentPages(page))[0].id);
        await chooseImageFile(page, kPicture);
    });

    await step("Leave CMYK at None, make the PDF and save it", async () => {
        await choosePdfMode(page, "Simple");
        await expect(
            cmykBox(page),
            "A new book should start with no CMYK colour profile.",
        ).toHaveText("None");
        await savePdf(page, bloomApp.bloomPid, rgbPdf);
    });

    await step("The PDF saved without CMYK has its pictures in RGB", () =>
        expectPicturesIn(rgbPdf, "RGB"),
    );

    await step(
        "Restart Bloom with Adobe's licence for its colour profiles accepted",
        () =>
            bloomApp.restart(() =>
                putSavedUserSetting(
                    bloomApp.userSettingsDir,
                    "AdobeColorProfileEula2003Accepted",
                    "True",
                ),
            ),
    );

    await step("Turn on CMYK, make the PDF and save it", async () => {
        page = bloomApp.page;
        await choosePdfModeWithCmyk(page);
        await savePdf(page, bloomApp.bloomPid, cmykPdf);
    });

    await step("The PDF saved with CMYK has its pictures in CMYK", () =>
        expectPicturesIn(cmykPdf, "CMYK"),
    );
});

/**
 * Open the PDF & Print screen, choose the shipped CMYK profile in its CMYK box, the way a person
 * does, and then make the Simple PDF.
 */
async function choosePdfModeWithCmyk(page: Page) {
    await selectPublishDestination(page, "PDF & Print");
    await cmykBox(page).click();
    await page.getByRole("option", { name: kSwop.label }).click();
    await expect
        .poll(
            async () => (await apiGet(page, "publish/pdf/colorProfile")).body,
            {
                message: `Bloom never took ${kSwop.label} as the CMYK profile.`,
            },
        )
        .toBe(kSwop.value);
    await expect(cmykBox(page)).toHaveText(kSwop.label);
    await choosePdfMode(page, "Simple");
}
