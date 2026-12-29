// Run with: node --test assistant-skills/tools/pictures/play-page.test.mjs
// These tests open Microsoft Edge or Google Chrome without a window.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { checkUsage, makeCollection, page, runCli } from "../lib/testing.mjs";
import { findPages } from "./play-page.mjs";

const kWidget = `<!DOCTYPE html><style>div{width:90px;height:40px}</style>
<button onclick="this.textContent = 'Tapped ' + (window.n = (window.n || 0) + 1)">Start</button>
<div id="cat" draggable="true" ondragstart="event.dataTransfer.setData('text', 'cat')">cat</div>
<div id="home" ondragover="event.preventDefault()" ondrop="this.textContent = 'got ' + event.dataTransfer.getData('text')">home</div>
<div id="slider" style="cursor:grab" onmousedown="document.onmousemove = (e) => (this.textContent = e.clientX > 300 ? 'far' : 'near'), document.onmouseup = () => (document.onmousemove = null)">slider</div>
<input aria-label="name" oninput="document.title = this.value; this.nextElementSibling.textContent = 'Hello ' + this.value"><p>Who?</p>`;

function setUp(t) {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Cat", {
        pages: [
            page(
                1,
                '<div class="bloom-widgetContainer"><iframe src="activities/my%20game/index.html"></iframe></div>',
            ),
            page(2, ""),
        ],
        files: { "activities/my game/index.html": kWidget },
    });
    const play = (steps, name = "a", ...more) =>
        runCli(import.meta.url, "./play-page.mjs", [
            book,
            "--page",
            "1",
            "--out",
            path.join(root, name),
            "--steps",
            steps,
            ...more,
        ]);
    return { root, book, play };
}

test("play-page: usage", () => checkUsage(import.meta.url, "./play-page.mjs"));

test("a page is found by its number or id, with the file of its widget", (t) => {
    const { book } = setUp(t);
    const [first, second] = findPages(book, ["1", "page-2"]);
    assert.equal(
        first.widget,
        path.join(book, "activities/my game/index.html"),
    );
    assert.equal(second.widget, undefined);
    assert.throws(() => findPages(book, ["7"]), /no page 7/);
});

test("it taps, drags in both ways that web pages know, and types, as a reader does", (t) => {
    const { root, play } = setUp(t);
    const { code, out, err } = play(
        "shot start; tap Start; tap Tapped 1; drag cat to home; drag slider to 640,300; type Ana into name; shot end; list",
    );
    assert.equal(code, 0, err);
    for (const words of ["Tapped 2", "got cat", "far", "Hello Ana"])
        assert.ok(out.includes(words), `${words} is not in ${out}`);
    for (const name of ["start.png", "end.png", "sheet.png"])
        assert.ok(fs.statSync(path.join(root, "a", name)).size > 500);
    assert.ok(
        play("shot end", "b", "--beside", path.join(root, "a")).code === 0,
    );
});

test("it taps a button that pulses until somebody taps it", (t) => {
    const { book, play } = setUp(t);
    fs.writeFileSync(
        path.join(book, "activities/my game/index.html"),
        `<!DOCTYPE html><style>@keyframes pulse { 50% { scale: 1.5 } }
        button { width: 300px; height: 200px; animation: pulse 1s infinite }</style>
        <button data-get-attention="strong-pulse" onclick="this.textContent = 'Going'">Play</button>`,
    );
    const { code, out, err } = play("tap Play; list");
    assert.equal(code, 0, out + err);
    assert.match(out, /Going/);
});

test("a thing that is not there stops it, with the names of those that are", (t) => {
    const { code, out } = setUp(t).play("tap Banana");
    assert.equal(code, 3);
    assert.match(
        out,
        /STOPPED: Nothing shows that is called "Banana"\. There are: .*Start/,
    );
});
