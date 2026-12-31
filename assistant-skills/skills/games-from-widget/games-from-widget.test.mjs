// Run with: node --test assistant-skills/skills/games-from-widget/games-from-widget.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { all, attr, has, parseBook, rawText } from "../../tools/lib/books.mjs";
import {
    checkUsage,
    fakePng,
    kCredit,
    makeCollection,
    page,
    runCli,
} from "../../tools/lib/testing.mjs";
import { checkBook } from "../../tools/validate/lib/check-book.mjs";
import { withBrowser } from "../../tools/pictures/browser.mjs";
import { kPlayOptions, openWidget } from "../../tools/pictures/player.mjs";
import { isForPrinter } from "../../tools/lib/pictures.mjs";
import { bloomFonts, findGm } from "../../tools/lib/installed-bloom.mjs";
import { recognize } from "./convert-widget.mjs";
import { fitResults, withoutBoard } from "./fit-words.mjs";
import {
    chooseThemes,
    slugOf,
    themeFrom,
    writeThemeRule,
} from "./make-theme.mjs";
import { findTroubles, lettersInOrder } from "./other-languages.mjs";
import { marksOf, moveButtons, placeButtons } from "./place-buttons.mjs";
import { chooseButtonColors, clearShare, colorsIn } from "./button-colors.mjs";
import { rgbOf, toLab } from "../../tools/lib/colors.mjs";
import { contrastRatio } from "../../tools/lib/theme-contrast.mjs";
import { findSameRules, tellDifferences } from "./read-rules.mjs";
import {
    describeSlide,
    dialogRequestsFor,
    planSlide,
    readSlides,
    readWords,
    requestsFor,
} from "./read-presenter.mjs";

// ---- ActivePresenter ----

let nextId = 1;
const thing = (k, name, box, more = {}, state = {}) => ({
    i: nextId++,
    k,
    n: name,
    s: [{ w: [{ r: box }], ...state }],
    ...more,
});
const words = (text, css = "font-size:32px;color:#000000;") => ({
    t: [`<p>${text}</p>`, css],
});
const text = (name, box, inside = name, more) =>
    thing(0, name, box, more, words(inside));
const onClick = (...actions) => ({ e: { l: [[3, actions]] } });
const submit = () =>
    thing(
        10,
        "Check",
        [1100, 640, 120, 50],
        onClick([19, [0, 0]]),
        words("Check"),
    );
const kPiece = { dd: [0, 1] };
const place = (rights, box, more = {}) =>
    thing(0, "Drop", box, {
        dd: [0, 100, 255, 1, 4, 1, 1, 1],
        e: { v: rights.map((o) => o.i), ...more },
    });
const question = (t, kids, e = {}) => ({
    ...thing(21, "Question", [0, 0, 1280, 720]),
    t,
    e: {
        a: 2,
        f: 17,
        l: [
            [
                23,
                [
                    [26, [10, 1]],
                    [38, ["yes"]],
                ],
            ],
            [
                24,
                [
                    [38, ["last"], [[0, 3, 3, [-1]]]],
                    [38, ["again"], [[0, 3, 5, [-1]]]],
                ],
            ],
        ],
        ...e,
    },
    cc: kids,
});
const slide = (name, cc, more = {}) => ({ i: nextId++, at: name, cc, ...more });
const dialog = (fbi, says) => ({
    fbi,
    cc: [text("Title", [400, 200, 300, 60], says)],
});

/** A folder with a widget of these slides. */
function widgetOf(t, slides, more = {}) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-widget-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    fs.mkdirSync(path.join(folder, "resources"));
    for (const name of [
        "res_10.m4a",
        "res_11.m4a",
        "res_12.mp3",
        "res_20.png",
        "res_21.png",
        "res_22.png",
    ])
        fs.writeFileSync(path.join(folder, "resources", name), "");
    const data = {
        v: "9.3.0",
        slides,
        feedbacks: [
            dialog("yes", "Good"),
            dialog("last", "Over"),
            dialog("again", "Once more"),
        ],
        ...more,
    };
    fs.writeFileSync(
        path.join(folder, "rlprez.js"),
        `var d = ${JSON.stringify(data)};`,
    );
    fs.writeFileSync(path.join(folder, "index.html"), "<html></html>");
    return folder;
}
/** Plans the first slide, as if the browser had found each thing where the file says. */
function plan(t, cc, more) {
    const show = readSlides(widgetOf(t, [slide("Slide 1", cc)], more));
    const [first] = show.slides;
    const objects = first.objects.map(({ o }) => ({
        label: "",
        shows: !o.isHidden,
        box: o.s[0].w[0].r,
    }));
    return planSlide(show, first, { picture: "slide-1.png", objects }, "work");
}
const only = (plan, test) => plan.page.items.filter(test);

test("things to drag: what belongs where, a wrong piece, the tries, the sounds and what is said after an answer", (t) => {
    const [cat, dog, cow] = ["cat", "dog", "cow"].map((n, i) =>
        text(n, [i * 100, 400, 80, 40], n, kPiece),
    );
    const { page, problems } = plan(t, [
        text("Title", [0, 0, 900, 60], "Match them"),
        question(6, [
            cat,
            dog,
            cow,
            place([cat], [0, 100, 90, 90]),
            place([dog], [100, 100, 90, 90]),
        ]),
        submit(),
    ]);
    assert.equal(page.kind, "drag");
    assert.deepEqual(page.settings, {
        allowTriesPerTask: 2,
        tryAgainKeepsPlayersWork: true,
        offerShowAnswer: false,
        shuffleOptions: true,
    });
    const pieces = page.items.filter((i) => i.piece);
    assert.deepEqual(
        pieces.map((p) => p.text[0]),
        ["cat", "dog", "cow"],
    );
    const places = page.items.filter((i) => i.place).map((i) => i.place);
    assert.deepEqual(
        places,
        pieces.slice(0, 2).map((p) => p.piece),
    );
    assert.match(page.sounds.right, /res_10\.m4a$/);
    assert.equal(page.sounds.wrong, "none");
    // Bloom has one message for a wrong answer, so it is the one that lets the reader try again.
    assert.deepEqual(
        page.results.map((r) => [r.text[0], r.shows]),
        [
            ["Good", "right"],
            ["Once more", "wrong"],
        ],
    );
    assert.deepEqual(problems, []);
});

test("places that take any of several pieces share an id, and a place for nothing asks for no piece", (t) => {
    const letters = ["e", "g", "e"].map((n, i) =>
        text(n, [i * 100, 400, 80, 40], n, kPiece),
    );
    const [e1, g, e2] = letters;
    const planned = plan(t, [
        question(6, [
            ...letters,
            place([e1, e2], [0, 100, 90, 90]),
            place([g], [100, 100, 90, 90]),
            place([e2, e1], [200, 100, 90, 90]),
            place([], [300, 100, 90, 90]),
        ]),
        submit(),
    ]);
    const [a, b, c] = only(planned, (i) => i.piece).map((i) => i.piece);
    assert.equal(a, c);
    assert.notEqual(a, b);
    const places = only(planned, (i) => i.place);
    assert.deepEqual(
        places.slice(0, 3).map((i) => [i.place, i.count]),
        [
            [a, undefined],
            [b, undefined],
            [a, undefined],
        ],
    );
    assert.equal(places[3].count, 0);
});

test("a piece that is right in any of more places than there are pieces gets one large place", (t) => {
    const cat = text("cat", [0, 400, 80, 40], "cat", kPiece);
    const dog = text("dog", [100, 400, 80, 40], "dog", kPiece);
    const planned = plan(t, [
        question(6, [
            cat,
            dog,
            place([cat], [0, 100, 90, 90]),
            place([cat], [0, 200, 90, 90]),
            place([dog], [300, 100, 90, 90]),
        ]),
        submit(),
    ]);
    const [large, usual] = only(planned, (i) => i.place);
    assert.deepEqual([large.box, large.holds], [[0, 100, 90, 190], "any"]);
    assert.equal(usual.holds, undefined);
});

test("without a button to submit, a drop is judged at once, and what the drop shows comes with the right answer", (t) => {
    const cat = text("cat", [0, 400, 80, 40], "cat", kPiece);
    const star = thing(
        2,
        "Star",
        [500, 100, 90, 90],
        { isHidden: true },
        { im: [20, 0] },
    );
    const { page, problems } = plan(t, [
        question(6, [
            cat,
            place([cat], [0, 100, 90, 90], {
                l: [
                    [
                        29,
                        [
                            [27, [star.i, 0, [202, 0, 1]]],
                            [26, [11, 1]],
                        ],
                    ],
                ],
            }),
        ]),
        star,
    ]);
    assert.equal(page.settings.showCheckButton, false);
    assert.equal(page.settings.allowTriesPerTask, undefined);
    assert.match(page.sounds.right, /res_11\.m4a$/);
    assert.deepEqual(
        page.results
            .filter((r) => r.shows === "right")
            .map((r) => path.basename(r.image)),
        ["res_20.png"],
    );
    assert.deepEqual(problems, []);
});

test("choosing: one or several right answers", (t) => {
    for (const [type, mode, count] of [
        [1, "single", 1],
        [3, "single", 1],
        [2, "multiple", 2],
    ]) {
        const answers = ["a", "b", "c"].map((n, i) =>
            thing(18, n, [0, 100 + i * 50, 200, 40], {}, words(n)),
        );
        const planned = plan(t, [
            question(type, answers, {
                v: answers.slice(0, count).map((o) => o.i),
            }),
            submit(),
        ]);
        assert.equal(planned.page.kind, "choose");
        assert.equal(planned.page.mode, mode);
        assert.deepEqual(
            only(planned, (i) => i.text).map((i) => i.answer),
            [true, count > 1, false],
        );
    }
});

test("words to put in order keep the author's order, and a label of two words stays together", (t) => {
    const labels = ["The big", "dog", "sleeps."].map((n, i) =>
        text(n, [i * 200, 500, 180, 60]),
    );
    const planned = plan(t, [question(5, labels), submit()]);
    assert.equal(planned.page.kind, "order");
    assert.equal(planned.page.items[0].order, "The\u00a0big dog sleeps.");
});

test("pictures to put in order become places in the author's order, with the pictures below", (t) => {
    const labels = [20, 21, 22].map((res, i) =>
        thing(
            0,
            `L${i}`,
            [i * 300, 200, 250, 250],
            {},
            { f: [3, res], ...words(".") },
        ),
    );
    const planned = plan(t, [question(5, labels), submit()]);
    assert.equal(planned.page.kind, "drag");
    const pieces = only(planned, (i) => i.piece);
    assert.deepEqual(
        only(planned, (i) => i.place).map((i) => i.place),
        pieces.map((i) => i.piece),
    );
    assert.ok(
        pieces.every(
            (p) => p.image && p.box[1] > 400 && p.box[1] + p.box[3] <= 640,
        ),
    );
});

test("typed answers keep every way of writing that is right", (t) => {
    const box = thing(8, "Entry", [100, 100, 200, 60], {
        e: { v: ["3", "3 ", "03"] },
    });
    const planned = plan(t, [question(4, [box]), submit()]);
    assert.deepEqual(
        [planned.page.kind, planned.page.items[0].value],
        ["type", "3|03"],
    );
});

test("an if of newer versions counts as a condition", (t) => {
    const cat = text("cat", [0, 400, 80, 40], "cat", kPiece);
    const branch = (op, name) => [
        56,
        [[0, [[0, [0, 3, op, [-1]]]]], [[38, [name]]]],
    ];
    const { page } = plan(t, [
        question(6, [cat, place([cat], [0, 100, 90, 90])], {
            l: [
                [23, [[38, ["yes"]]]],
                [24, [branch(3, "last"), branch(5, "again")]],
            ],
        }),
        submit(),
    ]);
    assert.deepEqual(
        page.results.map((r) => r.text[0]),
        ["Good", "Once more"],
    );
});

