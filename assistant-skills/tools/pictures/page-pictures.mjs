#!/usr/bin/env node
// Makes pictures of the pages of a book: all on one sheet, single pages, or before and after.
// It needs Node 20 or later, and Microsoft Edge or Google Chrome. It never changes a book.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
    checkOutputPlace,
    escapeHtml,
    listOption,
    numberOption,
    plural,
    runTool,
    ToolError,
} from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { noteAboutTails, photographBubbles } from "./bubble-pictures.mjs";
import { awaitsLayout, cautions, openBook, withBrowser } from "./browser.mjs";
import { openBooks, pairWithBefore } from "./sources.mjs";

const kUsage = `Makes pictures of pages, for you and for the person to look at. It never changes a book.

  node page-pictures.mjs <book> --out <folder>                      the whole book on sheets
  node page-pictures.mjs <book> --out <folder> --pages 4,7,cover    each of these pages, full size
  node page-pictures.mjs <book> --out <folder> --before <earlier>   the pages that look different, in pairs
  node page-pictures.mjs <collection> --out <folder>                each book's cover and two pages, on sheets
  node page-pictures.mjs <book> --out <folder> --bubbles 4          for placing speech bubbles on this page: its
                                                                    canvas, enlarged, under a grid that counts as
                                                                    left, top and tipX do, and where each tail points

<earlier> is another copy of the book, or "<collection>@<snapshot number>" of tools/snapshot. In a pair both
pages have the same scale, and a picture always holds the whole page.

  --pages <list>    the numbers printed on the pages, page ids, or front and back pages by name: cover,
                    title, credits, ... With --before: these pairs, and not only those that differ.
  --show <tags>     turn on these languages, such as fr,en, in the pictures. A page that you added in a
                    language that the book does not show is blank until Bloom has opened the book.
  --hide <tags>     turn languages off
  --scale <n>       size of single pages (1 is 96 dots per inch)
  --most <n>        at most this many pairs (8)
  --json            print the names of the pictures, and the notes, as JSON

Bloom's own fonts are used, from the installed Bloom. Read the notes that it prints: with a missing font the
lines break elsewhere. These are pictures of the files as they are now. Bloom may still move an older book to
a newer look: for that, picture a copy that Bloom has updated. Exit code: 0 done, 1 failed.`;

const kSheet = { width: 1560, height: 1560, longSide: 440, gap: 16, label: 24 };
const kStyle = `body{margin:0;background:#888;font:15px "Segoe UI",Arial,sans-serif;width:max-content}
main{display:flex;flex-wrap:wrap;gap:${kSheet.gap}px;padding:${kSheet.gap}px;align-items:flex-start}
figure{margin:0}figcaption{height:${kSheet.label}px;color:#fff;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}b{display:block;min-height:${kSheet.label}px;color:#ff0}img{display:block}
.canvas-and-tails{flex-wrap:nowrap;width:max-content}.canvas-and-tails>div{display:grid;grid-auto-flow:column;gap:${kSheet.gap}px}`;

/** Photographs a web page made of pictures with captions. */
export async function compose(browser, inside, file) {
    const page = path.join(browser.folder, "sheet.htm");
    fs.writeFileSync(
        page,
        `<!DOCTYPE html><meta charset="UTF-8"><style>${kStyle}</style><body>${inside}`,
    );
    const tab = await browser.open(page);
    const size = await tab.run(async () => {
        /* global document */
        await Promise.all([...document.images].map((i) => i.decode()));
        const r = document.body.getBoundingClientRect();
        return {
            x: 0,
            y: 0,
            width: Math.ceil(r.width),
            height: Math.ceil(r.height),
        };
    });
    fs.writeFileSync(file, await tab.photograph(size));
    await tab.close();
    return file;
}

export const figure = ({ png, width, height, label, question = "" }) =>
    `<figure style="width:${Math.round(width)}px"><figcaption>${escapeHtml(label)}</figcaption>${question && `<b>${escapeHtml(question)}</b>`}<img width="${Math.round(width)}" height="${Math.round(height)}" src="data:image/png;base64,${png.toString("base64")}"></figure>`;

/** Puts cells on as many sheets as needed. A sheet stays small enough for an AI to see it at full size. */
async function makeSheets(browser, cells, nameOf) {
    const wide = Math.max(...cells.map((c) => c.width)) + kSheet.gap;
    const high =
        Math.max(...cells.map((c) => c.height)) + kSheet.gap + kSheet.label;
    const columns = Math.max(1, Math.floor((kSheet.width - kSheet.gap) / wide));
    const perSheet =
        columns * Math.max(1, Math.floor((kSheet.height - kSheet.gap) / high));
    const files = [];
    const count = Math.ceil(cells.length / perSheet);
    for (let i = 0; i < count; i++) {
        const some = cells.slice(i * perSheet, (i + 1) * perSheet);
        const inside = `<main style="width:${Math.ceil(Math.min(columns, some.length) * wide)}px">${some.map(figure).join("")}</main>`;
        files.push(
            await compose(
                browser,
                inside,
                nameOf(count > 1 ? ` ${i + 1} of ${count}` : ""),
            ),
        );
    }
    return files;
}

