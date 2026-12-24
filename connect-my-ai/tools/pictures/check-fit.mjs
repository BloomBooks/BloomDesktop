#!/usr/bin/env node
// Measures whether the text of books fits its place on the page. The validator and the comparison
// tool cannot see this. It needs Node 20 or later, and Microsoft Edge or Google Chrome.
// It never changes a book.

import path from "node:path";
import { numberOption, plural, runTool, ToolError } from "../lib/command.mjs";
import { awaitsLayout, cautions, openBook, withBrowser } from "./browser.mjs";
import { openBooks, pairWithBefore } from "./sources.mjs";

const kUsage = `Measures whether the text on each page fits. It never changes a book.

  node check-fit.mjs <book or collection>
  node check-fit.mjs <book or collection> --before <earlier>     only the pages that got worse

<earlier> is another copy, or "<collection>@<snapshot number>" of tools/snapshot. Many books have old faults,
so after a change use --before. It reports, for each page:

  cut off            words of which a part does not show, because something around them hides what sticks out,
                     or because they are beyond the page
  runs over          text that goes beyond its own pane or box, and may cover something else
  near the edge      text closer to the edge of the page than --edge
  touches a picture  text closer to a picture than --gap
  words gone, words appeared   (with --before) the page shows fewer or more words than it did

  --edge <mm>        3 unless you say otherwise. Many printers cannot print the outer 4 to 5 mm.
  --gap <mm>         1
  --book <name>      only this book (its folder name). May be repeated.
  --show <tags>      also turn on these languages, such as fr
  --matter           measure the front and back pages too. Bloom builds those anew when it updates a book.
  --json             every measurement, for a program to read

It measures the ink of each word with Bloom's own fonts, in the files as they are now. When it names a missing
font, the lines break elsewhere, and a result near the limit is not certain. Look at the pages that it names
with page-pictures.mjs. Exit code: 0 nothing found, 3 something found, 1 could not measure.`;

/** Runs in the page: measures every text that shows. Distances are in millimeters. */
function measurePages(withMatter) {
    /* global document, getComputedStyle, NodeFilter */
    const mm = (pixels) => Math.round((pixels * 25.4 * 10) / 96) / 10;
    const pen = document.createElement("canvas").getContext("2d");
    const pictureBox = (img) => {
        const r = img.getBoundingClientRect();
        let [x, y, width, height] = [r.left, r.top, r.width, r.height];
        if (getComputedStyle(img).objectFit === "contain" && img.naturalWidth) {
            const scale = Math.min(
                width / img.naturalWidth,
                height / img.naturalHeight,
            );
            x += (width - img.naturalWidth * scale) / 2;
            y += (height - img.naturalHeight * scale) / 2;
            [width, height] = [
                img.naturalWidth * scale,
                img.naturalHeight * scale,
            ];
        }
        return { left: x, top: y, right: x + width, bottom: y + height };
    };
    /** How far one box sticks out of another, at its worst side. */
    const beyond = (ink, box) =>
        Math.max(
            ink.bottom - box.bottom,
            box.top - ink.top,
            ink.right - box.right,
            box.left - ink.left,
        );
    /** The box inside the borders, which is where an element starts to hide what sticks out. */
    const inside = (e) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        const px = (side) => parseFloat(s[`border${side}Width`]) || 0;
        return {
            left: r.left + px("Left"),
            top: r.top + px("Top"),
            right: r.right - px("Right"),
            bottom: r.bottom - px("Bottom"),
        };
    };

    /** Where the ink of each word is. The box that the browser gives has room for the tallest letters of the font. */
    const readWords = (box) => {
        const words = [];
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        while (walker.nextNode()) {
            const node = walker.currentNode;
            const parent = node.parentElement;
            const style = getComputedStyle(parent);
            if (
                !node.data.trim() ||
                style.visibility === "hidden" ||
                parent.closest(".bloom-ui, label")
            )
                continue;
            pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            for (const match of node.data.matchAll(/\S+/g)) {
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                const size = pen.measureText(match[0]);
                const rects = [...range.getClientRects()].filter(
                    (r) => r.width > 0,
                );
                if (!rects.length) continue;
                const ink = {
                    left: Math.min(...rects.map((r) => r.left)),
                    right: Math.max(...rects.map((r) => r.right)),
                    top:
                        rects[0].top +
                        size.fontBoundingBoxAscent -
                        size.actualBoundingBoxAscent,
                    bottom:
                        rects.at(-1).top +
                        size.fontBoundingBoxAscent +
                        size.actualBoundingBoxDescent,
                };
                words.push({ text: match[0], ink });
            }
        }
        return words;
    };

    return [...document.querySelectorAll(".bloom-page")]
        .filter(
            (page) =>
                withMatter ||
                !(
                    page.dataset.xmatterPage ||
                    page.matches(".bloom-frontMatter, .bloom-backMatter")
                ),
        )
        .map((page) => {
            const paper = page.getBoundingClientRect();
            const pictures = [...page.querySelectorAll(".marginBox img")]
                .filter(
                    (i) =>
                        i.naturalWidth &&
                        !/placeHolder|license/i.test(i.src) &&
                        i.getBoundingClientRect().width > 0,
                )
                .map(pictureBox);
            const boxes = [];
            for (const box of page.querySelectorAll(
                ".bloom-editable, textarea",
            )) {
                if (
                    box.closest(".bloom-imageDescription, [data-target-of]") ||
                    !box.getClientRects().length
                )
                    continue;
                const words = readWords(box);
                if (!words.length) continue;
                const hiders = [];
                for (let e = box; e !== page; e = e.parentElement) {
                    const s = getComputedStyle(e);
                    if (s.overflowX !== "visible" || s.overflowY !== "visible")
                        hiders.push(e);
                }
                const limits = [paper, ...hiders.map(inside)];
                const isOnPicture = !!box.closest(
                    ".bloom-canvas, .bloom-imageContainer",
                );
                const place = box.closest(
                    ".bloom-canvas-element, .bloom-textOverPicture, .split-pane-component-inner, .marginBox",
                );
                const room = place.getBoundingClientRect();
                const gaps = isOnPicture
                    ? []
                    : words.flatMap(({ ink }) =>
                          pictures.map((p) =>
                              Math.max(
                                  p.left - ink.right,
                                  ink.left - p.right,
                                  p.top - ink.bottom,
                                  ink.top - p.bottom,
                              ),
                          ),
                      );
                const lost = words.map((w) =>
                    Math.max(...limits.map((limit) => beyond(w.ink, limit))),
                );
                // A word that is cut off is reported as that, and not also as near the edge.
                const edges = words.map((w, i) =>
                    lost[i] > 2 ? Infinity : -beyond(w.ink, paper),
                );
                const nearest = Math.min(...edges);
                boxes.push({
                    lang: box.getAttribute("lang"),
                    words: words.length,
                    cutOff: words
                        .filter((_, i) => lost[i] > 2)
                        .map((w) => w.text),
                    cutBy: mm(Math.max(0, ...lost)),
                    runsOverBy: mm(
                        Math.max(0, ...words.map((w) => beyond(w.ink, room))),
                    ),
                    toEdge: nearest === Infinity ? null : mm(nearest),
                    nearestEdgeWord: words[edges.indexOf(nearest)].text,
                    toPicture: gaps.length ? mm(Math.min(...gaps)) : null,
                });
            }
            return {
                id: page.id,
                words: boxes.reduce((sum, b) => sum + b.words, 0),
                boxes,
            };
        });
}

