// Pictures cropped in Edit are published to a BloomPUB cropped: the BloomPUB preview shows each one
// as Edit does, and the picture files the BloomPUB carries are the cropped pictures, not the
// originals. Publishing crops each file for real (ImageUtils.ReallyCropImages), from the sizes in
// the picture's and its box's style attributes, a code path that nothing but publishing uses.
//
// Automates the manual test "BL-15064 - Cropped images under French culture" (Test Case ID 710).
//
// The case runs with Windows set to French, where the decimal separator is a comma: before
// BL-15064 was fixed, Bloom read those style sizes with the machine's culture, failed, and
// published the pictures uncropped. Bloom now runs in the invariant culture whatever the machine's
// regional format is (UserCulture.UseInvariantCulture, BL-16981), so the Bloom this test launches
// crops exactly as it does on a French machine, and the unit tests' BLOOM_TEST_CULTURE sweep runs
// the crop code itself as a French user. The test therefore does not change the machine's culture,
// which would change it for everything else the developer runs.
//
// The case pastes pictures into the cover and three kinds of page and crops them "in various ways,
// including expand image to fill space". Here each slot gets a picture of its own, made by the test,
// and its own crop: the cover from the right and the top, the "Just an Image" page by "Expand image
// to fill space", the "Basic Text & Image" page from the bottom, and the "Image & Word" page from
// both sides. A picture is chosen through the image API rather than pasted: what is under test is
// what publishing does with the crop, and pasting has tests of its own.
//
// The case opens the saved .bloompub with a zip program. Saving one goes through a native save
// dialog that no test can dismiss (AUTOMATION-DEBT.md), so the test reads the files Bloom stages
// for the BloomPUB instead, which are what the .bloompub holds (stageBloomPub).

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    clickCanvasElementMenuItem,
    selectCanvasElement,
} from "../helpers/canvasElements";
import {
    chooseImageFile,
    cropImage,
    FIRST_IMAGE,
    makeJpegFile,
    readImageFileSize,
    type IPixelSize,
} from "../helpers/images";
import { getCanvasPictureFiles, getPageLayout } from "../helpers/pageLayout";
import { compareEncodedPictures } from "../helpers/paintedPixels";
import {
    isPublishedNameOf,
    selectPublishDestination,
    showBloomPubPreview,
    showPreviewPage,
    stageBloomPub,
} from "../helpers/publish";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "bloompub-cropped-images",
        languages: ["en"],
    },
});

/** "Expand image to fill space", in a picture's menu. */
const FILL_SPACE = "EditTab.Toolbox.ComicTool.Options.FillSpace";

/**
 * A cropped file may come out this many pixels away from the part of the picture Edit shows, in
 * each direction: Bloom rounds the crop's edges to whole pixels of the picture.
 */
const kCropTolerancePixels = 2;

/**
 * A crop must change the shape of what shows (its width over its height) by at least this share of
 * the whole picture's shape, so that a preview drawing the whole picture could not pass for one
 * drawing the cropped one.
 */
const kLeastShapeChange = 0.1;

/**
 * The preview may draw a picture this much (as a share) wider or narrower for its height than the
 * part Edit shows: what scaling a page to the device's screen leaves over.
 */
const kShapeTolerance = 0.02;

/** Each drag of a crop handle must take at least this share off what shows in its direction. */
const kLeastFurtherCrop = 0.05;

/**
 * The most the BloomPUB's file of a cropped picture may differ from that part of the original, as
 * the mean difference of a colour channel over every pixel (0 to 255): what re-encoding the JPEG
 * and rounding the crop's edges to whole pixels leave over. The right part differs by under one
 * level; the same part moved six pixels right and down differs by two or more.
 */
const kMostMeanColorDifference = 2;

