#!/usr/bin/env node
// Adds a page from one of Bloom's own template books to a book, as "Add Page" does: a new page id, the
// size of the book's pages, and the styles, stylesheets, pictures and sounds that the page needs.
// See Book.InsertPageAfter in Bloom's source.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileNameFromUrl } from "../compare/book-model.mjs";
import {
    all,
    applyEdits,
    attr,
    attrEdit,
    bookFile,
    classes,
    has,
    isMatterPage,
    kids,
    parseBook,
    rawText,
    readCollection,
} from "../lib/books.mjs";
import { runTool, ToolError } from "../lib/command.mjs";
import { bloomFolders } from "../lib/installed-bloom.mjs";
import { pageMillimeters } from "../lib/pictures.mjs";
import { isUserStyles } from "../lib/styles.mjs";

const kUsage = `Adds a page from one of Bloom's template books, such as a game, a quiz or a page for a video.

  node add-page.mjs --list                                       the pages that there are
  node add-page.mjs "<book folder>" "<name of the page>" --write

  --after <n>     after the page with this printed number. Without it, after the last page of the story
  --count <n>     how many of them
  --template <t>  the template book, for a page of that name in another one than Basic Book
  --write         do it; without this, it only says what it would do

It prints the id of each new page. The page has the template's sample text and empty pictures.`;

/** The "browser" folder of the Bloom that this package came with, or else of an installed Bloom. */
export function findBrowserFolder() {
    const found = bloomFolders()
        .map((bloom) => path.join(bloom, "browser"))
        .find((folder) =>
            fs.existsSync(path.join(folder, "templates", "template books")),
        );
    if (!found)
        throw new ToolError(
            "No Bloom with template books is on this computer.",
        );
    return found;
}

const labelOf = (page) => {
    const label = all(page, (n) => has(n, "pageLabel"))[0];
    return label ? rawText(label).replace(/\s+/g, " ").trim() : "";
};
const isPage = (n) => has(n, "bloom-page");
export const orientationOf = (sizeClass) =>
    /Landscape$/.test(sizeClass) ? "landscape" : "portrait";
export const kSizeClass = /^\w+(Portrait|Landscape)$/;

/** Every page that Bloom offers under Add Page: { template, folder, name, page, html, document }. */
export function readTemplatePages(browser = findBrowserFolder()) {
    const root = path.join(browser, "templates", "template books");
    return fs.readdirSync(root).flatMap((template) => {
        const folder = path.join(root, template);
        const file = path.join(folder, `${template}.html`);
        if (!fs.existsSync(file)) return [];
        const html = fs.readFileSync(file, "utf8");
        const document = parseBook(html, true);
        return all(
            document,
            (n) => isPage(n) && attr(n, "data-page") === "extra",
        ).map((page) => ({
            template,
            folder,
            name: labelOf(page),
            page,
            html,
            document,
        }));
    });
}

const rulesOf = (css) =>
    [
        ...css
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].map((m) => ({
        selector: m[1].trim(),
        text: `${m[1].trim()} { ${m[2].trim().replace(/\s+/g, " ")} }`,
    }));

/** Stylesheets that Bloom links by itself, or that are for its own window. See HtmlDom.GetTemplateStyleSheets. */
const kNotFromTemplate =
    /basePage|editMode|editPaneGlobal|previewMode|XMatter|origami|appearance|branding|defaultLangStyles|customCollectionStyles|customBookStyles/i;

/**
 * The changes that fit a game to the size of the book's pages. Bloom's games are drawn for a phone, and Bloom leaves
 * them so: on an A5 page they stand small in a corner. Here all of it grows or shrinks alike, to the middle of the page.
 */
function fitEdits(page, sizeClass) {
    const mm = pageMillimeters(sizeClass);
    if (!mm || !has(page, "bloom-interactive-page")) return [];
    const [pageWidth, pageHeight] = [mm.width, mm.height].map(
        (n) => (n / 25.4) * 96,
    );
    return all(page, (n) => has(n, "bloom-canvas")).flatMap((canvas) => {
        const elements = kids(canvas);
        const drawnFor = (name) =>
            pixels(
                attr(
                    elements.find((n) => has(n, "bloom-backgroundImage")) ??
                        canvas,
                    "style",
                ),
                name,
            );
        const [width, height] = [drawnFor("width"), drawnFor("height")];
        if (!width || !height) return [];
        const scale = Math.min(pageWidth / width, pageHeight / height);
        if (Math.abs(scale - 1) < 0.02) return [];
        const start = {
            left: (pageWidth - width * scale) / 2,
            top: (pageHeight - height * scale) / 2,
        };
        return elements
            .filter((n) => !has(n, "bloom-backgroundImage") && attr(n, "style"))
            .map((n) =>
                attrEdit(
                    n,
                    "style",
                    attr(n, "style").replace(
                        /\b(left|top|width|height)\s*:\s*(-?[\d.]+)(px|%)/g,
                        (_, name, value, unit) => {
                            // A percentage, as of the sentence of Order Words, is of the drawing and not of the page.
                            const whole = /left|width/.test(name)
                                ? width
                                : height;
                            const drawn =
                                unit === "%" ? (value / 100) * whole : value;
                            return `${name}: ${Math.round((start[name] ?? 0) + drawn * scale)}px`;
                        },
                    ),
                ),
            );
    });
}
const pixels = (style, name) =>
    Number(style?.match(new RegExp(`\\b${name}\\s*:\\s*([\\d.]+)px`))?.[1]);

