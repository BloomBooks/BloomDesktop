// Run with: node --test assistant-skills/tools/pictures/pictures.test.mjs
// These tests open Microsoft Edge or Google Chrome without a window.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { all, applyEdits, attr, parseBook } from "../lib/books.mjs";
import { cropEdits, pictureSize, readCredit } from "../lib/pictures.mjs";
import {
    checkUsage,
    coverPage,
    fakeJpeg,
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
import { checkContrast, themeChecks } from "../lib/theme-contrast.mjs";
import { openBook, withBrowser } from "./browser.mjs";
import { noteAboutTails, photographBubbles } from "./bubble-pictures.mjs";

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
    "copy-credit",
    "text-sizes",
    "picture-colors",
    "check-theme",
    "old-game-places",
    "try-themes",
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
        name: "the title of a quiz, which Bloom puts at the edge, and a question there",
        style: ".marginBox{inset:0 40px 40px 2px}",
        pages: [
            page(
                1,
                group(textBox("en", "Check Your Understanding")).replace(
                    "bloom-translationGroup",
                    "bloom-translationGroup GameHeader-style",
                ),
            ),
            page(2, group(textBox("en", "Who sat?"))),
        ],
        expected: ["page 2: near the edge"],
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
    {
        name: "a page that is not divided, whose pane has no height of its own",
        style: ".split-pane-component-inner{height:0}",
        pages: [
            page(
                1,
                `<div class="split-pane-component-inner">${group(textBox("en", "The cat sat."))}</div>`,
            ),
        ],
        expected: [],
    },
    {
        name: "two texts on each other",
        style: ".bloom-translationGroup{position:absolute;top:0}",
        pages: [
            page(
                1,
                group(textBox("en", "The cat sat.")) +
                    group(textBox("en", "It ran.")),
            ),
        ],
        expected: ["page 1: overlaps"],
    },
])
    test(`check-fit: ${name}`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        makeBook("Cat", { pages, head: kStyle(style) });
        const { code, json } = run("check-fit", folder, "--json");
        assert.deepEqual(faultsOf(json()), expected);
        assert.equal(code, expected.length ? 3 : 0);
    });

const kCreditsPage = (isbn) =>
    `<div class="bloom-page bloom-frontMatter A5Portrait" id="credits" data-xmatter-page="credits"><div class="marginBox"><div style="position:absolute"><span class="bloom-doNotPublishIfParentOtherwiseEmpty">ISBN</span><p>${isbn}</p></div><div>Thanks to all.</div></div></div>`;
for (const { name, isbn, expected } of [
    {
        name: "with something beside it is a text like others",
        isbn: "123",
        expected: ["credits: overlaps"],
    },
    {
        name: "with nothing beside it is hidden, as Bloom does",
        isbn: "",
        expected: [],
    },
])
    test(`check-fit --matter: the label ISBN ${name}`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        makeBook("Cat", { pages: [kCreditsPage(isbn)], head: kStyle() });
        const { json } = run("check-fit", folder, "--matter", "--json");
        assert.deepEqual(faultsOf(json()), expected);
    });

test("check-fit: a margin for a printer does not count on a page for a screen", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const pages = kTwoPages.map((p) =>
        p.replace("A5Portrait", "Device16x9Portrait"),
    );
    const near = (left) =>
        makeBook("Cat", {
            pages,
            head: kStyle(`.marginBox{left:${left}px}`),
        });
    near(8); // 2 mm
    assert.deepEqual(faultsOf(run("check-fit", folder, "--json").json()), []);
    const strict = run("check-fit", folder, "--edge", "3", "--json").json();
    assert.equal(faultsOf(strict).length, 2);
    near(0);
    assert.equal(faultsOf(run("check-fit", folder, "--json").json()).length, 2);
});

test("check-fit --hide leaves a language out", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: kTwoPages, head: kStyle() });
    const options = ["--show", "fr", "--hide", "en", "--json"];
    const { books } = run("check-fit", folder, ...options).json();
    assert.deepEqual(
        books[0].pages.flatMap((p) => p.boxes.map((b) => b.lang)),
        ["fr"],
    );
});

// Pages with a picture 60 pixels high, and a text below it at some distance.
const kSquare =
    '<img src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2260%22 height=%2260%22/%3E" style="display:block" class="pic"/>';
const pagesWithPicture = [1, 2, 3].map((n) =>
    page(n, kSquare + group(textBox("en", "The cat sat."))),
);
const gapStyle = (gaps, more = "") =>
    kStyle(
        gaps
            .map(
                (g, i) =>
                    `#page-${i + 1} .bloom-translationGroup{margin-top:${g}px}`,
            )
            .join("") + more,
    );
