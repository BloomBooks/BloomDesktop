// Pasting very large pictures copied in File Explorer (Notion test case "Large Image Paste
// Import", Test Case ID 287).
//
// The manual case pastes three real files: a 35291x44567 scan of Starry Night, a 17043x11710
// Hubble JPEG and a Hubble TIFF. Bloom keeps no picture larger than 3840x2800 in a book
// (ImageUtils.MaxLength and MaxBreadth), so each must come out shrunk to fit inside that box, the
// way round the picture is, and the TIFF converted to PNG, which browsers can show. The two Hubble
// files carry their author in their metadata, which Bloom must copy to the picture as its
// illustrator or photographer.
//
// The files here are made by the test with the same pixel sizes (helpers/largeImageFiles.ts),
// since downloading 450 MB of pictures would make the test depend on two websites. Each is four
// flat grey quarters of different shades, which keeps the files small on disk while Bloom still
// has to decode and shrink every pixel, and which shows in the shrunk copy whether the picture
// came out whole and the right way round. The files are copied the way File Explorer's Copy
// puts them on the clipboard, as copied files, and pasted with the Paste image command on the
// cover picture's menu.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { editablePageFrame, makeBookFromTemplate } from "../helpers/bookMaking";
import { copyToClipboard, getClipboard } from "../helpers/clipboard";
import {
    FIRST_IMAGE,
    getImagePlacement,
    getPictureRotation,
    type IPixelSize,
    kUprightPicture,
    pasteImageIntoEmptySlot,
    readImageFileFormat,
    readImageFileSize,
} from "../helpers/images";
import {
    type IQuarterShades,
    kQuarterShades,
    writeLargeJpeg,
    writeLargeTiff,
} from "../helpers/largeImageFiles";

test.use({
    collectionSpec: { name: "large-image-paste", languages: ["en"] },
});

// The largest picture Bloom keeps in a book: 3840 pixels along its long side, 2800 across
// (ImageUtils.MaxLength, MaxBreadth).
const kMaxLength = 3840;
const kMaxBreadth = 2800;

// How far the quarters' shades may drift when Bloom shrinks and re-encodes the picture.
const kShadeTolerance = 12;

/** The largest size within Bloom's limits for a picture `size` big, the way round it is. */
function limitFor(size: IPixelSize): IPixelSize {
    return size.width >= size.height
        ? { width: kMaxLength, height: kMaxBreadth }
        : { width: kMaxBreadth, height: kMaxLength };
}

/**
 * Check that the picture Bloom put in the book, `shrunk`, is `original` shrunk to fit Bloom's
 * limits: inside them, filling them along one side ("about 3540x2800 or a bit smaller"), and
 * with the original's proportions.
 */
function expectShrunkToFit(
    shrunk: IPixelSize,
    original: IPixelSize,
    what: string,
): void {
    const limit = limitFor(original);
    expect(
        shrunk.width <= limit.width && shrunk.height <= limit.height,
        `${what} is ${shrunk.width}x${shrunk.height}, larger than Bloom's limit of ` +
            `${limit.width}x${limit.height}.`,
    ).toBe(true);
    const scale = Math.min(
        limit.width / original.width,
        limit.height / original.height,
    );
    // Shrunk as far as needed and no further: within a couple of pixels of the largest size that
    // fits, which keeps the proportions.
    expect(
        Math.abs(shrunk.width - original.width * scale),
        `${what} is ${shrunk.width}x${shrunk.height}; shrinking ${original.width}x${original.height} ` +
            `to fit ${limit.width}x${limit.height} gives about ` +
            `${Math.round(original.width * scale)}x${Math.round(original.height * scale)}.`,
    ).toBeLessThanOrEqual(2);
    expect(
        Math.abs(shrunk.height - original.height * scale),
        `${what} is ${shrunk.width}x${shrunk.height}; shrinking ${original.width}x${original.height} ` +
            `to fit ${limit.width}x${limit.height} gives about ` +
            `${Math.round(original.width * scale)}x${Math.round(original.height * scale)}.`,
    ).toBeLessThanOrEqual(2);
}