test("a slide of the author's own rules has no page, and its rules are told in words", (t) => {
    const hidden = thing(
        2,
        "Coin",
        [10, 10, 50, 50],
        { isHidden: true },
        { im: [20, 0] },
    );
    const button = text(
        "Pay",
        [0, 300, 200, 60],
        "Pay",
        onClick(
            [33, [0, "Total", "5", 0]],
            [27, [hidden.i, 0, [200, 0, 0]], [[0, 0, 3, ["10", "Total", 0]]]],
        ),
    );
    const { page, rules } = plan(t, [hidden, button]);
    assert.equal(page, undefined);
    assert.match(
        rules,
        /"Coin", picture, picture res_20\.png, at 10, 10, 50, 50, hidden at first/,
    );
    assert.match(rules, /add "5": variable Total/);
    assert.match(rules, /show "Coin", if Total is "10"/);
});

/** A sum with a key to press, as a slide with rules of its own. `more` are other actions of the key. */
function sumSlide(
    t,
    first,
    second,
    { answer = first * second, more = [] } = {},
) {
    const slide = [
        text("Sum", [100, 280, 370, 140], `${first} x ${second} =`),
        text(`Key ${nextId}`, [870, 370, 110, 90], "1", {
            ...onClick(
                [33, [4, "Answer", String(answer), 0]],
                [
                    33,
                    [0, `Score${second}`, "1", 0],
                    [[0, 0, 3, ["Typed", "Answer", 1]]],
                ],
                ...more,
            ),
        }),
    ];
    return { name: `${first} x ${second}`, rules: plan(t, slide).rules };
}

test("slides that differ only in their values are rounds of one game, with a table of what differs", (t) => {
    const slides = [
        sumSlide(t, 2, 5),
        sumSlide(t, 3, 5),
        sumSlide(t, 3, 6, { answer: 19 }),
    ];
    const groups = findSameRules(slides);
    assert.equal(groups.length, 1);
    assert.deepEqual(
        groups[0].differences.map((d) => d.values),
        [
            ['"2 x 5 ="', '"3 x 5 ="', '"3 x 6 ="'],
            ['"10"', '"15"', '"19"'],
            ["Score5", "Score5", "Score6"],
        ],
        "the name of the key, another one on each slide, is no difference",
    );
    assert.deepEqual(groups[0].moved, []);
    assert.match(
        tellDifferences(groups[0]),
        /^3 x 6\t"3 x 6 ="\t"19"\tScore6$/m,
    );
});

test("a slide that does something more is not a round of the others", (t) => {
    const slides = [
        sumSlide(t, 2, 5),
        sumSlide(t, 3, 5, { more: [[7, []]] }),
        sumSlide(t, 4, 5),
    ];
    assert.deepEqual(
        findSameRules(slides).map((g) => g.slides.map((s) => s.name)),
        [["2 x 5", "4 x 5"], ["3 x 5"]],
    );
});

/** The game of Market Game: a button chooses the next word by a counter, and the box of the word shows a thing. */
function tapGame(wide) {
    const scenes = [20, 21].map((res, i) =>
        thing(
            2,
            `scene ${i}`,
            [i * 200, 300, 100, 80],
            { isHidden: true },
            { im: [res, 0] },
        ),
    );
    const is = (value, variable = "Word") => [[0, 0, 3, [value, variable, 0]]];
    const box = (name, i, scene) =>
        thing(
            0,
            name,
            [200 + i * wide, 560, 200, 130],
            onClick(
                [26, [10, 1], is(name)],
                [26, [11, 1], [[0, 0, 5, [name, "Word", 0]]]],
                [15, [scene?.i, 0, [202, 0, 1]], is(name)],
                [35, [12, 1], is(name)],
            ),
            { f: [3, 22] },
        );
    const group = {
        ...thing(21, "boxes", [0, 550, 1280, 170]),
        cc: [
            box("Mango", 0, scenes[1]),
            box("Nut", 1),
            box("Banana", 2, scenes[0]),
        ],
    };
    const play = thing(
        2,
        "Play",
        [1150, 590, 100, 100],
        onClick(
            [33, [4, "Word", "Banana", 0], is("1", "Turn")],
            [33, [4, "Word", "Mango", 0], is("2", "Turn")],
        ),
        { im: [20, 0] },
    );
    return [
        group,
        ...scenes,
        play,
        text("Shown", [400, 50, 400, 80], "%Word%"),
    ];
}
test("the game of tapping the picture of a word keeps the order of the words, and which picture is of which", (t) => {
    const planned = plan(t, tapGame(210));
    const { page } = planned;
    assert.equal(page.script, "tap-picture.js");
    assert.equal(page.tasks.length, 2);
    const byRole = (role) => page.items.find((i) => i.role === role);
    assert.deepEqual(
        [byRole("word-1").text[0], byRole("word-2").text[0]],
        ["Banana", "Mango"],
    );
    assert.match(byRole("scene-1").image, /res_20\.png$/);
    assert.deepEqual(
        only(planned, (i) => i.role === "choice").map((i) => i.value),
        ["2", "0", "1"],
    );
    assert.match(page.sounds.wrong, /res_11/);
    assert.equal(only(planned, (i) => i.drawer).length, 0);
});
test("in the game of tapping pictures, these go after the last word and no earlier, also when the page does not have its tasks", async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-tap-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    fs.copyFileSync(
        fileURLToPath(new URL("./tap-picture.js", import.meta.url)),
        path.join(folder, "tap-picture.js"),
    );
    fs.writeFileSync(
        path.join(folder, "index.html"),
        `<div class="bloom-page">${["word-1", "word-2", "word-box", "play"].map((role) => `<div data-game-role="${role}">${role}</div>`).join("")}${[1, 2].map((n) => `<div data-game-role="choice" data-game-value="${n}">choice</div>`).join("")}</div>
        <script type="module">
        import { startGame } from "./tap-picture.js";
        const page = document.querySelector(".bloom-page");
        const kept = {};
        const host = new Proxy({ keepAcrossTasks: () => kept }, { get: (own, name) => own[name] || (() => "") });
        window.answer = (word) => {
            const game = startGame(page, host, { word });
            page.querySelector('[data-game-role="play"]').click();
            page.querySelector('[data-game-value="' + word + '"]').click();
            game.stopGame();
            return page.querySelectorAll("[data-tap-over]").length;
        };
        </script>`,
    );
    await withBrowser(async (browser) => {
        const stage = await openWidget(
            browser,
            path.join(folder, "index.html"),
        );
        const answer = (word) => stage.tab.run((n) => window.answer(n), word);
        assert.equal(await answer(1), 0);
        assert.equal(await answer(2), 2);
        await stage.close();
    }, kPlayOptions);
});

test("pictures that run off the slide stand in a drawer", (t) => {
    const planned = plan(t, tapGame(500));
    const [drawer] = only(planned, (i) => i.drawer);
    assert.ok(drawer.box[2] <= 1280 && drawer.box[3] > 130);
    assert.ok(
        only(planned, (i) => i.role === "choice").every(
            (i) => i.in === drawer.drawer,
        ),
    );
});

test("slides that are drawn at random are all there once, and what only starts or ends is not", (t) => {
    const cat = text("cat", [0, 400, 80, 40], "cat", kPiece);
    const drawn = [1, 2, 3].map((n) =>
        slide(`Question ${n}`, [
            question(6, [cat, place([cat], [0, 100, 90, 90])]),
        ]),
    );
    const show = readSlides(
        widgetOf(
            t,
            [
                slide("Start", [text("Title", [0, 0, 500, 60])]),
                slide("a", undefined, { lp: 7 }),
                slide("b", undefined, { lp: 7 }),
                slide("End", []),
            ],
            { pools: { 7: drawn } },
        ),
    );
    assert.deepEqual(
        show.slides.map((s) => s.name),
        ["Start", "Question 1", "Question 2", "Question 3", "End"],
    );
    assert.deepEqual(show.slides.map(describeSlide).slice(0, 2), [
        "no question",
        "drag to places",
    ]);
    assert.deepEqual(
        requestsFor(show).map((r) => r.slide),
        drawn.map((s) => s.i),
    );
});

test("a row of pieces that runs past the edge of the slide stands in a drawer", (t) => {
    const pets = ["cat", "dog", "cow"].map((n, i) =>
        text(n, [i * 600, 500, 300, 80], n, kPiece),
    );
    const planned = plan(t, [
        question(6, [...pets, place([pets[0]], [0, 100, 300, 80])]),
        submit(),
    ]);
    const [drawer] = only(planned, (i) => i.drawer);
    assert.ok(drawer.box[0] + drawer.box[2] <= 1280);
    assert.ok(
        only(planned, (i) => i.piece).every((i) => i.in === drawer.drawer),
    );
    assert.ok(only(planned, (i) => i.place).every((i) => !i.in));
});

test("wooden puzzle pieces become Bloom's own, and a picture on a card keeps its shape", (t) => {
    const wood = (i) =>
        thing(2, `card ${i}`, [i * 320, 170, 230, 250], {}, { im: [20, 0] });
    const animal = (i) =>
        thing(
            2,
            `animal ${i}`,
            [i * 320 + 50, 220, 120, 80],
            {},
            { im: [21, 0] },
        );
    const tiles = ["cat", "dog"].map((n, i) =>
        thing(0, n, [i * 320, 520, 230, 120], kPiece, {
            ...words(n),
            f: [3, 22],
        }),
    );
    const planned = plan(t, [
        wood(0),
        wood(1),
        animal(0),
        animal(1),
        question(6, [
            ...tiles,
            ...tiles.map((o, i) => place([o], [i * 320 - 10, 350, 250, 190])),
        ]),
        submit(),
    ]);
    const parts = only(planned, (i) => i.puzzle);
    assert.deepEqual(parts.map((i) => i.puzzle).sort(), [
        "knob",
        "knob",
        "notch",
        "notch",
    ]);
    assert.ok(
        only(planned, (i) => i.image).every(
            (i) => /res_21/.test(i.image) && !i.isStretched,
        ),
        "the cards are Bloom's",
    );
});

const kDialog = [
    { rectangle: "#ffffff", box: [414, 230, 450, 248], shows: "wrong" },
    {
        text: ["Incorrecto"],
        look: { size: 40 },
        box: [649, 226, 191, 55],
        shows: "wrong",
    },
    {
        text: [
            "Lo siento, pero tu respuesta no es correcta esta vez. Vuelve a intentarlo tranquilamente.",
        ],
        look: { size: 30 },
        box: [640, 286, 200, 112],
        shows: "wrong",
    },
    { image: "cat.png", box: [426, 253, 209, 215], shows: "wrong" },
];
test("the box after an answer holds its heading, all its words and its picture, and covers no button", () => {
    for (const lower of [0, 200]) {
        const [frame, ...inside] = fitResults(
            kDialog.map((item) => ({
                ...item,
                box: [
                    item.box[0],
                    item.box[1] + lower,
                    item.box[2],
                    item.box[3],
                ],
            })),
            [1280, 720],
        );
        const end = (box, i) => box[i] + box[i + 2];
        for (const { box } of inside) {
            assert.ok(
                box[0] >= frame.box[0] + 10 && box[1] >= frame.box[1] + 10,
            );
            assert.ok(
                end(box, 0) <= end(frame.box, 0) - 10 &&
                    end(box, 1) <= end(frame.box, 1) - 10,
            );
        }
        const [heading, body] = inside
            .filter((i) => i.text)
            .sort((a, b) => a.box[1] - b.box[1]);
        assert.equal(heading.lines, 1);
        assert.ok(body.lines > 5 && body.box[1] >= end(heading.box, 1));
        assert.ok(frame.box[1] >= 0 && end(frame.box, 1) <= 720);
    }
});
test("what stands beside the box after an answer, or without a box, stays where it is", () => {
    const star = {
        image: "star.png",
        box: [900, 500, 100, 100],
        shows: "wrong",
    };
    assert.deepEqual(fitResults([...kDialog, star], [1280, 720]).at(-1), star);
    const free = kDialog.slice(1);
    assert.deepEqual(fitResults(free, [1280, 720]), free);
});

