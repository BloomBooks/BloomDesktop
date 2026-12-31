// Run with: node --test assistant-skills/skills/games-modernize/modernize-game.test.mjs
// These tests open Microsoft Edge or Google Chrome without a window.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { all, attr, has, parseBook, rawText } from "../../tools/lib/books.mjs";
import {
    checkUsage,
    makeCollection,
    page,
    runCli,
    textBox,
} from "../../tools/lib/testing.mjs";
import { checkBook } from "../../tools/validate/lib/check-book.mjs";

const kGames = fileURLToPath(
    new URL(
        "../../../src/content/templates/template books/Games/",
        import.meta.url,
    ),
);
const kHead = `<meta name="maintenanceLevel" content="14"/><style title="userModifiedStyles">/*<![CDATA[*/
.QuizAnswer-style { font-size: 12pt !important }
/*]]>*/</style><style>body{margin:0}.bloom-page{position:relative;width:400px;height:600px}.pageLabel,.bloom-editable,.empty{display:none}.bloom-visibility-code-on{display:block}p{margin:0;font:20px/24px Arial}.bloom-canvas,.bloom-backgroundImage,.bloom-imageContainer{width:200px;height:100px}.player-button{min-height:40px}</style>`;

const words = (style, boxes, setting = "auto") =>
    `<div class="bloom-translationGroup" data-default-languages="${setting}">${Object.entries(
        boxes,
    )
        .map(([lang, text]) =>
            textBox(lang, text, { style, isShown: lang === "en" }),
        )
        .join("")}</div>`;
const answer = (boxes, isRight) =>
    `<div class="checkbox-and-textbox-choice${isRight ? " correct-answer" : ""}"><input class="styled-check-box" type="checkbox"/>${words("QuizAnswer-style", boxes)}<div class="placeToPutVariableCircle"></div></div>`;
const kEmpty = answer({ en: "", z: "" }).replace("choice", "choice empty");
const gamePage = (number, activity, content, more = "") =>
    page(number, content, {
        classes:
            "simple-comprehension-quiz bloom-interactive-page numberedPage side-left game-theme-red-on-white",
        attributes: `data-page="" data-activity="${activity}" data-tool-id="game" data-pagelineage="old" ${more}`,
    });
const quiz = (number, answers, question = { en: "Who sat?", fr: "Qui ?" }) =>
    gamePage(
        number,
        "simple-checkbox-quiz",
        `<div class="quiz">${words("GameHeader-style", { en: "Check" })}${words("QuizQuestion-style", question)}${answers.join("")}${kEmpty}</div>`,
        'data-correct-sound="yes.mp3"',
    );
const canvas = (img, more = "") =>
    `<div class="bloom-canvas bloom-has-canvas-element"><div class="bloom-canvas-element bloom-backgroundImage"><div class="bloom-imageContainer">${img}</div></div>${more}</div>`;
const kCropped =
    '<img src="cat.png" alt="" data-copyright="Copyright © 2020, Ana" data-creator="Ana" data-license="cc-by" style="width: 300px; left: -20px; top: -10px;">';
const button = (inside, isRight) =>
    `<div class="player-button" data-activityrole="${isRight ? "correct-answer" : "wrong-answer"}">${inside}<label class="bubble">Put the answer here</label></div>`;
const kTwoWords = [
    button(words("ButtonText-style", { en: "cat" }, "L1"), true),
    button(words("ButtonText-style", { en: "dog" }, "L1")),
];
const wordFromImage = (number, picture = kCropped, more = "") =>
    gamePage(
        number,
        "simple-dom-choice",
        `${words("GameHeader-style", { en: "Choose" })}<div class="imageThenChoices">${canvas(picture, more)}<div class="choices player-shuffle-buttons">${kTwoWords.join("")}</div></div>`,
    );
const imageFromWord = (number) =>
    gamePage(
        number,
        "simple-dom-choice",
        `${words("GameHeader-style", { en: "Choose" })}<div class="wordThenChoices">${words("TextToMatch-style", { en: "cat" }, "L1").replace("bloom-translationGroup", "bloom-translationGroup word-to-match")}<div class="choices player-shuffle-buttons">${button(canvas(kCropped), true)}${button(canvas('<img src="dog.png" alt="">'))}${button(canvas('<img src="placeHolder.png" alt="">'))}</div></div>`,
    );

