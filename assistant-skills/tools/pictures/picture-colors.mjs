#!/usr/bin/env node
// Measures the main colors of a book's pictures, so that an AI can choose colors that suit the book without looking at
// each picture. It needs Node 20 or later, and Microsoft Edge or Google Chrome. It only reads.

import path from "node:path";
import { toHex, toLab } from "../lib/colors.mjs";
import { runTool, ToolError } from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { measureBook, withBrowser } from "./browser.mjs";
import { openBooks } from "./sources.mjs";

const kUsage = `Measures the main colors of the pictures in a book, on the cover and the inside pages. It only reads.

  node picture-colors.mjs <book> [--json]

For each color: its exact value, how much of the pictures it covers, and how many of them have it. Black outlines,
white paper and greys are left out, and their share is given. Pictures on game pages do not count, if there are others. The strong colors come first, as they are
what a person remembers of a book. A color is one that is in the pictures, not an average.

These are the files as they are now. Exit code: 0 done, 1 could not measure.`;

/** Runs in the page: how often each color is in each picture that shows, as [{ pageId, counts: [[red, green, blue, count]] }]. */
export function countColors() {
    /* global document, getComputedStyle, DOMMatrix, DOMPoint */
    const kSide = 120; // Enough to find the colors, and quick.
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    pen.imageSmoothingEnabled = false; // Smoothing would make colors that the picture does not have.
    /** The part of the file that shows, each number a fraction of the picture's size, since Bloom crops by letting the frame hide the rest. */
    const partThatShows = (img) => {
        const whole = { left: 0, top: 0, right: 1, bottom: 1 };
        const frame = img.closest(
            ".bloom-imageContainer, .bloom-canvas-element",
        );
        if (!frame || getComputedStyle(frame).overflowX === "visible")
            return whole;
        const { transform, objectFit } = getComputedStyle(img);
        const box = { width: img.offsetWidth, height: img.offsetHeight };
        const middle = {
            x: img.offsetLeft + box.width / 2,
            y: img.offsetTop + box.height / 2,
        };
        if (img.offsetParent !== frame) {
            middle.x -= frame.offsetLeft + frame.clientLeft;
            middle.y -= frame.offsetTop + frame.clientTop;
        }
        // Where the corners of the frame are, from the middle of the picture before it was flipped or turned.
        const back = new DOMMatrix(transform).inverse();
        const [p, q] = [
            [0, 0],
            [frame.clientWidth, frame.clientHeight],
        ].map(([x, y]) =>
            back.transformPoint(new DOMPoint(x - middle.x, y - middle.y)),
        );
        // The picture may be smaller or larger than its box.
        const scales = [
            box.width / img.naturalWidth,
            box.height / img.naturalHeight,
        ];
        if (objectFit === "contain") scales.fill(Math.min(...scales));
        if (objectFit === "cover") scales.fill(Math.max(...scales));
        const place = (from, size) =>
            Math.min(1, Math.max(0, from / size + 0.5));
        const width = img.naturalWidth * scales[0];
        const height = img.naturalHeight * scales[1];
        return {
            left: place(Math.min(p.x, q.x), width),
            top: place(Math.min(p.y, q.y), height),
            right: place(Math.max(p.x, q.x), width),
            bottom: place(Math.max(p.y, q.y), height),
        };
    };
    const found = [];
    for (const page of document.querySelectorAll(".bloom-page")) {
        // The logos and license pictures of the other front and back pages say nothing about the book.
        if (
            page.matches(
                "[data-xmatter-page], .bloom-frontMatter, .bloom-backMatter",
            ) &&
            !page.matches(".frontCover, [data-xmatter-page=frontCover]")
        )
            continue;
        const shown = new Map(); // so that a picture that is twice on a page counts once
        const add = (url, part) => {
            // The flower stands for a picture that is still missing.
            if (/placeHolder[^/]*$/i.test(url)) return;
            if (part.right <= part.left || part.bottom <= part.top) return;
            shown.set(JSON.stringify([url, part]), { url, part });
        };
        for (const e of page.querySelectorAll("*")) {
            if (!e.getClientRects().length) continue;
            if (e.closest(".branding, [data-book*=branding], .licenseImage"))
                continue;
            if (e.localName === "img" && e.naturalWidth)
                add(e.currentSrc || e.src, partThatShows(e));
            const background = /^url\("(.+)"\)$/.exec(
                getComputedStyle(e).backgroundImage,
            );
            if (background && e.matches(".bloom-imageContainer"))
                add(background[1], { left: 0, top: 0, right: 1, bottom: 1 });
        }
        const isGame = page.matches("[data-activity], .bloom-interactive-page");
        for (const picture of shown.values())
            found.push({ pageId: page.id, isGame, ...picture });
    }
    // The buttons and pieces of a game often come from Bloom, so they count only when there is nothing else.
    const ofStory = found.filter((f) => !f.isGame);
    return Promise.all(
        (ofStory.length ? ofStory : found).map(
            async ({ pageId, url, part }) => {
                const image = new Image();
                image.src = url;
                try {
                    await image.decode();
                } catch {
                    return { pageId, counts: [] }; // a picture that is not there
                }
                const width = (part.right - part.left) * image.naturalWidth;
                const height = (part.bottom - part.top) * image.naturalHeight;
                const scale = Math.min(1, kSide / Math.max(width, height));
                canvas.width = Math.max(1, Math.round(width * scale));
                canvas.height = Math.max(1, Math.round(height * scale));
                pen.imageSmoothingEnabled = false;
                pen.drawImage(
                    image,
                    part.left * image.naturalWidth,
                    part.top * image.naturalHeight,
                    width,
                    height,
                    0,
                    0,
                    canvas.width,
                    canvas.height,
                );
                const { data } = pen.getImageData(
                    0,
                    0,
                    canvas.width,
                    canvas.height,
                );
                const counts = new Map();
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] < 128) continue; // transparent
                    const key =
                        (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                }
                return {
                    pageId,
                    counts: [...counts].map(([k, n]) => [
                        k >> 16,
                        (k >> 8) & 255,
                        k & 255,
                        n,
                    ]),
                };
            },
        ),
    );
}

