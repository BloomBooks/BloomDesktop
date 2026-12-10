// Each of the three ways a person opens the Image Chooser on a picture opens it, and each of the
// three ways of closing it without using a picture closes it and leaves the picture as it was.
//
// Automates part of the manual test "Image Chooser" (Test Case ID 801): its steps "Open Image
// Chooser: Verify all three ways open the Image Chooser" and "Close Image Chooser: Verify you can
// close the chooser by typing ESC, or by clicking the x (top right), or the Cancel button". The
// three ways, as the case's picture numbers them, are
//   1. the large Change Image button at the top right of the picture, which shows while the
//      pointer is over it (SetupChangeImageButton in bloomImages.ts);
//   2. the magnifying glass on the toolbar under the selected picture (the toolbar's
//      "chooseImage" control, canvasElementControlRegistry.ts);
//   3. "Choose image from your computer..." on that toolbar's "..." menu (the same control on
//      the menu).
// All three call doImageCommand(img, "change"), which opens ImageGalleryDialog.tsx. The test
// opens the chooser each way and closes it a different way each time, so that every way of
// opening and every way of closing is used once.
//
// The rest of the case stays with a tester: searching Art of Reading (in English and in another
// language), Openverse and Pixabay and adding what they find, which needs the installed Art of
// Reading collection, live web services and a person's Pixabay key, and the Pixabay key surviving
// a restart of Bloom.

import { expect, test } from "../fixtures/bloomTest";
import type { Page } from "@playwright/test";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    changeImageButton,
    clickCanvasElementMenuItem,
    hoverOverCanvas,
    pictureCanvasOf,
} from "../helpers/canvasElements";
import {
    closeImageChooser,
    type ImageChooserCloseWay,
    waitForImageChooser,
} from "../helpers/imageChooser";
import {
    chooseImageFile,
    getImagePlacement,
    makeJpegFile,
    selectFirstPictureBox,
} from "../helpers/images";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "image-chooser-open-close", languages: ["en"] },
});

/** The "Choose image from your computer..." command on a picture's menu, by its localization id. */
const kChooseImageCommand = "EditTab.Image.ChooseImage";

/** The first picture on the page being edited. */
function firstPicture(page: Page) {
    return editablePageFrame(page)
        .locator(".bloom-canvas .bloom-backgroundImage img")
        .first();
}

interface IWayToOpen {
    /** Says which way it is, as the manual case's picture numbers it. */
    name: string;
    open: (page: Page) => Promise<void>;
    /** The way the test closes the chooser after opening it this way. */
    closeWith: ImageChooserCloseWay;
}

const WAYS: IWayToOpen[] = [
    {
        name: "1, the Change Image button over the picture",
        open: async (page) => {
            const pictureCanvas = pictureCanvasOf(firstPicture(page));
            // The button shows only while the pointer is over the picture. The point is away from
            // the picture's centre and from the button itself, at its top right.
            await hoverOverCanvas(
                page,
                { xFraction: 0.3, yFraction: 0.7 },
                pictureCanvas,
            );
            const button = changeImageButton(page, pictureCanvas);
            await expect(
                button,
                "The Change Image button does not show while the pointer is over the picture.",
            ).toBeVisible({ timeout: slowed(15000) });
            await button.click();
        },
        closeWith: "Escape key",
    },
    {
        name: "2, the magnifying glass on the picture's toolbar",
        open: async (page) => {
            await selectFirstPictureBox(page);
            await editablePageFrame(page)
                .locator(
                    '#canvas-element-context-controls:visible [data-testid="toolbar-chooseImage"]',
                )
                .click({ timeout: slowed(15000) });
        },
        closeWith: "close button",
    },
    {
        name: '3, "Choose image from your computer..." on the picture\'s menu',
        open: async (page) => {
            await selectFirstPictureBox(page);
            await clickCanvasElementMenuItem(page, kChooseImageCommand);
        },
        closeWith: "Cancel",
    },
];

test("each of the three ways opens the Image Chooser, and each way of closing it leaves the picture as it was [Test Case ID 801]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    // The Image Chooser's helpers find its buttons by their English labels, and a fresh Bloom
    // takes the operating system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let pictureName = "";
    await step("Make a book with a picture on a page", async () => {
        const filePath = testInfo.outputPath("tc801 picture.jpg");
        await makeJpegFile(page, filePath, 400, 300);
        await makeBookFromTemplate(page, "Basic Book");
        const pageId = await addPageAndGetId(page, "Basic Text & Image");
        await goToPage(page, pageId);
        await chooseImageFile(page, filePath);
        const placement = await getImagePlacement(page);
        expect(
            placement.loaded,
            "test setup: the page should show the picture that was put on it",
        ).toBe(true);
        pictureName = placement.fileName;
    });

    for (const way of WAYS) {
        await step(
            `Open the Image Chooser by way ${way.name}, and close it with the ${way.closeWith}`,
            async () => {
                await way.open(page);
                const chooser = await waitForImageChooser(page);
                await expect(
                    chooser.getByText("Image Chooser", { exact: true }),
                    "The dialog that opened is not titled Image Chooser.",
                ).toBeVisible();
                await closeImageChooser(page, chooser, way.closeWith);
                const placement = await getImagePlacement(page);
                expect(
                    placement.fileName,
                    `Closing the Image Chooser with the ${way.closeWith} changed the picture.`,
                ).toBe(pictureName);
                expect(
                    placement.loaded,
                    `After the Image Chooser was closed with the ${way.closeWith}, the page no longer shows the picture.`,
                ).toBe(true);
            },
        );
    }
});
