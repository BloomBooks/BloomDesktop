// Run with: node --test connect-my-ai/tools/lib/lib.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";
import {
    all,
    applyEdits,
    attr,
    layoutAgainEdit,
    parseBook,
    readBook,
    readBooks,
    readCollection,
} from "./books.mjs";
import { hasCredit, pageMillimeters, pictureSize, readCredit } from "./pictures.mjs";
import {
    bookHtml,
    fakeJpeg,
    fakePng,
    group,
    kCredit,
    makeCollection,
    page,
    split,
    textBox,
} from "./testing.mjs";
import { installedBlooms } from "./installed-bloom.mjs";
import { pathWithout, shareEdits } from "./panes.mjs";
import { styleSize, styleSizeEdit } from "./styles.mjs";
import { escapeHtml, unescapeXml } from "./command.mjs";
import { cssChecksum, themeOf } from "./theme.mjs";
import { sentenceAround, splitWords } from "./words.mjs";
import { makeXlsx } from "./xlsx.mjs";

const words = (text, options) => splitWords(text, options).map((w) => w.word);

test("a word keeps its accents, however they are typed, and the marks inside it", () => {
    assert.deepEqual(words("Ng\u00f2ma ngo\u0300ma"), ["ng\u00f2ma", "ng\u00f2ma"]);
    assert.deepEqual(words("don’t «katta-katta» 12 ŋa!"), ["don’t", "katta-katta", "ŋa"]);
    assert.deepEqual(words("na:na na.na", { marks: ":" }), ["na:na", "na", "na"]);
});

test("invisible joiners count in scripts that join letters, and not in others", () => {
    assert.deepEqual(words("\u200Cbook bo\u200Dok"), ["book", "book"]);
    assert.deepEqual(words("می\u200Cروم"), ["می\u200Cروم"]);
});

test("the sentence around a word ends where the sentence ends", () => {
    const text = "One ran. The cat sat! Then";
    const { at, form } = splitWords(text)[3];
    assert.equal(form, "cat");
    assert.deepEqual(sentenceAround(text, at, form.length), {
        before: "The ",
        word: "cat",
        after: " sat!",
    });
});

test("a byte-order mark does not move the head into the body or shift the positions", () => {
    const html = bookHtml({ pages: [page(1, group(textBox("en", "Hi")))] });
    assert.equal(html[0], "\uFEFF");
    const [head] = all(parseBook(html, true), (n) => n.tagName === "head");
    const at = head.sourceCodeLocation.endTag.startOffset;
    assert.equal(html.slice(at, at + 7), "</head>");
});

test("the branding of a collection comes from the subscription code", (t) => {
    const { folder } = makeCollection(t, {
        settings: "<SubscriptionCode>PNG-RISE-123456-1234</SubscriptionCode>",
    });
    assert.equal(readCollection(folder).branding, "PNG-RISE");
});

test("one paragraph is one text, also when recording marks divide a word", (t) => {
    const { makeBook } = makeCollection(t);
    const marked =
        '<p><span class="audio-sentence" id="s1">The c</span><b>at</b> sat.<br></br>It <span class="audio-sentence" id="s2">ran.</span></p>';
    const folder = makeBook("Cat", {
        pages: [page(1, group(textBox("en", marked), textBox("z", "")))],
        files: { "audio/s1.mp3": "x" },
    });
    const story = readBook({ folder }).texts.filter((x) => x.kind === "story");
    assert.equal(story.length, 1);
    assert.equal(story[0].text, "The cat sat.\nIt ran.");
    assert.equal(story[0].recording, "some");
});

test("a paragraph is recorded only when all of its text is", (t) => {
    const { makeBook } = makeCollection(t);
    const s1 = '<span class="audio-sentence" id="s1">The cat sat.</span>';
    const recordingOf = (paragraph) => {
        const pages = [page(1, group(textBox("en", `<p>${paragraph}</p>`)))];
        const folder = makeBook("Cat", { pages, files: { "audio/s1.mp3": "x" } });
        return readBook({ folder }).texts.find((x) => x.kind === "story").recording;
    };
    assert.equal(recordingOf(`${s1} `), "yes");
    assert.equal(recordingOf(`${s1} It ran.`), "some");
    assert.equal(recordingOf(`${s1.replace("s1", "s2")} It ran.`), "none yet");
});

