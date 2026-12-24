// Writes a plain .xlsx file with no dependencies. Excel, LibreOffice and Google Sheets open it in the
// same way on every computer, while a .csv depends on the computer's list separator and code page.

import zlib from "node:zlib";

const kXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const kSchemas = "http://schemas.openxmlformats.org";
const kLongestCell = 32767; // Excel's own limit

const escapeXml = (text) =>
    String(text)
        // Characters that XML does not allow at all.
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
        .toWellFormed()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

const columnName = (index) =>
    (index >= 26 ? columnName(Math.floor(index / 26) - 1) : "") +
    String.fromCharCode(65 + (index % 26));

function cell(value, column, row, style) {
    const place = `r="${columnName(column)}${row}" s="${style}"`;
    if (value === undefined || value === null || value === "") return "";
    if (typeof value === "number") return `<c ${place}><v>${value}</v></c>`;
    const text = String(value);
    const kept = text.length > kLongestCell ? `${text.slice(0, kLongestCell - 1)}…` : text;
    return `<c ${place} t="inlineStr"><is><t xml:space="preserve">${escapeXml(kept)}</t></is></c>`;
}

function sheetXml({ columns, rows }) {
    const last = columnName(columns.length - 1);
    const line = (values, number, style) =>
        `<row r="${number}">${values.map((v, i) => cell(v, i, number, style)).join("")}</row>`;
    return `${kXml}<worksheet xmlns="${kSchemas}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width ?? 15}" customWidth="1"/>`).join("")}</cols><sheetData>${line(
        columns.map((c) => c.title),
        1,
        1,
    )}${rows.map((r, i) => line(r, i + 2, 2)).join("")}</sheetData><autoFilter ref="A1:${last}${rows.length + 1}"/></worksheet>`;
}

const kStyles = `${kXml}<styleSheet xmlns="${kSchemas}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/><xf fontId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`;

/** @param sheets [{ name, columns: [{ title, width }], rows: [[...]] }]. Returns the file's bytes. */
export function makeXlsx(sheets) {
    const relationship = (id, type, target) =>
        `<Relationship Id="${id}" Type="${kSchemas}/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
    const relationships = (inside) =>
        `${kXml}<Relationships xmlns="${kSchemas}/package/2006/relationships">${inside}</Relationships>`;
    const kind = "application/vnd.openxmlformats-officedocument.spreadsheetml";
    const sheetName = (name) => escapeXml(name.replace(/[[\]*?:/\\]/g, " ").slice(0, 31));
    return zip({
        "[Content_Types].xml": `${kXml}<Types xmlns="${kSchemas}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${kind}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${kind}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${kind}.worksheet+xml"/>`).join("")}</Types>`,
        "_rels/.rels": relationships(relationship("rId1", "officeDocument", "xl/workbook.xml")),
        "xl/workbook.xml": `${kXml}<workbook xmlns="${kSchemas}/spreadsheetml/2006/main" xmlns:r="${kSchemas}/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${sheetName(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
        "xl/_rels/workbook.xml.rels": relationships(
            sheets
                .map((_, i) =>
                    relationship(`rId${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`),
                )
                .join("") + relationship("rIdStyles", "styles", "styles.xml"),
        ),
        "xl/styles.xml": kStyles,
        ...Object.fromEntries(
            sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
        ),
    });
}

// The CRC-32 that a zip file needs. (zlib.crc32 came only in Node 20.15.)
const kCrcTable = Int32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
    return n;
});
const crc32 = (bytes) => {
    let crc = -1;
    for (const byte of bytes) crc = (crc >>> 8) ^ kCrcTable[(crc ^ byte) & 0xff];
    return (crc ^ -1) >>> 0;
};

function zip(files) {
    const parts = [];
    const directory = [];
    let offset = 0;
    for (const [fileName, text] of Object.entries(files)) {
        const content = Buffer.from(text);
        const packed = zlib.deflateRawSync(content);
        const name = Buffer.from(fileName);
        const header = Buffer.alloc(30);
        header.writeUInt32LE(0x04034b50, 0);
        header.writeUInt16LE(20, 4); // version needed
        header.writeUInt16LE(0x800, 6); // names are UTF-8
        header.writeUInt16LE(8, 8); // deflated
        header.writeUInt16LE(0x21, 12); // 1 January 1980, the earliest date a zip can hold
        header.writeUInt32LE(crc32(content), 14);
        header.writeUInt32LE(packed.length, 18);
        header.writeUInt32LE(content.length, 22);
        header.writeUInt16LE(name.length, 26);
        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(20, 4);
        header.copy(entry, 6, 4, 30);
        entry.writeUInt32LE(offset, 42);
        parts.push(header, name, packed);
        directory.push(entry, name);
        offset += 30 + name.length + packed.length;
    }
    const list = Buffer.concat(directory);
    const end = Buffer.alloc(22);
    const count = Object.keys(files).length;
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(count, 8);
    end.writeUInt16LE(count, 10);
    end.writeUInt32LE(list.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, list, end]);
}
