#!/usr/bin/env node
// Measures whether the text of books fits its place on the page. The validator and the comparison
// tool cannot see this. It needs Node 20 or later, and Microsoft Edge or Google Chrome.
// It never changes a book.

import path from "node:path";
import {
    listOption,
    numberOption,
    plural,
    runTool,
    ToolError,
} from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { awaitsLayout, measureBook, withBrowser } from "./browser.mjs";
import { looseName, openBooks, pairWithBefore } from "./sources.mjs";

const kRoomy = 5; // mm: with this much between them, nobody finds text and picture crowded
const kUsage = `Measures whether the text on each page fits. It never changes a book.

  node check-fit.mjs <book or collection>
  node check-fit.mjs <book or collection> --before <earlier>     only the pages that got worse

<earlier> is another copy, or "<collection>@<snapshot number>" of tools/snapshot. Many books have old faults,
so after a change use --before. It reports, for each page:

  cut off            words of which a part does not show, because something around them hides what sticks out,
                     or because they are beyond the page
  runs over          text that goes beyond its own pane or box, and may cover something else
  overlaps           words of two texts that lie on each other
  near the edge      text closer to the edge of the page than --edge, except the title of a quiz or game
  touches a picture  text closer to a picture than --gap
With --before also:
  much closer        a text lost a good part of its gap to a picture: it has less than half, and under ${kRoomy} mm; or
                     it lost more than a third, and clearly more than other pages of the book did
  picture smaller    a picture has less than two thirds of the height that it had
  words gone, words appeared   the page shows fewer or more words than it did

For each book it also prints the usual and the smallest gap between text and picture.

  --edge <mm>        3 on paper, since many printers cannot print the outer 4 to 5 mm, and 1 on page sizes
                     for screens, where nothing is printed. A number here counts for both.
  --gap <mm>         1
  --book <name>      only this book (its folder name). May be repeated.
  --show <tags>      also turn on these languages, such as fr
  --hide <tags>      turn these off: --show fr --hide snk measures what a reader sees who chooses French
  --matter           measure the front and back pages too. Bloom builds those anew when it updates a book.
  --json             every measurement, for a program to read. For each text also its style, its size in points,
                     and \`roomBelow\`, the mm between its last line and the end of its pane; for each page the
                     size of its pictures in mm

It measures the ink of each word with Bloom's own fonts, in the files as they are now. When it names a missing
font, the lines break elsewhere, and a result near the limit is not certain. Look at the pages that it names
with page-pictures.mjs. Exit code: 0 nothing found, 3 something found, 1 could not measure.`;

