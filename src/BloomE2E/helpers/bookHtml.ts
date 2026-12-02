// Read a book's saved .htm from disk and describe what each of its pages contains.
//
// Bloom writes the book to disk as it edits, so the file is the product's own record of what a
// page holds — a better subject for "did the copy preserve everything?" than the editing DOM,
// which shows only the one page on screen and decorates it with editing-only markup.
//
// Parsing happens INSIDE Bloom's own page, with DOMParser, rather than in Node: this package
// has no HTML parser among its dependencies, and adding one to read a file we already have is
// not worth it. Nothing is written back; the page is only borrowed as a parser.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, type Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

/**
 * What one page of a book holds, reduced to the things the tests measure: what a copy should have
 * preserved, and what a table should look like once it is on disk.
 */
export interface IPageContents {
    /** The page div's own id. Bloom gives a pasted page a fresh one. */
    id: string;
    /** The template the page came from, e.g. the Custom layout's id. */
    lineage: string;
    /** Every user-defined style class (`Foo-style`) on the page's editable text. */
    styleClasses: string[];
    /** The `src` of every image on the page, relative to the book folder. */
    imageSources: string[];
    /** The id of every Talking Book recorded span; each names a file in `audio/`. */
    audioSentenceIds: string[];
    /** The `src` of every video source on the page, `#t=` trim fragment included. */
    videoSources: string[];
    /**
     * The text of every editable box on the page, in document order, joined with " | ". Enough
     * to ask whether something typed reached the saved page.
     */
    text: string;
    /**
     * The page's origami layout, as one string per split: the orientation and the two
     * component sizes. Comparing these says whether a custom layout survived the copy.
     */
    layout: string[];
    /** Every table on the page, in document order, nested tables included. */
    tables: ITableDescription[];
    /**
     * Any editing-only markup the page still carries. This should always be empty: the table
     * library appends its chrome to the body and marks its own state on the cells, and Bloom
     * calls removeTableEditingArtifacts before it saves. Anything listed here is markup that
     * has been written into the book, where it will confuse a later load and reach the reader.
     */
    editingArtifacts: string[];
}

/**
 * The style of each language's text box on one page of the book saved in `bookFolder`, as the
 * saved file has it: e.g. {en: "BigWords", fr: "BigWords"}, from each box's `<name>-style` class,
 * or "" for a box with none. `page` is used only as a DOM parser. Throws if the file has no page
 * with that id.
 */
export async function readSavedTextBoxStyles(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<Record<string, string>> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const pageDiv = document.getElementById(id);
            if (!pageDiv)
                throw new Error(`The saved book has no page with id ${id}.`);
            const styles: Record<string, string> = {};
            for (const box of pageDiv.querySelectorAll(
                ".bloom-translationGroup .bloom-editable[lang]",
            )) {
                const lang = box.getAttribute("lang")!;
                // A group keeps template boxes ("z", "*") that are never shown; skip those.
                if (lang === "z" || lang === "*") continue;
                styles[lang] =
                    Array.from(box.classList)
                        .find((c) => c.endsWith("-style"))
                        ?.replace(/-style$/, "") ?? "";
            }
            return styles;
        },
        { source: html, id: pageId },
    );
}

/**
 * The text of each language's box in the translation groups that `groupSelector` picks on one page
 * of the book saved in `bookFolder`, as the saved file has it: e.g. {en: "I cried a lot.", fr: ""},
 * with its paragraphs joined by one space and each run of white space made one space. A language with a box in more than one of those
 * groups gets the text of the first. `page` is used only as a DOM parser. Throws if the file has
 * no page with that id.
 */
