// Run with: node --test connect-my-ai/tools/snapshot/snapshot.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    SnapshotError,
    changed,
    done,
    findCollection,
    list,
    openSnapshots,
    restore,
    take,
    where,
} from "./snapshot.mjs";

const script = fileURLToPath(new URL("./snapshot.mjs", import.meta.url));
let temp;
let collection;

const write = (rel, content) => {
    const file = path.join(collection, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
};
const read = (rel) => fs.readFileSync(path.join(collection, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(collection, rel));
const makeBook = (name, id = `id-${name}`) => {
    write(`${name}/${name}.htm`, `<html>${name} original</html>\r\n`);
    write(
        `${name}/meta.json`,
        JSON.stringify({ bookInstanceId: id, title: name }),
    );
    write(`${name}/audio/one.mp3`, Buffer.from([1, 2, 3, 13, 10, 0]));
};
const everyPath = () =>
    fs.readdirSync(collection, { recursive: true }).map(String);

beforeEach(() => {
    temp = fs.realpathSync.native(
        fs.mkdtempSync(path.join(os.tmpdir(), "snapshot-test-")),
    );
    process.env.CONNECT_MY_AI_SNAPSHOTS = path.join(temp, "stores");
    collection = path.join(temp, "My Books");
    write(
        "My Books.bloomCollection",
        "<Collection><CollectionId>abc-1</CollectionId></Collection>",
    );
    ["Cat", "Dog", "Emu"].forEach((name) => makeBook(name));
});
afterEach(() => {
    delete process.env.CONNECT_MY_AI_SNAPSHOTS;
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

test("restore puts back what the AI changed, added and deleted, byte for byte", () => {
    take(collection, "before the job");
    write("Cat/Cat.htm", "ruined");
    write("Cat/extra.png", "new");
    fs.rmSync(path.join(collection, "Dog"), { recursive: true });
    makeBook("Fox");
    done(collection, "ruined things");
    const outcome = restore(collection, 1);
    assert.deepEqual(outcome.restored.map((b) => b.book).sort(), [
        "Cat",
        "Dog",
        "Fox",
    ]);
    assert.equal(read("Cat/Cat.htm"), "<html>Cat original</html>\r\n");
    assert.deepEqual(
        [...fs.readFileSync(path.join(collection, "Dog/audio/one.mp3"))],
        [1, 2, 3, 13, 10, 0],
    );
    assert.equal(exists("Cat/extra.png"), false);
    assert.equal(exists("Fox"), false);
});

test("nothing belonging to Git is left in the collection", () => {
    take(collection, "a");
    write("Cat/Cat.htm", "changed");
    done(collection, "b");
    restore(collection, 1);
    assert.deepEqual(
        everyPath().filter((p) => /\.git|\.tmp|\.lock/.test(p)),
        [],
    );
});

test("restore refuses, and changes nothing, when the person edited a book that the AI had changed", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    write("Dog/Dog.htm", "by AI");
    done(collection, "stage 1");
    write("Cat/Cat.htm", "by AI, then by the person");
    const refused = restore(collection, 1);
    assert.equal(refused.refused, true);
    assert.deepEqual(
        refused.inTheWay.map((b) => b.book),
        ["Cat"],
    );
    assert.equal(read("Cat/Cat.htm"), "by AI, then by the person");
    assert.equal(read("Dog/Dog.htm"), "by AI");
    assert.equal(
        list(collection).snapshots.length,
        2,
        "a refusal records nothing",
    );

    restore(collection, 1, ["Dog"]);
    assert.match(read("Dog/Dog.htm"), /original/);
    assert.equal(read("Cat/Cat.htm"), "by AI, then by the person");

    const forced = restore(collection, 1, ["Cat"], {
        overwriteLaterEdits: true,
    });
    assert.match(read("Cat/Cat.htm"), /original/);
    restore(collection, forced.undoThisWith);
    assert.equal(
        read("Cat/Cat.htm"),
        "by AI, then by the person",
        "a forced restore can be undone",
    );
});

test("an edit by the person that a later snapshot recorded still blocks going back past it", () => {
    take(collection, "job 1");
    write("Cat/Cat.htm", "job 1");
    done(collection, "job 1");
    write("Cat/Cat.htm", "person");
    take(collection, "job 2");
    write("Cat/Cat.htm", "job 2");
    done(collection, "job 2");
    assert.equal(restore(collection, 1).refused, true);
    restore(collection, 3);
    assert.equal(read("Cat/Cat.htm"), "person");
});

test("books that only the person changed are left alone and do not block", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    done(collection, "stage");
    write("Emu/Emu.htm", "by the person");
    makeBook("Gnu");
    const outcome = restore(collection, 1);
    assert.equal(outcome.refused, undefined);
    assert.deepEqual(outcome.leftAlone.sort(), ["Emu", "Gnu"]);
    assert.match(read("Cat/Cat.htm"), /original/);
    assert.equal(read("Emu/Emu.htm"), "by the person");
    assert.ok(exists("Gnu/Gnu.htm"));
});

test("done --except records the person's simultaneous edit as theirs", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    write("Emu/Emu.htm", "by the person");
    const outcome = done(collection, "stage", { except: ["Emu"] });
    assert.deepEqual(outcome.changedByYou, ["Cat"]);
    restore(collection, 1);
    assert.match(read("Cat/Cat.htm"), /original/);
    assert.equal(read("Emu/Emu.htm"), "by the person");
    assert.throws(
        () => done(collection, "x", { except: ["Nobody"] }),
        /no such book/,
    );
});

test("changes with no done after them are not assumed to be the AI's", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "who did this?");
    assert.equal(restore(collection, 1, ["Cat"]).refused, true);
    assert.deepEqual(restore(collection, 1).leftAlone, ["Cat"]);
    done(collection, "it was me");
    restore(collection, 1);
    assert.match(read("Cat/Cat.htm"), /original/);
});