/**
 * The main colors of some pictures: { colors: [{ color, share, pictures, isStrong, parts }], plain }. `parts` maps the index
 * of each picture that was counted to the part of it that has the color. `share` is the part of all
 * the pictures, each picture counting the same, and `plain` is the part that is black, white or grey.
 */
export function mainColors(pictures) {
    const kNear = 0.09; // Two colors nearer than this pass for shades of one.
    const shades = new Map();
    let plain = 0;
    const counted = pictures.filter((p) => p.counts.length);
    counted.forEach(({ counts }, index) => {
        const total = counts.reduce((sum, c) => sum + c[3], 0);
        for (const [r, g, b, n] of counts) {
            const part = n / total / counted.length;
            const lab = toLab([r, g, b]);
            // Navy is dark and still a color. Nobody sees a hue in what is darker than this.
            if (lab.strength < 0.035 || lab.l < 0.13) {
                plain += part;
                continue;
            }
            const key = [r, g, b].map((v) => v >> 3).join();
            if (!shades.has(key))
                shades.set(key, { share: 0, inPicture: new Map(), best: 0 });
            const shade = shades.get(key);
            shade.share += part;
            shade.inPicture.set(
                index,
                (shade.inPicture.get(index) ?? 0) + n / total,
            );
            if (part > shade.best)
                Object.assign(shade, { best: part, rgb: [r, g, b], lab });
        }
    });
    const groups = [];
    for (const shade of [...shades.values()].sort(
        (p, q) => q.share - p.share,
    )) {
        const near = groups.find(
            ({ lab }) =>
                Math.hypot(
                    lab.l - shade.lab.l,
                    lab.a - shade.lab.a,
                    lab.b - shade.lab.b,
                ) < kNear,
        );
        if (!near) {
            groups.push(shade);
            continue;
        }
        near.share += shade.share;
        for (const [index, part] of shade.inPicture)
            near.inPicture.set(index, (near.inPicture.get(index) ?? 0) + part);
    }
    const colors = groups
        .map(({ rgb, lab, share, inPicture }) => ({
            color: toHex(rgb),
            share,
            // A few dots in a picture are not a color that anybody notices there.
            pictures: [...inPicture.values()].filter((part) => part > 0.005)
                .length,
            isStrong: lab.strength > 0.1,
            parts: inPicture,
        }))
        .filter((c) => c.pictures && c.share > 0.004)
        .sort((p, q) => q.share - p.share);
    return { colors, plain, pictures: counted.length };
}

/**
 * The id of the page whose picture stands best for the colors of all of them, or undefined when they have none. A color
 * that a picture has as much of as the book does counts in full, and a strong one counts double.
 */
export function mostTypicalPage(pictures) {
    const counted = pictures.filter((p) => p.counts.length);
    const { colors } = mainColors(pictures);
    if (!colors.length) return undefined;
    const scores = counted.map((_, i) =>
        colors.reduce(
            (sum, { parts, share, isStrong }) =>
                sum +
                Math.min((parts.get(i) ?? 0) / share, 1) * (isStrong ? 2 : 1),
            0,
        ),
    );
    return counted[scores.indexOf(Math.max(...scores))].pageId;
}

const percent = (share) =>
    share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`;

async function main([given, ...others], options) {
    if (others.length) throw new ToolError(`Name one book.\n\n${kUsage}`);
    const result = await withBrowser(async (browser) => {
        const books = openBooks(given, path.join(browser.folder, "snapshot"));
        if (books.length !== 1)
            throw new ToolError(
                "Name one book, not a collection: colors belong to a book.",
            );
        const { found } = await measureBook(
            browser,
            books[0].folder(),
            {},
            countColors,
        );
        return { book: books[0].name, ...mainColors(found) };
    });
    if (options.json) {
        for (const c of result.colors) delete c.parts;
        console.log(JSON.stringify(result, null, 1));
        return;
    }
    const { book, colors, plain, pictures } = result;
    if (!colors.length) {
        console.log(
            `${book}: ${pictures ? "the pictures have no colors, only black, white and grey" : "no pictures"}.`,
        );
        return;
    }
    console.log(
        `${book}: ${pictures} pictures, ${percent(plain)} of them black, white or grey`,
    );
    for (const [title, isStrong] of [
        ["Strong colors", true],
        ["Quiet colors", false],
    ]) {
        const some = colors.filter((c) => c.isStrong === isStrong).slice(0, 7);
        if (some.length) console.log(`  ${title}`);
        for (const c of some)
            console.log(
                `    ${c.color}  ${percent(c.share)}, in ${c.pictures} of ${pictures} pictures`,
            );
    }
}

await runTool(
    import.meta.url,
    kUsage,
    { json: { type: "boolean" } },
    outsideSandbox(import.meta.url, main),
);
