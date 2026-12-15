// A picture copied out of LibreOffice and pasted into Bloom does not make the book, or what Bloom
// shows and publishes, huge. LibreOffice puts a picture on the clipboard as a bitmap, even one that
// was a JPEG in the document, and a photograph saved as a bitmap (or as a PNG) is several times
// larger than a JPEG of it. So Bloom saves a pasted bitmap into the book as a PNG
// (ImageUtils.ProcessAndSaveImageIntoFolder), which keeps a line drawing small, and wherever it
// hands the picture on, to the Edit tab or into a publication, it tries a JPEG of that PNG and uses
// the JPEG when it is under half the PNG's size (ImageUtils.AdjustImageForDisplay,
// TryChangeFormatToJpegIfHelpful), which keeps a photograph small.
//
// Automates the manual test "LibreOffice Image Size Check" (Test Case ID 268).
//
// The manual case copies a line drawing and a photograph in LibreOffice and pastes each into Bloom.
// Under --e2e Bloom's clipboard is an in-memory one that holds a picture as a file
// (helpers/clipboard.ts), so the test puts on it a 24-bit BMP of each, the form of picture that
// LibreOffice copies, and pastes it with the picture menu's Paste image. For each it checks that
// the book holds a PNG of the same picture and no BMP, and what the Edit tab is given: for the
// line drawing the same picture far smaller than the bitmap, for the photograph a JPEG of it under
// half the size of the book's PNG. PNG Photo Converts To JPG (Test Case ID 266) checks that a publication
// gets the same JPEG.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    findBookFolder,
    getPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import { copyToClipboard } from "../helpers/clipboard";
import { FIRST_IMAGE, pasteImageIntoEmptySlot } from "../helpers/images";
import {
    compareEncodedPictures,
    makeBlackSquareOnWhitePng,
    makePhotoLikePng,
} from "../helpers/paintedPixels";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "paste-bitmap-from-office", languages: ["en"] },
});

const BOOK_TITLE = "TC268 Pasted Bitmaps";

// Small enough that Bloom shrinks neither picture, so each file made of one has its size in pixels.
const PHOTO_SIZE = { width: 640, height: 480 };
const DRAWING_SIZE = 240;

// A JPEG of the photo must be within a JPEG's error of it (Bloom's quality is 92); see
// png-photo-converts-to-jpg.spec.ts for how these were chosen.
const MAX_BLOCK_COLOR_DIFFERENCE = 4;
const MAX_MEAN_COLOR_DIFFERENCE = 5;

// TryChangeFormatToJpegIfHelpful uses a JPEG only when it is under this share of the PNG's size.
const JPEG_SHARE_OF_PNG = 0.5;

// A line drawing, two flat colours, compresses to a tiny share of its bitmap as a PNG: here about
// 1 KB of a 170 KB bitmap. A tenth leaves a wide margin and still fails a file kept as a bitmap or
// saved without compression.
const DRAWING_PNG_SHARE_OF_BITMAP = 0.1;

const PNG_SIGNATURE = "89504e470d0a1a0a";
const JPEG_SIGNATURE = "ffd8ff";

function describeStart(bytes: Buffer): string {
    return bytes.subarray(0, 8).toString("hex");
}

/**
 * Write the picture in the PNG or JPEG file at `fromPath` to `bmpPath` as a 24-bit BMP, rows from
 * the bottom up, which is how LibreOffice puts a picture on the Windows clipboard (a DIB). The
 * picture is decoded in the browser, since Node has no image decoder.
 */
async function writeAsBmp(
    page: Page,
    fromPath: string,
    bmpPath: string,
): Promise<void> {
    const decoded = await page.evaluate(async (base64) => {
        const binary = atob(base64);
        const data = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
        const bitmap = await createImageBitmap(new Blob([data]));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        const rgba = context.getImageData(
            0,
            0,
            bitmap.width,
            bitmap.height,
        ).data;
        let out = "";
        for (let i = 0; i < rgba.length; i += 0x8000)
            out += String.fromCharCode(...rgba.subarray(i, i + 0x8000));
        return { width: bitmap.width, height: bitmap.height, rgba: btoa(out) };
    }, fs.readFileSync(fromPath).toString("base64"));
    const { width, height } = decoded;
    const rgba = Buffer.from(decoded.rgba, "base64");
    const rowBytes = Math.ceil((width * 3) / 4) * 4;
    const pixelBytes = rowBytes * height;
    const headerBytes = 14 + 40;
    const bmp = Buffer.alloc(headerBytes + pixelBytes);
    bmp.write("BM", 0, "ascii");
    bmp.writeUInt32LE(bmp.length, 2);
    bmp.writeUInt32LE(headerBytes, 10);
    bmp.writeUInt32LE(40, 14); // BITMAPINFOHEADER
    bmp.writeInt32LE(width, 18);
    bmp.writeInt32LE(height, 22); // positive: rows run from the bottom up
    bmp.writeUInt16LE(1, 26); // planes
    bmp.writeUInt16LE(24, 28); // bits per pixel
    bmp.writeUInt32LE(0, 30); // no compression
    bmp.writeUInt32LE(pixelBytes, 34);
    bmp.writeInt32LE(3780, 38); // 96 dpi
    bmp.writeInt32LE(3780, 42);
    for (let y = 0; y < height; y++) {
        const row = headerBytes + (height - 1 - y) * rowBytes;
        for (let x = 0; x < width; x++) {
            const from = (y * width + x) * 4;
            bmp[row + x * 3] = rgba[from + 2]; // BMP pixels are blue, green, red
            bmp[row + x * 3 + 1] = rgba[from + 1];
            bmp[row + x * 3 + 2] = rgba[from];
        }
    }
    fs.writeFileSync(bmpPath, bmp);
}