export async function readSavedTextBoxTexts(
    page: Page,
    bookFolder: string,
    pageId: string,
    groupSelector: string,
): Promise<Record<string, string>> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id, group }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const pageDiv = document.getElementById(id);
            if (!pageDiv)
                throw new Error(`The saved book has no page with id ${id}.`);
            const texts: Record<string, string> = {};
            for (const box of pageDiv.querySelectorAll(
                `${group} .bloom-editable[lang]`,
            )) {
                const lang = box.getAttribute("lang")!;
                // A group keeps template boxes ("z", "*") that are never shown; skip those.
                if (lang === "z" || lang === "*" || lang in texts) continue;
                // The file's formatting decides what white space lies between a box's paragraphs,
                // so each paragraph is read on its own and they are joined with one space.
                const paragraphs = box.querySelectorAll("p");
                const parts =
                    paragraphs.length > 0 ? Array.from(paragraphs) : [box];
                texts[lang] = parts
                    .map((part) =>
                        (part.textContent ?? "").replace(/\s+/g, " ").trim(),
                    )
                    .filter((part) => part !== "")
                    .join(" ");
            }
            return texts;
        },
        { source: html, id: pageId, group: groupSelector },
    );
}

/**
 * The paragraph indent (`text-indent`) that the book saved in `bookFolder` gives each of these
 * styles, by style id (e.g. {normal: "20pt", Flush: "0px"}), as the CSS serializes it, or "" for a
 * style whose saved rules set none. Read from the style rules the Format dialog writes into the
 * book (the `userModifiedStyles` element of its head), from the rule for the style's paragraphs
 * (`.<id>-style > p`); the last such rule wins, as it does in the browser. `page` is used only as
 * a parser. Throws if the file has no `userModifiedStyles` element.
 */
export async function readSavedParagraphIndents(
    page: Page,
    bookFolder: string,
    styleIds: string[],
): Promise<Record<string, string>> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, ids }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const styleElement = document.querySelector(
                'style[title="userModifiedStyles"]',
            );
            if (!styleElement)
                throw new Error(
                    "The saved book has no userModifiedStyles element.",
                );
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(styleElement.textContent ?? "");
            const indents: Record<string, string> = {};
            for (const id of ids) {
                indents[id] = "";
                for (const rule of Array.from(sheet.cssRules)) {
                    if (!(rule instanceof CSSStyleRule)) continue;
                    const forParagraphs = rule.selectorText
                        .split(",")
                        .map((s) => s.trim().replace(/\s+/g, " "))
                        .some((s) => s === `.${id}-style > p`);
                    if (forParagraphs && rule.style.textIndent)
                        indents[id] = rule.style.textIndent;
                }
            }
            return indents;
        },
        { source: html, ids: styleIds },
    );
}

/**
 * The declarations that the book saved in `bookFolder` gives one style in the rules the Format
 * dialog writes into its head (the `userModifiedStyles` element), by CSS property, e.g.
 * {"font-size": "24pt", "text-align": "right"}. Only rules for the style itself are read: those
 * whose selector is `.<id>-style` or `.<id>-style p`/`.<id>-style > p`, not the rules for one
 * language (`.<id>-style[lang="fr"]`). A later rule wins, as it does in the browser. `page` is used
 * only as a parser. Throws if the file has no `userModifiedStyles` element.
 */
export async function readSavedStyleDeclarations(
    page: Page,
    bookFolder: string,
    styleId: string,
): Promise<Record<string, string>> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const styleElement = document.querySelector(
                'style[title="userModifiedStyles"]',
            );
            if (!styleElement)
                throw new Error(
                    "The saved book has no userModifiedStyles element.",
                );
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(styleElement.textContent ?? "");
            const ownSelectors = [
                `.${id}-style`,
                `.${id}-style p`,
                `.${id}-style > p`,
            ];
            const declarations: Record<string, string> = {};
            for (const rule of Array.from(sheet.cssRules)) {
                if (!(rule instanceof CSSStyleRule)) continue;
                const forTheStyle = rule.selectorText
                    .split(",")
                    .map((s) => s.trim().replace(/\s+/g, " "))
                    .some((s) => ownSelectors.includes(s));
                if (!forTheStyle) continue;
                for (let i = 0; i < rule.style.length; i++) {
                    const property = rule.style.item(i);
                    declarations[property] =
                        rule.style.getPropertyValue(property);
                }
            }
            return declarations;
        },
        { source: html, id: styleId },
    );
}

