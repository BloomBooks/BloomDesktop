// Worked example: builds, plays and checks the "Find Mouse a bed" page in A House for Mouse, plus a
// Spanish copy (script: example-findMouseABed.js, copied into the book folder as findMouseABed.js).
// The Start tab holds the prompt, Mouse and four places: Puppy, Parrot and Fish, each cut from the
// book's picture without the Mouse it shows, and the bookshelf. Each place has room beside it; the
// Wrong tab holds each wrong place's response (its dream picture and line) in that room, so the place
// stays in sight beside it; the Correct tab holds the winning dream beside the bookshelf, where Mouse
// stays when the player wins, and the winning line across the page under it. The template's Correct
// and Wrong pictures are deleted: the responses replace them, and a sticker does not belong over the
// book's art. The pages go before the drag game "Which dream goes with which bed?", which gives this
// game's answer away. Paths and the book are this one run's; copy the steps, not the constants.
//   node mouseBedExample.mjs <httpPort> build    add and fill the page, then the Spanish copy
//   node mouseBedExample.mjs <httpPort> shots    screenshots of every tab and moment of play
//   node mouseBedExample.mjs <httpPort> verify   save during Play, reopen, compare
import {
    readFileSync,
    readdirSync,
    copyFileSync,
    mkdirSync,
    existsSync,
} from "node:fs";
import * as g from "./bloomGame.mjs";

const [port, step] = [Number(process.argv[2]), process.argv[3]];
const bookDir = "D:/bloom-game-experiments/Games from AI/A House for Mouse";
const collectionFile =
    "D:/bloom-game-experiments/Games from AI/Games from AI.bloomCollection";
const bookId = "7a419033-4675-48e8-96d3-2463d07d703a";
const dragGamePage = "b9abee3f-f289-4684-891c-e5a463063302";
const beforeGames = "7a60d292-aaeb-499b-b239-b0aeb084cac0"; // the story's last page
const customGame = "82330919-7ed8-4684-bc4a-d6b53cdb5b74";
// Mouse cut from the book's page 3 picture (generated with the drawing kept, background removed),
// with the book's XMP.
const generated = "C:/Users/hatto/AppData/Local/Temp/rework";
const newPictures = ["mouse-book.png"];
const shots =
    "C:/Users/hatto/AppData/Roaming/orca/chat-scratch/62e46e6e097f07cad78beab20588204b/game-shots/round4/mouse-bed/";