test("a thumbnail that Bloom rewrote does not count as an edit", () => {
    write("Cat/thumbnail.png", "old");
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    done(collection, "stage");
    write("Cat/thumbnail.png", "rewritten by Bloom");
    assert.equal(changed(collection).books[0].onlyWrittenByBloom, true);
    assert.equal(restore(collection, 1).refused, undefined);
});

test("history, Team Collection status and backups are neither saved nor touched", () => {
    write("Cat/history.db", "h1");
    write("Cat/TeamCollection.status", "s1");
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    write("Cat/history.db", "h2");
    write("Cat/TeamCollection.status", "s2");
    write("Cat/bookhtml.bak", "b");
    done(collection, "stage");
    restore(collection, 1);
    assert.equal(read("Cat/history.db"), "h2");
    assert.equal(read("Cat/TeamCollection.status"), "s2");
    assert.equal(read("Cat/bookhtml.bak"), "b");
});

test("undoing a renamed book leaves one copy of it, with its history", () => {
    write("Cat/history.db", "history");
    take(collection, "before");
    fs.renameSync(
        path.join(collection, "Cat"),
        path.join(collection, "Kitten"),
    );
    done(collection, "renamed");
    restore(collection, 1);
    assert.equal(exists("Kitten"), false);
    assert.match(read("Cat/Cat.htm"), /original/);
    assert.equal(read("Cat/history.db"), "history");
});

test("undoing a renamed book also removes the empty folders that Bloom made in it", () => {
    take(collection, "before");
    fs.renameSync(
        path.join(collection, "Cat"),
        path.join(collection, "Kitten"),
    );
    done(collection, "renamed");
    fs.mkdirSync(path.join(collection, "Kitten", "activities", "empty"), {
        recursive: true,
    });
    restore(collection, 1);
    assert.equal(exists("Kitten"), false);
    assert.match(read("Cat/Cat.htm"), /original/);
});

test("a book that the person renamed after the AI changed it is not restored beside itself", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    done(collection, "stage");
    fs.renameSync(
        path.join(collection, "Cat"),
        path.join(collection, "Kitten"),
    );
    const outcome = restore(collection, 1);
    assert.equal(outcome.refused, true);
    assert.equal(exists("Cat"), false);
});

test("one file can be restored", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    write("Cat/audio/one.mp3", "by AI");
    done(collection, "stage");
    restore(collection, 1, ["Cat/audio/one.mp3"]);
    assert.equal(read("Cat/Cat.htm"), "by AI");
    assert.equal(read("Cat/audio/one.mp3").length, 6);
    assert.throws(() => restore(collection, 1, ["Nonesuch"]), /nothing called/);
});

test("--dry-run changes nothing", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    done(collection, "stage");
    assert.deepEqual(
        restore(collection, 1, [], { dryRun: true }).restored.map(
            (b) => b.book,
        ),
        ["Cat"],
    );
    assert.equal(read("Cat/Cat.htm"), "by AI");
    assert.equal(list(collection).snapshots.length, 2);
});

test("non-Latin, long and awkward names, and a change of case, survive", () => {
    const long = `${"कुसुम्बिनी घाटी ".repeat(5).trim()}`;
    const deep = `${long}/activities/${"a".repeat(60)}/${"b".repeat(60)}`;
    makeBook(long);
    write(`${deep}/ŵanyina [1] é e\u0301.png`, "picture");
    write("Cat/*star*.txt".replaceAll("*", "'"), "x");
    write("Cat/Pic.png", "pic");
    assert.ok(
        path.join(collection, deep).length > 260,
        "the path is longer than the old limit",
    );
    take(collection, "précis 🌍");
    fs.rmSync(path.join(collection, long), { recursive: true });
    fs.renameSync(
        path.join(collection, "Cat/Pic.png"),
        path.join(collection, "Cat/pic.png"),
    );
    done(collection, "gone");
    restore(collection, 1);
    assert.equal(read(`${deep}/ŵanyina [1] é e\u0301.png`), "picture");
    assert.ok(fs.readdirSync(path.join(collection, "Cat")).includes("Pic.png"));
    assert.equal(read("Cat/Pic.png"), "pic");
    assert.equal(list(collection).snapshots[0].description, "précis 🌍");
});

