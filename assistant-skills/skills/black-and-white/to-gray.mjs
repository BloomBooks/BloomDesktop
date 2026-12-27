#!/usr/bin/env node
// Turns the pictures of a book into shades of gray that print well, with the picture program that comes
// with Bloom. It needs Node 20 or later and no installation.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileNameFromUrl } from "../../tools/compare/book-model.mjs";
import {
    all,
    applyEdits,
    attr,
    attrEdit,
    bookFile,
    parseBook,
} from "../../tools/lib/books.mjs";
import {
    escapeHtml,
    numberOption,
    plural,
    runTool,
    ToolError,
    writeOutput,
} from "../../tools/lib/command.mjs";
import { findGm } from "../../tools/lib/installed-bloom.mjs";
import {
    isPng,
    pictureSize,
    readPictures,
    withCreditOf,
    withoutPngColorNotes,
} from "../../tools/lib/pictures.mjs";

const kUsage = `Turns the pictures of a book into shades of gray that print well.

  node to-gray.mjs <book> --out <folder> [--mix <n>] [--level <b,g,w>] [--pictures <a.jpg>]...
      Makes the gray pictures in <folder>, outside the collection, with compare.html, which shows each
      beside its original. The book does not change.
  node to-gray.mjs <copy of the book> --write [--mix <n>] [--level <b,g,w>]
      Puts them into the book, under new names that end in "-bw", and changes every place that names one:
      the pages, the cover, the data div. Use it on a copy that tools/copy-book made.

The brightest of red, green and blue becomes the gray. So strong colors go nearly white, and dark ink lines
stay dark, where an ordinary conversion turns a colored drawing into gray mud. The size stays, and the credit
inside each file (artist, copyright, license) goes along.

  --mix <n>            0 to 100: how much of an ordinary gray to blend in (0). Shapes with no outline, such as
                       faces or clothes in a painting, vanish at 0. Try 35, or 70 for a pale painting.
  --level <b,g,w>      what becomes black, the gamma, and what becomes white ("14%,1.5,88%"). A higher first
                       number makes lines blacker, a higher gamma makes grays lighter.
  --pictures <name>    with --out: only this picture. May be repeated.
  --json               print what was done as JSON

Covers the story pages and the cover picture. Logos on the front and back pages stay, since Bloom puts them
there. Exit code: 0 done, 1 when a picture could not be converted.`;

const grayName = (name) => {
    const { name: base, ext } = path.parse(name);
    return `${base}-bw${ext}`;
};

/**
 * Makes one gray picture. GraphicsMagick cannot open a path with letters such as ŋ or Cyrillic ones, so
 * it works in a temporary folder, on files with plain names that are given without their folder.
 */
function makeGray(gm, original, extension, { mix, level }) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-gray-"));
    const run = (...args) => {
        const result = spawnSync(gm, args, { cwd: work, encoding: "utf8" });
        if (result.status !== 0)
            throw new Error(
                (result.stderr || String(result.error)).trim().split("\n")[0],
            );
    };
    try {
        const [from, to] = [`in${extension}`, `out${extension}`];
        // Of a PNG with clear parts, the colors become gray without them, and the last step puts them back.
        const hasClearParts =
            extension === ".png" &&
            isPng(original) &&
            ([4, 6].includes(original[25]) || original.includes("tRNS"));
        const opaque = [
            "convert",
            from,
            ...(hasClearParts
                ? ["+matte"]
                : ["-background", "white", "-flatten"]),
        ];
        fs.writeFileSync(path.join(work, from), original);
        // The third channel of HWB is the darkness of the brightest color.
        run(
            ...opaque,
            "-colorspace",
            "HWB",
            "-channel",
            "Blue",
            "-negate",
            "bright.png",
        );
        if (mix) {
            run(...opaque, "-colorspace", "GRAY", "plain.png");
            run(
                "composite",
                "-dissolve",
                String(mix),
                "plain.png",
                "bright.png",
                "mixed.png",
            );
        }
        const last = [
            "-level",
            level,
            "-colorspace",
            "GRAY",
            "+profile",
            "ICM",
            "-quality",
            "88",
        ];
        run("convert", mix ? "mixed.png" : "bright.png", ...last, to);
        if (hasClearParts)
            run("composite", "-compose", "CopyOpacity", from, to, to);
        const made = withoutPngColorNotes(fs.readFileSync(path.join(work, to)));
        const [was, is] = [pictureSize(original), pictureSize(made)];
        if (was?.width !== is?.width || was?.height !== is?.height)
            throw new Error("the size changed on the way");
        return withCreditOf(original, made);
    } finally {
        fs.rmSync(work, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 100,
        });
    }
}

