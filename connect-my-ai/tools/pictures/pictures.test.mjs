// Run with: node --test connect-my-ai/tools/pictures/pictures.test.mjs
// These tests open Microsoft Edge or Google Chrome without a window.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pictureSize } from "../lib/pictures.mjs";
import {
    checkUsage,
    coverPage,
    fakePng,
    group,
    kCredit,
    makeCollection,
    page,
    picture,
    runCli,
    textBox,
} from "../lib/testing.mjs";
import { take } from "../snapshot/snapshot.mjs";

const run = (tool, ...args) => runCli(import.meta.url, `./${tool}.mjs`, args);

// A page of 400 by 300 pixels, on which the text is 40 pixels from the edges.
const kStyle = (more = "") =>
    `<style>body{margin:0}.bloom-page{position:relative;width:400px;height:300px;background:white}.pageLabel,.bloom-editable{display:none}.bloom-visibility-code-on{display:block}.marginBox{position:absolute;inset:40px;overflow:hidden}p{margin:0;font:20px/24px Arial}${more}</style>`;
const kTwoPages = [
    page(1, group(textBox("en", "The cat sat."))),
    page(
        2,
        group(
            textBox("en", "The end."),
            textBox("fr", "Fin.", { isShown: false }),
        ),
    ),
];

/** The same book in two collections, with another style in the second. */
function makePair(t, { before = {}, after = {} }) {
    const make = (book) => {
        const { root, folder, makeBook } = makeCollection(t);
        makeBook("Cat", { pages: kTwoPages, head: kStyle(), ...book });
        return { root, folder };
    };
    return { old: make(before), now: make(after) };
}

for (const tool of [
    "page-pictures",
    "check-fit",
    "list-pictures",
    "check-credits",
])
    test(`${tool}: usage`, () => checkUsage(import.meta.url, `./${tool}.mjs`));

// ---- check-fit ----

const faultsOf = ({ books }) =>
    books.flatMap((b) =>
        b.pages.flatMap((p) => p.faults.map((f) => `${p.name}: ${f.kind}`)),
    );

for (const { name, style = "", pages = kTwoPages, expected } of [
    { name: "text that fits", expected: [] },
    {
        name: "a line hidden by an element far above it",
        style: ".marginBox{height:12px}",
        expected: ["page 1: cut off", "page 2: cut off"],
    },
    {
        name: "text beyond the page, with nothing that hides it",
        style: ".marginBox{overflow:visible;left:380px}",
        expected: ["page 1: cut off", "page 2: cut off"],
    },
    {
        name: "text at the edge of the paper",
        style: ".marginBox{inset:0 40px 40px 2px}",
        expected: ["page 1: near the edge", "page 2: near the edge"],
    },
    {
        name: "text that is larger than its pane",
        style: ".split-pane-component-inner{height:10px}",
        pages: [
            page(
                1,
                `<div class="split-pane-component-inner">${group(textBox("en", "The cat sat."))}</div>`,
            ),
        ],
        expected: ["page 1: runs over"],
    },
])
    test(`check-fit: ${name}`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        makeBook("Cat", { pages, head: kStyle(style) });
        const { code, json } = run("check-fit", folder, "--json");
        assert.deepEqual(faultsOf(json()), expected);
        assert.equal(code, expected.length ? 3 : 0);
    });

test("check-fit --before leaves out what was so already, and reads a snapshot", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const atEdge = "#page-1 .marginBox{left:0}";
    makeBook("Cat", { pages: kTwoPages, head: kStyle(atEdge) });
    take(folder, "before the change");
    makeBook("Cat", {
        pages: kTwoPages,
        head: kStyle(`${atEdge}#page-2 .marginBox{left:0}`),
    });
    const { code, json } = run(
        "check-fit",
        folder,
        "--before",
        `${folder}@1`,
        "--json",
    );
    assert.equal(code, 3);
    assert.deepEqual(faultsOf(json()), ["page 2: near the edge"]);
});

test("check-fit names a font that is not on the computer", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", {
        pages: kTwoPages,
        head: kStyle('p{font-family:"No Such Font",Arial}'),
    });
    assert.match(run("check-fit", folder).out, /MISSING FONTS: No Such Font/);
});

