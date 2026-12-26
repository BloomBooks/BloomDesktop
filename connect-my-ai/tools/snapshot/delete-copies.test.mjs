import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { makeCollection } from "../lib/testing.mjs";
import { deleteCopies } from "./delete-copies.mjs";
import {
    findCollection,
    list,
    storesRoot,
    take,
    takeTurn,
} from "./snapshot.mjs";

/** A collection with a copy, in a snapshots folder of its own. */
function begin(t) {
    const { root, folder: collection, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: [] });
    assert.ok(
        storesRoot().startsWith(root),
        "never the real one of this computer",
    );
    take(collection, "before a job");
    assert.equal(fs.readdirSync(storesRoot()).length, 1);
    return { root, collection };
}

test("all copies go, and the next one is made as if for the first time", async (t) => {
    const { collection } = begin(t);
    const books = fs.readdirSync(collection, { recursive: true });
    assert.deepEqual(await deleteCopies(), { inUse: 0 });
    assert.deepEqual(fs.readdirSync(storesRoot()), []);
    assert.deepEqual(fs.readdirSync(collection, { recursive: true }), books);
    assert.throws(() => list(collection), /no snapshots/);
    assert.equal(take(collection, "again").snapshot, 1);
});

test("without copies there is nothing to do", async (t) => {
    makeCollection(t);
    assert.deepEqual(await deleteCopies(), { inUse: 0 });
});

test(
    "copies that a snapshot command is using stay whole",
    { skip: process.platform !== "win32" },
    async (t) => {
        const { collection } = begin(t);
        const endTurn = await takeTurn(findCollection(collection));
        assert.deepEqual(await deleteCopies(), { inUse: 1 });
        assert.equal(list(collection).snapshots.length, 1);
        endTurn();
        assert.deepEqual(await deleteCopies(), { inUse: 0 });
    },
);

test("what a link leads to stays", async (t) => {
    const { root } = begin(t);
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, "mine.txt"), "x");
    const [store] = fs.readdirSync(storesRoot());
    fs.symlinkSync(elsewhere, path.join(storesRoot(), "link"), "junction");
    fs.symlinkSync(
        elsewhere,
        path.join(storesRoot(), store, "link inside"),
        "junction",
    );
    assert.deepEqual(await deleteCopies(), { inUse: 0 });
    assert.ok(fs.existsSync(path.join(elsewhere, "mine.txt")));
    assert.deepEqual(fs.readdirSync(storesRoot()), ["link"]);
});

test("the rest of an interrupted command goes, unless it may only just have begun", async (t) => {
    begin(t);
    const interrupted = path.join(storesRoot(), "Cats-abc123");
    fs.mkdirSync(path.join(interrupted, "git", "objects"), { recursive: true });
    fs.mkdirSync(path.join(storesRoot(), "deleting-Dogs-abc123"));
    assert.deepEqual(await deleteCopies(), { inUse: 1 });
    assert.deepEqual(fs.readdirSync(storesRoot()), ["Cats-abc123"]);
    assert.deepEqual(await deleteCopies(Date.now() + 2 * 60 * 60 * 1000), {
        inUse: 0,
    });
    assert.deepEqual(fs.readdirSync(storesRoot()), []);
});
