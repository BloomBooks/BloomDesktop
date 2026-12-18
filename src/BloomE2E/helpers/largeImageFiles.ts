// Very large picture files, written byte by byte, for tests of what Bloom does with a picture far
// larger than any it keeps in a book.
//
// makeJpegFile in helpers/images.ts draws its picture in the browser, and a browser's canvas holds
// at most about 268 million pixels, while a photo or a scan that a person pastes into Bloom can
// have several times that (Starry Night at 35291x44567 is 1.57 billion). So these files are
// written here instead, in the simplest form each file format allows, which is small on disk
// however many pixels it has: a picture made of four flat quarters, each its own shade of grey.
// The four shades differ, so a test can tell from a shrunk copy that the picture is still the
// right way up and the right way round.

import * as fs from "node:fs";
import * as Path from "node:path";

/** The grey level (0 black to 255 white) of each quarter of a picture made here. */
export interface IQuarterShades {
    topLeft: number;
    topRight: number;
    bottomLeft: number;
    bottomRight: number;
}

/**
 * Four shades far enough apart that a shrunk, re-encoded copy cannot mix them up. None is near
 * white: grey shapes on a near-white ground are what Bloom takes for line art, whose background it
 * makes transparent on a cover (ImageUtils.ShouldMakeBackgroundTransparent), and these pictures
 * stand for photos.
 */
export const kQuarterShades: IQuarterShades = {
    topLeft: 24,
    topRight: 88,
    bottomLeft: 152,
    bottomRight: 216,
};

/** What a picture made here looks like, and who made it. */
export interface ILargePictureSpec {
    width: number;
    height: number;
    shades?: IQuarterShades;
    /**
     * Written into the file's XMP as its creator (dc:creator), which is where Bloom reads a
     * picture's illustrator or photographer from, as photo software and image libraries put it.
     */
    creator?: string;
}

/** The shade of the quarter of a `width` by `height` picture that the pixel (x, y) is in. */
function shadeAt(
    shades: IQuarterShades,
    width: number,
    height: number,
    x: number,
    y: number,
): number {
    const left = x < Math.floor(width / 2);
    if (y < Math.floor(height / 2))
        return left ? shades.topLeft : shades.topRight;
    return left ? shades.bottomLeft : shades.bottomRight;
}

/** An XMP packet that says who created the picture, and nothing else. */
function xmpPacket(creator: string): Buffer {
    const escaped = creator
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    return Buffer.from(
        '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
            '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
            '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
            '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
            `<dc:creator><rdf:Seq><rdf:li>${escaped}</rdf:li></rdf:Seq></dc:creator>` +
            "</rdf:Description></rdf:RDF></x:xmpmeta>" +
            '<?xpacket end="w"?>',
        "utf8",
    );
}

/** Writes bits, most significant first, into a growing buffer, as JPEG's entropy coding does. */
class JpegBitWriter {
    private bytes: Buffer;
    private length = 0;
    private pending = 0;
    private pendingBits = 0;

    constructor(initialSize: number) {
        this.bytes = Buffer.alloc(initialSize);
    }

    /** Append the low `count` bits of `value`. */
    write(value: number, count: number): void {
        for (let i = count - 1; i >= 0; i--) {
            this.pending = (this.pending << 1) | ((value >> i) & 1);
            if (++this.pendingBits === 8) this.flushByte();
        }
    }

    /** Pad the last byte with ones, as JPEG requires, and return what was written. */
    finish(): Buffer {
        if (this.pendingBits > 0)
            this.write((1 << (8 - this.pendingBits)) - 1, 8 - this.pendingBits);
        return this.bytes.subarray(0, this.length);
    }

    private flushByte(): void {
        this.push(this.pending);
        // A 0xFF in the entropy-coded data is followed by a 0x00, so no decoder takes it for a
        // marker.
        if (this.pending === 0xff) this.push(0);
        this.pending = 0;
        this.pendingBits = 0;
    }

    private push(byte: number): void {
        if (this.length === this.bytes.length) {
            const larger = Buffer.alloc(this.bytes.length * 2);
            this.bytes.copy(larger);
            this.bytes = larger;
        }
        this.bytes[this.length++] = byte;
    }
}

/** A JPEG marker segment: the marker, then a two-byte length that counts itself, then `body`. */
function jpegSegment(marker: number, body: Buffer): Buffer {
    const head = Buffer.alloc(4);
    head.writeUInt16BE(0xff00 | marker, 0);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
}

