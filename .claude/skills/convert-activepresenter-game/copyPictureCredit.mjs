// Give a picture that was cut from an original picture the copyright, creator and licence of that original,
// unchanged, by copying the XMP of the JPEG, which is where Bloom reads them. Use it only for a cut-out that lost
// its credit: a picture that had no credit in the original book gets none.
//
//   node copyPictureCredit.mjs <JPEG with the credit> <JPEG or PNG without> <new file to write>
//
// It prints the credit. It stops when the first picture has none, or the second already has some.
import { readFileSync, writeFileSync } from "node:fs";
import zlib from "node:zlib"; // crc32 needs Node 22.2

const xmpHeader = Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1");
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");

// The segments before a JPEG's image data, each with its place in the file.
function readSegments(bytes, name) {
    if (bytes.readUInt16BE(0) !== 0xffd8) throw new Error(`${name} is no JPEG`);
    const segments = [];
    for (let at = 2; bytes[at] === 0xff && bytes[at + 1] !== 0xda; ) {
        const end = at + 2 + bytes.readUInt16BE(at + 2);
        segments.push({ kind: bytes[at + 1], at, end });
        at = end;
    }
    return segments;
}
const isXmp = (bytes, s) =>
    s.kind === 0xe1 && bytes.indexOf(xmpHeader, s.at) === s.at + 4;

const [from, to, out] = process.argv.slice(2);
const source = readFileSync(from);
const found = readSegments(source, from).filter((s) => isXmp(source, s));
if (found.length !== 1)
    throw new Error(`${from} has ${found.length} XMP segments, not 1`);
const xmp = source.subarray(found[0].at + 4 + xmpHeader.length, found[0].end);

const picture = readFileSync(to);
let at, added;
if (picture.subarray(0, 8).equals(pngSignature)) {
    if (picture.includes("XML:com.adobe.xmp"))
        throw new Error(`${to} already has XMP`);
    // An iTXt chunk, after the header chunk, which ends at byte 33.
    at = 33;
    const data = Buffer.concat([
        Buffer.from("iTXtXML:com.adobe.xmp\0\0\0\0\0", "latin1"),
        xmp,
    ]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length - 4);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(zlib.crc32(data));
    added = Buffer.concat([length, data, check]);
} else {
    const segments = readSegments(picture, to);
    if (segments.some((s) => isXmp(picture, s)))
        throw new Error(`${to} already has XMP`);
    // After the JFIF header, which must come first when there is one.
    at = segments[0]?.kind === 0xe0 ? segments[0].end : 2;
    added = source.subarray(found[0].at, found[0].end);
}
writeFileSync(
    out,
    Buffer.concat([picture.subarray(0, at), added, picture.subarray(at)]),
);
console.log(xmp.toString("utf8").trim());