/** One canvas element's text, as the saved file has it. */
export interface ISavedCanvasText {
    /** The style of its text box, from the box's `<name>-style` class, e.g. "Bubble". */
    style: string;
    /** The text of the box, every run of white space read as one space. */
    text: string;
    /** The text of each <strong>, <em> and <u> in the box, by tag. */
    strong: string[];
    em: string[];
    u: string[];
}

/**
 * The text of each canvas element on one page of the book saved in `bookFolder`, in document
 * order, from the box of `lang` in each: its style, and which of its words are bold, italic or
 * underlined as the selection toolbar marks them. Canvas elements with no such box (pictures) are
 * left out. `page` is used only as a DOM parser. Throws if the file has no page with that id.
 */
export async function readSavedCanvasTexts(
    page: Page,
    bookFolder: string,
    pageId: string,
    lang: string,
): Promise<ISavedCanvasText[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id, language }) => {
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const pageDiv = document.getElementById(id);
            if (!pageDiv)
                throw new Error(`The saved book has no page with id ${id}.`);
            const textsOf = (box: Element, tag: string) =>
                Array.from(box.querySelectorAll(tag)).map(
                    (e) => e.textContent ?? "",
                );
            const result: ISavedCanvasText[] = [];
            for (const element of Array.from(
                pageDiv.querySelectorAll(".bloom-canvas-element"),
            )) {
                const box = element.querySelector(
                    `.bloom-translationGroup .bloom-editable[lang="${language}"]`,
                );
                if (!box) continue;
                result.push({
                    style:
                        Array.from(box.classList)
                            .find((c) => c.endsWith("-style"))
                            ?.replace(/-style$/, "") ?? "",
                    text: (box.textContent ?? "").replace(/\s+/g, " ").trim(),
                    strong: textsOf(box, "strong"),
                    em: textsOf(box, "em"),
                    u: textsOf(box, "u"),
                });
            }
            return result;
        },
        { source: html, id: pageId, language: lang },
    );
}

/**
 * One table as the saved file describes it. Everything here is read from the markup rather than
 * measured, because the file is what a later load, a publish, or a spreadsheet export will read.
 */
export interface ITableDescription {
    /** 0 for a table on the page, 1 for a table inside a cell of one, and so on. */
    depth: number;
    rows: number;
    columns: number;
    /** `data-column-widths` verbatim, e.g. "fill,fill" or "150px,fill". */
    columnWidths: string;
    /** `data-row-heights` verbatim. */
    rowHeights: string;
    /** What each of the table's own cells holds, in row-major order. */
    cellContentTypes: string[];
    /** The `src` of every image in the table's own cells, book-relative. */
    imageSources: string[];
    /** The `src` of every video in the table's own cells, trim fragment included. */
    videoSources: string[];
    /** How many of the table's cells are covered by a merge, so are not shown. */
    mergedAwayCellCount: number;
}

/** A book as read from disk: its pages, plus the user-defined styles its head carries. */
export interface IBookContents {
    pages: IPageContents[];
    /** The text of the book's `userModifiedStyles` block, where Bloom keeps custom styles. */
    userModifiedStyles: string;
}

/** The path of a book folder's own .htm file, which Bloom names after the folder. */
export function bookHtmlPath(bookFolder: string): string {
    return Path.join(bookFolder, `${Path.basename(bookFolder)}.htm`);
}

/**
 * The path of the book's .htm in `folder`: a book's own folder (bookHtmlPath), or a folder whose
 * one .htm need not be named after it, such as a staged BloomPUB (stageBloomPub).
 */
export function findBookHtmlPath(folder: string): string {
    const ownName = bookHtmlPath(folder);
    if (fs.existsSync(ownName)) return ownName;
    const htmFiles = fs
        .readdirSync(folder)
        .filter((name) => name.toLowerCase().endsWith(".htm"));
    if (htmFiles.length !== 1)
        throw new Error(
            `Expected one .htm in ${folder}, found ${htmFiles.length}: ${htmFiles.join(", ")}.`,
        );
    return Path.join(folder, htmFiles[0]);
}

