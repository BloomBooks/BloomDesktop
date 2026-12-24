// Run with: node --test connect-my-ai/tools/survey/survey.test.mjs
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
    assert.deepEqual(book.recordings, { marked: 2, recorded: 1 });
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
