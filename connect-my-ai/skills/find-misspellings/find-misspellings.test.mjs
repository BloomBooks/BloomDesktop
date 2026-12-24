// Run with: node --test connect-my-ai/skills/find-misspellings/find-misspellings.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
    checkUsage,
    group,
    makeCollection,
    page,
    runCli,
    textBox,
} from "../../tools/lib/testing.mjs";

const find = (...args) => runCli(import.meta.url, "./find-suspects.mjs", args);

test("usage", () => checkUsage(import.meta.url, "./find-suspects.mjs"));

/** A book with one paragraph on each page. */
function makeText(t, paragraphs) {
    const { root, folder, makeBook } = makeCollection(t);
    makeBook("Nuxu", {
        pages: paragraphs.map((p, i) => page(i + 1, group(textBox("snk", p)))),
    });
    return { root, folder };
}
const kUsual = Array(6).fill("A da nuxunnen koota daga.");

test("a word that breaks the usual spelling of the same phrase is found, with its place", (t) => {
    const { folder } = makeText(t, [...kUsual, "A da nuxunnnen koota daga."]);
    const { suspects } = find(folder, "--lang", "snk", "--json").json();
    assert.equal(suspects[0].word, "nuxunnnen");
    assert.equal(suspects[0].here[0].page, "page 7");
    assert.equal(suspects.length, 1);
});

test("text without a slip gives no suspects", (t) => {
    const { folder } = makeText(t, kUsual);
    assert.deepEqual(
        find(folder, "--lang", "snk", "--json").json().suspects,
        [],
    );
});

test("the page for the speaker has the chosen suspects, and is not written into the collection", (t) => {
    const { root, folder } = makeText(t, [
        ...kUsual,
        "A da nuxunnnen koota daga.",
    ]);
    const chosen = path.join(root, "suspects.json");
    const html = path.join(root, "words.html");
    find(folder, "--lang", "snk", "--out", chosen);
    assert.equal(find("--from", chosen, "--only", "1", "--page", html).code, 0);
    assert.match(fs.readFileSync(html, "utf8"), /nuxunnnen/);
    assert.equal(find("--from", chosen, "--only", "9", "--page", html).code, 1);
    assert.equal(
        find("--from", chosen, "--page", path.join(folder, "words.html")).code,
        1,
    );
});