/** The page file with new names for the pictures in `names`, a map from old to new, and nothing else changed. */
export function renamePictures(html, names) {
    const document = parseBook(html, true);
    const edits = [];
    const setAttribute = (...change) => edits.push(attrEdit(...change));
    for (const node of all(document, () => true)) {
        const src = attr(node, "src");
        const newSrc = src && names.get(fileNameFromUrl(src));
        if (newSrc) setAttribute(node, "src", encodeURIComponent(newSrc));
        const style = attr(node, "style");
        const newStyle = style?.replace(
            /(url\(\s*['"]?)([^'")]+)/g,
            (whole, start, url) => {
                const name = names.get(fileNameFromUrl(url));
                return name
                    ? start + encodeURIComponent(name).replaceAll("'", "%27")
                    : whole;
            },
        );
        if (newStyle !== style) setAttribute(node, "style", newStyle);
        // Bloom writes "This picture, dog.png, is missing..." in the alt of some pictures.
        const alt = attr(node, "alt");
        const inAlt =
            alt && [...names.keys()].find((name) => alt.includes(name));
        if (inAlt)
            setAttribute(
                node,
                "alt",
                alt.replace(inAlt, () => names.get(inAlt)),
            );
        if (attr(node, "data-book") === "coverImage")
            for (const child of node.childNodes ?? []) {
                const name =
                    child.nodeName === "#text" && names.get(child.value.trim());
                if (!name) continue;
                const { startOffset, endOffset } = child.sourceCodeLocation;
                edits.push({
                    start: startOffset,
                    end: endOffset,
                    text: escapeHtml(name),
                });
            }
    }
    return applyEdits(html, edits);
}

function compareSheet(made, folder, out) {
    const show = (file) =>
        `<img src="${escapeHtml(pathToFileURL(file).href)}">`;
    const rows = made.map(
        (m) =>
            `<tr><td>${show(path.join(folder, m.from))}</td><td>${show(path.resolve(out, m.to))}</td></tr><tr><th colspan="2">${escapeHtml(m.from)}, ${escapeHtml(m.page)}</th></tr>`,
    );
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Before and after</title><style>body{font:16px sans-serif}td{width:50%}img{max-width:100%;max-height:90vh}th{padding-bottom:2em;font-weight:normal}</style></head><body><table>${rows.join("\n")}</table></body></html>`;
}

function main([folder, ...others], options) {
    if (!folder || others.length || !options.out === !options.write)
        throw new ToolError(kUsage);
    if (!fs.existsSync(folder))
        throw new ToolError(`There is nothing at ${folder}`);
    const mix = numberOption(options, "mix", 0);
    const level = options.level ?? "14%,1.5,88%";
    if (mix > 100) throw new ToolError("--mix goes from 0 to 100");
    if (!/^[\d.]+%,[\d.]+,[\d.]+%$/.test(level))
        throw new ToolError(
            `--level needs three numbers such as "14%,1.5,88%", not "${level}"`,
        );
    const file = bookFile(folder);
    const gm = findGm();
    if (!gm)
        throw new ToolError(
            "There is no Bloom on this computer to take the picture program (gm.exe) from.",
        );
    if (options.pictures && options.write)
        throw new ToolError("--pictures goes with --out only");

    const pictures = new Map();
    for (const p of readPictures(folder))
        if (!/^placeHolder\.png$/i.test(p.name) && !pictures.has(p.name))
            pictures.set(p.name, p);
    for (const name of options.pictures ?? [])
        if (!pictures.has(name))
            throw new ToolError(
                `No page of the book uses a picture called ${name}`,
            );
    const made = [];
    const problems = [];
    for (const { name, page, bytes } of pictures.values()) {
        if (options.pictures && !options.pictures.includes(name)) continue;
        const { name: base, ext } = path.parse(name);
        if (base.endsWith("-bw")) continue; // Done in an earlier run.
        try {
            if (!bytes) throw new Error("the file is missing");
            if (!/^\.(png|jpe?g)$/i.test(ext))
                throw new Error(`cannot convert ${ext} files`);
            const gray = makeGray(gm, bytes, ext.toLowerCase(), { mix, level });
            made.push({ from: name, to: grayName(name), page, gray });
        } catch (error) {
            problems.push(
                `${page}: ${name} was left as it is: ${error.message}`,
            );
        }
    }
    if (options.write) {
        const taken = made.filter((m) =>
            fs.existsSync(path.join(folder, m.to)),
        );
        if (taken.length)
            throw new ToolError(
                `The book already has files called ${taken.map((m) => m.to).join(", ")}`,
            );
        for (const m of made) fs.writeFileSync(path.join(folder, m.to), m.gray);
        const html = fs.readFileSync(file, "utf8"); // with its byte-order mark, which stays
        if (made.length)
            fs.writeFileSync(
                file,
                renamePictures(html, new Map(made.map((m) => [m.from, m.to]))),
            );
    } else {
        for (const m of made) writeOutput(path.join(options.out, m.to), m.gray);
        writeOutput(
            path.join(options.out, "compare.html"),
            compareSheet(made, path.resolve(folder), options.out),
        );
    }
    const pairs = made.map(({ from, to, page }) => ({ from, to, page }));
    if (options.json)
        console.log(
            JSON.stringify(
                { written: !!options.write, pictures: pairs, problems },
                null,
                1,
            ),
        );
    else {
        for (const p of pairs) console.log(`${p.page}: ${p.from} -> ${p.to}`);
        console.log(
            options.write
                ? `${plural(made.length, "gray picture")} put into the book. Its color pictures are still in the folder; Bloom deletes them, since no page uses them.`
                : `${plural(made.length, "gray picture")} in ${path.resolve(options.out)}. Open compare.html there.`,
        );
    }
    for (const problem of problems) console.error(problem);
    return problems.length ? 1 : 0;
}

await runTool(
    import.meta.url,
    kUsage,
    {
        out: { type: "string" },
        write: { type: "boolean" },
        mix: { type: "string" },
        level: { type: "string" },
        pictures: { type: "string", multiple: true },
    },
    main,
);