async function cellOf(book, page, label = page.name) {
    const scale = kSheet.longSide / Math.max(page.width, page.height);
    const png = await book.tab.photograph(page, scale);
    return {
        png,
        width: page.width * scale,
        height: page.height * scale,
        label,
    };
}

/** The pages that the caller named, in the order of the book. */
export function choosePages(book, wanted) {
    const names = {
        cover: "front cover",
        title: "title page",
        back: "outside back cover",
    };
    const matches = (page, w) => {
        const word = (names[w.toLowerCase()] ?? w).toLowerCase();
        return (
            page.number === w ||
            page.id === w ||
            (!page.number && page.name === word) ||
            page.name === `page ${word}`
        );
    };
    const missing = wanted.filter(
        (w) => !book.pages.some((p) => matches(p, w)),
    );
    if (missing.length)
        throw new ToolError(
            `There is no page ${missing.join(", ")}. The pages are: ${book.pages.map((p) => p.number || p.name).join(", ")}`,
        );
    return book.pages.filter((p) => wanted.some((w) => matches(p, w)));
}

/** One picture for each canvas of the pages: the canvas under a grid, with the end of each tail beside it. */
async function makeBubblePictures(browser, book, pages, nameOf) {
    const files = [];
    const notes = [];
    for (const page of pages) {
        const pictures = await photographBubbles(book, page);
        if (!pictures.length)
            throw new ToolError(
                `There is no .bloom-canvas on ${page.name}. If it has a picture, have Bloom finish the book first (tools/bloom/bloom.mjs finish).`,
            );
        for (const { canvas, ends, rows } of pictures) {
            const beside = ends.length
                ? `<div style="grid-template-rows:repeat(${rows},max-content)">${ends.map(figure).join("")}</div>`
                : "";
            files.push(
                await compose(
                    browser,
                    `<main class="canvas-and-tails">${figure(canvas)}${beside}</main>`,
                    nameOf(` ${page.name} bubbles`),
                ),
            );
            for (const { words, x, y, isOutside } of ends)
                notes.push(
                    `The tail of "${words}" ends at ${Math.round(x)}, ${Math.round(y)}${isOutside ? ", outside the canvas" : ""}. Answer the questions in the picture. For each no, read better numbers from the grid.`,
                );
        }
    }
    return { files, notes };
}

/** The person's file names must not depend on what Windows forbids in them. */
export const fileName = (text) =>
    text
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 100);

async function makePairs(browser, after, before, options, nameOf) {
    const folders = [after.folder(), before.folder()];
    const both = { ...options, isRefitted: folders.some(awaitsLayout) };
    const [now, old] = [
        await openBook(browser, folders[0], both),
        await openBook(browser, folders[1], both),
    ];
    const pages = options.pages ? choosePages(now, options.pages) : now.pages;
    const pairs = [];
    const pictured = [];
    let skipped = 0;
    let unpaired = 0;
    for (const page of pages) {
        const earlier = old.pages.find((p) => p.id === page.id);
        if (!earlier) {
            unpaired++;
            continue;
        }
        const [a, b] = [
            await old.tab.photograph(earlier),
            await now.tab.photograph(page),
        ];
        if (!options.pages && a.equals(b)) continue;
        if (pairs.length === options.most) {
            skipped++;
            continue;
        }
        pictured.push(page);
        // Pages of different sizes keep their proportion: a phone page beside an A4 page looks small.
        const scale = Math.min(1, 1100 / Math.max(page.height, earlier.height));
        const cells = [
            {
                png: a,
                width: earlier.width * scale,
                height: earlier.height * scale,
                label: `BEFORE  ${earlier.name}`,
            },
            {
                png: b,
                width: page.width * scale,
                height: page.height * scale,
                label: `AFTER  ${page.name}`,
            },
        ];
        const width = Math.ceil(
            cells[0].width + cells[1].width + 3 * kSheet.gap,
        );
        const inside = `<main style="flex-wrap:nowrap;width:${width - 2 * kSheet.gap}px">${cells.map(figure).join("")}</main>`;
        pairs.push(
            await compose(
                browser,
                inside,
                nameOf(` ${page.name} before and after`),
            ),
        );
    }
    const notes = [
        ...(await noteAboutTails(now, pictured)),
        ...new Set([...cautions(now), ...cautions(old)]),
    ];
    if (!pairs.length) notes.push("No page looks different.");
    if (skipped)
        notes.push(
            `${plural(skipped, "more page")} also differ. Use --pages or --most.`,
        );
    if (unpaired)
        notes.push(
            `${plural(unpaired, "page")} of the new book are not in the earlier one (matched by page id).`,
        );
    await now.close();
    await old.close();
    return { files: pairs, notes };
}

