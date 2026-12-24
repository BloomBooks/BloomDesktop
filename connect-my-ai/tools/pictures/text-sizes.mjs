#!/usr/bin/env node
// Says how large the text of a book is to a reader, for each named style and language, and which
// stylesheet decides it. It needs Node 20 or later, and Microsoft Edge or Google Chrome. It only reads.

import path from "node:path";
import { plural, runTool, ToolError } from "../lib/command.mjs";
import { cautions, openBook, withBrowser } from "./browser.mjs";
import { openBooks } from "./sources.mjs";

const kUsage = `Says how large text is on the pages, for each named style and language. It only reads.

  node text-sizes.mjs <book or collection> [--show <tags>] [--hide <tags>] [--matter] [--json]

For each style and language that shows: the size in points that a reader sees, the pages, and the number of
words. When a stylesheet decides otherwise than the book's own rule for the style (in userModifiedStyles, what
the Format dialog shows and changes), it says so, with the name of the stylesheet. Bloom may stop using that
stylesheet when it updates the book, and then the size changes: see format/styles.md.

  --show <tags>, --hide <tags>   turn languages on or off, such as --show fr --hide snk
  --matter                       the front and back pages too

These are the files as they are now. Exit code: 0 done, 1 could not measure.`;

/** Runs in the page: each text that shows, with its size and every rule that sets a size for it. */
function measureSizes(withMatter) {
    /* global document, getComputedStyle, CSSStyleRule */
    const kUser = "the book's own rule";
    const rules = [...document.styleSheets].flatMap((sheet) => {
        const name = sheet.href
            ? decodeURIComponent(sheet.href.split("/").at(-1))
            : sheet.title === "userModifiedStyles" ||
                sheet.ownerNode.title === "userModifiedStyles"
              ? kUser
              : "a style block in the page";
        let list = [];
        try {
            list = [...sheet.cssRules];
        } catch {
            return []; // a stylesheet that is not there
        }
        return list
            .filter((r) => r instanceof CSSStyleRule && r.style.fontSize)
            .map((r) => ({
                name,
                selector: r.selectorText,
                size: r.style.fontSize,
                isImportant: r.style.getPropertyPriority("font-size") !== "",
            }));
    });
    const points = (pixels) => Math.round(pixels * 7.5) / 10;
    return [...document.querySelectorAll(".bloom-page")]
        .filter(
            (p) =>
                withMatter ||
                !p.matches(
                    "[data-xmatter-page], .bloom-frontMatter, .bloom-backMatter",
                ),
        )
        .flatMap((page) =>
            [...page.querySelectorAll(".bloom-editable")]
                .filter(
                    (b) =>
                        b.getClientRects().length &&
                        b.textContent.trim() &&
                        !b.closest(".bloom-imageDescription, [data-target-of]"),
                )
                .map((box) => {
                    const p =
                        [...box.querySelectorAll("p")].find((e) =>
                            e.textContent.trim(),
                        ) ?? box;
                    // Rules on the box and on the paragraph can both matter; those on the paragraph win.
                    const matching = [p, box].flatMap((e) =>
                        rules.filter((r) => e.matches(r.selector)),
                    );
                    const own = matching.filter((r) => r.name === kUser);
                    const seen = parseFloat(getComputedStyle(p).fontSize);
                    const inPoints = (r) =>
                        r.size.endsWith("pt")
                            ? parseFloat(r.size)
                            : r.size.endsWith("px")
                              ? points(parseFloat(r.size))
                              : undefined;
                    const lang = box.getAttribute("lang");
                    // Of the book's own rules, the one for the language is the stronger.
                    const ownRule =
                        own.find((r) => r.selector.includes("[lang")) ?? own[0];
                    const ownSize = ownRule && inPoints(ownRule);
                    const isOverridden =
                        ownSize !== undefined &&
                        Math.abs(ownSize - points(seen)) > 0.2;
                    const winner = matching
                        .filter(
                            (r) =>
                                r.name !== kUser &&
                                r.isImportant &&
                                Math.abs((inPoints(r) ?? -9) - points(seen)) <=
                                    0.2,
                        )
                        .at(-1);
                    return {
                        pageId: page.id,
                        lang,
                        style:
                            [...box.classList].find((c) => /-style$/.test(c)) ??
                            "(no style)",
                        points: points(seen),
                        words: box.innerText.trim().split(/\s+/).length,
                        ownSize: ownSize ?? null,
                        overriddenBy: isOverridden
                            ? (winner?.name ?? "something else on the page")
                            : null,
                    };
                }),
        );
}

async function readSizes(browser, folder, options) {
    const book = await openBook(browser, folder, options);
    const texts = await book.tab.run(measureSizes, !!options.matter);
    await book.close();
    const names = new Map(book.pages.map((p) => [p.id, p.name]));
    const found = new Map();
    for (const { pageId, words, ...rest } of texts) {
        const key = JSON.stringify(rest);
        if (!found.has(key)) found.set(key, { ...rest, words: 0, pages: [] });
        const entry = found.get(key);
        entry.words += words;
        if (!entry.pages.includes(names.get(pageId)))
            entry.pages.push(names.get(pageId));
    }
    return {
        sizes: [...found.values()].sort((a, b) => b.words - a.words),
        notes: cautions(book),
    };
}

function describe(s) {
    const pages =
        s.pages.length > 6
            ? plural(s.pages.length, "page")
            : `on ${s.pages.join(", ")}`;
    let rule = "";
    if (s.overriddenBy)
        rule = `. THE BOOK'S OWN RULE SAYS ${s.ownSize} pt, and ${s.overriddenBy} overrides it`;
    else if (s.ownSize === null)
        rule = ". The book has no size of its own for it";
    return `   ${s.style}, ${s.lang}: ${s.points} pt, ${plural(s.words, "word")}, ${pages}${rule}`;
}

async function main([given, ...others], options) {
    if (others.length)
        throw new ToolError(`Name one book or collection.\n\n${kUsage}`);
    const list = (text) => text?.split(",").map((s) => s.trim());
    const choice = {
        show: list(options.show),
        hide: list(options.hide),
        matter: options.matter,
    };
    const books = await withBrowser(async (browser) => {
        const found = [];
        for (const book of openBooks(
            given,
            path.join(browser.folder, "snapshot"),
        ))
            found.push({
                book: book.name,
                ...(await readSizes(browser, book.folder(), choice)),
            });
        return found;
    });
    if (options.json) {
        console.log(JSON.stringify(books, null, 1));
        return;
    }
    for (const { book, sizes, notes } of books) {
        console.log(`== ${book}`);
        for (const s of sizes) console.log(describe(s));
        if (!sizes.length) console.log("   no text shows on its own pages");
        for (const note of notes.filter((n) => /FONT/.test(n)))
            console.log(`   ${note}`);
    }
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    { show: text, hide: text, matter: { type: "boolean" } },
    main,
);