/** One page of a book's HTML file on disk, front and back matter included. */
export interface IPageOnDisk {
    id: string;
    label: string;
    /** The ids of the pages this page was made from, oldest first (data-pagelineage). */
    lineage: string[];
    /** True for a page the Add Page dialog can offer: a template page (data-page="extra"). */
    isTemplatePage: boolean;
    /**
     * "portrait" or "landscape" for a template page offered only to books of that orientation
     * (data-initial-page-orientation), and "" for a page offered to both.
     */
    onlyForOrientation: string;
    /** How many video boxes (.bloom-videoContainer) the page has. */
    videoBoxCount: number;
}

/**
 * Every page in the HTML file of the book in `bookFolder`, in order, read from disk. It finds the
 * file by its extension, so it reads a template book (.html) as well as a book Bloom saved
 * (.htm). `page` is used only as a DOM parser.
 */
export async function readPagesOnDisk(
    page: Page,
    bookFolder: string,
): Promise<IPageOnDisk[]> {
    const allHtmlFiles = fs
        .readdirSync(bookFolder)
        .filter((name) => /\.html?$/i.test(name));
    // A template installed with Bloom can hold a ReadMe beside the book's own file, which is the
    // one named after the folder.
    const folderName = Path.basename(bookFolder).toLowerCase();
    const namedAfterFolder = allHtmlFiles.filter(
        (name) => Path.parse(name).name.toLowerCase() === folderName,
    );
    const htmlFiles =
        namedAfterFolder.length > 0 ? namedAfterFolder : allHtmlFiles;
    if (htmlFiles.length !== 1)
        throw new Error(
            `Expected one HTML file in ${bookFolder}, or one named after the folder, found: ` +
                `${allHtmlFiles.join(", ") || "(none)"}.`,
        );
    const html = fs.readFileSync(Path.join(bookFolder, htmlFiles[0]), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        return Array.from(dom.querySelectorAll(".bloom-page[id]")).map((p) => ({
            id: p.id,
            label: p.querySelector(".pageLabel")?.textContent?.trim() ?? "",
            lineage: (p.getAttribute("data-pagelineage") ?? "")
                .split(/[;,]/)
                .filter((id) => id),
            isTemplatePage: p.getAttribute("data-page") === "extra",
            onlyForOrientation:
                p.getAttribute("data-initial-page-orientation") ?? "",
            videoBoxCount: p.querySelectorAll(".bloom-videoContainer").length,
        }));
    }, html);
}

/** The picture files one saved page shows, each as its file name, by where they are. */
export interface ISavedPagePictures {
    /** Pictures on the page's game buttons and page-turn buttons. */
    onButtons: string[];
    /** Pictures anywhere else on the page. */
    elsewhere: string[];
}

/**
 * The pictures (<img> elements) that one page of the book saved in `bookFolder` shows, as their
 * file names, URL-decoded, split by whether they sit on a game button or page-turn button.
 * `page` is used only as a DOM parser. Throws if the file has no page with that id.
 */
export async function readSavedPagePictures(
    page: Page,
    bookFolder: string,
    pageId: string,
): Promise<ISavedPagePictures> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, id }) => {
            const dom = new DOMParser().parseFromString(source, "text/html");
            const pageDiv = dom.getElementById(id);
            if (!pageDiv)
                throw new Error(`The saved book has no page with id ${id}.`);
            const fileOf = (img: Element) =>
                decodeURIComponent(
                    (img.getAttribute("src") ?? "").split("?")[0],
                );
            const all = Array.from(pageDiv.querySelectorAll("img"));
            const onButton = (img: Element) =>
                !!img.closest("button.game-button, button.page-turn-button");
            return {
                onButtons: all.filter(onButton).map(fileOf),
                elsewhere: all.filter((img) => !onButton(img)).map(fileOf),
            };
        },
        { source: html, id: pageId },
    );
}

