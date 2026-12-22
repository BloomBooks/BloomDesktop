// Give one JPEG the copyright, creator and licence of another, by copying its XMP, which is where
// Bloom reads them. Use it when the book already has the same picture with its credit, such as on
// the cover. It stops when the first picture has no XMP, or the second already has some.
//
//   node copyJpegCredit.mjs <JPEG with the credit> <JPEG without> <new JPEG to write>
import { readFileSync, writeFileSync } from "node:fs";

const [from, to, out] = process.argv.slice(2);

// The segments before a JPEG's image data, each with its place in the file.
function readSegments(file) {
    const bytes = readFileSync(file);
    if (bytes.readUInt16BE(0) !== 0xffd8) throw new Error(`${file} is no JPEG`);
    const segments = [];
    for (let at = 2; bytes[at] === 0xff && bytes[at + 1] !== 0xda; ) {
        const end = at + 2 + bytes.readUInt16BE(at + 2);
        segments.push({
            kind: bytes[at + 1],
            end,
            bytes: bytes.subarray(at, end),
        });
        at = end;
    }
    return { bytes, segments };
}
const isXmp = (s) =>
    s.kind === 0xe1 &&
    s.bytes
        .toString("latin1", 4, 32)
        .startsWith("http://ns.adobe.com/xap/1.0/");

const xmp = readSegments(from).segments.filter(isXmp);
if (xmp.length !== 1)
    throw new Error(`${from} has ${xmp.length} XMP segments, not 1`);
const target = readSegments(to);
if (target.segments.some(isXmp)) throw new Error(`${to} already has XMP`);
// XMP goes after the JFIF header, which must come first when there is one.
const first = target.segments[0];
const at = first?.kind === 0xe0 ? first.end : 2;
writeFileSync(
    out,
    Buffer.concat([
        target.bytes.subarray(0, at),
        xmp[0].bytes,
        target.bytes.subarray(at),
    ]),
);
console.log(
    xmp[0].bytes
        .toString("utf8", 33)
        .replace(/<\?xpacket end[\s\S]*/, "")
        .trim(),
);