/** One picture slot the test crops, and what it does there. */
interface ISlot {
    /** Names the slot in steps and failure messages. */
    what: string;
    /** The file the test makes for the slot, and its size. Each slot's picture is its own. */
    fileName: string;
    size: IPixelSize;
    /** Crops the picture on the page being edited. */
    crop: (page: Page) => Promise<void>;
}

const SLOTS: ISlot[] = [
    {
        what: "the front cover",
        fileName: "tc710-cover.jpg",
        size: { width: 640, height: 480 },
        crop: async (page) => {
            await cropFurther(page, "e", 120);
            await cropFurther(page, "n", 40);
        },
    },
    {
        what: 'the "Just an Image" page',
        fileName: "tc710-just-an-image.jpg",
        // Portrait, in a box wider than it is tall, so filling the box crops the top and bottom.
        size: { width: 480, height: 640 },
        crop: expandPictureToFillSpace,
    },
    {
        what: 'the "Basic Text & Image" page',
        fileName: "tc710-basic-text-and-image.jpg",
        size: { width: 720, height: 480 },
        crop: async (page) => {
            await cropFurther(page, "s", 50);
        },
    },
    {
        what: 'the "Image & Word" page',
        fileName: "tc710-image-and-word.jpg",
        size: { width: 600, height: 600 },
        crop: async (page) => {
            await cropFurther(page, "w", 40);
            await cropFurther(page, "e", 40);
        },
    },
];

/** The content pages the case adds, by their label in the Add Page dialog, in SLOTS' order. */
const CONTENT_PAGES = ["Just an Image", "Basic Text & Image", "Image & Word"];

/** A picture slot once its picture is cropped: where it is, and how much of the picture shows. */
interface ICroppedSlot extends ISlot {
    pageId: string;
    /** The part of the picture that Edit shows, in the picture's own pixels. */
    shownPart: IShownPart;
}

/** A part of a picture, in the picture's own pixels from its top left corner. */
interface IShownPart extends IPixelSize {
    x: number;
    y: number;
}