/**
 * The side of the printed spread each page of the saved book falls on, by page id, as Bloom marks
 * it (side-left or side-right; see UpdateSideClass in HtmlDom.cs). The PDF takes each page's margins
 * from this mark. Every page, front and back matter included.
 */
export function readPageSides(
    bookFolder: string,
): Record<string, "left" | "right" | "none"> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const sides: Record<string, "left" | "right" | "none"> = {};
    for (const tag of html.match(/<div\b[^>]*>/g) ?? []) {
        const classes = /\sclass="([^"]*)"/.exec(tag)?.[1].split(/\s+/) ?? [];
        if (!classes.includes("bloom-page")) continue;
        const id = /\sid="([^"]*)"/.exec(tag)?.[1];
        if (!id) continue;
        sides[id] = classes.includes("side-left")
            ? "left"
            : classes.includes("side-right")
              ? "right"
              : "none";
    }
    return sides;
}

/**
 * The content of the saved book's meta element with this name, such as "Generator" or
 * "BloomFormatVersion", or undefined when it has none.
 */
export function readBookMeta(
    bookFolder: string,
    name: string,
): string | undefined {
    return readMetaInHtml(
        fs.readFileSync(bookHtmlPath(bookFolder), "utf8"),
        name,
    );
}

/**
 * The content of the meta element with this name in a book's HTML, or undefined when it has none.
 */
export function readMetaInHtml(html: string, name: string): string | undefined {
    const meta = new RegExp(`<meta\\b[^>]*\\bname="${name}"[^>]*>`).exec(
        html,
    )?.[0];
    return meta ? /\bcontent="([^"]*)"/.exec(meta)?.[1] : undefined;
}

/**
 * Give the saved book a meta element in its head, replacing one of the same name. Only while Bloom
 * is stopped (see bloomApp.restart), since a running Bloom would write the book over this. A
 * calendar, for one, is a book with `defaultBookletLayout` set to "Calendar".
 */
export function setBookMeta(
    bookFolder: string,
    name: string,
    content: string,
): void {
    const path = bookHtmlPath(bookFolder);
    const html = fs.readFileSync(path, "utf8");
    const meta = `<meta name="${name}" content="${content}">`;
    const existing = new RegExp(`<meta\\b[^>]*\\bname="${name}"[^>]*>`);
    const changed = existing.test(html)
        ? html.replace(existing, meta)
        : html.replace(/<head\b[^>]*>/i, (head) => `${head}\n    ${meta}`);
    if (changed === html && !existing.test(html))
        throw new Error(
            `The book in ${bookFolder} has no <head> to put a meta in.`,
        );
    fs.writeFileSync(path, changed, "utf8");
}

/**
 * The editing-only markup the table library and Bloom put on a table while it is being edited.
 * None of it should survive a save.
 */
export const kTableEditingMarkupSelectors = [
    "[data-table-attached]",
    ".cell--selected",
    ".table--selected",
    ".bloom-current-table",
    ".bloom-pointer-near",
    "[data-table-overlay]",
    ".bloom-sel-overlay",
    "[data-btable-anchor-name]",
    "[data-ui-active-row-index]",
    ".bloom-pulse-fill",
    ".bloom-pulse-border",
];

/**
 * Read the book at `bookFolder` and describe its numbered (non-front/back-matter) pages, in
 * order. `page` is used only as a DOM parser.
 */
