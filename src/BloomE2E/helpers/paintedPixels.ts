// Read the colours of pixels: those of a picture file, and those the browser actually paints where
// an <img> is shown, which is the picture composited over whatever is behind it.
//
// A primitive: surface modules give the locator of the picture, and these read it. Node has no
// image decoder or encoder, so the pictures are decoded and drawn in the browser.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

/** A pixel's colour, each channel 0 to 255. */
export interface IRgba {
    r: number;
    g: number;
    b: number;
    a: number;
}

/** A point in a picture, as a fraction of its width and height, with a name for messages. */
export interface IPicturePoint {
    name: string;
    x: number;
    y: number;
}

export const kOpaqueWhite: IRgba = { r: 255, g: 255, b: 255, a: 255 };
export const kOpaqueBlack: IRgba = { r: 0, g: 0, b: 0, a: 255 };

/** A colour as "rgba(r, g, b, a)", for messages. */
export function describeRgba(color: IRgba): string {
    return `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`;
}

/** True when no channel of `actual` is further than `tolerance` from that of `expected`. */
export function isRgbaClose(
    actual: IRgba,
    expected: IRgba,
    tolerance: number,
): boolean {
    return (
        Math.abs(actual.r - expected.r) <= tolerance &&
        Math.abs(actual.g - expected.g) <= tolerance &&
        Math.abs(actual.b - expected.b) <= tolerance &&
        Math.abs(actual.a - expected.a) <= tolerance
    );
}

/**
 * Write a square PNG of `size` pixels to `filePath`: opaque white, with an opaque black square
 * over its middle third. It has only those two colours and no anti-aliasing, so Bloom takes it for
 * line art (ImageUtils.ShouldMakeBackgroundTransparent) and makes its white transparent wherever
 * it shows line art on a coloured page.
 */
