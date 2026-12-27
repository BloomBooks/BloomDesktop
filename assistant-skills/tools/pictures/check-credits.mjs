#!/usr/bin/env node
// Checks that the pictures of a book kept their credits: artist, copyright and license, in the files.
// The comparison tool sees only the credits on the pages. It needs Node 20 or later, and only reads.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { plural, runTool, ToolError } from "../lib/command.mjs";
import {
    hasCredit,
    licenseName,
    readCredit,
    readPictures,
} from "../lib/pictures.mjs";
import { openBooks, pairWithBefore } from "./sources.mjs";

const kUsage = `Checks that no picture lost its credit when pictures were changed. It only reads.

  node check-credits.mjs <before> <after> [--json]

Each is a book, a collection, or "<collection>@<snapshot number>" of tools/snapshot. It pairs the pictures by
their place: the same page and the same position on it. So the files may have new names. For each pair it
compares the artist, the copyright and the license inside the two files.

Why it matters: Bloom reads the credit from the picture file and writes it over the one on the page. When a
program saves a picture without its credit, the artist's name disappears from the book. Many programs do
that, Bloom's gm.exe too when it writes a PNG or changes the type of a file.

Exit code: 0 every credit is still there, 3 one was lost or changed, 1 could not compare.`;

const kParts = ["artist", "copyright", "license"];
const text = (c) =>
    kParts
        .map((k) => (k === "license" ? licenseName(c[k]) : c[k]))
        .filter(Boolean)
        .join(", ") || "none";

/** Compares the pictures of two books: [{ page, before, after, problem }], with a problem for those that need one. */
export function compareCredits(beforeFolder, afterFolder) {
    const placed = (folder) => {
        const onPage = new Map();
        return readPictures(folder).map((p) => {
            const key = p.pageId || p.page;
            const position = onPage.get(key) ?? 0;
            onPage.set(key, position + 1);
            return { ...p, place: `${key} ${position}` };
        });
    };
    const earlier = new Map(placed(beforeFolder).map((p) => [p.place, p]));
    return placed(afterFolder).map((p) => {
        const old = earlier.get(p.place);
        const row = { page: p.page, after: p.name, before: old?.name };
        if (!old) return { ...row, note: "no picture was there before" };
        if (!p.exists) return { ...row, problem: "the new file is missing" };
        if (!old.exists) return { ...row, note: "the earlier file is missing" };
        if (p.bytes.equals(old.bytes)) return row;
        const [was, is] = [readCredit(old.bytes), readCredit(p.bytes)];
        const changed = kParts.filter((k) => was[k] !== is[k]);
        if (!changed.length)
            return { ...row, isChanged: true, credit: text(is) };
        const isLost = hasCredit(was) && !hasCredit(is);
        const problem = isLost
            ? `the credit is gone (${text(was)})`
            : `the ${changed.join(" and the ")} changed: it was ${text(was)}, and is ${text(is)}`;
        return { ...row, isChanged: true, problem };
    });
}

function main([before, after, ...others], options) {
    if (!after || others.length) throw new ToolError(kUsage);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-credits-"));
    try {
        const pairs = pairWithBefore(
            openBooks(after, temp),
            openBooks(before, temp),
        );
        const books = pairs.map((p) => ({
            book: p.after.name,
            pictures: compareCredits(p.before.folder(), p.after.folder()),
        }));
        const all = books.flatMap((b) => b.pictures);
        const problems = all.filter((p) => p.problem);
        if (options.json) console.log(JSON.stringify(books, null, 1));
        else {
            for (const { book, pictures } of books)
                for (const p of pictures.filter((x) => x.problem))
                    console.log(`${book}, ${p.page}: ${p.after}: ${p.problem}`);
            const changed = all.filter((p) => p.isChanged);
            const none = changed.filter((p) => p.credit === "none").length;
            console.log(
                `${plural(all.length, "picture")} in ${plural(books.length, "book")}: ${changed.length} have other files than before, and ${problems.length ? `${problems.length} OF THEM HAVE A PROBLEM WITH THE CREDIT` : "all of these kept their credit"}.${none ? ` ${none} had no credit in the file before either.` : ""}`,
            );
        }
        return problems.length ? 3 : 0;
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
}

await runTool(import.meta.url, kUsage, {}, main);