for (const { name, before = [60, 60, 60], after, more, expected } of [
    {
        name: "every text half as far away, and not crowded",
        after: [30, 30, 30],
        expected: [],
    },
    {
        name: "one text that lost much more than the others",
        after: [40, 10, 40],
        expected: ["page 2: much closer"],
    },
    {
        name: "every text crowded",
        after: [5, 5, 5],
        expected: [
            "page 1: much closer",
            "page 2: much closer",
            "page 3: much closer",
        ],
    },
    {
        name: "a picture of a third of its height",
        after: [60, 60, 60],
        more: "#page-3 .pic{height:20px;width:20px}",
        expected: ["page 3: picture smaller"],
    },
])
    test(`check-fit --before: ${name}`, (t) => {
        const { old, now } = makePair(t, {
            before: { pages: pagesWithPicture, head: gapStyle(before) },
            after: { pages: pagesWithPicture, head: gapStyle(after, more) },
        });
        const options = ["--before", old.folder];
        const { json } = run("check-fit", now.folder, ...options, "--json");
        assert.deepEqual(faultsOf(json()), expected);
        const { out } = run("check-fit", now.folder, ...options);
        assert.match(
            out,
            /Cat: usually [\d.]+ mm, the smallest .*; before: usually/,
        );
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

test("check-fit --before pairs two copies of one picture by size and not by order", (t) => {
    const withHeights = (...heights) => ({
        pages: [
            page(
                1,
                heights
                    .map((h) =>
                        kSquare.replace(
                            "block",
                            `block;height:${h}px;width:${h}px`,
                        ),
                    )
                    .join(""),
            ),
        ],
    });
    for (const [after, expected] of [
        [[30, 90], []],
        [[30, 40], ["page 1: picture smaller"]],
    ]) {
        const { old, now } = makePair(t, {
            before: withHeights(90, 30),
            after: withHeights(...after),
        });
        const { json } = run(
            "check-fit",
            now.folder,
            "--before",
            old.folder,
            "--json",
        );
        assert.deepEqual(faultsOf(json()), expected);
    }
});

test("a book in a snapshot shows the languages of its collection", (t) => {
    const { folder, makeBook } = makeCollection(t, {
        settings: "<Language2Iso639Code>fr</Language2Iso639Code>",
    });
    const book = (more) =>
        makeBook("Cat", {
            pages: [
                page(
                    1,
                    `<div class="bloom-translationGroup" data-default-languages="N1">${textBox("fr", "Un chat très long. ".repeat(60), { isShown: false })}</div>`,
                ),
            ],
            head: kStyle(more),
        });
    book("");
    take(folder, "before the change");
    book("/* no difference to see */");
    // The text is too long before and after, so nothing is new.
    const { code, json } = run(
        "check-fit",
        folder,
        "--before",
        `${folder}@1`,
        "--json",
    );
    assert.deepEqual(faultsOf(json()), []);
    assert.equal(code, 0);
    assert.equal(run("check-fit", folder).code, 3);
    const byItsFile = path.join(folder, "Cats.bloomCollection@1");
    assert.equal(run("check-fit", folder, "--before", byItsFile).code, 0);
});

// Four texts, of which the first two lie on each other, and the last two do when `second` is 0.
const twoPairs = (first, second) =>
    kStyle(
        `.bloom-translationGroup{position:absolute}${[
            0,
            first,
            100,
            100 + second,
        ]
            .map(
                (top, i) =>
                    `.bloom-translationGroup:nth-child(${i + 1}){top:${top}px}`,
            )
            .join("")}`,
    );
const kFourTexts = [
    page(
        1,
        ["The cat sat.", "It ran.", "A dog came.", "It barked."]
            .map((words) => group(textBox("en", words)))
            .join(""),
    ),
];
for (const { name, before, after, expected } of [
    {
        name: "two more texts on each other, on a page that had two already",
        before: [0, 30],
        after: [0, 0],
        expected: ["A,It: it was not so before"],
    },
    {
        name: "one pair of texts apart, and another on each other",
        before: [0, 30],
        after: [30, 0],
        expected: ["A,It: it was not so before"],
    },
    {
        name: "the same two texts on each other",
        before: [0, 30],
        after: [0, 30],
        expected: [],
    },
])
    test(`check-fit --before: ${name}`, (t) => {
        const { old, now } = makePair(t, {
            before: { pages: kFourTexts, head: twoPairs(...before) },
            after: { pages: kFourTexts, head: twoPairs(...after) },
        });
        const { json } = run(
            "check-fit",
            now.folder,
            "--before",
            old.folder,
            "--json",
        );
        const found = json().books[0].pages[0].faults.map(
            (f) =>
                `${[...f.text.matchAll(/“(.*?)”/g)].map((m) => m[1])}: ${f.was}`,
        );
        assert.deepEqual(found, expected);
    });

test("check-fit --before: two more texts on each other, on a page that got another text", (t) => {
    const more = kFourTexts.map((p) =>
        p.replace(/<\/div><\/div>$/, `${group(textBox("en", "End."))}$&`),
    );
    const { old, now } = makePair(t, {
        before: { pages: kFourTexts, head: twoPairs(0, 30) },
        after: {
            pages: more,
            head: twoPairs(0, 0).replace(
                "</style>",
                ".bloom-translationGroup:nth-child(5){top:180px}</style>",
            ),
        },
    });
    const options = ["--before", old.folder, "--json"];
    const found = faultsOf(run("check-fit", now.folder, ...options).json());
    assert.deepEqual(found, ["page 1: overlaps", "page 1: words appeared"]);
});

test("check-fit --before: a text that is cut off now, beside one that was already", (t) => {
    const pages = [
        page(
            1,
            group(textBox("en", "One two three four.")) +
                group(textBox("en", "The cat sat.")),
        ),
    ];
    const cut = (...numbers) =>
        kStyle(
            numbers
                .map(
                    (n) =>
                        `.bloom-translationGroup:nth-child(${n}){height:12px;overflow:hidden}`,
                )
                .join(""),
        );
    const { old, now } = makePair(t, {
        before: { pages, head: cut(1) },
        after: { pages, head: cut(1, 2) },
    });
    const options = ["--before", old.folder, "--json"];
    const { json } = run("check-fit", now.folder, ...options);
    const { faults } = json().books[0].pages[0];
    assert.deepEqual(
        faults.map((f) => f.kind),
        ["cut off"],
    );
    assert.match(faults[0].text, /The cat sat/);
});

// Things on a page, each with a place of its own, so that their order in the file changes nothing on the page.
const kPlaces = {
    one: "top:0;height:12px;overflow:hidden", // which cuts off its text
    two: "top:60px",
    three: "top:70px", // on "two"
    four: "top:150px",
    big: "top:0;left:200px;width:60px",
    small: "top:140px;left:200px;width:20px",
};
const placed = (more = {}) =>
    kStyle(
        Object.entries({ ...kPlaces, ...more })
            .map(([name, css]) => `.${name}{position:absolute;${css}}`)
            .join("") + ".marginBox{overflow:visible}img{width:100%}",
    );
const thing = (name, inside) => `<div class="${name}">${inside}</div>`;
const words = (name, text) => thing(name, group(textBox("en", text)));
const kThings = {
    one: words("one", "The cat sat."),
    two: words("two", "It ran."),
    three: words("three", "A dog."),
    four: words("four", "The end."),
    big: thing("big", '<img src="cat.svg"/>'),
    small: thing("small", '<img src="dog.svg"/>'),
};
const kSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"></svg>';
const kPictureFiles = { "cat.svg": kSvg, "dog.svg": kSvg };
const kAll = Object.keys(kThings);
for (const { name, order = kAll, changed = {}, style, expected } of [
    {
        name: "everything in another order in the file",
        order: [...kAll].reverse(),
        expected: [],
    },
    {
        name: "another order, and other words in the text that was cut off",
        order: [...kAll].reverse(),
        changed: { one: words("one", "The dog sat.") },
        expected: [],
    },
    {
        name: "another order, and one text that is cut off now",
        order: [...kAll].reverse(),
        style: { four: "top:150px;height:12px;overflow:hidden" },
        expected: ["cut off: The end."],
    },
    {
        name: "a new text that is cut off, before one that was and has other words",
        order: ["extra", ...kAll],
        changed: {
            one: words("one", "The dog sat."),
            extra: words("extra", "Look over here."),
        },
        style: { extra: "top:110px;height:12px;overflow:hidden" },
        expected: ["cut off: Look over here.", "words appeared: "],
    },
    {
        name: "all words translated",
        changed: {
            one: words("one", "Le chat dort."),
            two: words("two", "Il court."),
        },
        expected: [],
    },
])
    test(`check-fit --before: ${name}`, (t) => {
        const make = (names, things) => [
            page(1, names.map((n) => things[n]).join("")),
        ];
        const { old, now } = makePair(t, {
            before: {
                pages: make(kAll, kThings),
                head: placed(),
                files: kPictureFiles,
            },
            after: {
                pages: make(order, { ...kThings, ...changed }),
                head: placed(style),
                files: kPictureFiles,
            },
        });
        const { json } = run(
            "check-fit",
            now.folder,
            "--before",
            old.folder,
            "--json",
        );
        const { faults, before, pictures } = json().books[0].pages[0];
        assert.equal(pictures.length, 2);
        assert.ok(before.some((b) => b.cutOff.length));
        assert.deepEqual(
            faults.map(
                (f) => `${f.kind}: ${f.text.match(/“(.*)”/)?.[1] ?? ""}`,
            ),
            expected,
        );
    });

test("check-fit names a font that is not on the computer", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", {
        pages: kTwoPages,
        head: kStyle('p{font-family:"No Such Font",Arial}'),
    });
    assert.match(run("check-fit", folder).out, /MISSING FONTS: No Such Font/);
});

