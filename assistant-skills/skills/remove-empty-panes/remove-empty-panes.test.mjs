// Run with: node --test assistant-skills/skills/remove-empty-panes/remove-empty-panes.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    checkUsage,
    group,
    makeCollection,
    page,
    picture,
    runCli,
    split,
    textBox,
} from "../../tools/lib/testing.mjs";

const plan = (...args) => runCli(import.meta.url, "./plan-panes.mjs", args);
const remove = (...args) => runCli(import.meta.url, "./remove-panes.mjs", args);
const text = group(textBox("en", "The cat sat."));
const cat = picture("cat.png");
const theme = (name) => ({
    "appearance.json": JSON.stringify({ cssThemeName: name }),
});
const kStrip = split(cat, split("", text, 90), 40);

test("usage", () => {
    checkUsage(import.meta.url, "./plan-panes.mjs");
    checkUsage(import.meta.url, "./remove-panes.mjs");
});

for (const { name, content, suggest, files = theme("default") } of [
    {
        name: "a strip between picture and text",
        content: kStrip,
        suggest: "remove",
    },
    {
        name: "the same with a theme that puts no space there",
        content: kStrip,
        files: theme("legacy-5-6"),
        suggest: "ask",
    },
    {
        name: "a strip between a picture and a heading above a paragraph",
        content: split(cat, split("", split(text, text), 90), 40),
        suggest: "ask",
    },
    {
        name: "a strip above a picture",
        content: split("", cat, 95),
        suggest: "remove",
    },
    {
        name: "a strip above text, at the page edge",
        content: split("", text, 95),
        suggest: "ask",
    },
    { name: "a large blank area", content: split("", cat, 60), suggest: "ask" },
    {
        name: "text that does not show",
        content: split(
            cat,
            group(textBox("fr", "Bonjour", { isShown: false })),
        ),
        suggest: "keep",
    },
    {
        name: "Bloom's placeholder picture",
        content: split(picture("placeHolder.png"), text),
        suggest: "keep",
    },
    {
        name: "a thin text box without text",
        content: split(group(textBox("en", "")), cat, 95),
        suggest: "ask",
    },
])
    test(`the suggestion for ${name} is ${suggest}`, (t) => {
        const { folder, makeBook } = makeCollection(t);
        makeBook("Cat", { pages: [page(1, content)], files });
        const { panes } = plan(folder, "--json").json().books[0];
        assert.deepEqual(
            panes.map((p) => p.suggest),
            [suggest],
        );
    });

test("--only leaves the panes at other places alone", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const both = split(split("", cat, 95), split("", text, 90), 40);
    makeBook("Cat", { pages: [page(1, both)], files: theme("default") });
    const suggestions = (...options) =>
        plan(folder, "--json", ...options)
            .json()
            .books[0].panes.map((p) => `${p.pane} ${p.suggest}`);
    assert.deepEqual(suggestions(), ["TT remove", "BT remove"]);
    assert.deepEqual(suggestions("--only", "between picture and text"), [
        "TT keep",
        "BT remove",
    ]);
    const wrong = plan(folder, "--only", "somewhere");
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /The places are: .*between picture and text/);
});

function makePlan(t, books) {
    const { root, folder, makeBook } = makeCollection(t);
    const file = (name) => path.join(folder, name, `${name}.htm`);
    for (const [name, content] of Object.entries(books))
        makeBook(name, { pages: [page(1, content)], files: theme("default") });
    const planFile = path.join(root, "plan.json");
    assert.equal(plan(folder, "--plan", planFile).code, 0);
    return {
        folder,
        planFile,
        read: (name) => fs.readFileSync(file(name), "utf8"),
        file,
    };
}

test("removing keeps everything but the strip, and marks the book for a new layout", (t) => {
    const { folder, planFile, read } = makePlan(t, { Cat: kStrip });
    const before = read("Cat");
    assert.match(
        remove(folder, planFile).out,
        /Would remove 1 pane from 1 book/,
    );
    assert.equal(read("Cat"), before, "a dry run writes nothing");

    assert.equal(remove(folder, planFile, "--write").code, 0);
    const after = read("Cat");
    const expected = split(cat, text, 40);
    assert.ok(
        after.includes(`<div class="marginBox">${expected}</div>`),
        after,
    );
    assert.match(
        after,
        /<meta name="pageLayoutUpdateLevel" content="-1"><\/meta>\s*<\/head>/,
    );
    assert.ok(after.startsWith("\uFEFF"), "the byte-order mark stays");
});

test("after two books, the same plan does the rest and calls the first ones done", (t) => {
    const { folder, planFile, read } = makePlan(t, {
        Cat: kStrip,
        Dog: kStrip,
    });
    remove(folder, planFile, "--books", "Cat", "--write");
    const cat1 = read("Cat");
    const second = remove(folder, planFile, "--write");
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /Cat: 0 panes on 0 pages; already done: 1 page/);
    assert.match(second.out, /Removed 1 pane from 1 book/);
    assert.equal(read("Cat"), cat1);
});

test("only the named books change", (t) => {
    const { folder, planFile, read } = makePlan(t, {
        Cat: kStrip,
        Dog: kStrip,
    });
    const dog = read("Dog");
    remove(folder, planFile, "--books", "Cat", "--write");
    assert.equal(read("Dog"), dog);
    assert.match(read("Cat"), /pageLayoutUpdateLevel/);
});

test("a page that changed since the plan was made is skipped", (t) => {
    const { folder, planFile, read, file } = makePlan(t, { Cat: kStrip });
    const filled = read("Cat").replace(
        '<div class="split-pane-component-inner"></div>',
        `<div class="split-pane-component-inner">${text}</div>`,
    );
    fs.writeFileSync(file("Cat"), filled);
    const result = remove(folder, planFile, "--write");
    assert.equal(result.code, 1);
    assert.match(result.out, /is not empty/);
    assert.equal(read("Cat"), filled);
});

for (const { name, content } of [
    {
        name: "the text and the picture changed places",
        content: split(text, split("", cat, 90), 40),
    },
    {
        name: "the strip was made a large blank area",
        content: split(cat, split("", text, 30), 40),
    },
])
    test(`a page is skipped when ${name} since the plan was made`, (t) => {
        const { folder, planFile, read, file } = makePlan(t, { Cat: kStrip });
        const changed = read("Cat").replace(kStrip, content);
        assert.notEqual(changed, read("Cat"));
        fs.writeFileSync(file("Cat"), changed);
        const result = remove(folder, planFile, "--write");
        assert.equal(result.code, 1);
        assert.match(result.out, /Make a new plan/);
        assert.equal(read("Cat"), changed);
    });