/** Runs in the page: measures every text that shows. Distances are in millimeters. */
function measurePages(withMatter) {
    /* global document, getComputedStyle, NodeFilter */
    const mm = (pixels) => Math.round((pixels * 25.4 * 10) / 96) / 10;
    const pen = document.createElement("canvas").getContext("2d");
    /** Whether two boxes share more than a hair in both directions. */
    const overlap = (a, b) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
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
        return {
            file: img.src.startsWith("data:") ? "" : img.src.split("/").at(-1),
            left: x,
            top: y,
            right: x + width,
            bottom: y + height,
        };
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

    const isMatterPage = (page) =>
        page.matches(
            "[data-xmatter-page], .bloom-frontMatter, .bloom-backMatter",
        );
    return [...document.querySelectorAll(".bloom-page")]
        .filter((page) => withMatter || !isMatterPage(page))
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
            const texts = []; // the words of each text, to find those that lie on each other
            // The front and back pages also have texts that are not in a box: copyright, license, the sponsor's.
            if (isMatterPage(page))
                for (const e of page.querySelectorAll(".marginBox *")) {
                    const isText = [...e.childNodes].some(
                        (n) => n.nodeType === 3 && n.data.trim(),
                    );
                    if (
                        isText &&
                        e.getClientRects().length &&
                        !e.closest(
                            ".bloom-editable, textarea, script, style",
                        ) &&
                        !texts.some((t) => t.element.contains(e))
                    )
                        texts.push({ element: e, words: readWords(e) });
                }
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
                texts.push({ element: box, words });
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
                // The pane of a page that is not divided has no height of its own in the newer look.
                let holder = place;
                while (
                    holder.getBoundingClientRect().height < 1 &&
                    holder !== page
                )
                    holder = holder.parentElement;
                const room = holder.getBoundingClientRect();
                const style = getComputedStyle(
                    [...box.querySelectorAll("p")].find((p) =>
                        p.textContent.trim(),
                    ) ?? box,
                );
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
                // Bloom itself puts the title of a quiz or game at the edge.
                const isGameTitle = !!box.closest(".GameHeader-style");
                // A word that is cut off is reported as that, and not also as near the edge.
                const edges = words.map((w, i) =>
                    isGameTitle || lost[i] > 2
                        ? Infinity
                        : -beyond(w.ink, paper),
                );
                const nearest = Math.min(...edges);
                boxes.push({
                    text: texts.length - 1,
                    lang: box.getAttribute("lang"),
                    style: [...box.classList].find((c) => /-style$/.test(c)),
                    points: Math.round(parseFloat(style.fontSize) * 7.5) / 10,
                    roomBelow: mm(
                        room.bottom -
                            Math.max(...words.map((w) => w.ink.bottom)),
                    ),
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
            const overlaps = texts.flatMap((a, i) =>
                texts.slice(i + 1).flatMap((b, j) => {
                    const pairs = a.words.flatMap((one) =>
                        b.words
                            .filter((two) => overlap(one.ink, two.ink))
                            .map((two) => [one.text, two.text]),
                    );
                    return pairs.length
                        ? [
                              {
                                  texts: [i, i + 1 + j],
                                  words: pairs[0],
                                  times: pairs.length,
                              },
                          ]
                        : [];
                }),
            );
            return {
                id: page.id,
                isScreen:
                    /\b(Device|Ebook|PictureStory)\w*(Portrait|Landscape)\b/.test(
                        page.className,
                    ),
                pictures: pictures.map((p) => ({
                    file: p.file,
                    width: mm(p.right - p.left),
                    height: mm(p.bottom - p.top),
                })),
                overlaps,
                texts: texts.map(({ element, words }) => ({
                    lang: element.closest("[lang]")?.getAttribute("lang"),
                    words: words.map((w) => w.text),
                })),
                words: boxes.reduce((sum, b) => sum + b.words, 0),
                boxes,
            };
        });
}

const kSlack = 0.6; // mm: less than this is a rounding of the layout, not something that a reader sees
const few = (words) =>
    `“${words.slice(0, 8).join(" ")}${words.length > 8 ? " …" : ""}”`;

/**
 * What is wrong with a page: [{ kind, size, text, of }], where a larger size is worse, and `of` has the numbers of
 * the texts of the page that it is about.
 */