test("check-fit says so when a font has no name", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: kTwoPages, head: kStyle("p{font-family:''}") });
    const { out } = run("check-fit", folder);
    assert.match(out, /NO FONT NAME for text in en/);
    assert.doesNotMatch(out, /MISSING FONTS/);
});

// ---- text-sizes ----

test("text-sizes gives the size that a reader sees, and names the stylesheet that decides it", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const rules = (points) =>
        `<style title="userModifiedStyles">.normal-style{font-size:${points}pt !important}</style><link rel="stylesheet" href="customCollectionStyles.css"/>`;
    const css = ".normal-style{font-size:16pt !important}";
    const style = kStyle().replace("font:20px/24px Arial", "");
    makeBook("Cat", {
        pages: kTwoPages,
        head: style + rules(20),
        files: { "customCollectionStyles.css": css },
    });
    makeBook("Dog", { pages: kTwoPages, head: style + rules(20) });
    const [cat, dog] = run("text-sizes", folder, "--json").json();
    const [size] = cat.sizes;
    assert.equal(size.points, 16);
    assert.equal(size.ownSize, 20);
    assert.equal(size.overriddenBy, "customCollectionStyles.css");
    assert.deepEqual(size.pages, ["page 1", "page 2"]);
    assert.equal(dog.sizes[0].points, 20);
    assert.equal(dog.sizes[0].overriddenBy, null);
});

// ---- picture-colors ----

/** A picture that is half one color, a quarter another, and the rest white. */
const twoColors = (half, quarter) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="white"/><rect width="60" height="120" fill="${half}"/><rect x="60" width="60" height="60" fill="${quarter}"/></svg>`;

test("picture-colors gives the exact colors of the pictures, and in how many each one is", (t) => {
    const { makeBook } = makeCollection(t);
    const book = makeBook("Cat", {
        pages: [
            page(1, picture("one.svg")),
            page(2, picture("two.svg")),
            page(3, picture("game.svg")).replace(
                "<div ",
                '<div data-activity="drag-image-to-target" ',
            ),
        ],
        head: kStyle(),
        files: {
            "one.svg": twoColors("#aee0e9", "#6fb543"),
            "two.svg": twoColors("#aee0e9", "#ec642c"),
            "game.svg": twoColors("#744991", "#744991"),
        },
    });
    const { pictures, colors, plain } = run(
        "picture-colors",
        book,
        "--json",
    ).json();
    assert.equal(pictures, 2, "the picture on the game page does not count");
    assert.deepEqual(
        colors.map((c) => [c.color, c.pictures, c.isStrong]).sort(),
        [
            ["#6fb543", 1, true],
            ["#aee0e9", 2, false],
            ["#ec642c", 1, true],
        ],
    );
    assert.equal(colors[0].color, "#aee0e9", "the largest comes first");
    assert.ok(Math.abs(plain - 0.25) < 0.02, `plain is ${plain}`);
});

/** The colors that picture-colors finds in a book, as { color: how many pictures have it }. */
function colorsOf(t, { pages, files, style = "" }) {
    const { makeBook } = makeCollection(t);
    const book = makeBook("Cat", { pages, files, head: kStyle(style) });
    const { colors } = run("picture-colors", book, "--json").json();
    return Object.fromEntries(colors.map((c) => [c.color, c.pictures]));
}

// The left half of the picture is blue, and green is at the top of the right half.
for (const { name, img, expected } of [
    {
        name: "the left half",
        img: "width:200px;left:0",
        expected: { "#aee0e9": 1 },
    },
    {
        name: "the upper right quarter",
        img: "width:200px;left:-100px",
        expected: { "#6fb543": 1 },
    },
    {
        name: "the upper right quarter of a flipped picture",
        img: "width:200px;left:0;transform:scaleX(-1)",
        expected: { "#6fb543": 1 },
    },
    {
        name: "all, in a wide box that it does not fill",
        img: "width:100%;height:100%;object-fit:contain",
        expected: { "#aee0e9": 1, "#6fb543": 1 },
    },
])
    test(`picture-colors counts only the part of a cropped picture that shows: ${name}`, (t) => {
        const found = colorsOf(t, {
            pages: [
                page(
                    1,
                    `<div class="bloom-canvas"><div class="bloom-canvas-element"><div class="bloom-imageContainer"><img src="one.svg" style="${img}"></img></div></div></div>`,
                ),
            ],
            files: { "one.svg": twoColors("#aee0e9", "#6fb543") },
            style: ".bloom-canvas-element{position:absolute;width:100px;height:100px}.bloom-imageContainer{position:relative;overflow:hidden;width:100%;height:100%}img{position:absolute}",
        });
        assert.deepEqual(found, expected);
    });

test("picture-colors: the flower for a missing picture on the cover does not hide the pictures of the games", (t) => {
    const found = colorsOf(t, {
        pages: [
            coverPage().replace(
                '<div class="marginBox">',
                `<div class="marginBox">${picture("placeHolder.png")}`,
            ),
            page(1, picture("game.svg")).replace(
                "<div ",
                '<div data-activity="drag-image-to-target" ',
            ),
        ],
        files: {
            "placeHolder.png": fakePng(10, 10),
            "game.svg": twoColors("#744991", "#744991"),
        },
    });
    assert.deepEqual(found, { "#744991": 1 });
});

test("picture-colors: navy is a color, and what is nearly black or white is not", (t) => {
    const found = colorsOf(t, {
        pages: [page(1, picture("one.svg")), page(2, picture("two.svg"))],
        files: {
            "one.svg": twoColors("#000080", "#000010"),
            "two.svg": twoColors("#1c1008", "#fff8e8"),
        },
    });
    assert.deepEqual(found, { "#000080": 1 });
});

test("picture-colors says so when the pictures have no colors", (t) => {
    const { makeBook } = makeCollection(t);
    const book = makeBook("Cat", {
        pages: [page(1, picture("one.svg"))],
        head: kStyle(),
        files: { "one.svg": twoColors("black", "#808080") },
    });
    assert.match(run("picture-colors", book).out, /have no colors/);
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

test("a page that Bloom has not saved yet shows what Bloom will show", (t) => {
    const { makeBook } = makeCollection(t, {
        settings: "<Language2Iso639Code>fr</Language2Iso639Code>",
    });
    const sizesWith = (setting) => {
        const text = `<div class="bloom-translationGroup" data-default-languages="${setting}">${textBox("fr", "Fin.", { isShown: false })}</div>`;
        const book = makeBook(setting, {
            pages: [page(1, text)],
            head: kStyle(),
        });
        return run("text-sizes", book, "--json").out;
    };
    assert.match(sizesWith("N1"), /"fr"/);
    assert.doesNotMatch(sizesWith("auto"), /"fr"/);
});

test("a new customBookStyles2.css shows before Bloom has linked it, unless the theme does not use it", async (t) => {
    const colorWith = async (head) => {
        const { makeBook } = makeCollection(t);
        const book = makeBook("Cat", {
            pages: kTwoPages,
            head: head + kStyle(),
            files: {
                "customBookStyles2.css":
                    ".marginBox{background-color:rgb(1, 2, 3)}",
            },
        });
        return withBrowser(async (browser) => {
            const { tab } = await openBook(browser, book);
            return tab.run(
                () =>
                    getComputedStyle(document.querySelector(".marginBox"))
                        .backgroundColor,
            );
        });
    };
    assert.equal(
        await colorWith('<link rel="stylesheet" href="appearance.css">'),
        "rgb(1, 2, 3)",
    );
    assert.equal(await colorWith(""), "rgba(0, 0, 0, 0)");
});

test("the flower for a missing picture shows only where nothing else lies on the canvas", async (t) => {
    const { makeBook } = makeCollection(t);
    const item = (more, content) =>
        `<div class="bloom-canvas-element ${more}">${content}</div>`;
    const flower = item(
        "bloom-backgroundImage",
        '<div class="bloom-imageContainer"><img src="placeHolder.png" alt=""></div>',
    );
    const canvas = (content) => `<div class="bloom-canvas">${content}</div>`;
    const book = makeBook("Cat", {
        pages: [
            page(1, canvas(flower)),
            page(2, canvas(flower + item("", "Quiz"))),
        ],
        head: kStyle(),
    });
    const found = await withBrowser(async (browser) => {
        const { tab } = await openBook(browser, book);
        return tab.run(() =>
            [...document.querySelectorAll(".bloom-imageContainer")].map(
                (container) => getComputedStyle(container).visibility,
            ),
        );
    });
    assert.deepEqual(found, ["visible", "hidden"]);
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

test("two pages with the same printed number have a picture each", (t) => {
    const twice = (words) => [
        page(1, group(textBox("en", words))),
        page(1, group(textBox("en", `${words} Again.`)), {
            classes: "numberedPage customPage bloom-startPageNumbering",
        }).replace('id="page-1"', 'id="again"'),
    ];
    const { old, now } = makePair(t, {
        before: { pages: twice("The cat sat.") },
        after: { pages: twice("The dog sat.") },
    });
    const picturesOf = (out, ...options) => {
        const [{ files }] = run(
            "page-pictures",
            now.folder,
            "--out",
            path.join(now.root, out),
            "--json",
            ...options,
        ).json();
        const [one, two] = files.map((f) => fs.readFileSync(f));
        assert.equal(one.equals(two), false, files.join());
        return files.map((f) => path.basename(f));
    };
    assert.deepEqual(picturesOf("single", "--pages", "1"), [
        "Cat page 1.png",
        "Cat page 1 (2).png",
    ]);
    assert.deepEqual(picturesOf("pairs", "--before", old.folder), [
        "Cat page 1 before and after.png",
        "Cat page 1 before and after (2).png",
    ]);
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

test("a book that Bloom would not find, and a snapshot that is not there, are named without a stack trace", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: kTwoPages, head: kStyle() });
    const broken = makeBook("Dog", { pages: kTwoPages });
    fs.renameSync(path.join(broken, "Dog.htm"), path.join(broken, "a.htm"));
    fs.writeFileSync(path.join(broken, "b.htm"), "");
    for (const args of [
        ["list-pictures", folder, "--estimate"],
        ["page-pictures", folder, "--out", path.join(root, "out")],
        ["check-fit", folder],
    ]) {
        const { code, err } = run(...args);
        assert.equal(code, 1);
        assert.match(err, /^Bloom would find no book in .*Dog: it has 2 HTML/);
    }
    const cat = path.join(folder, "Cat");
    const { code, err } = run("check-fit", cat, "--before", `${folder}@9`);
    assert.equal(code, 1);
    assert.match(err, /^There are no snapshots of /);
});

// ---- page-pictures --bubbles ----

// Two joined bubbles on a canvas of 300 by 200 pixels that is 40 pixels from the corner of the page. Bloom has not
// drawn them yet.
const bubble = (words, place, data) =>
    `<div class="bloom-canvas-element" style="position:absolute;height:20px;${place}" data-bubble="${JSON.stringify({ version: "1.0", style: "speech", level: 2, ...data }).replaceAll('"', "`")}">${group(textBox("en", words))}</div>`;