/** A book with these pages, and a run of the tool on it. */
function setUp(t, ...pages) {
    const { root, makeBook } = makeCollection(t);
    const games = path.join(
        root,
        "bloom/browser/templates/template books/Games",
    );
    fs.mkdirSync(games, { recursive: true });
    fs.copyFileSync(kGames + "Games.html", path.join(games, "Games.html"));
    fs.writeFileSync(path.join(games, "Games2027.css"), "");
    const book = makeBook("Cat", {
        pages,
        head: kHead,
        files: {
            "cat.png": "",
            "dog.png": "",
            "audio/yes.mp3": "",
            "audio/s1.mp3": "",
        },
    });
    const read = () => fs.readFileSync(path.join(book, "Cat.htm"), "utf8");
    const run = (...args) =>
        runCli(import.meta.url, "./modernize-game.mjs", [book, ...args], {
            BLOOM_FOLDER: path.join(root, "bloom"),
        });
    const pageOf = (number) =>
        all(parseBook(read()), (n) => attr(n, "id") === `page-${number}`)[0];
    return { book, read, run, pageOf };
}
const choicesOf = (page) => all(page, (n) => has(n, "game-choice"));
const textIn = (node, lang) =>
    all(node, (n) => has(n, "bloom-editable") && attr(n, "lang") === lang)
        .map((n) => rawText(n).trim())
        .join("|");
const leftTop = (node) =>
    ["left", "top"].map((name) =>
        Number(attr(node, "style").match(`${name}: (-?[\\d.]+)px`)[1]),
    );

test("modernize-game: usage", () =>
    checkUsage(import.meta.url, "./modernize-game.mjs"));