/**
 * The codes of a Huffman table given as JPEG's DHT segment holds it: how many codes there are of
 * each length from 1 to 16, and the symbols in code order. Returns each symbol's code and length.
 */
function huffmanCodes(
    countsByLength: number[],
    symbols: number[],
): Map<number, { code: number; length: number }> {
    const codes = new Map<number, { code: number; length: number }>();
    let code = 0;
    let next = 0;
    for (let length = 1; length <= 16; length++) {
        for (let i = 0; i < countsByLength[length - 1]; i++)
            codes.set(symbols[next++], { code: code++, length });
        code <<= 1;
    }
    return codes;
}

// The DC table is the standard luminance table of the JPEG specification (Annex K.3), which
// codes a difference of any size up to 11 bits.
const kDcCounts = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const kDcSymbols = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
// Every block here is flat, so its only AC symbol is end-of-block (0x00). The table gives it the
// code 00, beside one unused symbol, since a code of all ones is not allowed.
const kAcCounts = [0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const kAcSymbols = [0x00, 0x01];

/**
 * Write a greyscale baseline JPEG of `width` by `height` pixels in four flat quarters to
 * `filePath`. Each 8x8 block is flat, so the file holds just one number per block, and even
 * 1.5 billion pixels take only a few megabytes. Both sides are rounded to whole blocks for the
 * quarters, so a quarter's edge may lie up to 7 pixels from the middle.
 */
export function writeLargeJpeg(
    filePath: string,
    spec: ILargePictureSpec,
): void {
    const { width, height } = spec;
    const shades = spec.shades ?? kQuarterShades;
    if (width > 65535 || height > 65535)
        throw new Error(
            `A JPEG can be at most 65535 pixels on a side, not ${width}x${height}.`,
        );
    const blocksAcross = Math.ceil(width / 8);
    const blocksDown = Math.ceil(height / 8);

    const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
    if (spec.creator !== undefined)
        parts.push(
            jpegSegment(
                0xe1,
                Buffer.concat([
                    Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1"),
                    xmpPacket(spec.creator),
                ]),
            ),
        );
    // One quantization table. A flat block's DC coefficient is 8 times its level less 128, so
    // a divisor of 8 stores each block's level exactly.
    parts.push(
        jpegSegment(
            0xdb,
            Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 8)]),
        ),
    );
    const frame = Buffer.alloc(9);
    frame.writeUInt8(8, 0); // bits per sample
    frame.writeUInt16BE(height, 1);
    frame.writeUInt16BE(width, 3);
    frame.writeUInt8(1, 5); // one component: grey
    frame.writeUInt8(1, 6); // its id
    frame.writeUInt8(0x11, 7); // no subsampling
    frame.writeUInt8(0, 8); // quantization table 0
    parts.push(jpegSegment(0xc0, frame));
    parts.push(
        jpegSegment(0xc4, Buffer.from([0x00, ...kDcCounts, ...kDcSymbols])),
        jpegSegment(0xc4, Buffer.from([0x10, ...kAcCounts, ...kAcSymbols])),
    );
    // Start of scan: the one component, with DC table 0 and AC table 0, all 64 coefficients.
    parts.push(jpegSegment(0xda, Buffer.from([1, 1, 0x00, 0, 63, 0])));

    const dcCodes = huffmanCodes(kDcCounts, kDcSymbols);
    const endOfBlock = huffmanCodes(kAcCounts, kAcSymbols).get(0x00)!;
    const bits = new JpegBitWriter(
        Math.ceil((blocksAcross * blocksDown * 4) / 8) + 1024,
    );
    let previous = 0;
    for (let row = 0; row < blocksDown; row++) {
        for (let column = 0; column < blocksAcross; column++) {
            const level =
                shadeAt(
                    shades,
                    blocksAcross * 8,
                    blocksDown * 8,
                    column * 8,
                    row * 8,
                ) - 128;
            const difference = level - previous;
            previous = level;
            const magnitude = Math.abs(difference);
            const category =
                magnitude === 0 ? 0 : Math.floor(Math.log2(magnitude)) + 1;
            const dc = dcCodes.get(category)!;
            bits.write(dc.code, dc.length);
            if (category > 0)
                bits.write(
                    difference > 0
                        ? difference
                        : difference + (1 << category) - 1,
                    category,
                );
            bits.write(endOfBlock.code, endOfBlock.length);
        }
    }
    parts.push(bits.finish(), Buffer.from([0xff, 0xd9]));

    fs.mkdirSync(Path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.concat(parts));
}