const kJoinedBubbles =
    bubble("Hello", "left:30px;top:30px;width:60px", {
        order: 1,
        tails: [{ tipX: 100, tipY: 160, midpointX: 60, midpointY: 110 }],
    }) +
    bubble("Cat", "left:180px;top:30px;width:40px", {
        order: 2,
        tails: [
            {
                tipX: 60,
                tipY: 40,
                midpointX: 130,
                midpointY: 40,
                joiner: true,
            },
        ],
    });
const kCanvasStyle = kStyle(
    ".bloom-canvas{position:relative;width:300px;height:200px}",
);

/** A book with a canvas on each of its pages that holds these things. */
const canvasBook = (...insides) => ({
    pages: insides.map((inside, i) => page(i + 1, picture("cat.png", inside))),
    head: kCanvasStyle,
    files: { "cat.png": fakePng(300, 200) },
});

/** Draws the bubbles of a book's first page, and says of each point, given as [x, y] by name, what is drawn there: the
 * color inside a shape, "line", or "" for nothing. */
async function drawnAt(t, inside, points) {
    const book = makeCollection(t).makeBook("Cat", canvasBook(inside));
    return withBrowser(async (browser) => {
        const open = await openBook(browser, book);
        await photographBubbles(open, open.pages[0]);
        return open.tab.run((wanted) => {
            /* global document, DOMPoint */
            const shapes = [
                ...document.querySelectorAll(".comical-generated path"),
            ].reverse();
            const has = (shape, name) =>
                !["none", "transparent", null].includes(
                    shape.getAttribute(name),
                );
            const whatIsAt = ([x, y]) => {
                const point = new DOMPoint(x, y);
                for (const s of shapes) {
                    if (has(s, "fill") && s.isPointInFill(point))
                        return s.getAttribute("fill");
                    if (has(s, "stroke") && s.isPointInStroke(point))
                        return "line";
                }
                return "";
            };
            return Object.fromEntries(
                Object.entries(wanted).map(([k, p]) => [k, whatIsAt(p)]),
            );
        }, points);
    });
}

test("--bubbles gives each canvas under a grid, and asks about each tail but not about a joint", (t) => {
    const { root, makeBook } = makeCollection(t);
    const book = canvasBook("", kJoinedBubbles);
    // Another canvas on the second page.
    book.pages[1] = book.pages[1].replace(
        /<div class="bloom-canvas[ "]/,
        (start) => `<div class="bloom-canvas"></div>${start}`,
    );
    const [{ files, notes }] = run(
        "page-pictures",
        makeBook("Cat", book),
        "--bubbles",
        "1,2",
        "--out",
        path.join(root, "out"),
        "--json",
    ).json();
    assert.deepEqual(
        files.map((f) => path.basename(f)),
        [
            "Cat page 1 bubbles.png",
            "Cat page 2 bubbles.png",
            "Cat page 2 bubbles (2).png",
        ],
    );
    const aboutTails = notes.filter((n) => /tail/.test(n));
    assert.equal(aboutTails.length, 1, notes.join("\n"));
    assert.match(aboutTails[0], /"Hello" ends at 100, 160\./);
});

