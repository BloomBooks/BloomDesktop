// The image information button at the top left of a Canvas page's background picture, when a
// caption sits over that corner. BL-16236: once the picture has its copyright, clicking the button
// selects the caption under it and no Copyright and License dialog opens. The red
// missing-information button over a picture that lacks its copyright opens the dialog, but the
// same click selects the caption under it.
//
// Each test selects the background picture, clicks its information button where the caption
// covers it, and expects the dialog to open with the picture still the selected element.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    getRect,
    hoverOverCanvas,
    imageInfoButton,
    selectCanvasElement,
} from "../helpers/canvasElements";
import {
    copyrightAndLicenseDialog,
    setCopyrightHolder,
    waitForCopyrightDialog,
} from "../helpers/copyrightAndLicense";
import { chooseImageFile } from "../helpers/images";
import { realClick } from "../helpers/realClick";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-info-button-under-caption",
        languages: ["en"],
    },
});

const kBird = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "bird.png",
);

// The background picture is the first canvas element on a Canvas page.
const kBackgroundImage = 0;
// Where the pointer rests to hover the canvas: away from the button and the caption.
const kEmptySpot = { xFraction: 0.75, yFraction: 0.7 };

async function getPictureCopyright(page: Page): Promise<string> {
    return editablePageFrame(page)
        .locator(".bloom-backgroundImage .bloom-imageContainer img")
        .first()
        .evaluate((img) => img.getAttribute("data-copyright") ?? "");
}

for (const hasCopyright of [true, false]) {
    test(`the information button of a background picture ${hasCopyright ? "with" : "without"} its copyright opens the Copyright and License dialog when a caption covers it (BL-16236)`, async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(400000));
        // The dialog is found by its English wording.
        if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
            await setUiStateViaApi(bloomApp, "en", false);
        const page = bloomApp.page;

        await step("Make a Canvas page with a picture", async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Canvas");
            await selectCanvasElement(page, kBackgroundImage);
            await chooseImageFile(page, kBird);
        });

        if (hasCopyright)
            await step("Give the picture a copyright holder", async () => {
                await selectCanvasElement(page, kBackgroundImage);
                await hoverOverCanvas(page, kEmptySpot);
                await realClick(imageInfoButton(page));
                await setCopyrightHolder(page, "Kingfisher Pictures");
                await expect
                    .poll(async () => getPictureCopyright(page), {
                        timeout: slowed(30000),
                        message:
                            "The dialog did not put the copyright on the picture.",
                    })
                    .toContain("Kingfisher Pictures");
            });

        await step(
            "Put a caption over the top left corner of the picture",
            async () => {
                const caption = await dragPaletteItemOntoCanvas(
                    page,
                    "caption",
                    { xFraction: 0.08, yFraction: 0.04 },
                );
                // Bloom finishes setting up a dropped element 250 ms after the drop, and selects it
                // again then (BL-17300), with nothing in the page to show when that is done. So wait
                // past it, then click until the picture stays selected.
                await page.waitForTimeout(1000);
                const picture = canvasElement(page, kBackgroundImage);
                await expect(async () => {
                    const box = await getRect(picture, "the picture");
                    await page.mouse.click(
                        box.x + box.width * kEmptySpot.xFraction,
                        box.y + box.height * kEmptySpot.yFraction,
                    );
                    await expectCanvasElementSelected(
                        picture,
                        "Clicking the picture did not select it.",
                    );
                }).toPass({ timeout: slowed(30000) });
                await hoverOverCanvas(page, kEmptySpot);
                const button = await getRect(
                    imageInfoButton(page),
                    "the image information button",
                );
                const captionBox = await getRect(
                    canvasElement(page, caption),
                    "the caption",
                );
                const middle = {
                    x: button.x + button.width / 2,
                    y: button.y + button.height / 2,
                };
                expect(
                    middle.x > captionBox.x &&
                        middle.x < captionBox.x + captionBox.width &&
                        middle.y > captionBox.y &&
                        middle.y < captionBox.y + captionBox.height,
                    "Sanity check: the caption should cover the middle of the information button.",
                ).toBe(true);
            },
        );

        await step(
            "Clicking the information button opens the Copyright and License dialog",
            async () => {
                await realClick(imageInfoButton(page));
                await waitForCopyrightDialog(page);
                await expectCanvasElementSelected(
                    canvasElement(page, kBackgroundImage),
                    "Clicking the information button selected another element than the picture.",
                );
                await copyrightAndLicenseDialog(page)
                    .getByRole("button", { name: "Cancel", exact: true })
                    .click();
                await expect(copyrightAndLicenseDialog(page)).toHaveCount(0, {
                    timeout: slowed(30000),
                });
            },
        );
    });
}