test("line endings are kept even when a book has its own .gitattributes and .gitignore", () => {
    write("Cat/.gitattributes", "* text eol=lf\n");
    write("Cat/.gitignore", "*.mp3\n");
    write("Cat/mixed.css", "a\r\nb\nc\r\n");
    take(collection, "before");
    write("Cat/mixed.css", "z");
    fs.rmSync(path.join(collection, "Cat/audio/one.mp3"));
    done(collection, "stage");
    restore(collection, 1);
    assert.equal(read("Cat/mixed.css"), "a\r\nb\nc\r\n");
    assert.ok(exists("Cat/audio/one.mp3"));
});

test("snapshots follow a collection that moved, but a copy gets its own", () => {
    take(collection, "before");
    const copy = path.join(temp, "Copy");
    fs.cpSync(collection, copy, { recursive: true });
    assert.throws(() => list(copy), /no snapshots/i);
    const moved = path.join(temp, "Moved");
    fs.renameSync(collection, moved);
    const outcome = list(moved);
    assert.equal(outcome.snapshots.length, 1);
    assert.match(outcome.notes[0], /was at/);
});

test("a moved collection without an id is found with --moved-from", () => {
    write("My Books.bloomCollection", "<Collection/>");
    take(collection, "before");
    const old = collection;
    const moved = path.join(temp, "Moved");
    fs.renameSync(collection, moved);
    assert.throws(() => list(moved), /--moved-from/);
    assert.equal(list(moved, { movedFrom: old }).snapshots.length, 1);
    assert.equal(list(moved).snapshots.length, 1, "it is remembered");
});

test("folders that are not books are reported, not saved", () => {
    write("Holiday photos/beach.jpg", "x");
    write("film.mp4", "x");
    const outcome = take(collection, "before");
    assert.equal(outcome.notSaved.length, 2);
    const stored = [
        ...openSnapshots(collection)
            .filesIn(openSnapshots(collection).find(1).tree)
            .keys(),
    ];
    assert.ok(stored.includes("Cat/Cat.htm"));
    assert.ok(!stored.some((p) => /beach|film/.test(p)));
});

test("a folder that is not a collection is refused", () => {
    assert.throws(() => findCollection(temp), SnapshotError);
    assert.throws(
        () => findCollection(path.join(collection, "Cat")),
        /is a book in the collection/,
    );
});

test("where says how much is kept, outside the collection", () => {
    take(collection, "before");
    const outcome = where(collection);
    assert.equal(outcome.snapshots, 1);
    assert.ok(outcome.folder.startsWith(process.env.CONNECT_MY_AI_SNAPSHOTS));
});

test("the command line: messages, exit codes, and a missing Git", () => {
    const run = (args, env = {}) =>
        spawnSync(process.execPath, [script, ...args], {
            env: { ...process.env, ...env },
            encoding: "utf8",
        });
    const noGit = run(["take", collection, "x"], {
        CONNECT_MY_AI_GIT: "no-such-program",
    });
    assert.equal(noGit.status, 1);
    assert.match(noGit.stderr, /^Git, the free program/);
    assert.doesNotMatch(noGit.stderr, /at .*\.mjs/, "no stack trace");
    assert.equal(
        fs.existsSync(process.env.CONNECT_MY_AI_SNAPSHOTS),
        false,
        "nothing was begun",
    );

    assert.equal(run(["take", collection, "before"]).status, 0);
    write("Cat/Cat.htm", "by AI");
    assert.equal(run(["done", collection, "stage"]).status, 0);
    write("Cat/Cat.htm", "by the person");
    const refused = run(["restore", collection, "1"]);
    assert.equal(refused.status, 2);
    assert.match(refused.stdout, /Nothing was put back[\s\S]*Cat/);
    assert.equal(run(["nonsense"]).status, 1);
    const help = run(["--help"]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /^Keeps copies/);
    assert.equal(run(["take", collection]).status, 1);
    assert.equal(
        JSON.parse(run(["list", collection, "--json"]).stdout).snapshots.length,
        2,
    );
});

test("a read-only file is put back", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    done(collection, "stage");
    fs.chmodSync(path.join(collection, "Cat/Cat.htm"), 0o444);
    restore(collection, 1);
    assert.match(read("Cat/Cat.htm"), /original/);
});
