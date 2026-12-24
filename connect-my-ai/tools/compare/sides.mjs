// One side of a comparison: the books in a folder on disk, or in a snapshot of a collection.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isNeverSaved, openSnapshots, unitOf } from "../snapshot/snapshot.mjs";

/** A problem with what the caller asked for, to be shown without a stack trace. */
export class CompareError extends Error {}

/** The hash that Git gives a file, so that a file on disk can be compared with a stored one. */
const gitHash = (content) =>
    crypto
        .createHash("sha1")
        .update(`blob ${content.length}\0`)
        .update(content)
        .digest("hex");

/** A file of a book. `sha` is known at once for a stored file and worked out on demand on disk. */
class BookFile {
    constructor(size, sha, readContent) {
        this.size = size;
        this.knownSha = sha;
        this.readContent = readContent;
    }
    read() {
        return this.readContent();
    }
    get sha() {
        return (this.knownSha ??= gitHash(this.read()));
    }
    isSameAs(other) {
        return this.size === other.size && this.sha === other.sha;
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
    }
    find(relative) {
        return this.files.get(this.byLooseName.get(looseName(relative)));
    }
    /** The path of the book's page file: the one named after the folder, or the only one. */
    get pageFile() {
        const pages = [...this.files.keys()].filter((f) =>
            /^[^/.][^/]*\.html?$/i.test(f),
        );
        const named = pages.find(
            (f) =>
                looseName(f.replace(/\.html?$/i, "")) === looseName(this.name),
        );
        return named ?? (pages.length === 1 ? pages[0] : undefined);
    }
    get id() {
        return this.find("meta.json")
            ?.read()
            .toString("utf8")
            .match(/"bookInstanceId"\s*:\s*"([^"]+)"/)?.[1];
    }
}

export const looseName = (name) => name.normalize("NFC").toLowerCase();

/** Opens one side. Returns { description, isSingleBook, books: [BookFolder], prefetch }. */
export function openSide(given) {
    if (!fs.existsSync(given)) {
        const match = given.match(/^(.+)@(\d+|latest)$/);
        if (match) return openSnapshotSide(match[1], match[2]);
        throw new CompareError(
            `There is nothing at ${given}. Give a book folder, a collection folder, or "<collection>@<snapshot number>".`,
        );
    }
    return openDiskSide(path.resolve(given));
}

function openDiskSide(folder) {
    if (!fs.statSync(folder).isDirectory()) folder = path.dirname(folder);
    const names = fs.readdirSync(folder);
    const isBook =
        !names.some((n) => /\.bloomCollection$/i.test(n)) &&
        names.some((n) => n === "meta.json" || /\.html?$/i.test(n));
    if (isBook)
        return {
            description: folder,
            isSingleBook: true,
            books: [readFolder(folder)],
            prefetch() {},
        };
    const books = fs
        .readdirSync(folder, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith("."))
        .map((e) => readFolder(path.join(folder, e.name)))
        .filter(looksLikeBook);
    if (!books.length)
        throw new CompareError(`There are no books in ${folder}`);
    return { description: folder, isSingleBook: false, books, prefetch() {} };
}

const looksLikeBook = (book) =>
    book.files.has("meta.json") ||
    [...book.files.keys()].some((f) => /^[^/]+\.html?$/i.test(f));

function readFolder(folder) {
    const files = new Map();
    for (const entry of fs.readdirSync(folder, {
        recursive: true,
        withFileTypes: true,
    })) {
        if (!entry.isFile()) continue;
        const absolute = path.join(entry.parentPath ?? entry.path, entry.name);
        const relative = path.relative(folder, absolute).replaceAll("\\", "/");
        if (isNeverSaved(relative)) continue;
        files.set(
            relative,
            new BookFile(fs.statSync(absolute).size, undefined, () =>
                fs.readFileSync(absolute),
            ),
        );
    }
    return new BookFolder(path.basename(folder), files);
}

function openSnapshotSide(collection, number) {
    const snapshots = openSnapshots(collection);
    const snapshot = snapshots.find(number);
    return storedSide(
        snapshots,
        snapshot.tree,
        `snapshot ${snapshot.number} ("${snapshot.description}")`,
    );
}

/**
 * The collection as it is now, read through its snapshots. Git remembers which files it has already
 * read, so this takes a second where reading all of the sound and pictures again takes minutes.
 */
export function openCurrentThroughSnapshots(collection) {
    const snapshots = openSnapshots(collection);
    return storedSide(
        snapshots,
        snapshots.storeCurrentState(),
        "the collection as it is now",
    );
}

function storedSide(snapshots, tree, description) {
    const contents = new Map();
    const fetch = (shas) => {
        for (const [sha, content] of snapshots.readMany(
            shas.filter((s) => !contents.has(s)),
        ))
            contents.set(sha, content);
    };
    const folders = new Map();
    for (const [p, { sha, size }] of snapshots.filesIn(tree)) {
        if (!p.includes("/")) continue;
        const folder = unitOf(p);
        if (!folders.has(folder)) folders.set(folder, new Map());
        const file = new BookFile(size, sha, () => {
            fetch([sha]);
            return contents.get(sha);
        });
        folders.get(folder).set(p.slice(folder.length + 1), file);
    }
    const books = [...folders]
        .map(([name, files]) => new BookFolder(name, files))
        .filter(looksLikeBook);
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
        throw new CompareError(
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