test("a hint tells how to judge the tails of the pages that have one", async (t) => {
    const book = makeCollection(t).makeBook(
        "Cat",
        canvasBook(kJoinedBubbles, ""),
    );
    await withBrowser(async (browser) => {
        const open = await openBook(browser, book);
        const [withTail, without] = open.pages;
        assert.deepEqual(await noteAboutTails(open, [without]), []);
        const notes = await noteAboutTails(open, [withTail, without]);
        assert.equal(notes.length, 1);
        assert.match(notes[0], /--bubbles 1\.$/);
    });
});

test("--bubbles draws bubbles that Bloom has not drawn, where their numbers say, under a grid with the same numbers", async (t) => {
    assert.deepEqual(
        await drawnAt(t, kJoinedBubbles, {
            balloon: [60, 40],
            balloonIsLargerThanText: [25, 40],
            middleOfTail: [60, 110],
            nearTheTip: [98.5, 157],
            besideTheTail: [80, 110],
            beyondTheTip: [105, 170],
            joint: [130, 40],
        }),
        {
            balloon: "white",
            balloonIsLargerThanText: "white",
            middleOfTail: "white",
            nearTheTip: "line",
            besideTheTail: "",
            beyondTheTip: "",
            joint: "white",
        },
    );
    const book = makeCollection(t).makeBook("Cat", canvasBook(kJoinedBubbles));
    await withBrowser(async (browser) => {
        const open = await openBook(browser, book);
        const [{ canvas, ends }] = await photographBubbles(open, open.pages[0]);
        assert.deepEqual(
            [canvas, ...ends].map((c) => c.label),
            ["page 1", 'end of the tail of "Hello"'],
        );
        // The grid of the last picture, which is the close one.
        const x = await open.tab.run(() => {
            const [number] = [
                ...document.querySelectorAll(".bubble-grid text"),
            ].filter(
                (e) => e.textContent === "100" && +e.getAttribute("y") < 120,
            );
            const box = number.getBoundingClientRect();
            const canvas = document.querySelector(".bloom-canvas");
            return (
                (box.left + box.right) / 2 - canvas.getBoundingClientRect().left
            );
        });
        assert.ok(Math.abs(x - 100) < 5, `100 stands at ${x}`);
    });
});

test("the hint about a tail names one page, when two pages have the same number", (t) => {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Cat", {
        ...canvasBook(),
        pages: [
            page(1, picture("cat.png", kJoinedBubbles)),
            page(1, group(textBox("en", "Hello"))).replace(
                / id="[^"]*"/,
                ' id="other"',
            ),
        ],
    });
    const picture1 = (...args) =>
        run("page-pictures", book, "--out", path.join(root, "out"), ...args);
    const [{ notes }] = picture1("--pages", "1", "--json").json();
    const [, wanted] = notes.join("\n").match(/--bubbles (\S+)\.$/m);
    assert.notEqual(wanted, "1");
    assert.equal(picture1("--bubbles", wanted).code, 0);
});

const kTail = { tipX: 100, tipY: 160, midpointX: 60, midpointY: 110 };
for (const { name, data, corner, border, nearTheTip = "" } of [
    {
        name: "nothing around words without a style, but their tail",
        data: { style: "none", tails: [kTail] },
        corner: "",
        border: "",
        nearTheTip: "line",
    },
    {
        name: "the background of words without a style, and no border",
        data: { style: "none", tails: [], backgroundColors: ["#e09494"] },
        corner: "#e09494",
        border: "",
    },
    {
        name: "no border around a transparent caption",
        data: {
            style: "caption",
            tails: [],
            backgroundColors: ["transparent"],
        },
        corner: "",
        border: "",
    },
    {
        name: "a caption with its border",
        data: { style: "caption", tails: [], backgroundColors: ["#ffffff"] },
        corner: "#ffffff",
        border: "line",
    },
])
    test(`--bubbles draws ${name}`, async (t) => {
        const inside = bubble("Hello", "left:30px;top:30px;width:60px", data);
        assert.deepEqual(
            await drawnAt(t, inside, {
                corner: [32, 32],
                // A border reaches beyond the box, and further than the space around words without a style.
                border: [60, data.style === "none" ? 26 : 29],
                nearTheTip: [98.5, 157],
            }),
            { corner, border, nearTheTip },
        );
    });

test("--bubbles carries a tail on past its tip, in the direction in which it points", async (t) => {
    const mouth = [120, 160];
    // From the middle of the box, at 60, 40, straight to the mouth, and then with a bend.
    const isAimedAtMouth = async (midpointX) => {
        const inside = bubble("Hello", "left:30px;top:30px;width:60px", {
            tails: [{ tipX: 100, tipY: 120, midpointX, midpointY: 80 }],
        });
        const book = makeCollection(t).makeBook("Cat", canvasBook(inside));
        return withBrowser(async (browser) => {
            const open = await openBook(browser, book);
            await photographBubbles(open, open.pages[0]);
            return open.tab.run(([x, y]) => {
                const line = document.querySelector(".bubble-aims path");
                line.removeAttribute("stroke-dasharray");
                return line.isPointInStroke(new DOMPoint(x, y));
            }, mouth);
        });
    };
    assert.equal(await isAimedAtMouth(80), true);
    assert.equal(await isAimedAtMouth(60), false);
});

test("--bubbles says that a tail ends outside the canvas", async (t) => {
    const inside = bubble("Hello", "left:30px;top:30px;width:60px", {
        tails: [{ ...kTail, tipX: 700 }],
    });
    const book = makeCollection(t).makeBook("Cat", canvasBook(inside));
    await withBrowser(async (browser) => {
        const open = await openBook(browser, book);
        const [{ ends }] = await photographBubbles(open, open.pages[0]);
        assert.equal(ends[0].isOutside, true);
        assert.match(ends[0].label, /outside the canvas/);
    });
});

for (const [name, value] of [
    ["--before", "."],
    ["--show", "fr"],
    ["--hide", "en"],
    ["--pages", "1"],
    ["--scale", "2"],
])
    test(`--bubbles refuses ${name}, which would do nothing or show other places than those that the numbers say`, (t) => {
        const { root, makeBook } = makeCollection(t);
        const { code, err } = run(
            "page-pictures",
            makeBook("Cat", canvasBook(kJoinedBubbles)),
            "--out",
            path.join(root, "out"),
            "--bubbles",
            "1",
            name,
            value,
        );
        assert.equal(code, 1);
        assert.match(err, new RegExp(`without ${name}`));
    });