/** What Bloom answers when the page being edited asks for its first picture. */
async function fetchPictureGivenToEditTab(page: Page): Promise<Buffer> {
    const picture = editablePageFrame(page).locator(FIRST_IMAGE).first();
    await picture.waitFor({ state: "visible", timeout: slowed(30000) });
    const base64 = await picture.evaluate(async (element) => {
        const img = element as HTMLImageElement;
        await img.decode();
        const response = await fetch(img.currentSrc);
        if (!response.ok)
            throw new Error(
                `Bloom answered ${response.status} for ${img.currentSrc}`,
            );
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000)
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(binary);
    });
    return Buffer.from(base64, "base64");
}

/**
 * Check that the book's folder holds `pictureFileName` as a PNG of the same picture as the bitmap
 * `bmp`, and holds no BMP, and return the PNG's bytes.
 */
async function expectBookKeepsPngOf(
    page: Page,
    pictureFileName: string,
    bmp: Buffer,
): Promise<Buffer> {
    // Leaving the page saves the book; Bloom renamed its folder to match its title then.
    await reloadPageBeingEdited(page);
    const bookFolder = await findBookFolder(page, BOOK_TITLE);
    const files = fs.readdirSync(bookFolder);
    expect(
        files.filter((f) => f.toLowerCase().endsWith(".bmp")),
        "the book's folder should hold no BMP",
    ).toEqual([]);
    const match = files.find(
        (f) => f.toLowerCase() === pictureFileName.toLowerCase(),
    );
    expect(
        match,
        `the book's folder has no ${pictureFileName}. Its files: ${files.join(", ")}`,
    ).toBeDefined();
    const saved = fs.readFileSync(Path.join(bookFolder, match!));
    expect(
        describeStart(saved),
        `${match} in the book's folder should be a PNG`,
    ).toBe(PNG_SIGNATURE);
    const comparison = await compareEncodedPictures(page, saved, bmp);
    expect(
        comparison.firstSize,
        `${match} in the book's folder should have the bitmap's size in pixels`,
    ).toEqual(comparison.secondSize);
    expect(
        comparison.meanColorDifference,
        `${match} in the book's folder should have exactly the colours of the bitmap pasted`,
    ).toBe(0);
    expect(
        comparison.maxOpacityDifference,
        `${match} in the book's folder should be opaque everywhere, as the bitmap is`,
    ).toBe(0);
    return saved;
}

/**
 * Check that `shown` (PNG or JPEG bytes) is the picture in the bitmap `bmp`: the same size in
 * pixels, opaque, and within a JPEG's error of it. `what` names `shown` in messages.
 */
async function expectSamePictureWithinJpegError(
    page: Page,
    shown: Buffer,
    bmp: Buffer,
    what: string,
): Promise<void> {
    const comparison = await compareEncodedPictures(page, shown, bmp);
    expect(
        comparison.firstSize,
        `${what} should have the bitmap's size in pixels`,
    ).toEqual(comparison.secondSize);
    expect(
        comparison.largestBlockColorDifference!,
        `${what} should show the bitmap's picture, not moved or cropped: the average colour of ` +
            `each 8x8 block should differ by no more than a JPEG's error`,
    ).toBeLessThanOrEqual(MAX_BLOCK_COLOR_DIFFERENCE);
    expect(
        comparison.meanColorDifference!,
        `${what} should differ from the bitmap by no more than a JPEG's error`,
    ).toBeLessThanOrEqual(MAX_MEAN_COLOR_DIFFERENCE);
    expect(
        comparison.maxOpacityDifference,
        `${what} should be opaque everywhere, as the bitmap is`,
    ).toBe(0);
}