// ---- page-pictures ----

const sizeOf = (file) => pictureSize(fs.readFileSync(file));

test("a picture holds the whole page", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: [coverPage(), ...kTwoPages], head: kStyle() });
    const [{ files }] = run(
        "page-pictures",
        path.join(folder, "Cat"),
        "--pages",
        "cover,2",
        "--out",
        path.join(root, "out"),
        "--json",
    ).json();
    assert.deepEqual(
        files.map((f) => path.basename(f)),
        ["Cat front cover.png", "Cat page 2.png"],
    );
    assert.deepEqual(sizeOf(files[1]), { width: 400, height: 300 });
});

test("--show turns a language on in the picture, and leaves the book alone", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    const book = makeBook("Cat", { pages: kTwoPages, head: kStyle() });
    const before = fs.readFileSync(path.join(book, "Cat.htm"), "utf8");
    const picture = (out, ...options) => {
        const [{ files }] = run(
            "page-pictures",
            path.join(folder, "Cat"),
            "--pages",
            "2",
            "--out",
            path.join(root, out),
            "--json",
            ...options,
        ).json();
        return fs.readFileSync(files[0]);
    };
    assert.equal(
        picture("a").equals(picture("b")),
        true,
        "the same page gives the same picture",
    );
    assert.equal(picture("a").equals(picture("c", "--show", "fr")), false);
    assert.equal(fs.readFileSync(path.join(book, "Cat.htm"), "utf8"), before);
    assert.deepEqual(fs.readdirSync(book).sort(), ["Cat.htm", "meta.json"]);
});

test("--before shows only the pages that look different", (t) => {
    const { old, now } = makePair(t, {
        after: { head: kStyle("#page-2 p{color:red}") },
    });
    const [{ files }] = run(
        "page-pictures",
        now.folder,
        "--before",
        old.folder,
        "--out",
        path.join(now.root, "out"),
        "--json",
    ).json();
    assert.deepEqual(
        files.map((f) => path.basename(f)),
        ["Cat page 2 before and after.png"],
    );
    assert.ok(sizeOf(files[0]).width > 800);
});

test("a page that is not there is refused, with the pages that are", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: kTwoPages, head: kStyle() });
    const { code, err } = run(
        "page-pictures",
        folder,
        "--pages",
        "7",
        "--out",
        path.join(root, "out"),
    );
    assert.equal(code, 1);
    assert.match(err, /no page 7\. The pages are: 1, 2/);
});

// ---- credits ----

const pictureBook = (name, bytes) => ({
    pages: [page(1, picture(name))],
    files: { [name]: bytes },
});

test("list-pictures tells the credit in the file from the one on the page", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("With", pictureBook("cat ŋ.png", fakePng(600, 400, kCredit)));
    makeBook("Without", pictureBook("cat.png", fakePng(600, 400)));
    const { out } = run("list-pictures", folder, "--estimate");
    assert.match(
        out,
        /cat ŋ\.png: 600x400.*credit: Ana & Bo, © Ana, cc-by \(the page says Ana,/,
    );
    assert.match(
        out,
        /cat\.png.*NOT IN THE FILE, only on the page \(Ana, © Ana, cc-by\)/,
    );
});

for (const { name, credit, code, message } of [
    {
        name: "kept",
        credit: kCredit,
        code: 0,
        message: /1 have other files than before, and all of these kept/,
    },
    {
        name: "gone",
        credit: undefined,
        code: 3,
        message: /Cat, page 1: cat-bw\.png: the credit is gone \(Ana & Bo/,
    },
    {
        name: "changed",
        credit: { ...kCredit, artist: "Bo" },
        code: 3,
        message: /the artist changed/,
    },
])
    test(`check-credits: a picture under a new name, with its credit ${name}`, (t) => {
        const { old, now } = makePair(t, {
            before: pictureBook("cat.png", fakePng(600, 400, kCredit)),
            after: pictureBook("cat-bw.png", fakePng(601, 400, credit)),
        });
        const result = run("check-credits", old.folder, now.folder);
        assert.match(result.out, message);
        assert.equal(result.code, code);
    });