test("--bubbles refuses a page without a canvas, and more than one book", (t) => {
    const { root, makeBook } = makeCollection(t);
    const errorOf = (books, pages) => {
        const { code, err } = run(
            "page-pictures",
            books,
            "--bubbles",
            pages,
            "--out",
            path.join(root, "out"),
        );
        assert.equal(code, 1);
        return err;
    };
    const book = makeBook("Cat", { pages: kTwoPages, head: kStyle() });
    assert.match(errorOf(book, "2"), /no \.bloom-canvas on page 2/);
    makeBook("Dog", canvasBook(kJoinedBubbles));
    assert.match(errorOf(path.dirname(book), "1"), /Name one book/);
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

test("list-pictures uses printed page numbers, and lists places without a picture", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const numbered = (n, content) =>
        page(n, content).replace(`id="page-${n}"`, `id="id-${n}"`);
    makeBook("Cat", {
        // The first page of the file is printed as 2.
        pages: [
            numbered(2, picture("cat.png")),
            numbered(3, picture("placeHolder.png")),
        ],
        files: { "cat.png": fakePng(600, 400) },
    });
    const { out } = run("list-pictures", folder, "--estimate");
    assert.match(out, / page 2: cat\.png/);
    assert.match(out, / page 3: NO PICTURE YET: 1 empty picture box\n/);
});

test("list-pictures gives each place of a repeated picture its own resolution", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const cat = picture("cat.svg.png");
    makeBook("Cat", {
        pages: [page(1, cat + cat)],
        head: kStyle(
            "img{display:block;height:20px;width:300px}.bloom-canvas:last-child img{width:75px}",
        ),
        files: { "cat.svg.png": fakePng(300, 20) },
    });
    const dotsPerInch = (...options) =>
        run("list-pictures", folder, "--json", ...options)
            .json()[0]
            .pictures.map((p) => p.dotsPerInch);
    assert.deepEqual(dotsPerInch(), [96, 384]);
    assert.deepEqual(dotsPerInch("--below", "150"), [96]);
});

test("list-pictures --below keeps the coarser pictures, and refuses what is not a number", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", pictureBook("cat.png", fakePng(600, 400)));
    const below = (n) =>
        run("list-pictures", folder, "--estimate", "--below", n);
    assert.match(below("1000").out, /^1 picture in 1 book/m);
    assert.match(below("10").out, /^0 pictures in 1 book/m);
    assert.match(below("a lot").err, /--below needs a number/);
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

// ---- copy-credit ----

for (const [from, to] of [
    [fakePng, fakePng],
    [fakeJpeg, fakeJpeg],
    [fakePng, fakeJpeg],
    [fakeJpeg, fakePng],
])
    test(`copy-credit: ${from.name} to ${to.name}`, (t) => {
        const { root } = makeCollection(t);
        const [original, made] = ["original", "made"].map((n) =>
            path.join(root, n),
        );
        fs.writeFileSync(original, from(30, 20, kCredit));
        fs.writeFileSync(made, to(10, 5));
        assert.equal(run("copy-credit", original, made).code, 0);
        const result = fs.readFileSync(made);
        assert.deepEqual(
            readCredit(result),
            readCredit(fs.readFileSync(original)),
        );
        assert.equal(readCredit(result).artist, "Ana & Bo");
        assert.deepEqual(pictureSize(result), { width: 10, height: 5 });
    });

test("copy-credit: an original without a credit changes nothing", (t) => {
    const { root } = makeCollection(t);
    const [original, made] = ["original", "made"].map((n) =>
        path.join(root, n),
    );
    fs.writeFileSync(original, fakePng(30, 20));
    fs.writeFileSync(made, fakePng(10, 5, kCredit));
    assert.match(run("copy-credit", original, made).out, /no credit/);
    assert.equal(readCredit(fs.readFileSync(made)).artist, "Ana & Bo");
});

/** A page as Bloom lays it out: a canvas of 400 by 300 with a main picture of 1000 by 500, and one that lies on it. */
const laidOut = (imgStyle = "") =>
    `<body><div class="bloom-canvas" data-imgsizebasedon="400,300"><div class="bloom-canvas-element bloom-backgroundImage" style="left: 0px; top: 50px; width: 400px; height: 200px"><div class="bloom-imageContainer"><img src="a.png" style="${imgStyle}"></img></div></div><div class="bloom-canvas-element" style="left: 10px; top: 20px; width: 100px; height: 50px"><div class="bloom-imageContainer"><img src="b.png"></img></div></div></div></body>`;
/** The style of each picture and of its frame after cropping the picture number `index`. */
function crop(html, index, part) {
    const img = (h) =>
        all(parseBook(h, true), (n) => n.tagName === "img")[index];
    const changed = applyEdits(
        html,
        cropEdits(img(html), { width: 1000, height: 500 }, part),
    );
    const after = img(changed);
    return {
        img: attr(after, "style"),
        frame: attr(after.parentNode.parentNode, "style"),
    };
}

test("cropping shows the part as large as its place allows", () => {
    assert.deepEqual(
        crop(laidOut(), 0, { left: 100, top: 50, width: 200, height: 300 }),
        {
            img: "width: 1000px; left: -100px; top: -50px",
            frame: "left: 100px; top: 0px; width: 200px; height: 300px",
        },
    );
    assert.deepEqual(
        crop(laidOut(), 1, { left: 500, top: 0, width: 500, height: 500 }),
        {
            img: "width: 100px; left: -50px; top: 0px",
            frame: "left: 35px; top: 20px; width: 50px; height: 50px",
        },
    );
});

test("filling the space crops both sides evenly, and the whole picture needs no crop", () => {
    assert.deepEqual(crop(laidOut(), 0, "fill"), {
        img: "width: 600px; left: -100px; top: 0px",
        frame: "left: 0px; top: 0px; width: 400px; height: 300px",
    });
    assert.deepEqual(
        crop(
            laidOut("width: 600px; left: -9px; transform: rotate(90deg)"),
            0,
            "all",
        ),
        {
            img: undefined,
            frame: "left: 0px; top: 50px; width: 400px; height: 200px",
        },
    );
});

test("a flipped picture shows the part that was asked for", () => {
    const { img } = crop(laidOut("transform: scale(-1, 1)"), 0, {
        left: 0,
        top: 0,
        width: 400,
        height: 300,
    });
    assert.equal(
        img,
        "width: 1000px; left: -600px; top: 0px; transform: scale(-1, 1)",
    );
});

test("the cover is cropped in the data div", () => {
    const html =
        '<body><div data-book="coverImage" src="a.png" data-canvas-element-style="left: 0px; top: 50px; width: 400px; height: 200px" data-canvas-imgsizebasedon="400,300">a.png</div></body>';
    const cover = all(parseBook(html, true), (n) => attr(n, "data-book"))[0];
    const changed = applyEdits(
        html,
        cropEdits(cover, { width: 1000, height: 500 }, "fill"),
    );
    assert.match(changed, / style="width: 600px; left: -100px; top: 0px"/);
    assert.match(
        changed,
        /data-canvas-element-style="left: 0px; top: 0px; width: 400px; height: 300px"/,
    );
});

test("a crop that cannot be right is refused", () => {
    assert.throws(
        () =>
            crop(laidOut(), 0, { left: 900, top: 0, width: 200, height: 200 }),
        /not inside/,
    );
    assert.throws(
        () =>
            crop(laidOut("transform: rotate(90deg)"), 0, {
                left: 0,
                top: 0,
                width: 9,
                height: 9,
            }),
        /turned/,
    );
    assert.throws(
        () =>
            crop(
                laidOut().replace(/data-imgsizebasedon="[^"]*"/, ""),
                0,
                "fill",
            ),
        /laid out/,
    );
});

test("copy-credit puts a given credit into pictures, and leaves those of a published collection alone", (t) => {
    const { root } = makeCollection(t);
    const file = (name, bytes) => {
        fs.writeFileSync(path.join(root, name), bytes);
        return path.join(root, name);
    };
    const made = [
        file("a.png", fakePng(20, 10, kCredit)),
        file("b.jpg", fakeJpeg(20, 10)),
    ];
    const official = file(
        "aor.png",
        fakePng(20, 10, {
            ...kCredit,
            artist: "<mwg-coll:CollectionURI>x</mwg-coll:CollectionURI>",
        }),
    );
    const args = [
        "--artist",
        "Bo & Co",
        "--copyright",
        "© 2024, Bo",
        "--license",
        "cc-by-nc",
    ];
    const run = runCli(import.meta.url, "copy-credit.mjs", [
        ...args,
        ...made,
        official,
    ]);
    assert.equal(run.code, 0, run.err);
    for (const f of made) {
        assert.deepEqual(readCredit(fs.readFileSync(f)), {
            artist: "Bo & Co",
            copyright: "© 2024, Bo",
            license: "http://creativecommons.org/licenses/by-nc/4.0/",
        });
        assert.deepEqual(pictureSize(fs.readFileSync(f)), {
            width: 20,
            height: 10,
        });
    }
    assert.equal(readCredit(fs.readFileSync(official)).copyright, "© Ana");
    const wrong = runCli(import.meta.url, "copy-credit.mjs", [
        "--license",
        "cc-mine",
        made[0],
    ]);
    assert.equal(wrong.code, 1);
});

// ---- check-theme ----

// What Bloom's gamesThemes.less gives every game page.
const kGameStyles = `.bloom-page[class*="game-theme-"]{${[
    ["primary-color", "black"],
    ["secondary-color", "white"],
    ["primary-bg-color", "primary-color"],
    ["text-color", "primary-color"],
    ["page-number-color", "text-color"],
    ["page-bg-color", "secondary-color"],
    ["button-text-color", "primary-color"],
    ["button-bg-color", "secondary-color"],
    ["button-correct-color", "secondary-color"],
    ["button-correct-bg-color", "primary-bg-color"],
    ["button-wrong-color", "white"],
    ["button-wrong-bg-color", "#707070"],
    ["button-outline-color", "button-text-color"],
    ["control-button-color", "secondary-color"],
    ["control-button-bg-color", "primary-bg-color"],
    ["draggable-color", "secondary-color"],
    ["draggable-bg-color", "primary-bg-color"],
    ["draggable-target-outline-color", "draggable-bg-color"],
    ["header-color", "secondary-color"],
    ["header-bg-color", "primary-bg-color"],
    ["checkbox-text-color", "text-color"],
    ["checkbox-outline-color", "checkbox-text-color"],
    ["selected-checkbox-color", "button-correct-color"],
    ["selected-checkbox-bg-color", "button-correct-bg-color"],
]
    .map(
        ([name, value]) =>
            `--game-${name}:${value.endsWith("-color") ? `var(--game-${value})` : value}`,
    )
    .join(";")}}`;

test("try-themes: one picture of the game in each theme, with the checks of each, and the book stays as it is", (t) => {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Game", {
        pages: [
            page(1, picture("cat.png")),
            page(2, group(textBox("en", "No picture here."))),
            page(3, "").replace(
                'class="bloom-page',
                'data-activity="multiple-choice" class="bloom-page game-theme-old',
            ),
        ],
        head: `${kStyle()}<style>${kGameStyles}</style>`,
        files: { "cat.png": fakePng(10, 10) },
    });
    const file = path.join(book, "Game.htm");
    const before = fs.readFileSync(file, "utf8");
    const out = path.join(root, "pictures");
    const themes = [
        "Dark:#00467a,#ffffff,#102030",
        "Faint:#9ec5e8,#ffffff,#102030",
    ];
    const { code, json } = run(
        "try-themes",
        book,
        "--page",
        "3",
        ...themes.flatMap((theme) => ["--theme", theme]),
        "--out",
        out,
        "--json",
    );
    assert.equal(code, 3, "one theme fails");
    const result = json();
    assert.equal(result.beside, "page 1");
    assert.deepEqual(
        result.themes.map((theme) => [theme.name, !theme.failures.length]),
        [
            ["Dark", true],
            ["Faint", false],
        ],
    );
    assert.ok(result.themes[1].changes.length);
    assert.equal(fs.readdirSync(out).length, 3, "the sheet and two choices");
    const sizes = result.themes.map((theme) =>
        pictureSize(fs.readFileSync(theme.choice)),
    );
    assert.deepEqual(sizes[0], sizes[1]);
    assert.equal(sizes[0].width, 300);
    assert.ok(pictureSize(fs.readFileSync(result.picture)).width < 1000);
    assert.equal(fs.readFileSync(file, "utf8"), before);

    // The lines for the person come only when every theme can be read.
    const print = (second) =>
        run(
            "try-themes",
            ...[book, "--page", "3", "--out", out],
            ...["--theme", themes[0], "--theme", second],
        ).out.replaceAll("\r", "");
    assert.doesNotMatch(print(themes[1]), /choose-->/);
    assert.match(
        print("Red [1]:#a01010,#ffffff,#201010"),
        /<!--choose-->\n- !\[Dark\]\(<[^\\>]+00467a[^\\>]+\.png>\)\n- !\[Red 1\]\(<[^\\>]+\.png>\)/,
    );

    const wrong = (...args) =>
        run("try-themes", book, "--out", out, ...args).err;
    assert.match(wrong("--page", "3", "--theme", themes[0]), /2 to 4 themes/);
    assert.match(
        wrong("--page", "3", "--theme", "Bad:red", "--theme", themes[0]),
        /is not a theme/,
    );
    assert.match(
        wrong("--page", "1", "--theme", themes[0], "--theme", themes[1]),
        /not a game page/,
    );
});

