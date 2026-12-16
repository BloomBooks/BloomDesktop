// A photograph saved as a JPEG goes into a picture box as it is: Bloom keeps the JPEG, with the
// same pixels, and asks nothing about it. Bloom warns about a JPEG only when it looks like line
// art saved in the wrong format, which it judges from three rows of the picture: one row more than
// half white, and no row with more than 100 colours (JpegWarningDialog.ShouldWarnAboutJpeg). It
// checks this when a JPEG is pasted with the picture menu's Paste image and when one is added with
// the Image Chooser (EditingView.ShouldBailOutBecauseUserAgreedNotToUseJpeg). The book's folder
// keeps a JPEG as it is, adding only the picture's licence and credits to its metadata
// (ImageUtils.ProcessAndSaveImageIntoFolder).
//
// Automates the manual test "Add JPG Photograph" (Test Case ID 265).
//
// The manual case adds a photograph from the team's drive; the test makes its own, bright ones
// with a white sky over half of each row and a colourful scene beside it, so that only their
// colours tell Bloom they are not line art. It adds one photo with the Image Chooser and another
// with Paste image, and checks each time that the page shows it, that no JPEG Warning box opens,
// and that the book's folder holds a JPEG with that photo's pixels. (A box from the Image Chooser
// would hold its reply, so the chooser would not close and the test would fail on that.) Bloom
// showing a problem fails the test on its own: the suite fails any test during which Bloom
// reports one.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import { clickCanvasElementMenuItem } from "../helpers/canvasElements";
import { copyToClipboard } from "../helpers/clipboard";
import {
    chooseImageFileInChooser,
    getImagePlacement,
    selectFirstPictureBox,
} from "../helpers/images";
import { compareEncodedPictures } from "../helpers/paintedPixels";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { answerJpegWarning } from "../helpers/winformsJpegWarning";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "add-jpg-photograph", languages: ["en"] },
});

const BOOK_TITLE = "TC265 JPG Photo";
/** What an empty picture box shows. */
const PLACEHOLDER = "placeHolder.png";
/** The Paste image command on a picture's "..." menu, by its localization id. */
const PASTE_IMAGE_COMMAND = "EditTab.Image.PasteImage";
// Small enough that Bloom shrinks it nowhere, so the book keeps it at its own size.
const PHOTO_SIZE = { width: 640, height: 480 };
// How long to watch for a JPEG Warning box after Paste image: as long as the test waits for the
// pasted picture. Bloom shows the box, when it shows one, while it handles the paste, before the
// picture reaches the page (EditingView's paste handler), so the picture showing ends the watch.
const PASTE_WAIT_MS = slowed(60000);
const JPEG_SIGNATURE = "ffd8ff";

/**
 * Write a bright photograph to `filePath` as a JPEG: a white sky across the left 55% of every row,
 * and a scene of colour gradients and soft blobs beside it. Each `variant` colours the blobs
 * differently, so that two photos can be told apart. Drawn by the browser in `page`, since Node
 * has no JPEG encoder.
 */
