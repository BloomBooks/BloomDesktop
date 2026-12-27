// Run with: node --test assistant-skills/tools/survey/survey.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    checkUsage,
    coverPage,
    description,
    fakePng,
    group,
    makeCollection,
    page,
    picture,
    runCli,
    split,
    textBox,
} from "../lib/testing.mjs";

const survey = (...args) => runCli(import.meta.url, "./survey.mjs", args);

const kBook = {
    pages: [
        coverPage(),
        page(
            1,
            split(
                picture(
                    "cat.png",
                    description(textBox("en", "A cat on a mat")),
                ),
                group(
                    textBox("en", "The cat sat.", { id: "s1" }),
                    textBox("fr", "Le chat noir dort.", { isShown: false }),
                ),
            ),
        ),
        page(2, group(textBox("en", "It ran.", { id: "s2" }))),
    ],
    files: { "cat.png": fakePng(583, 827), "audio/s1.mp3": "x" },
    meta: {
        brandingProjectName: "PNG-RISE",
        license: "cc-by",
        summary: "About a cat.",
    },
};

test("usage", () => checkUsage(import.meta.url, "./survey.mjs"));

test("the words of a book are counted by language and by kind", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", kBook);
    const { code, json } = survey(folder, "--json");
    assert.equal(code, 0);
    const [book] = json().books;
    assert.deepEqual(book.words.en, { story: 5, descriptions: 5, matter: 2 });
    assert.deepEqual(book.words.fr, { story: 4, descriptions: 0, matter: 0 });
    // Only what readers see counts for the words on a page.
    assert.deepEqual(book.wordsPerPage, {
        median: 3,
        largest: 3,
        on: "page 1",
    });
    assert.equal(book.pages, 2);
    assert.equal(book.matterPages, 1);
    assert.deepEqual(book.recordings, {
        marked: 2,
        recorded: 1,
        story: { pagesWithText: 2, pagesNotRecorded: ["page 2"] },
    });
    assert.deepEqual(book.storyStyles, [
        { style: "normal-style", lang: "en", pages: ["page 1", "page 2"] },
    ]);
});

test("a story that is recorded is called so, whatever is hidden", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", {
        pages: [
            page(
                1,
                group(
                    textBox("en", "It ran.", { id: "s1" }),
                    textBox("fr", "Il court.", { id: "s2", isShown: false }),
                ),
            ),
        ],
        files: { "audio/s1.mp3": "x" },
    });
    assert.match(
        survey(folder).out,
        /all the story text that shows is recorded; with hidden languages, descriptions and credits, 1 of 2 marked/,
    );
});

// ---- whats-missing ----

const missing = (...args) =>
    runCli(import.meta.url, "./whats-missing.mjs", args);
test("whats-missing: usage", () =>
    checkUsage(import.meta.url, "./whats-missing.mjs"));

for (const { name, content, classes, files = {}, expected } of [
    {
        name: "nothing",
        content: group(textBox("en", "It ran.", { id: "s1" })),
        expected: [],
    },
    {
        name: "a sentence without a sound",
        content: group(textBox("en", "It ran.")),
        expected: ["no recording"],
    },
    {
        name: "a sentence without a sound in a hidden language",
        content: group(
            textBox("en", "It ran.", { id: "s1" }),
            textBox("fr", "Il court.", { isShown: false }),
        ),
        expected: [],
    },
    {
        name: "a picture without a description",
        content: picture(
            "cat.png",
            description(textBox("en", ""), textBox("fr", "Un chat")),
        ),
        expected: ["no description"],
    },
    {
        name: "a picture that needs none",
        content: picture("cat.png").replace(
            "<div ",
            '<div aria-hidden="true" ',
        ),
        expected: ["marked not to be described"],
    },
    {
        name: "a description and the tick",
        content: picture(
            "cat.png",
            description(textBox("en", "A cat", { id: "s1" })),
        ).replace("<div ", '<div aria-hidden="true" '),
        expected: ["described and marked"],
    },
    {
        name: "a description without a sound, in the older markup",
        content: picture(
            "cat.png",
            description(textBox("en", "A cat")),
        ).replace("bloom-canvas", "bloom-imageContainer"),
        expected: ["description not recorded"],
    },
    {
        name: "a picture without a credit",
        content: picture(
            "cat.png",
            description(textBox("en", "A cat", { id: "s1" })),
        ).replace(/data-\w+="[^"]*"/g, ""),
        expected: ["no credit"],
    },
    {
        name: "a picture with a stricter license",
        content: picture(
            "cat.png",
            description(textBox("en", "A cat", { id: "s1" })),
        ).replace("cc-by", "cc-by-nc"),
        expected: ["stricter license than the book"],
    },
    {
        name: "a place that waits for a picture",
        content: picture("placeHolder.png"),
        expected: ["no picture yet", "blank page"],
    },
    {
        name: "a paragraph of which one sentence has no sound",
        content: group(
            textBox(
                "en",
                '<p><span class="audio-sentence" id="s1">It ran.</span> It fell.</p>',
            ),
        ),
        expected: ["no recording"],
    },
    {
        name: "a box that waits for a video",
        content:
            '<div class="bloom-videoContainer bloom-noVideoSelected"></div>',
        expected: ["blank page"],
    },
    {
        name: "a video without a file",
        content: '<div class="bloom-videoContainer"><video></video></div>',
        expected: ["blank page"],
    },
    {
        name: "a video",
        content:
            '<div class="bloom-videoContainer"><video><source src="video/a.mp4"></source></video></div>',
        expected: [],
    },
    {
        name: "a box that waits for an activity",
        content:
            '<div class="bloom-widgetContainer bloom-noWidgetSelected"></div>',
        expected: ["blank page"],
    },
    {
        name: "an activity",
        content:
            '<div class="bloom-widgetContainer"><iframe src="activities/a/index.html"></iframe></div>',
        expected: [],
    },
    {
        name: "a box that waits for an activity, on a page made for one",
        content:
            '<div class="bloom-widgetContainer bloom-noWidgetSelected"></div>',
        classes: "numberedPage bloom-interactive-page",
        expected: ["blank page"],
    },
    {
        name: "a game without text",
        content: "",
        classes: "numberedPage bloom-interactive-page",
        expected: [],
    },
])
    test(`whats-missing: ${name}`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        makeBook("Cat", {
            pages: [
                page(1, content, { classes }),
                page(2, group(textBox("en", "End.", { id: "s1" }))),
            ],
            files: {
                "cat.png": fakePng(10, 10),
                "audio/s1.mp3": "x",
                ...files,
            },
            meta: { license: "cc-by", summary: "x" },
            data: '<div data-book="topic" lang="en">Health</div><div data-book="copyright" lang="*">© Ana</div>',
        });
        const [book] = missing(folder, "--json").json().books;
        assert.deepEqual(
            book.missing.map((m) => m.what),
            expected,
        );
        assert.ok(book.missing.every((m) => m.page === "page 1"));
    });