export function findFaults(page, limits) {
    const edge = limits.edge ?? (page.isScreen ? 1 : 3);
    const overlaps = page.overlaps.map(
        ({ texts, words: [one, two], times }) => ({
            kind: "overlaps",
            of: texts,
            size: times,
            text: `“${one}” and “${two}”, from two texts, lie on each other`,
        }),
    );
    const inBoxes = page.boxes.flatMap((b) => {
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
        if (b.toEdge !== null && b.toEdge < edge)
            faults.push({
                kind: "near the edge",
                size: edge - b.toEdge,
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
        return faults.map((f) => ({ ...f, of: [b.text] }));
    });
    return [...inBoxes, ...overlaps];
}

const middle = (numbers) =>
    [...numbers].sort((a, b) => a - b)[numbers.length >> 1];

/**
 * Which item of `before` each item of `now` was: a list of numbers, undefined for a new one. The items are the texts or
 * the pictures of a page, { words, lang }. Those that share the most words belong together, because the order in the file
 * changes when somebody brings a thing on a picture to the front. The language, and then the order, decide between equals.
 */
function pairUp(now, before) {
    const shareOf = (a, b) => {
        const left = [...b.words];
        for (const word of a.words)
            if (left.includes(word)) left.splice(left.indexOf(word), 1);
        const common = b.words.length - left.length;
        return (2 * common) / (a.words.length + b.words.length);
    };
    const pairs = now
        .flatMap((a, i) =>
            before.map((b, j) => ({
                i,
                j,
                share: shareOf(a, b),
                isOtherLanguage: a.lang !== b.lang,
            })),
        )
        // With nothing in common, a text can be a new one, unless there are as many as before.
        .filter((p) => p.share > 0 || now.length === before.length)
        .sort(
            (p, q) =>
                q.share - p.share ||
                p.isOtherLanguage - q.isOtherLanguage ||
                Math.abs(p.i - p.j) - Math.abs(q.i - q.j),
        );
    const partners = now.map(() => undefined);
    for (const { i, j } of pairs)
        if (partners[i] === undefined && !partners.includes(j)) partners[i] = j;
    return partners;
}

/** Each text of a page that has a picture, now and before: [{ gap, was, lang }]. */
function pairGaps(page, earlier) {
    const partners = pairUp(page.texts, earlier.texts);
    // For a new text, the nearest one stands for the page.
    const nearest = Math.min(
        ...earlier.boxes.map((e) => e.toPicture ?? Infinity),
    );
    const gapBefore = (box) => {
        const was = earlier.boxes.find((e) => e.text === partners[box.text]);
        return was ? was.toPicture : nearest;
    };
    return page.boxes
        .map((b) => ({
            gap: b.toPicture,
            was: gapBefore(b),
            lang: b.lang,
        }))
        .filter((p) => p.gap !== null && p.was > 0 && p.was !== Infinity);
}

/** How much of its gap to a picture a text of this book usually kept: 1 when nothing moved. */
function usualShareKept(pairs) {
    const shares = pairs.flatMap(({ page, earlier }) => {
        const gaps = pairGaps(page, earlier).map((g) => g.gap / g.was);
        return gaps.length ? [Math.min(...gaps)] : [];
    });
    return shares.length ? middle(shares) : 1;
}

/** What shrank on a page: the gap between a text and a picture, or a picture itself. */
function findShrunk(page, earlier, usualShare) {
    const faults = [];
    for (const { gap, was, lang } of pairGaps(page, earlier)) {
        const share = gap / was;
        const isCrowded = share < 1 / 2 && gap < kRoomy;
        const isUnlikeOthers = share < 2 / 3 && share < usualShare * 0.9;
        if (isCrowded || isUnlikeOthers)
            faults.push({
                kind: "much closer",
                size: was - gap,
                text: `the text${lang ? ` (${lang})` : ""} is ${gap} mm from a picture, and was ${was} mm${isUnlikeOthers ? ". Other pages of this book lost less" : ""}`,
            });
    }
    if (page.pictures.length === earlier.pictures.length) {
        // The copies of one file are told apart by their size: the largest was the largest before.
        const largerCopies = ({ pictures }, p, i) =>
            pictures.filter(
                (q, j) =>
                    q.file === p.file &&
                    (q.height > p.height || (q.height === p.height && j < i)),
            ).length;
        const [now, before] = [page, earlier].map((x) =>
            x.pictures.map((p, i) => ({
                words: [p.file, `${p.file} ${largerCopies(x, p, i)}`],
            })),
        );
        const partners = pairUp(now, before);
        page.pictures.forEach((p, i) => {
            const was = earlier.pictures[partners[i]].height;
            if (p.height < (was * 2) / 3)
                faults.push({
                    kind: "picture smaller",
                    size: was - p.height,
                    text: `a picture is ${p.height} mm high, and was ${was} mm`,
                });
        });
    }
    return faults;
}

/** The usual and the smallest gap between text and picture in a book, or null. */
function gapsOf(pages) {
    const gaps = pages
        .flatMap((p) => p.boxes.map((b) => ({ gap: b.toPicture, on: p.name })))
        .filter((g) => g.gap !== null && g.gap !== undefined)
        .sort((a, b) => a.gap - b.gap);
    if (!gaps.length) return null;
    return {
        usual: gaps[gaps.length >> 1].gap,
        smallest: gaps[0].gap,
        on: gaps[0].on,
    };
}
const describeGaps = (g) =>
    `usually ${g.usual} mm, the smallest ${g.smallest} mm (${g.on})`;

/** The faults of a page that it did not have before, or had less. `usualShare`: see usualShareKept. */
export function findWorse(page, earlier, limits, usualShare) {
    const partners = pairUp(page.texts, earlier.texts);
    const old = findFaults(earlier, limits);
    const nameOf = (kind, texts) => `${kind} ${[...texts].sort()}`;
    const sizeBefore = ({ kind, of }) => {
        const name = nameOf(
            kind,
            of.map((i) => partners[i] ?? "new"),
        );
        return Math.max(
            0,
            ...old
                .filter((f) => nameOf(f.kind, f.of) === name)
                .map((f) => f.size),
        );
    };
    const worse = findFaults(page, limits)
        .filter(
            (f) => f.size > sizeBefore(f) + (f.kind === "cut off" ? 0 : 0.3),
        )
        .map((f) => ({
            ...f,
            was: sizeBefore(f)
                ? "it was so before, but less"
                : "it was not so before",
        }));
    worse.push(...findShrunk(page, earlier, usualShare));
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
    const { found, nameOf, notes } = await measureBook(
        browser,
        folder,
        options,
        measurePages,
        options.matter,
    );
    return { pages: found.map((p) => ({ name: nameOf(p.id), ...p })), notes };
}

async function main([given, ...others], options) {
    if (others.length)
        throw new ToolError(`Name one book or collection.\n\n${kUsage}`);
    const limits = {
        edge: numberOption(options, "edge", undefined),
        gap: numberOption(options, "gap", 1),
    };
    const choice = {
        matter: !!options.matter,
        show: listOption(options, "show"),
        hide: listOption(options, "hide"),
    };
    const results = await withBrowser(async (browser) => {
        const temp = path.join(browser.folder, "snapshot");
        let books = openBooks(given, temp);
        if (options.book) {
            const wanted = options.book.map(looseName);
            const unknown = options.book.filter(
                (n) => !books.some((b) => looseName(b.name) === looseName(n)),
            );
            if (unknown.length)
                throw new ToolError(
                    `There is no book folder called ${unknown.join(", ")}`,
                );
            books = books.filter((b) => wanted.includes(looseName(b.name)));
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
            const earlierOf = (page) =>
                old?.pages.find((p) => p.id === page.id);
            const usualShare = usualShareKept(
                now.pages
                    .map((page) => ({ page, earlier: earlierOf(page) }))
                    .filter((p) => p.earlier),
            );
            const pages = now.pages.map((page) => {
                const earlier = earlierOf(page);
                const faults = earlier
                    ? findWorse(page, earlier, limits, usualShare)
                    : findFaults(page, limits);
                return {
                    ...page,
                    ...(old
                        ? { before: earlier?.boxes ?? "this page is new" }
                        : {}),
                    faults,
                };
            });
            list.push({
                book: after.name,
                notes: now.notes,
                gaps: gapsOf(now.pages),
                ...(old ? { gapsBefore: gapsOf(old.pages) } : {}),
                pages,
            });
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
        const withGaps = results.filter((b) => b.gaps);
        if (withGaps.length) console.log("\nGap between text and picture:");
        for (const { book, gaps, gapsBefore } of withGaps)
            console.log(
                `   ${book}: ${describeGaps(gaps)}${gapsBefore ? `; before: ${describeGaps(gapsBefore)}` : ""}`,
            );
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
        // A missing font makes "nothing found" uncertain too, so name it once for the books without faults.
        const byNote = new Map();
        for (const { book, notes } of results.filter(
            (b) => !faulty.includes(b),
        ))
            for (const note of notes.filter((n) =>
                /^(MISSING FONTS|NO FONT NAME)/.test(n),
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
    hide: text,
    book: { ...text, multiple: true },
    matter: { type: "boolean" },
};
await runTool(
    import.meta.url,
    kUsage,
    kOptions,
    outsideSandbox(import.meta.url, main),
);
