// The books of one side of a comparison, wherever their files come from, and how to pair them.

import crypto from "node:crypto";
import { unitOf } from "../lib/collection-files.mjs";
import { ToolError } from "../lib/command.mjs";
import { chooseBookHtml } from "../validate/lib/check-book.mjs";

/** The files of a book that hold its settings, and are compared value by value. */
export const kSettingsFiles = [
    "meta.json",
    "appearance.json",
    "publish-settings.json",
];

/** The hash that Git gives a file, so that a file on disk can be compared with a stored one. */
const gitHash = (content) =>
    crypto
        .createHash("sha1")
        .update(`blob ${content.length}\0`)
        .update(content)
        .digest("hex");

/**
 * A file of a book. Its size is known at once on disk, and its `sha` when it is stored. The other of the two is
 * worked out when it is asked for, because that takes long for many files.
 */
export class BookFile {
    constructor({ size, findSize, sha, readContent }) {
        this.knownSize = size;
        this.findSize = findSize;
        this.knownSha = sha;
        this.readContent = readContent;
    }
    get size() {
        return (this.knownSize ??= this.findSize());
    }
    read() {
        return this.readContent();
    }
    /** The content of a text file, without the byte-order mark that Bloom puts before some. */
    readText() {
        return this.read()
            .toString("utf8")
            .replace(/^\uFEFF/, "");
    }
    get sha() {
        return (this.knownSha ??= gitHash(this.read()));
    }
    isSameAs(other) {
        const sizes = [this.knownSize, other.knownSize];
        if (!sizes.includes(undefined) && sizes[0] !== sizes[1]) return false;
        return this.sha === other.sha;
    }
}

/** A book on one side: its folder name and its files, by path inside the folder. */
export class BookFolder {
    constructor(name, files) {
        this.name = name;
        this.files = files;
        // Bloom and Windows ignore the case of file names, and Macs may spell accents differently.
        this.byLooseName = new Map(
            [...files.keys()].map((k) => [looseName(k), k]),
        );
        /** The path of the book's page file, or undefined when Bloom would find none. */
        this.pageFile = chooseBookHtml(name, this.topFiles()).file;
    }
    find(relative) {
        return this.files.get(this.byLooseName.get(looseName(relative)));
    }
    /** The names of the files that are not in a subfolder. */
    topFiles() {
        return [...this.files.keys()].filter((f) => !f.includes("/"));
    }
    get id() {
        const meta = this.find("meta.json");
        return meta && readInstanceId(meta.readText());
    }
}

export const looseName = (name) => name.normalize("NFC").toLowerCase();

/** Whether a folder with these files in it is a book. */
export const looksLikeBook = (fileNames) =>
    fileNames.some((name) => name === "meta.json" || /\.html?$/i.test(name));

/** The bookInstanceId in the text of a meta.json, which may be damaged. */
export const readInstanceId = (metaJson) =>
    metaJson.match(/"bookInstanceId"\s*:\s*"([^"]+)"/)?.[1];

/** The books in a stored state (the id of a tree) of the snapshots of a collection. */
export function storedSide(snapshots, tree, description) {
    const contents = new Map();
    const fetch = (shas) => {
        for (const [sha, content] of snapshots.readMany(
            shas.filter((s) => !contents.has(s)),
        ))
            contents.set(sha, content);
    };
    const stored = snapshots.filesIn(tree);
    let sizes;
    const findSize = (sha) => {
        sizes ??= snapshots.sizesOf([...stored.values()].map((f) => f.sha));
        return sizes.get(sha);
    };
    const folders = new Map();
    for (const [p, { sha }] of stored) {
        if (!p.includes("/")) continue;
        const folder = unitOf(p);
        if (!folders.has(folder)) folders.set(folder, new Map());
        const file = new BookFile({
            sha,
            findSize: () => findSize(sha),
            readContent: () => {
                fetch([sha]);
                return contents.get(sha);
            },
        });
        folders.get(folder).set(p.slice(folder.length + 1), file);
    }
    const books = [...folders]
        .map(([name, files]) => new BookFolder(name, files))
        .filter((book) => looksLikeBook(book.topFiles()));
    const prefetch = (files) => fetch(files.map((f) => f.sha));
    prefetch(books.map((b) => b.files.get("meta.json")).filter(Boolean));
    return { description, isSingleBook: false, books, prefetch };
}

/**
 * Pairs the books of two sides. The id in meta.json finds a book whose folder was renamed, but a
 * folder that kept both its name and its id is matched first, because copies can share an id.
 */
export function pairBooks(before, after) {
    if (before.isSingleBook !== after.isSingleBook)
        throw new ToolError(
            "Compare a book with a book, or a collection with a collection",
        );
    if (before.isSingleBook)
        return {
            pairs: [[before.books[0], after.books[0]]],
            removed: [],
            added: [],
        };
    const pairs = [];
    const left = new Set(before.books);
    const right = new Set(after.books);
    const pair = (matches) => {
        for (const b of [...left]) {
            const a = [...right].find((candidate) => matches(b, candidate));
            if (!a) continue;
            pairs.push([b, a]);
            left.delete(b);
            right.delete(a);
        }
    };
    const ids = new Map(
        [...before.books, ...after.books].map((b) => [b, b.id]),
    );
    pair((b, a) => b.name === a.name && ids.get(b) === ids.get(a));
    pair((b, a) => ids.get(b) && ids.get(b) === ids.get(a));
    pair((b, a) => looseName(b.name) === looseName(a.name));
    return { pairs, removed: [...left], added: [...right] };
}

/**
 * Reads the files that comparing these pairs of books will need. A snapshot gives many files in one run of Git
 * hundreds of times faster than one by one.
 */
export function prefetchForComparing(before, after, pairs) {
    const wanted = { before: [], after: [] };
    for (const [b, a] of pairs)
        for (const [old, now] of [
            [b.files.get(b.pageFile), a.files.get(a.pageFile)],
            ...kSettingsFiles.map((name) => [b.find(name), a.find(name)]),
        ])
            if (!old || !now || !old.isSameAs(now)) {
                if (old) wanted.before.push(old);
                if (now) wanted.after.push(now);
            }
    before.prefetch(wanted.before);
    after.prefetch(wanted.after);
}