/** The colors of a game whose template page names none, as in Bloom. Without them its buttons cannot be seen. See ThemeChooser.tsx. */
const themeFor = (page) =>
    attr(page, "data-tool-id") === "game" &&
    !classes(page).some((c) => c.startsWith("game-theme-"))
        ? ["game-theme-blue-on-white"]
        : [];

/** The template page as it goes into the book: { id, html }. */
export function makePage({ page, html }, sizeClass) {
    const start = page.sourceCodeLocation.startOffset;
    const id = crypto.randomUUID();
    const edits = [
        attrEdit(page, "id", id),
        attrEdit(page, "data-page", ""),
        // The number in the template is not this page's number in the book, by which --after finds a page.
        attrEdit(page, "data-page-number"),
        attrEdit(
            page,
            "class",
            [
                ...classes(page).filter((c) => !kSizeClass.test(c)),
                sizeClass,
                ...themeFor(page),
            ].join(" "),
        ),
        attrEdit(
            page,
            "data-pagelineage",
            [attr(page, "data-pagelineage"), attr(page, "id")]
                .filter(Boolean)
                .join(";"),
        ),
        ...all(page, (n) => n.tagName === "img" && attr(n, "id")).map((n) =>
            attrEdit(n, "id", crypto.randomUUID()),
        ),
        ...fitEdits(page, sizeClass),
    ];
    for (const description of all(page, (n) => has(n, "pageDescription"))) {
        const { startTag, endTag } = description.sourceCodeLocation;
        edits.push({
            start: startTag.endOffset,
            end: endTag.startOffset,
            text: "",
        });
    }
    const own = html.slice(start, page.sourceCodeLocation.endOffset);
    return {
        id,
        html: applyEdits(
            own,
            edits.map((e) => ({
                ...e,
                start: e.start - start,
                end: e.end - start,
            })),
        ),
    };
}

/** The changes to the head of the book: links to the template's stylesheets, and the rules of its styles. */
export function headEdits(source, document, html) {
    const linked = new Set(
        all(document, (n) => n.tagName === "link").map((n) =>
            (attr(n, "href") ?? "").toLowerCase(),
        ),
    );
    const sheets = all(source.document, (n) => n.tagName === "link")
        .map((n) => attr(n, "href") ?? "")
        .filter((name) => !kNotFromTemplate.test(name));
    const missing = sheets.filter((name) => !linked.has(name.toLowerCase()));
    const headEnd = all(document, (n) => n.tagName === "head")[0]
        .sourceCodeLocation.endTag.startOffset;
    let atEnd = missing
        .map(
            (name) =>
                `<link rel="stylesheet" href="${name}" type="text/css"></link>\n`,
        )
        .join("");

    const used = new Set(all(source.page, () => true).flatMap(classes));
    const cssOf = (doc) => all(doc, isUserStyles).map(rawText).join("\n");
    const known = new Set(rulesOf(cssOf(document)).map((r) => r.selector));
    const rules = rulesOf(cssOf(source.document))
        .filter(
            (r) =>
                used.has(r.selector.match(/^\.([\w-]+)/)?.[1]) &&
                !known.has(r.selector),
        )
        .map((r) => r.text)
        .join("\n");
    const block = all(document, isUserStyles)[0]?.sourceCodeLocation;
    const edits = [];
    if (rules && block) {
        // Inside the CDATA mark, when there is one.
        const css = html.slice(
            block.startTag.endOffset,
            block.endTag.startOffset,
        );
        const mark = css.search(/\/\*\]\]>\s*\*\//);
        const at =
            mark < 0
                ? block.endTag.startOffset
                : block.startTag.endOffset + mark;
        edits.push({ start: at, end: at, text: `${rules}\n` });
    } else if (rules)
        atEnd = `<style type="text/css" title="userModifiedStyles">\n/*<![CDATA[*/\n${rules}\n/*]]>*/\n</style>\n${atEnd}`;
    if (atEnd) edits.push({ start: headEnd, end: headEnd, text: atEnd });
    return { edits, sheets };
}