export async function makeBlackSquareOnWhitePng(
    page: Page,
    filePath: string,
    size: number,
): Promise<void> {
    const base64 = await page.evaluate(async (size) => {
        const canvas = new OffscreenCanvas(size, size);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#FFFFFF";
        context.fillRect(0, 0, size, size);
        context.fillStyle = "#000000";
        const from = Math.round(size / 3);
        const to = Math.round((2 * size) / 3);
        context.fillRect(from, from, to - from, to - from);
        const blob = await canvas.convertToBlob({ type: "image/png" });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000)
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(binary);
    }, size);
    fs.mkdirSync(Path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

/**
 * Write a PNG of `width` by `height` pixels to `filePath`, every pixel the opaque `color`. With no
 * white in it, Bloom shows it as it is (no part made transparent), so it is a picture whose colour
 * is easy to find again in anything made from it, such as a thumbnail.
 */
export async function makeSolidColorPng(
    page: Page,
    filePath: string,
    width: number,
    height: number,
    color: IRgba,
): Promise<void> {
    const base64 = await page.evaluate(
        async ({ width, height, color }) => {
            const canvas = new OffscreenCanvas(width, height);
            const context = canvas.getContext("2d")!;
            context.fillStyle = `rgb(${color.r}, ${color.g}, ${color.b})`;
            context.fillRect(0, 0, width, height);
            const blob = await canvas.convertToBlob({ type: "image/png" });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000)
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return btoa(binary);
        },
        { width, height, color },
    );
    fs.mkdirSync(Path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

/**
 * Write a PNG of `width` by `height` pixels to `filePath` made of vertical stripes of equal width,
 * one of each of `colors`, left to right, every pixel opaque. With no white in it, Bloom shows it as
 * it is, so the colour painted at the middle of each stripe can be read back.
 */
export async function makeVerticalStripesPng(
    page: Page,
    filePath: string,
    width: number,
    height: number,
    colors: IRgba[],
): Promise<void> {
    const base64 = await page.evaluate(
        async ({ width, height, colors }) => {
            const canvas = new OffscreenCanvas(width, height);
            const context = canvas.getContext("2d")!;
            colors.forEach((color, index) => {
                const from = Math.round((index * width) / colors.length);
                const to = Math.round(((index + 1) * width) / colors.length);
                context.fillStyle = `rgb(${color.r}, ${color.g}, ${color.b})`;
                context.fillRect(from, 0, to - from, height);
            });
            const blob = await canvas.convertToBlob({ type: "image/png" });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000)
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return btoa(binary);
        },
        { width, height, colors },
    );
    fs.mkdirSync(Path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

/**
 * Write a PNG of `width` by `height` pixels to `filePath` that looks to Bloom like a photograph
 * saved as a PNG: opaque, a smooth gradient of colour with fine grain over it, as a camera's
 * picture has. Grain is what PNG compresses worst and JPEG best, so the file is several times
 * larger than a JPEG of the same picture, and Bloom shows and publishes it as a JPEG
 * (ImageUtils.TryChangeFormatToJpegIfHelpful). Over the gradient, a checkerboard of sharp-edged
 * squares in the opposite colour (24 pixels square, every other 40-pixel cell) lets a comparison
 * tell the picture from a crop or shift of it: moving their edges by even a pixel or two changes
 * far more pixels than a JPEG's error does. The pixels are written exactly (putImageData, with a
 * fixed sequence of grain), so the file is the same on every machine.
 */
export async function makePhotoLikePng(
    page: Page,
    filePath: string,
    width: number,
    height: number,
): Promise<void> {
    const base64 = await page.evaluate(
        async ({ width, height }) => {
            const pixels = new ImageData(width, height);
            let seed = 266;
            const grain = () => {
                seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
                return (seed / 4294967296 - 0.5) * 16;
            };
            for (let y = 0; y < height; y++)
                for (let x = 0; x < width; x++) {
                    const gradient = [
                        90 + (120 * x) / width,
                        60 + (140 * y) / height,
                        200 - (120 * (x + y)) / (width + height),
                    ];
                    const inSquare =
                        (Math.floor(x / 40) + Math.floor(y / 40)) % 2 === 0 &&
                        x % 40 >= 8 &&
                        x % 40 < 32 &&
                        y % 40 >= 8 &&
                        y % 40 < 32;
                    const i = (y * width + x) * 4;
                    for (let c = 0; c < 3; c++)
                        pixels.data[i + c] =
                            (inSquare ? 255 - gradient[c] : gradient[c]) +
                            grain();
                    pixels.data[i + 3] = 255;
                }
            const canvas = new OffscreenCanvas(width, height);
            canvas.getContext("2d")!.putImageData(pixels, 0, 0);
            const blob = await canvas.convertToBlob({ type: "image/png" });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000)
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return btoa(binary);
        },
        { width, height },
    );
    fs.mkdirSync(Path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
}

/**
 * How two encoded pictures (PNG or JPEG bytes) compare once decoded: the size of each, and, when
 * the sizes match:
 * - `meanColorDifference`: the mean difference of their red, green and blue channels over every
 *   pixel (0 for the same colours, up to 255);
 * - `largestBlockColorDifference`: the largest difference, in any channel, between the average
 *   colours of the same 8x8 block of pixels in the two (0 to 255). A JPEG keeps each block's
 *   average colour closely, so a high-quality JPEG of a picture differs from it here by about one
 *   level, while the same picture moved by a pixel, with sharp edges in it, differs by tens;
 * - `maxOpacityDifference`: the largest difference of opacity at any pixel (0 to 255).
 */
export async function compareEncodedPictures(
    page: Page,
    first: Buffer,
    second: Buffer,
): Promise<{
    firstSize: { width: number; height: number };
    secondSize: { width: number; height: number };
    meanColorDifference: number | undefined;
    largestBlockColorDifference: number | undefined;
    maxOpacityDifference: number | undefined;
}> {
    return page.evaluate(
        async ({ first, second }) => {
            const decode = async (base64: string) => {
                const binary = atob(base64);
                const data = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++)
                    data[i] = binary.charCodeAt(i);
                const bitmap = await createImageBitmap(new Blob([data]));
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const context = canvas.getContext("2d")!;
                context.drawImage(bitmap, 0, 0);
                return context.getImageData(0, 0, bitmap.width, bitmap.height);
            };
            const a = await decode(first);
            const b = await decode(second);
            let meanColorDifference: number | undefined;
            let largestBlockColorDifference: number | undefined;
            let maxOpacityDifference: number | undefined;
            if (a.width === b.width && a.height === b.height) {
                let total = 0;
                maxOpacityDifference = 0;
                for (let i = 0; i < a.data.length; i += 4) {
                    for (let c = 0; c < 3; c++)
                        total += Math.abs(a.data[i + c] - b.data[i + c]);
                    maxOpacityDifference = Math.max(
                        maxOpacityDifference,
                        Math.abs(a.data[i + 3] - b.data[i + 3]),
                    );
                }
                meanColorDifference = total / ((a.data.length / 4) * 3);
                const block = 8;
                largestBlockColorDifference = 0;
                for (let top = 0; top + block <= a.height; top += block)
                    for (let left = 0; left + block <= a.width; left += block)
                        for (let c = 0; c < 3; c++) {
                            let sum = 0;
                            for (let y = top; y < top + block; y++)
                                for (let x = left; x < left + block; x++) {
                                    const i = (y * a.width + x) * 4 + c;
                                    sum += a.data[i] - b.data[i];
                                }
                            largestBlockColorDifference = Math.max(
                                largestBlockColorDifference,
                                Math.abs(sum) / (block * block),
                            );
                        }
            }
            return {
                firstSize: { width: a.width, height: a.height },
                secondSize: { width: b.width, height: b.height },
                meanColorDifference,
                largestBlockColorDifference,
                maxOpacityDifference,
            };
        },
        { first: first.toString("base64"), second: second.toString("base64") },
    );
}

/**
 * How two screenshots of the same thing differ, ignoring a move of up to `maxShift` pixels: a
 * pixel of either one counts as different only when no pixel within `maxShift` of the same place in
 * the other one is within `tolerance` of it in every colour channel (0 to 255). Returns how many
 * pixels differ and the box that holds them, or `sizeDiffers` when the two are not the same size.
 *
 * A screenshot taken after Bloom recomputes where a picture or box goes (in fractions of a pixel)
 * can be the same picture a pixel to one side; compared pixel by pixel, every edge of a line drawing
 * then counts as changed, though nobody would see a difference. A real change (a fill that turned
 * black, text that moved a line) is not within a pixel or two of anything like it.
 */
export async function compareScreenshotsAllowingSmallShifts(
    page: Page,
    first: Buffer,
    second: Buffer,
    maxShift = 2,
    tolerance = 48,
): Promise<{
    sizeDiffers: boolean;
    differingPixels: number;
    box?: { left: number; top: number; right: number; bottom: number };
}> {
    return page.evaluate(
        async ({ first, second, maxShift, tolerance }) => {
            const decode = async (base64: string) => {
                const binary = atob(base64);
                const data = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++)
                    data[i] = binary.charCodeAt(i);
                const bitmap = await createImageBitmap(new Blob([data]));
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const context = canvas.getContext("2d")!;
                context.drawImage(bitmap, 0, 0);
                return context.getImageData(0, 0, bitmap.width, bitmap.height);
            };
            const a = await decode(first);
            const b = await decode(second);
            if (a.width !== b.width || a.height !== b.height)
                return { sizeDiffers: true, differingPixels: -1 };
            const { width, height } = a;
            let differingPixels = 0;
            let [left, top, right, bottom] = [width, height, -1, -1];
            const countUnmatched = (x: ImageData, y: ImageData) => {
                for (let py = 0; py < height; py++)
                    for (let px = 0; px < width; px++) {
                        const i = (py * width + px) * 4;
                        // The same place first: on a page that has not moved, nearly every pixel
                        // matches there, which spares the search around it.
                        let matched =
                            Math.abs(x.data[i] - y.data[i]) <= tolerance &&
                            Math.abs(x.data[i + 1] - y.data[i + 1]) <=
                                tolerance &&
                            Math.abs(x.data[i + 2] - y.data[i + 2]) <=
                                tolerance;
                        for (
                            let dy = -maxShift;
                            dy <= maxShift && !matched;
                            dy++
                        )
                            for (
                                let dx = -maxShift;
                                dx <= maxShift && !matched;
                                dx++
                            ) {
                                const qx = px + dx;
                                const qy = py + dy;
                                if (
                                    qx < 0 ||
                                    qy < 0 ||
                                    qx >= width ||
                                    qy >= height
                                )
                                    continue;
                                const j = (qy * width + qx) * 4;
                                matched =
                                    Math.abs(x.data[i] - y.data[j]) <=
                                        tolerance &&
                                    Math.abs(x.data[i + 1] - y.data[j + 1]) <=
                                        tolerance &&
                                    Math.abs(x.data[i + 2] - y.data[j + 2]) <=
                                        tolerance;
                            }
                        if (matched) continue;
                        differingPixels++;
                        left = Math.min(left, px);
                        top = Math.min(top, py);
                        right = Math.max(right, px);
                        bottom = Math.max(bottom, py);
                    }
            };
            countUnmatched(a, b);
            countUnmatched(b, a);
            return differingPixels
                ? {
                      sizeDiffers: false,
                      differingPixels,
                      box: { left, top, right, bottom },
                  }
                : { sizeDiffers: false, differingPixels };
        },
        {
            first: first.toString("base64"),
            second: second.toString("base64"),
            maxShift,
            tolerance,
        },
    );
}

/** The colours of a PNG or JPEG file's pixels at each of `points`. */
export async function readImageFileColors(
    page: Page,
    filePath: string,
    points: IPicturePoint[],
): Promise<IRgba[]> {
    return readEncodedImageColors(page, fs.readFileSync(filePath), points);
}

/**
 * The colours the browser paints at each of `points` of the picture an <img> shows: the picture
 * over whatever is behind it, and under anything drawn over it. Waits for the picture to load.
 *
 * Each point is scrolled to the middle of the <img>'s frame and its pixel is taken from a
 * screenshot of the window, so a point below the window, or under the suite's step caption at the
 * bottom of a small window, is still read. The points are fractions of the picture as drawn: the
 * <img> must stretch its picture over its box (object-fit "fill") or fit it inside, centred and
 * keeping its shape (object-fit "contain"); this throws for any other fit.
 */
export async function readPaintedPictureColors(
    page: Page,
    picture: Locator,
    points: IPicturePoint[],
): Promise<IRgba[]> {
    await picture.waitFor({ state: "visible", timeout: slowed(30000) });
    await picture.evaluate(
        (img) =>
            (img as HTMLImageElement).decode().catch(() => {
                throw new Error(
                    `The picture ${(img as HTMLImageElement).src} did not load.`,
                );
            }),
        undefined,
        { timeout: slowed(30000) },
    );
    const content = await picture.evaluate((element) => {
        const img = element as HTMLImageElement;
        const style = getComputedStyle(img);
        if (style.objectFit === "fill")
            return { left: 0, top: 0, width: 1, height: 1 };
        // Only a centred "contain" is mapped below; any other fit or position would put the
        // points somewhere else in the picture.
        if (style.objectFit !== "contain" || style.objectPosition !== "50% 50%")
            throw new Error(
                `readPaintedPictureColors handles object-fit "fill" and a centred "contain", ` +
                    `not object-fit "${style.objectFit}" at "${style.objectPosition}".`,
            );
        const scale = Math.min(
            img.clientWidth / img.naturalWidth,
            img.clientHeight / img.naturalHeight,
        );
        const width = (img.naturalWidth * scale) / img.clientWidth;
        const height = (img.naturalHeight * scale) / img.clientHeight;
        return { left: (1 - width) / 2, top: (1 - height) / 2, width, height };
    });

    const colors: IRgba[] = [];
    for (const point of points) {
        const fraction = {
            x: content.left + point.x * content.width,
            y: content.top + point.y * content.height,
        };
        await picture.evaluate((img, fraction) => {
            img.scrollIntoView({ block: "center" });
            const box = img.getBoundingClientRect();
            window.scrollBy(
                0,
                box.top + fraction.y * box.height - window.innerHeight / 2,
            );
        }, fraction);
        const box = await picture.boundingBox();
        if (!box)
            throw new Error(
                `The picture has no box on screen when reading its ${point.name}.`,
            );
        const shot = await page.screenshot({
            clip: {
                x: Math.floor(box.x + fraction.x * box.width),
                y: Math.floor(box.y + fraction.y * box.height),
                width: 1,
                height: 1,
            },
        });
        const [color] = await readEncodedImageColors(page, shot, [
            { name: point.name, x: 0.5, y: 0.5 },
        ]);
        colors.push(color);
    }
    return colors;
}

/**
 * The colour the browser paints at `point` of the window, in the page's own coordinates (where
 * page.mouse goes): everything there composited, whatever lies in front. Taken from a screenshot
 * of that one pixel, so the point must be inside the window; this throws when it is not.
 */
export async function readPaintedColorAt(
    page: Page,
    point: { x: number; y: number },
): Promise<IRgba> {
    const window = await page.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
    }));
    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    if (x < 0 || y < 0 || x >= window.width || y >= window.height)
        throw new Error(
            `The point (${x}, ${y}) is outside the window (${window.width} x ${window.height}), ` +
                `so no screenshot shows it.`,
        );
    const shot = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
    const [color] = await readEncodedImageColors(page, shot, [
        { name: `(${x}, ${y})`, x: 0.5, y: 0.5 },
    ]);
    return color;
}