export async function readBook(
    page: Page,
    bookFolder: string,
): Promise<IBookContents> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const args = {
        source: html,
        artifactSelectors: kTableEditingMarkupSelectors,
    };
    return page.evaluate(({ source, artifactSelectors }) => {
        const document = new DOMParser().parseFromString(source, "text/html");
        const styleElement = document.querySelector(
            'style[title="userModifiedStyles"]',
        );
        const describeTables = (pageDiv: Element) =>
            [...pageDiv.querySelectorAll(".bloom-table")].map((tableDiv) => {
                // The table's OWN cells: a nested table's cells belong to that table, and are
                // described by its own entry in this list.
                const cells = [
                    ...tableDiv.querySelectorAll(":scope > .bloom-cell"),
                ];
                const sizes = (name: string) =>
                    tableDiv.getAttribute(name) ?? "";
                const countOf = (name: string) => {
                    const value = sizes(name);
                    return value === "" ? 0 : value.split(",").length;
                };
                const inOwnCells = (selector: string) =>
                    cells.flatMap((cellDiv) => [
                        ...cellDiv.querySelectorAll(selector),
                    ]);
                let depth = 0;
                for (
                    let ancestor = tableDiv.parentElement;
                    ancestor;
                    ancestor = ancestor.parentElement
                )
                    if (ancestor.classList.contains("bloom-table")) depth++;
                return {
                    depth,
                    rows: countOf("data-row-heights"),
                    columns: countOf("data-column-widths"),
                    columnWidths: sizes("data-column-widths"),
                    rowHeights: sizes("data-row-heights"),
                    cellContentTypes: cells.map(
                        (cellDiv) =>
                            cellDiv.getAttribute("data-content-type") ?? "",
                    ),
                    imageSources: inOwnCells("img").map(
                        (img) => img.getAttribute("src") ?? "",
                    ),
                    videoSources: inOwnCells("video source").map(
                        (source) => source.getAttribute("src") ?? "",
                    ),
                    mergedAwayCellCount: cells.filter((cellDiv) =>
                        cellDiv.classList.contains("bloom-skip"),
                    ).length,
                };
            });
        const pages = [
            ...document.querySelectorAll("div.bloom-page.numberedPage"),
        ].map((pageDiv) => ({
            id: pageDiv.id,
            text: [...pageDiv.querySelectorAll(".bloom-editable")]
                .map((editable) => (editable.textContent ?? "").trim())
                .join(" | "),
            lineage: pageDiv.getAttribute("data-pagelineage") ?? "",
            styleClasses: [
                ...new Set(
                    [...pageDiv.querySelectorAll(".bloom-editable")].flatMap(
                        (editable) =>
                            [...editable.classList].filter((c) =>
                                c.endsWith("-style"),
                            ),
                    ),
                ),
            ].sort(),
            imageSources: [...pageDiv.querySelectorAll("img")].map(
                (img) => img.getAttribute("src") ?? "",
            ),
            audioSentenceIds: [
                ...pageDiv.querySelectorAll(".audio-sentence"),
            ].map((span) => span.id),
            videoSources: [...pageDiv.querySelectorAll("video source")].map(
                (source) => source.getAttribute("src") ?? "",
            ),
            layout: [...pageDiv.querySelectorAll(".split-pane")].map(
                (split) => {
                    const orientation = split.classList.contains(
                        "horizontal-percent",
                    )
                        ? "horizontal"
                        : "vertical";
                    // The inline style is where origami records the split percentage.
                    const sizeOf = (position: string) =>
                        split
                            .querySelector(
                                `:scope > .split-pane-component.position-${position}`,
                            )
                            ?.getAttribute("style") ?? "";
                    const [first, second] =
                        orientation === "horizontal"
                            ? ["top", "bottom"]
                            : ["left", "right"];
                    return `${orientation} ${sizeOf(first)} | ${sizeOf(second)}`;
                },
            ),
            tables: describeTables(pageDiv),
            editingArtifacts: artifactSelectors.filter(
                (selector) => pageDiv.querySelector(selector) !== null,
            ),
        }));
        return {
            pages,
            userModifiedStyles: styleElement?.textContent ?? "",
        };
    }, args);
}

/**
 * Wait until the book on disk has `count` numbered pages, then return it. Bloom saves after the
 * edit, not with it, so a test that reads the file the moment a click returns can read the old
 * one. This polls the file rather than sleeping.
 */
