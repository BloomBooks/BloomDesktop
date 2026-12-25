// Run with: node --test connect-my-ai/skills/find-misspellings/find-misspellings.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { withBrowser } from "../../tools/pictures/browser.mjs";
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

test("the button hands over the answers, and does not show where the page may run no scripts", async (t) => {
    const { root, folder } = makeText(t, [
        ...kUsual,
        "A da nuxunnnen koota daga.",
    ]);
    const html = path.join(root, "words.html");
    find(folder, "--lang", "snk", "--page", html);
    const { alone, inPanel } = await withBrowser(async (browser) => {
        const tab = await browser.open(html);
        return tab.run(
            async (source) => {
                /* global document */
                const panel = document.createElement("iframe");
                panel.sandbox = "allow-same-origin"; // as in Bloom's AiChatMessage.tsx
                panel.srcdoc = source;
                document.body.append(panel);
                await new Promise((resolve) => (panel.onload = resolve));
                const isShown = (page) =>
                    page.querySelector("button").getClientRects().length > 0;
                document.querySelector("input[type=checkbox]").click();
                document.querySelector("button").click();
                return {
                    alone: [
                        isShown(document),
                        document.querySelector("output").textContent,
                    ],
                    inPanel: isShown(panel.contentDocument),
                };
            },
            fs.readFileSync(html, "utf8"),
        );
    });
    assert.deepEqual(alone, [true, "Copied. Now paste them in the chat."]);
    assert.equal(inPanel, false);
});
