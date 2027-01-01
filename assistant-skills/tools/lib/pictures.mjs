// What the tools know about picture files: their size in dots, the credit inside them, and how large
// they are on a page.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { readBook as readBookModel } from "../compare/book-model.mjs";
import { attr, attrEdit, bookFile, closest, has, readText } from "./books.mjs";
import { escapeHtml, unescapeXml } from "./command.mjs";
import { crc32 } from "./crc32.mjs";

/** Images that Bloom supplies when a book lacks them. */
export const isPlaceholder = (src) =>
    /(^|\/)placeHolder[^/]*\.(png|svg)$/i.test(src);

// ---- the parts of a file ----

export const isPng = (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47;
const isJpeg = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8;

function pngChunks(png) {
    const list = [];
    for (let at = 8; at + 12 <= png.length; ) {
        const end = at + 12 + png.readUInt32BE(at);
        if (end > png.length) break; // Cut off. Show what there is.
        list.push({
            type: png.toString("latin1", at + 4, at + 8),
            bytes: png.subarray(at, end),
        });
        at = end;
    }
    return list;
}

/** The segments before a JPEG's picture data, and the rest. */
function jpegSegments(jpeg) {
    const segments = [];
    let at = 2;
    while (at + 4 <= jpeg.length && jpeg[at] === 0xff) {
        const marker = jpeg[at + 1];
        if (marker === 0xff)
            at++; // a fill byte
        else if (marker === 0xda) break;
        else {
            const end = at + 2 + jpeg.readUInt16BE(at + 2);
            segments.push({ marker, bytes: jpeg.subarray(at, end) });
            at = end;
        }
    }
    return { segments, rest: jpeg.subarray(at) };
}

const jpegFrame = (jpeg) =>
    jpegSegments(jpeg).segments.find(
        ({ marker }) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker),
    );

/** Whether a picture has the four colors of a printer. A browser shows it right, and Bloom's picture program changes its colors. */
export const isForPrinter = (bytes) => isJpeg(bytes) && jpegFrame(bytes)?.bytes[9] === 4;

/** Size in dots: { width, height }, or undefined for a drawing (svg) or a type that is not known here. */
export function pictureSize(bytes) {
    if (isPng(bytes))
        return {
            width: bytes.readUInt32BE(16),
            height: bytes.readUInt32BE(20),
        };
    if (isJpeg(bytes)) {
        const frame = jpegFrame(bytes);
        return (
            frame && {
                width: frame.bytes.readUInt16BE(7),
                height: frame.bytes.readUInt16BE(5),
            }
        );
    }
    if (bytes.toString("latin1", 0, 3) === "GIF")
        return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
    return undefined;
}

// ---- the credit inside a file ----

const kXmpKeyword = "XML:com.adobe.xmp\0";
const kXmpHeader = "http://ns.adobe.com/xap/1.0/\0";
const isXmpChunk = (c) =>
    c.type === "iTXt" && c.bytes.toString("latin1", 8, 8 + kXmpKeyword.length) === kXmpKeyword;
const isXmpSegment = (s) =>
    s.marker === 0xe1 && s.bytes.toString("latin1", 4, 4 + kXmpHeader.length) === kXmpHeader;

/** The XMP text in a picture file, where Bloom keeps the credit, or "". */
export function readXmp(bytes) {
    if (isPng(bytes)) {
        const chunk = pngChunks(bytes).find(isXmpChunk);
        if (!chunk) return "";
        const inside = chunk.bytes.subarray(8 + kXmpKeyword.length, chunk.bytes.length - 4);
        const isCompressed = inside[0] === 1;
        // After two flags come a language and a translated keyword, each ending in a zero.
        const text = inside.subarray(inside.indexOf(0, inside.indexOf(0, 2) + 1) + 1);
        return (isCompressed ? zlib.inflateSync(text) : text).toString("utf8");
    }
    if (isJpeg(bytes)) {
        const segment = jpegSegments(bytes).segments.find(isXmpSegment);
        return segment ? segment.bytes.toString("utf8", 4 + kXmpHeader.length) : "";
    }
    return "";
}