const here = new URL(".", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
const img = (n) => `ASP_108_a_house_for_mouse_1_Page_${n}_Image_0001.jpg`;

// Each place: its picture, crop and box, and, for a wrong place, its dream picture and line with
// their boxes. In the A5 portrait canvas's pixels (559 x 794); the buttons sit at x 410-555, y 735-790.
// A place must not already show Mouse, so each crop is the most of the book's picture that leaves
// Mouse out: Puppy's nose and paw, Parrot's wings, feet and perch, and the whole fish. A crop's
// shape is its box's (the pictures are square).
const places = [
    {
        box: [8, 100, 130, 195],
        image: img("04"),
        crop: { x: 0.5, y: 0.22, w: 0.42, h: 0.63 },
        dream: img("05"),
        dreamBox: [146, 112, 125, 125],
        lineBox: [8, 299, 267, 46],
        line: "Bouncy and muddy! Try again.",
        es: "¡Saltarín y con barro! Prueba otra vez.",
    },
    {
        box: [284, 100, 143, 195],
        image: img("06"),
        crop: { x: 0.48, y: 0.1, w: 0.44, h: 0.6 },
        dream: img("07"),
        dreamBox: [435, 112, 116, 116],
        lineBox: [284, 299, 267, 46],
        line: "Noisy and wild! Try again.",
        es: "¡Ruidoso y salvaje! Prueba otra vez.",
    },
    {
        box: [8, 356, 208, 130],
        image: img("08"),
        crop: { x: 0.4, y: 0.15, w: 0.56, h: 0.35 },
        dream: img("09"),
        dreamBox: [226, 356, 140, 140],
        lineBox: [374, 362, 177, 128],
        line: "Cold and wet! Try again.",
        es: "¡Frío y mojado! Prueba otra vez.",
    },
    {
        box: [240, 510, 150, 150],
        image: img("12"),
        right: true,
        dream: img("13"),
        dreamBox: [400, 510, 150, 150],
        lineBox: [8, 668, 543, 60],
    },
];
// Mouse's home, left of the bookshelf with 50 px between them.
const mover = [8, 548, 180, 109];
const promptBox = [8, 4, 543, 92]; // two lines, for a longer translation
const prompt = {
    en: "Drag Mouse to a bed.",
    es: "Arrastra a Ratón a una cama.",
};
// One sentence a line ("\n" types Enter), across the page, so neither sentence breaks.
const win = {
    en: "Warm and cosy.\nGood night, Mouse!",
    es: "Calentito y a gusto.\n¡Buenas noches, Ratón!",
};

const htm = () =>
    readFileSync(
        `${bookDir}/${readdirSync(bookDir).find((n) => n.endsWith(".htm"))}`,
        "utf8",
    );
const pageText = (id) => {
    const h = htm();
    const i = h.indexOf(`id="${id}"`);
    const j = h.indexOf('class="bloom-page', i + 10);
    return h.slice(i, j < 0 ? undefined : j);
};
// The game pages in book order, each marked Spanish or not.
const gamePages = () =>
    [...htm().matchAll(/<div[^>]*class="bloom-page[^"]*"[^>]*>/g)]
        .filter((m) => m[0].includes('data-game-script="findMouseABed.js"'))
        .map((m) => {
            const id = m[0].match(/\bid="([^"]+)"/)[1];
            return { id, es: pageText(id).includes(prompt.es) };
        });

const b = await g.openBook(port, collectionFile, bookId);
const frame = g.pageFrame(b.page);
const sel = (role, n) =>
    `[data-game-role="${role}"]${n ? `[data-game-place="${n}"]` : ""}`;
const toTab = async (id, tab = "Start") => {
    await g.goToPage(b.page, id);
    await g.showGameTool(b.page);
    await g.gameTab(b.page, tab);
};
// Type each [tab, selector, text]; then leave the page (which saves it) and check the .htm.
// Bloom loses an edit made less than about two seconds before the page is left, so wait that long.
async function typeAll(id, texts) {
    for (let round = 0; round < 3; round++) {
        // A text of several paragraphs ("\n" types Enter) is in the .htm one paragraph at a time.
        const missing =
            round === 0
                ? texts
                : texts.filter(([, , t]) =>
                      t
                          .split("\n")
                          .some((s) => !pageText(id).includes(`>${s}<`)),
                  );
        if (!missing.length) return;
        for (const tab of ["Start", "Wrong", "Correct"]) {
            const here = missing.filter(([t]) => t === tab);
            if (!here.length) continue;
            await toTab(id, tab);
            const elements = await frame
                .locator(".bloom-canvas-element")
                .count();
            for (const [, s, t] of here)
                await g.typeIntoBox(
                    b.page,
                    frame
                        .locator(`${s} .bloom-editable`)
                        .filter({ visible: true })
                        .first(),
                    t,
                );
            if (
                (await frame.locator(".bloom-canvas-element").count()) !==
                elements
            )
                throw new Error(
                    "typing added canvas elements: a click hit a context control",
                );
        }
        await new Promise((r) => setTimeout(r, 2500));
        await g.goToPage(b.page, dragGamePage);
    }
    throw new Error(`page ${id} still lacks some of its texts`);
}

if (step === "build") {
    copyFileSync(
        `${here}/example-findMouseABed.js`,
        `${bookDir}/findMouseABed.js`,
    );
    // Bloom deletes pictures that no page uses when it opens a book, so copy the new ones in now,
    // while the book is open, and put them on the page before it reopens.
    for (const f of newPictures)
        if (!existsSync(`${bookDir}/${f}`))
            copyFileSync(`${generated}/${f}`, `${bookDir}/${f}`);
    for (const p of gamePages()) {
        await g.deletePage(b.page, p.id);
    }
    // After the story and before the drag game, so this game comes first.
    await g.goToPage(b.page, beforeGames);
    const id = await g.addGamePage(b.page, customGame);
    await toTab(id);
    // Drop an item from the palette onto the canvas and give the new element `attrs`. On the Start
    // tab, nth 1 is the "Fixed in place" item; on the Correct and Wrong tabs each item shows once,
    // and what it adds carries drag-item-correct or drag-item-wrong.
    const addTagged = async (testId, nth, attrs, at) => {
        await frame.evaluate(
            () =>
                (window.knownElements = new Set(
                    document.querySelectorAll(".bloom-canvas-element"),
                )),
        );
        await g.dropPaletteItem(b.page, testId, nth, at);
        await g.waitFor(
            () =>
                frame.evaluate(() =>
                    [
                        ...document.querySelectorAll(".bloom-canvas-element"),
                    ].some((e) => !window.knownElements.has(e)),
                ),
            "nothing was added",
            15000,
        );
        await frame.evaluate((attrs) => {
            const e = [
                ...document.querySelectorAll(".bloom-canvas-element"),
            ].find((x) => !window.knownElements.has(x));
            for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        }, attrs);
    };
    const boxOf = ([left, top, width, height]) => ({
        left,
        top,
        width,
        height,
    });
    // Delete the template's Correct or Wrong rectangle and GIF (on that tab).
    const deleteTemplateResult = async (kind) => {
        for (const sel of [
            `.bloom-gif.drag-item-${kind}`,
            `.drag-item-${kind}:not(.bloom-gif)`,
        ]) {
            const before = await frame.locator(".bloom-canvas-element").count();
            await frame.locator(sel).first().click({ force: true });
            // The Delete key deletes the selected element, but a click on a picture does not move
            // the keyboard focus into the page's frame, so the key would go elsewhere: focus it first.
            await frame.evaluate(() => window.focus());
            await b.page.keyboard.press("Delete");
            await g.waitFor(
                async () =>
                    (await frame.locator(".bloom-canvas-element").count()) ===
                    before - 1,
                `the Delete key did not delete ${sel}`,
                10000,
            );
        }
    };
    await addTagged(
        "palette-none",
        1,
        { "data-game-role": "prompt" },
        { x: 0.5, y: 0.05 },
    );
    await addTagged(
        "palette-image",
        1,
        { "data-game-role": "mover" },
        { x: 0.5, y: 0.5 },
    );
    for (const [i, p] of places.entries())
        await addTagged(
            "palette-image",
            1,
            {
                "data-game-role": "place",
                "data-game-place": String(i + 1),
                ...(p.right ? { "data-game-right": "true" } : {}),
            },
            { x: 0.2 + 0.12 * i, y: 0.3 },
        );
    await g.setPicture(b.page, frame.locator(sel("mover")), {
        image: "mouse-book.png",
        ...boxOf(mover),
    });
    for (const [i, p] of places.entries())
        await g.setPicture(b.page, frame.locator(sel("place", i + 1)), {
            image: p.image,
            crop: p.crop,
            ...boxOf(p.box),
        });
    await frame.evaluate(
        (box) =>
            Object.assign(
                document.querySelector('[data-game-role="prompt"]').style,
                {
                    left: box[0] + "px",
                    top: box[1] + "px",
                    width: box[2] + "px",
                    height: box[3] + "px",
                },
            ),
        promptBox,
    );
    // The game's one task has no values, and the page has no Check button: each drop is an answer.
    await frame.evaluate(() => {
        const page = document.querySelector(".bloom-page");
        page.setAttribute("data-game-script", "findMouseABed.js");
        page.setAttribute("data-game-tasks", JSON.stringify([{}]));
        page.setAttribute(
            "data-game-settings",
            JSON.stringify({ showCheckButton: false }),
        );
    });

    // Each place's response: its dream and its line, in the room beside the place. A wrong place's
    // goes on the Wrong tab, the bookshelf's on the Correct tab; the template's own Wrong and
    // Correct items go first.
    for (const kind of ["wrong", "correct"]) {
        await g.gameTab(b.page, kind === "wrong" ? "Wrong" : "Correct");
        await deleteTemplateResult(kind);
        for (const [i, p] of places.entries()) {
            if (!p.right !== (kind === "wrong")) continue;
            const n = String(i + 1);
            await addTagged(
                "palette-image",
                0,
                { "data-game-role": "dream", "data-game-place": n },
                { x: 0.5, y: 0.5 },
            );
            await g.setPicture(b.page, frame.locator(sel("dream", n)), {
                image: p.dream,
                ...boxOf(p.dreamBox),
            });
            await addTagged(
                "palette-none",
                0,
                { "data-game-role": "line", "data-game-place": n },
                { x: 0.5, y: 0.5 },
            );
        }
    }
    await frame.evaluate(
        (boxes) => {
            for (const [n, [l, t, w, h]] of Object.entries(boxes)) {
                const line = document.querySelector(
                    `[data-game-role="line"][data-game-place="${n}"]`,
                );
                // The smaller of the Game tool's text styles, as the Format dialog would set it.
                line.querySelectorAll(".GameTextMediumCenter-style").forEach(
                    (ed) =>
                        ed.classList.replace(
                            "GameTextMediumCenter-style",
                            "GameTextSmallCenter-style",
                        ),
                );
                Object.assign(line.style, {
                    left: l + "px",
                    top: t + "px",
                    width: w + "px",
                    height: h + "px",
                });
            }
        },
        Object.fromEntries(places.map((p, i) => [i + 1, p.lineBox])),
    );
    const texts = (lang) => [
        ["Start", sel("prompt"), prompt[lang]],
        // Bottom box first: a selected element's context controls cover the box right under it.
        ...[...places.entries()]
            .reverse()
            .filter(([, p]) => !p.right)
            .map(([i, p]) => [
                "Wrong",
                sel("line", i + 1),
                lang === "en" ? p.line : p.es,
            ]),
        [
            "Correct",
            sel("line", places.findIndex((p) => p.right) + 1),
            win[lang],
        ],
    ];
    await typeAll(id, texts("en"));
    // The translation: duplicate the page and retype every text, as a translator would.
    await toTab(id);
    const before = new Set(await g.pageIds(b.page));
    await g.api(b.page, "edit/pageControls/duplicatePage", "");
    const copy = await g.waitFor(
        async () => (await g.pageIds(b.page)).find((x) => !before.has(x)),
        "no copy was made",
        60000,
    );
    await typeAll(copy, texts("es"));
    console.log(
        gamePages(),
        "drag game after them:",
        (await g.pageIds(b.page)).indexOf(dragGamePage) >
            (await g.pageIds(b.page)).indexOf(copy),
    );
} else if (step === "shots") {
    mkdirSync(shots, { recursive: true });
    // The mouse goes off the tab bar first: a hovered tab label looks like the active one.
    const snap = async (name) => {
        await b.page.mouse.move(5, 700);
        await b.page.screenshot({ path: shots + name + ".png" });
    };
    const center = async (loc) => {
        const r = await loc.boundingBox();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const state = () =>
        frame.evaluate(() =>
            document
                .querySelector('[data-game-role="mover"]')
                .getAttribute("data-game-state"),
        );
    // Which places' responses show, and whether the Correct screen does.
    const showing = () =>
        frame.evaluate(() => ({
            wrong: [...document.querySelectorAll(".drag-item-wrong")]
                .filter((e) => getComputedStyle(e).display !== "none")
                .map((e) => e.getAttribute("data-game-place")),
            correct: document
                .querySelector(".bloom-page")
                .parentElement.classList.contains("drag-activity-correct"),
        }));
    const oldZoom = await g.setZoom(b.page, 110);
    for (const p of gamePages()) {
        const name = (s) => `${p.es ? "es-" : ""}${s}`;
        for (const [i, tab] of ["Start", "Correct", "Wrong"].entries()) {
            if (p.es && tab !== "Start") continue;
            await toTab(p.id, tab);
            await frame.evaluate(() => window.scrollTo(0, 0));
            await snap(name(`${i + 1}-${tab.toLowerCase()}-tab`));
        }
        await toTab(p.id, "Play");
        await g.waitFor(
            async () => (await state()) === "home",
            "the game script never started",
            15000,
        );
        await snap(name("4-play-start"));
        const log = [];
        const turned = () =>
            frame.evaluate(() =>
                /rotate\((?!0)/.test(
                    document.querySelector('[data-game-role="mover"]').style
                        .transform,
                ),
            );
        log.push(
            `Mouse wiggles at the start: ${await g.waitFor(turned, "Mouse never wiggled", 5000)}`,
        );
        if (!p.es) await snap(name("4b-wiggle"));
        await g.waitFor(
            async () => !(await turned()),
            "the wiggle never ended",
            5000,
        );
        const rightN = places.findIndex((q) => q.right) + 1;
        // Send Mouse to place n by dragging it there, or by tapping the place; check what shows.
        const send = async (n, how, shot) => {
            const from = await center(frame.locator(sel("mover")));
            const to = await center(frame.locator(sel("place", n)));
            if (how === "tap")
                await b.page.mouse.click(to.x, to.y, { delay: g.kPressMs });
            else {
                await b.page.mouse.move(from.x, from.y);
                await b.page.mouse.down();
                await b.page.mouse.move(to.x, to.y, { steps: 15 });
                await b.page.mouse.up();
            }
            const right = n === rightN;
            const s = await g.waitFor(
                async () => {
                    const now = await showing();
                    return right ? now.correct && now : now.wrong.length && now;
                },
                `place ${n} (${how}) showed nothing`,
                5000,
            );
            await new Promise((r) => setTimeout(r, 700)); // let Mouse and the response settle
            if (shot) await snap(name(shot));
            const m = await frame.locator(sel("mover")).boundingBox();
            const pl = await frame.locator(sel("place", n)).boundingBox();
            const onPlace =
                m.x + m.width / 2 > pl.x &&
                m.x + m.width / 2 < pl.x + pl.width &&
                m.y + m.height / 2 > pl.y &&
                m.y + m.height / 2 < pl.y + pl.height;
            if (right) {
                log.push(
                    `place ${n} by ${how}: Correct screen ${s.correct}; wrong responses showing [${s.wrong}]; Mouse on the shelf ${onPlace}`,
                );
                return;
            }
            log.push(
                `place ${n} by ${how}: responses showing [${s.wrong}]; Mouse on the place ${onPlace}`,
            );
            await g.clickCenter(b.page, frame.locator(".try-again-button"));
            await g.waitFor(
                async () =>
                    (await state()) === "home" &&
                    (await showing()).wrong.length === 0,
                `Mouse did not go home after place ${n}`,
                8000,
            );
            const back = await center(frame.locator(sel("mover")));
            log.push(
                `  Mouse back home ${Math.abs(back.x - from.x) < 2 && Math.abs(back.y - from.y) < 2}`,
            );
        };
        // Play again after a win: leave Play and come back, as a tester does.
        const playAgain = async () => {
            await toTab(p.id, "Start");
            await toTab(p.id, "Play");
            await g.waitFor(
                async () =>
                    (await state()) === "home" && !(await showing()).correct,
                "the game did not start again",
                15000,
            );
            log.push("Start and back to Play: Mouse home, Correct screen gone");
        };
        // Show Answer after a wrong place sends Mouse to the right one.
        const showAnswer = async (n) => {
            const to = await center(frame.locator(sel("place", n)));
            await b.page.mouse.click(to.x, to.y, { delay: g.kPressMs });
            await g.waitFor(
                async () => (await showing()).wrong.length,
                "the wrong place showed nothing",
                5000,
            );
            await g.clickCenter(b.page, frame.locator(".show-correct-button"));
            await new Promise((r) => setTimeout(r, 900)); // let Mouse travel
            const m = await frame.locator(sel("mover")).boundingBox();
            const pl = await frame.locator(sel("place", rightN)).boundingBox();
            const there =
                m.x + m.width / 2 > pl.x &&
                m.x + m.width / 2 < pl.x + pl.width &&
                m.y + m.height / 2 > pl.y &&
                m.y + m.height / 2 < pl.y + pl.height;
            log.push(
                `Show Answer after place ${n}: Mouse on the right place ${there}; responses showing [${(await showing()).wrong}]`,
            );
        };
        if (p.es) {
            await send(3, "drag", "5-wrong-place3");
            await send(rightN, "tap", "6-win");
        } else {
            for (const [i, q] of places.entries()) {
                if (q.right) continue;
                await send(i + 1, "drag", `5-wrong-place${i + 1}-drag`);
                await send(i + 1, "tap", `5-wrong-place${i + 1}-tap`);
            }
            await send(rightN, "drag", "6-win");
            await playAgain();
            await snap(name("7-play-again"));
            await send(rightN, "tap", "8-win-by-tap");
            await playAgain();
            await showAnswer(places.findIndex((q) => !q.right) + 1);
            await snap(name("9-show-answer"));
        }
        console.log(`${p.es ? "Spanish" : "English"}:\n ` + log.join("\n "));
        await g.gameTab(b.page, "Start");
    }
    await g.setZoom(b.page, oldZoom);
} else if (step === "verify") {
    const id = gamePages().find((p) => !p.es).id;
    const section = () =>
        pageText(id)
            .replace(/\s+/g, " ")
            .replace(/ (data-)?title="[^"]*"/g, "")
            .trim();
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
    await g.goToPage(b.page, dragGamePage);
    const before = norm(section());
    await toTab(id, "Play");
    const state = () =>
        frame.evaluate(() =>
            document
                .querySelector('[data-game-role="mover"]')
                .getAttribute("data-game-state"),
        );
    await g.waitFor(
        async () => (await state()) === "home",
        "the game never started",
        15000,
    );
    // Mid-answer: Mouse on the fish, its response showing.
    const c = async (s) => {
        const r = await frame.locator(s).boundingBox();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const from = await c(sel("mover")),
        to = await c(sel("place", 3)); // the fish
    await b.page.mouse.move(from.x, from.y);
    await b.page.mouse.down();
    await b.page.mouse.move(to.x, to.y, { steps: 10 });
    await b.page.mouse.up();
    await g.waitFor(
        async () => (await state()) === "answering",
        "no answer",
        5000,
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
    await g.goToPage(b2.page, dragGamePage);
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
        "items; script kept:",
        section().includes('data-game-script="findMouseABed.js"'),
    );
    await b2.close().catch(() => {});
}
await b.close().catch(() => {});
process.exit(0);
