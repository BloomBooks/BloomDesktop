// Worked example: builds, plays and checks the "Fill the bowl" pages in One Two Three, one round per
// page (three, six and nine beans) plus a Spanish copy of the "six" page. Script: example-fillTheBowl.js,
// copied into the book folder as fillTheBowl.js. Paths and the book are this one run's; copy the
// steps, not the constants.
//   node bowlGameExample.mjs <httpPort> build      add and fill the "three" page, then duplicate it
//                                                  for six and nine, and the Spanish copy of six
//   node bowlGameExample.mjs <httpPort> shots      screenshots of every tab and every moment of play
//   node bowlGameExample.mjs <httpPort> cues       the "six" pages (English and Spanish) get their own
//                                                  Correct and Wrong pictures and sounds, and the
//                                                  sound of a bean landing in the bowl
//   node bowlGameExample.mjs <httpPort> verify     save during Play, reopen, compare (the "six" page)
import { readFileSync, readdirSync, copyFileSync, mkdirSync } from "node:fs";
import * as g from "./bloomGame.mjs";

const [port, step] = [Number(process.argv[2]), process.argv[3]];
const bookDir = "D:/bloom-game-experiments/Games from AI/One Two Three";
const collectionFile =
    "D:/bloom-game-experiments/Games from AI/Games from AI.bloomCollection";
const bookId = "d3cb9d52-326f-4b03-a8bd-d348a7055fab";
const customGame = "82330919-7ed8-4684-bc4a-d6b53cdb5b74";
const shots =
    "C:/Users/hatto/AppData/Roaming/orca/chat-scratch/62e46e6e097f07cad78beab20588204b/game-shots/round4/beans/";
const here = new URL(".", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");

const words = {
    en: [
        "One",
        "Two",
        "Three",
        "Four",
        "Five",
        "Six",
        "Seven",
        "Eight",
        "Nine",
        "Ten",
    ],
    es: [
        "Uno",
        "Dos",
        "Tres",
        "Cuatro",
        "Cinco",
        "Seis",
        "Siete",
        "Ocho",
        "Nueve",
        "Diez",
    ],
};
// One whole sentence per page: languages inflect, so the sentence is never built from the number.
const rounds = [
    { n: 3, sentence: "Put three beans in the bowl." },
    { n: 6, sentence: "Put six beans in the bowl." },
    { n: 9, sentence: "Put nine beans in the bowl." },
];
const spanish = { n: 6, sentence: "Pon seis frijoles en el tazón." };
// The Wrong tab's line for the player, under the heap; the last counted word stays lit beside it.
const wrongLine = { en: "Count again.", es: "Cuenta otra vez." };

// The layout, in the A5 portrait canvas's pixels (559 x 794). The buttons sit at x 410-555, y 735-790.
const layout = {
    // The page's numeral, cut from the book's own picture for that number ("6 Beans1.jpg"), large,
    // at the start of the sentence: a player who cannot read the sentence still sees how many.
    // The crop's height follows from the picture's shape (2550 x 2831), so the box keeps it.
    numeral: {
        left: 8,
        top: 4,
        width: 92,
        height: 116,
        crop: { x: 0.4, y: 0.1, w: 0.19, h: 0.2158 },
    },
    instruction: [108, 4, 443, 156], // three lines beside the numeral, for a longer translation
    // The ten number words, one under another down the left side. A row of ten across the page
    // does not fit at a readable size: "Three" and "Seven" wrap, and translations run longer.
    // 150 wide holds a word half as long again as "Cuatro".
    words: { left: 8, top: 168, width: 150, step: 40, height: 38 },
    bowl: [166, 170, 385, 281],
    // The heap: twelve beans, 64 x 49 each, on every page: enough for ten (the most the bowl
    // counts) and for a mistake on the nine page. Rows of 4, 5 and 3, each row offset by half a bean.
    beans: [
        ...[215, 280, 345, 410].map((x) => [x, 480]),
        ...[182, 247, 312, 377, 442].map((x) => [x, 522]),
        ...[215, 280, 345].map((x) => [x, 564]),
    ],
    result: { rect: [8, 585, 150, 150], gif: [18, 595, 130, 130] }, // Correct and Wrong alike
    wrongLine: [165, 640, 390, 60],
    // The `cues` step's pictures, made for this book (six beans in the bowl, so the "six" page only).
    // Their white background belongs straight on the white page, with no rectangle behind it. They
    // fill the corner under the number words, clear of the heap (from x 215 at y 564), and the
    // Wrong line sits beside the Wrong picture, two lines tall for a longer translation.
    cues: { gif: [4, 578, 210, 210], wrongLine: [222, 630, 333, 100] },
};
// Pictures and sounds for the `cues` step. A game's own sounds go in the book's audio folder, and
// the page names them by plain file name: data-correct-sound and data-wrong-sound on the page div,
// as the Game tool's Correct Sound and Wrong Sound choosers write them, and data-sound on a
// picture, as its "Play when touched" chooser writes it. Bloom deletes audio files that no such
// attribute names.
const cueSource = "D:/bloom-game-sound-generator";
const cues = {
    correctGif: "right-beans-hop.gif",
    wrongGif: "wrong-beans-wobble.gif",
    correctSound: "right-beans-hop.mp3",
    wrongSound: "wrong-beans-wobble.mp3",
    beanSound: "bean-lands-in-bowl.mp3", // the script plays a bean's data-sound when it lands in the bowl
};

const htm = () =>
    readFileSync(
        `${bookDir}/${readdirSync(bookDir).find((n) => n.endsWith(".htm"))}`,
        "utf8",
    );
const pageIdWith = (text) => {
    const h = htm();
    const start = h.lastIndexOf('class="bloom-page', h.indexOf(text));
    return h.slice(start, start + 3000).match(/\bid="([^"]+)"/)[1];
};
// The count that a game page's one task asks for, from its table of tasks (data-game-tasks), which
// the book file holds with its quotes escaped. A page that an earlier version of this builder made
// has no table: its bowl carries data-game-count, somewhere in `rest` (the page's markup).
const countOfGamePage = (pageTag, rest) => {
    const tasks = pageTag.match(/data-game-tasks="([^"]*)"/)?.[1];
    if (tasks) {
        return JSON.parse(tasks.replace(/&quot;/g, '"'))[0].values.count;
    }
    return Number(rest.match(/data-game-count="(\d+)"/)?.[1]);
};
// The game pages in book order, with the number each asks for and its language.
const gamePages = () =>
    [...htm().matchAll(/<div[^>]*class="bloom-page[^"]*"[^>]*>/g)]
        .filter((m) => m[0].includes('data-game-script="fillTheBowl.js"'))
        .map((m) => {
            const id = m[0].match(/\bid="([^"]+)"/)[1];
            const rest = htm().slice(m.index, m.index + 60000);
            return {
                id,
                n: countOfGamePage(m[0], rest),
                es: rest
                    .slice(0, rest.indexOf('class="bloom-page', 20))
                    .includes(spanish.sentence),
            };
        });