test("page numbers follow what is printed, and else Bloom's way to count", (t) => {
    const { makeBook } = makeCollection(t);
    const numbered = (written, classes) =>
        page(1, "").replace(/id="page-1" data-page-number="1"/, written).replace("numberedPage", classes);
    const names = (...pages) => readBook({ folder: makeBook("Cat", { pages }) }).pages.map((p) => p.name);
    assert.deepEqual(names(numbered('data-page-number="2"', "numberedPage")), ["page 2"]);
    assert.deepEqual(
        names(
            numbered("", "countPageButDoNotShowNumber"),
            numbered("", "numberedPage"),
            numbered("", "numberedPage bloom-startPageNumbering"),
        ),
        ["page at position 1", "page 2", "page 1"],
    );
});

test("many books are read one at a time, and only what is made of each is kept", (t) => {
    const { folder, makeBook } = makeCollection(t);
    for (const name of ["Cat", "Dog", "Eel"]) makeBook(name, { pages: [page(1, "")] });
    const { books, problems } = readBooks([folder], (book) => {
        if (book.name === "Dog") throw new Error("It bites");
        return book.name;
    });
    assert.deepEqual(books, ["Cat", "Eel"]);
    assert.match(problems.join(), /Dog: It bites$/);
});

test("characters that XML writes in another way are read once, and not twice", () => {
    assert.equal(unescapeXml("&#65;&#x42; &lt;b&gt; &amp;lt; &nbsp;"), "AB <b> &lt; &nbsp;");
    assert.equal(unescapeXml(escapeHtml('"<&amp;>"')), '"<&amp;>"');
});

// ---- styles and dividers ----

const kRules =
    '.normal-style { font-size: 20pt !important; color: red; }\n.normal-style[lang="fr"] { font-family: Andika !important }\n';
const styled = (rules) =>
    bookHtml({
        pages: [page(1, "")],
        head: rules === undefined ? "" : `<style title="userModifiedStyles">/*<![CDATA[*/${rules}/*]]>*/</style>`,
    });
const resize = (html, sizes) => {
    const edit = styleSizeEdit(parseBook(html, true), html, sizes);
    return edit ? applyEdits(html, [edit]) : html;
};
for (const { name, rules, lang, others } of [
    { name: "a rule that has a size", rules: kRules },
    { name: "a rule that has none", rules: kRules, lang: "fr" },
    { name: "no rule for the language", rules: kRules, lang: "en" },
    { name: "no block at all", rules: undefined, lang: "en" },
])
    test(`a style gets another size: ${name}`, () => {
        const sizes = [{ style: "normal-style", lang, points: 24 }];
        const after = resize(styled(rules), sizes);
        assert.equal(styleSize(parseBook(after), "normal-style", lang), 24);
        assert.equal(resize(after, sizes), after, "the second time changes nothing");
        if (rules && lang) assert.equal(styleSize(parseBook(after), "normal-style"), 20);
        if (rules) assert.match(after, /color: red;[\s\S]*font-family: Andika !important[\s\S]*\/\*\]\]>\*\/<\/style>/);
    });

test("moving a divider changes its three numbers and nothing else", () => {
    const before = bookHtml({ pages: [page(1, split("one", split("two", "three", 30), 40))] });
    const move = (path, second) => {
        const node = all(parseBook(before, true), (n) => attr(n, "id") === "page-1")[0];
        return applyEdits(before, shareEdits(node, path, second, before));
    };
    assert.equal(move("", 55), before.replaceAll("40%", "55%"));
    assert.equal(move("B", 55), before.replaceAll("30%", "55%"));
    assert.throws(() => move("T", 55), /not divided/);
    assert.throws(() => move("BR", 55), /no pane/);
});

for (const { path: way, gone, expected } of [
    { path: "BB", gone: ["BT"], expected: "B" },
    { path: "BBT", gone: ["BT"], expected: "BT" },
    { path: "BB", gone: ["TT"], expected: "BB" },
])
    test(`without ${gone}, the pane ${way} is ${expected}`, () => {
        const areas = ["TT", "TB", "BT", ...(way === "BBT" ? ["BBT", "BBB"] : ["BB"])];
        assert.equal(pathWithout(way, gone, areas.map((p) => ({ path: p }))), expected);
    });