/**
 * The grey level at the middle of each quarter of the first picture on the page being edited, as
 * the page has loaded it, and the picture's own size.
 */
async function readShownQuarters(
    page: Page,
): Promise<IQuarterShades & IPixelSize> {
    const image = editablePageFrame(page).locator(FIRST_IMAGE).first();
    return image.evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext("2d")!;
        context.drawImage(img, 0, 0);
        // The mean of a small patch, so one stray pixel of the re-encoding cannot decide it.
        const shadeAt = (xFraction: number, yFraction: number) => {
            const x = Math.round(canvas.width * xFraction) - 4;
            const y = Math.round(canvas.height * yFraction) - 4;
            const data = context.getImageData(x, y, 8, 8).data;
            let sum = 0;
            for (let i = 0; i < data.length; i += 4)
                sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
            return Math.round(sum / (data.length / 4));
        };
        return {
            width: img.naturalWidth,
            height: img.naturalHeight,
            topLeft: shadeAt(0.25, 0.25),
            topRight: shadeAt(0.75, 0.25),
            bottomLeft: shadeAt(0.25, 0.75),
            bottomRight: shadeAt(0.75, 0.75),
        };
    });
}

/** The illustrator or photographer Bloom gave the first picture on the page being edited. */
async function readShownCreator(page: Page): Promise<string | null> {
    return editablePageFrame(page)
        .locator(FIRST_IMAGE)
        .first()
        .getAttribute("data-creator");
}

interface IPasteCase {
    /** The file's name, as the manual case's download has it. */
    fileName: string;
    size: IPixelSize;
    /** The author the file's metadata names, for the files the case checks it on. */
    creator?: string;
    /** The extension Bloom's copy in the book must have. */
    expectedExtension: string;
}

/**
 * Paste the file `pasteCase` describes onto the cover of a new book, copied as File Explorer
 * copies a file, and check the picture Bloom put in the book.
 */
async function pasteLargePicture(
    page: Page,
    step: <T>(title: string, body: () => Promise<T>) => Promise<T | undefined>,
    source: string,
    pasteCase: IPasteCase,
): Promise<void> {
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");

    await step(`Copy ${pasteCase.fileName} in File Explorer`, async () => {
        await copyToClipboard(page, { files: [source] });
        expect(await getClipboard(page)).toEqual({ files: [source] });
    });

    const pictureFile = await step(
        `Paste ${pasteCase.fileName} on the cover with Paste image`,
        // The manual case allows a minute for the paste; this allows more, for a slow machine.
        async () => pasteImageIntoEmptySlot(page, slowed(300000)),
    );
    if (!pictureFile) throw new Error("The paste step did not run.");

    await step(
        `Check that Bloom shrank ${pasteCase.fileName} to fit ${kMaxLength}x${kMaxBreadth}`,
        async () => {
            const copy = Path.join(bookFolder, pictureFile);
            expect(
                fs.existsSync(copy),
                `The cover shows ${pictureFile}, but it is not in the book's folder ${bookFolder}.`,
            ).toBe(true);
            expect(
                Path.extname(pictureFile).toLowerCase(),
                `Bloom's copy of ${pasteCase.fileName} should be a ${pasteCase.expectedExtension} file.`,
            ).toBe(pasteCase.expectedExtension);
            const expectedFormat =
                pasteCase.expectedExtension === ".png" ? "png" : "jpeg";
            expect(
                readImageFileFormat(copy),
                `Bloom's copy of ${pasteCase.fileName} (${pictureFile}) should hold ${expectedFormat} ` +
                    "bytes, whatever its name says.",
            ).toBe(expectedFormat);
            expectShrunkToFit(
                readImageFileSize(copy),
                pasteCase.size,
                `Bloom's copy of ${pasteCase.fileName} (${pictureFile})`,
            );
        },
    );

    await step(
        `Check that the cover shows ${pasteCase.fileName} whole`,
        async () => {
            const shown = await readShownQuarters(page);
            // The page may show a copy Bloom made smaller still for display (as it does for a large
            // PNG), so only its proportions are the original's.
            expect(
                Math.abs(
                    shown.width / shown.height -
                        pasteCase.size.width / pasteCase.size.height,
                ),
                `The picture the cover shows for ${pasteCase.fileName} is ${shown.width}x${shown.height}, ` +
                    `not in the proportions of ${pasteCase.size.width}x${pasteCase.size.height}.`,
            ).toBeLessThan(0.01);
            for (const quarter of [
                "topLeft",
                "topRight",
                "bottomLeft",
                "bottomRight",
            ] as const)
                expect(
                    Math.abs(shown[quarter] - kQuarterShades[quarter]),
                    `The ${quarter} quarter of the picture the cover shows is grey level ` +
                        `${shown[quarter]}, not ${kQuarterShades[quarter]} as in ${pasteCase.fileName} ` +
                        `(all four: ${JSON.stringify(shown)}).`,
                ).toBeLessThanOrEqual(kShadeTolerance);
            // The pixels above are the picture's own; these check how the cover lays it out, which
            // could still cut part of it off or turn it.
            const placement = await getImagePlacement(page);
            expect(
                placement.cropped,
                `The cover crops the picture pasted from ${pasteCase.fileName} ` +
                    `(${JSON.stringify(placement)}).`,
            ).toBe(false);
            expect(
                await getPictureRotation(page),
                `The cover shows the picture pasted from ${pasteCase.fileName} rotated or mirrored.`,
            ).toEqual(kUprightPicture);
        },
    );

    if (pasteCase.creator !== undefined)
        await step(
            `Check that ${pasteCase.fileName}'s author became its illustrator/photographer`,
            async () => {
                expect(
                    await readShownCreator(page),
                    `The picture pasted from ${pasteCase.fileName} does not have the file's author ` +
                        "as its illustrator/photographer.",
                ).toBe(pasteCase.creator);
            },
        );
}

