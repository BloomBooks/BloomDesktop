#!/usr/bin/env node
// Plays a page of a book as a reader does, one of Bloom's games or a game from another program, and takes a picture of each step. It has no
// window, and never touches Bloom or the book. It needs Node 20 or later, and Microsoft Edge or Google Chrome.

import fs from "node:fs";
import path from "node:path";
import { all, attr, bookFile, has, parseBook } from "../lib/books.mjs";
import {
    checkOutputPlace,
    hintOnQuotes,
    numberOption,
    runTool,
    ToolError,
} from "../lib/command.mjs";
import { outsideSandbox } from "../lib/sandbox.mjs";
import { withBrowser } from "./browser.mjs";
import { compose, figure } from "./page-pictures.mjs";
import {
    kPlayOptions,
    openGame,
    openWidget,
    readAnswers,
    stateOf,
} from "./player.mjs";

const kUsage = `Plays a page as a reader does, without a window, and shows the steps on one picture, sheet.png (and sheet2.png, …).

  node play-page.mjs <book> --page <number or page id> --out <folder>                  a game page: the start, a wrong answer, the right one
  node play-page.mjs <book> --page <number or page id> --out <folder> --steps "<steps>" your own moves, on a game page or in a widget
  node play-page.mjs ... --beside <folder>    puts the pictures of an earlier run with the same names on the left: the original beside the new page

Several pages of the book: --page 12,13,14. Steps have a semicolon between them:

  shot <name>              a picture of the page as it is now. The name is of a-z, 0-9 and hyphens
  tap <thing>              drag <thing> to <thing>          type <words> into <thing>
  scroll <thing> by <n>    turns the mouse wheel over a drawer or a list, 120 for one notch on, -120 for one back
  wait <seconds>           list    names everything that shows. Do this first in a widget that you do not know
  slide <id>               goes to a slide of an ActivePresenter widget
  right | wrong            gives a right or a wrong answer on a game page, without tapping Check

A <thing> is its words or its name from "list", or a place in the picture of 1280 pixels width, as 640,300. On a game page there
are "piece <id>", "place <id>", check, try again, show answer, next and play again.

  --width <n>   width of each picture on the sheet (480)
  --seed <n>    another random order

Exit code: 0 done, 3 a page could not be played to its end, 1 could not work.`;

const kOnSheet = 12;