test("pictures cropped in Edit are cropped in the BloomPUB preview and in its files [Test Case ID 710]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));

    const pageIds = await step(
        'Make a Basic Book with a "Just an Image", a "Basic Text & Image" and an "Image & Word" page',
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            const coverId = (await getPages(page))[0].id;
            const contentIds: string[] = [];
            for (const label of CONTENT_PAGES)
                contentIds.push(await addPageAndGetId(page, label));
            return [coverId, ...contentIds];
        },
    );
    if (!pageIds) throw new Error("The book was not made.");

    const cropped: ICroppedSlot[] = [];
    for (const [index, slot] of SLOTS.entries()) {
        const croppedSlot = await step(
            `Put a picture on ${slot.what} and crop it`,
            async () => {
                const pageId = pageIds[index];
                const file = testInfo.outputPath(slot.fileName);
                await makeJpegFile(
                    page,
                    file,
                    slot.size.width,
                    slot.size.height,
                );
                await goToPage(page, pageId);
                await chooseImageFile(page, file);
                await slot.crop(page);
                const shownPart = await getShownPartOfPicture(page);
                expect(
                    shapeDifference(shape(shownPart), shape(slot.size)),
                    `test setup: the crop on ${slot.what} should change the shape of what shows ` +
                        `by at least ${kLeastShapeChange * 100}%; it shows ` +
                        `${shownPart.width}x${shownPart.height} of ${slot.size.width}x${slot.size.height}.`,
                ).toBeGreaterThanOrEqual(kLeastShapeChange);
                return { ...slot, pageId, shownPart };
            },
        );
        if (!croppedSlot) throw new Error(`${slot.what} was not cropped.`);
        cropped.push(croppedSlot);
    }

    const player = await step(
        "Publish the book as a BloomPUB and show it in the preview",
        async () => {
            await switchTab(page, "publish");
            await selectPublishDestination(page, "BloomPUB");
            return showBloomPubPreview(page);
        },
    );
    if (!player) throw new Error("The BloomPUB preview never opened.");

    for (const slot of cropped) {
        await step(
            `See the picture on ${slot.what} cropped in the preview as it is in Edit`,
            async () => {
                await showPreviewPage(player, slot.pageId);
                await waitForPicturesToLoad(player, slot.pageId);
                // A BloomPUB lays its pages out for the device's screen, not the book's paper, so
                // the picture is not where Edit has it. What must match is the shape of what shows.
                const pictures = (
                    await getPageLayout(player, slot.pageId)
                ).items.filter((item) => item.isPicture);
                expect(
                    pictures.length,
                    `The BloomPUB preview of ${slot.what} should show one picture`,
                ).toBe(1);
                const drawn = pictures[0].rect;
                expect(
                    shapeDifference(shape(drawn), shape(slot.shownPart)),
                    `The BloomPUB preview of ${slot.what} draws the picture ` +
                        `${drawn.width.toFixed(0)} wide for ${drawn.height.toFixed(0)} high; it ` +
                        `should have the shape of the ${slot.shownPart.width}x${slot.shownPart.height} ` +
                        `part that Edit shows, not of the ${slot.size.width}x${slot.size.height} picture.`,
                ).toBeLessThanOrEqual(kShapeTolerance);
                const shown = await getCanvasPictureFiles(player, slot.pageId);
                expect(
                    shown.length === 1 &&
                        isPublishedNameOf(shown[0], slot.fileName),
                    `The BloomPUB preview of ${slot.what} should show its picture, ` +
                        `${slot.fileName}; it shows ${JSON.stringify(shown)}.`,
                ).toBe(true);
            },
        );
    }

    const staged = await step(
        "Stage the BloomPUB's files, as the .bloompub holds them",
        async () => stageBloomPub(page),
    );
    if (!staged) throw new Error("The BloomPUB was never staged.");

    await step(
        "Check that each picture file in the BloomPUB is the cropped picture, not the original",
        async () => {
            for (const slot of cropped) {
                const originalFile = testInfo.outputPath(slot.fileName);
                const original = readImageFileSize(originalFile);
                const publishedFile = getStagedPictureFile(
                    staged,
                    slot.fileName,
                );
                const published = readImageFileSize(publishedFile);
                const off = Math.max(
                    Math.abs(published.width - slot.shownPart.width),
                    Math.abs(published.height - slot.shownPart.height),
                );
                expect(
                    off,
                    `The BloomPUB's file for ${slot.what} is ${published.width}x${published.height}; ` +
                        `it should be the ${slot.shownPart.width}x${slot.shownPart.height} part of the ` +
                        `${original.width}x${original.height} picture that Edit shows.`,
                ).toBeLessThanOrEqual(kCropTolerancePixels);
                // The right part of the picture, not just a part of the right size.
                const comparison = await compareEncodedPictures(
                    page,
                    fs.readFileSync(publishedFile),
                    await cutFromPicture(page, originalFile, {
                        ...slot.shownPart,
                        width: published.width,
                        height: published.height,
                    }),
                );
                expect(
                    comparison.meanColorDifference,
                    `The BloomPUB's file for ${slot.what} should show the part of the picture that ` +
                        `Edit shows, which starts ${slot.shownPart.x} pixels from its left and ` +
                        `${slot.shownPart.y} from its top.`,
                ).toBeLessThanOrEqual(kMostMeanColorDifference);
            }
        },
    );
});

/**
 * Select the picture of the page being edited and choose "Expand image to fill space" in its menu,
 * then wait until the picture covers its whole box.
 */