/** The background colour an element is drawn with, as its computed style gives it. */
export async function readBackgroundColor(element: Locator): Promise<IRgba> {
    return element.evaluate((e) => {
        const probe = document.createElement("canvas").getContext("2d")!;
        probe.fillStyle = getComputedStyle(e).backgroundColor;
        probe.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
        return { r, g, b, a };
    });
}

/** Every pixel of a decoded picture, row by row, four channels (r, g, b, a) each. */
export interface IDecodedPicture {
    width: number;
    height: number;
    /** The channels, 0 to 255: pixel (x, y) starts at index (y * width + x) * 4. */
    data: number[];
}

/** The colour of pixel (x, y) of a decoded picture. */
export function pixelOf(picture: IDecodedPicture, x: number, y: number): IRgba {
    const i = (y * picture.width + x) * 4;
    const d = picture.data;
    return { r: d[i], g: d[i + 1], b: d[i + 2], a: d[i + 3] };
}

/**
 * Every pixel of a PNG or JPEG picture, from its encoded bytes. Meant for small pictures, such as
 * a screenshot of one control: the pixels come back as a plain array.
 */
export async function readEncodedImagePixels(
    page: Page,
    bytes: Buffer,
): Promise<IDecodedPicture> {
    return page.evaluate(
        async ({ base64 }) => {
            const binary = atob(base64);
            const encoded = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++)
                encoded[i] = binary.charCodeAt(i);
            const bitmap = await createImageBitmap(new Blob([encoded]));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            const context = canvas.getContext("2d")!;
            context.drawImage(bitmap, 0, 0);
            const data = context.getImageData(
                0,
                0,
                bitmap.width,
                bitmap.height,
            ).data;
            return {
                width: bitmap.width,
                height: bitmap.height,
                data: Array.from(data),
            };
        },
        { base64: bytes.toString("base64") },
    );
}

/** The colours of a PNG or JPEG picture's pixels at each of `points`, from its encoded bytes. */
export async function readEncodedImageColors(
    page: Page,
    bytes: Buffer,
    points: IPicturePoint[],
): Promise<IRgba[]> {
    return page.evaluate(
        async ({ base64, points }) => {
            const binary = atob(base64);
            const data = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++)
                data[i] = binary.charCodeAt(i);
            const bitmap = await createImageBitmap(new Blob([data]));
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            const context = canvas.getContext("2d")!;
            context.drawImage(bitmap, 0, 0);
            return points.map((p) => {
                const x = Math.min(
                    bitmap.width - 1,
                    Math.floor(p.x * bitmap.width),
                );
                const y = Math.min(
                    bitmap.height - 1,
                    Math.floor(p.y * bitmap.height),
                );
                const [r, g, b, a] = context.getImageData(x, y, 1, 1).data;
                return { r, g, b, a };
            });
        },
        { base64: bytes.toString("base64"), points },
    );
}