test("try-themes: shows the page that has the most of the book's colors, and not the nearest one", (t) => {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Game", {
        pages: [
            page(1, picture("sky.svg")),
            page(2, picture("robes.svg")),
            page(3, picture("sunset.svg")),
            page(4, "").replace(
                'class="bloom-page',
                'data-activity="multiple-choice" class="bloom-page game-theme-old',
            ),
        ],
        head: `${kStyle()}<style>${kGameStyles}</style>`,
        files: {
            "sky.svg": twoColors("#aee0e9", "#aee0e9"),
            "robes.svg": twoColors("#aee0e9", "#6fb543"),
            "sunset.svg": twoColors("black", "#eac34f"),
        },
    });
    const { json } = run(
        "try-themes",
        book,
        "--page",
        "4",
        "--theme",
        "A:#00467a,#ffffff,#102030",
        "--theme",
        "B:#004620,#ffffff,#102030",
        "--out",
        path.join(root, "pictures"),
        "--json",
    );
    assert.equal(json().beside, "page 2");
});

/** Runs check-theme on a book whose pages have these themes, each { name: "the lines of its rule" }. */
function checkThemes(t, themes, { isLinked = true, args = [] } = {}) {
    const { makeBook } = makeCollection(t);
    const rules = Object.entries(themes)
        .map(([name, lines]) => `.bloom-page.game-theme-${name}{${lines}}`)
        .join("\n");
    const book = makeBook("Game", {
        pages: Object.keys(themes).map((name, i) =>
            page(i + 1, "").replace(
                'class="bloom-page',
                `class="bloom-page game-theme-${name}`,
            ),
        ),
        head: `${kStyle()}<style>${kGameStyles}</style><link rel="stylesheet" href="not there.css"/><link rel="stylesheet" href="appearance.css"/>${isLinked ? '<link rel="stylesheet" href="customBookStyles2.css"/>' : ""}`,
        files: {
            "customBookStyles2.css": rules,
            "appearance.json": '{"cssThemeName":"default"}',
        },
    });
    const { code, out, json } = run("check-theme", book, ...args, "--json");
    return { code, out, themes: code === 1 ? [] : json().themes };
}
const failuresOf = (theme) => theme.failures.map((f) => f.check);

