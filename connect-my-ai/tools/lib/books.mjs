// Reads collections and books for the tools that only look: their settings, pages and texts.
// It uses the same parser as the comparison tool, and Bloom's own rules for what is a book.

import fs from "node:fs";
import path from "node:path";
import { fileNameFromUrl, printedNumbers, readableText } from "../compare/book-model.mjs";
import { parse } from "../compare/vendor/parse5.mjs";
import { booksInCollection, findBookHtml } from "../validate/lib/check-book.mjs";
import { hintOnQuotes, escapeHtml, ToolError, unescapeXml } from "./command.mjs";
import { all, attr, classes, closest, has, kids } from "./nodes.mjs";

export * from "./nodes.mjs";

// ---- the page file ----

/** The address of the picture that an element shows itself, as an <img> or as its background, or undefined. */
export const pictureUrl = (node) =>
    node.tagName === "img"
        ? attr(node, "src")
        : attr(node, "style")?.match(/background-image:\s*url\(\s*['"]?([^'")]+)/)?.[1];

/** Whether a page is one of the front and back pages, which Bloom makes anew. */
export const isMatterPage = (page) =>
    attr(page, "data-xmatter-page") !== undefined ||
    has(page, "bloom-frontMatter") ||
    has(page, "bloom-backMatter");

/**
 * Parses a page file. With `positions`, each element knows its place in the file (`sourceCodeLocation`).
 * The parser takes a byte-order mark for text, which would push the head into the body. A space in its
 * place does no harm and keeps the positions right.
 */
export const parseBook = (html, positions = false) =>
    parse(html.replace(/^\uFEFF/, " "), { sourceCodeLocationInfo: positions });

/** Puts changes into the text of a file: each is { start, end, text }, and none may overlap another. */
export function applyEdits(html, edits) {
    const inOrder = [...edits].sort((a, b) => b.start - a.start);
    inOrder.forEach((edit, i) => {
        if (i && edit.end > inOrder[i - 1].start)
            throw new Error("Two changes overlap in the file");
    });
    return inOrder.reduce(
        (text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end),
        html,
    );
}

/**
 * The change that gives an element an attribute, or takes it away when `value` is undefined. `value` is plain text.
 * Two of these for the same element are two changes at one place, which is fine unless they are for the same attribute.
 */
export function attrEdit(element, name, value) {
    const tag = element.sourceCodeLocation.startTag ?? element.sourceCodeLocation;
    const old = tag.attrs?.[name];
    const written = value === undefined ? "" : `${name}="${escapeHtml(value)}"`;
    if (old) return { start: old.startOffset, end: old.endOffset, text: written };
    const at = tag.startOffset + 1 + element.tagName.length;
    return { start: at, end: at, text: written && ` ${written}` };
}

/** The change that tells Bloom 6.5 and later to lay out all the pages again (pageLayoutUpdateLevel -1). */
export function layoutAgainEdit(document) {
    const text = '<meta name="pageLayoutUpdateLevel" content="-1">';
    const is = (n) => n.tagName === "meta" && attr(n, "name") === "pageLayoutUpdateLevel";
    const existing = all(document, is)[0]?.sourceCodeLocation;
    if (existing) return { start: existing.startOffset, end: existing.endOffset, text };
    const head = all(document, (n) => n.tagName === "head")[0];
    const at = head.sourceCodeLocation.endTag.startOffset;
    return { start: at, end: at, text: `${text}</meta>\n` };
}

// ---- collections ----

/** The text of a file, without the byte-order mark that Bloom puts before some. */
export const readText = (file) => fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");

/** The JSON in a file, `undefined` when there is no such file, or `{ damaged }`, the reason it cannot be read. */
export function readJson(file) {
    if (!fs.existsSync(file)) return undefined;
    try {
        return JSON.parse(readText(file));
    } catch (error) {
        return { damaged: error.message };
    }
}

/** The branding that a subscription stands for. Bloom 6.1 and later read it from the code: "PNG-RISE-123456-1234" is PNG-RISE. */
function brandingOf(code, brandingProjectName) {
    const fromCode = code?.match(/^(.+)-(?:[^-]+)-(?:[^-]+)$/)?.[1];
    return fromCode || brandingProjectName || "Default";
}

/** A collection's settings, or undefined when the folder has no settings file. */
export function readCollection(folder) {
    const file = fs.readdirSync(folder).find((n) => /\.bloomCollection$/i.test(n));
    if (!file) return undefined;
    const xml = readText(path.join(folder, file));
    const value = (name) =>
        unescapeXml(xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1] ?? "").trim();
    return {
        name: file.replace(/\.bloomCollection$/i, ""),
        folder: path.resolve(folder),
        languages: [1, 2, 3]
            .map((n) => ({
                tag: value(`Language${n}Iso639Code`),
                name: value(`Language${n}Name`),
            }))
            .filter((l) => l.tag),
        xmatter: value("XMatterPack"),
        branding: brandingOf(value("SubscriptionCode"), value("BrandingProjectName")),
        isTeamCollection: fs.existsSync(path.join(folder, "TeamCollectionLink.txt")),
    };
}

const isFolder = (p) => fs.statSync(p).isDirectory();

/**
 * Turns what the caller named into book folders. Each may be a book folder, a book's .htm file, a
 * collection, or a folder of collections. Returns [{ folder, collection }].
 */
export function findBooks(given) {
    return given.flatMap((p) => {
        if (!fs.existsSync(p))
            throw new ToolError(
                `There is nothing at ${p}.${hintOnQuotes(p) || " Folder names can hold invisible characters, so list the parent folder and take the name from there."}`,
            );
        const folder = path.resolve(isFolder(p) ? p : path.dirname(p));
        const collectionOf = (f) => {
            try {
                return readCollection(f);
            } catch {
                return undefined; // The folder above cannot be read, so there is nothing to say about it.
            }
        };
        const books = booksInCollection(folder);
        if (!books) return [{ folder, collection: collectionOf(path.dirname(folder)) }];
        const collection = readCollection(folder);
        return books.map((book) => ({ folder: book, collection }));
    });
}

/** The collections directly inside a folder, or undefined when it holds none or is one itself. */
export function collectionsIn(folder) {
    if (!isFolder(folder) || readCollection(folder)) return undefined;
    const inside = fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => path.join(folder, e.name))
        .filter((f) => readCollection(f));
    return inside.length ? inside : undefined;
}

/** The path of a book's page file. Refuses a folder in which Bloom would find no book. */
export function bookFile(folder) {
    const { file, candidates } = findBookHtml(folder);
    if (file) return file;
    const why = candidates.length
        ? `it has ${candidates.length} HTML files and none has the folder's name`
        : "it has no HTML file";
    throw new ToolError(`Bloom would find no book in ${folder}: ${why}.`);
}

// ---- texts ----

const kBlocks = /^(p|div|li|ul|ol|tr|td|h[1-6]|blockquote)$/;
const kNotText = /^(script|style|svg|label)$/;
const isSentence = (n) => has(n, "audio-sentence") && attr(n, "id");

/**
 * The paragraphs of a text box: [{ text, sentences, isAllMarked }]. `text` is as a reader sees it, with a newline
 * where the box has a line break, `sentences` are the ids of the recordings that cover it, and `isAllMarked` is
 * false when some of the text is in none of them.
 */
function readParagraphs(box) {
    const paragraphs = [];
    let raw = "";
    let ids = new Set();
    let isAllMarked = true;
    const end = () => {
        const text = raw.split("\n").map(readableText).filter(Boolean).join("\n");
        if (text) paragraphs.push({ text, sentences: [...ids], isAllMarked });
        raw = "";
        ids = new Set();
        isAllMarked = true;
    };
    const visit = (node, sentence) => {
        if (node.nodeName === "#text") {
            // A line break in the file is only a space to a reader.
            raw += node.value.replace(/[\r\n]+/g, " ");
            if (node.value.trim()) {
                if (sentence) ids.add(sentence);
                else isAllMarked = false;
            }
            return;
        }
        if (!node.tagName || kNotText.test(node.tagName) || has(node, "bloom-ui")) return;
        if (node.tagName === "br" || has(node, "bloom-linebreak")) {
            raw += "\n";
            return;
        }
        const id = isSentence(node) ? attr(node, "id") : sentence;
        const isBlock = kBlocks.test(node.tagName);
        if (isBlock) end();
        for (const child of node.childNodes ?? []) visit(child, id);
        if (isBlock) end();
    };
    visit(box, undefined);
    end();
    return paragraphs;
}

// Values in the data div that are settings or are put there by Bloom, and so are not the book's own words.
const kNotWords =
    /^(topic|copyright|license.*|ISBN|contentLanguage.*|languagesOfBook|styleNumberSequence|coverImage|.*branding.*|customOutside.*|customInside.*)$/i;
const kMatterNames = {
    frontCover: "front cover",
    insideFrontCover: "inside front cover",
    titlePage: "title page",
    credits: "credits page",
    insideBackCover: "inside back cover",
    outsideBackCover: "outside back cover",
};
const styleOf = (node) => classes(node).find((c) => c.endsWith("-style"));
const isLanguage = (tag) => tag && tag !== "z" && tag !== "*";

/** Kinds of text, as the tools name them. */
export const kKinds = {
    story: "story",
    description: "picture description",
    title: "title",
    matter: "front or back matter",
};

/**
 * Reads a book for its words and settings. Texts are in the order of the book:
 * { page, pageId, kind, key, lang, shown, style, text, recording } with one entry for each paragraph, where
 * `recording` is "yes", "some" (of its text), "none yet" (marked for recording, but no sound file) or "not marked".
 */
export function readBook({ folder, collection }) {
    const file = bookFile(folder);
    const html = readText(file);
    const document = parseBook(html);
    const audioFolder = path.join(folder, "audio");
    const sounds = new Set(
        (fs.existsSync(audioFolder) ? fs.readdirSync(audioFolder) : [])
            .filter((n) => /\.(mp3|wav)$/i.test(n))
            .map((n) => n.replace(/\.\w+$/, "").toLowerCase()),
    );
    const isRecorded = (id) => sounds.has(id.toLowerCase());
    const recordingOf = (ids, isAllMarked) => {
        if (!ids.length) return "not marked";
        const count = ids.filter(isRecorded).length;
        if (!count) return "none yet";
        return isAllMarked && count === ids.length ? "yes" : "some";
    };

    const texts = [];
    const add = (box, about) => {
        for (const { text, sentences, isAllMarked } of readParagraphs(box))
            texts.push({
                ...about,
                lang: attr(box, "lang"),
                text,
                recording: recordingOf(sentences, isAllMarked),
            });
    };

    const dataDiv = all(document, (n) => attr(n, "id") === "bloomDataDiv")[0];
    const data = dataDiv ? kids(dataDiv).filter((n) => attr(n, "data-book")) : [];
    const textOf = (n) =>
        readParagraphs(n)
            .map((p) => p.text)
            .join(" ");
    const dataValue = (key) => {
        const node = data.find((n) => attr(n, "data-book") === key);
        return node ? textOf(node) : "";
    };
    // The data div wins over the copies on the front and back pages, and has each value once.
    for (const node of data) {
        const key = attr(node, "data-book");
        if (kNotWords.test(key) || !isLanguage(attr(node, "lang"))) continue;
        let kind = kKinds.matter;
        if (key === "bookTitle") kind = kKinds.title;
        else if (key === "coverImageDescription") kind = kKinds.description;
        add(node, {
            page:
                {
                    [kKinds.title]: "title",
                    [kKinds.description]: "front cover",
                }[kind] ?? key,
            pageId: "",
            kind,
            key,
            shown: undefined,
        });
    }

    const pageNodes = all(document, (n) => has(n, "bloom-page"));
    const numbers = printedNumbers(
        pageNodes.map((n) => ({
            classes: classes(n),
            number: attr(n, "data-page-number"),
        })),
    );
    const pages = pageNodes.map((node, index) => {
        const isMatter = isMatterPage(node);
        let name = `page at position ${index + 1}`;
        if (isMatter) {
            const kind = attr(node, "data-xmatter-page");
            name = kMatterNames[kind] ?? (kind || "front or back page");
        } else if (numbers[index]) name = `page ${numbers[index]}`;
        const page = {
            position: index + 1,
            id: attr(node, "id") ?? "",
            isMatter,
            name,
            size: classes(node).find((c) => /(Portrait|Landscape|Square)$/.test(c)) ?? "",
            // The box for a video or an activity can still wait for one.
            hasMedia:
                all(node, (n) => /^(video|source|iframe)$/.test(n.tagName) && attr(n, "src"))
                    .length > 0 ||
                (has(node, "bloom-interactive-page") &&
                    !all(node, (n) => has(n, "bloom-noWidgetSelected")).length),
            node,
        };
        for (const box of all(node, (n) => has(n, "bloom-editable"))) {
            // A game keeps a second copy of each text that can be dragged.
            if (
                !isLanguage(attr(box, "lang")) ||
                closest(box, (n) => attr(n, "data-target-of") !== undefined)
            )
                continue;
            if (closest(box, (n) => attr(n, "data-book"))) continue; // It is in the data div.
            const isDescription = closest(box, (n) => has(n, "bloom-imageDescription"));
            let kind = kKinds.story;
            if (isDescription) kind = kKinds.description;
            else if (isMatter) kind = kKinds.matter;
            add(box, {
                style: styleOf(box) ?? styleOf(box.parentNode) ?? "",
                page: page.name,
                pageId: page.id,
                kind,
                key: "",
                shown: has(box, "bloom-visibility-code-on") && !isDescription,
            });
        }
        return page;
    });

    const metas = new Map(
        all(document, (n) => n.tagName === "meta" && attr(n, "name")).map((n) => [
            attr(n, "name"),
            attr(n, "content") ?? "",
        ]),
    );
    const story = texts.filter((t) => t.kind === kKinds.story && t.shown);
    const pagesOf = (list) => [...new Set(list.map((t) => t.page))];
    const sentences = pages
        .flatMap((p) => all(p.node, isSentence))
        .map((n) => ({
            lang: attr(closest(n, (e) => attr(e, "lang")) ?? n, "lang"),
            id: attr(n, "id"),
            hasText: !!textOf(n),
        }))
        .filter((s) => s.hasText);
    return {
        name: path.basename(folder),
        folder,
        file,
        html,
        collection,
        document,
        metas,
        pages,
        texts,
        titles: texts
            .filter((t) => t.kind === kKinds.title)
            .map((t) => ({ lang: t.lang, text: t.text })),
        topic: dataValue("topic"),
        copyright: dataValue("copyright"),
        shownLanguages: [1, 2, 3].map((n) => dataValue(`contentLanguage${n}`)).filter(Boolean),
        sentences: {
            marked: sentences.length,
            recorded: sentences.filter((s) => isRecorded(s.id)).length,
        },
        // The same for what a reader sees: the story, in the languages that show.
        storyRecording: {
            pagesWithText: pagesOf(story).length,
            pagesNotRecorded: pagesOf(story.filter((t) => t.recording !== "yes")),
        },
        meta: readJson(path.join(folder, "meta.json")),
        appearance: readJson(path.join(folder, "appearance.json")),
        publishSettings: readJson(path.join(folder, "publish-settings.json")),
    };
}

/**
 * The pictures of a page that can have a description: [{ file, isPlaceholder, isNotToBeDescribed, described }].
 * `described` has the languages with a description, and `isNotToBeDescribed` is the tick "This image should
 * not be described". Pictures that lie over another one have no description of their own.
 */
export function readDescribedPictures(page) {
    const isHolder = (n) => has(n, "bloom-canvas") || has(n, "bloom-imageContainer");
    const isOver = (n) =>
        isHolder(n) || has(n, "bloom-canvas-element") || has(n, "bloom-textOverPicture");
    const holders = all(page, (n) => isHolder(n) && !closest(n.parentNode, isOver));
    return holders.map((holder) => {
        const isInDescription = (n) => closest(n, (e) => has(e, "bloom-imageDescription"));
        const sources = [holder, ...all(holder, (n) => !isInDescription(n))].map(
            pictureUrl,
        );
        const file = fileNameFromUrl(sources.find(Boolean) ?? "");
        const boxes = all(
            holder,
            (n) => has(n, "bloom-editable") && isLanguage(attr(n, "lang")) && isInDescription(n),
        );
        return {
            file,
            isPlaceholder: !file || /placeHolder\.png$/i.test(file),
            isNotToBeDescribed: attr(holder, "aria-hidden") === "true",
            described: boxes.filter((n) => readParagraphs(n).length).map((n) => attr(n, "lang")),
        };
    });
}

/**
 * Reads the books, leaving out those that cannot be read. Returns { books, problems }. With `summarize`, `books` has
 * what that function makes of each book. A tool for whole collections needs it, because a few hundred books together
 * take more memory than Node has.
 */
export function readBooks(given, summarize = (book) => book) {
    const books = [];
    const problems = [];
    for (const found of findBooks(given)) {
        try {
            books.push(summarize(readBook(found)));
        } catch (error) {
            problems.push(
                error instanceof ToolError ? error.message : `${found.folder}: ${error.message}`,
            );
        }
    }
    if (!books.length)
        throw new ToolError(problems.join("\n") || `There are no books in ${given.join(", ")}`);
    return { books, problems };
}
