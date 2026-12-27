// Run with: node --test assistant-skills/tools/text/text.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    checkUsage,
    coverPage,
    description,
    group,
    makeCollection,
    page,
    picture,
    runCli,
    textBox,
} from "../lib/testing.mjs";

const run = (tool, ...args) => runCli(import.meta.url, `./${tool}.mjs`, args);

function makeBooks(t) {
    const collection = makeCollection(t);
    collection.makeBook("Cat", {
        pages: [
            coverPage(),
            page(
                1,
                picture("cat.png", description(textBox("en", "A sleepy cat"))) +
                    group(textBox("en", "The Cat sat.", { id: "s1" })),
            ),
        ],
        data: '<div data-book="funding" lang="en"><p>Paid by Bo</p></div><div data-book="topic" lang="en">Animals</div>',
        files: { "audio/s1.mp3": "x" },
    });
    collection.makeBook("Dog", {
        title: '<div data-book="bookTitle" lang="fr"><p>Chien</p></div>',
        pages: [
            page(
                1,
                group(
                    textBox("en", "The dog’s cat.", {
                        id: "s2",
                        isShown: false,
                    }),
                ),
            ),
        ],
    });
    return collection;
}

for (const tool of ["extract-text", "word-list"])
    test(`${tool}: usage`, () => checkUsage(import.meta.url, `./${tool}.mjs`));

test("without a language, the tools say which there are", (t) => {
    const { code, err } = run("word-list", makeBooks(t).folder);
    assert.equal(code, 1);
    assert.match(
        err,
        /en: 11 words in 2 books, and 3 in front and back matter\n {2}fr: 1 words in 1 book/,
    );
});

test("text comes with its place, its kind and its recording", (t) => {
    const { texts } = run(
        "extract-text",
        makeBooks(t).folder,
        "--lang",
        "en",
        "--json",
    ).json();
    const short = texts.map((x) => [
        x.book,
        x.page,
        x.kind,
        x.shown,
        x.recording,
        x.text,
    ]);
    assert.deepEqual(short, [
        ["Cat", "title", "title", undefined, "not marked", "My Cat"],
        [
            "Cat",
            "page 1",
            "picture description",
            false,
            "not marked",
            "A sleepy cat",
        ],
        ["Cat", "page 1", "story", true, "yes", "The Cat sat."],
        ["Dog", "page 1", "story", false, "none yet", "The dog’s cat."],
    ]);
});

test("the options choose which text counts", (t) => {
    const { folder } = makeBooks(t);
    const count = (...options) =>
        run("extract-text", folder, "--lang", "en", "--json", ...options).json()
            .words;
    assert.equal(count(), 11);
    assert.equal(count("--no-descriptions"), 8);
    assert.equal(count("--front-back"), 14); // the funding, and not the topic, which Bloom puts there
    assert.equal(count("--shown-only"), 5); // the title too, for which the page is not known
});

test("a word list counts capitals together and says where each word is", (t) => {
    const { runningWords, words } = run(
        "word-list",
        makeBooks(t).folder,
        "--lang",
        "en",
        "--json",
    ).json();
    assert.equal(runningWords, 11);
    const cat = words.find((w) => w.word === "cat");
    assert.equal(cat.times, 4);
    assert.deepEqual(cat.forms, ["Cat", "cat"]);
    assert.deepEqual(cat.places, {
        Cat: ["title", "page 1 (picture description)", "page 1"],
        Dog: ["page 1"],
    });
    assert.equal(cat.example, "The Cat sat.");
    assert.equal(
        words.find((w) => w.word === "sleepy").onlyInDescriptions,
        true,
    );
    assert.ok(words.some((w) => w.word === "dog’s"));
});

test("a spreadsheet is written, but never inside a collection", (t) => {
    const { root, folder } = makeBooks(t);
    const file = path.join(root, "words.xlsx");
    assert.equal(
        run("word-list", folder, "--lang", "en", "--out", file).code,
        0,
    );
    assert.equal(fs.readFileSync(file).toString("latin1", 0, 2), "PK");
    const refused = run(
        "word-list",
        folder,
        "--lang",
        "en",
        "--out",
        path.join(folder, "words.xlsx"),
    );
    assert.equal(refused.code, 1);
    assert.match(refused.err, /inside a Bloom collection/);
    assert.equal(fs.existsSync(path.join(folder, "words.xlsx")), false);
});

test("books of two collections with one name stay two books", (t) => {
    const collections = ["Cats", "Pets"].map((name) => {
        const { folder, makeBook } = makeCollection(t, { name });
        makeBook("Tom", {
            title: "",
            pages: [page(1, group(textBox("en", `Tom ${name}`)))],
        });
        return folder;
    });
    const { words } = run(
        "word-list",
        ...collections,
        "--lang",
        "en",
        "--json",
    ).json();
    const tom = words.find((w) => w.word === "tom");
    assert.equal(tom.books, 2);
    assert.deepEqual(
        tom.places,
        Object.fromEntries(
            collections.map((folder) => [`Tom (in ${folder})`, ["page 1"]]),
        ),
    );
    assert.match(
        run("word-list", ...collections).err,
        /en: 4 words in 2 books/,
    );
});
