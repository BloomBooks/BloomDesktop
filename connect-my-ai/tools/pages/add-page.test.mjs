import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { all, attr, has, parseBook } from "../lib/books.mjs";
import {
    bookHtml,
    coverPage,
    group,
    makeCollection,
    page,
    textBox,
} from "../lib/testing.mjs";
import { addPage } from "./add-page.mjs";

const kStyles =
    '<style type="text/css" title="userModifiedStyles">\n/*<![CDATA[*/\n.normal-style { font-size: 14pt !important; }\n/*]]>*/</style>';

/** Bloom's "browser" folder with one template book that has a game for each orientation. */
function makeBrowser(root) {
    const game = (id, orientation) =>
        `<div class="bloom-page numberedPage" id="${id}" data-page="extra" data-page-number="2" data-feature="game" data-tool-id="game" data-pagelineage="old" data-initial-page-orientation="${orientation}" data-correct-sound="yes.webm"><div class="pageLabel" lang="en">
            Order  Words</div><div class="pageDescription" lang="en">Sort them</div><div class="marginBox"><img id="i1" src="smile%20big.gif"></img><div class="bloom-editable Header-style" lang="en"><p>Hi</p></div></div></div>`;
    const browser = path.join(root, "browser");
    const folder = path.join(browser, "templates/template books/Games");
    fs.mkdirSync(folder, { recursive: true });
    fs.mkdirSync(path.join(browser, "sounds"));
    fs.writeFileSync(path.join(browser, "sounds/yes.webm"), "sound");
    fs.writeFileSync(path.join(folder, "smile big.gif"), "gif");
    fs.writeFileSync(path.join(folder, "Games.css"), "css");
    fs.writeFileSync(
        path.join(folder, "Games.html"),
        bookHtml({
            pages: [game("wide", "landscape"), game("tall", "portrait")],
            head: '<link rel="stylesheet" href="basePage.css"></link><link rel="stylesheet" href="Games.css"></link><style title="userModifiedStyles">.Header-style { font-size: 16pt !important; } .Other-style { color: red; }</style>',
        }),
    );
    return browser;
}

function setUp(t) {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Cat", {
        head: kStyles,
        pages: [
            coverPage(),
            page(1, group(textBox("en", "One"))),
            page(2, group(textBox("en", "Two"))),
            coverPage()
                .replace("bloom-frontMatter", "bloom-backMatter")
                .replace('"cover"', '"back"'),
        ],
    });
    const read = () => fs.readFileSync(path.join(book, "Cat.htm"), "utf8");
    return { book, read, browser: makeBrowser(root) };
}

test("the page gets a new id, the book's size, and all that it needs", (t) => {
    const { book, read, browser } = setUp(t);
    const done = addPage(book, "order words", {
        after: "1",
        write: true,
        browser,
    });
    const document = parseBook(read());
    const pages = all(document, (n) => has(n, "bloom-page"));
    assert.deepEqual(
        pages.map((p) => attr(p, "id")),
        ["cover", "page-1", done.ids[0], "page-2", "back"],
    );
    const added = pages[2];
    assert.match(done.ids[0], /^[\da-f-]{36}$/);
    assert.ok(has(added, "A5Portrait"));
    assert.equal(attr(added, "data-page"), "");
    assert.equal(attr(added, "data-page-number"), undefined);
    assert.equal(attr(added, "data-pagelineage"), "old;tall");
    assert.notEqual(
        attr(all(added, (n) => n.tagName === "img")[0], "id"),
        "i1",
    );
    const html = read();
    assert.ok(!html.includes("Sort them"));
    assert.ok(
        html.includes('href="Games.css"') &&
            !html.includes('href="basePage.css"'),
    );
    assert.match(
        html,
        /14pt !important; }\n\.Header-style { font-size: 16pt !important; }\n\/\*\]\]>/,
    );
    assert.ok(!html.includes(".Other-style"));
    for (const file of ["Games.css", "smile big.gif", "audio/yes.webm"])
        assert.ok(fs.existsSync(path.join(book, file)), file);
    assert.match(done.notes[0], /subscription feature "game"/);
});

test("a game that was drawn for a phone is fitted to the pages of the book", (t) => {
    const { book, read, browser } = setUp(t);
    const file = path.join(
        browser,
        "templates/template books/Games/Games.html",
    );
    const canvas =
        '<div class="bloom-canvas"><div class="bloom-canvas-element bloom-backgroundImage" style="width: 378px; height: 672px;"></div><div class="bloom-canvas-element" style="left: 100px; top: 0px; width: 90%; height: 10px; touch-action: none;"></div></div>';
    fs.writeFileSync(
        file,
        fs
            .readFileSync(file, "utf8")
            .replaceAll(
                'class="bloom-page',
                'class="bloom-interactive-page bloom-page',
            )
            .replaceAll(
                '<div class="marginBox">',
                `<div class="marginBox">${canvas}`,
            ),
    );
    addPage(book, "Order Words", { write: true, browser });
    // A5 is 559 by 794 pixels, so all grows by 794 / 672.
    assert.ok(
        read().includes(
            'style="left: 175px; top: 0px; width: 402px; height: 12px; touch-action: none;"',
        ),
    );
});

test("a game gets Bloom's usual colors, unless its template page has others", (t) => {
    const { book, read, browser } = setUp(t);
    const themesOfNewPage = () => {
        const { ids } = addPage(book, "Order Words", { write: true, browser });
        const added = all(parseBook(read()), (n) => attr(n, "id") === ids[0]);
        return attr(added[0], "class").match(/game-theme-\S+/g);
    };
    assert.deepEqual(themesOfNewPage(), ["game-theme-blue-on-white"]);

    const file = path.join(
        browser,
        "templates/template books/Games/Games.html",
    );
    fs.writeFileSync(
        file,
        fs
            .readFileSync(file, "utf8")
            .replaceAll(
                'class="bloom-page',
                'class="game-theme-coral-reef bloom-page',
            ),
    );
    assert.deepEqual(themesOfNewPage(), ["game-theme-coral-reef"]);
});

test("a second page of the kind repeats neither the stylesheet nor the styles, and goes to the end", (t) => {
    const { book, read, browser } = setUp(t);
    addPage(book, "Order Words", { write: true, browser });
    const { ids } = addPage(book, "Order Words", {
        count: 2,
        write: true,
        browser,
    });
    assert.equal(read().match(/Games\.css/g).length, 1);
    assert.equal(read().match(/\.Header-style/g).length, 1);
    const pages = all(parseBook(read()), (n) => has(n, "bloom-page")).map((p) =>
        attr(p, "id"),
    );
    assert.deepEqual(pages.slice(-3), [...ids, "back"]);
});

test("nothing is written without --write, and a wrong name or number says so", (t) => {
    const { book, read, browser } = setUp(t);
    const before = read();
    addPage(book, "Order Words", { browser });
    assert.equal(read(), before);
    assert.throws(
        () => addPage(book, "Chess", { browser }),
        /No template book has a page "Chess"/,
    );
    assert.throws(
        () => addPage(book, "Order Words", { after: "9", browser }),
        /has the number 9/,
    );
});