const beforeGames = () => pageIdWith("10%20Beans1.jpg");

const b = await g.openBook(port, collectionFile, bookId);
const frame = g.pageFrame(b.page);
const editable = (sel) =>
    frame.locator(`${sel} .bloom-editable`).filter({ visible: true }).first();
const toTab = async (id, tab = "Start") => {
    await g.goToPage(b.page, id);
    await g.showGameTool(b.page);
    await g.gameTab(b.page, tab);
};
// Type each [tab, selector, text] into its box, then leave the page (which saves it) and check the
// .htm. Bloom loses an edit made less than about two seconds before the page is left, so wait that long.
async function typeAll(id, texts) {
    for (let round = 0; round < 3; round++) {
        const page = () => {
            const h = htm();
            const i = h.indexOf(`id="${id}"`);
            return h.slice(i, h.indexOf('class="bloom-page', i + 10));
        };
        const missing =
            round === 0
                ? texts
                : texts.filter(([, , t]) => !page().includes(`>${t}<`));
        if (!missing.length) return;
        for (const tab of ["Start", "Wrong"]) {
            const here = missing.filter(([t]) => t === tab);
            if (!here.length) continue;
            await toTab(id, tab);
            // A box that was just dropped is selected, and clicks on it do not reach its text:
            // select the bowl first.
            await frame
                .locator('[data-game-role="bowl"]')
                .click({ force: true });
            const elements = await frame
                .locator(".bloom-canvas-element")
                .count();
            // Bottom box first: a selected element's context controls (Duplicate among them) sit
            // just below it, over the middle of the box under it, so a click there would copy it.
            const top = (sel) =>
                frame
                    .locator(sel)
                    .first()
                    .evaluate((e) => e.offsetTop);
            const order = [];
            for (const x of here) order.push([await top(x[1]), x]);
            order.sort((p, q) => q[0] - p[0]);
            for (const [, [, sel, t]] of order)
                await g.typeIntoBox(b.page, editable(sel), t);
            if (
                (await frame.locator(".bloom-canvas-element").count()) !==
                elements
            )
                throw new Error(
                    "typing added canvas elements: a click hit a context control",
                );
        }
        await new Promise((r) => setTimeout(r, 2500));
        await g.goToPage(b.page, beforeGames());
    }
    throw new Error(`page ${id} still lacks some of its texts`);
}
const setNumeral = (n) =>
    g.setPicture(b.page, frame.locator('[data-game-role="numeral"]'), {
        image: `${n} Beans1.jpg`,
        ...layout.numeral,
    });