async function writeBrightPhotoJpeg(
    page: Page,
    filePath: string,
    variant: number,
): Promise<void> {
    const base64 = await page.evaluate(
        async ({ width, height, variant }) => {
            const canvas = new OffscreenCanvas(width, height);
            const g = canvas.getContext("2d")!;
            g.fillStyle = "#ffffff";
            g.fillRect(0, 0, width, height);
            const sceneLeft = Math.round(width * 0.55);
            const sceneWidth = width - sceneLeft;
            const gradient = g.createLinearGradient(
                sceneLeft,
                0,
                width,
                height,
            );
            gradient.addColorStop(0, "#2a6f97");
            gradient.addColorStop(0.5, "#f4a259");
            gradient.addColorStop(1, "#5b8e7d");
            g.fillStyle = gradient;
            g.fillRect(sceneLeft, 0, sceneWidth, height);
            const blobSize = sceneWidth / 5;
            for (let i = 0; i < 80; i++) {
                const x = sceneLeft + ((i * 7919) % sceneWidth);
                const y = (i * 104729) % height;
                const blob = g.createRadialGradient(x, y, 0, x, y, blobSize);
                const c = i + variant * 101;
                blob.addColorStop(
                    0,
                    `rgba(${(c * 37) % 256},${(c * 91) % 256},${(c * 53) % 256},0.6)`,
                );
                blob.addColorStop(1, "rgba(0,0,0,0)");
                g.fillStyle = blob;
                // Keep the sky white: the scene's blobs stay on its own side.
                g.save();
                g.beginPath();
                g.rect(sceneLeft, 0, sceneWidth, height);
                g.clip();
                g.fillRect(
                    x - blobSize,
                    y - blobSize,
                    2 * blobSize,
                    2 * blobSize,
                );
                g.restore();
            }
            const jpeg = await canvas.convertToBlob({
                type: "image/jpeg",
                quality: 0.92,
            });
            const bytes = new Uint8Array(await jpeg.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000)
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return btoa(binary);
        },
        { ...PHOTO_SIZE, variant },
    );
    fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

/**
 * For the rows that Bloom samples (20%, 50% and 70% down), the share of each row's pixels that
 * Bloom counts as white and the number of distinct colours in it, as the JPEG decodes in `page`.
 */
async function describeSampledRows(
    page: Page,
    jpeg: Buffer,
): Promise<{ row: number; whiteShare: number; colors: number }[]> {
    return page.evaluate(async (base64) => {
        const binary = atob(base64);
        const data = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
        const bitmap = await createImageBitmap(new Blob([data]));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const g = canvas.getContext("2d")!;
        g.drawImage(bitmap, 0, 0);
        return [20, 50, 70].map((percent) => {
            const row = Math.floor(bitmap.height * (percent / 100));
            const pixels = g.getImageData(0, row, bitmap.width, 1).data;
            let white = 0;
            const colors = new Set<number>();
            for (let i = 0; i < pixels.length; i += 4) {
                const [r, gr, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
                // JpegWarningDialog.GetPercentWhiteOfLine's threshold.
                if (r + gr + b > 3 * 253) white++;
                colors.add((r << 16) | (gr << 8) | b);
            }
            return {
                row,
                whiteShare: white / bitmap.width,
                colors: colors.size,
            };
        });
    }, jpeg.toString("base64"));
}

/** Wait until the page being edited shows a picture, loaded, in its first picture box. */
async function waitForPictureShown(page: Page, how: string): Promise<string> {
    await expect
        .poll(
            async () => {
                const placement = await getImagePlacement(page);
                return placement.fileName !== PLACEHOLDER && placement.loaded;
            },
            {
                timeout: PASTE_WAIT_MS,
                message: `the page never showed the photograph added with ${how}`,
            },
        )
        .toBe(true);
    return (await getImagePlacement(page)).fileName;
}

/**
 * Check that the book's folder holds `fileName` as a JPEG with exactly the pixels of `photo`, and
 * that the page shows it as that file after Bloom saved and reloaded the page.
 */
async function expectBookKeepsPhoto(
    page: Page,
    photo: Buffer,
    fileName: string,
    how: string,
): Promise<void> {
    expect(
        fileName.toLowerCase().endsWith(".jpg"),
        `after ${how}, the page should show the photograph as a .jpg, but shows ${fileName}`,
    ).toBe(true);
    // Leaving the page saves the book; Bloom renames its folder to match its title then.
    await reloadPageBeingEdited(page);
    const shownAfterReload = await waitForPictureShown(page, how);
    expect(
        shownAfterReload,
        `after ${how}, the saved page should show the photograph`,
    ).toBe(fileName);
    const bookFolder = await findBookFolder(page, BOOK_TITLE);
    const files = fs.readdirSync(bookFolder);
    const match = files.find((f) => f.toLowerCase() === fileName.toLowerCase());
    expect(
        match,
        `after ${how}, the book's folder has no ${fileName}. Its files: ${files.join(", ")}`,
    ).toBeDefined();
    const saved = fs.readFileSync(Path.join(bookFolder, match!));
    expect(
        saved.subarray(0, 3).toString("hex"),
        `${match} in the book's folder should be a JPEG`,
    ).toBe(JPEG_SIGNATURE);
    // Bloom writes the picture's licence and credits into the file, so its bytes differ from the
    // JPEG added; its pixels must not.
    const comparison = await compareEncodedPictures(page, saved, photo);
    expect(
        comparison.firstSize,
        `${match} in the book's folder should have the photograph's size in pixels`,
    ).toEqual(comparison.secondSize);
    expect(
        comparison.meanColorDifference,
        `${match} in the book's folder should have exactly the pixels of the JPEG added`,
    ).toBe(0);
}

test("a photograph saved as a JPEG goes into the book as it is, with no JPEG warning, from the Image Chooser and from Paste image [Test Case ID 265]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    // The picture menu's and the Image Chooser's helpers find them by English labels, and a fresh
    // Bloom takes the operating system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    // Two different photos, so that the book holding the second shows that it got the one pasted.
    const chosenPath = testInfo.outputPath("tc265 photo chosen.jpg");
    const pastedPath = testInfo.outputPath("tc265 photo pasted.jpg");
    await writeBrightPhotoJpeg(page, chosenPath, 0);
    await writeBrightPhotoJpeg(page, pastedPath, 1);
    const chosenPhoto = fs.readFileSync(chosenPath);
    const pastedPhoto = fs.readFileSync(pastedPath);
    const betweenPhotos = await compareEncodedPictures(
        page,
        chosenPhoto,
        pastedPhoto,
    );
    expect(
        betweenPhotos.meanColorDifference,
        "test setup: the two photos should differ",
    ).toBeGreaterThan(1);

    // Each photo must be one that Bloom would take for line art if it judged whiteness alone, so
    // that the missing warning shows Bloom told it from a line drawing by its colours.
    for (const photo of [chosenPhoto, pastedPhoto]) {
        const rows = await describeSampledRows(page, photo);
        expect(
            rows.some((r) => r.whiteShare > 0.5),
            `test setup: some row Bloom samples should be more than half white: ${JSON.stringify(rows)}`,
        ).toBe(true);
        expect(
            rows.every((r) => r.colors > 200),
            `test setup: every row Bloom samples should have well over 100 colours: ${JSON.stringify(rows)}`,
        ).toBe(true);
    }

    let contentPageIds: string[] = [];
    await step(
        "Make a book with two pages that have a picture box",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            const cover = (await getPages(page))[0];
            await goToPage(page, cover.id);
            await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
            await addPage(page, "Basic Text & Image");
            await addPage(page, "Basic Text & Image");
            contentPageIds = (await getPages(page))
                .filter((p) => p.isContentPage)
                .map((p) => p.id);
            expect(
                contentPageIds.length,
                "test setup: the book should have the two content pages just added",
            ).toBe(2);
        },
    );

    await step(
        "Add the photograph with the Image Chooser, and check that the book keeps it as a JPEG",
        async () => {
            await goToPage(page, contentPageIds[0]);
            const fileName = await chooseImageFileInChooser(page, chosenPath);
            await expectBookKeepsPhoto(
                page,
                chosenPhoto,
                fileName,
                "the Image Chooser",
            );
        },
    );

    await step(
        "Paste the photograph with Paste image: no JPEG warning, and the book keeps it as a JPEG",
        async () => {
            await goToPage(page, contentPageIds[1]);
            expect(
                (await getImagePlacement(page)).fileName,
                "test setup: the second page's picture box starts with no picture",
            ).toBe(PLACEHOLDER);
            await copyToClipboard(page, { picture: pastedPath });
            await selectFirstPictureBox(page);
            // Were the box to open, it would be modal, and Bloom shows it while handling the
            // paste, so watch for it from before the menu command is chosen. Answering it "Cancel
            // this import" keeps the picture out, so the test fails rather than hangs. The picture
            // showing first proves that no box opened; the watch then runs out on its own. The
            // race is awaited together with the click, so that a failure of either is this step's.
            const boxOpened = answerJpegWarning(
                bloomApp.bloomPid,
                PASTE_WAIT_MS,
                "cancelImport",
            ).then((warning) =>
                warning ? warning : new Promise<never>(() => undefined),
            );
            const [outcome] = await Promise.all([
                Promise.race([
                    boxOpened.then((warning) => ({ warning, fileName: "" })),
                    waitForPictureShown(page, "Paste image").then(
                        (fileName) => ({ warning: null, fileName }),
                    ),
                ]),
                clickCanvasElementMenuItem(page, PASTE_IMAGE_COMMAND),
            ]);
            expect(
                outcome.warning,
                "Bloom should not show the JPEG Warning box for a photograph saved as a JPEG",
            ).toBeNull();
            await expectBookKeepsPhoto(
                page,
                pastedPhoto,
                outcome.fileName,
                "Paste image",
            );
        },
    );
});