/** The files that the page needs, those that the book lacks: [{ from, to }]. */
export function filesFor(
    { page, folder: templateFolder },
    sheets,
    bookFolder,
    browser,
) {
    const files = sheets.map((name) => ({
        from: path.join(templateFolder, name),
        to: name,
    }));
    for (const n of [page, ...all(page, () => true)]) {
        for (const name of [
            "data-correct-sound",
            "data-wrong-sound",
            "data-sound",
        ]) {
            const sound = attr(n, name);
            if (!sound || sound === "none") continue;
            const inTemplate = path.join(templateFolder, "audio", sound);
            files.push({
                from: fs.existsSync(inTemplate)
                    ? inTemplate
                    : path.join(browser, "sounds", sound),
                to: path.join("audio", sound),
            });
        }
        if (n.tagName === "img" || n.tagName === "script") {
            const name = fileNameFromUrl(attr(n, "src") ?? "");
            if (name)
                files.push({ from: path.join(templateFolder, name), to: name });
        }
    }
    const byPlace = new Map(files.map((f) => [f.to.toLowerCase(), f]));
    return [...byPlace.values()].filter(
        (f) =>
            fs.existsSync(f.from) &&
            !fs.existsSync(path.join(bookFolder, f.to)),
    );
}

/** Adds the page, or plans it: { ids, name, template, after, files, notes }. */
export function addPage(folder, name, options = {}) {
    const {
        after,
        count = 1,
        template,
        write = false,
        browser = findBrowserFolder(),
    } = options;
    const file = bookFile(folder);
    const html = fs.readFileSync(file, "utf8");
    const document = parseBook(html, true);
    const pages = all(document, isPage);
    const content = pages.filter((p) => !isMatterPage(p));
    const previous = after
        ? content.find((p) => attr(p, "data-page-number") === String(after))
        : (content.at(-1) ??
          pages.filter((p) => has(p, "bloom-frontMatter")).at(-1));
    if (!previous)
        throw new ToolError(
            after
                ? `No page of the story has the number ${after}.`
                : "The book has no pages.",
        );
    const sizeClass =
        classes(previous).find((c) => kSizeClass.test(c)) ?? "A5Portrait";

    const same = (a, b) => a.toLowerCase() === b.toLowerCase();
    let found = readTemplatePages(browser).filter(
        (p) => same(p.name, name) && (!template || same(p.template, template)),
    );
    if (!found.length)
        throw new ToolError(
            `No template book has a page "${name}". --list shows what there is.`,
        );
    // Of the pages with the same name, such as "Just Text", the usual one is Basic Book's.
    const usual = found.filter((p) => p.template === "Basic Book");
    if (usual.length) found = usual;
    // Some games have a page for each orientation.
    const wanted = orientationOf(sizeClass);
    const source =
        found.find(
            (p) => attr(p.page, "data-initial-page-orientation") === wanted,
        ) ?? found[0];

    const made = Array.from({ length: count }, () =>
        makePage(source, sizeClass),
    );
    const { edits, sheets } = headEdits(source, document, html);
    const at = previous.sourceCodeLocation.endOffset;
    edits.push({
        start: at,
        end: at,
        text: made.map((p) => `\n${p.html}`).join(""),
    });
    const files = filesFor(source, sheets, folder, browser);
    const notes = [];
    const feature = attr(source.page, "data-feature");
    if (feature)
        notes.push(
            `This page is the subscription feature "${feature}": see find-feature.mjs. ${
                readCollection(path.dirname(folder))?.branding === "Default"
                    ? "This collection seems to have no subscription, and then Bloom leaves the page out of what it publishes."
                    : "Without a subscription that includes it, Bloom leaves the page out of what it publishes."
            }`,
        );
    if (write) {
        for (const { from, to } of files) {
            fs.mkdirSync(path.dirname(path.join(folder, to)), {
                recursive: true,
            });
            fs.copyFileSync(from, path.join(folder, to));
        }
        fs.writeFileSync(file, applyEdits(html, edits));
    }
    return {
        ids: made.map((p) => p.id),
        name: source.name,
        template: source.template,
        after: attr(previous, "data-page-number") || labelOf(previous),
        files: files.map((f) => f.to),
        notes,
        written: write,
    };
}

function main([given, name, ...others], options) {
    if (options.list) {
        const pages = readTemplatePages();
        for (const template of new Set(pages.map((p) => p.template)))
            console.log(
                `${template}: ${[...new Set(pages.filter((p) => p.template === template).map((p) => p.name))].join(" | ")}`,
            );
        return;
    }
    if (!given || !name || others.length) throw new ToolError(kUsage);
    if (!fs.existsSync(given))
        throw new ToolError(`There is nothing at ${given}.`);
    const count = options.count === undefined ? 1 : Number(options.count);
    if (!Number.isInteger(count) || count < 1)
        throw new ToolError(
            `--count needs a whole number, not "${options.count}"`,
        );
    const done = addPage(path.resolve(given), name, { ...options, count });
    if (options.json) {
        console.log(JSON.stringify(done, null, 1));
        return;
    }
    console.log(
        [
            `${done.written ? "Added" : "Would add"} "${done.name}" (${done.template}) after page ${done.after}`,
            ...(done.written ? done.ids.map((id) => `   page id ${id}`) : []),
            done.files.length && `   files: ${done.files.join(", ")}`,
            ...done.notes.map((n) => `   ${n}`),
            done.written ? "" : "Nothing was written. Add --write to do it.",
        ]
            .filter(Boolean)
            .join("\n"),
    );
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    {
        list: { type: "boolean" },
        after: text,
        count: text,
        template: text,
        write: { type: "boolean" },
    },
    main,
);