// ---- the theme that Bloom will give ----

const kKnownCss = ".marginBox { width: 90mm; }";
const kUnknownCss = ".marginBox { padding: 3mm; }";
const kOverlay = '<div class="bloom-textOverPicture"></div>';

/** A stand-in for the installed Bloom, so that the tests do not depend on this computer. */
function fakeBloom(t, root) {
    const write = (file, text) => {
        fs.mkdirSync(path.dirname(path.join(root, "Bloom", file)), { recursive: true });
        fs.writeFileSync(path.join(root, "Bloom", file), text);
    };
    write(
        "browser/appearanceMigrations/known/appearance.json",
        `// Matches customBookStyles.css with checksum 111, ${cssChecksum(kKnownCss)}\n{ "cssThemeName": "zero-margin-ebook", }`,
    );
    write(
        "browser/templates/xMatter/project-specific/Modern-XMatter/xmatter.json",
        '{ "legacyThemeCanBeUsed": false }',
    );
    const before = process.env.BLOOM_FOLDER;
    process.env.BLOOM_FOLDER = path.join(root, "Bloom");
    t.after(() => {
        if (before === undefined) delete process.env.BLOOM_FOLDER;
        else process.env.BLOOM_FOLDER = before;
    });
}

for (const {
    name,
    css,
    content = "",
    files = {},
    head,
    collection,
    expected,
    isForecast = true,
} of [
    {
        name: "a theme on file is no forecast",
        files: { "appearance.json": '{"cssThemeName":"x"}' },
        expected: "x",
        isForecast: false,
    },
    { name: "no stylesheet", expected: "default" },
    { name: "a harmless stylesheet", css: ".p { color: red; }", expected: "default" },
    { name: "an unknown stylesheet that sets margins", css: kUnknownCss, expected: "legacy-5-6" },
    {
        name: "the same, but made for the new themes",
        css: `/* compatibleWithAppearanceVersion: 6.0 */${kUnknownCss}`,
        expected: "default",
    },
    { name: "a stylesheet that Bloom knows", css: kKnownCss, expected: "zero-margin-ebook" },
    {
        name: "a known stylesheet below Bloom's usual comment",
        css: `/* Some books may need control over aspects of layout that cannot yet be adjusted\r\n more */\r\n${kKnownCss}\r\n`,
        expected: "zero-margin-ebook",
    },
    {
        name: "text over a picture, in spite of a known stylesheet",
        css: kKnownCss,
        content: kOverlay,
        expected: "legacy-5-6",
    },
    {
        name: "a pack that refuses the old look",
        css: kUnknownCss,
        collection: { xmatter: "Modern" },
        expected: "default",
    },
    {
        name: "a book that Bloom 6 has seen",
        head: '<meta name="maintenanceLevel" content="4"></meta>',
        expected: "legacy-5-6",
    },
])
    test(`theme: ${name}`, (t) => {
        const { root, makeBook } = makeCollection(t);
        fakeBloom(t, root);
        const folder = makeBook("Cat", {
            pages: [page(1, content)],
            head,
            files: { ...files, ...(css ? { "customBookStyles.css": css } : {}) },
        });
        const found = themeOf(folder, collection);
        assert.equal(found.theme, expected, found.why);
        assert.equal(found.isForecast, isForecast);
    });

test("theme: two stylesheets with one replacement in Bloom are both known", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    fakeBloom(t, root);
    const other = `/* another version */ ${kKnownCss}`;
    const file = path.join(root, "Bloom/browser/appearanceMigrations/known/appearance.json");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("111", cssChecksum(other)));
    fs.writeFileSync(path.join(folder, "customCollectionStyles.css"), other);
    const book = makeBook("Cat", {
        pages: [page(1, "")],
        files: { "customBookStyles.css": kKnownCss },
    });
    assert.equal(themeOf(book).theme, "zero-margin-ebook");
});

// ---- pictures ----

for (const [type, make] of [
    ["PNG", fakePng],
    ["JPEG", fakeJpeg],
])
    test(`${type}: size and credit`, () => {
        const credited = make(640, 480, kCredit);
        assert.deepEqual(pictureSize(credited), { width: 640, height: 480 });
        assert.deepEqual(readCredit(credited), { ...kCredit, artist: "Ana & Bo" });
        assert.equal(hasCredit(readCredit(make(640, 480))), false);
    });