async function expandPictureToFillSpace(page: Page): Promise<void> {
    // The picture a page's picture box shows is its first canvas element.
    await selectCanvasElement(page, 0);
    await clickCanvasElementMenuItem(page, FILL_SPACE);
    const coversBox = () =>
        editablePageFrame(page)
            .locator(".bloom-canvas")
            .first()
            .evaluate((canvasBox) => {
                const box = canvasBox.getBoundingClientRect();
                const picture = canvasBox
                    .querySelector(".bloom-canvas-element img")
                    ?.getBoundingClientRect();
                if (!picture) return false;
                return (
                    picture.left <= box.left + 1 &&
                    picture.top <= box.top + 1 &&
                    picture.right >= box.right - 1 &&
                    picture.bottom >= box.bottom - 1
                );
            });
    await expect
        .poll(coversBox, {
            timeout: slowed(30000),
            message:
                "After Expand image to fill space, the picture should cover its whole box.",
        })
        .toBe(true);
}

/**
 * The size, in the picture's own pixels, of the part of the first picture on the page being edited
 * that Edit shows: the part inside the canvas element that holds it, which hides the rest of a
 * cropped picture. Read once the crop has settled.
 */
async function getShownPartOfPicture(page: Page): Promise<IShownPart> {
    const image = editablePageFrame(page).locator(FIRST_IMAGE).first();
    const read = () =>
        image.evaluate((element) => {
            const img = element as HTMLImageElement;
            const picture = img.getBoundingClientRect();
            const box = img
                .closest(".bloom-canvas-element")!
                .getBoundingClientRect();
            const shownLeft = Math.max(picture.left, box.left);
            const shownTop = Math.max(picture.top, box.top);
            const shownWidth = Math.min(picture.right, box.right) - shownLeft;
            const shownHeight = Math.min(picture.bottom, box.bottom) - shownTop;
            return {
                x: Math.round(
                    (img.naturalWidth * (shownLeft - picture.left)) /
                        picture.width,
                ),
                y: Math.round(
                    (img.naturalHeight * (shownTop - picture.top)) /
                        picture.height,
                ),
                width: Math.round(
                    (img.naturalWidth * shownWidth) / picture.width,
                ),
                height: Math.round(
                    (img.naturalHeight * shownHeight) / picture.height,
                ),
            };
        });
    let shown = await read();
    await expect
        .poll(
            async () => {
                const previous = JSON.stringify(shown);
                shown = await read();
                return JSON.stringify(shown) === previous;
            },
            {
                timeout: slowed(30000),
                message: "The cropped picture in Edit never stopped changing.",
            },
        )
        .toBe(true);
    return shown;
}

/**
 * Crop the first picture on the page being edited by `pixels` from one side, as cropImage does, and
 * check that this drag took more off that side and left the opposite side where it was: cropImage
 * itself waits only until the picture is cropped, which a picture already cropped on another side
 * is.
 */
async function cropFurther(
    page: Page,
    side: "n" | "s" | "e" | "w",
    pixels: number,
): Promise<void> {
    const before = await getShownPartOfPicture(page);
    await cropImage(page, side, pixels);
    const after = await getShownPartOfPicture(page);
    // The edges of what shows, in the picture's pixels, by side.
    const edges = (part: IShownPart) => ({
        w: part.x,
        e: part.x + part.width,
        n: part.y,
        s: part.y + part.height,
    });
    const opposite = { n: "s", s: "n", e: "w", w: "e" } as const;
    const length = side === "e" || side === "w" ? "width" : "height";
    const inward = side === "w" || side === "n" ? 1 : -1;
    const described =
        `what shows went from ${before.width}x${before.height} at (${before.x}, ${before.y}) ` +
        `to ${after.width}x${after.height} at (${after.x}, ${after.y}).`;
    expect(
        (edges(after)[side] - edges(before)[side]) * inward,
        `test setup: dragging the picture's ${side} handle should crop that side further; ${described}`,
    ).toBeGreaterThan(before[length] * kLeastFurtherCrop);
    expect(
        Math.abs(edges(after)[opposite[side]] - edges(before)[opposite[side]]),
        `test setup: dragging the picture's ${side} handle should leave the ${opposite[side]} side ` +
            `where it was; ${described}`,
    ).toBeLessThanOrEqual(kCropTolerancePixels);
}

