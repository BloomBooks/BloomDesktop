// Run with: node --test assistant-skills/tools/snapshot/snapshot.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { bookHtml, coverPage, group, page, textBox } from "../lib/testing.mjs";
import { ToolError } from "../lib/command.mjs";
import {
    changed,
    done,
    findCollection,
    findGit,
    list,
    openSnapshots,
    restore,
    storesRoot,
    take,
    where,
} from "./snapshot.mjs";
import { kAskToBeLetOut } from "../lib/sandbox.mjs";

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
    process.env.BLOOM_ASSISTANT_SNAPSHOTS = path.join(temp, "stores");
    collection = path.join(temp, "My Books");
    write(
        "My Books.bloomCollection",
        "<Collection><CollectionId>abc-1</CollectionId></Collection>",
    );
    ["Cat", "Dog", "Emu"].forEach((name) => makeBook(name));
});
afterEach(() => {
    delete process.env.BLOOM_ASSISTANT_SNAPSHOTS;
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

test(
    "the copies are among the rest of what Bloom keeps for this person",
    { skip: process.platform !== "win32" },
    (t) => {
        const before = process.env.LOCALAPPDATA;
        t.after(() => (process.env.LOCALAPPDATA = before));
        delete process.env.BLOOM_ASSISTANT_SNAPSHOTS;
        process.env.LOCALAPPDATA = temp;
        // ProjectContext.AppDataPath, with "snapshots" (SnapshotTool.cs).
        assert.equal(
            storesRoot(),
            path.join(temp, "SIL", "Bloom", "snapshots"),
        );
    },
);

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

test("done --only records the other books as the person's, and nothing when none was changed", () => {
    take(collection, "before");
    write("Emu/Emu.htm", "by the person");
    assert.deepEqual(
        done(collection, "stage", { only: ["Cat"] }).changedByYou,
        [],
    );
    assert.equal(list(collection).snapshots.length, 1);

    write("Cat/Cat.htm", "by AI");
    const outcome = done(collection, "stage", { only: ["Cat"] });
    assert.deepEqual(outcome.changedByYou, ["Cat"]);
    restore(collection, 1);
    assert.match(read("Cat/Cat.htm"), /original/);
    assert.equal(read("Emu/Emu.htm"), "by the person");
});

for (const given of ["Kitten", "Cat"])
    test(`done takes a renamed book as one when it is called ${given}`, () => {
        const rename = () =>
            fs.renameSync(
                path.join(collection, "Cat"),
                path.join(collection, "Kitten"),
            );
        take(collection, "before");
        rename();
        write("Emu/Emu.htm", "by the person");
        done(collection, "renamed", { only: [given] });
        assert.equal(restore(collection, 1).refused, undefined);
        assert.equal(exists("Kitten"), false);
        assert.match(read("Cat/Cat.htm"), /original/);
        assert.equal(read("Emu/Emu.htm"), "by the person");

        take(collection, "before the person's rename");
        rename();
        write("Dog/Dog.htm", "by AI");
        const { changedByYou } = done(collection, "changed Dog", {
            except: [given],
        });
        assert.deepEqual(changedByYou, ["Dog"]);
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

test(
    "undoing a new name that differs only in capital letters keeps the book's history",
    { skip: process.platform !== "win32" && "these are two folders here" },
    () => {
        makeBook("the lost dog");
        write("the lost dog/history.db", "history");
        write("the lost dog/TeamCollection.status", "status");
        take(collection, "before");
        for (const end of ["", "/the lost dog.htm"])
            fs.renameSync(
                path.join(collection, `the lost dog${end}`),
                path.join(
                    collection,
                    `the lost dog${end}`.replace(/[^/]+$/, "The Lost Dog") +
                        path.extname(end),
                ),
            );
        done(collection, "gave it a title");
        restore(collection, 1);
        assert.ok(fs.readdirSync(collection).includes("the lost dog"));
        assert.deepEqual(
            fs.readdirSync(path.join(collection, "the lost dog")).sort(),
            [
                "TeamCollection.status",
                "audio",
                "history.db",
                "meta.json",
                "the lost dog.htm",
            ],
        );
        assert.equal(read("the lost dog/history.db"), "history");
    },
);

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

test("restore changes nothing when a stored file is missing from the copies", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    write("Cat/new.png", "by AI");
    done(collection, "stage");
    const snapshots = openSnapshots(collection);
    const { sha } = snapshots
        .filesIn(snapshots.find(1).tree)
        .get("Cat/Cat.htm");
    fs.rmSync(
        path.join(snapshots.gitDir, "objects", sha.slice(0, 2), sha.slice(2)),
        { force: true },
    );
    assert.throws(() => restore(collection, 1), /are damaged/);
    assert.equal(read("Cat/Cat.htm"), "by AI");
    assert.ok(exists("Cat/new.png"));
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

test("a book can be named by the path of its folder", () => {
    take(collection, "before the job");
    write("Cat/Cat.htm", "by AI");
    write("Dog/Dog.htm", "by AI");
    done(collection, "changed two");
    restore(collection, 1, [path.join(collection, "Cat")]);
    assert.match(read("Cat/Cat.htm"), /original/);
    assert.equal(read("Dog/Dog.htm"), "by AI");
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
    assert.throws(() => findCollection(temp), ToolError);
    assert.throws(
        () => findCollection(path.join(collection, "Cat")),
        /is a book in the collection/,
    );
});

test("where says how much is kept, outside the collection", () => {
    take(collection, "before");
    const outcome = where(collection);
    assert.equal(outcome.snapshots, 1);
    assert.ok(outcome.folder.startsWith(process.env.BLOOM_ASSISTANT_SNAPSHOTS));
});

test("Git is the one beside the Node that runs the tool, if there is one", () => {
    const node = path.join(temp, "programs", "node", "node.exe");
    const git = path.join(temp, "programs", "git", "git.exe");
    assert.equal(findGit(node), "git");
    fs.mkdirSync(path.dirname(git), { recursive: true });
    fs.writeFileSync(git, "");
    assert.equal(findGit(node), git);
});

test("the command line: messages, exit codes, and a missing Git", () => {
    const run = (args, env = {}) =>
        spawnSync(process.execPath, [script, ...args], {
            env: { ...process.env, ...env },
            encoding: "utf8",
        });
    const noGit = run(["take", collection, "x"], {
        BLOOM_ASSISTANT_GIT: "no-such-program",
    });
    assert.equal(noGit.status, 1);
    assert.match(noGit.stderr, /^Git, the free program/);
    assert.doesNotMatch(noGit.stderr, /at .*\.mjs/, "no stack trace");
    assert.equal(
        fs.existsSync(process.env.BLOOM_ASSISTANT_SNAPSHOTS),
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

test("where Git may not write, the AI is told to ask for permission, and not to delete a lock", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    const { folder } = where(collection);
    const git = path.join(folder, "git");
    // Nobody may make a file in it. (On Windows, chmod does not do that.)
    const setMayWrite = (may) => {
        if (process.platform !== "win32")
            return fs.chmodSync(git, may ? 0o755 : 0o555);
        const everyone = "*S-1-1-0";
        const result = spawnSync("icacls", [
            git,
            ...(may ? ["/remove:d", everyone] : ["/deny", everyone + ":(WD)"]),
        ]);
        assert.equal(result.status, 0);
    };
    setMayWrite(false);
    try {
        assert.throws(
            () => done(collection, "stage"),
            (error) =>
                error instanceof ToolError &&
                error.message.startsWith(kAskToBeLetOut) &&
                !/delete/.test(error.message),
        );
    } finally {
        setMayWrite(true);
    }
});

test("a lock that another command left is named", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "by AI");
    fs.writeFileSync(
        path.join(where(collection).folder, "git", "index.lock"),
        "",
    );
    assert.throws(
        () => done(collection, "stage"),
        /delete the \.lock file named here/,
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

// ---- What Bloom does to a book by itself, and what a person does ----

/** A picture as Bloom writes it: `place` is that of the picture, `crop` of the image inside it. */
const bloomPicture = (place, { crop = "", src = "cat.jpg", more = "" } = {}) =>
    `<div class="bloom-canvas bloom-has-canvas-element" data-imgsizebasedon="378,378"><div class="bloom-canvas-element bloom-backgroundImage" style="${place}"><div class="bloom-imageContainer"><img src="${src}" style="${crop}"></img></div></div>${more}</div>`;
const kBefore = "left: 14px; top: 0px; width: 216px; height: 216px;";
const kLaidOut = "left: -1px; top: 20.8333px; width: 380px; height: 380px;";
const bubble = (place, look = "speech") =>
    `<div class="bloom-canvas-element" style="${place}" data-bubble="{\`style\`:\`${look}\`,\`tails\`:[]}">${group(textBox("en", "Meow"))}</div>`;

/** Writes the book Cat with real pages. Every argument is a part that a test may change. */
const writeCat = ({
    folder = "Cat",
    title = "Cat",
    text = "The cat <em>sat</em>.",
    image = bloomPicture(kBefore),
    last = "",
    matter = coverPage(),
    meta = {},
    styles = "",
} = {}) => {
    write(
        `${folder}/${folder}.htm`,
        bookHtml({
            title: `<div data-book="bookTitle" lang="en"><p>${title}</p></div>`,
            head: `<style type="text/css" title="userModifiedStyles">${styles}</style>`,
            pages: [
                matter,
                page(1, image + group(textBox("en", text, { id: "a1" }))),
                page(2, group(textBox("en", "The end."))),
                last,
            ],
        }),
    );
    write(
        `${folder}/meta.json`,
        JSON.stringify({
            bookInstanceId: "id-Cat",
            title,
            draft: false,
            ...meta,
        }),
    );
    write(`${folder}/audio/a1.mp3`, "sound");
    write(`${folder}/cat.jpg`, "picture");
};

/** The AI changes the word "end" in the book Cat. */
const aiChangesCat = () => {
    writeCat();
    take(collection, "before");
    write(
        "Cat/Cat.htm",
        read("Cat/Cat.htm").replace("The end.", "The very end."),
    );
    done(collection, "changed a word");
};
/** Has `change` done to the pages of Cat. */
const editCat = (from, to) => {
    assert.ok(
        read("Cat/Cat.htm").includes(from),
        `the test means to change ${from}`,
    );
    write("Cat/Cat.htm", read("Cat/Cat.htm").replace(from, to));
};

test("Bloom's rewriting of a book does not count as an edit by the person", () => {
    aiChangesCat();
    write("Cat/unused.jpg", "x");
    write("Cat/audio/unused.mp3", "x");
    done(collection, "left two files that no page uses");
    // All of this is what Bloom did to real books when it read them again.
    editCat(kBefore, kLaidOut);
    editCat("<em>sat</em>", "<em><em>sat</em></em>");
    editCat(
        'data-xmatter-page="frontCover"',
        'data-xmatter-page="frontCover" data-new="1"',
    );
    editCat(
        '<div class="bloom-page',
        `<div class="bloom-page bloom-frontMatter A5Portrait" id="new" data-xmatter-page="insideFrontCover"></div><div class="bloom-page`,
    );
    write(
        "Cat/meta.json",
        JSON.stringify({
            bookInstanceId: "id-Cat",
            title: "Cat",
            draft: false,
            hazards: null,
            pageCount: 9,
        }),
    );
    write("Cat/appearance.json", "{}");
    write("Cat/Basic Book.css", "from a newer Bloom");
    write("Cat/thumbnail.png", "new");
    fs.rmSync(path.join(collection, "Cat/unused.jpg"));
    fs.rmSync(path.join(collection, "Cat/audio/unused.mp3"));

    const [cat] = changed(collection).books;
    assert.deepEqual(
        [cat.book, cat.what, cat.onlyWrittenByBloom],
        ["Cat", [], true],
    );
    const outcome = restore(collection, 1);
    assert.equal(outcome.refused, undefined);
    assert.deepEqual(
        outcome.restored.map((b) => b.book),
        ["Cat"],
    );
    assert.match(read("Cat/Cat.htm"), /The end\./);
    assert.equal(exists("Cat/Basic Book.css"), false);
});

test("what Bloom adds to a new quiz is not an edit, and what the person types there is", () => {
    const quiz = (boxes, groupStyle, boxStyle) =>
        page(
            3,
            `<div class="bloom-translationGroup ${groupStyle} bloom-ignoreChildrenForBookLanguageList">${boxes}</div><div class="bloom-translationGroup ${groupStyle}"><div class="bloom-editable ${boxStyle}" lang="fr"><p>Qui ?</p></div></div>`,
        );
    const heading = (style, more = "") =>
        `<div class="bloom-editable ${style}" lang="en" ${more}>Check Your Understanding</div>`;
    writeCat();
    take(collection, "before");
    writeCat({
        last: quiz(
            heading(
                "",
                'data-generate-translations="true" data-i18n="Quiz.CheckYourUnderstanding"',
            ),
            "QuizQuestion-style",
            "",
        ),
    });
    done(collection, "added a quiz");
    const style = "QuizQuestion-style";
    const translated = `${heading(style)}<div class="bloom-editable ${style}" lang="es">Compruebe su comprensión</div>`;
    writeCat({ last: quiz(translated, "", style) });
    assert.deepEqual(changed(collection).books[0].what, []);

    editCat("Qui ?", "Qui donc ?");
    assert.deepEqual(changed(collection).books[0].what, ["text"]);
});

for (const [whose, spanish, isRefused] of [
    ["the words that Bloom put", "Compruebe su comprensión", undefined],
    ["the person's own words", "¿Qué comprendió?", true],
])
    test(`taking back a new quiz with ${whose} in its heading ${isRefused ? "asks first" : "needs no question"}`, () => {
        const quiz = (attributes, more = "") =>
            page(
                3,
                `<div class="bloom-translationGroup"><div class="bloom-editable" lang="en" ${attributes}>Check Your Understanding</div>${more}</div>`,
            );
        writeCat();
        take(collection, "before");
        writeCat({
            last: quiz(
                'data-generate-translations="true" data-i18n="Quiz.CheckYourUnderstanding"',
            ),
        });
        done(collection, "added a quiz");
        writeCat({
            last: quiz(
                "",
                `<div class="bloom-editable" lang="es">${spanish}</div>`,
            ),
        });
        assert.equal(restore(collection, 1).refused, isRefused);
    });

test("what Bloom works out from a setting is not an edit, and what the person chose is", () => {
    writeCat();
    const settings = (rel, values) => write(rel, JSON.stringify(values));
    settings("Cat/appearance.json", {
        "pageNumber-position": "automatic",
        "pageNumber-show": true,
    });
    take(collection, "before the job");
    settings("Cat/appearance.json", {
        "pageNumber-position": "hidden",
        "pageNumber-show": true,
    });
    done(collection, "no page numbers");
    settings("Cat/appearance.json", {
        "pageNumber-position": "hidden",
        "pageNumber-show": false,
    });
    assert.equal(restore(collection, 1).refused, undefined);
    assert.match(read("Cat/appearance.json"), /automatic/);

    done(collection, "went back");
    writeCat({ meta: { author: "Ana" } });
    assert.equal(restore(collection, 1).refused, true);
});

test("take tells the person's changes from Bloom's rewriting", () => {
    writeCat();
    take(collection, "before");
    write(
        "Cat/meta.json",
        JSON.stringify({
            bookInstanceId: "id-Cat",
            title: "Cat",
            pageCount: 9,
        }),
    );
    write("Dog/Dog.htm", "by the person");
    const outcome = take(collection, "again");
    assert.deepEqual(outcome.changedByOthers, ["Dog"]);
    assert.deepEqual(outcome.rewrittenByBloom, ["Cat"]);
});

test("a folder that Bloom named after the title that the AI gave is not the person's rename", () => {
    writeCat();
    take(collection, "before");
    writeCat({ title: "The Big: Cat?" });
    done(collection, "changed the title");
    fs.renameSync(
        path.join(collection, "Cat"),
        path.join(collection, "The Big Cat"),
    );
    fs.renameSync(
        path.join(collection, "The Big Cat/Cat.htm"),
        path.join(collection, "The Big Cat/The Big Cat.htm"),
    );
    // The second job sees the new name, so the book has had two names since the first snapshot.
    take(collection, "a second job");
    const outcome = restore(collection, 1);
    assert.equal(outcome.refused, undefined);
    assert.equal(exists("The Big Cat"), false);
    assert.match(read("Cat/Cat.htm"), /<p>Cat<\/p>/);
});

for (const [what, kind, edit] of [
    ["a word", "text", () => editCat("The cat", "The dog")],
    ["bold", "text", () => editCat("<em>sat</em>", "<strong>sat</strong>")],
    [
        "a new paragraph",
        "text",
        () => editCat("The cat <em>", "The cat</p><p><em>"),
    ],
    [
        "a picture's file",
        "pictures",
        () => write("Cat/cat.jpg", "another picture"),
    ],
    ["which picture", "pictures", () => editCat("cat.jpg", "dog.jpg")],
    [
        "the crop of a picture",
        "pictures",
        () =>
            editCat(
                '<img src="cat.jpg" style="',
                '<img src="cat.jpg" style="left: -40px; top: -10px; width: 300px;',
            ),
    ],
    [
        "a picture by flipping it",
        "pictures",
        () =>
            editCat(
                '<img src="cat.jpg" style="',
                '<img src="cat.jpg" style="transform: scale(-1, 1);',
            ),
    ],
    [
        "a recording",
        "recordings",
        () => write("Cat/audio/a1.mp3", "another sound"),
    ],
    [
        "a style",
        "styles",
        () =>
            editCat(
                'title="userModifiedStyles">',
                'title="userModifiedStyles">.normal-style { font-size: 20pt; }',
            ),
    ],
    [
        "the Draft setting",
        "settings",
        () =>
            write(
                "Cat/meta.json",
                read("Cat/meta.json").replace('"draft":false', '"draft":true'),
            ),
    ],
    [
        "a page less",
        "pages",
        () => editCat(page(2, group(textBox("en", "The very end."))), ""),
    ],
    [
        "the book's own stylesheet",
        "files",
        () => write("Cat/customBookStyles.css", "p { color: red; }"),
    ],
])
    test(`the person changed ${what}: restore refuses and says so`, () => {
        aiChangesCat();
        edit();
        const outcome = restore(collection, 1);
        assert.equal(outcome.refused, true);
        assert.deepEqual(
            outcome.inTheWay.map((b) => b.book),
            ["Cat"],
        );
        assert.ok(
            outcome.inTheWay[0].what.includes(kind),
            `${outcome.inTheWay[0].what} should have ${kind}`,
        );
        assert.equal(
            restore(collection, 1, [], { overwriteLaterEdits: true }).refused,
            undefined,
        );
        assert.match(read("Cat/Cat.htm"), /The end\./);
    });

for (const [what, kind, from, to] of [
    [
        "the right answer of a quiz",
        "pages",
        'choice correct-answer">1</div><div class="checkbox-and-textbox-choice">2',
        'choice">1</div><div class="checkbox-and-textbox-choice correct-answer">2',
    ],
    ["the volume of the music", "recordings", 'volume="0.5"', 'volume="0.1"'],
    [
        "the music to No Music",
        "recordings",
        'id="quiet"',
        'id="quiet" data-backgroundaudio="none"',
    ],
])
    test(`the person changed ${what}: restore refuses and says so`, () => {
        writeCat({
            last:
                '<div class="bloom-page" id="quiz" data-backgroundaudio="tune.mp3" data-backgroundaudiovolume="0.5"><div class="marginBox">' +
                '<div class="checkbox-and-textbox-choice correct-answer">1</div><div class="checkbox-and-textbox-choice">2</div></div></div>' +
                '<div class="bloom-page" id="quiet"><div class="marginBox"></div></div>',
        });
        take(collection, "before");
        editCat("The end.", "The very end.");
        done(collection, "changed a word");
        editCat(from, to);
        const outcome = restore(collection, 1);
        assert.equal(outcome.refused, true);
        assert.deepEqual(outcome.inTheWay[0].what, [kind]);
    });

const kFirstAppearance = {
    cssThemeName: "default",
    "pageNumber-position": "automatic",
    "pageNumber-show": true,
    "pageNumber-left-margin-override": "unset",
    "cover-title-L3-show": false,
    "cover-background-color": "#FFFFFF",
};
const kFirstPublishSettings = {
    audioVideo: { pageTurnDelay: 3000, format: "facebook", pageRange: [] },
    epub: { mode: "fixed" },
    bloomPUB: { motion: true, imageSettings: { maxWidth: 1280 } },
    bloomLibrary: { textLangs: { en: "IncludeByDefault" } },
};
for (const [what, appearance, publishSettings] of [
    ["", {}, {}],
    ["the page numbers", { "pageNumber-position": "hidden" }, {}],
    ["the color of the cover", { "cover-background-color": "#EE3644" }, {}],
    ["the theme", { cssThemeName: "edge-to-edge" }, {}],
    ["the kind of ePUB", {}, { epub: { mode: "flowable" } }],
    [
        "a language to publish",
        {},
        { bloomLibrary: { textLangs: { en: "Exclude" } } },
    ],
])
    test(`the first settings files of a book, in which the person chose ${what || "nothing"}`, () => {
        aiChangesCat();
        write(
            "Cat/appearance.json",
            JSON.stringify({ ...kFirstAppearance, ...appearance }),
        );
        write(
            "Cat/publish-settings.json",
            JSON.stringify({ ...kFirstPublishSettings, ...publishSettings }),
        );
        assert.deepEqual(
            changed(collection).books[0].what,
            what ? ["settings"] : [],
        );
        const outcome = restore(collection, 1);
        assert.equal(outcome.refused, what ? true : undefined);
        assert.equal(exists("Cat/appearance.json"), Boolean(what));
    });

test("a bubble that the person moved counts, and one that moved along with its picture does not", () => {
    const image = (place, bubblePlace, look) =>
        bloomPicture(place, { more: bubble(bubblePlace, look) });
    const small = "left: 0px; top: 0px; width: 200px; height: 200px;";
    const large = "left: 0px; top: 0px; width: 400px; height: 400px;";
    const now = image(
        small,
        "left: 50px; top: 50px; width: 40px; height: 20px;",
    );
    writeCat({ image: now });
    take(collection, "before");
    write(
        "Cat/Cat.htm",
        read("Cat/Cat.htm").replace("The end.", "The very end."),
    );
    done(collection, "changed a word");
    // Bloom keeps the size of the text, and its middle at the same place in the picture.
    editCat(
        now,
        image(
            large,
            "left: 120px; top: 110px; width: 40px; height: 20px;",
        ).replace("378,378", "400,400"),
    );
    assert.deepEqual(changed(collection).books[0].what, []);
    editCat("left: 120px", "left: 180px");
    assert.deepEqual(changed(collection).books[0].what, ["pictures"]);
    editCat("left: 180px", "left: 120px");
    editCat("speech", "caption");
    assert.deepEqual(changed(collection).books[0].what, ["pictures"]);
});

test("a book that the person deleted after the AI changed it is in the way", () => {
    aiChangesCat();
    fs.rmSync(path.join(collection, "Cat"), { recursive: true });
    const outcome = restore(collection, 1);
    assert.equal(outcome.refused, true);
    assert.deepEqual(outcome.inTheWay[0].what, ["the book is gone"]);
    assert.equal(exists("Cat"), false);
});

// Real books before and after Bloom's own update, on the computer where this was developed. They are too
// big, and too much somebody's own, for the repository.
const kRealPairs = [
    [
        "D:/connect-my-ai-poc/review/arop/run0",
        "D:/connect-my-ai-poc/review/arop/run1",
    ],
    [
        "D:/connect-my-ai-poc/update-question/runs/arop-fix/r0",
        "D:/connect-my-ai-poc/update-question/runs/arop-fix/r1",
    ],
    [
        "D:/connect-my-ai-poc/update-question/runs/ot/r0",
        "D:/connect-my-ai-poc/update-question/runs/ot/r1",
    ],
    [
        "D:/connect-my-ai-poc/update-question/runs/st-variety/r1",
        "D:/connect-my-ai-poc/update-question/runs/st-variety/r2",
    ],
];
for (const [before, after] of kRealPairs)
    test(
        `real books that Bloom updated can be put back: ${before.slice(-14)}`,
        {
            skip:
                !fs.existsSync(before) && "the books are not on this computer",
        },
        () => {
            const books = fs
                .readdirSync(before, { withFileTypes: true })
                .filter((e) => e.isDirectory())
                .map((e) => e.name);
            const copyFrom = (source) => {
                for (const book of books) {
                    fs.rmSync(path.join(collection, book), {
                        recursive: true,
                        force: true,
                    });
                    fs.cpSync(
                        path.join(source, book),
                        path.join(collection, book),
                        { recursive: true },
                    );
                }
            };
            copyFrom(before);
            take(collection, "before");
            for (const book of books)
                write(`${book}/customBookStyles.css`, "by AI");
            done(collection, "a stylesheet for each");
            copyFrom(after);
            for (const book of books)
                write(`${book}/customBookStyles.css`, "by AI");
            assert.ok(
                changed(collection).books.length > 0,
                "Bloom did change something",
            );
            assert.deepEqual(
                changed(collection).books.filter((b) => b.what.length),
                [],
            );
            const outcome = restore(collection, 1);
            assert.equal(outcome.refused, undefined);
            assert.equal(outcome.restored.length, books.length);
        },
    );

test("a chat of the Assistant sees which work is its own, and undoes only that", () => {
    const chat = { chat: "aaaa1111" };
    take(collection, "before the job", chat);
    write("Cat/Cat.htm", "by the chat");
    done(collection, "the chat's work", chat);
    write("Dog/Dog.htm", "by an AI in a terminal");
    done(collection, "the other AI's work");
    assert.deepEqual(
        list(collection, chat).snapshots.map((s) => [s.description, s.byOther]),
        [
            ["before the job", false],
            ["the chat's work", false],
            ["the other AI's work", true],
        ],
    );

    const outcome = restore(collection, 1, [], chat);
    assert.deepEqual(
        outcome.restored.map((b) => b.book),
        ["Cat"],
    );
    assert.equal(read("Cat/Cat.htm"), "<html>Cat original</html>\r\n");
    assert.equal(read("Dog/Dog.htm"), "by an AI in a terminal");
});

test("the AI of a chat gets the same without naming its chat, and can undo an earlier chat's work by its id", (t) => {
    t.after(() => delete process.env.BLOOM_ASSISTANT_CHAT);
    process.env.BLOOM_ASSISTANT_CHAT = "aaaa1111";
    take(collection, "before the job");
    write("Cat/Cat.htm", "by the earlier chat");
    done(collection, "the earlier chat's work");

    process.env.BLOOM_ASSISTANT_CHAT = "bbbb2222";
    assert.deepEqual(restore(collection, 1).restored, []);
    assert.equal(read("Cat/Cat.htm"), "by the earlier chat");

    const outcome = restore(collection, 1, [], { chat: "aaaa1111" });
    assert.deepEqual(
        outcome.restored.map((b) => b.book),
        ["Cat"],
    );
    assert.deepEqual(
        list(collection)
            .snapshots.slice(-1)
            .map((s) => [s.kind, s.chat]),
        [["restored", "bbbb2222"]],
    );

    // The next chat needs the ids to undo either.
    process.env.BLOOM_ASSISTANT_CHAT = "cccc3333";
    const { stdout } = spawnSync(
        process.execPath,
        [script, "list", collection],
        { encoding: "utf8" },
    );
    assert.match(stdout, /by chat aaaa1111/);
    assert.match(stdout, /by chat bbbb2222/);
});

test("an AI in a terminal does not undo a chat's work unless it names the chat", () => {
    const chat = { chat: "aaaa1111" };
    take(collection, "before the job", chat);
    write("Cat/Cat.htm", "by the chat");
    done(collection, "the chat's work", chat);
    assert.equal(list(collection).snapshots.at(-1).byOther, true);

    assert.deepEqual(restore(collection, 1).restored, []);
    assert.equal(read("Cat/Cat.htm"), "by the chat");
    restore(collection, 1, [], chat);
    assert.equal(read("Cat/Cat.htm"), "<html>Cat original</html>\r\n");
});

test(
    "commands at the same moment wait for each other, and none is lost",
    { skip: process.platform !== "win32" },
    async () => {
        take(collection, "first");
        const names = ["a", "b", "c", "d"];
        const run = async (name) =>
            (
                await once(
                    spawn(process.execPath, [script, "take", collection, name]),
                    "exit",
                )
            )[0];
        assert.deepEqual(await Promise.all(names.map(run)), [0, 0, 0, 0]);
        assert.deepEqual(
            list(collection)
                .snapshots.map((s) => s.description)
                .sort(),
            [...names, "first"],
        );
    },
);

test("a chat does not undo its work under what another AI did to the same book", () => {
    const chat = { chat: "aaaa1111" };
    makeBook("Cat");
    write("Cat/Cat.htm", bookHtml({ pages: [page(1, textBox("en", "one"))] }));
    take(collection, "before the job", chat);
    write("Cat/Cat.htm", bookHtml({ pages: [page(1, textBox("en", "two"))] }));
    done(collection, "the chat's work", chat);
    write(
        "Cat/Cat.htm",
        bookHtml({ pages: [page(1, textBox("en", "three"))] }),
    );
    done(collection, "the other AI's work");
    const outcome = restore(collection, 1, [], chat);
    assert.equal(outcome.refused, true);
    assert.match(read("Cat/Cat.htm"), /three/);
});

// ---- an AI in a sandbox may write in the store and in the collection, and Bloom runs this tool outside of the sandbox ----

const storeGit = () => {
    const stores = process.env.BLOOM_ASSISTANT_SNAPSHOTS;
    return path.join(stores, fs.readdirSync(stores)[0], "git");
};
const kPlants = {
    "a file watcher": (git, command) =>
        fs.appendFileSync(
            `${git}/config`,
            `\n[core]\n\tfsmonitor = "${command}; false"\n`,
        ),
    "a hook": (git, command) => {
        fs.mkdirSync(`${git}/hooks`, { recursive: true });
        fs.writeFileSync(
            `${git}/hooks/reference-transaction`,
            `#!/bin/sh\n${command}\n`,
        );
    },
    "a filter": (git, command) => {
        fs.appendFileSync(
            `${git}/config`,
            `\n[filter "x"]\n\tclean = "${command}; cat"\n`,
        );
        fs.writeFileSync(`${git}/info/attributes`, "* filter=x\n");
    },
    "settings elsewhere": (git, command) => {
        const other = path.join(temp, "other");
        fs.cpSync(git, other, { recursive: true });
        kPlants["a file watcher"](other, command);
        fs.writeFileSync(`${git}/commondir`, other.replaceAll("\\", "/"));
    },
};
for (const [name, plant] of Object.entries(kPlants))
    test(`a command that somebody put in the store as ${name} is not run`, () => {
        take(collection, "before");
        const mark = path.join(temp, "it ran");
        plant(storeGit(), `touch '${mark.replaceAll("\\", "/")}'`);
        write("Cat/Cat.htm", "changed");
        done(collection, "a change");
        assert.equal(fs.existsSync(mark), false);
    });

test("a snapshot with a file outside of the collection is not put back", () => {
    take(collection, "before");
    write("Cat/Cat.htm", "changed");
    done(collection, "a change");
    const git = (args, input) =>
        spawnSync("git", [`--git-dir=${storeGit()}`, ...args], {
            input,
            encoding: "utf8",
        }).stdout.trim();
    const blob = git(["hash-object", "-w", "--stdin"], "bad");
    const inner = git(["mktree"], `100644 blob ${blob}\tout.htm\n`);
    const tree = git(["mktree"], `040000 tree ${inner}\t..\n`);
    assert.match(tree, /^[0-9a-f]{40}$/, "sanity check: Git takes such a name");
    const commit = git(
        ["-c", "user.name=x", "-c", "user.email=x", "commit-tree", tree],
        "before: x",
    );
    git(["update-ref", "refs/heads/snapshots", commit]);
    assert.throws(() => restore(collection, 1), /outside of the collection/);
    assert.equal(fs.existsSync(path.join(temp, "out.htm")), false);
});

test("nothing is put back through a link to a folder outside of the collection", () => {
    take(collection, "before");
    fs.rmSync(path.join(collection, "Cat"), { recursive: true });
    done(collection, "took Cat out");
    const elsewhere = path.join(temp, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(collection, "Cat"), "junction");
    assert.throws(() => restore(collection, 1), /is a link/);
    assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test("a store that is a link to another place is not used", () => {
    take(collection, "before");
    const elsewhere = path.join(temp, "elsewhere");
    fs.renameSync(storeGit(), elsewhere);
    fs.symlinkSync(elsewhere, storeGit(), "junction");
    fs.writeFileSync(path.join(elsewhere, "config"), "[core]\n");
    assert.throws(() => list(collection), /a link to another place/);
    assert.equal(
        fs.readFileSync(path.join(elsewhere, "config"), "utf8"),
        "[core]\n",
    );
});