const kSlack = 0.6; // mm: less than this is a rounding of the layout, not something that a reader sees
const few = (words) =>
    `“${words.slice(0, 8).join(" ")}${words.length > 8 ? " …" : ""}”`;

/** What is wrong with a page: [{ kind, size, text }], where a larger size is worse. */
export function findFaults(page, limits) {
    return page.boxes.flatMap((b) => {
        const where = b.lang ? ` (${b.lang})` : "";
        const faults = [];
        if (b.cutOff.length)
            faults.push({
                kind: "cut off",
                size: b.cutOff.length,
                text: `${plural(b.cutOff.length, "word")}${where}, up to ${b.cutBy} mm: ${few(b.cutOff)}`,
            });
        else if (b.runsOverBy > kSlack)
            faults.push({
                kind: "runs over",
                size: b.runsOverBy,
                text: `the text${where} goes ${b.runsOverBy} mm beyond its box`,
            });
        if (b.toEdge !== null && b.toEdge < limits.edge)
            faults.push({
                kind: "near the edge",
                size: limits.edge - b.toEdge,
                text: `“${b.nearestEdgeWord}”${where} is ${b.toEdge} mm from the edge of the page`,
            });
        if (b.toPicture !== null && b.toPicture < limits.gap)
            faults.push({
                kind: "touches a picture",
                size: limits.gap - b.toPicture,
                text:
                    b.toPicture < 0
                        ? `the text${where} lies ${-b.toPicture} mm over a picture`
                        : `the text${where} is ${b.toPicture} mm from a picture`,
            });
        return faults;
    });
}

