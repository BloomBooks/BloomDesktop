// One side of a comparison: the books in a folder on disk, or in a snapshot of a collection.

import fs from "node:fs";
import path from "node:path";
import { isNeverSaved } from "../lib/collection-files.mjs";
import { ToolError } from "../lib/command.mjs";
import { openSnapshots } from "../snapshot/snapshot.mjs";
import {
    BookFile,
    BookFolder,
    looksLikeBook,
    storedSide,
} from "./book-folders.mjs";

/** What "<collection>@<snapshot>" names: { collection, number }. Undefined for the path of something real. */
export function readSnapshotName(given) {
    if (fs.existsSync(given)) return undefined;
    const [, collection, number] = given.match(/^(.+)@(\d+|latest)$/) ?? [];
    return collection && { collection, number };
}

/** Opens one side. Returns { description, isSingleBook, books: [BookFolder], prefetch }. */
export function openSide(given) {
    if (!fs.existsSync(given)) {
        const stored = readSnapshotName(given);
        if (stored) return openSnapshotSide(stored);
        throw new ToolError(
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
        looksLikeBook(names);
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
        .filter((book) => looksLikeBook(book.topFiles()));
    if (!books.length) throw new ToolError(`There are no books in ${folder}`);
    return { description: folder, isSingleBook: false, books, prefetch() {} };
}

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
            new BookFile({
                size: fs.statSync(absolute).size,
                readContent: () => fs.readFileSync(absolute),
            }),
        );
    }
    return new BookFolder(path.basename(folder), files);
}

function openSnapshotSide({ collection, number }) {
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