async function main([given, ...others], options) {
    if (others.length)
        throw new ToolError(`Name one book or collection.\n\n${kUsage}`);
    if (!options.out)
        throw new ToolError(
            "Say with --out in which folder to put the pictures",
        );
    const wanted = {
        show: listOption(options, "show"),
        hide: listOption(options, "hide"),
        pages: listOption(options, "pages"),
        bubbles: listOption(options, "bubbles"),
        most: numberOption(options, "most", 8),
    };
    // Another language can have the bubbles in other places, which data-bubble does not say.
    const other = ["before", "show", "hide", "pages", "scale"].find(
        (name) => options[name],
    );
    if (wanted.bubbles && other)
        throw new ToolError(
            `Use --bubbles without --${other}: it names the pages itself, and shows the book as it is now, in its own language.`,
        );
    const out = checkOutputPlace(path.join(options.out, "x.png")).slice(0, -6);
    fs.mkdirSync(out, { recursive: true });

    const made = await withBrowser(async (browser) => {
        const temp = path.join(browser.folder, "snapshot");
        const books = openBooks(given, temp);
        const used = new Set();
        const nameFor = (book) => (rest) => {
            const name = fileName(book.name + rest);
            // A book can start its page numbers again, and then has two pages with one name.
            let own = name;
            for (let n = 2; used.has(own.toLowerCase()); n++)
                own = `${name} (${n})`;
            used.add(own.toLowerCase());
            return path.join(out, `${own}.png`);
        };
        if (options.before) {
            const results = [];
            for (const { after, before } of pairWithBefore(
                books,
                openBooks(options.before, temp),
            ))
                results.push({
                    book: after.name,
                    ...(await makePairs(
                        browser,
                        after,
                        before,
                        wanted,
                        nameFor(after),
                    )),
                });
            return results;
        }
        if (books.length > 1 && wanted.bubbles)
            throw new ToolError("Name one book with --bubbles.");
        if (books.length > 1)
            return [
                await sheetOfCollection(
                    browser,
                    books,
                    wanted,
                    nameFor({ name: "Books" }),
                ),
            ];
        const [book] = books;
        const open = await openBook(browser, book.folder(), wanted);
        if (wanted.bubbles) {
            const pages = choosePages(open, wanted.bubbles);
            const made = await makeBubblePictures(
                browser,
                open,
                pages,
                nameFor(book),
            );
            made.notes.push(...cautions(open));
            return [{ book: book.name, ...made }];
        }
        const files = [];
        const notes = [];
        if (wanted.pages) {
            const pages = choosePages(open, wanted.pages);
            notes.push(...(await noteAboutTails(open, pages)));
            for (const page of pages) {
                const file = nameFor(book)(` ${page.name}`);
                fs.writeFileSync(
                    file,
                    await open.tab.photograph(
                        page,
                        numberOption(options, "scale", 1),
                    ),
                );
                files.push(file);
            }
        } else {
            const cells = [];
            for (const page of open.pages) cells.push(await cellOf(open, page));
            files.push(...(await makeSheets(browser, cells, nameFor(book))));
        }
        notes.push(...cautions(open));
        return [{ book: book.name, files, notes }];
    });

    if (options.json) console.log(JSON.stringify(made, null, 1));
    else
        for (const { files, notes } of made) {
            for (const file of files) console.log(file);
            for (const note of notes) console.log(`   ${note}`);
        }
}

/** A few pages of each book, for choosing among them. */
async function sheetOfCollection(browser, books, wanted, nameOf) {
    const cells = [];
    const notes = new Set();
    for (const book of books) {
        const open = await openBook(browser, book.folder(), wanted);
        const story = open.pages.filter((p) => p.number);
        const chosen = [
            open.pages[0],
            story[Math.floor(story.length / 3)],
            story[Math.floor((story.length * 2) / 3)],
        ];
        for (const page of new Set(chosen.filter(Boolean)))
            cells.push(
                await cellOf(
                    open,
                    page,
                    page === open.pages[0]
                        ? book.name
                        : `${page.name}, ${book.name}`,
                ),
            );
        for (const note of cautions(open)) notes.add(`${book.name}: ${note}`);
        await open.close();
    }
    return {
        book: "all",
        files: await makeSheets(browser, cells, nameOf),
        notes: [...notes],
    };
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    {
        out: text,
        pages: text,
        bubbles: text,
        before: text,
        show: text,
        hide: text,
        scale: text,
        most: text,
    },
    outsideSandbox(import.meta.url, main),
);
