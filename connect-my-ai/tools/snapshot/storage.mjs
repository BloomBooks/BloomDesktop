#!/usr/bin/env node
// Says how much of the disk snapshots take, or deletes them. Bloom runs this for the settings of its Assistant. The guide
// does not mention it, because an AI has no reason to do it.
//
//   node storage.mjs size <which> "<collection>"      how many bytes
//   node storage.mjs delete <which> "<collection>"    marks them as deleted, so that nothing finds them, and moves them to
//                                                     the folder "snapshots to delete". But it leaves those that a
//                                                     snapshot command is using
//   node storage.mjs finish                           deletes what is in that folder, and what is marked
//
// <collection> is the one that is open in Bloom, and <which> is "this" for its snapshots, "deleted" for those of
// collections whose folder is gone while its drive is there, or "all".

import fs from "node:fs";
import path from "node:path";
import { isMainProgram } from "../lib/command.mjs";
import {
    findCollection,
    findStore,
    isGone,
    readStores,
    storesRoot,
    takeTurn,
} from "./snapshot.mjs";

// Beside the folder of all the stores, so that nothing takes what is in it for a store.
export const folderToDelete = () =>
    path.join(path.dirname(storesRoot()), "snapshots to delete");

// A store has this file in place of its collection.json from the moment that it is deleted.
const kDeletedFile = "deleted.json";

/**
 * Moves a marked store to the folder "snapshots to delete". Windows refuses that while any program, such as a virus scanner, has
 * a file in the store open. Then the store stays where it is, where nothing finds it, and finishDeleting tries again.
 */
function moveMarked(folder) {
    try {
        fs.renameSync(
            folder,
            path.join(folderToDelete(), path.basename(folder)),
        );
    } catch (error) {
        if (!isInUse(error)) throw error;
    }
}

const isInUse = (error) => ["EBUSY", "EPERM", "EACCES"].includes(error.code);

function findStores(which, given) {
    // First, because this notes where a moved collection is now, so that it is not taken for a deleted one.
    const ofThis = findStore(findCollection(given), undefined, []);
    if (which === "this") return ofThis ? [ofThis] : [];
    return readStores().filter((store) => which === "all" || isGone(store));
}

export const sizeOfSnapshots = (which, given) =>
    findStores(which, given).reduce((sum, s) => sum + sizeOf(s.folder), 0);

// Not with readdirSync's "recursive", which also counts what a link leads to.
const sizeOf = (folder) =>
    fs.readdirSync(folder, { withFileTypes: true }).reduce((sum, entry) => {
        const place = path.join(folder, entry.name);
        if (entry.isDirectory()) return sum + sizeOf(place);
        return entry.isFile() ? sum + fs.statSync(place).size : sum;
    }, 0);

export async function deleteSnapshots(which, given) {
    fs.mkdirSync(folderToDelete(), { recursive: true });
    for (const { folder, collection } of findStores(which, given)) {
        const endTurn = await takeTurn(collection);
        if (!endTurn) continue;
        try {
            // Windows allows this for one file even while a virus scanner reads it, unlike moving the whole folder.
            fs.renameSync(
                path.join(folder, "collection.json"),
                path.join(folder, kDeletedFile),
            );
            moveMarked(folder);
        } catch (error) {
            if (!isInUse(error)) throw error;
        } finally {
            endTurn();
        }
    }
}

export function finishDeleting() {
    const folder = folderToDelete();
    // If it is a link, what is there is not ours.
    if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;
    if (fs.existsSync(storesRoot()))
        for (const name of fs.readdirSync(storesRoot())) {
            const store = path.join(storesRoot(), name);
            if (fs.existsSync(path.join(store, kDeletedFile)))
                moveMarked(store);
        }
    // This deletes a link that it finds, and not what the link leads to.
    for (const name of fs.readdirSync(folder))
        fs.rmSync(path.join(folder, name), {
            recursive: true,
            force: true,
            maxRetries: 5,
        });
}

if (isMainProgram(import.meta.url)) {
    const [what, which, collection] = process.argv.slice(2);
    // As a string, because Node writes a number in color when FORCE_COLOR is set.
    if (what === "size")
        console.log(String(sizeOfSnapshots(which, collection)));
    else if (what === "delete") await deleteSnapshots(which, collection);
    else if (what === "finish") finishDeleting();
}