async function duplicate(id) {
    await toTab(id);
    const before = new Set(await g.pageIds(b.page));
    await g.api(b.page, "edit/pageControls/duplicatePage", "");
    return g.waitFor(
        async () => (await g.pageIds(b.page)).find((x) => !before.has(x)),
        "no copy was made",
        60000,
    );
}

if (step === "build") {
    copyFileSync(`${here}/example-fillTheBowl.js`, `${bookDir}/fillTheBowl.js`);
    // Pages from an earlier run go first, so the build starts clean.
    for (const p of gamePages()) {
        await g.deletePage(b.page, p.id);
    }
    await g.goToPage(b.page, beforeGames());
    // The page's one task asks for n beans (data-game-tasks), and Try Again keeps the beans the
    // player put in the bowl (data-game-settings), as design.md §5 has it.
    const setTask = (n) =>
        frame.evaluate((count) => {
            const page = document.querySelector(".bloom-page");
            page.setAttribute(
                "data-game-tasks",
                JSON.stringify([{ values: { count } }]),
            );
            page.setAttribute(
                "data-game-settings",
                JSON.stringify({ tryAgainKeepsPlayersWork: true }),
            );
        }, n);
    const id = await g.addGamePage(b.page, customGame);
    await toTab(id);
    // Drop each element from the palette's "Fixed in place" region and tag it at once, so the next
    // drop is told apart. The Custom Game page has no other untagged elements on the Start tab.
    const untagged =
        ".bloom-canvas-element:not([data-game-role]):not(.drag-item-correct):not(.drag-item-wrong):not(.bloom-backgroundImage)";
    const addTagged = async (testId, attrs, at) => {
        await g.dropPaletteItem(b.page, testId, 1, at);
        await g.waitFor(
            async () => (await frame.locator(untagged).count()) > 0,
            "nothing was added",
            15000,
        );
        await frame
            .locator(untagged)
            .first()
            .evaluate((e, attrs) => {
                for (const [k, v] of Object.entries(attrs))
                    e.setAttribute(k, v);
            }, attrs);
    };
    await addTagged(
        "palette-image",
        { "data-game-role": "bowl" },
        { x: 0.5, y: 0.4 },
    );
    await addTagged(
        "palette-image",
        { "data-game-role": "numeral" },
        { x: 0.1, y: 0.08 },
    );
    for (let i = 0; i < layout.beans.length; i++)
        await addTagged(
            "palette-image",
            { "data-game-role": "bean" },
            { x: 0.2, y: 0.75 },
        );
    await addTagged(
        "palette-none",
        { "data-game-role": "instruction" },
        { x: 0.5, y: 0.06 },
    );
    for (let n = 1; n <= 10; n++)
        await addTagged(
            "palette-none",
            { "data-game-role": "number-word", "data-game-number": String(n) },
            { x: 0.05 + 0.09 * n, y: 0.15 },
        );
    const [bl, bt, bw, bh] = layout.bowl;
    await g.setPicture(b.page, frame.locator('[data-game-role="bowl"]'), {
        image: "bowl.png",
        left: bl,
        top: bt,
        width: bw,
        height: bh,
    });
    await setNumeral(rounds[0].n);
    for (const [i, [l, t]] of layout.beans.entries())
        await g.setPicture(
            b.page,
            frame.locator('[data-game-role="bean"]').nth(i),
            { image: "bean.png", left: l, top: t, width: 64, height: 49 },
        );
    await frame.evaluate((layout) => {
        const box = (e, [l, t, w, h]) =>
            Object.assign(e.style, {
                left: l + "px",
                top: t + "px",
                width: w + "px",
                height: h + "px",
            });
        box(
            document.querySelector('[data-game-role="instruction"]'),
            layout.instruction,
        );
        for (const e of document.querySelectorAll(
            '[data-game-role="number-word"]',
        )) {
            // The smaller of the Game tool's text styles, as the Format dialog would set it.
            e.querySelectorAll(".GameTextMediumCenter-style").forEach((ed) =>
                ed.classList.replace(
                    "GameTextMediumCenter-style",
                    "GameTextSmallCenter-style",
                ),
            );
            const i = Number(e.getAttribute("data-game-number")) - 1;
            const r = layout.words;
            box(e, [r.left, r.top + i * r.step, r.width, r.height]);
        }
        // The template's Correct and Wrong items: a rectangle and a GIF each, beside the heap.
        for (const e of document.querySelectorAll(
            ".drag-item-correct, .drag-item-wrong",
        ))
            box(
                e,
                e.classList.contains("bloom-gif")
                    ? layout.result.gif
                    : layout.result.rect,
            );
        document
            .querySelector(".bloom-page")
            .setAttribute("data-game-script", "fillTheBowl.js");
    }, layout);
    await setTask(rounds[0].n);
    // The Wrong tab's line: a text box from the palette (on this tab it carries drag-item-wrong).
    await g.gameTab(b.page, "Wrong");
    await frame.evaluate(
        () =>
            (window.knownElements = new Set(
                document.querySelectorAll(".bloom-canvas-element"),
            )),
    );
    await g.dropPaletteItem(b.page, "palette-none", 0, { x: 0.6, y: 0.8 });
    await g.waitFor(
        () =>
            frame.evaluate(() =>
                [...document.querySelectorAll(".bloom-canvas-element")].some(
                    (e) => !window.knownElements.has(e),
                ),
            ),
        "the Wrong line was not added",
        15000,
    );
    await frame.evaluate(([l, t, w, h]) => {
        const e = [...document.querySelectorAll(".bloom-canvas-element")].find(
            (x) => !window.knownElements.has(x),
        );
        e.setAttribute("data-game-role", "wrong-line");
        Object.assign(e.style, {
            left: l + "px",
            top: t + "px",
            width: w + "px",
            height: h + "px",
        });
    }, layout.wrongLine);
    await typeAll(id, [
        ["Start", '[data-game-role="instruction"]', rounds[0].sentence],
        ...words.en.map((w, i) => [
            "Start",
            `[data-game-number="${i + 1}"]`,
            w,
        ]),
        ["Wrong", '[data-game-role="wrong-line"]', wrongLine.en],
    ]);
    // The other rounds and the translation: duplicate, then change the number and the sentence.
    let last = id;
    const made = [id];
    for (const r of [...rounds.slice(1), { ...spanish, from: 1 }]) {
        const copy = await duplicate(
            r.from === undefined ? last : made[r.from],
        );
        await toTab(copy);
        await setTask(r.n);
        await setNumeral(r.n);
        const texts = [["Start", '[data-game-role="instruction"]', r.sentence]];
        if (r.sentence === spanish.sentence)
            texts.push(
                ...words.es.map((w, i) => [
                    "Start",
                    `[data-game-number="${i + 1}"]`,
                    w,
                ]),
                ["Wrong", '[data-game-role="wrong-line"]', wrongLine.es],
            );
        await typeAll(copy, texts);
        if (r.from === undefined) last = copy;
        made.push(copy);
    }
    // The duplicate of "six" lands after it; move the Spanish page to after "nine", as a drag in the
    // page list does. pageMoved's newIndex counts one more than the page's index in pageList/pages.
    // The move is sometimes ignored right after the copies are made, so repeat it until it holds.
    await g.waitFor(
        async () => {
            const ids = await g.pageIds(b.page);
            if (ids.indexOf(made[3]) > ids.indexOf(made[2])) return true;
            await g.api(
                b.page,
                "pageList/pageMoved",
                { movedPageId: made[3], newIndex: ids.indexOf(made[2]) + 1 },
                "application/json",
            );
            await new Promise((r) => setTimeout(r, 2000));
        },
        "the Spanish page did not move after the nine page",
        60000,
    );
    console.log(gamePages());
} else if (step === "cues") {
    // Bloom deletes picture files that no page uses when it opens the book, so the GIFs go in while
    // the book is open and onto their pages before it reopens.
    copyFileSync(
        `${cueSource}/gifs/${cues.correctGif}`,
        `${bookDir}/${cues.correctGif}`,
    );
    copyFileSync(
        `${cueSource}/gifs/${cues.wrongGif}`,
        `${bookDir}/${cues.wrongGif}`,
    );
    mkdirSync(`${bookDir}/audio`, { recursive: true });
    for (const s of [cues.correctSound, cues.wrongSound, cues.beanSound])
        copyFileSync(`${cueSource}/out/${s}`, `${bookDir}/audio/${s}`);
    const [gl, gt, gw, gh] = layout.cues.gif;
    for (const p of gamePages().filter((p) => p.n === 6)) {
        for (const kind of ["correct", "wrong"]) {
            await toTab(p.id, kind === "correct" ? "Correct" : "Wrong");
            // Delete the template's GIF (top) and then its rectangle, as an author does: click to
            // select, then the Delete key. Pressing Delete before the click has selected the
            // element deletes whatever was selected before, so wait for the selection.
            for (const sel of [
                `.bloom-gif.drag-item-${kind}`,
                `.drag-item-${kind}:not(.bloom-gif):not([data-game-role])`,
            ]) {
                const el = frame.locator(sel);
                if (!(await el.count())) continue;
                const before = await frame
                    .locator(".bloom-canvas-element")
                    .count();
                await g.waitFor(
                    async () => {
                        await el.first().click({ force: true });
                        return (
                            (await el
                                .first()
                                .getAttribute("data-bloom-active")) === "true"
                        );
                    },
                    `could not select ${sel}`,
                    10000,
                );
                // A click does not move the keyboard focus into the page's frame.
                await frame.evaluate(() => window.focus());
                await b.page.keyboard.press("Delete");
                await g.waitFor(
                    async () =>
                        (await frame
                            .locator(".bloom-canvas-element")
                            .count()) ===
                        before - 1,
                    `${sel} was not deleted`,
                    10000,
                );
            }
            // The GIF item from the Game tool's palette (on this tab it carries drag-item-<kind>).
            await frame.evaluate(
                () =>
                    (window.knownElements = new Set(
                        document.querySelectorAll(".bloom-canvas-element"),
                    )),
            );
            await g.dropPaletteItem(b.page, "palette-gif", 0, {
                x: 0.2,
                y: 0.85,
            });
            await g.waitFor(
                () =>
                    frame.evaluate(() =>
                        [
                            ...document.querySelectorAll(
                                ".bloom-canvas-element",
                            ),
                        ].some((e) => !window.knownElements.has(e)),
                    ),
                "the GIF was not added",
                15000,
            );
            await frame.evaluate(() =>
                [...document.querySelectorAll(".bloom-canvas-element")]
                    .find((e) => !window.knownElements.has(e))
                    .setAttribute("data-game-new", ""),
            );
            const gif = frame.locator("[data-game-new]");
            await g.setPicture(b.page, gif, {
                image: kind === "correct" ? cues.correctGif : cues.wrongGif,
                left: gl,
                top: gt,
                width: gw,
                height: gh,
            });
            // The palette's placeholder can fail to load after the new src is set, leaving
            // bloom-imageLoadError on a picture that shows; take it off once the picture has loaded.
            await g.waitFor(
                () =>
                    gif.evaluate((e) => {
                        const img = e.querySelector("img");
                        if (!img.complete || !img.naturalWidth) return false;
                        img.classList.remove("bloom-imageLoadError");
                        return true;
                    }),
                "the GIF did not load",
                10000,
            );
            await gif.evaluate((e) => e.removeAttribute("data-game-new"));
        }
        await frame.evaluate(
            ({ wrongLine: [l, t, w, h], cues }) => {
                const line = document.querySelector(
                    '[data-game-role="wrong-line"]',
                );
                Object.assign(line.style, {
                    left: l + "px",
                    top: t + "px",
                    width: w + "px",
                    height: h + "px",
                });
                // What the Correct Sound and Wrong Sound choosers write for a sound chosen with "Choose...",
                // which copies the file into the book's audio folder.
                const page = document.querySelector(".bloom-page");
                page.setAttribute("data-correct-sound", cues.correctSound);
                page.setAttribute("data-wrong-sound", cues.wrongSound);
                // What each bean's "Play when touched" chooser writes.
                for (const bean of document.querySelectorAll(
                    '[data-game-role="bean"]',
                ))
                    bean.setAttribute("data-sound", cues.beanSound);
            },
            { wrongLine: layout.cues.wrongLine, cues },
        );
        await g.gameTab(b.page, "Start");
        await g.goToPage(b.page, beforeGames());
        const h = htm();
        const i = h.indexOf(`id="${p.id}"`);
        const section = h.slice(i, h.indexOf('class="bloom-page', i + 10));
        for (const want of [
            cues.correctGif,
            cues.wrongGif,
            `data-correct-sound="${cues.correctSound}"`,
            `data-wrong-sound="${cues.wrongSound}"`,
        ])
            if (!section.includes(want))
                throw new Error(`page ${p.id} was saved without ${want}`);
        console.log(
            p.es ? "es" : p.n,
            "beans with a sound:",
            section.split(`data-sound="${cues.beanSound}"`).length - 1,
            "rectangles left:",
            (
                section.match(
                    /class="bloom-canvas-element drag-item-(correct|wrong)"/g,
                ) ?? []
            ).length,
        );
    }
} else if (step === "shots") {
    mkdirSync(shots, { recursive: true });
    const pages = gamePages();
    const center = async (loc) => {
        const r = await loc.boundingBox();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const drag = async (from, to) => {
        await b.page.mouse.move(from.x, from.y);
        await b.page.mouse.down();
        await b.page.mouse.move(to.x, to.y, { steps: 12 });
        await b.page.mouse.up();
    };
    const inBowl = () =>
        frame.locator('.fill-bowl-bean[data-in-bowl="true"]').count();
    const inHeap = () =>
        frame.locator('[data-game-role="bean"]:not(.fill-bowl-taken)').count();
    // The mouse goes off the tab bar first: a hovered tab label looks like the active one.
    const snap = async (name) => {
        await b.page.mouse.move(5, 700);
        await b.page.screenshot({ path: shots + name + ".png" });
    };
    const addBeans = async (k) => {
        for (let i = 0; i < k; i++) {
            const before = await inBowl();
            const r = await frame
                .locator('[data-game-role="bowl"]')
                .boundingBox();
            const to = {
                x: r.x + r.width * (0.3 + 0.08 * (before % 6)),
                y: r.y + r.height * (0.3 + 0.07 * Math.floor(before / 6)),
            };
            const heapBefore = await inHeap();
            await drag(
                await center(
                    frame
                        .locator(
                            '[data-game-role="bean"]:not(.fill-bowl-taken)',
                        )
                        .first(),
                ),
                to,
            );
            await g.waitFor(
                async () => (await inBowl()) === Math.min(before + 1, 10),
                "a bean did not land in the bowl",
                5000,
            );
            if (before < 10 && (await inHeap()) !== heapBefore - 1)
                throw new Error("the dragged bean did not leave the heap");
        }
    };
    // A bean that has just landed is still sliding to its place: wait until it stops, then drag it out.
    // With `midShot`, a screenshot while the bean is held outside the bowl, and one after it is back.
    const removeBean = async (midShot) => {
        const before = await inBowl();
        const heapBefore = await inHeap();
        const bean = frame
            .locator('.fill-bowl-bean[data-in-bowl="true"]')
            .last();
        let last = {};
        const c = await g.waitFor(
            async () => {
                const now = await center(bean);
                const still = now.x === last.x && now.y === last.y;
                last = now;
                return still ? now : undefined;
            },
            "the bean never stopped moving",
            5000,
        );
        const r = await frame.locator('[data-game-role="bowl"]').boundingBox();
        const to = { x: r.x + r.width * 0.85, y: r.y + r.height + 30 };
        await b.page.mouse.move(c.x, c.y);
        await b.page.mouse.down();
        await b.page.mouse.move(to.x, to.y, { steps: 12 });
        if (midShot)
            await b.page.screenshot({
                path: shots + midShot + "-a-taking-out.png",
            });
        await b.page.mouse.up();
        await g.waitFor(
            async () =>
                (await inBowl()) === before - 1 &&
                (await inHeap()) === heapBefore + 1,
            "dragging a bean out did not put it back in the heap",
            5000,
        );
        if (midShot) await snap(midShot + "-b-back-in-heap");
    };
    const lit = () =>
        frame.evaluate(() =>
            [
                ...document.querySelectorAll(
                    '[data-game-role="number-word"].fill-bowl-lit',
                ),
            ]
                .map((e) => e.getAttribute("data-game-number"))
                .join(),
        );
    const result = () =>
        g.waitFor(
            () =>
                frame.evaluate(() => {
                    const p =
                        document.querySelector(".bloom-page").parentElement
                            .classList;
                    if (p.contains("drag-activity-correct")) return "correct";
                    if (p.contains("drag-activity-wrong")) return "wrong";
                }),
            "Check showed no result",
            20000,
        );
    const check = async (midShot) => {
        await g.clickCenter(b.page, frame.locator(".check-button"));
        if (midShot) {
            await g.waitFor(
                async () => (await lit()) === "2",
                "the count never reached two",
                10000,
            );
            await snap(midShot);
        }
        return result();
    };
    const playing = () =>
        g.waitFor(
            async () =>
                (await frame
                    .locator('[data-game-role="bowl"][data-game-playing]')
                    .count()) > 0,
            "the game script never started",
            15000,
        );
    const oldZoom = await g.setZoom(b.page, 110);
    for (const p of pages) {
        const name = (s) => `${p.es ? "es" : p.n}-${s}`;
        // The "six" page: every tab and moment. The Spanish copy: its Start tab and one right round.
        // The other rounds differ from "six" only in their number: their Start tab.
        const full = p.n === 6 && !p.es;
        for (const [i, tab] of (full
            ? ["Start", "Correct", "Wrong"]
            : ["Start"]
        ).entries()) {
            await toTab(p.id, tab);
            await frame.evaluate(() => window.scrollTo(0, 0));
            await snap(name(`${i + 1}-${tab.toLowerCase()}-tab`));
        }
        if (!full && !p.es) continue;
        await g.gameTab(b.page, "Play");
        await playing();
        const log = [];
        const expect = (what, got, want) =>
            log.push(
                `${what} -> ${got}${got === want ? "" : `  UNEXPECTED (wanted ${want})`}`,
            );
        if (p.es) {
            await addBeans(p.n);
            expect(
                `put ${p.n}, check`,
                await check(name("5-counting")),
                "correct",
            );
            await snap(name("6-correct"));
        } else {
            await snap(name("4-play-start"));
            // Wrong first: one too few, Check (Wrong), Try Again, add one, Check (Correct).
            await addBeans(p.n - 1);
            await snap(name("5-beans-in"));
            expect(
                `put ${p.n - 1}, check`,
                await check(name("6-counting")),
                "wrong",
            );
            await snap(name("7-wrong"));
            log.push(`  lit ${await lit()}`);
            await g.clickCenter(b.page, frame.locator(".try-again-button"));
            await addBeans(1);
            expect(
                `try again, add one (${await inBowl()}), check`,
                await check(""),
                "correct",
            );
            await snap(name("8-correct"));
            // Too many, one taken back out to the heap, Check; then Show Answer.
            await g.gameTab(b.page, "Start");
            await g.gameTab(b.page, "Play");
            await playing();
            await g.waitFor(
                async () => (await inBowl()) === 0 && (await inHeap()) === 12,
                "Play did not start afresh",
                15000,
            );
            await addBeans(Math.min(p.n + 2, 11));
            log.push(
                `dragged ${Math.min(p.n + 2, 11)}, the bowl holds ${await inBowl()}, the heap ${await inHeap()}`,
            );
            await removeBean(name("9"));
            const n = await inBowl();
            expect(
                `took one out (${n} in the bowl, ${await inHeap()} in the heap), check`,
                await check(""),
                n === p.n ? "correct" : "wrong",
            );
            if (n !== p.n)
                await g.clickCenter(b.page, frame.locator(".try-again-button"));
            await g.gameTab(b.page, "Start");
            await g.gameTab(b.page, "Play");
            await playing();
            // Show Answer shows only with the Wrong screen.
            await addBeans(2);
            expect("put 2, check", await check(""), "wrong");
            await g.clickCenter(b.page, frame.locator(".show-correct-button"));
            await g.waitFor(
                async () =>
                    (await inBowl()) === p.n && (await lit()) === String(p.n),
                "Show Answer did not count the right number",
                20000,
            );
            // The count is over when no bean is lit (the last word stays lit).
            await g.waitFor(
                async () =>
                    (await frame
                        .locator(".fill-bowl-bean.fill-bowl-lit")
                        .count()) === 0,
                "the count never finished",
                10000,
            );
            await snap(name("10-show-answer"));
            log.push(
                `show answer -> ${await inBowl()} beans counted, heap ${await inHeap()}; Check showing: ${await frame.locator(".check-button").isVisible()}; Try Again showing: ${await frame.locator(".try-again-button").isVisible()}`,
            );
        }
        console.log(`page ${p.es ? "es" : p.n}:\n ` + log.join("\n "));
        await g.gameTab(b.page, "Start");
    }
    await g.setZoom(b.page, oldZoom);
} else if (step === "verify") {
    const id = gamePages().find((p) => p.n === 6 && !p.es).id;
    const section = () => {
        const s = htm();
        const i = s.indexOf(`id="${id}"`);
        return s
            .slice(
                s.lastIndexOf("<div", i),
                s.indexOf('<div class="bloom-page', i),
            )
            .replace(/\s+/g, " ")
            .replace(/ (data-)?title="[^"]*"/g, "")
            .trim();
    };
    // Bloom may reorder a tag's attributes (restoring the DOM after Play) or a page's classes (on
    // reopen), data-fraction-of-page measures the result picture that shows, and the canvas's
    // tooltip comes with its line breaks escaped or not; none of them changes the content, so
    // compare without them.
    const norm = (x) =>
        x
            .replace(/ data-fraction-of-page="[^"]*"/g, "")
            .replace(/ (data-)?title="[^"]*"/g, "")
            .replace(
                /<([\w-]+)((?:\s+[\w:-]+="[^"]*")+)\s*(\/?)>/g,
                (m, tag, attrs, close) => {
                    const list = [
                        ...attrs.matchAll(/([\w:-]+)="([^"]*)"/g),
                    ].map(([, k, v]) =>
                        k === "class"
                            ? `${k}="${v.split(/\s+/).filter(Boolean).sort().join(" ")}"`
                            : `${k}="${v}"`,
                    );
                    return `<${tag} ${list.sort().join(" ")}${close}>`;
                },
            );
    const firstDifference = (x, y) => {
        let k = 0;
        while (x[k] === y[k]) k++;
        return ` a: ${x.slice(k - 100, k + 150)}\n b: ${y.slice(k - 100, k + 150)}`;
    };
    await toTab(id);
    const startCopy = norm(
        await frame.evaluate(() =>
            window.editablePageBundle.getPageContentForSaveWhenReady(),
        ),
    );
    await g.goToPage(b.page, beforeGames());
    const before = norm(section());
    await toTab(id, "Play");
    await g.waitFor(
        async () =>
            (await frame
                .locator('[data-game-role="bowl"][data-game-playing]')
                .count()) > 0,
        "the game never started",
        15000,
    );
    for (let i = 0; i < 3; i++) {
        const h = await frame
            .locator('[data-game-role="bean"]:not(.fill-bowl-taken)')
            .first()
            .boundingBox();
        const w = await frame.locator('[data-game-role="bowl"]').boundingBox();
        await b.page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
        await b.page.mouse.down();
        await b.page.mouse.move(
            w.x + w.width * (0.35 + i * 0.1),
            w.y + w.height * 0.35,
            { steps: 8 },
        );
        await b.page.mouse.up();
    }
    await g.clickCenter(b.page, frame.locator(".check-button"));
    await g.waitFor(
        () =>
            frame.evaluate(() =>
                /drag-activity-(correct|wrong)/.test(
                    document.querySelector(".bloom-page").parentElement
                        .className,
                ),
            ),
        "no result",
        15000,
    );
    const playCopy = norm(
        await frame.evaluate(() =>
            window.editablePageBundle.getPageContentForSaveWhenReady(),
        ),
    );
    console.log(
        "copy saved during Play equals copy saved on Start:",
        playCopy === startCopy,
    );
    if (playCopy !== startCopy)
        console.log(firstDifference(startCopy, playCopy));
    console.log(
        "still playing after the save:",
        await frame.locator('.fill-bowl-bean[data-in-bowl="true"]').count(),
        "beans in the bowl",
    );
    // Reopen while the page is on Play: Bloom saves it first. Bloom replaces its window as it reopens.
    await g
        .api(b.page, "workspace/openCollection", collectionFile)
        .catch(() => {});
    await b.close().catch(() => {});
    const b2 = await g.waitFor(
        () => g.openBook(port, collectionFile, bookId).catch(() => undefined),
        "could not reopen the book",
        180000,
    );
    await g.goToPage(b2.page, id);
    await g.showGameTool(b2.page);
    await g.gameTab(b2.page, "Start");
    await g.goToPage(b2.page, beforeGames());
    const after = norm(section());
    console.log(
        "page in the .htm unchanged by Play, save and reopen:",
        before === after,
    );
    if (before !== after) console.log(firstDifference(before, after));
    await g.goToPage(b2.page, id);
    await g.showGameTool(b2.page);
    await g.gameTab(b2.page, "Start");
    const palette = await b2.page
        .frame({ name: "toolbox" })
        .locator(`${g.gameToolPanel} [data-testid^="palette-"]`)
        .filter({ visible: true })
        .count();
    console.log(
        "Game tool shows its palette for the page:",
        palette,
        "items; data-game-script kept:",
        section().includes('data-game-script="fillTheBowl.js"'),
    );
    await b2.close().catch(() => {});
}
await b.close().catch(() => {});
process.exit(0);