/** The faults of a page that it did not have before, or had less. */
export function findWorse(page, earlier, limits) {
    const old = findFaults(earlier, limits);
    const worst = (kind) =>
        Math.max(0, ...old.filter((f) => f.kind === kind).map((f) => f.size));
    const worse = findFaults(page, limits)
        .filter(
            (f) => f.size > worst(f.kind) + (f.kind === "cut off" ? 0 : 0.3),
        )
        .map((f) => ({
            ...f,
            was: worst(f.kind)
                ? "it was so before, but less"
                : "it was not so before",
        }));
    if (page.words < earlier.words)
        worse.push({
            kind: "words gone",
            size: earlier.words - page.words,
            text: `${page.words} words show, and ${earlier.words} did before`,
        });
    if (page.words > earlier.words)
        worse.push({
            kind: "words appeared",
            size: page.words - earlier.words,
            text: `${page.words} words show, and ${earlier.words} did before`,
        });
    return worse;
}

async function measure(browser, folder, options) {
    const book = await openBook(browser, folder, options);
    const measured = await book.tab.run(measurePages, options.matter);
    await book.close();
    const names = new Map(book.pages.map((p) => [p.id, p.name]));
    return {
        pages: measured.map((p) => ({ name: names.get(p.id), ...p })),
        notes: cautions(book),
    };
}

async function main([given, ...others], options) {
    if (others.length)
        throw new ToolError(`Name one book or collection.\n\n${kUsage}`);
    const limits = {
        edge: numberOption(options, "edge", 3),
        gap: numberOption(options, "gap", 1),
    };
    const choice = {
        matter: !!options.matter,
        show: options.show?.split(",").map((s) => s.trim()),
    };
    const results = await withBrowser(async (browser) => {
        const temp = path.join(browser.folder, "snapshot");
        let books = openBooks(given, temp);
        if (options.book) {
            const loose = (n) => n.normalize("NFC").toLowerCase();
            const wanted = options.book.map(loose);
            const unknown = options.book.filter(
                (n) => !books.some((b) => loose(b.name) === loose(n)),
            );
            if (unknown.length)
                throw new ToolError(
                    `There is no book folder called ${unknown.join(", ")}`,
                );
            books = books.filter((b) => wanted.includes(loose(b.name)));
        }
        const pairs = options.before
            ? pairWithBefore(books, openBooks(options.before, temp))
            : books.map((after) => ({ after }));
        const list = [];
        for (const { after, before } of pairs) {
            const folders = [after, before]
                .filter(Boolean)
                .map((b) => b.folder());
            const both = { ...choice, isRefitted: folders.some(awaitsLayout) };
            const now = await measure(browser, folders[0], both);
            const old = before && (await measure(browser, folders[1], both));
            const pages = now.pages.map((page) => {
                const earlier = old?.pages.find((p) => p.id === page.id);
                const faults = earlier
                    ? findWorse(page, earlier, limits)
                    : findFaults(page, limits);
                return {
                    ...page,
                    ...(old
                        ? { before: earlier?.boxes ?? "this page is new" }
                        : {}),
                    faults,
                };
            });
            list.push({ book: after.name, notes: now.notes, pages });
        }
        return list;
    });

    const faulty = results.filter((b) => b.pages.some((p) => p.faults.length));
    if (options.json)
        console.log(JSON.stringify({ limits, books: results }, null, 1));
    else {
        for (const { book, notes, pages } of faulty) {
            console.log(`== ${book}`);
            for (const note of notes) console.log(`   ${note}`);
            for (const page of pages)
                for (const f of page.faults)
                    console.log(
                        `   ${page.name}: ${f.kind.toUpperCase()}: ${f.text}${f.was ? `; ${f.was}` : ""}`,
                    );
        }
        const kinds = new Map();
        for (const f of faulty.flatMap((b) => b.pages.flatMap((p) => p.faults)))
            kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1);
        const measured = results.reduce((sum, b) => sum + b.pages.length, 0);
        console.log(
            `\nMeasured ${plural(measured, "page")} in ${plural(results.length, "book")}. ${options.before ? "Worse than before" : "With something to look at"}: ${plural(
                faulty.reduce(
                    (sum, b) =>
                        sum + b.pages.filter((p) => p.faults.length).length,
                    0,
                ),
                "page",
            )} in ${plural(faulty.length, "book")}.${[...kinds].map(([k, n]) => ` ${k}: ${n}.`).join("")}`,
        );
        // A missing font makes "nothing found" uncertain too, so name it for the books without faults.
        const byNote = new Map();
        for (const { book, notes } of results.filter(
            (b) => !faulty.includes(b),
        ))
            for (const note of notes.filter((n) =>
                n.startsWith("MISSING FONTS"),
            ))
                byNote.set(note, [...(byNote.get(note) ?? []), book]);
        for (const [note, books] of byNote)
            console.log(`${note}\n   In: ${books.join("; ")}`);
    }
    return faulty.length ? 3 : 0;
}

const text = { type: "string" };
const kOptions = {
    before: text,
    edge: text,
    gap: text,
    show: text,
    book: { ...text, multiple: true },
    matter: { type: "boolean" },
};
await runTool(import.meta.url, kUsage, kOptions, main);