const kOnBoard = [
    { image: "board.png", box: [270, 210, 730, 245], shows: "right" },
    { image: "thumb.png", box: [330, 310, 180, 250], shows: "right" },
    {
        text: ["Correct!!"],
        look: { size: 56, align: "center" },
        box: [500, 215, 300, 80],
        shows: "right",
    },
    {
        text: ["Congratulations, your answer is correct."],
        look: { size: 24, align: "center" },
        box: [500, 300, 460, 60],
        shows: "right",
    },
];
test("words on a picture of a board get all the room that it has, and are told when a longer text would not fit", () => {
    const fitted = fitResults(kOnBoard, [1280, 720], 1.5);
    const body = fitted.find((i) => i.lines && /Congrat/.test(i.text[0]));
    assert.ok(
        body.box[0] >= 500 &&
            body.box[0] + body.box[2] <= 1000 &&
            body.box[1] + body.box[3] <= 455,
    );
    assert.ok(body.box[3] > 60 && body.hasRoom);
    const long = kOnBoard.map((i) =>
        i.text && i.look.size === 24
            ? { ...i, look: { size: 44, align: "center" } }
            : i,
    );
    const page = { items: [], results: fitResults(long, [1280, 720], 1.5) };
    assert.match(
        findTroubles(page).join(),
        /stands on a picture[\s\S]*--plain-results/,
    );
    const plain = fitResults(withoutBoard(long), [1280, 720], 1.5);
    assert.ok(
        plain[0].rectangle &&
            !plain.some((i) => i.image === "board.png") &&
            plain.some((i) => i.image === "thumb.png"),
    );
    assert.deepEqual(findTroubles({ items: [], results: plain }), []);
});
test("letter tiles are told to a translator's author, and can become letters to put in order", () => {
    const letters = [..."horse"];
    const page = {
        name: "p",
        kind: "drag",
        items: [
            { image: "horse.png", box: [700, 0, 300, 300] },
            ...letters.map((l, i) => ({
                text: [l],
                piece: `p${i}`,
                box: [((i * 3) % 5) * 130, 100, 120, 120],
                fill: "#2980bd",
            })),
            ...letters
                .map((_, i) => ({
                    place: `p${i}`,
                    box: [i * 130, 400, 120, 120],
                }))
                .reverse(),
        ],
    };
    const [trouble] = findTroubles(page);
    assert.match(trouble, /tile for each letter[\s\S]*--letters-in-order/);
    const ordered = lettersInOrder(page);
    assert.deepEqual([ordered.kind, ordered.items.length], ["order", 2]);
    assert.equal(ordered.items[1].order, "h o r s e");
    assert.deepEqual(findTroubles(ordered), []);
});
test("full tiles, typed words and speaking pictures are told, and what a translator can type is not", () => {
    const tile = (text, width) => ({
        text: [text],
        piece: "a",
        look: { size: 40 },
        box: [0, 0, width, 60],
    });
    const of = (...items) => findTroubles({ items }).join();
    assert.match(
        of(tile("demdem", 150)),
        /no room for longer words where "demdem"/,
    );
    assert.equal(
        of(tile("dog", 300), {
            text: ["A long title of a page"],
            box: [0, 0, 1200, 60],
        }),
        "",
    );
    assert.match(of({ role: "answer", value: "red" }), /type words/);
    assert.equal(of({ role: "answer", value: "12|012" }), "");
    assert.match(
        of({
            image: "cat.png",
            sound: "cat.mp3",
            piece: "a",
            box: [0, 0, 9, 9],
        }),
        /a picture has a sound/,
    );
});

test("the theme has the original's colors, and only what Bloom adds is made easier to see", () => {
    const theme = themeFrom({
        button: "#ffd24d",
        buttonText: "#355815",
        piece: "#ffe000",
        pieceText: "#000000",
        words: "#ffffff",
        box: "#ffffff",
    });
    assert.equal(theme["--game-draggable-bg-color"], "#ffe000");
    assert.notEqual(theme["--game-primary-color"], "#ffd24d");
    assert.equal(theme["--game-text-color"], "#000000");
    assert.equal(
        slugOf("4: Los Números, para niños y más cosas"),
        "los-numeros-para-ninos-y",
    );
});
test("pages that look alike share a theme, also with a game that was converted before, and it is written as the editor does", () => {
    const pages = (...colors) => ({
        pages: colors.map((c) => ({ colors: c })),
    });
    const [blue, red] = [
        { piece: "#2980bd", pieceText: "#ffffff" },
        { piece: "#af290c", pieceText: "#ffffff" },
    ];
    const first = pages(blue, { ...blue, button: "#355815" }, red, {});
    const { added } = chooseThemes(first, "", "My Book");
    assert.deepEqual(
        first.pages.map((p) => p.theme),
        ["my-book", "my-book", "my-book-2", "my-book"],
    );
    const css = [...added]
        .map(([name, theme]) => writeThemeRule(name, theme))
        .join("\n\n");
    assert.match(
        css,
        /^\.bloom-page\.game-theme-my-book \{\n {4}--game-[\w-]+: #[0-9a-f]{6};\n/,
    );
    const second = pages(
        { ...red, piece: "#ad280d" },
        { piece: "#00aa00", pieceText: "#000000" },
    );
    const later = chooseThemes(second, css, "My Book");
    assert.deepEqual(
        second.pages.map((p) => p.theme),
        ["my-book-2", "my-book-3"],
    );
    assert.deepEqual([...later.added.keys()], ["my-book-3"]);
});

test("words keep the marks of a part of them", () => {
    const read = readWords({
        s: [
            {
                t: [
                    '<p style="text-align:center">What comes <span style="color:#ff0000;font-weight:bold">next</span>?<br>Look &amp; see</p>',
                    "font-size:40px;color:rgb(0, 0, 0)",
                ],
            },
        ],
    });
    assert.deepEqual(read.lines, [
        ["What comes ", { text: "next", color: "#ff0000", bold: true }, "?"],
        "Look & see",
    ]);
    assert.deepEqual(
        [read.look.size, read.look.color, read.look.align],
        [40, "#000000", "center"],
    );
});

// ---- The tool, on a book ----

const kGames = fileURLToPath(
    new URL(
        "../../../src/content/templates/template books/Games/",
        import.meta.url,
    ),
);
const widgetPage = (number, folder) =>
    page(
        number,
        `<div class="bloom-widgetContainer"><iframe src="activities/${folder}/index.html"></iframe></div>`,
        {
            attributes: 'data-page="" data-activity="iframe"',
        },
    ).replace("A5Portrait", "Device16x9Landscape");

function setUp(t, html, more = {}, morePages = []) {
    const { root, makeBook } = makeCollection(t);
    const games = path.join(
        root,
        "bloom/browser/templates/template books/Games",
    );
    fs.mkdirSync(games, { recursive: true });
    for (const entry of fs.readdirSync(kGames, { withFileTypes: true }))
        if (entry.isFile())
            fs.copyFileSync(kGames + entry.name, path.join(games, entry.name));
    fs.writeFileSync(path.join(games, "Games2027.css"), "");
    const book = makeBook("Cat", {
        pages: [widgetPage(1, "berries"), page(2, ""), ...morePages],
        head: '<meta name="maintenanceLevel" content="14"/><style title="userModifiedStyles">.a-style { color: red }</style>',
        files: { "activities/berries/index.html": html, ...more },
    });
    const work = path.join(root, "work");
    fs.mkdirSync(work);
    const read = () => fs.readFileSync(path.join(book, "Cat.htm"), "utf8");
    const run = (...args) =>
        runCli(import.meta.url, "./convert-widget.mjs", [book, ...args], {
            BLOOM_FOLDER: path.join(root, "bloom"),
        });
    return { book, work, read, run };
}

test("convert-widget: usage", () =>
    checkUsage(import.meta.url, "./convert-widget.mjs"));

test("a simulation is declined, and a page made by hand is left to the AI", (t) => {
    const { book } = setUp(t, "<html><title>PhET sim</title></html>");
    const file = path.join(book, "activities/berries/index.html");
    assert.equal(recognize(file).isHopeless, true);
    fs.writeFileSync(file, "<html><p>Drag the ball</p></html>");
    const { kind, isHopeless } = recognize(file);
    assert.deepEqual([kind, isHopeless], ["other", undefined]);
    assert.equal(
        recognize(path.join(book, "activities/none/index.html")).kind,
        "missing",
    );
});

test("an H5P game is told by its name, with where its questions are, and is left to the AI", (t) => {
    const { book, work, run } = setUp(
        t,
        `<script>${" ".repeat(300000)}H5PIntegration = {"contents":{}};</script>`,
        {
            "activities/plums/index.html": "<html></html>",
            "activities/plums/quiz/h5p.json": "{}",
            "activities/plums/quiz/content/content.json": "{}",
            "activities/plums/quiz/H5P.Quiz/quiz.js": "",
        },
        [widgetPage(3, "plums")],
    );
    const { out } = run("--list");
    const [inOneFile, inFolder] = out.split(/^(?=page 3)/m);
    assert.match(
        inOneFile,
        /^page 1 .*: an H5P game\n.*the JSON after "H5PIntegration =" in .*berries.index\.html\. .*write a plan \(plan\.md\)/,
    );
    assert.match(
        inFolder,
        /^page 3 .*: an H5P game\n.* in .*quiz.content.content\.json\. .*write a plan \(plan\.md\)/,
    );
    const { code, err } = run("--page", "1", "--work", work, "--write");
    assert.equal(code, 1);
    assert.match(err, /has an H5P game\. .* Write a plan \(plan\.md\)/);

    // Words about H5P, or a file with one of its names, are not enough.
    const file = path.join(book, "activities/plums/index.html");
    fs.writeFileSync(file, "<p>Made with H5P</p>");
    fs.rmSync(path.join(path.dirname(file), "quiz/h5p.json"));
    assert.match(recognize(file).name, /^a web page made by hand/);
});

test("words of a game do not make it one of another program", (t) => {
    const { book } = setUp(t, "");
    const file = path.join(book, "activities/berries/index.html");
    const nameFor = (html) => {
        fs.writeFileSync(file, html);
        return recognize(file);
    };
    for (const words of [
        "The prophet Elijah",
        "Construct 3 sentences",
        "Our community website: communityweb.org",
        "Articulate each sound, and see the particulates",
        "The captivated crowd",
        "Taxispringen",
    ]) {
        const { name, isHopeless } = nameFor(`<html><p>${words}</p></html>`);
        assert.match(name, /^a web page made by hand/, words);
        assert.equal(isHopeless, undefined, words);
    }
    for (const [html, program] of [
        ["<script>window.phet = {}</script>", "PhET"],
        ['<a href="https://phet.colorado.edu">', "PhET"],
        ['<script src="scripts/c3runtime.js">', "Construct"],
        ['<meta name="generator" content="Construct 3">', "Construct"],
        ['<script src="Build/UnityLoader.js">', "Unity"],
        ['dataUrl: "Build/web.data.unityweb"', "Unity"],
        [
            "<!-- Created using Storyline 360 - http://www.articulate.com -->",
            "Storyline",
        ],
        ['<script src="assets/js/CPM.js">', "Captivate"],
        ["<script>iSpringPlayer.start()</script>", "iSpring"],
    ])
        assert.ok(nameFor(html).name.includes(program), html);
});

/** The files of an ActivePresenter widget with one question to choose an answer, and as much of its player as the tool asks. */
function quizWidget(folder, wrong) {
    const answers = [wrong, "Red"].map((says, i) =>
        thing(18, says, [100, 200 + i * 100, 400, 60], {}, words(says)),
    );
    const asks = question(1, answers, { v: [answers[1].i] });
    const check = submit();
    const quiz = slide("Slide 1", [asks, check]);
    const data = { v: "9.3.0", slides: [quiz], feedbacks: [] };
    const drawn = [asks, ...answers, check].map((o, i) => {
        const [x, y, w, h] = o.s[0].w[0].r;
        return `<div class="ap-ctrl" id="thing-${i}" style="left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px"></div>`;
    });
    return {
        [`activities/${folder}/resources/res_1.png`]: "",
        [`activities/${folder}/rlprez.js`]: `var d = ${JSON.stringify(data)};`,
        [`activities/${folder}/index.html`]: `<!DOCTYPE html><style>* { margin: 0 } div { position: absolute }</style>
            <div><div class="ap-slide" style="width: 1280px; height: 720px"></div>${drawn.join("")}</div>
            <script>AtomiAP = { presentations: { quiz: { slideId: () => ${quiz.i}, showSlideById() {} } } };</script>`,
    };
}

test("a second widget page with the same work folder gets a plan of its own, and the pages of the first stay", (t) => {
    const { book, work, read, run } = setUp(
        t,
        "",
        { ...quizWidget("berries", "Blue"), ...quizWidget("plums", "Purple") },
        [widgetPage(3, "plums")],
    );
    const convert = (number) => {
        const { code, out, err } = run(
            "--page",
            number,
            "--work",
            work,
            "--write",
        );
        assert.equal(code, 0, err);
        return out;
    };
    const pages = () =>
        all(parseBook(read()), (n) => has(n, "bloom-page")).map((n) => [
            attr(n, "id"),
            rawText(n),
        ]);
    convert("1");
    // The person changes a word.
    const file = path.join(book, "Cat.htm");
    fs.writeFileSync(file, read().replace(">Blue<", ">Azure<"));
    const before = pages();
    assert.ok(before[1][1].includes("Azure"));

    assert.match(convert("page-3"), /not of page \d+, so it stays/);
    const after = pages();
    assert.equal(after.length, before.length + 1);
    assert.deepEqual(after.slice(0, before.length), before);
    assert.ok(after.at(-1)[1].includes("Purple"));

    // Each is built again in its place, from its own plan.
    assert.doesNotMatch(convert("page-3"), /so it stays/);
    convert("page-1");
    assert.deepEqual(
        pages().map(([id]) => id),
        after.map(([id]) => id),
    );

    const plan = path.join(work, "plan.json");
    const wrong = run("--page", "page-3", "--plan", plan, "--write");
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /This plan is of another page/);
});