/** The pages with these numbers or ids, each { id, name, widget? }, where `widget` is the path of the widget's .html file. */
export function findPages(folder, wanted) {
    const document = parseBook(fs.readFileSync(bookFile(folder), "utf8"));
    const pages = all(document, (n) => has(n, "bloom-page"));
    return wanted.map((name) => {
        const page = pages.find(
            (p) =>
                attr(p, "id") === name || attr(p, "data-page-number") === name,
        );
        if (!page) throw new ToolError(`There is no page ${name}.`);
        const frame = all(
            page,
            (n) =>
                n.tagName === "iframe" &&
                /^activities\//.test(attr(n, "src") ?? ""),
        )[0];
        return {
            id: attr(page, "id"),
            name,
            widget:
                frame &&
                path.join(
                    folder,
                    decodeURIComponent(attr(frame, "src").split(/[?#]/)[0]),
                ),
        };
    });
}

/** Gives an answer on a game page, or throws if this tool cannot. Returns false when the page takes no wrong answer. */
async function answer(stage, isRight) {
    const {
        activity,
        script,
        settings,
        rights,
        wrongs,
        places,
        pieces,
        roles,
    } = await readAnswers(stage);
    // The scripts that games-from-widget puts in a book.
    if (/^typed-answers\b/.test(script)) {
        for (const { at, value } of roles.filter((r) => r.role === "answer"))
            await stage.type(
                isRight ? value.split("|").find(Boolean) : "0000",
                at,
            );
        return;
    }
    if (/^tap-place\b/.test(script)) {
        const spots = roles.filter((r) => r.role === "place");
        for (const { at } of isRight ? spots : spots.slice(1))
            await stage.tap(at);
        const picture = roles.find((r) => r.role === "picture");
        if (!isRight) await stage.tap(picture.at);
        return;
    }
    if (script)
        throw new ToolError(
            "This page has rules of its own. Say the moves with --steps.",
        );
    if (activity === "multiple-choice") {
        let chosen = rights;
        if (!isRight)
            chosen = wrongs.length ? wrongs.slice(0, 1) : rights.slice(1);
        for (const at of chosen) await stage.tap(at);
        return;
    }
    if (activity === "drag-sort-sentence") {
        if (isRight) await orderWords(stage);
        return;
    }
    if (activity !== "drag-image-to-target")
        throw new ToolError(
            "This tool cannot answer an older kind of game. Say the moves with --steps.",
        );
    const free = new Set(pieces);
    const take = (fits) => {
        const found = [...free].findLast(fits);
        free.delete(found);
        return found;
    };
    if (!isRight) {
        for (const place of places) {
            const piece = take(
                ({ id }) =>
                    id !== place.own &&
                    (!place.accepts || place.accepts.includes(id)),
            );
            if (piece) return stage.drag(piece.at, place.at);
        }
        // Every piece fits, so a wrong answer is one that is not finished.
        const needed = places.reduce((sum, p) => sum + p.needs, 0);
        if (settings.showCheckButton === false || needed < 2) return false;
        const piece = take(({ id }) => id === places[0].own);
        return stage.drag(piece.at, places[0].at);
    }
    for (const place of places)
        for (let i = 0; i < place.needs; i++) {
            const piece = take(({ id }) => id === place.own);
            if (!piece)
                throw new ToolError(
                    `There are too few pieces for ${place.own}.`,
                );
            await stage.drag(piece.at, place.at);
        }
}

/** Puts the words of every sentence in order, one drag at a time. */
async function orderWords(stage) {
    const look = () =>
        stage.tab.run(() => {
            const page = document.querySelector(
                ".swiper-slide-active .bloom-page",
            );
            const whole = page.getBoundingClientRect();
            return [...page.querySelectorAll(".drag-item-random-sentence")].map(
                (sentence) => ({
                    right: sentence.dataset.answer.split(" "),
                    words: [
                        ...sentence.querySelectorAll(".drag-item-order-word"),
                    ]
                        .filter((e) => e.checkVisibility())
                        .map((e) => {
                            const r = e.getBoundingClientRect();
                            return {
                                word: e.textContent,
                                left: r.left - whole.left,
                                right: r.right - whole.left,
                                y: r.top + r.height / 2 - whole.top,
                            };
                        }),
                }),
            );
        });
    const at = (x, y) => `${Math.round(x)},${Math.round(y)}`;
    for (let moves = 0; moves < 80; moves++) {
        const off = (await look())
            .map(({ right, words }) => ({
                right,
                words,
                to: words.findIndex((w, i) => w.word !== right[i]),
            }))
            .find(({ to }) => to >= 0);
        if (!off) return;
        const from = off.words.findIndex(
            (w, i) => i > off.to && w.word === off.right[off.to],
        );
        const [a, b] = [off.words[from], off.words[off.to]];
        await stage.drag(at((a.left + a.right) / 2, a.y), at(b.left + 5, b.y));
        await stage.wait(0.3); // while the others move aside
    }
    throw new ToolError("The words could not be put in order.");
}

/** Plays all words of a page with the script tap-picture.js, and the first of them wrong too. */
async function playWords(stage, tasks, shoot, say) {
    let isFine = true;
    /** Taps a picture, which a drawer may first have to bring into sight. */
    const tapChoice = async (value) => {
        for (let turns = 0; turns < 30; turns++) {
            const list = await stage.list();
            const middle = (o) => o.x + o.width / 2;
            const choice = list.find((o) => o.name === `choice ${value}`);
            const drawer = list.find((o) => o.kind === "drawer");
            let off = 0;
            // What is out of sight, or lies under a stack or a button at the end.
            if (choice.isCovered)
                off = middle(choice) < middle(drawer) ? -1 : 1;
            if (!off) return stage.tap(`choice ${value}`);
            await stage.scroll(drawer.name, off * 120);
            await stage.wait(0.5);
        }
        throw new ToolError(`"choice ${value}" did not come into sight.`);
    };
    await stage.tap("play");
    await stage.wait(2);
    await shoot(stage, "word");
    if (tasks > 1) {
        await tapChoice(2);
        await stage.wait(1);
        const isStill = (await stage.list()).every((o) => o.name !== "next");
        say(`a wrong picture: ${isStill ? "the word waits" : "IT WENT ON"}`);
        isFine &&= isStill;
    }
    for (let word = 1; word <= tasks; word++) {
        await tapChoice(word);
        await stage.wait(1.5);
        const buttons = await buttonsOf(stage);
        const isRight =
            buttons.includes(word < tasks ? "next" : "play again") ||
            buttons.includes("next");
        say(`word ${word}: ${isRight ? "right" : "NOTHING HAPPENED"}`);
        isFine &&= isRight;
        if (word === 1 || word === tasks) await shoot(stage, `right-${word}`);
        if (word < tasks) await stage.tap("next");
        await stage.wait(1.5);
    }
    say(`sounds: ${(await stage.heard()).join(", ") || "none"}`);
    return isFine;
}

const buttonsOf = async (stage) =>
    (await stage.list())
        .filter((o) => o.kind === "button" && o.state !== "off")
        .map((o) => o.name);

/** Whether an answer was judged as it should be. Without Check, a wrong answer may only be marked, while play goes on. */
export const isJudgedAs = (expected, state, hasCheck) =>
    state === expected ||
    (!hasCheck && expected === "wrong" && state === "playing");

/** Plays a game page through its states. Returns whether each came out as it should. */
async function playThrough(open, shoot, say) {
    let stage = await open();
    await shoot(stage, "start");
    const { settings, activity, script, tasks } = await readAnswers(stage);
    if (!activity || /^just-look\b/.test(script)) {
        await stage.wait(2);
        say(
            `a page to look at. Sounds: ${(await stage.heard()).join(", ") || "none"}`,
        );
        return true;
    }
    if (/^tap-picture\b/.test(script))
        return playWords(stage, tasks, shoot, say);
    const hasCheck = settings.showCheckButton !== false;
    let isFine = true;
    const judge = async (name, expected) => {
        if (hasCheck) await stage.tap("check");
        await stage.wait(1);
        const state = await stateOf(stage);
        const tries = settings.allowTriesPerTask;
        const isAsExpected = isJudgedAs(expected, state, hasCheck);
        if (!isAsExpected) isFine = false;
        say(
            `${name}: ${state}${isAsExpected ? "" : `, but it should be ${expected}`}. Buttons: ${(await buttonsOf(stage)).join(", ") || "none"}${tries && expected === "wrong" ? ` (tries: ${tries})` : ""}`,
        );
        await shoot(stage, name);
    };
    const canBeWrong = (await answer(stage, false)) !== false;
    if (canBeWrong) await judge("wrong", "wrong");
    else say("wrong: the page takes no wrong answer");
    for (
        let tries = 1;
        canBeWrong && tries < Math.min(settings.allowTriesPerTask ?? 1, 10);
        tries++
    ) {
        if (hasCheck) await stage.tap("try again");
        await stage.wait(0.5);
        if (tries === 1) await shoot(stage, "try-again");
        const keeps =
            settings.tryAgainKeepsPlayersWork ||
            activity === "drag-sort-sentence";
        if (!keeps || !hasCheck) await answer(stage, false);
        if (tries + 1 === settings.allowTriesPerTask)
            await judge("last-wrong", "wrong");
        else if (hasCheck) await stage.tap("check");
        await stage.wait(0.5);
    }
    stage = await open();
    await answer(stage, true);
    await judge("right", "right");
    say(`sounds: ${(await stage.heard()).join(", ") || "none"}`);
    return isFine;
}

/** Carries out the steps that somebody wrote. */
async function runSteps(stage, steps, shoot, say) {
    for (const step of steps
        .split(/[;\n]/)
        .map((s) => s.trim())
        .filter(Boolean)) {
        const [verb, ...others] = step.split(/\s+/);
        const rest = others.join(" ").replaceAll('"', "");
        const two = (word) => {
            const at = rest.lastIndexOf(` ${word} `);
            if (at < 0) throw new ToolError(`"${step}" needs "${word}".`);
            return [rest.slice(0, at), rest.slice(at + word.length + 2)];
        };
        if (verb === "shot") {
            if (!/^[a-z0-9-]+$/.test(rest))
                throw new ToolError(
                    `"${rest}" cannot be the name of a picture.`,
                );
            await shoot(stage, rest);
        } else if (verb === "tap") await stage.tap(rest);
        else if (verb === "drag") await stage.drag(...two("to"));
        else if (verb === "type") await stage.type(...two("into"));
        else if (verb === "scroll") {
            const [what, by] = two("by");
            await stage.scroll(what, Number(by));
        } else if (verb === "wait") await stage.wait(Number(rest));
        else if (verb === "slide") {
            await stage.goToSlide(Number(rest));
            await stage.wait(2);
        } else if (verb === "right" || verb === "wrong")
            await answer(stage, verb === "right");
        else if (verb === "list")
            for (const o of await stage.list())
                say(
                    `  ${[o.kind, `"${o.name}"`, o.text && o.text !== o.name && `words "${o.text.slice(0, 80)}"`, `at ${o.x},${o.y} size ${o.width}x${o.height}`, o.state].filter(Boolean).join(" ")}`,
                );
        else throw new ToolError(`There is no step "${verb}".\n\n${kUsage}`);
    }
    say(`sounds: ${(await stage.heard()).join(", ") || "none"}`);
}

/** Puts the pictures on one sheet, each beside the one of the same name in the folder `beside`. */
async function makeSheet(browser, shots, beside, width, sheet) {
    const size = (png) => ({
        width,
        height: Math.round(
            (width * png.readUInt32BE(20)) / png.readUInt32BE(16),
        ),
    });
    const one = (file, label) => {
        const png = fs.readFileSync(file);
        return figure({ png, ...size(png), label });
    };
    const inside = shots
        .map(({ name, file }) => {
            const old = beside && path.join(beside, path.basename(file));
            if (!old) return one(file, name);
            return `<div style="display:flex;gap:8px">${fs.existsSync(old) ? one(old, `${name}: before`) : ""}${one(file, name)}</div>`;
        })
        .join("");
    await compose(
        browser,
        `<main style="max-width:${width * 2 + 60}px">${inside}</main>`,
        sheet,
    );
    return sheet;
}

/** The width of a slide in the numbers of its file. The player shows it smaller when it has a bar of its own. */
const kSlideWidth = 1280;

/**
 * For convert-widget.mjs: measures slides of an ActivePresenter widget. `requests` is [{ slide, hide, blank }], where `hide` and
 * `blank` are places in the list of the slide's objects: those not to have in the picture at all, or without their words. Or it is
 * { dialog, draw, seconds }, for a picture of only these things of a pop-up, on nothing, once it has come to rest.
 */
async function measureSlides(browser, widget, requests, out) {
    const stage = await openWidget(browser, widget, { allSlides: true });
    const slides = [];
    for (const { slide, hide, blank, ...other } of requests) {
        if (other.dialog) {
            slides.push(await drawDialog(stage, other, out));
            continue;
        }
        await stage.goToSlide(slide);
        await stage.wait(2.5);
        const boxes = await stage.tab.run(
            (hide, blank, slideWidth) => {
                const [show] = Object.values(window.AtomiAP.presentations);
                const id = show.slideId(show.slideIndex);
                const slide = [...document.querySelectorAll(".ap-slide")].find(
                    (e) => e.checkVisibility(),
                );
                const whole = slide.getBoundingClientRect();
                const scale = slideWidth / whole.width;
                const number = (e) => Number(e.id.split("-").at(-1));
                const objects = [
                    ...slide.parentElement.querySelectorAll(".ap-ctrl"),
                ]
                    .filter((e) => /-\d+$/.test(e.id))
                    .sort((a, b) => number(a) - number(b));
                const rects = objects.map((e) => {
                    const inSlide = (r) =>
                        [r.x - whole.x, r.y - whole.y, r.width, r.height].map(
                            (n) => Math.round(n * scale * 10) / 10,
                        );
                    const range = document.createRange();
                    range.selectNodeContents(e);
                    // An author moves words down with empty lines above them.
                    const lines = [...e.querySelectorAll("p")];
                    const full = lines.filter((p) => p.textContent.trim());
                    if (lines.length) {
                        range.setStart(full[0] ?? lines[0], 0);
                        range.setEndAfter(full.at(-1) ?? lines.at(-1));
                    }
                    return {
                        label: e.getAttribute("aria-label") ?? "",
                        shows: e.checkVisibility({ visibilityProperty: true }),
                        box: inSlide(e.getBoundingClientRect()),
                        ...(e.innerText?.trim() && {
                            words: inSlide(range.getBoundingClientRect()),
                            // Each line starts clearly lower than the one before.
                            lines: [...range.getClientRects()]
                                .filter((line) => line.width > 1)
                                .map((line) => line.bottom)
                                .sort((a, b) => a - b)
                                .filter((y, i, all) => !i || y > all[i - 1] + 6)
                                .length,
                        }),
                    };
                });
                for (const i of hide)
                    objects[i]?.style.setProperty("opacity", "0", "important");
                for (const i of blank)
                    for (const e of objects[i]?.querySelectorAll("p, span") ??
                        [])
                        e.style.setProperty(
                            "visibility",
                            "hidden",
                            "important",
                        );
                return { id, rects };
            },
            hide,
            blank,
            kSlideWidth,
        );
        await stage.wait(0.2);
        const picture = `slide-${slide}.png`;
        fs.writeFileSync(path.join(out, picture), await stage.photograph(2560));
        slides.push({ slide, picture, objects: boxes.rects });
    }
    await stage.close();
    fs.writeFileSync(path.join(out, "slides.json"), JSON.stringify(slides));
}

/** Shows a pop-up and photographs these of its things, without their words and with nothing behind them. */
async function drawDialog(stage, { dialog, draw, seconds }, out) {
    await stage.tab.run((id) => {
        const [show] = Object.values(window.AtomiAP.presentations);
        show.hideAllFeedbacks();
        show.showFeedbackById(id, -1);
    }, dialog);
    await stage.wait(seconds);
    const box = await stage.tab.run((draw) => {
        const number = (e) => Number(e.id.split("-").at(-1));
        const objects = [
            ...document.querySelectorAll(".ap-feedback-slides .ap-ctrl"),
        ]
            .filter((e) => /-\d+$/.test(e.id))
            .sort((a, b) => number(a) - number(b));
        const drawn = draw
            .map((i) => objects[i])
            .filter((e) => e?.checkVisibility({ visibilityProperty: true }));
        if (!drawn.length) return undefined;
        const style = document.createElement("style");
        style.id = "only-drawn";
        style.textContent = `* { visibility: hidden !important; }
            html, body { background: transparent !important; }
            .is-drawn, .is-drawn * { visibility: visible !important; }
            .is-drawn :is(p, span), .is-drawn .ap-ctrl:not(.is-drawn), .is-drawn .ap-ctrl:not(.is-drawn) * { visibility: hidden !important; }`;
        document.head.append(style);
        for (const e of drawn) e.classList.add("is-drawn");
        const slide = [...document.querySelectorAll(".ap-slide")]
            .find((e) => e.checkVisibility())
            .getBoundingClientRect();
        const rects = drawn.map((e) => e.getBoundingClientRect());
        // A line and a shadow reach a little farther than the thing.
        const edge = 8;
        const x = Math.max(
            slide.left,
            Math.min(...rects.map((r) => r.left)) - edge,
        );
        const y = Math.max(
            slide.top,
            Math.min(...rects.map((r) => r.top)) - edge,
        );
        const right = Math.min(
            slide.right,
            Math.max(...rects.map((r) => r.right)) + edge,
        );
        const bottom = Math.min(
            slide.bottom,
            Math.max(...rects.map((r) => r.bottom)) + edge,
        );
        return {
            x,
            y,
            width: right - x,
            height: bottom - y,
            slide: { x: slide.x, y: slide.y, width: slide.width },
        };
    }, draw);
    const found = { dialog };
    if (box?.width > 0 && box.height > 0) {
        found.picture = `dialog-${dialog.replace(/\W+/g, "-")}.png`;
        const scale = kSlideWidth / box.slide.width;
        await stage.tab.send("Emulation.setDefaultBackgroundColorOverride", {
            color: { r: 0, g: 0, b: 0, a: 0 },
        });
        fs.writeFileSync(
            path.join(out, found.picture),
            await stage.tab.photograph(box, 2 * scale),
        );
        await stage.tab.send("Emulation.setDefaultBackgroundColorOverride");
        found.box = [
            box.x - box.slide.x,
            box.y - box.slide.y,
            box.width,
            box.height,
        ].map((n) => Math.round(n * scale * 10) / 10);
    }
    await stage.tab.run(() => {
        document.getElementById("only-drawn")?.remove();
        for (const e of document.querySelectorAll(".is-drawn"))
            e.classList.remove("is-drawn");
        Object.values(window.AtomiAP.presentations)[0].hideAllFeedbacks();
    });
    return found;
}

async function main([given, ...others], options) {
    if (others.length || !options.out) throw new ToolError(kUsage);
    if (!fs.existsSync(given))
        throw new ToolError(
            `There is nothing at ${given}.${hintOnQuotes(given)}`,
        );
    const out = path.resolve(options.out);
    checkOutputPlace(path.join(out, "sheet.png"));
    fs.mkdirSync(out, { recursive: true });
    if (options.measure)
        return withBrowser(
            (browser) =>
                measureSlides(
                    browser,
                    path.resolve(given),
                    JSON.parse(fs.readFileSync(options.measure, "utf8")),
                    out,
                ),
            kPlayOptions,
        );
    if (!options.page) throw new ToolError(kUsage);
    const folder = path.resolve(given);
    const pages = findPages(
        folder,
        options.page.split(",").map((p) => p.trim()),
    );
    const width = numberOption(options, "width", 480);
    const seed = numberOption(options, "seed", 1);
    let isFine = true;
    await withBrowser(async (browser) => {
        const shots = [];
        for (const page of pages) {
            const say = (text) => console.log(text);
            if (pages.length > 1) say(`page ${page.name}`);
            const shoot = async (stage, name) => {
                const full = pages.length > 1 ? `${page.name}-${name}` : name;
                const file = path.join(out, `${full.slice(-60)}.png`);
                fs.writeFileSync(file, await stage.photograph(1280));
                shots.push({ name: full, file });
            };
            const open = () =>
                page.widget
                    ? openWidget(browser, page.widget, {
                          seed,
                          allSlides: /\bslide\b/.test(options.steps ?? ""),
                      })
                    : openGame(browser, bookFile(folder), page.id, { seed });
            const opened = [];
            const openOne = async () => {
                opened.push(await open());
                return opened.at(-1);
            };
            try {
                if (options.steps || page.widget) {
                    const stage = await openOne();
                    await runSteps(
                        stage,
                        options.steps ?? "shot start; list",
                        shoot,
                        say,
                    );
                } else if (!(await playThrough(openOne, shoot, say)))
                    isFine = false;
            } catch (error) {
                if (!(error instanceof ToolError)) throw error;
                say(`STOPPED: ${error.message}`);
                isFine = false;
            } finally {
                for (const stage of opened) await stage.close();
            }
        }
        // A picture with more on it would be made smaller before you see it.
        for (let i = 0; i < shots.length; i += kOnSheet)
            console.log(
                await makeSheet(
                    browser,
                    shots.slice(i, i + kOnSheet),
                    options.beside,
                    width,
                    path.join(out, `sheet${i ? i / kOnSheet + 1 : ""}.png`),
                ),
            );
    }, kPlayOptions);
    return isFine ? 0 : 3;
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    {
        page: text,
        out: text,
        steps: text,
        beside: text,
        width: text,
        seed: text,
        measure: text,
    },
    outsideSandbox(import.meta.url, main),
);
