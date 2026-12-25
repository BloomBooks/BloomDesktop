// Finds the books to look at, on disk or in a snapshot, and pairs them for "before and after".

import fs from "node:fs";
import path from "node:path";
import { openSide } from "../compare/sides.mjs";
import { findCollection } from "../snapshot/snapshot.mjs";
import { ToolError } from "../lib/command.mjs";
import { findBooks, readJson } from "../lib/books.mjs";

const kNotNeeded = /^(audio|video|activities)\/|\.(pdf|bak)$/i;

/**
 * The books at a place: [{ name, id, folder }], where the place is a book, a collection, or
 * "<collection>@<snapshot>". `folder` is a function, because a book in a snapshot is written to `temp`
 * only when it is wanted.
 */
export function openBooks(given, temp) {
    if (fs.existsSync(given))
        return findBooks([given]).map(({ folder }) => ({
            name: path.basename(folder),
            id: readJson(path.join(folder, "meta.json"))?.bookInstanceId,
            folder: () => folder,
        }));
    const named = given.match(/^(.+)@(\d+|latest)$/)?.[1];
    if (!named) return findBooks([given]); // which says what is wrong
    const side = openSide(given);
    const collection = findCollection(named);
    return side.books.map((book) => ({
        name: book.name,
        id: book.id,
        folder: () => {
            const root = path.join(
                temp,
                given.replace(/[^\w-]/g, "_").slice(-60),
            );
            const folder = path.join(root, book.name);
            if (fs.existsSync(folder)) return folder;
            const files = [...book.files].filter(
                ([name]) => !kNotNeeded.test(name),
            );
            side.prefetch(files.map(([, file]) => file));
            for (const [name, file] of files) {
                fs.mkdirSync(path.dirname(path.join(folder, name)), {
                    recursive: true,
                });
                fs.writeFileSync(path.join(folder, name), file.read());
            }
            // What a book takes from the collection folder: its styles, and its languages. They are the present ones, not
            // those of the snapshot.
            for (const name of fs.readdirSync(collection))
                if (
                    /^customCollectionStyles\.css$|\.bloomCollection$/i.test(
                        name,
                    )
                )
                    fs.copyFileSync(
                        path.join(collection, name),
                        path.join(root, name),
                    );
            return folder;
        },
    }));
}

/** A name for comparing: Windows ignores capitals, and Macs may spell accents differently. */
export const looseName = (name) => name.normalize("NFC").toLowerCase();

/** Finds each book's earlier state: [{ after, before }]. Books that are new have no `before`, and are left out. */
export function pairWithBefore(after, before) {
    if (after.length === 1 && before.length === 1)
        return [{ after: after[0], before: before[0] }];
    const pairs = after
        .map((a) => ({
            after: a,
            before:
                before.find((b) => looseName(b.name) === looseName(a.name)) ??
                before.find((b) => a.id && b.id === a.id),
        }))
        .filter((p) => p.before);
    if (!pairs.length)
        throw new ToolError(
            `None of the books is in the earlier state. It has: ${before.map((b) => b.name).join("; ")}`,
        );
    return pairs;
}
