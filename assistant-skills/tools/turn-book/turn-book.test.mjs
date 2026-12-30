// Run with: node --test assistant-skills/tools/turn-book/turn-book.test.mjs
// Bloom itself has no part in these tests: a stand-in takes its place.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { PersonMustAct } from "../bloom/bloom.mjs";
import { all, attr, has, parseBook, rawText } from "../lib/books.mjs";
import { ToolError } from "../lib/command.mjs";
import { readAreas } from "../lib/panes.mjs";
import {
    bookHtml,
    checkUsage,
    coverPage,
    description,
    group,
    makeCollection,
    page,
    picture,
    runCli,
    split,
    textBox,
} from "../lib/testing.mjs";
import { list, restore } from "../snapshot/snapshot.mjs";
import { freeName, turnBook, turnedSize, turnHtml } from "./turn-book.mjs";

const words = (text, options) => group(textBox("en", text, options));
const dog = picture("dog.png", description(textBox("en", "A dog.")));
const twoPanes = split(dog, words("The dog ran.", { id: "s1" }), 58);
const threePanes = split(
    dog,
    split(words("The dog ran."), words("Luke 6:1"), 20),
    50,
);

/** The panes of the only page after it was turned, as "R 50x100 text". */
const panesOf = (html) =>
    readAreas(all(parseBook(html), (n) => has(n, "bloom-page")).at(-1)).map(
        (a) =>
            `${a.path} ${a.width.toFixed(0)}x${a.height.toFixed(0)} ${a.kind}`,
    );
const turnPage = (content, options) =>
    turnHtml(bookHtml({ pages: [page(1, content, options)] }));
const allWords = (html) =>
    all(
        parseBook(html),
        (n) => has(n, "bloom-editable") || attr(n, "data-book"),
    )
        .map((n) => `${attr(n, "lang")} ${attr(n, "id")} ${rawText(n)}`)
        .sort();

/** A Bloom that is closed, and finishes a book without a change. */
const closedBloom = {
    lock: async ([book]) => ({
        result: [{ bookFolder: book, isLocked: false }],
    }),
    finish: async ([book]) => ({
        result: {
            books: [{ ok: true, bookFolder: book, newBookFolder: book }],
            personMustDo: [],
        },
    }),
    refresh: async () => assert.fail("There is nothing to refresh"),
    select: async () => ({ result: { isSelected: false } }),
};
const filesOf = (folder) =>
    fs
        .readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => path.join(e.parentPath ?? e.path, e.name))
        .sort()
        .map((f) => `${f} ${fs.readFileSync(f, "utf8")}`);

test("usage", () => checkUsage(import.meta.url, "./turn-book.mjs"));

for (const { name, content, panes } of [
    {
        name: "a picture above its text",
        content: twoPanes,
        panes: ["L 50x100 picture", "R 50x100 text"],
    },
    {
        name: "text above its picture",
        content: split(words("The dog ran."), dog, 55),
        panes: ["L 55x100 picture", "R 45x100 text"],
    },
    {
        name: "a picture, a story and a reference",
        content: threePanes,
        panes: ["L 50x100 picture", "RT 50x80 text", "RB 50x20 text"],
    },
    {
        name: "a picture between two texts",
        content: split(words("Dogs"), split(dog, words("It ran."), 25), 80),
        panes: ["L 60x100 picture", "RT 40x50 text", "RB 40x50 text"],
    },
    {
        name: "a picture that still has to be chosen, and an empty strip",
        content: split(
            split("", picture("placeHolder.png"), 90),
            words("It ran."),
            40,
        ),
        panes: ["L 54x100 empty picture box", "R 46x100 text"],
    },
])
    test(`landscape puts side by side: ${name}`, () => {
        const before = bookHtml({ pages: [page(1, content)] });
        const { html, turned, notTurned } = turnHtml(before);
        assert.deepEqual(panesOf(html), panes);
        assert.deepEqual([turned, notTurned], [[0], []]);
        assert.match(html, /name="pageLayoutUpdateLevel" content="-1"/);
        assert.deepEqual(allWords(html), allWords(before));
    });

test("portrait puts the picture above its texts, and turning twice gives the same panes", () => {
    const landscape = turnPage(threePanes).html;
    assert.deepEqual(panesOf(turnHtml(landscape).html), [
        "T 100x50 picture",
        "BT 100x40 text",
        "BB 100x10 text",
    ]);
});

const besides = split(dog, words("It ran."), 40)
    .replace("horizontal-percent", "vertical-percent")
    .replace("position-top", "position-left")
    .replace("position-bottom", "position-right")
    .replace("horizontal-divider", "vertical-divider")
    .replaceAll("bottom: 40%", "right: 40%")
    .replace("height: 40%", "width: 40%");