/** One row of bytes compressed with PackBits, TIFF's run-length compression. */
function packBitsRow(runs: { byte: number; count: number }[]): Buffer {
    const out: number[] = [];
    for (const run of runs) {
        let left = run.count;
        while (left > 0) {
            const n = Math.min(left, 128);
            if (n === 1) out.push(0, run.byte);
            else out.push((257 - n) & 0xff, run.byte);
            left -= n;
        }
    }
    return Buffer.from(out);
}

/**
 * Write an RGB TIFF of `width` by `height` pixels in four flat grey quarters to `filePath`,
 * compressed with PackBits so that it stays small on disk. When the spec names a creator, the
 * file carries it in its XMP (TIFF tag 700), as photo software writes it.
 */
export function writeLargeTiff(
    filePath: string,
    spec: ILargePictureSpec,
): void {
    const { width, height } = spec;
    const shades = spec.shades ?? kQuarterShades;
    const leftWidth = Math.floor(width / 2);
    const rowFor = (left: number, right: number) =>
        packBitsRow([
            { byte: left, count: leftWidth * 3 },
            { byte: right, count: (width - leftWidth) * 3 },
        ]);
    const topRow = rowFor(shades.topLeft, shades.topRight);
    const bottomRow = rowFor(shades.bottomLeft, shades.bottomRight);
    const topHeight = Math.floor(height / 2);
    const rows: Buffer[] = [];
    for (let y = 0; y < height; y++)
        rows.push(y < topHeight ? topRow : bottomRow);
    const strip = Buffer.concat(rows);
    const xmp = spec.creator !== undefined ? xmpPacket(spec.creator) : null;

    // The file: header, then the out-of-line values, then the strip, then the directory.
    const header = Buffer.alloc(8);
    header.write("II", 0, "latin1");
    header.writeUInt16LE(42, 2);
    const bitsPerSample = Buffer.alloc(6);
    [8, 8, 8].forEach((bits, i) => bitsPerSample.writeUInt16LE(bits, i * 2));
    const resolution = Buffer.alloc(8);
    resolution.writeUInt32LE(96, 0);
    resolution.writeUInt32LE(1, 4);
    let offset = header.length;
    const bitsPerSampleOffset = offset;
    offset += bitsPerSample.length;
    const resolutionOffset = offset;
    offset += resolution.length;
    const xmpOffset = offset;
    if (xmp) offset += xmp.length + (xmp.length % 2);
    const stripOffset = offset;
    offset += strip.length + (strip.length % 2);
    const directoryOffset = offset;
    header.writeUInt32LE(directoryOffset, 4);

    const SHORT = 3;
    const LONG = 4;
    const RATIONAL = 5;
    const BYTE = 1;
    // Each entry: tag, type, count, and the value itself or the offset of the values.
    const entries: [number, number, number, number][] = [
        [256, LONG, 1, width],
        [257, LONG, 1, height],
        [258, SHORT, 3, bitsPerSampleOffset],
        [259, SHORT, 1, 32773], // PackBits
        [262, SHORT, 1, 2], // RGB
        [273, LONG, 1, stripOffset],
        [277, SHORT, 1, 3], // samples per pixel
        [278, LONG, 1, height], // the whole picture is one strip
        [279, LONG, 1, strip.length],
        [282, RATIONAL, 1, resolutionOffset],
        [283, RATIONAL, 1, resolutionOffset],
        [284, SHORT, 1, 1], // chunky: R, G, B side by side
        [296, SHORT, 1, 2], // inches
    ];
    if (xmp) entries.push([700, BYTE, xmp.length, xmpOffset]);
    const directory = Buffer.alloc(2 + entries.length * 12 + 4);
    directory.writeUInt16LE(entries.length, 0);
    entries.forEach(([tag, type, count, value], i) => {
        const at = 2 + i * 12;
        directory.writeUInt16LE(tag, at);
        directory.writeUInt16LE(type, at + 2);
        directory.writeUInt32LE(count, at + 4);
        if (type === SHORT && count === 1)
            directory.writeUInt16LE(value, at + 8);
        else directory.writeUInt32LE(value, at + 8);
    });
    // The offset of the next directory: none.
    directory.writeUInt32LE(0, directory.length - 4);

    const pad = (buffer: Buffer) =>
        buffer.length % 2 ? Buffer.concat([buffer, Buffer.alloc(1)]) : buffer;
    fs.mkdirSync(Path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
        filePath,
        Buffer.concat([
            header,
            bitsPerSample,
            resolution,
            ...(xmp ? [pad(xmp)] : []),
            pad(strip),
            directory,
        ]),
    );
}
