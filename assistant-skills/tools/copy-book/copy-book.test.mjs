// Run with: node --test assistant-skills/tools/copy-book/copy-book.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    checkUsage,
    coverPage,
    group,
    makeCollection,
    page,
    runCli,
    textBox,
} from "../lib/testing.mjs";
import { bloomFolderName } from "./copy-book.mjs";

const copy = (...args) => runCli(import.meta.url, "./copy-book.mjs", args);

const kTitle = `<div data-book="bookTitle" lang="en" class="audio-sentence" id="t1" data-duration="2"><p>My Cat</p></div>`;
const kLibrary = { uploader: { objectId: "x" }, downloadSource: "a@b/id" };
const kBook = {
    title: kTitle,
    head: '<meta name="bloomBookId" content="id-of-Cat">',
    pages: [
        coverPage(),
        page(1, group(textBox("en", "The cat sat.", { id: "s1" }))),
    ],
    meta: {
        bookLineage: "a,b",
        nameLocked: false,
        license: "cc-by",
        ...kLibrary,
    },
    files: {
        "Cat.pdf": "x",
        "Cat.BloomBookOrder": "x",
        "bookhtml.bak": "x",
        ".lastUploadInfo": "x",
        "TeamCollection.status": "x",
        "history.db": "x",
        "cat.png": "picture",
        "audio/s1.mp3": "sound",
    },
};

const snapshot = (folder) =>
    fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.join(e.parentPath ?? e.path, e.name))
        .sort()
        .map((f) => `${f} ${fs.readFileSync(f, "utf8")}`);

test("usage", () => checkUsage(import.meta.url, "./copy-book.mjs"));

test("without --write nothing is written", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const { code, out } = copy(makeBook("Cat", kBook), "--name", "Cat - big");
    assert.equal(code, 0);
    assert.match(out, /Would make/);
    assert.equal(fs.existsSync(path.join(folder, "Cat - big")), false);
});

test("the copy has its own identity and name, and the same content", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const original = makeBook("Cat", kBook);
    const before = snapshot(original);
    const done = copy(
        original,
        "--name",
        "Cat - big",
        "--write",
        "--json",
    ).json();
    const made = path.join(folder, "Cat - big");

    assert.deepEqual(snapshot(original), before);
    assert.deepEqual(fs.readdirSync(made).sort(), [
        "Cat - big.htm",
        "audio",
        "cat.png",
        "meta.json",
    ]);
    const meta = JSON.parse(
        fs.readFileSync(path.join(made, "meta.json"), "utf8"),
    );
    assert.match(done.id, /^[0-9a-f-]{36}$/);
    assert.deepEqual(meta, {
        bookInstanceId: done.id,
        bookLineage: "a,b",
        nameLocked: true,
        license: "cc-by",
    });
    // The page file differs only in the identity.
    const [old, now] = [
        path.join(original, "Cat.htm"),
        path.join(made, "Cat - big.htm"),
    ].map((f) => fs.readFileSync(f, "utf8"));
    assert.equal(now, old.replace("id-of-Cat", done.id));
});

test("a new title replaces the old one everywhere, and takes away its recording marks", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const { json } = copy(
        makeBook("Cat", kBook),
        "--name",
        "Big & old",
        "--title",
        "en=Big & old",
        "--write",
        "--json",
    );
    assert.throws(json); // & is not allowed in a folder name
    const done = copy(
        path.join(folder, "Cat"),
        "--name",
        "Big Cat",
        "--title",
        "en=Big Cat",
        "--write",
        "--json",
    ).json();
    const html = fs.readFileSync(
        path.join(folder, "Big Cat", "Big Cat.htm"),
        "utf8",
    );
    assert.doesNotMatch(html, /My Cat/);
    assert.equal(html.match(/<p>Big Cat<\/p>/g).length, 2); // the data div and the cover
    assert.doesNotMatch(html, /id="t1"|data-duration/);
    assert.match(html, /id="s1"/);
    assert.equal(done.nameLocked, false); // The folder has the name that Bloom would give it.
    assert.match(done.notes[0], /recording/);
});

for (const { name, args, message } of [
    {
        name: "a name that Bloom would change",
        args: ["--name", "Cat (big)"],
        message: /This one is all right: "Cat {2}big"/,
    },
    {
        name: "a name that is taken",
        args: ["--name", "CAT"],
        message: /is there already/,
    },
    {
        name: "a title in a language that the book does not have",
        args: ["--name", "Chat", "--title", "fr=Chat"],
        message: /no title in "fr"/,
    },
    { name: "no name", args: [], message: /--name/ },
])
    test(`it refuses ${name}`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        const { code, err } = copy(makeBook("Cat", kBook), ...args, "--write");
        assert.equal(code, 1);
        assert.match(err, message);
        assert.equal(fs.readdirSync(folder).length, 2); // the settings and the original
    });

test("folder names follow Bloom's rules", () => {
    assert.equal(bloomFolderName(" .What? Me."), "What  Me");
    assert.equal(bloomFolderName("e\u0301".repeat(60)).length, 50);
});