const canvasWithBubble = dog.replace(
    "</img>",
    `</img><div class="bloom-canvas-element">${words("Hello")}</div>`,
);
const kGame = { classes: "customPage bloom-interactive-page" };
for (const { name, content, options, why, isAlready } of [
    { name: "side by side already", content: besides, isAlready: true },
    {
        name: "a heading above a picture beside its text",
        content: split(words("Dogs"), besides, 90),
        isAlready: true,
    },
    { name: "text only", content: words("The dog ran.") },
    {
        name: "two texts",
        content: split(words("The dog."), words("Le chien.")),
    },
    { name: "a picture only", content: dog },
    {
        name: "two pictures",
        content: split(dog, split(dog, words("Dogs"))),
        why: /several pictures/,
    },
    {
        name: "a table",
        content: split(
            `<div class="bloom-table">${words("a")}</div>`,
            words("b"),
        ),
        why: /table/,
    },
    {
        name: "a bubble on a picture",
        content: canvasWithBubble,
        why: /lie on its picture/,
    },
    { name: "a game", content: dog, options: kGame, why: /game/ },
    {
        name: "no panes at all",
        content: dog + words("It ran."),
        why: /older kind/,
    },
])
    test(`a page keeps its layout: ${name}`, () => {
        const before = page(1, content, options);
        const { html, turned, already, notTurned } = turnPage(content, options);
        assert.deepEqual(turned, []);
        assert.equal(already.length, isAlready ? 1 : 0);
        assert.equal(notTurned.length, why ? 1 : 0);
        if (why) assert.match(notTurned[0].why, why);
        assert.ok(
            html.includes(
                before.slice(before.indexOf('<div class="marginBox"')),
            ),
        );
        assert.match(html, /class="bloom-page [^"]* A5Landscape"/);
    });

test("front and back pages get the size only, and a cover arranged by hand is named", () => {
    const custom = coverPage().replace(
        "bloom-frontMatter",
        "bloom-frontMatter bloom-customLayout",
    );
    for (const [cover, count] of [
        [coverPage(), 0],
        [custom, 1],
    ]) {
        const { html, notTurned } = turnHtml(
            bookHtml({ pages: [cover, page(1, twoPanes)] }),
        );
        assert.equal(html.match(/A5Landscape/g).length, 2);
        assert.doesNotMatch(html, /A5Portrait/);
        assert.equal(notTurned.length, count);
    }
});

test("each size has its counterpart, or none", () => {
    assert.equal(turnedSize("Device16x9Portrait"), "Device16x9Landscape");
    assert.equal(turnedSize("LetterLandscape", "portrait"), "LetterPortrait");
    assert.throws(() => turnedSize("A5Landscape", "landscape"), /already/);
    for (const size of ["B5Portrait", "Cm13Landscape", "Ebook2x3Portrait"])
        assert.throws(() => turnedSize(size), /one orientation only/);
    assert.throws(() => turnedSize("A0Portrait"), /no size/);
});

test("names", () => {
    assert.equal(freeName("The Moon", "Landscape", []), "The Moon Landscape");
    assert.equal(
        freeName("The Moon", "Landscape", ["the moon landscape"]),
        "The Moon Landscape 2",
    );
    const long = freeName("x".repeat(50), "Landscape", []);
    assert.equal(long, `${"x".repeat(40)} Landscape`);
});

const kBook = {
    pages: [coverPage(), page(1, twoPanes), page(2, threePanes)],
    files: { "dog.png": "a dog", "audio/s1.mp3": "sound" },
    meta: { license: "cc-by" },
};

test("the whole job makes one new book, which Undo takes away again", async (t) => {
    const { folder, makeBook } = makeCollection(t);
    const original = makeBook("Dog", kBook);
    const before = filesOf(original);
    const made = await turnBook(original, {}, closedBloom);

    assert.deepEqual(filesOf(original), before);
    assert.equal(made.name, "Dog Landscape");
    assert.deepEqual(made.turned, ["page 1", "page 2"]);
    assert.deepEqual(made.newErrors, []);
    const read = (book) =>
        fs.readFileSync(path.join(book, `${path.basename(book)}.htm`), "utf8");
    assert.deepEqual(allWords(read(made.folder)), allWords(read(original)));
    assert.ok(fs.existsSync(path.join(made.folder, "audio", "s1.mp3")));

    const { snapshots } = list(folder);
    assert.deepEqual(
        snapshots.map((s) => s.kind),
        ["before", "done"],
    );
    restore(folder, 1);
    assert.equal(fs.existsSync(made.folder), false);
    assert.deepEqual(filesOf(original), before);
});