/** The file in a staged BloomPUB (see stageBloomPub) that carries the book's picture `fileName`. */
function getStagedPictureFile(stagedFolder: string, fileName: string): string {
    const pictures = fs
        .readdirSync(stagedFolder)
        .filter((name) => /\.(jpe?g|png)$/i.test(name));
    const matches = pictures.filter((name) =>
        isPublishedNameOf(name, fileName),
    );
    expect(
        matches,
        `The staged BloomPUB should have one picture that could be ${fileName}; it has ` +
            `${pictures.join(", ")}.`,
    ).toHaveLength(1);
    return Path.join(stagedFolder, matches[0]);
}

/**
 * The part `region` of the picture in the file at `filePath`, as PNG bytes. It is cut by the
 * browser in `page`, since Node has no picture decoder. A region that reaches a pixel or two past
 * the picture's right or bottom edge, as rounding can make it, is moved back inside.
 */
async function cutFromPicture(
    page: Page,
    filePath: string,
    region: IShownPart,
): Promise<Buffer> {
    const base64 = await page.evaluate(
        async ({ source, region }) => {
            const bytes = Uint8Array.from(atob(source), (c) => c.charCodeAt(0));
            const bitmap = await createImageBitmap(new Blob([bytes]));
            const x = Math.max(
                0,
                Math.min(region.x, bitmap.width - region.width),
            );
            const y = Math.max(
                0,
                Math.min(region.y, bitmap.height - region.height),
            );
            const canvas = new OffscreenCanvas(region.width, region.height);
            canvas
                .getContext("2d")!
                .drawImage(
                    bitmap,
                    x,
                    y,
                    region.width,
                    region.height,
                    0,
                    0,
                    region.width,
                    region.height,
                );
            const blob = await canvas.convertToBlob({ type: "image/png" });
            const out = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (let i = 0; i < out.length; i += 0x8000)
                binary += String.fromCharCode(...out.subarray(i, i + 0x8000));
            return btoa(binary);
        },
        { source: fs.readFileSync(filePath).toString("base64"), region },
    );
    return Buffer.from(base64, "base64");
}

/** The shape of a width and height: the width over the height. */
function shape(size: { width: number; height: number }): number {
    return size.width / size.height;
}

/** How far apart two shapes are, as a share of the second. */
function shapeDifference(actual: number, expected: number): number {
    return Math.abs(actual - expected) / expected;
}

/**
 * Wait until every picture on the page with id `pageId` in `frame` is there to be measured: each
 * <img> loaded, and each picture that a BloomPUB draws as its box's background-image given its
 * source (Bloom Player fills those in lazily, as their page comes near).
 */
async function waitForPicturesToLoad(
    frame: Frame,
    pageId: string,
): Promise<void> {
    await expect
        .poll(
            () =>
                frame.evaluate((id) => {
                    const bookPage = document.getElementById(id);
                    if (!bookPage) return [`(no page "${id}")`];
                    const images = [
                        ...bookPage.querySelectorAll<HTMLImageElement>(
                            ".bloom-canvas img",
                        ),
                    ];
                    const backgrounds = [
                        ...bookPage.querySelectorAll(
                            ".bloom-background-image-in-style-attr",
                        ),
                    ];
                    if (images.length + backgrounds.length === 0)
                        return ["(the page has no pictures)"];
                    return [
                        ...images.filter(
                            (picture) =>
                                !picture.complete || picture.naturalWidth === 0,
                        ),
                        ...backgrounds.filter(
                            (box) =>
                                !getComputedStyle(
                                    box,
                                ).backgroundImage.startsWith("url("),
                        ),
                    ].map((picture) => picture.outerHTML.slice(0, 200));
                }, pageId),
            {
                timeout: slowed(30000),
                message: `These pictures on page "${pageId}" never finished loading.`,
            },
        )
        .toEqual([]);
}
