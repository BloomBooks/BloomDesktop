// The checksum that PNG and zip files carry. (zlib.crc32 came only in Node 20.15.)

const kTable = Int32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
});

export function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) crc = (crc >>> 8) ^ kTable[(crc ^ byte) & 0xff];
    return ~crc >>> 0;
}