test("a text with another sound in the plan plays that one when the page is built again", (t) => {
    const { book, work, read, run } = setUp(t, "<html></html>");
    const plan = path.join(work, "plan.json");
    const soundAfterBuilding = (sound) => {
        const made = fs.existsSync(plan)
            ? JSON.parse(fs.readFileSync(plan, "utf8"))
            : {
                  from: [1280, 720],
                  pages: [
                      {
                          name: "one",
                          kind: "page",
                          items: [{ text: "Hello", box: [0, 0, 300, 60] }],
                      },
                  ],
              };
        made.pages[0].items[0].sound = sound;
        fs.writeFileSync(plan, JSON.stringify(made));
        const { code, err } = run("--page", "1", "--plan", plan, "--write");
        assert.equal(code, 0, err);
        const [text] = all(parseBook(read()), (n) => has(n, "audio-sentence"));
        return fs.readFileSync(
            path.join(book, "audio", `${attr(text, "id")}.mp3`),
            "utf8",
        );
    };
    fs.writeFileSync(path.join(work, "a.mp3"), "first");
    fs.writeFileSync(path.join(work, "b.mp3"), "second");
    assert.equal(soundAfterBuilding("a.mp3"), "first");
    assert.equal(soundAfterBuilding("b.mp3"), "second");
    assert.equal(soundAfterBuilding("a.mp3"), "first");
});

test("the new pages come after the old one, which stays as it is, and building again replaces them", (t) => {
    const files = quizWidget("berries", "Blue");
    const { book, work, read, run } = setUp(t, "", files);
    const old = read();
    assert.match(
        run("--list").out,
        /page 1 .*ActivePresenter 9\.3\.0\n {3}this tool converts: 1 × /,
    );
    const args = ["--page", "1", "--work", work];
    assert.equal(run(...args).code, 0);
    assert.equal(read(), old, "a dry run changes nothing");

    const { code, err } = run(...args, "--write");
    assert.equal(code, 0, err);
    const pages = () => all(parseBook(read()), (n) => has(n, "bloom-page"));
    const ids = pages().map((p) => attr(p, "id"));
    assert.equal(ids.length, 3);
    assert.deepEqual([ids[0], ids[2]], ["page-1", "page-2"]);
    assert.ok(
        read().includes(widgetPage(1, "berries")),
        "the old page is the same",
    );
    for (const [name, content] of Object.entries(files))
        assert.equal(fs.readFileSync(path.join(book, name), "utf8"), content);
    const [, first] = pages();
    assert.equal(attr(first, "data-activity"), "multiple-choice");
    assert.deepEqual(
        all(first, (n) => has(n, "game-choice")).map((n) => [
            rawText(n).trim(),
            has(n, "game-choice-correct"),
        ]),
        [
            ["Blue", false],
            ["Red", true],
        ],
    );
    assert.ok(
        all(first, (n) => has(n, "bloom-editable") && rawText(n).trim()).every(
            (n) => attr(n, "lang") === "en",
        ),
    );
    assert.deepEqual(
        checkBook(book).findings.filter(
            (f) => f.severity === "error" && JSON.stringify(f).includes(ids[1]),
        ),
        [],
    );

    const plan = path.join(work, "plan.json");
    fs.writeFileSync(
        plan,
        fs.readFileSync(plan, "utf8").replace('"Blue"', '"Green"'),
    );
    assert.equal(run("--page", "1", "--plan", plan, "--write").code, 0);
    assert.deepEqual(
        pages().map((p) => attr(p, "id")),
        ids,
    );
    assert.match(rawText(pages()[1]), /Green/);
});

test("a plan's pictures keep their file and credit, and two files of one name are two", (t) => {
    const { book, work, read, run } = setUp(t, "<html></html>");
    for (const [name, credit] of [
        ["a", kCredit],
        ["b", undefined],
    ]) {
        fs.mkdirSync(path.join(work, name));
        fs.writeFileSync(
            path.join(work, name, "Sun.png"),
            fakePng(name === "a" ? 10 : 20, name === "a" ? 10 : 20, credit),
        );
    }
    const plan = path.join(work, "plan.json");
    const item = (name, more) => ({
        image: `${name}/Sun.png`,
        box: [10, 10, 100, 50],
        ...more,
    });
    fs.writeFileSync(
        plan,
        JSON.stringify({
            from: [1280, 720],
            pages: [
                {
                    name: "one",
                    kind: "drag",
                    next: "two",
                    settings: {},
                    items: [
                        item("a", { piece: "x", in: "row" }),
                        item("b", { piece: "y", in: "row" }),
                        { drawer: "row", box: [0, 0, 500, 150] },
                        { place: "x", box: [600, 10, 100, 100] },
                    ],
                },
                {
                    name: "two",
                    kind: "page",
                    items: [{ text: "Bye", box: [0, 0, 100, 40], goTo: "one" }],
                },
            ],
        }),
    );
    const { code, err, out } = run("--page", "1", "--plan", plan, "--write");
    assert.equal(code, 0, err + out);
    const bytes = (name) => fs.readFileSync(path.join(book, name));
    assert.deepEqual(
        bytes("sun.png"),
        fs.readFileSync(path.join(work, "a/Sun.png")),
    );
    assert.deepEqual(
        bytes("sun-2.png"),
        fs.readFileSync(path.join(work, "b/Sun.png")),
    );
    const [, one, two] = all(parseBook(read()), (n) => has(n, "bloom-page"));
    const [img] = all(
        one,
        (n) => n.tagName === "img" && attr(n, "src") === "sun.png",
    );
    assert.deepEqual(
        [attr(img, "data-creator"), attr(img, "data-license")],
        ["Ana & Bo", "cc-by"],
    );
    assert.equal(
        JSON.parse(attr(one, "data-game-settings")).goToPageWhenFinished,
        attr(two, "id"),
    );
    assert.equal(
        attr(all(two, (n) => attr(n, "data-href"))[0], "data-href"),
        `#${attr(one, "id")}`,
    );
    const names = all(
        one,
        (n) => has(n, "game-drawer") || attr(n, "data-in-drawer"),
    ).map((n) => attr(n, "data-drawer-order") ?? "drawer");
    assert.deepEqual(names, ["drawer", "1", "2"]);
    assert.deepEqual(
        checkBook(book).findings.filter((f) => f.rule === "game/drawer"),
        [],
    );
});

