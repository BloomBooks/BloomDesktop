// Read which colour spaces the pictures of a PDF file use, from the file itself.
//
// A print shop that asks for CMYK wants every picture of the PDF in CMYK. Bloom's PDF maker puts
// pictures in as RGB; when the PDF & Print screen has a CMYK colour profile chosen, Save PDF...
// runs the file through Ghostscript, which converts them. Ghostscript packs most objects into
// compressed object streams, so this reads those too.

import * as fs from "node:fs";
import { constants as zlibConstants, inflateSync } from "node:zlib";

/** The kinds of colour a picture of a PDF can be stored in. */
export type PdfColorModel = "RGB" | "CMYK" | "Gray" | "Other";

/** One picture (image XObject) of a PDF and how its colour is stored. */
export interface IPdfImageColor {
    /** The number of the PDF object that holds the picture. */
    object: string;
    /** The colour space as the PDF names it, with an ICC profile's component count, e.g. "ICCBased(4)". */
    colorSpace: string;
    model: PdfColorModel;
    /** The picture's size in pixels, as the PDF stores it. */
    width: number;
    height: number;
}

/**
 * The colour space of each picture in the PDF at `filePath`: every image XObject the file holds,
 * except the masks that hold a picture's transparency, which have no colour of their own.
 */
export function getPdfImageColors(filePath: string): IPdfImageColor[] {
    const objects = readPdfObjects(
        fs.readFileSync(filePath).toString("latin1"),
    );
    const images: IPdfImageColor[] = [];
    for (const [number, object] of objects) {
        const dictionary = object.dictionary;
        if (!/\/Subtype\s*\/Image(?![a-zA-Z])/.test(dictionary)) continue;
        // A soft mask, or a stencil mask, is a picture's transparency, not a picture.
        if (/\/ImageMask\s+true/.test(dictionary)) continue;
        if (isUsedAsSoftMask(objects, number)) continue;
        const value = readDictionaryValue(dictionary, "ColorSpace");
        if (value === undefined)
            throw new Error(
                `Image object ${number} of ${filePath} names no colour space: ${dictionary}`,
            );
        const { name, model } = describeColorSpace(objects, value);
        images.push({
            object: number,
            colorSpace: name,
            model,
            width: Number(/\/Width\s+(\d+)/.exec(dictionary)?.[1]),
            height: Number(/\/Height\s+(\d+)/.exec(dictionary)?.[1]),
        });
    }
    return images;
}

interface IPdfObject {
    /** The object's text up to its stream data, or all of it when it has no stream. */
    dictionary: string;
    /** The object's stream data, decompressed when it was compressed with FlateDecode. */
    stream?: Buffer;
}

/**
 * Every object of a PDF, by its number: the ones written out in the file, and the ones packed into
 * its object streams (PDF 1.5).
 */