test("check-theme: a theme that passes, also when Bloom has not linked its stylesheet yet", (t) => {
    const good = {
        good: "--game-primary-color:#00467a;--game-secondary-color:white",
    };
    for (const isLinked of [true, false]) {
        const { code, themes } = checkThemes(t, good, { isLinked });
        assert.equal(code, 0);
        assert.deepEqual(themes[0].failures, []);
    }
});

test("check-theme: names both colors of a pale header, and one of the same hue that passes everything", (t) => {
    const lines =
        "--game-primary-color:#1d3b53;--game-secondary-color:#aee0e9;--game-header-bg-color:#6fb543;--game-header-color:white";
    const { code, themes } = checkThemes(t, { pale: lines });
    assert.equal(code, 3);
    assert.deepEqual(failuresOf(themes[0]), ["Header band", "Header text"]);
    const [band] = themes[0].failures;
    assert.deepEqual(band.color, {
        variable: "--game-header-bg-color",
        color: "#6fb543",
    });
    assert.equal(band.behind.color, "#aee0e9");
    assert.equal(band.contrast.toFixed(2), "1.75");
    assert.equal(band.needs, 3);
    const [change, ...others] = themes[0].changes;
    assert.deepEqual(others, []);
    assert.equal(change.variable, "--game-header-bg-color");
    const [red, green, blue] = [1, 3, 5].map((i) =>
        parseInt(change.color.slice(i, i + 2), 16),
    );
    assert.ok(
        green > red && red > blue,
        `${change.color} is not a green like #6fb543`,
    );
    const again = checkThemes(t, {
        pale: `${lines};${change.variable}:${change.color}`,
    });
    assert.equal(again.code, 0);
});

test("check-theme: checks the colors that follow another one, and mends them there", (t) => {
    const lines = "--game-primary-color:#9ec5e8;--game-secondary-color:white";
    const { themes } = checkThemes(t, { faint: lines });
    assert.ok(failuresOf(themes[0]).includes("Page number"));
    assert.equal(themes[0].changes.length, 1);
    const [{ variable, color }] = themes[0].changes;
    assert.equal(variable, "--game-primary-color");
    const again = checkThemes(t, { faint: `${lines};${variable}:${color}` });
    assert.equal(again.code, 0);
});

test("check-theme: finds buttons at the bottom that cannot be read, or not be seen on the page", (t) => {
    const theme = "--game-primary-color:#00467a;--game-secondary-color:white";
    for (const [lines, expected] of [
        ["--game-control-button-color:#00508a", "Control button text/icon"],
        [
            "--game-control-button-bg-color:#eeeeee;--game-control-button-color:black",
            "Control button",
        ],
    ]) {
        const { code, themes } = checkThemes(t, { bad: `${theme};${lines}` });
        assert.equal(code, 3);
        assert.deepEqual(failuresOf(themes[0]), [expected]);
    }
});

test("check-theme: a card must stand out from the page and the drawer, and its colors can be mixes", (t) => {
    const theme =
        "--game-primary-color:#00467a;--game-secondary-color:white;--game-drawer-button-color:white;--game-drawer-button-bg-color:black;--game-drawer-bg-color:white";
    const mixed = (part) =>
        `${theme};--game-card-bg-color:white;--game-card-outline-color:color-mix(in srgb, var(--game-draggable-bg-color) ${part}%, white)`;
    assert.equal(checkThemes(t, { good: mixed(90) }).code, 0);
    const { code, themes } = checkThemes(t, { pale: mixed(20) });
    assert.equal(code, 3);
    assert.deepEqual(failuresOf(themes[0]), ["Card", "Card in a drawer"]);
    const lines = themes[0].changes
        .map((c) => `${c.variable}:${c.color}`)
        .join(";");
    assert.equal(checkThemes(t, { mended: `${mixed(20)};${lines}` }).code, 0);
    const arrows = checkThemes(t, {
        arrows: `${mixed(90)};--game-drawer-button-color:#222222`,
    });
    assert.deepEqual(failuresOf(arrows.themes[0]), ["Drawer button arrow"]);
});

test("check-theme: names no change that would spoil another check", (t) => {
    // The header can only be told from this page, and its words from it, when both change.
    const { code, themes } = checkThemes(t, {
        stuck: "--game-secondary-color:#767676;--game-primary-color:black;--game-text-color:white;--game-checkbox-text-color:white;--game-page-number-color:white;--game-header-bg-color:#707070;--game-header-color:#777777",
    });
    assert.equal(code, 3);
    const mended = themes[0].changes.flatMap((c) => c.mends);
    const spoiled = mended.filter((m) => !failuresOf(themes[0]).includes(m));
    assert.deepEqual(spoiled, []);
    const lines = themes[0].changes
        .map((c) => `${c.variable}:${c.color}`)
        .join(";");
    const again = checkThemes(t, {
        stuck: `--game-secondary-color:#767676;--game-primary-color:black;--game-text-color:white;--game-checkbox-text-color:white;--game-page-number-color:white;--game-header-bg-color:#707070;--game-header-color:#777777;${lines}`,
    });
    assert.deepEqual(
        failuresOf(again.themes[0]),
        failuresOf(themes[0]).filter((f) => !mended.includes(f)),
    );
});

test("check-theme: --pages leaves out the themes of other pages, and a theme without a rule is a fault", (t) => {
    const themes = {
        good: "--game-primary-color:#00467a",
        faint: "--game-primary-color:#9ec5e8",
    };
    const first = checkThemes(t, themes, { args: ["--pages", "1"] });
    assert.equal(first.code, 0);
    assert.deepEqual(
        first.themes.map((theme) => theme.theme),
        ["good"],
    );
    const { makeBook } = makeCollection(t);
    const book = makeBook("Lost", {
        pages: [
            page(1, "").replace(
                'class="bloom-page',
                'class="bloom-page game-theme-lost',
            ),
        ],
        head: `${kStyle()}<style>${kGameStyles}</style>`,
    });
    const { code, out } = run("check-theme", book);
    assert.equal(code, 3);
    assert.match(out, /NO RULE/);
});

test("a button passes when its border or its fill differs enough from the page", () => {
    const button = themeChecks.find((c) => c.label === "Normal button");
    const passes = (fill, border) =>
        checkContrast(
            button,
            (v) =>
                ({ [button.fg]: fill, [button.border]: border })[v] ?? [
                    255, 255, 255, 1,
                ],
        ).passes;
    const [white, black] = [
        [255, 255, 255, 1],
        [0, 0, 0, 1],
    ];
    assert.equal(passes(white, black), true);
    assert.equal(passes(black, white), true);
    assert.equal(passes(white, white), false);
    // A color that hardly shows counts as what one sees of it.
    assert.equal(passes(white, [0, 0, 0, 0.05]), false);
});
