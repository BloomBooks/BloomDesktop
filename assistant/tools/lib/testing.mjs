// Small books for the tests of the tools, made in a temporary folder.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const textBox = (lang, text, { id, isShown = true, key, style = "normal-style" } = {}) =>
    `<div class="bloom-editable ${style} ${id ? "audio-sentence" : ""} ${isShown ? "bloom-visibility-code-on" : ""}" lang="${lang}"${id ? ` id="${id}"` : ""}${key ? ` data-book="${key}"` : ""}>${text.startsWith("<") ? text : `<p>${text}</p>`}</div>`;
export const group = (...boxes) => `<div class="bloom-translationGroup">${boxes.join("")}</div>`;
export const picture = (name, inside = "") =>
    `<div class="bloom-canvas"><img src="${encodeURIComponent(name)}" data-creator="Ana" data-copyright="© Ana" data-license="cc-by"></img>${inside}</div>`;
export const description = (...boxes) =>
    `<div class="bloom-translationGroup bloom-imageDescription">${boxes.join("")}</div>`;
export const page = (
    number,
    content,
    { classes = "numberedPage customPage", attributes = "" } = {},
) =>
    `<div class="bloom-page ${classes} A5Portrait" id="page-${number}" data-page-number="${number}" ${attributes}><div class="pageLabel" lang="en">Label</div><div class="marginBox">${content}</div></div>`;
export const coverPage = () =>
    `<div class="bloom-page bloom-frontMatter A5Portrait" id="cover" data-page-number="" data-xmatter-page="frontCover"><div class="marginBox">${group(textBox("en", "My Cat", { key: "bookTitle" }))}</div></div>`;

/** Two panes, one above the other. `second` is how many percent the lower one takes. */
export const split = (top, bottom, second = 50) => {
    const inner = (x) =>
        x.includes('class="split-pane ') ? x : `<div class="split-pane-component-inner">${x}</div>`;
    return `<div class="split-pane horizontal-percent"><div class="split-pane-component position-top" style="bottom: ${second}%">${inner(top)}</div><div class="split-pane-divider horizontal-divider" style="bottom: ${second}%"></div><div class="split-pane-component position-bottom" style="height: ${second}%">${inner(bottom)}</div></div>`;
};

const kTitle = '<div data-book="bookTitle" lang="en"><p>My Cat</p></div>';
export const bookHtml = ({ pages, data = "", head = "", title = kTitle }) =>
    `\uFEFF<!DOCTYPE html>\n<html><head><meta charset="UTF-8"></meta>${head}</head><body><div id="bloomDataDiv"><div data-book="contentLanguage1" lang="*">en</div>${title}${data}</div>${pages.join("")}</body></html>`;

/** A temporary folder that is a collection, removed when the test is over. */
export function makeCollection(t, { settings = "", name = "Cats" } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-test-"));
    t.after(() =>
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
    );
    // Snapshots of test collections must not land among the person's own.
    const before = process.env.BLOOM_ASSISTANT_SNAPSHOTS;
    process.env.BLOOM_ASSISTANT_SNAPSHOTS = path.join(root, "snapshots");
    t.after(() => {
        if (before === undefined) delete process.env.BLOOM_ASSISTANT_SNAPSHOTS;
        else process.env.BLOOM_ASSISTANT_SNAPSHOTS = before;
    });
    const folder = path.join(root, name);
    fs.mkdirSync(folder);
    fs.writeFileSync(
        path.join(folder, `${name}.bloomCollection`),
        `<?xml version="1.0"?><Collection><Language1Iso639Code>en</Language1Iso639Code><Language1Name>English</Language1Name><XMatterPack>Device</XMatterPack><BrandingProjectName>Default</BrandingProjectName>${settings}</Collection>`,
    );
    const makeBook = (bookName, { files = {}, meta = {}, ...html }) => {
        const book = path.join(folder, bookName);
        const all = {
            [`${bookName}.htm`]: bookHtml(html),
            "meta.json": JSON.stringify({ bookInstanceId: `id-of-${bookName}`, ...meta }),
            ...files,
        };
        for (const [file, content] of Object.entries(all)) {
            fs.mkdirSync(path.dirname(path.join(book, file)), { recursive: true });
            fs.writeFileSync(path.join(book, file), content);
        }
        return book;
    };
    return { root, folder, makeBook };
}

/** Runs a tool as the AI does: { code, out, err, json() }. */
export function runCli(importMetaUrl, tool, args, env = {}) {
    const script = fileURLToPath(new URL(tool, importMetaUrl));
    const result = spawnSync(process.execPath, [script, ...args], {
        encoding: "utf8",
        env: { ...process.env, ...env },
    });
    return {
        code: result.status,
        out: result.stdout,
        err: result.stderr,
        json: () => JSON.parse(result.stdout),
    };
}

/** The package under another path: a link to its folder, as a person or a program may have made one. */
export function linkToPackage(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-link-"));
    const link = path.join(root, "guide");
    fs.symlinkSync(fileURLToPath(new URL("../..", import.meta.url)), link, "junction");
    t.after(() => {
        fs.unlinkSync(link); // first, so that nothing behind it is deleted
        fs.rmdirSync(root);
    });
    return pathToFileURL(link + path.sep);
}

/** Every tool answers --help, and refuses an unknown option with its usage. */
export function checkUsage(importMetaUrl, tool) {
    const help = runCli(importMetaUrl, tool, ["--help"]);
    assert.equal(help.code, 0, help.err);
    assert.match(help.out, new RegExp(`node ${path.basename(tool)}`));
    const wrong = runCli(importMetaUrl, tool, ["--no-such-option"]);
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /no-such-option[\s\S]*node /);
}

// ---- pictures ----

const xmp = ({ artist, copyright, license }) =>
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description cc:license="${license}"><dc:rights><rdf:Alt><rdf:li xml:lang="x-default">${copyright}</rdf:li></rdf:Alt></dc:rights><dc:creator><rdf:Seq><rdf:li>${artist}</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>`;
export const kCredit = {
    artist: "Ana &amp; Bo",
    copyright: "© Ana",
    license: "http://creativecommons.org/licenses/by/4.0/",
};

/** A PNG with nothing but a size, and a credit if one is given. No program can show it. */
export function fakePng(width, height, credit) {
    const chunk = (type, data) => {
        const length = Buffer.alloc(4);
        length.writeUInt32BE(data.length);
        return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
    };
    const size = Buffer.alloc(13);
    size.writeUInt32BE(width, 0);
    size.writeUInt32BE(height, 4);
    const text =
        credit &&
        Buffer.concat([
            Buffer.from("XML:com.adobe.xmp\0\0\0\0\0", "latin1"),
            Buffer.from(xmp(credit)),
        ]);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", size),
        ...(text ? [chunk("iTXt", text)] : []),
        chunk("IEND", Buffer.alloc(0)),
    ]);
}

/** The same as a JPEG. */
export function fakeJpeg(width, height, credit) {
    const segment = (marker, data) => {
        const head = Buffer.from([0xff, marker, 0, 0]);
        head.writeUInt16BE(data.length + 2, 2);
        return Buffer.concat([head, data]);
    };
    const frame = Buffer.from([
        8,
        height >> 8,
        height & 255,
        width >> 8,
        width & 255,
        1,
        1,
        0x11,
        0,
    ]);
    return Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        ...(credit
            ? [segment(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0${xmp(credit)}`))]
            : []),
        segment(0xc0, frame),
        Buffer.from([0xff, 0xda, 0xff, 0xd9]),
    ]);
}
