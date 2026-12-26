#!/usr/bin/env node
// Deletes the copies that snapshot.mjs keeps, of all collections, to free the space on the disk. Bloom runs this when the
// person asks for it in the settings of its AI Helper. The guide does not mention it, because an AI has no reason to do it.
//
// It leaves the copies of a collection that a snapshot command is using at this moment, and prints how many those are:
// { "inUse": 1 }.

import fs from "node:fs";
import path from "node:path";
import { isMainProgram } from "../lib/command.mjs";
import { storesRoot, takeTurn } from "./snapshot.mjs";

// Of a folder in this state, nothing counts anymore, wherever we were interrupted.
const kDeleting = "deleting-";

// How long a folder without collection.json may still be one that snapshot.mjs has just begun.
const kTimeToBegin = 60 * 60 * 1000;

export async function deleteCopies(now = Date.now()) {
    const root = storesRoot();
    if (!fs.existsSync(root)) return { inUse: 0 };
    let inUse = 0;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        // A link to a folder does not count as one, so we never delete anything in another place.
        if (!entry.isDirectory()) continue;
        if (!(await deleteStore(path.join(root, entry.name), now))) inUse++;
    }
    return { inUse };
}

/** Deletes the copies of one collection. Returns false if somebody is using them. */
async function deleteStore(folder, now) {
    if (path.basename(folder).startsWith(kDeleting)) {
        remove(folder);
        return true;
    }
    const collection = collectionOf(folder);
    if (!collection && now - lastChange(folder) < kTimeToBegin) return false;
    const endTurn = collection ? await takeTurn(collection) : () => {};
    if (!endTurn) return false;
    try {
        // So that no snapshot command ever finds a part of it. Windows refuses this while a program has a file in it open.
        const renamed = path.join(
            path.dirname(folder),
            kDeleting + path.basename(folder),
        );
        try {
            fs.renameSync(folder, renamed);
        } catch (error) {
            if (["EBUSY", "EPERM", "EACCES"].includes(error.code)) return false;
            throw error;
        }
        remove(renamed);
        return true;
    } finally {
        endTurn();
    }
}

// This deletes a link that it finds, and not what the link leads to.
const remove = (folder) =>
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });

/** The folder of the collection, or undefined for copies that were interrupted at their very start. */
function collectionOf(folder) {
    const file = path.join(folder, "collection.json");
    return fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, "utf8")).collection
        : undefined;
}

const lastChange = (folder) =>
    Math.max(
        ...[
            folder,
            path.join(folder, "git"),
            path.join(folder, "git", "objects"),
        ]
            .filter((place) => fs.existsSync(place))
            .map((place) => fs.statSync(place).mtimeMs),
    );

if (isMainProgram(import.meta.url))
    console.log(JSON.stringify(await deleteCopies()));