test("a quiz keeps its words in every language, its recordings, right answer, theme, sounds and id", (t) => {
    const recorded = answer({ en: "RECORDED", fr: "Le chat" }, true).replace(
        "RECORDED",
        '<span id="s1" class="audio-sentence" data-duration="1.2" recordingmd5="x">The cat</span>',
    );
    const { book, run, pageOf, read } = setUp(
        t,
        quiz(1, [answer({ en: "The dog", fr: "Le chien" }), recorded]),
        quiz(2, [answer({ en: "Yes" }, true)]),
    );
    const old = read();
    const dry = run("--pages", "1");
    assert.equal(dry.code, 0, dry.err);
    assert.equal(read(), old, "a dry run changes nothing");

    const { code, out } = run("--pages", "1", "--write");
    assert.equal(code, 0);
    assert.match(out, /1 other older game page: 2/);
    const page = pageOf(1);
    assert.equal(attr(page, "data-activity"), "multiple-choice");
    assert.equal(attr(page, "data-choice-mode"), "single");
    assert.equal(attr(page, "data-page-number"), "1");
    assert.equal(attr(page, "data-correct-sound"), "yes.mp3");
    assert.ok(has(page, "game-theme-red-on-white") && has(page, "side-left"));
    assert.equal(textIn(page, "en"), "Check|Who sat?|The dog|The cat");
    assert.equal(textIn(page, "fr"), "Qui ?|Le chien|Le chat");
    const choices = choicesOf(page);
    assert.deepEqual(
        choices.map((c) => has(c, "game-choice-correct")),
        [false, true],
        "the empty answer is gone",
    );
    const [sentence] = all(page, (n) => has(n, "audio-sentence"));
    assert.equal(attr(sentence, "id"), "s1");
    assert.equal(attr(sentence, "data-duration"), "1.2");
    assert.ok(leftTop(choices[0])[1] < leftTop(choices[1])[1]);
    assert.match(
        read(),
        /\.QuizAnswer-style \{ font-size: 12pt !important ?; color: var\(--game-text-color\) !important;/,
    );
    // A tap says at once whether it is right, and nothing else is set, so that no Next shows at the end.
    assert.deepEqual(JSON.parse(attr(page, "data-game-settings")), {
        showCheckButton: false,
    });
    assert.equal(all(page, (n) => has(n, "check-button")).length, 1);
    const faults = checkBook(book).findings.filter((f) =>
        /^(game|canvas)\//.test(f.rule),
    );
    assert.deepEqual(faults, []);
});

test("a quiz with several right answers", (t) => {
    const { run, pageOf } = setUp(
        t,
        quiz(1, [
            answer({ en: "a" }, true),
            answer({ en: "b" }),
            answer({ en: "c" }, true),
        ]),
    );
    run("--pages", "1", "--write");
    assert.equal(attr(pageOf(1), "data-choice-mode"), "multiple");
    assert.deepEqual(
        choicesOf(pageOf(1)).map((c) => has(c, "game-choice-correct")),
        [true, false, true],
    );
});

test("Choose Word from Image keeps the crop, the credit and the description of its picture", (t) => {
    const description = words("ImageDescriptionEdit-style", {
        en: "A cat sits.",
    }).replace(
        "bloom-translationGroup",
        "bloom-translationGroup bloom-imageDescription",
    );
    const { book, run, pageOf } = setUp(
        t,
        wordFromImage(1, kCropped, description),
    );
    assert.equal(run("--pages", "1", "--write").code, 0);
    const page = pageOf(1);
    const [img] = all(page, (n) => attr(n, "src") === "cat.png");
    assert.equal(attr(img, "style"), "width: 300px; left: -20px; top: -10px;");
    assert.equal(attr(img, "data-creator"), "Ana");
    assert.equal(attr(page, "data-show-choice-markers"), "false");
    // Without Check it shows no Next at its end, although it shuffles.
    assert.equal(attr(page, "data-game-buttons-attention"), undefined);
    assert.deepEqual(
        checkBook(book).findings.filter((f) => f.rule === "game/buttons"),
        [],
    );
    assert.deepEqual(
        choicesOf(page).map((c) => textIn(c, "en")),
        ["cat", "dog"],
    );
    const [described] = all(page, (n) => has(n, "bloom-imageDescription"));
    assert.ok(has(described.parentNode, "bloom-canvas"));
    assert.equal(textIn(described, "en"), "A cat sits.");
});

test("Choose Image from Word turns each picture into an answer, but not an empty one", (t) => {
    const { run, pageOf } = setUp(t, imageFromWord(1));
    assert.equal(run("--pages", "all", "--write").code, 0);
    const choices = choicesOf(pageOf(1));
    assert.deepEqual(
        choices.map((c) => [
            attr(all(c, (n) => n.tagName === "img")[0], "src"),
            has(c, "game-choice-correct"),
        ]),
        [
            ["cat.png", true],
            ["dog.png", false],
        ],
    );
});

test("a page that shuffles and has Check shows Next at its end, which asks for a tap", (t) => {
    const { run, pageOf } = setUp(t, wordFromImage(1));
    run("--pages", "1", "--check-button", "--write");
    assert.equal(
        attr(pageOf(1), "data-game-buttons-attention"),
        "gentle-pulse",
    );
});

test("a heading that nobody has edited yet gets a paragraph", (t) => {
    const { run, read } = setUp(
        t,
        wordFromImage(1).replace(
            /<p>Choose<\/p>/,
            "Choose the word\n          ",
        ),
    );
    assert.match(read(), />Choose the word\n/);
    run("--pages", "1", "--write");
    assert.match(read(), /><p>Choose the word<\/p><\/div>/);
});

test("a second run finds nothing to do", (t) => {
    const { run, read } = setUp(t, quiz(1, [answer({ en: "a" }, true)]));
    run("--pages", "1", "--write");
    const once = read();
    const again = run("--pages", "1", "--write");
    assert.equal(again.code, 0);
    assert.match(again.out, /Nothing to do/);
    assert.equal(read(), once);
});

test("--check-button brings Bloom's own way, with its faces for right and wrong", (t) => {
    const { run, pageOf } = setUp(
        t,
        quiz(1, [answer({ en: "a" }, true), answer({ en: "b" })]),
    );
    run("--pages", "1", "--check-button", "--write");
    const page = pageOf(1);
    assert.equal(attr(page, "data-game-settings"), undefined);
    assert.equal(attr(page, "data-game-buttons-attention"), undefined);
    assert.equal(all(page, (n) => has(n, "drag-item-correct")).length, 1);
    assert.equal(all(page, (n) => has(n, "drag-item-wrong")).length, 1);
});

for (const [name, page, reason] of [
    [
        "no right answer",
        quiz(1, [answer({ en: "a" })]),
        /none of its answers is marked as right/,
    ],
    [
        "a speech bubble on the picture",
        wordFromImage(
            1,
            kCropped,
            `<div class="bloom-canvas-element">${words("Bubble-style", { en: "Hi" })}</div>`,
        ),
        /more or less on it|lies over one of its pictures/,
    ],
    [
        "a picture in the form of an older Bloom",
        wordFromImage(1).replace(
            canvas(kCropped),
            `<div class="bloom-imageContainer">${kCropped}</div>`,
        ),
        /Have Bloom finish the book first/,
    ],
])
    test(`a page with ${name} is left alone, and the others are converted`, (t) => {
        const { run, pageOf } = setUp(
            t,
            page,
            quiz(2, [answer({ en: "a" }, true)]),
        );
        const { code, out } = run("--pages", "1,2", "--write");
        assert.equal(code, 3);
        assert.match(out, reason);
        assert.notEqual(attr(pageOf(1), "data-activity"), "multiple-choice");
        assert.equal(attr(pageOf(2), "data-activity"), "multiple-choice");
    });
