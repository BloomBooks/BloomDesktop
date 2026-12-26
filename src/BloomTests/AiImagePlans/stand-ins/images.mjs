import { crc32, deflateSync } from "node:zlib";

const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
};

/** A PNG of one color. */
export const solidPng = (width, height, [red, green, blue]) => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const row = Buffer.concat([
        Buffer.from([0]),
        Buffer.concat(
            Array.from({ length: width }, () =>
                Buffer.from([red, green, blue]),
            ),
        ),
    ]);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk(
            "IDAT",
            deflateSync(
                Buffer.concat(Array.from({ length: height }, () => row)),
            ),
        ),
        chunk("IEND", Buffer.alloc(0)),
    ]);
};

export const PNG_1X1 = solidPng(1, 1, [0, 128, 0]);
