import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { makeCollection } from "../lib/testing.mjs";
import {
    findCollection,
    list,
    readStores,
    storesRoot,
    take,
    takeTurn,
} from "./snapshot.mjs";
import {
    deleteSnapshots,
    finishDeleting,
    folderToDelete,
    sizeOfSnapshots,
} from "./storage.mjs";

/** Three collections with a snapshot of each, in a snapshots folder of their own. The folder of "gone" is no longer there. */
function begin(t) {
    const settings = "<CollectionId>the-id</CollectionId>";
    const { root, folder: open, makeBook } = makeCollection(t, { settings });
    makeBook("Cat", { pages: [] });
    for (const folder of [storesRoot(), folderToDelete()])
        assert.ok(
            folder.startsWith(root),
            "never the real one of this computer",
        );
    const other = `${open} other`;
    const gone = `${open} gone`;
    for (const copy of [other, gone]) {
        fs.cpSync(open, copy, { recursive: true });
        const file = path.join(copy, "Cats.bloomCollection");
        fs.writeFileSync(
            file,
            fs.readFileSync(file, "utf8").replace("the-id", copy.slice(-5)),
        );
    }
    for (const collection of [open, other, gone])
        take(collection, "before a job");
    fs.rmSync(gone, { recursive: true });
    assert.equal(readStores().length, 3);
    return { root, open, other };
}

const sizes = (open) =>
    ["this", "deleted", "all"].map((which) => sizeOfSnapshots(which, open));

/** The folder of the snapshots of a collection. */
const storeOf = (collection) =>
    readStores().find((s) => s.collection === findCollection(collection))
        .folder;

test("each size is that of its own snapshots, and all is the total", (t) => {
    const { open, other } = begin(t);
    const [ofThis, ofDeleted, total] = sizes(open);
    assert.ok(ofThis > 0 && ofDeleted > 0);
    assert.equal(total, ofThis + ofDeleted + sizeOfSnapshots("this", other));
    fs.writeFileSync(path.join(storeOf(open), "git", "more"), "x".repeat(1000));
    assert.deepEqual(sizes(open), [ofThis + 1000, ofDeleted, total + 1000]);
});

test("the snapshots of this collection go, and all others stay", async (t) => {
    const { open } = begin(t);
    const books = fs.readdirSync(open, { recursive: true });
    const [ofThis, ofDeleted, total] = sizes(open);
    await deleteSnapshots("this", open);
    assert.deepEqual(sizes(open), [0, ofDeleted, total - ofThis]);
    assert.deepEqual(fs.readdirSync(open, { recursive: true }), books);
    assert.throws(() => list(open), /no snapshots/);
    assert.equal(take(open, "again").snapshot, 1);
});

test("the snapshots of deleted collections go, and all others stay", async (t) => {
    const { open } = begin(t);
    const [ofThis, ofDeleted, total] = sizes(open);
    await deleteSnapshots("deleted", open);
    assert.deepEqual(sizes(open), [ofThis, 0, total - ofDeleted]);
});

test("a delete that was cut off halfway leaves nothing that counts, and the next time finishes it", async (t) => {
    const { root, open } = begin(t);
    await deleteSnapshots("all", open);
    const [first] = fs.readdirSync(folderToDelete());
    fs.rmSync(path.join(folderToDelete(), first, "git", "HEAD"));
    assert.deepEqual(readStores(), []);
    assert.deepEqual(sizes(open), [0, 0, 0]);
    assert.throws(() => list(open), /no snapshots/);
    take(open, "a new one meanwhile");
    const others = () =>
        fs.readdirSync(root).filter((n) => n !== "snapshots to delete");
    const before = others();
    finishDeleting();
    assert.deepEqual(fs.readdirSync(folderToDelete()), []);
    assert.deepEqual(others(), before);
    assert.equal(list(open).snapshots.length, 1);
});

test(
    "a collection on a drive that is not connected counts only in the total",
    { skip: process.platform !== "win32" },
    async (t) => {
        const { open, other } = begin(t);
        const drive = [..."ZYXWVUTSRQP"].find((d) => !fs.existsSync(`${d}:\\`));
        fs.writeFileSync(
            path.join(storeOf(other), "collection.json"),
            JSON.stringify({ collection: `${drive}:\\Books`, id: "far" }),
        );
        const [ofThis, ofDeleted, total] = sizes(open);
        assert.ok(total > ofThis + ofDeleted);
        await deleteSnapshots("deleted", open);
        assert.equal(readStores().length, 2);
    },
);

test("a collection that was moved is not a deleted one", async (t) => {
    const { open } = begin(t);
    const ofDeleted = sizeOfSnapshots("deleted", open);
    const moved = `${open} moved`;
    fs.renameSync(open, moved);
    assert.equal(sizeOfSnapshots("deleted", moved), ofDeleted);
    assert.ok(sizeOfSnapshots("this", moved) > 0);
    await deleteSnapshots("this", moved);
    assert.equal(sizeOfSnapshots("this", moved), 0);
});

test("without snapshots there is nothing to do", async (t) => {
    const { folder } = makeCollection(t);
    finishDeleting();
    assert.deepEqual(sizes(folder), [0, 0, 0]);
    await deleteSnapshots("all", folder);
});

test(
    "snapshots that are in use stay whole",
    { skip: process.platform !== "win32" },
    async (t) => {
        const { open } = begin(t);
        const endTurn = await takeTurn(findCollection(open));
        await deleteSnapshots("all", open);
        endTurn();
        assert.equal(readStores().length, 1);
        assert.equal(list(open).snapshots.length, 1);
    },
);

test("snapshots go although another program reads one of their files, and their space is free after that", async (t) => {
    const { open } = begin(t);
    const store = storeOf(open);
    const file = fs.openSync(path.join(store, "git", "HEAD"));
    try {
        await deleteSnapshots("this", open);
        assert.throws(() => list(open), /no snapshots/);
        assert.equal(sizeOfSnapshots("this", open), 0);
        if (process.platform === "win32")
            assert.ok(fs.existsSync(store), "test setup: it cannot be moved");
        assert.equal(take(open, "again").snapshot, 1);
        finishDeleting();
    } finally {
        fs.closeSync(file);
    }
    finishDeleting();
    assert.ok(!fs.existsSync(store));
    assert.deepEqual(fs.readdirSync(folderToDelete()), []);
    assert.equal(list(open).snapshots.length, 1);
});

test("what a link leads to neither counts nor goes", async (t) => {
    const { root, open } = begin(t);
    const elsewhere = path.join(root, "elsewhere");
    const mine = path.join(elsewhere, "mine.txt");
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(mine, "x");
    const before = sizes(open);
    fs.symlinkSync(elsewhere, path.join(storeOf(open), "link"), "junction");
    assert.deepEqual(sizes(open), before);
    await deleteSnapshots("all", open);
    finishDeleting();
    assert.deepEqual(fs.readdirSync(folderToDelete()), []);
    assert.ok(fs.existsSync(mine));

    fs.rmdirSync(folderToDelete());
    fs.symlinkSync(elsewhere, folderToDelete(), "junction");
    finishDeleting();
    assert.ok(fs.existsSync(mine));
});
