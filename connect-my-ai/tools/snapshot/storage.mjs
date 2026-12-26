#!/usr/bin/env node
// Says how much of the disk snapshots take, or deletes them. Bloom runs this for the settings of its Assistant. The guide
// does not mention it, because an AI has no reason to do it.
//
//   node storage.mjs size <which> "<collection>"      how many bytes
//   node storage.mjs delete <which> "<collection>"    moves them to the folder "snapshots to delete", but leaves those
//                                                     that somebody is using
//   node storage.mjs finish                           deletes what is in that folder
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
            // Windows refuses this while a program has a file in it open.
            fs.renameSync(
                folder,
                path.join(folderToDelete(), path.basename(folder)),
            );
        } catch (error) {
            if (!["EBUSY", "EPERM", "EACCES"].includes(error.code)) throw error;
        } finally {
            endTurn();
        }
    }
}

export function finishDeleting() {
    const folder = folderToDelete();
    // If it is a link, what is there is not ours.
    if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;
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
    if (what === "size") console.log(sizeOfSnapshots(which, collection));
    else if (what === "delete") await deleteSnapshots(which, collection);
    else if (what === "finish") finishDeleting();
}