/** Add a content page with an empty picture to the book, go to it, and return its id. */
async function addPicturePage(page: Page): Promise<string> {
    const before = (await getPages(page)).filter((p) => p.isContentPage);
    await addPage(page, "Basic Text & Image");
    const added = (await getPages(page)).filter(
        (p) => p.isContentPage && !before.some((b) => b.id === p.id),
    );
    expect(
        added.length,
        "test setup: the book should have one content page more than before",
    ).toBe(1);
    await goToPage(page, added[0].id);
    return added[0].id;
}

test("a line drawing and a photograph pasted as bitmaps, as LibreOffice copies them, stay small in the book and in the Edit tab [Test Case ID 268]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(300000));
    // The picture menu's helpers find its commands by their English labels, and a fresh Bloom
    // takes the operating system's UI language.
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const drawingPngPath = testInfo.outputPath("tc268-line-drawing.png");
    const drawingBmpPath = testInfo.outputPath("tc268 line drawing.bmp");
    await makeBlackSquareOnWhitePng(page, drawingPngPath, DRAWING_SIZE);
    await writeAsBmp(page, drawingPngPath, drawingBmpPath);
    const drawingBmp = fs.readFileSync(drawingBmpPath);

    const photoPngPath = testInfo.outputPath("tc268-photo.png");
    const photoBmpPath = testInfo.outputPath("tc268 photo.bmp");
    await makePhotoLikePng(
        page,
        photoPngPath,
        PHOTO_SIZE.width,
        PHOTO_SIZE.height,
    );
    await writeAsBmp(page, photoPngPath, photoBmpPath);
    const photoBmp = fs.readFileSync(photoBmpPath);

    await step("Make a book", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        const cover = (await getPages(page))[0];
        await goToPage(page, cover.id);
        await typeInGroup(page, ".bookTitle", "en", BOOK_TITLE);
    });

    await step(
        "Paste the line drawing, copied as a bitmap, on a new page",
        async () => {
            await addPicturePage(page);
            await copyToClipboard(page, { picture: drawingBmpPath });
            const fileName = await pasteImageIntoEmptySlot(page);
            const saved = await expectBookKeepsPngOf(
                page,
                fileName,
                drawingBmp,
            );
            expect(
                saved.length,
                `the line drawing's PNG in the book (${saved.length} bytes) should be under ` +
                    `${DRAWING_PNG_SHARE_OF_BITMAP} of the bitmap pasted (${drawingBmp.length} bytes)`,
            ).toBeLessThan(drawingBmp.length * DRAWING_PNG_SHARE_OF_BITMAP);

            // On a white page Bloom tries a JPEG of any opaque PNG, so the Edit tab may be given
            // the drawing as either; what matters here is that it is small and the same picture.
            const shown = await fetchPictureGivenToEditTab(page);
            const start = describeStart(shown);
            expect(
                start === PNG_SIGNATURE || start.startsWith(JPEG_SIGNATURE),
                `the Edit tab should be given the line drawing as a PNG or a JPEG, but it starts with ${start}`,
            ).toBe(true);
            expect(
                shown.length,
                `the line drawing the Edit tab is given (${shown.length} bytes) should be under ` +
                    `${DRAWING_PNG_SHARE_OF_BITMAP} of the bitmap pasted (${drawingBmp.length} bytes)`,
            ).toBeLessThan(drawingBmp.length * DRAWING_PNG_SHARE_OF_BITMAP);
            await expectSamePictureWithinJpegError(
                page,
                shown,
                drawingBmp,
                "the line drawing the Edit tab is given",
            );
        },
    );

    await step(
        "Paste the photograph, copied as a bitmap, on another new page",
        async () => {
            await addPicturePage(page);
            await copyToClipboard(page, { picture: photoBmpPath });
            const fileName = await pasteImageIntoEmptySlot(page);
            const saved = await expectBookKeepsPngOf(page, fileName, photoBmp);

            const shown = await fetchPictureGivenToEditTab(page);
            expect(
                describeStart(shown).startsWith(JPEG_SIGNATURE),
                `the Edit tab should be given the photograph as a JPEG, but it starts with ${describeStart(shown)}`,
            ).toBe(true);
            expect(
                shown.length,
                `the photograph the Edit tab is given (${shown.length} bytes) should be under ` +
                    `${JPEG_SHARE_OF_PNG} of the book's PNG of it (${saved.length} bytes)`,
            ).toBeLessThan(saved.length * JPEG_SHARE_OF_PNG);
            await expectSamePictureWithinJpegError(
                page,
                shown,
                photoBmp,
                "the photograph the Edit tab is given",
            );
        },
    );
});