test("the tool gives the pages a theme with the original's colors, and warns of what cannot be translated only where others translate", (t) => {
    const convert = (lang, look) => {
        const { book, work, read, run } = setUp(t, "<html></html>");
        if (look)
            fs.writeFileSync(
                path.join(book, "appearance.json"),
                JSON.stringify({ cssThemeName: look }),
            );
        const plan = path.join(work, "plan.json");
        const tile = (l, i) => ({
            text: [l],
            piece: `p${i}`,
            box: [i * 130, 100, 120, 120],
            fill: "#af290c",
            color: "#ffffff",
        });
        const items = [..."dog"].flatMap((l, i) => [
            tile(l, i),
            { place: `p${i}`, box: [i * 130, 400, 120, 120] },
        ]);
        const colors = { piece: "#af290c", pieceText: "#ffffff" };
        fs.writeFileSync(
            plan,
            JSON.stringify({
                from: [1280, 720],
                pages: [
                    { name: "one", kind: "drag", settings: {}, items, colors },
                ],
            }),
        );
        const { code, err, out } = run(
            ...["--page", "1", "--plan", plan, "--lang", lang, "--write"],
        );
        assert.equal(code, look ? 3 : 0, err + out);
        const css = fs.readFileSync(
            path.join(book, "customBookStyles2.css"),
            "utf8",
        );
        return { out, css, html: read() };
    };
    const english = convert("en");
    const [, theme] = /\.game-theme-([\w-]+) \{/.exec(english.css);
    assert.match(english.css, /--game-draggable-bg-color: #af290c;/);
    assert.ok(english.html.includes(`game-theme-${theme}`));
    assert.ok(!/background-color:\s*#af290c/i.test(english.html));
    assert.match(english.out, /~ one: readers spell a word with a tile/);
    assert.doesNotMatch(english.out, /old look/);
    assert.match(english.html, /data-page-number="2"/);
    assert.match(english.out, /one: page 2, drag, page id /);
    assert.doesNotMatch(convert("kqq").out, /~/);
    assert.match(
        convert("en", "legacy-5-6").out,
        /! The book has Bloom's old look/,
    );
});

test("the picture that starts a game pulses, and no other, unless the plan says so", (t) => {
    const { work, read, run } = setUp(t, "<html></html>");
    fs.writeFileSync(path.join(work, "Sun.png"), fakePng(10, 10));
    const plan = path.join(work, "plan.json");
    const items = [
        { role: "play" },
        { role: "choice" },
        { role: "go" },
        { role: "play", value: "still", attention: false },
    ].map((more) => ({ image: "Sun.png", box: [10, 10, 100, 100], ...more }));
    const pages = [{ name: "one", kind: "page", items }];
    fs.writeFileSync(plan, JSON.stringify({ from: [1280, 720], pages }));
    const { code, err, out } = run("--page", "1", "--plan", plan, "--write");
    assert.equal(code, 0, err + out);
    const book = parseBook(read());
    assert.equal(all(book, (n) => attr(n, "data-game-role")).length, 4);
    const asking = all(book, (n) => attr(n, "data-get-attention"));
    assert.deepEqual(
        asking.map((n) => [
            attr(n, "data-game-role"),
            attr(n, "data-get-attention"),
        ]),
        [["play", "gentle-pulse"]],
    );
});

const kPage = { screen: [1280, 720], size: { width: 672, height: 378 } };
const placed = (page, longer) => {
    const found = placeButtons({ items: [], ...page }, { ...kPage, longer });
    return { ...found, marks: marksOf(found.places, kPage.size) };
};
const kLowerRight = [1049, 633, 165, 52];
test("Bloom's buttons come where the original had its own, and else stay in their corner", () => {
    assert.deepEqual(placed({}).marks, {});
    assert.deepEqual(placed({ buttons: kLowerRight }).marks, {
        "data-game-buttons": "right 5.16% bottom 3.71%",
    });
    assert.match(
        placed({ buttons: [20, 20, 160, 60] }).marks["data-game-buttons"],
        /^left .* top /,
    );
    assert.match(
        placed({ buttons: [560, 640, 160, 60] }).marks["data-game-buttons"],
        /^center 50% bottom /,
    );
});
test("the buttons make way for a piece, a place and longer words, and hop only when nothing near is free", () => {
    const beside = [650, 640, 170, 60]; // free for English words, and not for longer ones
    const page = {
        buttons: kLowerRight,
        items: [{ place: "a", box: beside }],
    };
    assert.deepEqual(placed(page).covers, []);
    assert.equal(
        placed(page).marks["data-game-buttons"],
        "right 5.16% bottom 3.71%",
    );
    const longer = placed(page, 1.5);
    assert.deepEqual(longer.covers, []);
    assert.deepEqual(Object.keys(longer.marks), ["data-game-buttons"]);
    assert.notEqual(
        longer.marks["data-game-buttons"],
        "right 5.16% bottom 3.71%",
    );
    // A piece that nobody placed is gone after an answer, so the longer row may stand there.
    const pieces = { ...page, items: [{ piece: "a", box: beside }] };
    assert.equal(
        placed(pieces, 1.5).marks["data-game-buttons"],
        "right 5.16% bottom 3.71%",
    );
    // Only the lower right is free for the row after an answer.
    const top = placed({
        buttons: [1100, 40, 120, 50],
        items: [{ place: "b", box: [500, 0, 560, 300] }],
    });
    assert.match(top.marks["data-game-buttons"], /^right .* top /);
    assert.equal(
        top.marks["data-game-buttons-wrong"],
        "right 1.49% bottom 2.65%",
    );
    assert.deepEqual(top.covers, []);
    const full = placed({ items: [{ place: "c", box: [0, 0, 1280, 720] }] });
    assert.equal(full.covers.length, 1);
});
test("a message after an answer goes below buttons at the top, and above those at the bottom", () => {
    const box = (y) =>
        ["right", "wrong"].flatMap((shows) => [
            { rectangle: "#ffffff", box: [800, y, 400, 160], shows },
            {
                text: ["Good"],
                look: { size: 30 },
                box: [820, y + 40, 360, 60],
                shows,
            },
        ]);
    const frameOf = (page) => placed(page).results.find((i) => i.rectangle).box;
    const [, top] = frameOf({ buttons: [1080, 20, 160, 60], results: box(30) });
    assert.ok(top >= 80, `${top}`);
    const [, y, , height] = frameOf({
        buttons: [1080, 640, 160, 60],
        results: box(540),
    });
    assert.ok(y + height <= 640, `${y + height}`);
});
test("the buttons themselves have the place too, for older players", () => {
    const html = ["check", "try-again", "show-correct"]
        .map(
            (n) =>
                `<button class="${n}-button game-button" style="right: 10px; bottom: 10px">x</button>`,
        )
        .join("");
    const { places } = placed({ buttons: kLowerRight });
    const rightOf = (moved) =>
        [...moved.matchAll(/ right: ([^!]+) !/g)].map((m) => m[1]);
    assert.deepEqual(rightOf(moveButtons(html, places, kPage.size, true)), [
        "5.16%",
        "calc(5.16% + 60px)",
        "5.16%",
    ]);
    assert.deepEqual(rightOf(moveButtons(html, places, kPage.size, false)), [
        "5.16%",
        "5.16%",
    ]);
    assert.equal(moveButtons(html, {}, kPage.size, true), html);
});
test("a page that judges nothing has no buttons", (t) => {
    const { work, read, run } = setUp(t, "<html></html>");
    const plan = path.join(work, "plan.json");
    const items = [{ text: "Hello", box: [0, 0, 300, 60] }];
    const pages = [{ name: "one", kind: "page", buttons: kLowerRight, items }];
    fs.writeFileSync(plan, JSON.stringify({ from: [1280, 720], pages }));
    const { code, err, out } = run("--page", "1", "--plan", plan, "--write");
    assert.equal(code, 0, err + out);
    assert.match(read(), /data-game-script-uses="theme judges-nothing"/);
    assert.doesNotMatch(read(), /data-game-buttons/);
});

/** Colors as colorsIn gives them: { "#rrggbb": share }. */
const seen = (colors) =>
    Object.entries(colors).map(([hex, share]) => ({
        rgb: rgbOf(hex),
        lab: toLab(rgbOf(hex)),
        share,
    }));
const contrastOf = (a, b) => contrastRatio([...rgbOf(a), 1], [...rgbOf(b), 1]);
const far = (a, b) => {
    const [x, y] = [a, b].map((c) => toLab(rgbOf(c)));
    return Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);
};
const kMeadow = {
    "#0d5238": 0.4,
    "#579a3d": 0.4,
    "#ffb43c": 0.02,
    "#8d3190": 0.1,
};
test("the buttons get a color that stands out from what is behind them, with words that can be read", () => {
    for (const [behind, scene, own, piece] of [
        ["#8d3190", kMeadow, "#528db0", undefined],
        ["#ffffff", { "#ffffff": 0.8, "#2980bd": 0.1 }, "#2980bd", "#2980bd"],
        ["#2980bd", { "#2980bd": 0.6, "#fedb14": 0.01 }, "#f1503c", "#97bf1e"],
        ["#808080", { "#808080": 1 }, undefined, undefined],
    ]) {
        const { background, words, clear } = chooseButtonColors({
            behind: seen({ [behind]: 1 }),
            scenes: [seen(scene)],
            own,
            pieces: [piece],
            page: "#ffffff",
        });
        assert.equal(clear, 1);
        assert.ok(
            contrastOf(background, behind) >= 3,
            `${background} on ${behind}`,
        );
        assert.ok(
            contrastOf(words, background) >= 4.5,
            `${words} on ${background}`,
        );
        if (piece)
            assert.ok(
                far(background, piece) > 0.13,
                `${background} looks like ${piece}`,
            );
    }
});
test("the colors behind the buttons are those of that part of the scene", () => {
    const scene = {
        ...{ width: 4, height: 2, scale: 0.1 },
        pixels: Buffer.from([
            ...[255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255],
            ...[255, 0, 0, 255, 0, 0, 0, 0, 255, 250, 250, 250],
        ]),
    };
    const share = (box) =>
        colorsIn(scene, box).map((c) => [c.rgb.join(), c.share]);
    assert.deepEqual(share([0, 0, 20, 20]), [["255,0,0", 1]]);
    assert.deepEqual(share([20, 0, 20, 20]), [
        ["0,0,255", 0.75],
        ["250,250,250", 0.25],
    ]);
    assert.equal(clearShare("#ffffff", colorsIn(scene, [20, 0, 20, 20])), 0.75);
});
test("pages with other scenes behind the buttons get another theme only when no color is good on both", () => {
    const plan = () => ({
        pages: [1, 2].map(() => ({ colors: { button: "#2980bd" } })),
    });
    const look = (behind, scene = { [behind]: 1 }) => ({
        behind: seen({ [behind]: 1 }),
        scene: seen(scene),
        pieces: [],
    });
    const themesFor = (...looks) => {
        const p = plan();
        const { added } = chooseThemes(
            p,
            "",
            "Book",
            new Map(looks.map((l, i) => [p.pages[i], l])),
        );
        return [...added.values()].map(
            (t) => t["--game-control-button-bg-color"],
        );
    };
    assert.equal(themesFor(look("#ffffff"), look("#fff8e0")).length, 1);
    const [onDark, onWhite] = themesFor(look("#1e608d"), look("#ffffff"));
    assert.ok(
        contrastOf(onDark, "#1e608d") >= 3 &&
            contrastOf(onWhite, "#ffffff") >= 3,
    );
});

/** Builds one page of a plan in a new book, with the pictures that it names, and gives the page. */
function buildOne(t, page, pictures = {}) {
    const { work, read, run } = setUp(t, "<html></html>");
    for (const [name, bytes] of Object.entries(pictures))
        fs.writeFileSync(path.join(work, name), bytes);
    const plan = path.join(work, "plan.json");
    const pages = [{ name: "one", ...page }];
    fs.writeFileSync(plan, JSON.stringify({ from: [1280, 720], pages }));
    const { code, err, out } = run("--page", "1", "--plan", plan, "--write");
    assert.ok([0, 3].includes(code), err + out);
    return all(parseBook(read()), (n) => has(n, "bloom-page"))[1];
}
const kSun = { "Sun.png": fakePng(10, 10) };
test("a script that describes its rounds gets the button to edit them, and another does not", (t) => {
    const usesOf = (more) =>
        attr(
            buildOne(
                t,
                {
                    kind: "script",
                    script: "sums.js",
                    tasks: [{ values: { first: 2 } }],
                    items: [{ text: "Hello", box: [0, 0, 300, 60] }],
                },
                {
                    "sums.js":
                        'export function declareWhatGameNeeds() { return { expectTaskValues: { first: "number" }, canPlayWithCheckButton: true, canPlayWithoutCheckButton: false }; }\n' +
                        "export function startGame() { return {}; }\n" +
                        more,
                },
            ),
            "data-game-script-uses",
        );
    assert.equal(
        usesOf("export function describeRounds() { return {}; }"),
        "theme allowTriesPerTask rounds",
    );
    assert.equal(usesOf(""), "theme allowTriesPerTask");
});

const startOf = (page) => all(page, (n) => has(n, "bloom-canvas-button"))[0];
test("a start button is Bloom's own, in the colors of the theme, and its words can be translated", (t) => {
    const item = { image: "Sun.png", role: "play", box: [1100, 600, 100, 100] };
    const plain = startOf(buildOne(t, { kind: "page", items: [item] }, kSun));
    assert.ok(has(plain, "game-start-button"));
    assert.equal(attr(plain, "data-game-role"), "play");
    assert.equal(attr(plain, "data-game-button"), undefined);
    const [, width, height] = /width: ([\d.]+)px; height: ([\d.]+)px/.exec(
        attr(plain, "style"),
    );
    assert.equal(width, height);
    const [symbol] = all(plain, (n) => n.tagName === "img");
    assert.equal(attr(symbol, "src"), "game-start.svg");
    const worded = startOf(
        buildOne(t, {
            kind: "page",
            items: [{ start: true, text: "Go", box: item.box }],
        }),
    );
    assert.ok(!has(worded, "game-start-button"));
    const [words] = all(worded, (n) => has(n, "bloom-editable"));
    assert.equal(rawText(words).trim(), "Go");
    assert.equal(attr(worded, "data-get-attention"), "gentle-pulse");
});
test("a conflicting picture keeps its name and Start still matches the theme selector", (t) => {
    const items = [
        { image: "game-start.svg", box: [10, 10, 80, 80] },
        { role: "play", box: [1100, 600, 100, 100] },
    ];
    const page = buildOne(
        t,
        { kind: "page", items },
        {
            "game-start.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
        },
    );
    const images = all(page, (n) => n.tagName === "img");
    assert.ok(images.some((n) => attr(n, "src") === "game-start.svg"));
    const [symbol] = all(startOf(page), (n) => n.tagName === "img");
    assert.equal(attr(symbol, "src"), "2-game-start.svg");
});
test("a start button beside a question does not pulse, because there is more to do", (t) => {
    const items = [
        { start: true, text: "Go", box: [900, 600, 100, 80] },
        { text: "Yes", answer: true, box: [60, 160, 300, 60] },
    ];
    const start = startOf(buildOne(t, { kind: "choose", items }));
    assert.equal(attr(start, "data-get-attention"), undefined);
});
test("Next asks for attention only on a page that shows it", (t) => {
    const items = [{ text: "Yes", answer: true, box: [60, 160, 300, 60] }];
    const mark = (page) =>
        attr(buildOne(t, { items, ...page }), "data-game-buttons-attention");
    assert.equal(
        mark({ kind: "choose", settings: { allowTriesPerTask: 2 } }),
        "gentle-pulse",
    );
    assert.equal(
        mark({ kind: "choose", settings: { showCheckButton: false } }),
        undefined,
    );
    assert.equal(
        mark({ kind: "choose", settings: { shuffleOptions: true } }),
        "gentle-pulse",
    );
    assert.equal(
        mark({
            kind: "choose",
            settings: { showCheckButton: false, shuffleOptions: true },
        }),
        undefined,
    );
    assert.equal(
        mark({ kind: "page", settings: { goToPageWhenFinished: "page-2" } }),
        undefined,
    );
    assert.equal(mark({ kind: "page" }), undefined);
});
test("Bloom puts pictures in a drawer on cards, unless the plan says otherwise, and a plan's options stay", (t) => {
    const drawer = (options) => {
        const items = [
            { drawer: "row", box: [0, 400, 900, 150], options },
            {
                image: "Sun.png",
                in: "row",
                role: "choice",
                box: [10, 420, 100, 100],
            },
        ];
        const page = buildOne(t, { kind: "page", items }, kSun);
        return all(page, (n) => has(n, "game-drawer"))[0];
    };
    const said = (n) =>
        ["cards", "ends", "background"].map((o) => attr(n, `data-drawer-${o}`));
    assert.deepEqual(said(drawer({ background: "none" })), [
        undefined,
        undefined,
        "none",
    ]);
    assert.deepEqual(said(drawer({ cards: false, ends: "leave" })), [
        "false",
        "leave",
        undefined,
    ]);
});
test("in the game with a play button, Next covers no drawer between the words, and Play again may use its room at the end", () => {
    const play = [1151, 596, 105, 108];
    const page = (drawerEnd) => ({
        script: "tap-picture.js",
        buttons: play,
        items: [
            { role: "play", box: play },
            { drawer: "row", box: [198, 533, drawerEnd - 198, 174] },
            {
                role: "scene-1",
                image: "a.png",
                shows: "right",
                box: [900, 300, 200, 200],
            },
        ],
    });
    const free = placed(page(1080), 1.5);
    assert.deepEqual(free.covers, []);
    assert.equal(free.marks["data-game-buttons"], "right 1.88% bottom 4.96%");
    // A drawer that leaves no room beside it sends the row elsewhere.
    const elsewhere = placed(page(1270), 1.5);
    assert.deepEqual(elsewhere.covers, []);
    assert.notEqual(
        elsewhere.marks["data-game-buttons"],
        "right 1.88% bottom 4.96%",
    );
});
test("the row keeps a little room from what is near it, where there is any", () => {
    const above = { place: "a", box: [900, 540, 300, 90] }; // it ends 3 of the plan's pixels above the row
    const { marks, covers } = placed({ buttons: kLowerRight, items: [above] });
    assert.deepEqual(covers, []);
    const away = Number(/bottom ([\d.]+)%/.exec(marks["data-game-buttons"])[1]);
    const top = kPage.size.height * (1 - away / 100) - 36;
    assert.ok(top - (630 * 672) / 1280 >= 1.9, `${top}`);
});

// ---- how the new page looks beside the original ----

const isAlong = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2];
const isOnto = (a, b) =>
    isAlong(a, b) && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

/** Plans one slide, with `behind` as what several slides have behind them, and `more` measured of each thing by its name. */
function planLook(t, cc, { behind = [], more = {}, drawings, ...data } = {}) {
    const wallpaper = { b: { f: [3, 20], ct: behind } };
    const show = readSlides(
        widgetOf(t, [slide("Slide 1", cc, wallpaper)], data),
    );
    show.drawings = drawings;
    const [first] = show.slides;
    const objects = [...first.objects.map(({ o }) => o), ...behind].map(
        (o) => ({ label: "", shows: true, box: o.s[0].w[0].r, ...more[o.n] }),
    );
    const made = planSlide(
        show,
        first,
        { picture: "slide-1.png", objects },
        "work",
    );
    return { ...made, show };
}
const filled = (name, box, color = 0xffffffff, state = {}, more = {}) =>
    thing(0, name, box, more, { f: [1, color], ...state });
const answerTo = (text) =>
    question(1, [thing(18, text, [100, 200, 400, 60], {}, words(text))]);

test("a frame that stands behind several slides is in the picture behind the page, and its buttons are not", (t) => {
    const panel = filled("Panel", [72, 183, 1138, 466]);
    const leave = thing(2, "Exit", [10, 10, 50, 50], onClick([46]), {
        im: [21, 0],
    });
    const { page, show } = planLook(t, [answerTo("Yes")], {
        behind: [panel, leave],
    });
    assert.equal(page.background, path.join("work", "slide-1.png"));
    const [{ hide }] = requestsFor(show);
    const own = show.slides[0].objects.length;
    assert.ok(hide.includes(own + 1) && !hide.includes(own));
    const without = planLook(t, [answerTo("Yes")]).page;
    assert.match(without.background, /res_20\.png$/);
});

test("words that stand behind several slides are told, because nobody can change them on the page", (t) => {
    const title = text("Title", [100, 0, 500, 50], "Match them");
    const { problems } = planLook(t, [answerTo("Yes")], { behind: [title] });
    assert.ok(problems.some((p) => p.includes('"Match them"')));
});

/** A pop-up with a hand on a circle, a button to go on, and balloons that fly. */
const partyDialog = () => {
    const kCircle = { a: [10] };
    return {
        fbi: "yes",
        d: 4000,
        cc: [
            filled("Balloon", [660, 900, 200, 300], 0xff2980bd, kCircle),
            filled("Pop", [150, 100, 300, 370], 0xffe39774, {}, { f: 0x40000 }),
            filled("Board", [390, 160, 500, 400], 0xff57c8a9, {
                a: [1, [100]],
                l: [10, 0xff407364, 321],
            }),
            filled("Circle", [540, 260, 200, 200], 0xff92d050, kCircle),
            thing(2, "Hand", [575, 275, 137, 161], {}, { im: [21, 0] }),
            text("Well done", [500, 180, 250, 60]),
            {
                ...thing(21, "Next", [790, 460, 100, 100], onClick([14])),
                cc: [thing(2, "Arrow", [10, 10, 60, 50], {}, { im: [22, 0] })],
            },
        ],
    };
};
test("a pop-up keeps its board, its words and a picture of its drawing, without what flies past and its button", (t) => {
    const asks = answerTo("Yes");
    const feedbacks = [partyDialog()];
    const drawings = new Map([
        ["yes", { picture: "dialog-yes.png", box: [532, 252, 216, 216] }],
    ]);
    const { page, show } = planLook(t, [asks, submit()], {
        feedbacks,
        drawings,
    });
    assert.deepEqual(
        page.results.map((i) => i.rectangle ?? i.image ?? i.text[0]),
        ["#57c8a9", path.join("work", "dialog-yes.png"), "Well done"],
    );
    assert.equal(page.colors.box, "#57c8a9");
    assert.equal(page.colors.frame, "#407364");
    // The circle and the hand, by their places in the pop-up.
    assert.deepEqual(dialogRequestsFor(show), [
        { dialog: "yes", draw: [3, 4], seconds: 5 },
    ]);
});

test("a pop-up of boxes and pictures needs no picture of its own", (t) => {
    const dialog = partyDialog();
    dialog.cc.splice(3, 1);
    const { page, show } = planLook(t, [answerTo("Yes"), submit()], {
        feedbacks: [dialog],
    });
    assert.deepEqual(dialogRequestsFor(show), []);
    assert.ok(page.results.some((i) => /res_21/.test(i.image)));
});

test("the line around a message has the color that it had, where the original has no button to take one from", () => {
    const line = "--game-primary-color";
    const colors = { box: "#ffffff", frame: "#407364" };
    assert.equal(themeFrom(colors)[line], "#407364");
    assert.equal(themeFrom({ ...colors, button: "#aa0000" })[line], "#aa0000");
});

test("in a message, a hand stays on its circle, and a picture whose empty edge touches the words stays beside them", () => {
    const frame = { rectangle: "#ffffff", box: [400, 160, 480, 300] };
    const picture = (box) => ({ image: "a.png", box });
    const says = { text: ["Sorry"], look: { size: 26 } };
    const fit = (...items) =>
        fitResults(
            [frame, ...items].map((i) => ({ ...i, shows: "wrong" })),
            [1280, 720],
        );
    const [, circle, hand] = fit(
        picture([540, 220, 200, 200]),
        picture([575, 240, 137, 161]),
    );
    assert.equal(hand.box[1] - circle.box[1], 20);
    const [, words, cat] = fit(
        { ...says, box: [640, 200, 200, 60] },
        picture([440, 200, 209, 215]),
    );
    assert.ok(words.text && cat.box[1] < words.box[1] + words.box[3]);
});

test("a gap that an author left in a sentence for a place stays as wide", () => {
    const gap = " ".repeat(20);
    const read = (style) =>
        readWords(
            thing(
                0,
                "Gap",
                [0, 0, 900, 60],
                {},
                words(
                    `<span style="font-size:40px;">They were</span><span style='font-size:20px;${style}'>${gap}</span><span style="font-size:40px;">.</span>`,
                ),
            ),
        ).words;
    // Half as many spaces, because the new ones are twice as large.
    assert.match(read("white-space:pre-wrap;"), /^They were[\u00a0 ]{10}\.$/);
    assert.equal(read(""), "They were .");
});

test("words without a ground stay so when they are pieces, and a ground lets through what it did", (t) => {
    const plain = text("cat", [0, 400, 80, 40], "cat", kPiece);
    const glass = thing(0, "dog", [100, 400, 80, 40], kPiece, {
        ...words("dog"),
        f: [1, 0x80ffffff],
    });
    const { page } = planLook(t, [
        question(6, [plain, glass, place([plain], [0, 100, 90, 90])]),
        submit(),
    ]);
    const [cat, dog] = page.items.filter((i) => i.piece);
    assert.equal(cat.fill, "transparent");
    assert.equal(dog.fill, "rgba(255, 255, 255, 0.5)");
});

test("of a gradient, a color that stands at its very end takes nothing", (t) => {
    const tile = (stops) =>
        thing(0, "bus", [0, 400, 80, 40], kPiece, {
            ...words("bus"),
            f: [2, 0, stops, 90, 0, 100],
        });
    const fillFor = (stops) => {
        const bus = tile(stops);
        const { page } = planLook(t, [
            question(6, [bus, place([bus], [0, 100, 90, 90])]),
            submit(),
        ]);
        return page.items.find((i) => i.piece).fill;
    };
    const [red, pink] = [0xffff0000, 0xffdaeef4];
    assert.equal(
        fillFor([
            [100, red],
            [100, pink],
        ]),
        "#ff0000",
    );
    assert.equal(
        fillFor([
            [0, 0xff000000],
            [100, 0xff646464],
        ]),
        "#323232",
    );
});

test("an answer in white letters keeps the dark ground on which they can be read", (t) => {
    const bus = thing(
        18,
        "Bus",
        [100, 200, 200, 60],
        {},
        {
            ...words("Bus", "color:#ffffff"),
            f: [1, 0xff002060],
        },
    );
    const { page } = planLook(t, [question(1, [bus], { v: [bus.i] })]);
    assert.equal(page.items.find((i) => i.text).fill, "#002060");
});

test("a line of any width has its color", (t) => {
    for (const width of [1, 2, 3, 5]) {
        const picture = thing(
            2,
            "Berries",
            [100, 300, 200, 150],
            {},
            {
                im: [21, 0],
                l: [width, 0xff3c6e80, 321],
            },
        );
        const { page } = planLook(t, [answerTo("Yes"), picture]);
        const item = page.items.find((i) => /res_21/.test(i.image));
        assert.equal(item.line, "#3c6e80", `a line of ${width}`);
    }
});

test("words start where they did inside their box, on one line and on several", (t) => {
    const title = (lines) =>
        planLook(
            t,
            [
                text("Title", [50, 30, 600, 90], "How does he help?"),
                answerTo("Yes"),
            ],
            {
                more: { Title: { words: [60, 40, 400, 80], lines } },
            },
        ).page.items.find((i) => i.lines).box;
    assert.deepEqual(title(1), [60, 40, 590, 80]);
    assert.equal(title(2)[0], 60);
});

test("a picture stays behind a shape that lies on it, also when that is a small part of the picture", (t) => {
    const picture = () =>
        thing(2, "Crane", [900, 250, 270, 400], {}, { im: [21, 0] });
    const bar = () => filled("Bar", [90, 193, 1100, 67], 0xff57c8a9);
    const has = (cc) =>
        planLook(t, [answerTo("Yes"), ...cc]).page.items.some((i) =>
            /res_21/.test(i.image),
        );
    const letter = filled("C", [890, 600, 90, 90], 0xff57c8a9);
    assert.equal(has([picture(), letter]), false);
    assert.equal(has([bar(), picture()]), true, "the picture lies on the bar");
});

/** Plans things to put in order, and checks that none of what the reader moves lies on a place, an arrow or another of them. */
function planOrder(t, boxes, { labels, others = [], ...more } = {}) {
    const things = boxes.map((box, i) =>
        labels
            ? text(labels[i], box)
            : thing(0, `L${i}`, box, {}, { f: [3, 20 + (i % 3)] }),
    );
    const { page } = planLook(
        t,
        [question(5, things), ...others, submit()],
        more,
    );
    const pieces = page.items.filter((i) => i.piece);
    const places = page.items.filter((i) => i.place);
    if (page.kind === "drag") {
        const fixed = others.map((o) => o.s[0].w[0].r);
        pieces.forEach(({ box }, i) => {
            const rest = pieces.slice(i + 1).concat(places);
            for (const other of [...rest.map((p) => p.box), ...fixed])
                assert.ok(!isOnto(box, other), `${box} lies on ${other}`);
            assert.ok(box[0] >= 0 && box[0] + box[2] <= 1280);
            assert.ok(box[1] >= 0 && box[1] + box[3] <= 720);
        });
    }
    return { page, pieces, places };
}
const kRing = [
    [845, 208, 141, 148],
    [756, 389, 142, 148],
    [550, 475, 142, 148],
    [225, 208, 142, 148],
    [335, 389, 142, 148],
];
test("pictures in a ring to put in order keep their places, with the pictures in free room", (t) => {
    const arrow = filled("Arrow", [430, 260, 60, 30], 0xff407364);
    const panel = filled("Panel", [72, 183, 1138, 466]);
    const { places, pieces } = planOrder(t, kRing, {
        others: [arrow],
        behind: [panel],
    });
    assert.equal(places.length, 5);
    for (const { box } of places)
        assert.ok(kRing.some((slot) => isOnto(slot, box)));
    for (const { box } of pieces) assert.ok(box[1] > 183 && box[1] < 649);
});

test("the row of pictures to put in order makes way for an arrow under them, and for the numbers in their corners", (t) => {
    const slots = [0, 1, 2, 3].map((i) => [82 + i * 284, 276, 265, 195]);
    const numbers = slots.map(([x, y], i) =>
        filled(`N${i}`, [x - 3, y - 25, 49, 50], 0xff39ac8b, words(`${i + 1}`)),
    );
    const arrow = filled("Arrow", [569, 497, 153, 83], 0xff39ac8b);
    const { page } = planOrder(t, slots, { others: [arrow, ...numbers] });
    assert.deepEqual(
        page.items.filter((i) => /^\d$/.test(i.text?.[0])).map((i) => i.box),
        numbers.map((n) => n.s[0].w[0].r),
        "each number stays on its own ground",
    );
});

test("letters to put in order between others that stay, and labels under pictures, go to places of their own", (t) => {
    const at = (i) => [345 + i * 105, 282, 95, 96];
    const between = planOrder(t, [at(1), at(2), at(4)], {
        labels: ["H", "A", "C"],
        others: [0, 3].map((i) => filled("C", at(i), 0xff663300, words("C"))),
    });
    assert.equal(between.page.kind, "drag");
    const under = planOrder(
        t,
        [0, 1, 2].map((i) => [30 + 420 * i, 480, 354, 75]),
        {
            labels: ["Prophets", "Scriptures", "Scrolls"],
            others: [0, 1, 2].map((i) =>
                thing(
                    2,
                    `P${i}`,
                    [120 + 420 * i, 280, 180, 180],
                    {},
                    { im: [21, 0] },
                ),
            ),
        },
    );
    assert.equal(under.page.kind, "drag");
    // A smaller box has smaller words.
    const [piece] = under.pieces;
    assert.ok(piece.box[2] < 354);
    assert.equal(
        Math.round((piece.look.size / 32) * 100),
        Math.round((piece.box[2] / 354) * 100),
    );
});

test("things to put in order are right where the file has them, whatever their order in the file", (t) => {
    const boxes = [
        [420, 500, 180, 60],
        [0, 500, 180, 60],
        [840, 500, 180, 60],
    ];
    const names = ["dog", "The", "sleeps."];
    const kinds = boxes.map((box, i) => text(names[i], box));
    // The player has mixed them.
    const more = { dog: { box: boxes[1] }, The: { box: boxes[0] } };
    const row = planLook(t, [question(5, kinds), submit()], { more }).page;
    assert.equal(row.items[0].order, "The dog sleeps.");
    const ring = planOrder(t, kRing);
    for (const piece of ring.pieces) {
        const i = [20, 21, 22, 20, 21].findIndex(
            (res, at) =>
                piece.image.includes(`res_${res}`) &&
                isOnto(
                    kRing[at],
                    ring.places.find((p) => p.place === piece.piece).box,
                ),
        );
        assert.ok(i >= 0, "each picture belongs to its own place");
    }
});

test("a line of words in the original's own font keeps its size, also where letters look wider than they are", (t) => {
    const { read, run, work } = setUp(t, "<html></html>");
    const sizeWith = (more) => {
        const plan = path.join(work, "plan.json");
        const line = {
            text: "WWWWWWWW WWWWWWWW WWWWWWWW WWWWWWWW",
            look: { size: 40, font: bloomFonts()[0]?.family },
            box: [300, 0, 960, 60],
            lines: 1,
            ...more,
        };
        fs.writeFileSync(
            plan,
            JSON.stringify({
                pages: [{ name: "one", kind: "page", items: [line] }],
            }),
        );
        run("--page", "1", "--plan", plan, "--write");
        return Number(
            [
                ...read().matchAll(
                    /GameText\d+-style \{ font-size: ([\d.]+)pt/g,
                ),
            ].at(-1)[1],
        );
    };
    if (bloomFonts().length)
        assert.ok(sizeWith({}) < sizeWith({ wordsWidth: 900 }));
});

test("a picture in the four colors of a printer stays as it is, because Bloom's picture program changes its colors", (t) => {
    const { book, work, run } = setUp(t, "<html></html>");
    const gm = findGm();
    if (!gm) return t.skip("Bloom's picture program is not here");
    const draw = (colors) =>
        spawnSync(gm, [
            ...["convert", "-size", "100x50", "xc:#ff8800"],
            ...["-colorspace", colors, "JPEG:-"],
        ]).stdout;
    const jpeg = draw("CMYK");
    fs.writeFileSync(path.join(work, "sun.jpg"), jpeg);
    const plan = path.join(work, "plan.json");
    const sun = { image: "sun.jpg", box: [0, 0, 300, 300], isStretched: true };
    fs.writeFileSync(
        plan,
        JSON.stringify({
            pages: [{ name: "one", kind: "page", items: [sun] }],
        }),
    );
    const { code, err } = run("--page", "1", "--plan", plan, "--write");
    assert.equal(code, 0, err);
    assert.deepEqual(fs.readFileSync(path.join(book, "sun.jpg")), jpeg);
    assert.equal(isForPrinter(jpeg), true);
    assert.equal(isForPrinter(draw("RGB")), false);
});

// ---- Texts that carry their box ----

const kBlue = { f: [1, 0xff2980bd], l: [2, 0xff206697, 321], a: [1, [200]] };
const label = (says, box = [100, 40, 500, 80], state = kBlue, more = {}) =>
    thing(0, says, box, more, { ...words(says), ...state });
const shape = (box = [100, 40, 500, 80], state = {}, more = {}) =>
    thing(0, "Box", box, more, { ...kBlue, ...state });
/** The texts of a slide that carry their box, and which of its objects are in the picture behind the page. */
function boxesOf(t, cc, more) {
    const all = [question(6, []), submit(), ...cc];
    const planned = plan(t, all, more);
    const [request] = requestsFor(readSlides(widgetOf(t, [slide("S", all)])));
    return {
        carried: only(planned, (i) => i.isBox),
        isInPicture: (o) => !request.hide.includes(all.indexOf(o)),
    };
}

test("a plain box with words in it, or behind one text, goes with the words and is not in the picture behind the page", (t) => {
    const own = label("Put them in order");
    const behind = shape([100, 200, 500, 80]);
    const over = text("Over", [120, 210, 400, 60], "Press the button");
    const { carried, isInPicture } = boxesOf(t, [own, behind, over]);
    assert.deepEqual(
        carried.map((i) => [i.text[0], i.box]),
        [
            ["Put them in order", [100, 40, 500, 80]],
            ["Press the button", [100, 200, 500, 80]],
        ],
    );
    for (const { fill, line, lineWidth, corner } of carried)
        assert.deepEqual(
            [fill, line, lineWidth, corner],
            ["#2980bd", "#206697", 2, 8],
        );
    assert.equal(isInPicture(own), false);
    assert.equal(isInPicture(behind), false);
});

test("a box that stands behind several slides goes with the one text that is on it, and stays under two", (t) => {
    const at = [100, 40, 900, 80];
    const isHidden = (cc) => {
        const parts = [question(6, []), submit(), ...cc];
        const one = slide("S", parts, { b: { ct: [shape(at)] } });
        const [request] = requestsFor(readSlides(widgetOf(t, [one])));
        return request.hide.includes(parts.length);
    };
    const [first, second] = [120, 520].map((x) =>
        text("Over", [x, 50, 380, 60], "Press the button"),
    );
    assert.equal(isHidden([first]), true);
    assert.equal(isHidden([first, second]), false);
});

test("a shape that is more than the box of one text stays in the picture behind the page", (t) => {
    const at = [100, 40, 500, 80];
    const says = text("Over", [120, 50, 400, 60], "Press the button");
    const picture = thing(2, "Hand", [560, 60, 90, 90], {}, { im: [20, 0] });
    const cases = {
        "two texts on it": [
            shape([100, 40, 500, 200]),
            says,
            text("More", [120, 150, 400, 60], "And then this one"),
        ],
        "a picture that lies on it": [shape(at), says, picture],
        "a larger half of the same drawn box under it": [
            shape(at),
            says,
            { ...shape([92, 32, 516, 96]), isFirst: true },
        ],
        "a panel": [shape([100, 40, 1000, 500]), says],
        "a shape with a shadow": [
            shape(at, { s: [5, 45, 5, 2147483648] }),
            says,
        ],
        "a dashed line": [shape(at, { l: [4, 0xff206697, 324] }), says],
        "a speech bubble": [shape(at, { a: [3, [1286, 745]] }), says],
        "a turned shape": [shape(at, { r: 20 }), says],
        "a picture in the shape": [shape(at, { f: [3, 20, 0, 1] }), says],
        "a gradient from left to right": [
            shape(at, {
                f: [
                    2,
                    0,
                    [
                        [0, 0xffff0000],
                        [100, 0xff00ff00],
                    ],
                    0,
                    0,
                    100,
                ],
            }),
            says,
        ],
        "a badge with a number": [
            shape(at),
            text("Over", [120, 50, 400, 60], "12"),
        ],
        "a shape that something can be done with": [
            shape(at, {}, onClick([26, [10, 1]])),
            says,
        ],
    };
    for (const [name, parts] of Object.entries(cases)) {
        const [box] = parts;
        const inOrder = parts.toSorted(
            (a, b) => Number(!a.isFirst) - Number(!b.isFirst),
        );
        const { carried, isInPicture } = boxesOf(t, inOrder);
        assert.deepEqual(carried, [], name);
        assert.ok(isInPicture(box), name);
    }
});

test("a box that an action hides stays in the picture, and so does one on a slide with the author's own rules", (t) => {
    const own = label("Put them in order");
    const button = thing(
        2,
        "Button",
        [900, 400, 90, 90],
        onClick([16, [own.i, 0, [402, 0, 1]]]),
        { im: [20, 0] },
    );
    assert.deepEqual(boxesOf(t, [own, button]).carried, []);
    const ruled = text(
        "Counter",
        [900, 500, 90, 90],
        "Go on",
        onClick([33, [4, "Turn", 1, 0], [[0, 0, 3, ["1", "Turn", 0]]]]),
    );
    const all = [own, ruled];
    const [request] = requestsFor(readSlides(widgetOf(t, [slide("S", all)])));
    assert.ok(!request.hide.includes(0));
});

test("a gradient from top to bottom keeps its colors at even distances, and one that lies outside of the box is one color", (t) => {
    const fillOf = (stops, moved) =>
        boxesOf(t, [
            label("Put them in order", undefined, {
                f: [2, 0, stops, 90, moved, 100],
            }),
        ]).carried[0].fill;
    const [red, blue] = [0xffff0000, 0xff0000ff];
    assert.deepEqual(
        fillOf(
            [
                [0, red],
                [100, blue],
            ],
            0,
        ),
        ["#ff0000", "#0000ff"],
    );
    assert.deepEqual(
        fillOf(
            [
                [0, red],
                [50, red],
                [100, blue],
            ],
            0,
        ),
        ["#ff0000", "#ff0000", "#ff0000", "#800080", "#0000ff"],
    );
    assert.equal(
        fillOf(
            [
                [0, red],
                [100, blue],
            ],
            40,
        ),
        "#ff0000",
    );
});

test("in the game of tapping the picture of a word, the box behind the word goes with it", (t) => {
    const behind = shape([400, 50, 400, 80]);
    const parts = tapGame(210);
    const { page } = plan(t, [...parts.slice(0, -1), behind, parts.at(-1)]);
    const wordBox = page.items.find((i) => i.role === "word-box");
    assert.equal(wordBox.isBox, true);
    assert.equal(wordBox.fill, "#2980bd");
    assert.ok(page.items.filter((i) => i !== wordBox).every((i) => !i.isBox));
});

const styleOf = (node, name) =>
    Number(
        new RegExp(`(?:^|\\s)${name}: ([\\d.]+)`).exec(
            attr(node, "style"),
        )?.[1],
    );
const bubbleOf = (node) =>
    JSON.parse(attr(node, "data-bubble").replaceAll("`", '"'));
const textOf = (page, says) =>
    all(
        page,
        (n) =>
            has(n, "bloom-canvas-element") &&
            rawText(n).includes(says) &&
            !has(n, "bloom-backgroundImage"),
    )[0];

test("a text carries its box where the Canvas Tool keeps it, unless a script or an answer shows it", (t) => {
    const box = { fill: "#2980bd", line: "#206697", lineWidth: 2, corner: 20 };
    const page = buildOne(
        t,
        {
            kind: "script",
            script: "sums.js",
            items: [
                { text: "Plain", box: [100, 40, 500, 120], ...box },
                {
                    text: "Moved",
                    box: [100, 240, 500, 120],
                    role: "sum",
                    ...box,
                },
                {
                    text: "Later",
                    box: [100, 440, 500, 120],
                    shows: "right",
                    ...box,
                },
            ],
        },
        {
            "sums.js":
                "export function declareWhatGameNeeds() { return { judgesAnswers: false }; }\nexport function startGame() { return {}; }",
        },
    );
    const [plain, moved, later] = ["Plain", "Moved", "Later"].map((says) =>
        textOf(page, says),
    );
    const spec = bubbleOf(plain);
    assert.deepEqual(spec.backgroundColors, ["#2980bd"]);
    assert.ok(spec.cornerRadiusX > 0);
    assert.equal(spec.cornerRadiusX, spec.cornerRadiusY);
    assert.ok(!attr(plain, "style").includes("background"));
    for (const node of [moved, later]) {
        assert.deepEqual(bubbleOf(node).backgroundColors, ["transparent"]);
        assert.ok(attr(node, "style").includes("background-color: #2980bd"));
    }
    // Before Bloom opens the page, its drawing of the boxes is there already, around the same text.
    const drawn = all(page, (n) => n.tagName === "rect");
    assert.equal(drawn.length, 1);
    const [x, width] = ["x", "width"].map((n) => Number(attr(drawn[0], n)));
    const [left, wide] = [styleOf(plain, "left"), styleOf(plain, "width")];
    assert.ok(x < left && x + width > left + wide);
    assert.ok(Math.abs(x + width / 2 - (left + wide / 2)) < 0.2);
});

test("with the words of the original, Bloom leaves the box of a text as high as it was", (t) => {
    const { work, run, read } = setUp(t, "<html></html>");
    const file = path.join(work, "plan.json");
    const items = [
        { text: "First", box: [100, 40, 500, 120], lines: 1 },
        { text: ["Second", "and more"], box: [100, 200, 500, 200] },
    ].map((i) => ({ ...i, fill: "#2980bd", look: { size: 32 } }));
    const pages = [{ name: "one", kind: "page", items }];
    fs.writeFileSync(file, JSON.stringify({ from: [1280, 720], pages }));
    const { code, err } = run("--page", "1", "--plan", file, "--write");
    assert.ok([0, 3].includes(code), err);
    const html = read();
    for (const [says, lines] of [
        ["First", 1],
        ["Second", 2],
    ]) {
        const box = textOf(parseBook(html), says);
        const [words] = all(box, (n) => has(n, "bloom-editable"));
        const [name] = /GameText\d+-style/.exec(attr(words, "class"));
        const [, rules] = new RegExp(`\\.${name} \\{([^}]*)\\}`).exec(html);
        const numbers = (what) =>
            new RegExp(`${what}: ([^!]*)`)
                .exec(rules)[1]
                .split(" ")
                .map(parseFloat);
        const [above, , below] = numbers("padding");
        const letters =
            (numbers("font-size")[0] * numbers("line-height")[0]) / 0.75;
        // Bloom adds 4 to what the words and the room around them need, and does not make a box lower by less than 4.
        const wished = lines * letters + above + below + 4;
        const height = styleOf(box, "height");
        assert.ok(
            wished <= height && wished > height - 4,
            `${says} is ${height} high, and Bloom makes it ${wished}`,
        );
    }
});

test("in the game of tapping pictures, a word that needs more room makes its box higher, in the color of the box", async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-tap-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    fs.copyFileSync(
        fileURLToPath(new URL("./tap-picture.js", import.meta.url)),
        path.join(folder, "tap-picture.js"),
    );
    fs.writeFileSync(
        path.join(folder, "index.html"),
        `<div class="bloom-page" style="position:relative;width:600px;height:400px">
            <div data-game-role="word-box" data-bubble="{\`backgroundColors\`:[\`#76d0ed\`]}" style="position:absolute;left:50px;top:20px;width:200px;height:40px">
                <div class="bloom-visibility-code-on bloom-editable" style="font-size:20px"><p style="margin:0">Start</p></div>
            </div>
            <div data-game-role="word-1"></div><div data-game-role="play">play</div>
        </div>
        <script type="module">
        import { startGame } from "./tap-picture.js";
        const page = document.querySelector(".bloom-page");
        const box = page.querySelector('[data-game-role="word-box"]');
        const asMade = box.getAttribute("style");
        const own = { keepAcrossTasks: () => ({}), readTextOf: () => window.word };
        const host = new Proxy(own, { get: (own, name) => own[name] || (() => "") });
        window.show = (word) => {
            window.word = word;
            box.setAttribute("style", asMade);
            const game = startGame(page, host, { word: 1 });
            page.querySelector('[data-game-role="play"]').click();
            game.stopGame();
            const words = box.querySelector("p").offsetHeight;
            return { words, box: box.offsetHeight, color: getComputedStyle(box).backgroundColor };
        };
        </script>`,
    );
    await withBrowser(async (browser) => {
        const stage = await openWidget(
            browser,
            path.join(folder, "index.html"),
        );
        const show = (word) => stage.tab.run((w) => window.show(w), word);
        const short = await show("Mango");
        assert.ok(short.words < 40);
        assert.equal(short.box, 40);
        const long = await show(
            "the fruit of the mango tree that is ripe ".repeat(3),
        );
        assert.ok(long.words > 40);
        assert.ok(long.box >= long.words);
        assert.equal(long.color, "rgb(118, 208, 237)");
        await stage.close();
    }, kPlayOptions);
});