export async function waitForBookWithPageCount(
    page: Page,
    bookFolder: string,
    count: number,
    timeoutMs = slowed(60000),
): Promise<IBookContents> {
    // Return the very read that satisfied the check. A second read after the poll could catch
    // Bloom mid-write and hand back a different, half-written file.
    let book: IBookContents | undefined;
    await expect
        .poll(
            async () => {
                book = await readBook(page, bookFolder);
                return book.pages.length;
            },
            {
                timeout: timeoutMs,
                message:
                    `${bookHtmlPath(bookFolder)} never came to have ${count} numbered pages. ` +
                    `Bloom may not have saved the change.`,
            },
        )
        .toBe(count);
    return book!;
}

/** True if `relativePath` (as a page's markup names it) exists inside the book folder. */
export function bookFileExists(
    bookFolder: string,
    relativePath: string,
): boolean {
    // A video source carries a trim fragment, e.g. "video/x.mp4#t=0.0,2.0"; the file is the
    // part before it.
    const file = relativePath.split("#")[0];
    return fs.existsSync(Path.join(bookFolder, file));
}

/**
 * The front/back matter pack a book's HTML carries: the key before "-XMatter" in the one pack
 * stylesheet its head links, e.g. "Factory" or "Traditional". Bloom links exactly one such
 * stylesheet per book (XMatterHelper.GetStyleSheetFileName) and swaps it when it brings the book up
 * to date under a collection whose pack changed, so this says which pack the book was last brought
 * up to date with. It is the same answer for a book on disk and for the copy an upload sent to
 * Bloom Library, which is why it takes the HTML rather than a path. Throws, naming the stylesheets
 * it did find, when the HTML links no pack or more than one.
 */
export function xmatterPackInBookHtml(html: string): string {
    const hrefs = [...html.matchAll(/<link[^>]*\shref="([^"]+)"/g)].map(
        (match) => match[1],
    );
    const packs = hrefs.flatMap((href) => {
        const match = /^(.+)-XMatter\.css$/.exec(href);
        return match ? [match[1]] : [];
    });
    if (packs.length !== 1)
        throw new Error(
            `Expected the book's HTML to link exactly one <Pack>-XMatter.css, found ${packs.length}. ` +
                `Stylesheets linked: ${hrefs.join(", ")}`,
        );
    return packs[0];
}

/**
 * The content languages of the book saved in `bookFolder`, as its data div records them
 * (contentLanguage1, then 2 and 3 when it has them). `page` is used only as a DOM parser.
 */
export async function readContentLanguages(
    page: Page,
    bookFolder: string,
): Promise<string[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate((source) => {
        const doc = new DOMParser().parseFromString(source, "text/html");
        return [1, 2, 3]
            .map((n) =>
                doc
                    .querySelector(
                        `#bloomDataDiv [data-book="contentLanguage${n}"]`,
                    )
                    ?.textContent?.trim(),
            )
            .filter((tag): tag is string => !!tag);
    }, html);
}

/** The front/back matter pack of the book saved in `bookFolder`; see xmatterPackInBookHtml. */
export function readXmatterPackOfBook(bookFolder: string): string {
    return xmatterPackInBookHtml(
        fs.readFileSync(bookHtmlPath(bookFolder), "utf8"),
    );
}

/**
 * The book's .htm, with what carries no meaning taken out, so that two reads can be compared to
 * ask "did the book change?": each element's attributes in name order (HTML attribute order means
 * nothing, and Bloom's comparison ignores it too; see SafeXmlNode.GetXmlIgnoringAttributeOrder) and
 * the data div's entries in a fixed order. Anything else that differs is a real change.
 */
export async function readBookIgnoringOrder(
    page: Page,
    bookFolder: string,
): Promise<string> {
    return (await readBookHtmlIgnoringOrder(page, bookHtmlPath(bookFolder)))
        .whole;
}

/**
 * Each page of the book saved in the HTML file at `htmPath`, by page id, normalized as
 * readBookIgnoringOrder normalizes the whole book, so that two reads can be compared page by page.
 */
export async function readPagesIgnoringOrder(
    page: Page,
    htmPath: string,
): Promise<Map<string, string>> {
    return new Map((await readBookHtmlIgnoringOrder(page, htmPath)).pages);
}