function readPdfObjects(pdf: string): Map<string, IPdfObject> {
    const objects = new Map<string, IPdfObject>();
    const header = /(?:^|[\r\n\s])(\d+)\s+\d+\s+obj\b/g;
    let match: RegExpExecArray | null;
    while ((match = header.exec(pdf))) {
        const number = match[1];
        const bodyStart = match.index + match[0].length;
        const end = pdf.indexOf("endobj", bodyStart);
        if (end < 0) break;
        const body = pdf.slice(bodyStart, end);
        const streamKeyword = /stream\r?\n/.exec(body);
        if (!streamKeyword) {
            objects.set(number, { dictionary: body });
        } else {
            const dictionary = body.slice(0, streamKeyword.index);
            const dataStart =
                bodyStart + streamKeyword.index + streamKeyword[0].length;
            const length = readStreamLength(pdf, dictionary);
            const raw = Buffer.from(
                pdf.slice(dataStart, dataStart + length),
                "latin1",
            );
            objects.set(number, {
                dictionary,
                stream: /\/Filter\s*\[?\s*\/FlateDecode(?![a-zA-Z])/.test(
                    dictionary,
                )
                    ? inflateSync(raw, {
                          finishFlush: zlibConstants.Z_SYNC_FLUSH,
                      })
                    : raw,
            });
            // Carry on after the stream, whose data may hold text that looks like an object.
            header.lastIndex = dataStart + length;
        }
    }
    for (const [, object] of [...objects]) {
        if (!/\/Type\s*\/ObjStm(?![a-zA-Z])/.test(object.dictionary)) continue;
        const count = Number(/\/N\s+(\d+)/.exec(object.dictionary)![1]);
        const first = Number(/\/First\s+(\d+)/.exec(object.dictionary)![1]);
        const text = object.stream!.toString("latin1");
        const offsets = text.slice(0, first).trim().split(/\s+/).map(Number);
        for (let i = 0; i < count; i++) {
            const start = first + offsets[i * 2 + 1];
            const end =
                i + 1 < count ? first + offsets[(i + 1) * 2 + 1] : text.length;
            objects.set(String(offsets[i * 2]), {
                dictionary: text.slice(start, end),
            });
        }
    }
    return objects;
}

/** The byte length of a stream, given in its dictionary or in an object that it refers to. */
function readStreamLength(pdf: string, dictionary: string): number {
    const length = /\/Length\s+(\d+)(\s+\d+\s+R)?/.exec(dictionary);
    if (!length)
        throw new Error(`A stream of the PDF gives no length: ${dictionary}`);
    if (!length[2]) return Number(length[1]);
    const target = new RegExp(
        `(?:^|[\\r\\n\\s])${length[1]}\\s+\\d+\\s+obj\\s+(\\d+)`,
    ).exec(pdf);
    if (!target)
        throw new Error(
            `The PDF has no object ${length[1]} for a stream's length.`,
        );
    return Number(target[1]);
}

/** True when some image of the PDF names object `number` as its soft mask (/SMask). */
function isUsedAsSoftMask(
    objects: Map<string, IPdfObject>,
    number: string,
): boolean {
    const reference = new RegExp(`/SMask\\s+${number}\\s+\\d+\\s+R(?![0-9])`);
    for (const [, object] of objects)
        if (reference.test(object.dictionary)) return true;
    return false;
}

/**
 * The value of the key `key` in a dictionary's text: a name, a reference, or an array, as text.
 * Undefined when the dictionary has no such key.
 */
function readDictionaryValue(
    dictionary: string,
    key: string,
): string | undefined {
    const at = new RegExp(`/${key}(?![a-zA-Z])\\s*`).exec(dictionary);
    if (!at) return undefined;
    const rest = dictionary.slice(at.index + at[0].length);
    if (rest.startsWith("[")) {
        let depth = 0;
        for (let i = 0; i < rest.length; i++) {
            if (rest[i] === "[") depth++;
            if (rest[i] === "]" && --depth === 0) return rest.slice(0, i + 1);
        }
        throw new Error(`An array in the PDF never ends: ${dictionary}`);
    }
    const reference = /^(\d+\s+\d+\s+R)(?![a-zA-Z])/.exec(rest);
    if (reference) return reference[1];
    const name = /^\/[^\s/<>[\]()]+/.exec(rest);
    if (name) return name[0];
    throw new Error(`Cannot read /${key} in the PDF dictionary: ${dictionary}`);
}

/** The object that a reference such as "12 0 R" points to. */
function resolve(
    objects: Map<string, IPdfObject>,
    reference: string,
): IPdfObject {
    const number = /^(\d+)/.exec(reference.trim())![1];
    const object = objects.get(number);
    if (!object) throw new Error(`The PDF has no object ${number}.`);
    return object;
}

/** Name a colour space, given as a name, a reference to one, or an array, and say what colour it holds. */
function describeColorSpace(
    objects: Map<string, IPdfObject>,
    value: string,
): { name: string; model: PdfColorModel } {
    value = value.trim();
    if (/^\d+\s+\d+\s+R$/.test(value))
        return describeColorSpace(objects, resolve(objects, value).dictionary);
    switch (value) {
        case "/DeviceRGB":
        case "/CalRGB":
            return { name: value.slice(1), model: "RGB" };
        case "/DeviceCMYK":
            return { name: "DeviceCMYK", model: "CMYK" };
        case "/DeviceGray":
        case "/CalGray":
            return { name: value.slice(1), model: "Gray" };
    }
    const array = /^\[\s*\/([A-Za-z]+)\s*([\s\S]*)\]$/.exec(value);
    if (!array) return { name: value, model: "Other" };
    const family = array[1];
    const rest = array[2].trim();
    if (family === "ICCBased") {
        const profile = resolve(objects, rest).dictionary;
        const components = Number(/\/N\s+(\d+)/.exec(profile)?.[1]);
        const byCount: Record<number, PdfColorModel> = {
            1: "Gray",
            3: "RGB",
            4: "CMYK",
        };
        return {
            name: `ICCBased(${components})`,
            model: byCount[components] ?? "Other",
        };
    }
    if (family === "Indexed") {
        // [/Indexed base hival lookup]: the colours come from the base space.
        const base = /^(\/[A-Za-z]+|\d+\s+\d+\s+R|\[[\s\S]*?\])/.exec(rest);
        const described = describeColorSpace(objects, base![1]);
        return { name: `Indexed(${described.name})`, model: described.model };
    }
    if (family === "CalRGB") return { name: "CalRGB", model: "RGB" };
    if (family === "CalGray") return { name: "CalGray", model: "Gray" };
    return { name: family, model: "Other" };
}
