// Run with: node --test assistant-skills/tools/pictures/play-page.test.mjs
// These tests open Microsoft Edge or Google Chrome without a window.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkUsage, makeCollection, page, runCli } from "../lib/testing.mjs";
import { findGm } from "../lib/installed-bloom.mjs";
import { isOpaque } from "../../skills/games-from-widget/button-colors.mjs";
import { findPages, isJudgedAs } from "./play-page.mjs";

const kWidget = `<!DOCTYPE html><style>div{width:90px;height:40px}</style>
<button onclick="this.textContent = 'Tapped ' + (window.n = (window.n || 0) + 1)">Start</button>
<div id="cat" draggable="true" ondragstart="event.dataTransfer.setData('text', 'cat')">cat</div>
<div id="home" ondragover="event.preventDefault()" ondrop="this.textContent = 'got ' + event.dataTransfer.getData('text')">home</div>
<div id="slider" style="cursor:grab" onmousedown="document.onmousemove = (e) => (this.textContent = e.clientX > 300 ? 'far' : 'near'), document.onmouseup = () => (document.onmousemove = null)">slider</div>
<input aria-label="name" oninput="document.title = this.value; this.nextElementSibling.textContent = 'Hello ' + this.value"><p>Who?</p>`;

function setUp(t, { data, attributes } = {}) {
    const { root, makeBook } = makeCollection(t);
    const book = makeBook("Cat", {
        pages: [
            page(
                1,
                '<div class="bloom-widgetContainer"><iframe src="activities/my%20game/index.html"></iframe></div>',
            ),
            page(2, "", { attributes }),
        ],
        data,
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

test("without Check, a wrong answer may only be marked, but must not count as right", () => {
    assert.equal(isJudgedAs("wrong", "playing", false), true);
    assert.equal(isJudgedAs("wrong", "wrong", false), true);
    assert.equal(isJudgedAs("wrong", "right", false), false);
    assert.equal(isJudgedAs("wrong", "playing", true), false);
    assert.equal(isJudgedAs("right", "playing", false), false);
});

/** Plays page 2 in a player that shows only this. */
function playIn(html, { root, book }) {
    const player = path.join(root, "bloom/browser/bloom-player/dist");
    fs.mkdirSync(player, { recursive: true });
    fs.writeFileSync(
        path.join(player, "bloomplayer.htm"),
        `<div class="swiper-slide-active"><div>${html}</div></div>`,
    );
    const tool = fileURLToPath(new URL("./play-page.mjs", import.meta.url));
    return spawnSync(
        process.execPath,
        [tool, book, "--page", "2", "--out", path.join(root, "a")],
        {
            encoding: "utf8",
            env: { ...process.env, BLOOM_FOLDER: path.join(root, "bloom") },
            timeout: 60000,
        },
    );
}

test("the settings of a game count, which the book has and the page does not", (t) => {
    const game = { id: "g", settings: { allowTriesPerTask: 2 } };
    const attributes = `data-activity="multiple-choice" data-game="g" data-game-settings='{"showCheckButton":false}'`;
    const { stdout, stderr } = playIn(
        `<div class="bloom-page" id="page-2" ${attributes} style="width:400px;height:400px"><button class="game-choice">a</button><button class="game-choice game-choice-correct">b</button></div>`,
        setUp(t, {
            attributes,
            data: `<div data-book="games" lang="*">${JSON.stringify([game])}</div>`,
        }),
    );
    assert.match(stdout, /^wrong: .*\(tries: 2\)$/m, stderr);
    assert.match(stdout, /^last-wrong: /m);
});

test("the tool ends when a page does not open", (t) => {
    // As when the player leaves the page out, and shows another.
    const { status, stdout, error } = playIn(
        '<div class="bloom-page" id="another">Another</div>',
        setUp(t),
    );
    assert.equal(error, undefined);
    assert.match(stdout, /STOPPED: The player leaves this page out/);
    assert.equal(status, 3);
});

test("a thing that is not there stops it, with the names of those that are", (t) => {
    const { code, out } = setUp(t).play("tap Banana");
    assert.equal(code, 3);
    assert.match(
        out,
        /STOPPED: Nothing shows that is called "Banana"\. There are: .*Start/,
    );
});

/** As much of ActivePresenter's player as measuring needs. It shows its slide smaller than the slide is, as beside a bar. */
const kPlayer = `<!DOCTYPE html><style>* { margin: 0 } .ap-ctrl, .ap-slides > div, .ap-feedback-slides { position: absolute }</style>
<body style="background: #123456"><div class="ap-slides" style="transform: scale(0.5); transform-origin: 0 0">
<div class="ap-slide" style="width: 1280px; height: 720px"></div>
<div class="ap-ctrl" id="t-0" style="left: 100px; top: 40px; width: 400px; height: 100px; font: 20px/30px Arial"><p>&nbsp;</p><p>Where was Cat?</p></div></div>
<div class="ap-feedback-slides" style="display: none; transform: scale(0.5); transform-origin: 0 0">
<div class="ap-ctrl" id="f-0" style="left: 300px; top: 100px; width: 600px; height: 400px; background: #57c8a9"></div>
<div class="ap-ctrl" id="f-1" style="left: 500px; top: 200px; width: 200px; height: 200px; background: #ff0000"></div></div>
<script>AtomiAP = { presentations: { a: { slideId: () => 7, showSlideById() {}, hideAllFeedbacks() {},
showFeedbackById() { document.querySelector(".ap-feedback-slides").style.display = ""; } } } };</script>`;

test("a slide is measured in the numbers of its file, its words without the empty lines above, and a drawing of a pop-up has nothing behind it", (t) => {
    const { root } = setUp(t);
    const widget = path.join(root, "player.html");
    fs.writeFileSync(widget, kPlayer);
    const wanted = path.join(root, "requests.json");
    fs.writeFileSync(
        wanted,
        JSON.stringify([
            { slide: 7, hide: [], blank: [] },
            { dialog: "300_1", draw: [1], seconds: 0 },
        ]),
    );
    const out = path.join(root, "measured");
    const { code, err } = runCli(import.meta.url, "./play-page.mjs", [
        widget,
        "--measure",
        wanted,
        "--out",
        out,
    ]);
    assert.equal(code, 0, err);
    const [slide, dialog] = JSON.parse(
        fs.readFileSync(path.join(out, "slides.json"), "utf8"),
    );
    const [title] = slide.objects;
    assert.deepEqual(title.box, [100, 40, 400, 100]);
    assert.ok(title.words[1] >= 70, "below the empty line");
    assert.equal(title.lines, 1);
    assert.deepEqual(dialog.box, [484, 184, 232, 232]);
    const gm = findGm();
    if (!gm) return;
    const drawing = path.join(out, dialog.picture);
    assert.equal(isOpaque(drawing, gm), false, "its edge is see-through");
});