// The normalization readBookIgnoringOrder describes, of the file at `htmPath`: the whole document,
// and each page with an id.
async function readBookHtmlIgnoringOrder(
    page: Page,
    htmPath: string,
): Promise<{ whole: string; pages: [string, string][] }> {
    const html = fs.readFileSync(htmPath, "utf8");
    return page.evaluate((source) => {
        const document = new DOMParser().parseFromString(source, "text/html");
        for (const element of [...document.querySelectorAll("*")]) {
            const attributes = [...element.attributes]
                .map((a) => [a.name, a.value])
                .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
            for (const [name] of attributes) element.removeAttribute(name);
            for (const [name, value] of attributes)
                element.setAttribute(name, value);
        }
        const dataDiv = document.getElementById("bloomDataDiv");
        if (dataDiv) {
            const entries = [...dataDiv.children].sort((a, b) => {
                const key = (e: Element) => e.outerHTML;
                return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
            });
            for (const entry of entries) dataDiv.appendChild(entry);
        }
        return {
            whole: document.documentElement.outerHTML,
            pages: [...document.querySelectorAll(".bloom-page[id]")].map(
                (p) => [p.id, p.outerHTML] as [string, string],
            ),
        };
    }, html);
}

/**
 * Known editing-only markup that has no business in a saved book, as Test Case ID 663 ("Clean
 * Saved Book HTML") asks: any mention of ckeditor, and the other leftovers listed below. One line
 * per finding, naming what was found and on what; an empty list means none of these was found. It
 * is a list, so it cannot find a leftover nobody has put on it yet.
 *
 * `allowedClasses` lets a test tolerate leftovers that are known and tracked elsewhere: the card
 * says to ignore BL-9992, whose classes are ui-draggable, ui-resizable, hoverUp and
 * ui-audioCurrent.
 */
export async function findEditorLeftovers(
    page: Page,
    bookFolder: string,
    allowedClasses: string[] = [],
): Promise<string[]> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    return page.evaluate(
        ({ source, allowed }) => {
            const findings: string[] = [];
            if (/ckeditor/i.test(source)) findings.push('the text "ckeditor"');
            const document = new DOMParser().parseFromString(
                source,
                "text/html",
            );
            const describe = (e: Element) =>
                `<${e.tagName.toLowerCase()}${e.id ? ` id="${e.id}"` : ""} class="${e.getAttribute("class") ?? ""}">`;
            const leftoverClasses = [
                "bloom-ui",
                "ui-resizable-handle",
                "cke",
                "qtip",
                "nicescroll-rails",
                "nicescroll-cursors",
                "bloom-focusedCanvasElement",
                "ui-draggable",
                "ui-resizable",
                "hoverUp",
                "ui-audioCurrent",
                "chooseWidgetButton",
            ].filter((c) => !allowed.includes(c));
            for (const element of [...document.querySelectorAll("*")]) {
                for (const c of element.classList) {
                    if (leftoverClasses.includes(c) || c.startsWith("cke_"))
                        findings.push(`class ${c} on ${describe(element)}`);
                }
                if (element.hasAttribute("data-hasqtip"))
                    findings.push(`data-hasqtip on ${describe(element)}`);
                if (
                    element
                        .getAttribute("aria-describedby")
                        ?.startsWith("qtip-")
                )
                    findings.push(
                        `a qTip aria-describedby on ${describe(element)}`,
                    );
            }
            for (const id of ["measureTextDiv"]) {
                if (document.getElementById(id))
                    findings.push(`the #${id} element`);
            }
            // A gradient or clip path in Comical's SVG keeps an id, "comical-" then the page id and
            // a hash of its content, so that it is the same on every save (stabilizeComicalSvgIds in
            // editorChromeCleanup.ts); any other id there is one that changes every redraw.
            for (const element of [
                ...document.querySelectorAll(
                    "svg.comical-generated [id]:not([id^='comical-'])",
                ),
            ])
                findings.push(
                    `a regenerated id on Comical's SVG: ${element.id}`,
                );
            return findings;
        },
        { source: html, allowed: allowedClasses },
    );
}
