// Run with: node --test connect-my-ai/tools/layout/layout.test.mjs
import assert from "node:assert/strict";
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
} from "../lib/testing.mjs";

const list = (...args) => runCli(import.meta.url, "./empty-panes.mjs", args);
const text = group(textBox("en", "The cat sat."));

function panesOf(t, content) {
    const { folder, makeBook } = makeCollection(t);
    makeBook("Cat", { pages: [page(1, content)] });
    return list(folder, "--json").json().books[0].panes;
}

test("usage", () => checkUsage(import.meta.url, "./empty-panes.mjs"));

test("a strip between a picture and text, with its share of the page", (t) => {
    const [strip, ...others] = panesOf(
        t,
        split(picture("cat.png"), split("", text, 90), 40),
    );
    assert.equal(others.length, 0);
    assert.equal(strip.holds, "nothing");
    assert.equal(strip.pane, "BT");
    assert.deepEqual(strip.sides, [["picture"], ["text"]]);
    // A tenth of the lower pane, which has 40% of the page.
    assert.equal(strip.thickness, 4);
});

test("a strip at the edge of the page", (t) => {
    const [strip] = panesOf(t, split("", text, 95));
    assert.deepEqual(strip.sides, [["page edge"], ["text"]]);
});

for (const { name, content, holds, languages } of [
    {
        name: "text that does not show",
        content: group(
            textBox("fr", "Bonjour", { isShown: false }),
            textBox("en", ""),
        ),
        holds: "hidden text",
        languages: "fr",
    },
    {
        name: "a text box without text",
        content: group(textBox("en", ""), textBox("z", "")),
        holds: "empty text box",
    },
    {
        name: "a text box that is switched off",
        content: '<div class="bloom-translationGroup box-header-off"></div>',
        holds: "switched-off text box",
    },
    {
        name: "Bloom's placeholder",
        content: picture("placeHolder.png"),
        holds: "empty picture box",
    },
    {
        name: "a picture box from before Bloom 6.2",
        content:
            '<div class="bloom-imageContainer"><img src="placeHolder.png"></img></div>',
        holds: "empty picture box",
    },
    {
        name: "a video box without a video",
        content: '<div class="bloom-videoContainer"></div>',
        holds: "empty video or activity box",
    },
])
    test(`what a pane holds: ${name}`, (t) => {
        const [pane] = panesOf(t, split(picture("cat.png"), content));
        assert.equal(pane.holds, holds);
        assert.equal(pane.languages, languages);
    });

test("panes with something in them, and front and back pages, are not listed", (t) => {
    const { folder, makeBook } = makeCollection(t);
    const old =
        '<div class="bloom-imageContainer"><img src="cat.png"></img></div>';
    makeBook("Cat", {
        pages: [
            page(1, split(old, text)),
            page(2, split("", text), {
                attributes: 'data-xmatter-page="credits"',
            }),
        ],
    });
    const { code, out } = list(folder);
    assert.equal(code, 0);
    assert.match(out, /0 empty panes in 0 of 1 book/);
});