test("whats-missing: what the whole book lacks is said once", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    makeBook("Cat", {
        pages: [page(1, group(textBox("en", "It ran.")))],
        title: "",
    });
    assert.match(
        missing(folder).out,
        /== Cat \(en\)\n {3}the book: no title; no topic; no summary; no copyright for the book; no recordings at all\n$/,
    );
    const file = path.join(root, "list.xlsx");
    missing(folder, "--out", file);
    assert.equal(fs.readFileSync(file).toString("latin1", 0, 2), "PK");
});

test("a picture's resolution follows from the part of the page that it has", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", kBook);
    const { smallest } = survey(folder, "--json").json().books[0].pictures;
    // Half of an A5 page, less the margins, is 94.5 mm high: 827 dots there are 222 for each inch.
    assert.equal(smallest.dotsPerInch, 222);
});

test("it warns when Bloom's update will remove the logos", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", kBook);
    assert.match(
        survey(folder).out,
        /CAREFUL: branding PNG-RISE, but the collection has Default/,
    );
    const same = makeCollection(t, {
        settings: "<SubscriptionCode>PNG-RISE-1-2</SubscriptionCode>",
    });
    same.makeBook("Cat", kBook);
    assert.doesNotMatch(survey(same.folder).out, /branding PNG-RISE, but/);
});

test("the choices of the Publish tab are read from meta.json for older books", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const old = {
        textLangsToPublish: {
            bloomLibrary: { en: "IncludeByDefault", fr: "ExcludeByDefault" },
        },
    };
    makeBook("Old", { ...kBook, meta: old });
    makeBook("Young", {
        ...kBook,
        meta: old,
        files: {
            "publish-settings.json": JSON.stringify({
                bloomLibrary: { textLangs: { fr: "Include" } },
                bloomPUB: { textLangs: null },
            }),
        },
    });
    const [first, second] = survey(folder, "--json").json().books;
    assert.deepEqual(first.publishing.bloomLibrary, { en: true, fr: false });
    assert.deepEqual(second.publishing, {
        bloomLibrary: { fr: true },
        bloomPUB: {},
    });
});

test("a folder of collections gives one line for each", (t) => {
    const { root, folder, makeBook } = makeCollection(t);
    makeBook("Cat", kBook);
    fs.writeFileSync(path.join(folder, "TeamCollectionLink.txt"), "x");
    const { out } = survey(root);
    assert.match(out, /^Cats: English \(en\); 1 book; a Team Collection/);
});

test("--pages shows hidden text and descriptions as such", (t) => {
    const { makeBook } = makeCollection(t);
    const { out } = survey(makeBook("Cat", kBook), "--pages");
    assert.match(
        out,
        /page 1 {2}\(id page-1\)\n {3}en \[picture description\]: A cat on a mat\n {3}en \[recorded\]: The cat sat\.\n {3}fr \[hidden\]: Le chat/,
    );
});

test("a book that cannot be read is named, and the others are still surveyed", (t) => {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", kBook);
    const broken = makeBook("Broken", kBook);
    fs.renameSync(path.join(broken, "Broken.htm"), path.join(broken, "a.htm"));
    fs.writeFileSync(path.join(broken, "b.htm"), "");
    const { code, out, err } = survey(folder);
    assert.equal(code, 1);
    assert.match(out, /== Cat/);
    assert.match(err, /2 HTML files/);
});