test("a page lying on its side is wider than high", () => {
    assert.deepEqual(pageMillimeters("A4Landscape"), { width: 297, height: 210 });
    assert.equal(pageMillimeters("A4Portrait").width, 210);
    assert.equal(pageMillimeters("NoSuchSize"), undefined);
});

// ---- spreadsheets ----

/** Reads a zip file through its list of contents, as Excel does. */
function unzip(bytes) {
    const files = {};
    const count = bytes.readUInt16LE(bytes.length - 12);
    let at = bytes.readUInt32LE(bytes.length - 6);
    for (let i = 0; i < count; i++) {
        const [packedSize, nameLength] = [bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28)];
        const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
        const start = bytes.readUInt32LE(at + 42) + 30 + nameLength;
        const content = zlib.inflateRawSync(bytes.subarray(start, start + packedSize));
        if (zlib.crc32)
            assert.equal(bytes.readUInt32LE(at + 16), zlib.crc32(content), `checksum of ${name}`);
        files[name] = content.toString("utf8");
        at += 46 + nameLength;
    }
    return files;
}

test("a spreadsheet keeps special letters, numbers and characters that XML cannot hold", () => {
    const columns = Array.from({ length: 28 }, (_, i) => ({ title: `C${i}` }));
    const rows = [["ŋa <b> & \u0001x", 12, ...Array(25).fill(""), "last"]];
    const files = unzip(makeXlsx([{ name: "Words: snk", columns, rows }]));
    const sheet = files["xl/worksheets/sheet1.xml"];
    assert.match(
        sheet,
        /<c r="A2" s="2" t="inlineStr"><is><t xml:space="preserve">ŋa &lt;b&gt; &amp; x<\/t>/,
    );
    assert.match(sheet, /<c r="B2" s="2"><v>12<\/v>/);
    assert.match(sheet, /<c r="AB2"[^>]*><is><t[^>]*>last</);
    assert.match(files["xl/workbook.xml"], /name="Words  snk"/);
});

test("edits go into the text at their places, and two that overlap are refused", () => {
    const edits = [
        { start: 0, end: 1, text: "A" },
        { start: 4, end: 4, text: "!" },
    ];
    assert.equal(applyEdits("abcd", edits), "Abcd!");
    assert.throws(() => applyEdits("abcd", [...edits, { start: 0, end: 2, text: "" }]), /overlap/);
});

for (const [name, head] of [
    ["with no mark", ""],
    ["with a mark of 1", '<meta name="pageLayoutUpdateLevel" content="1"></meta>'],
])
    test(`a book ${name} is marked once for a new layout, behind its byte-order mark`, () => {
        const html = `\uFEFF<html><head>${head}</head><body></body></html>`;
        const marked = applyEdits(html, [layoutAgainEdit(parseBook(html, true))]);
        assert.equal(marked.match(/pageLayoutUpdateLevel/g).length, 1);
        assert.match(marked, /^\uFEFF<html><head><meta name="pageLayoutUpdateLevel" content="-1"><\/meta>\s*<\/head>/);
    });

// ---- the installed Bloom ----

test("a Bloom from the older installer is found in the folder of its newest version", (t) => {
    const { root } = makeCollection(t);
    const make = (...names) => fs.mkdirSync(path.join(root, ...names), { recursive: true });
    make("Bloom", "app-6.2.99");
    make("Bloom", "app-6.2.7114");
    make("Bloom", "packages");
    make("BloomBeta", "app-6.2.7114");
    make("BloomBeta", "current");
    make("BloomConnectMyAI", "snapshots");
    fs.writeFileSync(path.join(root, "Bloom.log"), "");
    const before = { LOCALAPPDATA: process.env.LOCALAPPDATA, BLOOM_FOLDER: process.env.BLOOM_FOLDER };
    t.after(() => {
        for (const [name, value] of Object.entries(before))
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
    });
    process.env.LOCALAPPDATA = root;
    delete process.env.BLOOM_FOLDER;
    assert.deepEqual(installedBlooms(), [
        path.join(root, "Bloom", "app-6.2.7114"),
        path.join(root, "BloomBeta", "current"),
    ]);
});