/** The credit inside a picture file: { artist, copyright, license }, each "" when it is not there. */
export function readCredit(bytes) {
    const xmp = readXmp(bytes);
    const listed = (name) =>
        [
            ...(xmp.match(new RegExp(`<${name}[\\s>][\\s\\S]*?</${name}>`))?.[0] ?? "").matchAll(
                /<rdf:li[^>]*>([^<]*)</g,
            ),
        ]
            .map((m) => unescapeXml(m[1]).trim())
            .filter(Boolean)
            .join("; ");
    const license =
        xmp.match(/cc:license\s*=\s*["']([^"']*)/)?.[1] ??
        xmp.match(/<cc:license[^>]*rdf:resource\s*=\s*["']([^"']*)/)?.[1] ??
        xmp.match(/<cc:license[^>]*>([^<]*)</)?.[1] ??
        "";
    return {
        artist: listed("dc:creator"),
        copyright: listed("dc:rights"),
        license: unescapeXml(license).trim(),
    };
}

/** "http://creativecommons.org/licenses/by-nc/4.0/" as "cc-by-nc", the way that Bloom writes it on the page. */
export const licenseName = (url) => {
    const kind = url.match(/creativecommons\.org\/licenses\/([a-z-]+)/i)?.[1];
    if (kind) return `cc-${kind.toLowerCase()}`;
    return /publicdomain\/zero/i.test(url) ? "cc0" : url;
};

/** Whether anything in the credit is filled in. */
export const hasCredit = (credit) => Boolean(credit.artist || credit.copyright || credit.license);

const makeXmpSegment = (xmp) => {
    const inside = Buffer.concat([Buffer.from(kXmpHeader, "latin1"), Buffer.from(xmp)]);
    if (inside.length > 65533) throw new Error("The credit is too long for a JPEG file");
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(inside.length + 2, 2);
    return Buffer.concat([head, inside]);
};
const makeXmpChunk = (xmp) => {
    // No compression, no language and no translated keyword: five zeros after the keyword's own.
    const data = Buffer.concat([
        Buffer.from("iTXt" + kXmpKeyword, "latin1"),
        Buffer.alloc(4),
        Buffer.from(xmp),
    ]);
    const chunk = Buffer.alloc(data.length + 8);
    chunk.writeUInt32BE(data.length - 4, 0);
    data.copy(chunk, 4);
    chunk.writeUInt32BE(crc32(data), chunk.length - 4);
    return chunk;
};

/**
 * The picture `made`, carrying the credit of the picture `original` and none of its own. Between two
 * files of one type, everything that holds a credit is copied as it is (for JPEG also EXIF, with the
 * way up of the picture, and IPTC). Between two types, the XMP is, which is what Bloom reads.
 */
export function withCreditOf(original, made) {
    // For a file of the other type.
    const xmpAs = (make) => [readXmp(original)].filter(Boolean).map(make);
    if (isPng(made)) {
        const isText = (c) => /^(iTXt|tEXt|zTXt|eXIf)$/.test(c.type);
        const credit = isPng(original)
            ? pngChunks(original)
                  .filter(isText)
                  .map((c) => c.bytes)
            : xmpAs(makeXmpChunk);
        const [header, ...others] = pngChunks(made)
            .filter((c) => !isText(c))
            .map((c) => c.bytes);
        return Buffer.concat([made.subarray(0, 8), header, ...credit, ...others]);
    }
    if (isJpeg(made)) {
        // APP1 holds EXIF and XMP, APP13 holds IPTC.
        const isAbout = (s) => s.marker === 0xe1 || s.marker === 0xed;
        const credit = isJpeg(original)
            ? jpegSegments(original)
                  .segments.filter(isAbout)
                  .map((s) => s.bytes)
            : xmpAs(makeXmpSegment);
        const { segments, rest } = jpegSegments(made);
        const isJfif = (s) => s.marker === 0xe0;
        return Buffer.concat([
            made.subarray(0, 2),
            ...segments.filter(isJfif).map((s) => s.bytes),
            ...credit,
            ...segments.filter((s) => !isJfif(s) && !isAbout(s)).map((s) => s.bytes),
            rest,
        ]);
    }
    throw new Error("Only PNG and JPEG pictures can carry a credit here");
}

const xmpOf = ({ artist, copyright, license }) => {
    const listed = (name, kind, text) =>
        text
            ? `<dc:${name}><rdf:${kind}><rdf:li${kind === "Alt" ? ' xml:lang="x-default"' : ""}>${escapeHtml(text)}</rdf:li></rdf:${kind}></dc:${name}>`
            : "";
    const url = license ? ` cc:license="${escapeHtml(license)}"` : "";
    return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"${url}>${listed("rights", "Alt", copyright)}${listed("creator", "Seq", artist)}</rdf:Description></rdf:RDF></x:xmpmeta>`;
};

/** The address of a license that is named as "cc-by-nc" or "cc0", as Bloom writes it. An address stays as it is. */
export const licenseUrl = (name) => {
    if (/^https?:/i.test(name)) return name;
    if (/^cc0$/i.test(name)) return "http://creativecommons.org/publicdomain/zero/1.0/";
    const kind = name.match(/^(?:cc-)?(by(?:-nc)?(?:-sa|-nd)?)$/i)?.[1];
    return kind && `http://creativecommons.org/licenses/${kind.toLowerCase()}/4.0/`;
};

/** The picture with this credit, { artist, copyright, license }, in place of its own. `license` is an address. */
export function withCredit(credit, made) {
    const xmp = xmpOf(credit);
    if (isPng(made)) {
        const [header, ...others] = pngChunks(made)
            .filter((c) => !/^(iTXt|tEXt|zTXt)$/.test(c.type))
            .map((c) => c.bytes);
        return Buffer.concat([made.subarray(0, 8), header, makeXmpChunk(xmp), ...others]);
    }
    if (isJpeg(made)) {
        const { segments, rest } = jpegSegments(made);
        // EXIF stays, because it says which way up a photo is.
        const kept = segments.filter((s) => !isXmpSegment(s) && s.marker !== 0xed);
        const first = kept.findLastIndex((s) => s.marker === 0xe0 || s.marker === 0xe1) + 1;
        const bytes = kept.map((s) => s.bytes);
        return Buffer.concat([
            made.subarray(0, 2),
            ...bytes.slice(0, first),
            makeXmpSegment(xmp),
            ...bytes.slice(first),
            rest,
        ]);
    }
    throw new Error("Only PNG and JPEG pictures can carry a credit here");
}

/** Whether the picture comes from a published collection such as Art of Reading, whose credit is never to be changed. */
export const isFromCollection = (bytes) => /CollectionURI/i.test(readXmp(bytes));

/** A PNG without the notes on gamma and color that make some programs lighten a gray picture twice. */
export const withoutPngColorNotes = (bytes) =>
    isPng(bytes)
        ? Buffer.concat([
              bytes.subarray(0, 8),
              ...pngChunks(bytes)
                  .filter((c) => !/^(gAMA|cHRM|iCCP|sRGB)$/.test(c.type))
                  .map((c) => c.bytes),
          ])
        : bytes;

// ---- pictures on the page ----

const kInch = 25.4; // mm
const mm = (w, h) => ({ width: w, height: h });
const inch = (w, h) => mm(w * kInch, h * kInch);
// Upright sizes, from Bloom's paperDimensions.less.
const kPageSizes = {
    A3: mm(297, 420),
    A4: mm(210, 297),
    A5: mm(148, 210),
    A6: mm(105, 148),
    B5: mm(176, 250),
    Letter: inch(8.5, 11),
    Legal: inch(8.5, 14),
    HalfLetter: inch(5.5, 8.5),
    QuarterLetter: inch(4.25, 5.5),
    HalfLegal: inch(7, 8.5),
    HalfFolio: inch(6.5, 8.5),
    USComic: inch(6.625, 10.25),
    Size6x9: inch(6, 9),
    Device16x9: mm(100, 177.78),
    PictureStory: mm(100, 177.78),
    Cm13: mm(130, 130),
    Ebook2x3: inch(475 / 96, 700 / 96),
};
/** Width and height in millimeters of a page with this size class, such as "A5Portrait", or undefined. */
export function pageMillimeters(sizeClass) {
    if (sizeClass === "Ebook7x5Landscape") return inch(959 / 96, 690 / 96);
    const [, paper, way] = sizeClass.match(/^(.+?)(Portrait|Landscape|Square)$/) ?? [];
    const size = kPageSizes[paper];
    if (!size) return undefined;
    return way === "Landscape" ? mm(size.height, size.width) : size;
}

/**
 * The places for pictures between the front and back matter, and on the cover, from the HTML alone: { pictures, empty }.
 * `pictures` is [{ page, pageId, name, exists, bytes, size, credit, estimate }], where `credit` is what the page says,
 * and `estimate` is the dots per inch worked out from the share of the page that the picture's pane has.
 * `empty` has the pages where a place still waits for a picture, and shows Bloom's placeHolder.png: [{ page, pageId, count }].
 */
export function readPicturePlaces(folder) {
    const { pages } = readBookModel(readText(bookFile(folder)));
    const files = new Map();
    const read = (name) => {
        if (!files.has(name)) {
            const p = path.join(folder, name);
            files.set(
                name,
                fs.existsSync(p) && fs.statSync(p).isFile() ? fs.readFileSync(p) : undefined,
            );
        }
        return files.get(name);
    };
    const pictures = pages.flatMap((page) =>
        page.pictures
            .filter((p) => !page.matter || /^cover/i.test(p.key))
            .map((p) => {
                const bytes = read(p.name);
                const size = bytes && pictureSize(bytes);
                return {
                    page: pageName(page),
                    pageId: page.id,
                    name: p.name,
                    exists: !!bytes,
                    bytes,
                    size,
                    credit: p.credit,
                    estimate: size && estimateResolution(page.size, p, size),
                };
            }),
    );
    const empty = pages
        .filter((page) => page.placeholders && (!page.matter || page.matter === "frontCover"))
        .map((page) => ({
            page: pageName(page),
            pageId: page.id,
            count: page.placeholders,
        }));
    return { pictures, empty };
}
/** The pictures of a book, as readPicturePlaces gives them. */
export const readPictures = (folder) => readPicturePlaces(folder).pictures;

const pageName = (page) => (page.matter === "frontCover" ? "front cover" : page.name);

function estimateResolution(pageSize, picture, size) {
    const page = pageMillimeters(pageSize);
    if (!page) return undefined;
    const pixels = picture.box.match(/([\d.]+)px ([\d.]+)px$/);
    if (pixels && !picture.box.includes("/"))
        return Math.round(size.width / (Number(pixels[1]) / 96));
    // The picture is as large as fits in its pane. Margins take about a tenth of the page.
    const room = {
        width: page.width * 0.9 * picture.pane.w,
        height: page.height * 0.9 * picture.pane.h,
    };
    const scale = Math.min(room.width / size.width, room.height / size.height);
    return Math.round(kInch / scale);
}

// ---- cropping ----

const numbersIn = (style) =>
    Object.fromEntries(
        [...(style ?? "").matchAll(/(left|top|width|height)\s*:\s*(-?[\d.]+)px/g)].map((m) => [
            m[1],
            Number(m[2]),
        ]),
    );
const kPlace = /(^|;)\s*(left|top|width|height)\s*:[^;]*/g;
const styleOf = (old, place) =>
    [
        ...Object.entries(place).map(([k, v]) => `${k}: ${Math.round(v * 100) / 100}px`),
        ...(old ?? "")
            .replace(kPlace, "$1")
            .split(";")
            .map((s) => s.trim())
            .filter(Boolean),
    ].join("; ");

/**
 * The changes that make a page show only a part of a picture, or all of it again. The file stays as it is.
 *
 * `img` is the `<img>` in a `.bloom-canvas-element`. For the cover it is the `coverImage` value in the data div,
 * because Bloom makes the cover from that. `size` is what `pictureSize` gives for the file. `part` is
 * `{ left, top, width, height }` in the dots of the file, "all" for the whole picture as the file has it, without
 * turning or flipping either ("Reset image"), or "fill" for the middle of
 * the picture in the shape of its space, so that no strip stays empty beside it.
 *
 * The part is drawn as large as fits in the space of the picture: the whole canvas for the main picture, and the
 * element's present box for one that lies over it.
 */
export function cropEdits(img, size, part) {
    const isCover = attr(img, "data-book") === "coverImage";
    const frame = isCover ? img : closest(img, (n) => has(n, "bloom-canvas-element"));
    const canvas = isCover ? img : closest(img, (n) => has(n, "bloom-canvas"));
    const measured = attr(
        canvas ?? img,
        isCover ? "data-canvas-imgsizebasedon" : "data-imgsizebasedon",
    );
    const frameStyle = isCover ? "data-canvas-element-style" : "style";
    const isMain = isCover || (frame && has(frame, "bloom-backgroundImage"));
    if (!frame || (isMain && !measured))
        throw new Error("Bloom has not laid out this picture yet. Finish the book first.");
    const old = part === "all" ? "" : (attr(img, "style") ?? "");
    const turned = old.match(/rotate\((-?\d+)deg\)/)?.[1];
    if (turned && turned % 180)
        throw new Error(
            "This picture is turned on its side in Bloom, and only Bloom can crop that.",
        );

    const [width, height] = isMain ? measured.split(",").map(Number) : [];
    const space = isMain ? { left: 0, top: 0, width, height } : numbersIn(attr(frame, frameStyle));
    if (![space.width, space.height].every((n) => n > 0))
        throw new Error("The size of this picture's place is not in pixels.");
    if (part === "all") part = { left: 0, top: 0, ...size };
    if (part === "fill") {
        const scale = Math.max(space.width / size.width, space.height / size.height);
        const shown = {
            width: space.width / scale,
            height: space.height / scale,
        };
        part = {
            left: (size.width - shown.width) / 2,
            top: (size.height - shown.height) / 2,
            ...shown,
        };
    }
    const right = size.width - part.left - part.width;
    const bottom = size.height - part.top - part.height;
    if (Math.min(part.left, part.top, right, bottom) < -1 || !(part.width > 0 && part.height > 0))
        throw new Error("That part is not inside the picture.");

    const scale = Math.min(space.width / part.width, space.height / part.height);
    const box = { width: part.width * scale, height: part.height * scale };
    const place = {
        left: space.left + (space.width - box.width) / 2,
        top: space.top + (space.height - box.height) / 2,
        ...box,
    };
    // A flipped picture is mirrored in its own box, so the box lies the other way round.
    const [, flipX, flipY = flipX] = old.match(/scale\((-?1)(?:,\s*(-?1))?\)/) ?? [];
    const isUpsideDown = turned && turned % 360 !== 0;
    const mirrorX = (flipX === "-1") !== Boolean(isUpsideDown);
    const mirrorY = (flipY === "-1") !== Boolean(isUpsideDown);
    const isWhole = Math.max(part.left, part.top, right, bottom) < 1;
    const inFrame = {
        width: size.width * scale,
        left: -(mirrorX ? right : part.left) * scale,
        top: -(mirrorY ? bottom : part.top) * scale,
    };
    const style = styleOf(old, isWhole ? {} : inFrame);
    return [
        attrEdit(img, "style", style || undefined),
        attrEdit(frame, frameStyle, styleOf(attr(frame, frameStyle), place)),
    ];
}