test("a name of the person's own", async (t) => {
    const { makeBook } = makeCollection(t);
    const made = await turnBook(
        makeBook("Dog", kBook),
        { name: "Chien large" },
        closedBloom,
    );
    assert.equal(made.name, "Chien large");
    const meta = JSON.parse(
        fs.readFileSync(path.join(made.folder, "meta.json"), "utf8"),
    );
    assert.equal(meta.nameLocked, true);
});

for (const { name, finish, error } of [
    {
        name: "Bloom finds errors",
        finish: async ([book]) => {
            // Bloom can have renamed the folder before it failed.
            fs.renameSync(book, `${book} x`);
            return {
                result: {
                    books: [{ ok: false, error: "No pages" }],
                    personMustDo: [],
                },
            };
        },
        error: ToolError,
    },
    {
        name: "the person must do something first",
        finish: async () => ({
            result: { books: [], personMustDo: ["Close the dialog."] },
        }),
        error: PersonMustAct,
    },
    {
        name: "Bloom cannot be started",
        finish: async () => {
            throw new ToolError("No Bloom");
        },
        error: ToolError,
    },
])
    test(`nothing stays, and the book is unlocked, when ${name}`, async (t) => {
        const { folder, makeBook } = makeCollection(t);
        const original = makeBook("Dog", kBook);
        const before = filesOf(folder);
        const refreshed = [];
        const bloom = {
            lock: async ([book]) => ({
                result: [{ newBookFolder: book, isLocked: true }],
            }),
            finish,
            refresh: async ([book]) => {
                refreshed.push(book);
                return { exitCode: 0, lines: [] };
            },
        };
        await assert.rejects(turnBook(original, {}, bloom), (e) => {
            assert.ok(e instanceof error);
            assert.match(e.message, /^Nothing was made\./);
            return true;
        });
        assert.deepEqual(filesOf(folder), before);
        assert.deepEqual(refreshed, [original]);
    });

test("a kind of book that Bloom keeps in its size, such as a calendar, is not made", async (t) => {
    const { folder, makeBook } = makeCollection(t);
    const original = makeBook("Dog", kBook);
    const before = filesOf(folder);
    const finish = async ([book]) => {
        const file = path.join(
            book,
            fs.readdirSync(book).find((f) => f.endsWith(".htm")),
        );
        fs.writeFileSync(
            file,
            fs.readFileSync(file, "utf8").replaceAll("Landscape", "Portrait"),
        );
        return closedBloom.finish([book]);
    };
    await assert.rejects(
        turnBook(original, {}, { ...closedBloom, finish }),
        /^\w*:? ?Nothing was made\. Bloom does not make this kind of book/,
    );
    assert.deepEqual(filesOf(folder), before);
});

test("it tells when Bloom did not unlock the original", async (t) => {
    const { makeBook } = makeCollection(t);
    const original = makeBook("Dog", kBook);
    const made = await turnBook(
        original,
        {},
        {
            lock: async ([book]) => ({
                result: [{ newBookFolder: book, isLocked: true }],
            }),
            finish: closedBloom.finish,
            refresh: async () => ({ exitCode: 2, lines: ["Not known"] }),
            select: closedBloom.select,
        },
    );
    assert.equal(made.notUnlocked, "Not known");
});

test("Bloom selects the new book, which stays when Bloom cannot", async (t) => {
    const { makeBook } = makeCollection(t);
    const original = makeBook("Dog", kBook);
    const selected = [];
    const select = async ([book]) => {
        selected.push(book);
        return { result: { isSelected: true } };
    };
    const made = await turnBook(original, {}, { ...closedBloom, select });
    assert.equal(made.isSelected, true);
    assert.deepEqual(selected, [made.folder]);

    const second = await turnBook(
        original,
        { name: "Dog 2" },
        {
            ...closedBloom,
            select: async () => {
                throw new ToolError("Bloom does not answer");
            },
        },
    );
    assert.equal(second.isSelected, false);
    assert.ok(fs.existsSync(second.folder));
});

test("it refuses before it asks anything of Bloom", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const book = makeBook("Dog", kBook);
    const before = filesOf(folder);
    for (const [args, message] of [
        [[book, "--to", "portrait"], /in portrait already/],
        [[book, "--to", "wide"], /landscape or portrait/],
        [[folder], /not a book in a collection/],
        [[path.join(folder, "Cat")], /nothing at/],
    ]) {
        const { code, err } = runCli(import.meta.url, "./turn-book.mjs", args);
        assert.equal(code, 1);
        assert.match(err, message);
    }
    fs.writeFileSync(path.join(folder, "TeamCollectionLink.txt"), "x");
    const { code, err } = runCli(import.meta.url, "./turn-book.mjs", [book]);
    assert.equal(code, 2);
    assert.match(err, /Team Collection/);
    fs.rmSync(path.join(folder, "TeamCollectionLink.txt"));
    assert.deepEqual(filesOf(folder), before);
});
