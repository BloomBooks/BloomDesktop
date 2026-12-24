// What the tools know about picture files: their size in dots, the credit inside them, and how large
// they are on a page.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { readBook as readBookModel } from "../compare/book-model.mjs";
import { findBookHtml } from "../validate/lib/check-book.mjs";

// ---- the parts of a file ----

const isPng = (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47;
const isJpeg = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8;

function pngChunks(png) {
    const list = [];
    for (let at = 8; at + 12 <= png.length; ) {
        const end = at + 12 + png.readUInt32BE(at);
        if (end > png.length) break; // Cut off. Show what there is.
        list.push({ type: png.toString("latin1", at + 4, at + 8), bytes: png.subarray(at, end) });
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

/** Size in dots: { width, height }, or undefined for a drawing (svg) or a type that is not known here. */
export function pictureSize(bytes) {
    if (isPng(bytes)) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    if (isJpeg(bytes)) {
        const frame = jpegSegments(bytes).segments.find(
            ({ marker }) =>
                marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker),
        );
        return frame && { width: frame.bytes.readUInt16BE(7), height: frame.bytes.readUInt16BE(5) };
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

const unescapeXml = (text) =>
    text
        .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) =>
            String.fromCodePoint(parseInt(n, x ? 16 : 10)),
        )
        .replace(
            /&(lt|gt|quot|apos|amp);/g,
            (_, n) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[n],
        );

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
function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) {
        crc ^= byte;
        for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    return ~crc >>> 0;
}

/**
 * The picture `made`, carrying the credit of the picture `original` and none of its own. Between two
 * files of one type, everything that holds a credit is copied as it is (for JPEG also EXIF, with the
 * way up of the picture, and IPTC). Between two types, the XMP is, which is what Bloom reads.
 */
export function withCreditOf(original, made) {
    const xmp = readXmp(original);
    if (isPng(made)) {
        const isText = (c) => /^(iTXt|tEXt|zTXt|eXIf)$/.test(c.type);
        const credit = isPng(original)
            ? pngChunks(original).filter(isText).map((c) => c.bytes)
            : xmp
              ? [makeXmpChunk(xmp)]
              : [];
        const [header, ...others] = pngChunks(made).filter((c) => !isText(c)).map((c) => c.bytes);
        return Buffer.concat([made.subarray(0, 8), header, ...credit, ...others]);
    }
    if (isJpeg(made)) {
        // APP1 holds EXIF and XMP, APP13 holds IPTC.
        const isAbout = (s) => s.marker === 0xe1 || s.marker === 0xed;
        const credit = isJpeg(original)
            ? jpegSegments(original).segments.filter(isAbout).map((s) => s.bytes)
            : xmp
              ? [makeXmpSegment(xmp)]
              : [];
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

const mm = (w, h) => ({ width: w, height: h });
const inch = (w, h) => mm(w * 25.4, h * 25.4);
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

const kInch = 25.4;
/**
 * The pictures between the front and back matter, and the cover's, from the HTML alone:
 * [{ page, name, exists, bytes, size, credit, estimate }]. `credit` is what the page says, and
 * `estimate` is the dots per inch worked out from the share of the page that the picture's pane has.
 */
export function readPictures(folder) {
    const model = readModel(folder);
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
    return model.pages.flatMap((page) =>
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
}

const readModel = (folder) =>
    readBookModel(fs.readFileSync(findBookHtml(folder).file, "utf8"));
const pageName = (page) => (page.matter === "frontCover" ? "front cover" : page.name);

/** The places that wait for a picture, where Bloom shows its placeHolder.png: [{ page, pageId, count }]. */
export const readEmptyPictures = (folder) =>
    readModel(folder)
        .pages.filter((page) => page.placeholders && (!page.matter || page.matter === "frontCover"))
        .map((page) => ({ page: pageName(page), pageId: page.id, count: page.placeholders }));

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