test.describe("pasting very large pictures [Test Case ID 287]", () => {
    test("a 35291x44567 JPEG shrinks to fit [Test Case ID 287]", async ({
        page,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(600000));
        const pasteCase: IPasteCase = {
            fileName: "Starry_Night_1.jpg",
            size: { width: 35291, height: 44567 },
            expectedExtension: ".jpg",
        };
        const source = Path.join(
            testInfo.outputPath("pictures to copy"),
            pasteCase.fileName,
        );
        writeLargeJpeg(source, pasteCase.size);
        expect(
            readImageFileSize(source),
            "test setup: the JPEG to copy has the size it was made with",
        ).toEqual(pasteCase.size);
        await pasteLargePicture(page, step, source, pasteCase);
    });

    test("a 17043x11710 JPEG shrinks to fit and keeps its author [Test Case ID 287]", async ({
        page,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(600000));
        const pasteCase: IPasteCase = {
            fileName: "heic2007a.jpg",
            size: { width: 17043, height: 11710 },
            creator: "ESA/Hubble & NASA, Jonathan Test",
            expectedExtension: ".jpg",
        };
        const source = Path.join(
            testInfo.outputPath("pictures to copy"),
            pasteCase.fileName,
        );
        writeLargeJpeg(source, {
            ...pasteCase.size,
            creator: pasteCase.creator,
        });
        expect(
            readImageFileSize(source),
            "test setup: the JPEG to copy has the size it was made with",
        ).toEqual(pasteCase.size);
        await pasteLargePicture(page, step, source, pasteCase);
    });

    test("a 10000x6871 TIFF becomes a PNG that fits and keeps its author [Test Case ID 287]", async ({
        page,
        step,
    }, testInfo) => {
        test.setTimeout(slowed(600000));
        const pasteCase: IPasteCase = {
            fileName: "heic2007a.tif",
            size: { width: 10000, height: 6871 },
            creator: "ESA/Hubble & NASA, Jonathan Test",
            expectedExtension: ".png",
        };
        const source = Path.join(
            testInfo.outputPath("pictures to copy"),
            pasteCase.fileName,
        );
        writeLargeTiff(source, {
            ...pasteCase.size,
            creator: pasteCase.creator,
        });
        await pasteLargePicture(page, step, source, pasteCase);
    });
});
