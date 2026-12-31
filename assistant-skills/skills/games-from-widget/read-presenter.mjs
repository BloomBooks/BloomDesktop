// Makes the plan of Bloom's pages (see build-pages.mjs) from an ActivePresenter widget. Each question of ActivePresenter's own kinds
// becomes a page. What it does not know it names, and never guesses.

import fs from "node:fs";
import path from "node:path";
import { readPresentation } from "../../tools/lib/active-presenter.mjs";
import { unescapeXml } from "../../tools/lib/command.mjs";
import { area, boxAround, overlap } from "./boxes.mjs";
import {
    findTapGame,
    groupBy,
    showsOrHides,
    tellSlide,
} from "./read-rules.mjs";

// The kinds of object, and of question group, by ActivePresenter's own numbers.
const kPicture = 2;
const kAudio = 3;
const kVideo = 4;
const kButton = 10;
const kGroup = 21;
const kHotspots = 25;
const kQuestions = {
    1: "choose",
    2: "choose",
    3: "choose",
    4: "type",
    5: "sequence",
    6: "drag",
};
// What a handler is for, and what an action does.
const kOnClick = 3;
const kOnLoad = 16;
const kOnChosen = 21;
const kOnRight = 23;
const kOnWrong = 24;
const kSoundActions = [26, 35];
/** Actions that only turn the slide, start again, submit, or pass a message to Bloom. Bloom's page has its own buttons for that. */
const kTurnActions = [5, 6, 7, 8, 9, 14, 19, 39, 46, 47, 48];
const kVideoActions = [1, 2, 3, 30, 31, 32, 37, 43, 44, 45];
/** Showing, hiding and moving things, and counting in a variable. */
const kShowActions = [15, 16, 27, 29, 34, 36, 49, 50, 33, 28, 51, 52];
const kShuffles = 16;

const handlersOf = (o, event) =>
    (o.e?.l ?? []).filter(([e]) => event === undefined || e === event);
const actionsOf = (o, event) =>
    handlersOf(o, event).flatMap(([, list]) => list);
const soundOf = (o, event) =>
    actionsOf(o, event).find(([op]) => kSoundActions.includes(op))?.[1]?.[0];

/** All objects of a slide in ActivePresenter's order, which is also that of the elements on the page. */
const flatten = (objects = [], parent) =>
    objects.flatMap((o) => [{ o, parent }, ...flatten(o.cc, o)]);

/** What a style says about letters, over what is around it. */
function readStyle(css, around = {}) {
    const last = (name) =>
        [
            ...css.matchAll(
                new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+)`, "g"),
            ),
        ]
            .at(-1)?.[1]
            .trim();
    const weight = last("font-weight");
    const italic = last("font-style");
    const decoration = last("text-decoration");
    return {
        size: parseFloat(last("font-size")) || around.size,
        color: last("color") ? toHex(last("color")) : around.color,
        bold: weight ? /bold|[6-9]00/.test(weight) : around.bold,
        italic: italic ? /italic/.test(italic) : around.italic,
        underline: decoration ? /underline/.test(decoration) : around.underline,
        align: last("text-align") ?? around.align,
        font:
            last("font-family")?.split(",")[0].replace(/["']/g, "").trim() ??
            around.font,
        lineHeight: parseFloat(last("line-height")) || around.lineHeight,
        ...((last("white-space")?.startsWith("pre") ?? around.keepsSpaces) && {
            keepsSpaces: true,
        }),
    };
}

/**
 * The words of an object: { words, lines, look }, or undefined. `look` is how most of the letters look, and a line has runs of its
 * own for those that differ.
 */
export function readWords(o) {
    const [html, css = ""] = o.s?.[0]?.t ?? [];
    if (!html) return undefined;
    const stack = [
        readStyle(css, { size: 18, color: "#000000", lineHeight: 1.2 }),
    ];
    const lines = [[]];
    for (const [, close, tag, marks, words] of html.matchAll(
        /<(\/?)(\w+)([^>]*)>|([^<]+)/g,
    )) {
        if (words !== undefined) {
            const text = unescapeXml(
                words.replace(/&nbsp;/g, "\u00a0"),
            ).replace(/[ \t\r\n\f\v]+/g, (spaces) =>
                // Authors leave room for a place in a sentence with many spaces.
                stack.at(-1).keepsSpaces && !/[\r\n]/.test(spaces)
                    ? "\u00a0".repeat(spaces.length - 1) + " "
                    : " ",
            );
            if (text) lines.at(-1).push({ text, look: stack.at(-1) });
        } else if (/^br$/i.test(tag)) lines.push([]);
        else if (close) {
            if (stack.length > 1) stack.pop();
            if (/^(p|div|li)$/i.test(tag)) lines.push([]);
        } else {
            const own = /style=(["'])(.*?)\1/s.exec(marks)?.[2] ?? "";
            const isTag = (names) => names.includes(tag.toLowerCase());
            stack.push({
                ...readStyle(own, stack.at(-1)),
                ...(isTag(["b", "strong"]) && { bold: true }),
                ...(isTag(["i", "em"]) && { italic: true }),
                ...(isTag(["u"]) && { underline: true }),
            });
        }
    }
    const runs = lines.flat().filter((run) => run.text.trim());
    if (!runs.length) return undefined;
    const amounts = new Map();
    for (const { text, look } of runs) {
        const key = JSON.stringify(look);
        amounts.set(key, (amounts.get(key) ?? 0) + text.length);
    }
    const look = JSON.parse([...amounts].sort((a, b) => b[1] - a[1])[0][0]);
    delete look.keepsSpaces;
    // On the new page all letters have one size, and a gap must stay as wide as it was.
    for (const run of lines.flat())
        if (/^\u00a0+ $/.test(run.text))
            run.text = `${"\u00a0".repeat(Math.max(1, Math.round((run.text.length * run.look.size) / look.size) - 1))} `;
    const differs = (own) =>
        Object.fromEntries(
            ["color", "bold", "italic", "underline"]
                .filter((name) => own[name] && own[name] !== look[name])
                .map((name) => [name, own[name]]),
        );
    const made = lines
        .filter((line) => line.some((run) => run.text.trim()))
        .map((line) => {
            const parts = line.map((run) => {
                const own = differs(run.look);
                return Object.keys(own).length
                    ? { text: run.text, ...own }
                    : run.text;
            });
            return parts.every((p) => typeof p === "string")
                ? parts.join("").trim()
                : parts;
        });
    return {
        words: lines
            .map((line) =>
                line
                    .map((run) => run.text)
                    .join("")
                    .trim(),
            )
            .filter(Boolean)
            .join("\n"),
        lines: made,
        look,
    };
}
function toHex(color = "#000000") {
    const rgb = /rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/.exec(color);
    return rgb
        ? `#${rgb
              .slice(1, 4)
              .map((n) => Number(n).toString(16).padStart(2, "0"))
              .join("")}`
        : color.toLowerCase();
}

/** How much of a gradient each of its colors takes, from [[percent, color], …]. A color can stand at its very end, and take nothing. */
const sharesOf = (stops) =>
    stops
        .toSorted((a, b) => a[0] - b[0])
        .map(([at, color], i, all) => {
            const before = i ? (at - all[i - 1][0]) / 2 : at;
            const next = all[i + 1];
            return {
                color,
                share: before + (next ? (next[0] - at) / 2 : 100 - at),
            };
        });

/** The color of an object's inside: { color, alpha }, a picture's number, or undefined for none. */
function fillOf(o) {
    const fill = o.s?.[0]?.f;
    if (!Array.isArray(fill)) return undefined;
    if (fill[0] === 3) return { picture: [fill[1]].flat()[0] };
    // Of a gradient, the middle color.
    const isGradient = fill[0] === 2 && Array.isArray(fill[2]?.[0]);
    const colors = isGradient
        ? sharesOf(fill[2])
        : fill
              .slice(1)
              .flat(5)
              .filter((n) => typeof n === "number" && n > 0xffffff)
              .map((color) => ({ color, share: 1 }));
    const all = colors.reduce((sum, { share }) => sum + share, 0);
    if (!all) return undefined;
    const [alpha, ...rgb] = [24, 16, 8, 0].map((shift) =>
        Math.round(
            colors.reduce(
                (sum, { color, share }) =>
                    sum + ((color >>> shift) & 255) * share,
                0,
            ) / all,
        ),
    );
    return alpha < 8 ? undefined : { color: toHex(`rgb(${rgb})`), alpha };
}

/** The color of the line around an object, or undefined. */
function lineOf(o) {
    const line = o.s?.[0]?.l;
    // The first number is its width, and not a kind of fill.
    return Array.isArray(line) && line[0]
        ? fillOf({ s: [{ f: [1, ...line.slice(1)] }] })?.color
        : undefined;
}

/** The color inside a thing that the reader moves, as CSS: what is behind shows through it as much as in the original. */
function cssFillOf(o) {
    const { color, alpha } = fillOf(o) ?? {};
    if (!color || alpha > 250) return color;
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    return `rgba(${rgb.join(", ")}, ${Math.round((alpha / 255) * 100) / 100})`;
}

const cssOf = (argb) => {
    const [alpha, ...rgb] = [24, 16, 8, 0].map(
        (shift) => (argb >>> shift) & 255,
    );
    return alpha === 255
        ? toHex(`rgb(${rgb})`)
        : `rgba(${rgb.join(", ")}, ${Math.round((alpha / 255) * 100) / 100})`;
};

/**
 * The colors of a gradient that runs from top to bottom, at even distances as Bloom has them, or undefined for one in another direction.
 * Its last numbers are its angle, how far it is moved in percent of the width, and its length in percent.
 */
function gradientOf([, , stops, angle, moved, length], [, , width, height]) {
    if (angle !== 90 || length !== 100) return undefined;
    const sorted = stops.toSorted((a, b) => a[0] - b[0]);
    const colorAt = (part) => {
        const at = 100 * part - (moved * width) / height;
        const next = sorted.findIndex(([stop]) => stop >= at);
        if (next <= 0) return sorted.at(next)[1];
        const [[from, a], [to, b]] = [sorted[next - 1], sorted[next]];
        const share = (at - from) / (to - from);
        return [24, 16, 8, 0].reduce((sum, shift) => {
            const [x, y] = [a, b].map((c) => (c >>> shift) & 255);
            return sum + Math.round(x + (y - x) * share) * 2 ** shift;
        }, 0);
    };
    const isEven = stops.length === 2 && !moved;
    const colors = (isEven ? [0, 1] : [0, 0.25, 0.5, 0.75, 1]).map((part) =>
        cssOf(colorAt(part)),
    );
    return new Set(colors).size === 1 ? colors[0] : colors;
}

/**
 * How a plain box looks: { fill, line, lineWidth, corner }, in what Bloom can give a text. `fill` is a color, or a list of them from top
 * to bottom. Undefined for another shape, a turned one, and one with a picture, a shadow or a dashed line.
 */
function plainBoxOf(o, box) {
    const {
        f: fill,
        l: line,
        a: outline,
        s: shadow,
        r: turn,
        o: opacity,
    } = o.s?.[0] ?? {};
    if (!isBox(o) || shadow || turn || (opacity ?? 255) < 255) return undefined;
    const made = {};
    if (fill?.[0] === 1) made.fill = fillOf(o) && cssOf(fill[1]);
    else if (fill?.[0] === 2) {
        made.fill = gradientOf(fill, box);
        if (!made.fill) return undefined;
    } else if (fill?.[0]) return undefined;
    if (lineOf(o)) {
        const isSolid = (line[2] & 15) === 1;
        if (!isSolid) return undefined;
        Object.assign(made, { line: lineOf(o), lineWidth: line[0] });
    }
    if (!made.fill && !made.line) return undefined;
    // The numbers of the corners are thousandths of half the shorter side.
    const round = (outline?.[0] === 1 && outline[1]?.[0]) || 0;
    made.corner =
        Math.round((round / 1000) * 5 * Math.min(box[2], box[3])) / 10;
    return made;
}

/** Whether a shape is a box, with or without round corners. Others are circles, arrows, stars and what an author drew. */
const isBox = (o) => {
    const outline = o.s?.[0]?.a?.[0] ?? 0;
    return outline === 0 || outline === 1;
};
/** Whether the corners of a box are so round that it is a circle or a pill. */
const isRound = (o) => (o.s?.[0]?.a?.[1]?.[0] ?? 0) > 450;
/** The mark of a thing that does not show until something shows it. */
const kIsHidden = 0x40000;
const isHidden = (o) => Boolean((o.f ?? 0) & kIsHidden);

/** Where an object of a pop-up stands. Its numbers count from its group, in pixels or thousandths of a percent. */
function placeInDialog(o, parents) {
    let area = { x: 0, y: 0, w: 1280, h: 720 };
    for (const node of [...parents, o]) {
        const rect = node.s?.[0]?.w?.[0]?.r ?? node.w?.[0]?.r;
        if (!rect) continue;
        const [x, y, w, h] = rect.map((n, i) =>
            typeof n === "string"
                ? (parseFloat(n) / 100000) * (i % 2 ? area.h : area.w)
                : n,
        );
        area = { x: area.x + x, y: area.y + y, w, h };
    }
    return [area.x, area.y, area.w, area.h].map(Math.round);
}

/** The box of a thing that is turned about its middle. */
function turned([x, y, w, h], degrees = 0) {
    const angle = (degrees * Math.PI) / 180;
    const [sin, cos] = [Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle))];
    const [wide, high] = [w * cos + h * sin, w * sin + h * cos];
    return [x + (w - wide) / 2, y + (h - high) / 2, wide, high].map(Math.round);
}

const middle = ([x, y, w, h]) => [x + w / 2, y + h / 2];
const isIn = ([x, y], [bx, by, bw, bh]) =>
    x >= bx && x <= bx + bw && y >= by && y <= by + bh;

/**
 * Writes actions inside an "if" (56, since ActivePresenter 10.6) or a sequence (41) as plain actions, each with its condition, as
 * older versions have them.
 */
function unfold(node) {
    if (Array.isArray(node)) node.forEach(unfold);
    else if (node && typeof node === "object") {
        for (const handler of node.e?.l ?? [])
            handler[1] = plainActions(handler[1]);
        Object.values(node).forEach(unfold);
    }
}
const plainActions = (actions) =>
    (actions ?? []).flatMap((action) => {
        const [op, args, conditions] = action;
        if (op === 41)
            return plainActions(args).map((a) =>
                a[2] ? a : [a[0], a[1], conditions],
            );
        if (op !== 56) return [action];
        const made = [];
        for (let i = 0; i < args.length; i += 2) {
            const when = (args[i]?.[1] ?? [])
                .map(([, condition]) => condition)
                .filter(Array.isArray);
            for (const [inner, own, its] of plainActions(args[i + 1]))
                made.push([inner, own, its ?? when]);
        }
        return made;
    });

/**
 * The slides of a widget, with the question of each: { slides, version, size, showsScore, dialogs, folder }. A slide is
 * { id, name, number, objects: [{ o, parent }], question?: { type, group }, others } where `others` are more questions on it.
 */
export function readSlides(folder) {
    const data = readPresentation(
        fs.readFileSync(path.join(folder, "rlprez.js"), "utf8"),
    );
    unfold(data);
    const pools = data.pools ?? {};
    const drawn = new Map();
    for (const s of data.slides ?? [])
        if (s.lp !== undefined)
            drawn.set(String(s.lp), (drawn.get(String(s.lp)) ?? 0) + 1);
    const used = new Set();
    // The slides of a pool stand where the pool is drawn from for the first time.
    const inOrder = (data.slides ?? []).flatMap((s) => {
        if (s.lp === undefined) return [{ slide: s }];
        const pool = String(s.lp);
        if (used.has(pool)) return [];
        used.add(pool);
        return (pools[pool] ?? []).map((slide) => ({ slide, pool }));
    });
    const slides = inOrder.map(({ slide, pool }, i) => {
        const objects = flatten(slide.cc);
        const questions = objects
            .filter(
                ({ o }) =>
                    o.k === kHotspots ||
                    (o.k === kGroup &&
                        o.e?.a !== undefined &&
                        o.t !== undefined),
            )
            .map(({ o }) => ({
                type: o.k === kHotspots ? "hotspots" : kQuestions[o.t],
                group: o,
            }));
        return {
            id: slide.i,
            name: slide.at,
            number: i + 1,
            pool,
            poolSize: pool && pools[pool].length,
            drawn: pool && drawn.get(pool),
            slide,
            objects,
            question: questions[0],
            others: questions.slice(1),
        };
    });
    return {
        folder,
        version: data.v,
        slides,
        dialogs: new Map((data.feedbacks ?? []).map((f) => [f.fbi, f])),
        showsScore: /%?\bap(Quiz|Scored|Score|Percent)\w*%?/i.test(
            slides
                .flatMap((s) =>
                    s.objects.map(({ o }) => o.s?.[0]?.t?.[0] ?? ""),
                )
                .join(" "),
        ),
    };
}

/** Whether an author gave a slide without a question rules of their own: something that depends on a variable or a drop. */
export function hasOwnRules(slide) {
    if (slide.question) return false;
    return slide.objects.some(
        ({ o }) =>
            o.dd ||
            actionsOf(o).some(
                ([op, , condition]) =>
                    op === 54 || op === 38 || (op !== 42 && condition?.length),
            ),
    );
}

/** Whether a slide is the game of read-rules.mjs that the tool converts. */
export const isTapGame = (slide) =>
    !slide.question && !!findTapGame(slide.objects);

/** What a slide is, in a few words, for the list. */
export function describeSlide(slide) {
    const kinds = {
        drag: "drag to places",
        choose: "choose an answer",
        sequence: "put in order",
        type: "type the answer",
        hotspots: "tap a place in a picture",
    };
    if (slide.question)
        return slide.question.type
            ? kinds[slide.question.type]
            : "a question of a kind that this tool does not know";
    if (isTapGame(slide)) return "tap the picture of the word";
    if (hasOwnRules(slide)) return "rules of its own";
    if (isWorthAPage(slide)) return "look and listen";
    return "no question";
}

/** What to measure on each slide with a question, and what not to have in its picture: see play-page.mjs, --measure. */
export function requestsFor({ slides }, isInOrder) {
    return slides
        .filter((s) => s.question?.type || isWorthAPage(s) || hasOwnRules(s))
        .map((s) => {
            const { roles, textBoxes } = sortWithBoxes(s);
            const carried = new Set(
                [...textBoxes.values()].map(({ shape }) => shape),
            );
            // Letters in a row need no places behind them.
            const isRow =
                isInOrder &&
                s.objects.every(
                    ({ o }, i) =>
                        roles[i] !== "piece" ||
                        /^\p{L}\p{M}*$/u.test(readWords(o)?.words ?? ""),
                );
            const drawn = ["shape", "words", "drawn", "group"];
            if (!isRow) drawn.push("place");
            return {
                slide: s.id,
                hide: [
                    ...[...roles.entries()].flatMap(([i, r]) =>
                        drawn.includes(r) && !textBoxes.has(i) ? [] : [i],
                    ),
                    ...behindSlide(s).flatMap(({ isButton }, i) =>
                        isButton || carried.has(roles.length + i)
                            ? [roles.length + i]
                            : [],
                    ),
                ],
                blank: [...roles.entries()].flatMap(([i, r]) =>
                    r === "words" || r === "place" ? [i] : [],
                ),
            };
        });
}

/** Whether a thing is there to be pressed. Bloom's page has its own buttons. */
const isPressed = (o) =>
    o.k === kButton ||
    actionsOf(o, kOnClick).some(([op]) => kTurnActions.includes(op));

/** What stands behind a slide and other slides too. The browser finds it after the slide's own things. */
const behindSlide = ({ slide }) =>
    flatten(slide.b?.ct).map(({ o, parent }) => ({
        o,
        isButton: isPressed(o) || Boolean(parent && isPressed(parent)),
    }));

/** The pop-ups after a right and a wrong answer, as numbers. */
function dialogsOf(group) {
    const numberOf = (event, isLast) => {
        const shown = actionsOf(group, event).filter(([op]) => op === 38);
        // [0, 3, 3, …] asks whether the tries are used up, and [0, 3, 5, …] whether some are left.
        const when = (op) =>
            shown.find(([, , c]) => c?.[0]?.[1] === 3 && c[0][2] === op);
        const chosen = (isLast ? when(3) : when(5)) ?? shown[0];
        return chosen?.[1]?.[0];
    };
    return {
        right: numberOf(kOnRight, true),
        wrong: numberOf(kOnWrong, group.e?.a === 1),
    };
}

/**
 * The parts of a pop-up that show and that no reader presses, each { o, i, box }, with the box behind them all as `frame`, and which of
 * them only a picture can show: a circle or a star on that box, and a hand on the circle. What flies past beside the box is left out.
 */
function partsOfDialog(dialog) {
    const objects = [
        ...flatten(dialog.b?.ct).map((x) => ({ ...x, isBehind: true })),
        ...flatten(dialog.cc),
    ];
    const parentOf = new Map(objects.map(({ o, parent }) => [o, parent]));
    let own = 0;
    const parts = objects.flatMap(({ o, isBehind }) => {
        const i = isBehind ? undefined : own++;
        const parents = parentsOf(o, parentOf);
        const isOut = [...parents, o].some(
            (x) => isPressed(x) || (x.f ?? 0) & kIsHidden,
        );
        return isOut ? [] : [{ o, i, box: placeInDialog(o, parents) }];
    });
    const onScreen = ({ box }) =>
        overlap(box, [0, 0, 1280, 720]) > 0.5 * area(box);
    const frame = parts
        .filter(
            (x) =>
                isBox(x.o) &&
                x.o.k !== kPicture &&
                !readWords(x.o) &&
                fillOf(x.o)?.color &&
                area(x.box) > 20000 &&
                onScreen(x),
        )
        .sort((a, b) => area(b.box) - area(a.box))[0];
    const isOnFrame = ({ box }) => frame && isIn(middle(box), frame.box);
    const isShape = ({ o }) =>
        ![kPicture, kGroup, kAudio, kVideo].includes(o.k);
    const drawn = new Set(
        parts.filter(
            (x) =>
                x.i !== undefined &&
                isShape(x) &&
                !isBox(x.o) &&
                (fillOf(x.o) || lineOf(x.o)) &&
                isOnFrame(x),
        ),
    );
    for (const x of parts)
        if (
            x.o.k === kPicture &&
            [...drawn].some((d) => overlap(d.box, x.box) > 0.15 * area(x.box))
        )
            drawn.add(x);
    return { parts, frame, drawn };
}

/** What to photograph of the pop-ups: see play-page.mjs, --measure. */
export function dialogRequestsFor({ slides, dialogs }) {
    const wanted = new Set(
        slides.flatMap(({ question }) =>
            question?.type ? Object.values(dialogsOf(question.group)) : [],
        ),
    );
    return [...wanted].flatMap((number) => {
        const dialog = dialogs.get(number);
        const drawn = dialog ? [...partsOfDialog(dialog).drawn] : [];
        return drawn.length
            ? [
                  {
                      dialog: number,
                      draw: drawn.map((x) => x.i),
                      // Its parts fly and fade in first.
                      seconds: Math.min(12, (dialog.d ?? 0) / 1000 + 1),
                  },
              ]
            : [];
    });
}

/** A slide without a question that still teaches or tells something. A title, a Start button or "The End" does not. */
export function isWorthAPage(slide) {
    if (slide.question || hasOwnRules(slide)) return false;
    if (slide.objects.some(({ o }) => o.k === kVideo)) return true;
    // Words and pictures that speak when they are tapped.
    const speakers = slide.objects.filter(({ o }) => {
        const ops = actionsOf(o, kOnClick).map(([op]) => op);
        return (
            ops.some((op) => kSoundActions.includes(op)) &&
            !ops.some((op) => kTurnActions.includes(op))
        );
    });
    if (speakers.length) return true;
    // Somebody speaks: a part of a story between the games.
    const speaks =
        soundOf(slide.slide, kOnLoad) ||
        slide.objects.some(({ o }) => o.k === kAudio);
    return Boolean(speaks) && wordsOfSlide(slide).length > 40;
}

/**
 * The role of each object of a slide: piece, place, answer, words, picture, sound, video, button, shape, group, or drawn, for a
 * picture that stays in the photograph behind the page.
 */
function sortObjects(slide) {
    const { objects } = slide;
    const roles = findRoles(slide);
    const parentOf = new Map(objects.map(({ o, parent }) => [o, parent]));
    const boxes = objects.map(({ o }) =>
        placeInDialog(o, parentsOf(o, parentOf)),
    );
    return roles.map((role, i) => {
        if (role !== "picture") return role;
        const { o } = objects[i];
        const state = o.s?.[0] ?? {};
        const isTurned =
            o.fh || state.fh || state.r || (state.cla?.op ?? 255) < 250;
        // The new picture would lie on what lies on it in the original.
        const isCovered = objects.some(({ o: other }, j) => {
            const both = overlap(boxes[j], boxes[i]);
            return (
                j > i &&
                ["shape", "words"].includes(roles[j]) &&
                fillOf(other)?.alpha > 200 &&
                (both > 0.03 * area(boxes[i]) || both > 0.1 * area(boxes[j]))
            );
        });
        return isTurned || isCovered || isWholeSlide(boxes[i]) ? "drawn" : role;
    });
}

/** The part of a box, from top to bottom, that its words take where each line of them has room. A box without words stays. */
function heightOfWords(o, [x, y, width, height]) {
    const read = o.k === kPicture ? undefined : readWords(o);
    if (!read) return [x, y, width, height];
    const high = Math.min(height, read.lines.length * read.look.size * 1.2);
    const free = height - high;
    const above = { top: 0, bottom: free }[o.s[0].t[2]] ?? free / 2;
    return [x, y + above, width, high];
}

/** A box that is smaller than this in either direction is a badge, and a larger part of the slide than this is a panel. */
const kLeastTextBox = 40;
const kMostOfSlide = 0.3;

/**
 * Everything on a slide with what stands behind it and other slides too, from the back to the front, each { o, role, box, place, isInWindow }.
 * `place` is the one in the browser's list, which has the slide's own things first. A window that opens over the slide is not on the new page.
 */
function thingsOf(slide, roles) {
    const behind = flatten(slide.slide.b?.ct);
    const parentOf = new Map(
        [...behind, ...slide.objects].map(({ o, parent }) => [o, parent]),
    );
    const roleBehind = (o, isButton) => {
        if (o.k === kGroup) return "group";
        if (isButton) return "button";
        return o.k === kPicture || readWords(o) ? "drawn" : "shape";
    };
    const thing = (o, role, place) => {
        const parents = parentsOf(o, parentOf);
        return {
            o,
            role,
            place,
            box: placeInDialog(o, parents),
            isInWindow: parents.some(isHidden),
        };
    };
    return [
        ...behindSlide(slide).map(({ o, isButton }, i) =>
            thing(o, roleBehind(o, isButton), roles.length + i),
        ),
        ...slide.objects.map(({ o }, i) => thing(o, roles[i], i)),
    ];
}

/**
 * The plain shapes that are nothing but the box of one text: a Map from the place of the words to { shape, look }, the place of the shape,
 * which is the same one where the words are in it, and how it looks. Both places are those in the browser's list. On the new page such words
 * carry their box themselves, so that it grows with a translation. A shape that has more to do stays in the picture behind the page.
 */
function findTextBoxes(slide, roles) {
    const isGame = isTapGame(slide);
    // A script that somebody writes for the author's own rules has to know of every shape.
    if (hasOwnRules(slide) && !isGame) return new Map();
    const things = thingsOf(slide, roles);
    // What an action shows, hides or recolors is not always there as the file has it.
    const changing = new Set(
        [slide.slide, ...things.map(({ o }) => o)].flatMap((o) =>
            actionsOf(o).flatMap((action) => [
                showsOrHides(action)?.id,
                ...(action[0] === 28 ? [action[1]?.[0]] : []),
            ]),
        ),
    );
    const isSteady = (x) =>
        !isHidden(x.o) && !x.isInWindow && !changing.has(x.o.i);
    const isFilled = (o) => fillOf(o) || lineOf(o);
    const hasFitSize = ({ o, box }) => {
        const [, , width, height] = box;
        return (
            Math.min(width, height) >= kLeastTextBox &&
            area(box) < kMostOfSlide * 1280 * 720 &&
            overlap(box, [0, 0, 1280, 720]) > 0.98 * area(box) &&
            !(isRound(o) && width < 1.5 * height)
        );
    };
    /** Whether a thing leaves this shape to its words. */
    const isApart = (x, i, shape, at) => {
        if (x.isInWindow || ["group", "sound", "button"].includes(x.role))
            return true;
        const other = isFilled(x.o) ? x.box : heightOfWords(x.o, x.box);
        const both = overlap(other, shape.box);
        // A shape that is a little larger all around is the other half of a drawn box.
        if (i < at && ["shape", "drawn", "picture"].includes(x.role))
            return (
                both < 0.9 * area(shape.box) ||
                area(x.box) > 2 * area(shape.box)
            );
        return both <= 0.05 * Math.min(area(shape.box), area(other));
    };
    const found = new Map();
    for (const [i, words] of things.entries()) {
        // Nobody translates a number, nor a letter.
        if (
            words.role !== "words" ||
            !/\p{L}{2}/u.test(readWords(words.o).words)
        )
            continue;
        // In that game a script changes the word, and the box stays.
        if (isGame ? isHidden(words.o) || words.isInWindow : !isSteady(words))
            continue;
        const at = isFilled(words.o)
            ? i
            : things.findLastIndex(
                  (x, j) =>
                      j < i &&
                      x.role === "shape" &&
                      isFilled(x.o) &&
                      isIn(middle(words.box), x.box) &&
                      overlap(words.box, x.box) > 0.75 * area(words.box),
              );
        const shape = things[at];
        if (!shape || !isSteady(shape) || !hasFitSize(shape)) continue;
        if (at !== i && actionsOf(shape.o).length) continue;
        const look = plainBoxOf(shape.o, shape.box);
        if (
            look &&
            things.every(
                (x, j) => j === i || j === at || isApart(x, j, shape, at),
            )
        )
            found.set(words.place, { shape: shape.place, look });
    }
    return found;
}

/** The roles of the objects, in which a shape that is the box of one text is a "box", and those boxes: see findTextBoxes. */
function sortWithBoxes(slide) {
    const roles = sortObjects(slide);
    const textBoxes = findTextBoxes(slide, roles);
    for (const [words, { shape }] of textBoxes)
        if (shape !== words && shape < roles.length) roles[shape] = "box";
    return { roles, textBoxes };
}
function parentsOf(o, parentOf) {
    const parents = [];
    for (let p = parentOf.get(o); p; p = parentOf.get(p)) parents.unshift(p);
    return parents;
}
const isWholeSlide = (box) => area(box) > 0.9 * 1280 * 720;

function findRoles({ objects, question }) {
    // What moves in that game is not part of what stands behind it.
    const game = question ? undefined : findTapGame(objects);
    const inGame = new Set(
        game && [game.play, ...game.choices].map((x) => x.o),
    );
    const inQuestion = new Set(
        question ? flatten(question.group.cc).map(({ o }) => o) : [],
    );
    return objects.map(({ o }) => {
        if (o.k === kGroup || o.k === kHotspots) return "group";
        if (inQuestion.has(o)) {
            if (question.type === "drag") {
                if (!o.dd) return "shape";
                return o.dd.length > 2 ? "place" : "piece";
            }
            if (question.type === "sequence") return "piece";
            if (question.type === "hotspots") {
                if (o.k === kPicture) return "picture";
                if (o.k === 11) return "answer";
                return readWords(o) ? "words" : "shape";
            }
            if (question.type === "type" && o.k !== 8)
                return readWords(o) ? "words" : "shape";
            return "answer";
        }
        if (inGame.has(o)) return "answer";
        if (o.k === kAudio) return "sound";
        if (o.k === kVideo) return "video";
        if (o.k === kButton) return "button";
        const ops = actionsOf(o, kOnClick).map(([op]) => op);
        if (
            ops.length &&
            ops.some(
                (op) => kTurnActions.includes(op) || kVideoActions.includes(op),
            ) &&
            ops.every((op) =>
                [...kTurnActions, ...kVideoActions, ...kSoundActions].includes(
                    op,
                ),
            )
        )
            return "button";
        if (o.k === kPicture) return "picture";
        return readWords(o) ? "words" : "shape";
    });
}

/** The file of a picture, a sound or a video by its number. */
function finder(folder) {
    const names = fs.readdirSync(path.join(folder, "resources"));
    return (number) => {
        const name = names.find((n) => n.startsWith(`res_${number}.`));
        return name && path.join(folder, "resources", name);
    };
}

/** What shows after an answer: the pop-up as things in its place, and its sound. */
function readDialog(dialog, fileOf, shows, drawing, folder) {
    if (!dialog) return [];
    const { parts, frame, drawn } = partsOfDialog(dialog);
    const items = [];
    if (drawing?.picture)
        items.push({
            image: path.join(folder, drawing.picture),
            box: drawing.box,
            shows,
        });
    for (const part of parts) {
        const { o, box } = part;
        const words = o.k === kButton ? undefined : readWords(o);
        const fill = fillOf(o);
        const picture = o.k === kPicture ? o.s?.[0]?.im?.[0] : fill?.picture;
        const state = o.s?.[0] ?? {};
        const isDrawn = drawn.has(part) && drawing?.picture;
        if (!isDrawn && picture && fileOf(picture))
            items.push({
                image: fileOf(picture),
                box: turned(box, state.r),
                shows,
                ...(state.r && { turn: state.r }),
                ...((o.fh || state.fh) && { flip: true }),
            });
        else if (words)
            items.push({
                text: words.lines,
                look: words.look,
                box,
                shows,
                isMiddle: true,
            });
        else if (
            !isDrawn &&
            fill?.color &&
            isBox(o) &&
            area(box) > 20000 &&
            (part === frame || overlap(box, frame?.box ?? box) > 0)
        )
            items.push({
                rectangle: fill.color,
                edge: lineOf(o),
                box,
                shows,
            });
    }
    // The box behind everything first.
    const rank = (item) => (item.rectangle ? area(item.box) : 0);
    return items.sort((a, b) => rank(b) - rank(a));
}

/**
 * Makes the plan of one slide: { page, problems, rules }. `measured` is what play-page.mjs found on it. A slide with rules that the
 * tool does not know has no page, and `rules` tells what is on it and what it does.
 */
export function planSlide(show, slide, measured, picturesFolder) {
    const problems = [];
    const say = (text) => problems.push(text);
    const fileOf = finder(show.folder);
    const { question, objects } = slide;
    const { roles, textBoxes } = sortWithBoxes(slide);
    const places = measured.objects;
    // What stands behind every slide comes after the slide's own things.
    if (
        places.length < objects.length ||
        objects.some(
            ({ o }, i) =>
                [kPicture, kGroup].includes(o.k) &&
                !o.dd &&
                o.n &&
                places[i].label &&
                places[i].label !== o.n &&
                !places[i].label.startsWith(o.n),
        )
    )
        say(
            "its things are in another order than its file says, so some may stand in the wrong place",
        );
    const parentOf = new Map(objects.map(({ o, parent }) => [o, parent]));
    const all = objects.map(({ o, parent }, i) => ({
        o,
        parent,
        role: roles[i],
        // What does not show yet has no box on the page.
        box: area(places[i]?.box ?? [0, 0, 0, 0])
            ? places[i].box
            : placeInDialog(o, parentsOf(o, parentOf)),
        home: placeInDialog(o, parentsOf(o, parentOf)),
        words: readWords(o),
        wordsBox: places[i]?.words,
        lineCount: places[i]?.lines,
        shows: places[i]?.shows,
        label: places[i]?.label,
        i,
    }));
    for (const [i, { shape, look }] of textBoxes)
        all[i].textBox = { box: places[shape].box, ...look };
    if (hasOwnRules(slide)) {
        const game = findTapGame(all);
        if (!game) return { problems, rules: tellSlide(slide, all, fileOf) };
        return {
            page: planTapGame(
                show,
                slide,
                game,
                all,
                fileOf,
                measured,
                picturesFolder,
            ),
            problems,
        };
    }
    const page = {
        name: `${slide.name}`,
        slide: slide.id,
        kind: "page",
        settings: {},
        sounds: { right: "none", wrong: "none" },
        items: [],
    };

    // The question itself.
    const group = question?.group;
    if (group) {
        const tries = group.e?.a;
        page.settings = {
            ...(tries > 0 && { allowTriesPerTask: tries }),
            tryAgainKeepsPlayersWork: true,
            offerShowAnswer: false,
            ...((group.e?.f ?? 0) & kShuffles &&
                question.type !== "sequence" &&
                question.type !== "type" && { shuffleOptions: true }),
        };
        if (slide.others.length)
            say(
                "it has more than one question, and only the first is on the new page",
            );
        const read = {
            drag: planDrag,
            choose: planChoose,
            sequence: planSequence,
            type: planTyped,
            hotspots: planHotspots,
        }[question.type];
        const behind = measured.objects
            .slice(objects.length)
            .filter((x) => x.shows)
            .map((x) => x.box);
        read({ page, group, all, fileOf, say, behind });
        // Without a button to submit, ActivePresenter judges what the reader drops or taps at once.
        const submits = all.filter(
            ({ o, role }) =>
                role === "button" && actionsOf(o).some(([op]) => op === 19),
        );
        // One to leave the game can submit too. It has a picture and no words.
        const submit = submits.find((x) => x.words) ?? submits[0];
        // Bloom's buttons go there.
        if (submit && area(submit.box)) page.buttons = submit.box;
        const isAtOnce = !submit && ["drag", "choose"].includes(question.type);
        if (isAtOnce) {
            page.settings.showCheckButton = false;
            // Only what is right can be dropped there, so nothing uses up a try.
            if (question.type === "drag")
                delete page.settings.allowTriesPerTask;
        }

        const numbers = dialogsOf(group);
        const [right, wrong] = [numbers.right, numbers.wrong].map((n) =>
            show.dialogs.get(n),
        );
        const dialogItems = (dialog, shows) =>
            readDialog(
                dialog,
                fileOf,
                shows,
                show.drawings?.get(numbers[shows]),
                picturesFolder,
            );
        const dropSound =
            isAtOnce &&
            all
                .filter(({ role }) => role === "place")
                .map(({ o }) => soundOf(o, 29))
                .find(Boolean);
        const loud = (event, dialog) =>
            soundOf(group, event) ?? soundOf(dialog ?? {}, kOnLoad);
        const soundFile = (number) => (number && fileOf(number)) || "none";
        page.sounds = {
            right: soundFile(dropSound || loud(kOnRight, right)),
            wrong: soundFile(loud(kOnWrong, wrong)),
        };
        // What the author lets appear after an answer.
        const appearing = (actions, shows) =>
            actions
                .map(showsOrHides)
                .filter((s) => s?.isShown)
                .map((s) => all.find((x) => x.o.i === s.id))
                .filter(
                    (x) =>
                        x &&
                        !x.isUsed &&
                        !x.shows &&
                        ["picture", "words"].includes(x.role),
                )
                .map((x) => {
                    x.isUsed = true;
                    return x.role === "picture"
                        ? { image: fileOf(x.o.s[0].im?.[0]), box: x.box, shows }
                        : {
                              text: x.words.lines,
                              look: x.words.look,
                              box: x.box,
                              shows,
                              isMiddle: true,
                          };
                })
                .filter((item) => item.image || item.text);
        const dropped = isAtOnce
            ? all
                  .filter(({ role }) => role === "place")
                  .flatMap(({ o }) => actionsOf(o, 29))
            : [];
        const appearRight = appearing(
            [...actionsOf(group, kOnRight), ...dropped],
            "right",
        );
        page.results = [
            // Without a button to submit, the pop-up never comes.
            ...(isAtOnce && appearRight.length
                ? []
                : dialogItems(right, "right")),
            ...appearRight,
            ...appearing(actionsOf(group, kOnWrong), "wrong"),
            ...dialogItems(wrong, "wrong"),
        ];
        for (const { o, role } of all.filter(({ role }) =>
            ["piece", "place", "answer"].includes(role),
        )) {
            const known = [...kSoundActions, ...kShowActions];
            const odd = actionsOf(o).filter(([op]) => !known.includes(op));
            if (odd.length)
                say(
                    `something else happens at "${o.n}" (${role}) that the new page does not do`,
                );
            if (role === "place" && !isAtOnce && soundOf(o, 29))
                say(
                    "a sound plays when something is dropped, which the new page does not do",
                );
        }
    }

    // Everything around it.
    for (const x of all) {
        const { o, role, box } = x;
        if (role === "video") {
            const file = fileOf([o.mi].flat()[0]);
            if (file) page.items.push({ video: file, box });
            else say(`the file of the video "${o.n}" was not found`);
            continue;
        }
        if (x.isUsed) continue;
        if (role === "picture") {
            if (!x.shows) {
                say(
                    `the picture "${o.n}" does not show at first, and is not on the new page`,
                );
                continue;
            }
            const file = fileOf(o.s?.[0]?.im?.[0]);
            if (file)
                page.items.push({
                    image: file,
                    isStretched: true,
                    fill: fillOf(o)?.color,
                    line: lineOf(o),
                    box,
                    sound: fileOf(soundOf(o, kOnClick)),
                });
            else say(`the file of the picture "${o.n}" was not found`);
            continue;
        }
        if (role === "words") {
            if (!x.shows) {
                say(
                    `the words "${x.words.words.slice(0, 40)}" do not show at first, and are not on the new page`,
                );
                continue;
            }
            page.items.push({
                text: x.words.lines,
                look: lookOfWords(x),
                box: boxOfWords(x),
                lines: linesOf(x),
                ...(linesOf(x) === 1 && { wordsWidth: x.wordsBox[2] }),
                ...ownBoxOf(x),
                sound: fileOf(soundOf(o, kOnClick)),
                // On a page to look at, it speaks only when it is tapped.
                ...(!group &&
                    soundOf(o, kOnClick) && { role: "speaks-when-tapped" }),
            });
        }
    }
    // A sound that plays when the slide opens belongs to the words that it speaks.
    const spoken = new Set(
        page.items.map((item) => item.sound).filter(Boolean),
    );
    const sounds = all
        .filter(({ role }) => role === "sound")
        .map(({ o }) => fileOf([o.mi].flat()[0]))
        .concat(
            actionsOf(slide.slide, kOnLoad)
                .filter(([op]) => kSoundActions.includes(op))
                .map(([, args]) => fileOf(args[0])),
        )
        .filter((file) => file && !spoken.has(file));
    const readers = page.items
        .filter(
            (item) =>
                item.text &&
                !item.sound &&
                !item.piece &&
                item.answer === undefined &&
                !item.shows,
        )
        .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
    readers
        .slice(0, sounds.length)
        .forEach((item, i) => (item.sound = sounds[i]));
    // The others may speak words that have a recording of their own.
    if (
        sounds.length >
        readers.length +
            page.items.filter(
                (item) => item.text && item.sound && !readers.includes(item),
            ).length
    )
        say(
            "a sound that plays when the slide opens has no words to belong to, and is not on the new page",
        );
    if (sounds.length > 1 && readers.length > 1)
        say("listen whether each recording is on the words that it speaks");

    page.colors = {
        ...(show.withCards && makeCards(page)),
        ...colorsOf(show, page, all),
    };
    const fixed = behindSlide(slide)
        .filter((x) => !x.isButton)
        .map((x) => readWords(x.o)?.words.replace(/\s+/g, " ").trim())
        .filter(Boolean);
    if (fixed.length)
        say(
            `the words "${fixed.join('", "').slice(0, 80)}" are in the picture behind the page, because they stand behind several slides, so nobody can change or translate them there`,
        );
    page.background = chooseBackground(
        slide,
        all,
        fileOf,
        measured,
        picturesFolder,
    );
    return { page, problems };
}

/** How many lines the words take in the original. */
const linesOf = ({ words, wordsBox, lineCount }) =>
    wordsBox?.[3] && Math.max(words.lines.length, lineCount ?? 1);

/** How the words look, with the height that a line really has in the original's font. */
const lookOfWords = (x) => ({
    ...x.words.look,
    ...(linesOf(x) && {
        lineHeight: x.wordsBox[3] / linesOf(x) / x.words.look.size,
    }),
});

/** For words that carry their own box, how that looks, and where in it they stand. */
const ownBoxOf = ({ textBox, wordsBox }) =>
    textBox && {
        ...textBox,
        isBox: true,
        ...(wordsBox?.[3] && { wordsBox }),
    };

/** The box for words: as wide as the object, and as high as the words, where the words stand. */
function boxOfWords(x) {
    const { box, wordsBox } = x;
    if (!wordsBox?.[3]) return box;
    const [left, top, width, height] = wordsBox;
    // Bloom has no room between a box and its words, which start where they did in the original.
    const isAtLeft = ["left", undefined].includes(x.words.look.align);
    // Several lines break as in the original only where the words have as much room as there.
    if (linesOf(x) > x.words.lines.length)
        return isAtLeft
            ? [left, top, 1.06 * width, height]
            : [left - 0.03 * width, top, 1.06 * width, height];
    const from = isAtLeft ? Math.max(left, box[0]) : box[0];
    return [from, top, box[0] + box[2] - from, height];
}

/**
 * Turns the pictures of a page that have a ground and a line of their own into Bloom's cards, if all have the same two colors, which the theme
 * then gives them: { card, cardLine }. The picture's file stays without the card, so an author can put another one in it.
 */
function makeCards(page) {
    const framed = page.items.filter((i) => i.image && i.fill && i.line);
    const [first] = framed;
    if (
        !first ||
        framed.some((i) => i.fill !== first.fill || i.line !== first.line)
    )
        return {};
    const { fill, line } = first;
    for (const item of framed) {
        item.card = true;
        delete item.fill;
        delete item.line;
    }
    return { card: fill, cardLine: line };
}

/** The value that most of a list have. */
const mostOf = (list) =>
    [...groupBy(list.filter(Boolean), (value) => value)].sort(
        (a, b) => b[1].length - a[1].length,
    )[0]?.[0];

/** The colors with which the original draws what Bloom draws on a game page: see themeFrom in make-theme.mjs. */
function colorsOf(show, page, all) {
    const looksOf = (o) => ({
        button: fillOf(o)?.color,
        buttonText: readWords(o)?.look.color,
    });
    const isButton = (o) => o.k === kButton && readWords(o) && fillOf(o)?.color;
    const buttons = all
        .filter((x) => x.shows && isButton(x.o))
        .map(({ o }) => o);
    // On a slide without a button, those of the whole game.
    show.button ??=
        show.slides
            .flatMap((s) => s.objects)
            .map(({ o }) => o)
            .find(isButton) ?? {};
    const button =
        buttons.find((o) => actionsOf(o).some(([op]) => op === 19)) ??
        buttons[0] ??
        show.button;
    // Bloom's wooden pieces have colors of their own.
    const tiles = page.items.filter(
        (i) => (i.piece && i.text && !i.puzzle) || i.order,
    );
    // Where each piece has a color of its own, none is the theme's.
    const isOneColor = new Set(tiles.map((i) => i.fill)).size === 1;
    const mark = all.find((x) => x.role === "answer" && x.o.s?.[0]?.tg)?.o.s[0]
        .tg;
    const hexOf = (n) =>
        n && `#${(n & 0xffffff).toString(16).padStart(6, "0")}`;
    return {
        ...looksOf(button),
        ...(isOneColor && {
            piece: tiles[0].fill,
            pieceText: mostOf(tiles.map((i) => i.look?.color)),
        }),
        place: mostOf(
            all.filter((x) => x.role === "place").map((x) => lineOf(x.o)),
        ),
        box: mostOf((page.results ?? []).map((i) => i.rectangle)),
        frame: mostOf((page.results ?? []).map((i) => i.edge)),
        words: mostOf(
            page.items
                .filter((i) => i.text && !i.piece)
                .map((i) => i.look?.color),
        ),
        markLine: hexOf(mark?.[4]),
        mark: hexOf(mark?.[5]),
    };
}

/**
 * The picture behind everything: the author's own file if that is all there is, or a photograph of what is drawn there. What several
 * slides have behind them, such as a frame, is drawn there too.
 */
function chooseBackground({ slide }, all, fileOf, measured, folder) {
    const isDrawn = (x) =>
        x.role === "drawn" || fillOf(x.o) || (x.o.s?.[0]?.l && x.o.s[0].l[0]);
    const drawn = all.filter(
        (x) =>
            ["shape", "words", "drawn", "place"].includes(x.role) &&
            !x.textBox &&
            x.shows &&
            isDrawn(x),
    );
    const hasMore = behindSlide({ slide }).some(
        ({ o, isButton }, i) =>
            !isButton &&
            (measured.objects[all.length + i]?.shows ?? true) &&
            (o.k === kPicture || fillOf(o) || lineOf(o) || readWords(o)),
    );
    const fill = slide.b?.f;
    const own =
        [slide.b?.im].flat()[0] ?? (fill?.[0] === 3 && [fill[1]].flat()[0]);
    // A photograph also has the slide's own white, which is not that of the page. A picture without a ground of its own shows the difference.
    if (!drawn.length && !hasMore && !all.some((x) => x.textBox)) {
        if (own && fileOf(own)) return fileOf(own);
        const { color } = fillOf({ s: [{ f: fill }] }) ?? {};
        if (!fill || (fill[0] === 1 && (!color || color === "#ffffff")))
            return undefined;
    }
    const [only] = drawn;
    if (
        drawn.length === 1 &&
        !hasMore &&
        only.role === "drawn" &&
        isWholeSlide(only.box) &&
        !only.o.fh
    )
        return fileOf(only.o.s[0].im[0]);
    return path.join(folder, measured.picture);
}

const idOfPiece = (x) => `p${x.o.i}`;
/** What the reader sees of a piece or an answer. */
function lookOfPiece(x, fileOf) {
    const { o, box, words } = x;
    const fill = fillOf(o);
    const picture = o.k === kPicture ? o.s?.[0]?.im?.[0] : fill?.picture;
    // Authors put a full stop where ActivePresenter wants words.
    if (picture && (!words || /^[.\s]$/.test(words.words)))
        return {
            image: fileOf(picture),
            isStretched: true,
            box,
            ...(o.k === kPicture && { fill: fill?.color }),
            ...(isBox(o) && !isRound(o) && { line: lineOf(o) }),
        };
    return {
        text: words?.lines ?? [""],
        look: words?.look,
        box,
        fill: cssFillOf(o),
        line: lineOf(o),
        ...(words &&
            linesOf(x) === 1 && {
                wordsWidth: x.wordsBox[2],
                ...(x.role === "piece" && { lines: 1 }),
            }),
        ...(picture && { tile: true }),
    };
}

function planDrag({ page, all, fileOf, say }) {
    page.kind = "drag";
    const pieces = all.filter((x) => x.role === "piece");
    const targets = all.filter((x) => x.role === "place");
    const pieceOf = new Map(pieces.map((x) => [x.o.i, x]));
    // Pieces that are right in the same places are the same kind of piece.
    const kinds = new Map(pieces.map((x) => [x.o.i, idOfPiece(x)]));
    const places = targets.map((x) => {
        const rights = (x.o.e?.v ?? []).filter((id) => pieceOf.has(id));
        return { x, rights, key: [...rights].sort((a, b) => a - b).join() };
    });
    for (const { rights } of places)
        for (const id of rights) {
            const others = places.filter((p) => p.rights.includes(id));
            if (new Set(others.map((p) => p.key)).size > 1)
                say(
                    `"${pieceOf.get(id).o.n}" is right in places that differ in what else is right there, which the new page cannot judge`,
                );
        }
    for (const { rights } of places)
        for (const id of rights)
            kinds.set(id, idOfPiece(pieceOf.get(Math.min(...rights))));
    // Where a piece is right in any of many places, one place that is as large as all of them does the same.
    for (const [key, same] of groupBy(places, (p) => p.key)) {
        const [first] = same;
        const count = first.rights.length;
        if (!key || same.length <= count) continue;
        const whole = boxAround(same.map(({ x }) => x.box));
        const isFree = places.every(
            (p) =>
                p.key === key || overlap(p.x.box, whole) < 0.2 * area(p.x.box),
        );
        for (const p of same.slice(isFree ? 1 : count))
            places.splice(places.indexOf(p), 1);
        if (isFree) {
            first.box = whole;
            first.holds = "any";
        } else
            say(
                `"${pieceOf.get(first.rights[0]).o.n}" is right in any of ${same.length} places, and on the new page only in ${count}`,
            );
    }
    const puzzle = findPuzzle(all, places, pieceOf);
    for (const x of pieces) {
        const item = {
            ...lookOfPiece(x, fileOf),
            piece: kinds.get(x.o.i),
            sound: fileOf(
                soundOf(x.o, kOnClick) ?? soundOf(x.o, 36) ?? soundOf(x.o, 30),
            ),
        };
        // Words without a ground of their own stand on what is behind them. Without a color they would get a tile of the theme.
        if (item.text && !item.fill && !item.tile) item.fill = "transparent";
        if (puzzle) item.puzzle = "notch";
        else if (item.tile)
            say(
                `the tile of "${x.words.words}" has a picture behind its words, and on the new page only the words`,
            );
        delete item.tile;
        page.items.push(item);
    }
    // A row that runs past the edge scrolls in Bloom's drawer.
    const row = page.items.filter((item) => item.piece);
    const isPast = ({ box }) => box[0] < -10 || box[0] + box[2] > 1290;
    if (row.some(isPast)) {
        const [top, high] = [
            Math.min(...row.map(({ box }) => box[1])),
            Math.max(...row.map(({ box }) => box[3])),
        ];
        for (const item of row) item.in = "row";
        page.items.unshift({
            drawer: "row",
            options: { background: "none" },
            box: [10, Math.max(0, top - 22), 1260, high + 44],
        });
    }
    const someone = pieces.find(
        (x) => !places.some((p) => p.rights.includes(x.o.i)),
    );
    for (const { x, rights, ...merged } of places) {
        const holds = x.o.dd[5];
        const accepts = x.o.dd[7]
            ? undefined
            : (x.o.dd[8] ?? []).filter((id) => pieceOf.has(id));
        const box = merged.box ?? puzzle?.get(x)?.place ?? x.box;
        const item = { box };
        if (rights.length) {
            item.place = kinds.get(rights[0]);
            const same = places.filter(
                (p) => p.key === places.find((q) => q.x === x).key,
            );
            // Several pieces belong here together.
            if (holds !== 1 && rights.length > 1 && same.length === 1)
                Object.assign(item, { holds: holds > 0 ? holds : "any" });
            if (merged.holds) item.holds = merged.holds;
        } else if (
            places.some(
                (p) =>
                    p.rights.length &&
                    overlap(p.x.box, x.box) > 0.5 * area(x.box),
            )
        ) {
            // An older place, under the one that counts.
            continue;
        } else {
            // Nothing belongs here, but a reader can put a piece here by mistake.
            const any = someone ?? pieces[0];
            if (!any) continue;
            Object.assign(item, {
                place: kinds.get(any.o.i),
                holds: 1,
                count: 0,
            });
        }
        if (accepts?.length)
            item.accepts = [...new Set(accepts.map((id) => kinds.get(id)))];
        page.items.push(item);
    }
    if (puzzle) {
        for (const { card, picture, box } of puzzle.values()) {
            card.isUsed = picture.isUsed = true;
            page.items.push({
                image: fileOf(picture.o.s[0].im[0]),
                box,
                puzzle: "knob",
            });
        }
    }
}

/** The game in which a word shows and the reader taps its picture, on the script tap-picture.js, with the pictures in a drawer if they need more room. */
function planTapGame(show, slide, game, all, fileOf, measured, folder) {
    const picture = (x) =>
        fileOf(x.o.k === kPicture ? x.o.s?.[0]?.im?.[0] : fillOf(x.o)?.picture);
    const wordBox =
        all.find((x) => x.words?.words.includes(`%${game.variable}%`)) ??
        all.find((x) => x.role === "words" && x.shows);
    const scenes = game.words.map((w) =>
        w.sceneIds
            .map((id) => all.find((x) => x.o.i === id))
            .find((x) => x && x !== game.play && picture(x)),
    );
    const say = (number) => (number && fileOf(number)) || "none";
    const { look } = wordBox.words;
    const items = [
        {
            // Bloom draws the button, in the colors of the theme.
            ...(/\p{L}/u.test(game.play.words?.words ?? "") && {
                text: game.play.words.lines,
                look: { size: game.play.words.look.size },
            }),
            box: game.play.box,
            role: "play",
            sound: game.chime && fileOf(game.chime),
        },
        {
            text: [(wordBox.label ?? "").trim() || " "],
            look,
            box: wordBox.box,
            lines: 1,
            role: "word-box",
            isMiddle: true,
            ...ownBoxOf(wordBox),
        },
    ];
    game.words.forEach((w, i) => {
        const scene = scenes[i];
        if (scene)
            items.push({
                image: picture(scene),
                box: scene.box,
                shows: "right",
                role: `scene-${i + 1}`,
                sound: w.sound && fileOf(w.sound),
            });
        // On the Correct tab the words stand in a column on white, where an author or a translator can find and read them. Play shows them in the box.
        items.push({
            text: [w.name],
            look: { ...look, size: 24, color: "#000000" },
            fill: "#ffffff",
            box: [20, 170 + i * 44, 300, 40],
            shows: "right",
            role: `word-${i + 1}`,
            lines: 1,
        });
    });
    const boxes = game.choices.map((x) => x.box);
    const visible = all.filter(
        (x) => ["shape", "picture"].includes(x.role) && x.shows,
    );
    const right = Math.max(...boxes.map((b) => b[0] + b[2]));
    const left = Math.min(...boxes.map((b) => b[0]));
    const isScrolled = right > 1280 || left < 0;
    if (isScrolled) {
        const top = Math.min(...boxes.map((b) => b[1]));
        const high = Math.max(...boxes.map((b) => b[3]));
        // Between what covers the ends of the original's row.
        const covers = visible.filter(
            (x) =>
                overlap(x.box, [0, top, 1280, high]) > 0 &&
                x.box[2] < 500 &&
                x.i > game.choices.at(-1).i,
        );
        const from = Math.max(
            0,
            ...covers
                .filter((x) => x.box[0] < 640)
                .map((x) => x.box[0] + x.box[2]),
        );
        const to = Math.min(
            1280,
            ...covers.filter((x) => x.box[0] > 640).map((x) => x.box[0]),
        );
        items.push({
            drawer: "row",
            // The slide has a strip behind them.
            options: { background: "none" },
            box: [from, top - 22, to - from, high + 44],
        });
    }
    for (const x of game.choices)
        items.push({
            image: picture(x),
            box: x.box,
            role: "choice",
            value: String(game.words.findIndex((w) => w.box === x) + 1),
            ...(isScrolled && { in: "row" }),
        });
    const isTaken = new Set([game.play, wordBox, ...game.choices, ...scenes]);
    // Of those that do something, only the button to leave the game is left.
    for (const x of all)
        if (
            x.role === "picture" &&
            x.shows &&
            !isTaken.has(x) &&
            !actionsOf(x.o, kOnClick).length
        )
            items.push({ image: picture(x), box: x.box });
    return {
        colors: colorsOf(show, { items }, all),
        name: slide.name,
        slide: slide.id,
        kind: "script",
        script: "tap-picture.js",
        // Next comes where the reader last tapped.
        buttons: game.play.box,
        tasks: game.words.map((_, i) => ({ values: { word: i + 1 } })),
        settings: {
            showCheckButton: false,
            showResultScreens: false,
            offerShowAnswer: false,
        },
        sounds: { right: say(game.right), wrong: say(game.wrong) },
        results: [],
        items,
        background: chooseBackground(slide, all, fileOf, measured, folder),
    };
}

/**
 * Wooden puzzle pieces, as in "Match Word and Picture" of Education for Life: words on a tile with a picture of wood, and above
 * its place another picture of wood, a card, with the picture on it. A Map from each place to its parts, or undefined.
 */
function findPuzzle(all, places, pieceOf) {
    const pictures = all.filter((x) => x.role === "picture");
    const found = new Map();
    for (const { x, rights } of places) {
        const piece = pieceOf.get(rights[0]);
        if (
            !piece ||
            piece.o.k === kPicture ||
            !piece.words ||
            !fillOf(piece.o)?.picture
        )
            return undefined;
        const onIt = (card) =>
            pictures.filter(
                (p) =>
                    p !== card &&
                    p.i > card.i &&
                    area(p.box) < area(card.box) &&
                    isIn(middle(p.box), card.box),
            );
        const card = pictures.find(
            (c) =>
                overlap(c.box, x.box) > 0 &&
                Math.abs(middle(c.box)[0] - middle(x.box)[0]) <
                    0.25 * c.box[2] &&
                onIt(c).length === 1,
        );
        if (!card) return undefined;
        const [left, top, width, height] = card.box;
        // Bloom draws the card 10 of its pixels around the picture and a knob of 20 below; see game-piece-knob.
        const px = 1280 / 672;
        const box = [
            left + 10 * px,
            top + 10 * px,
            width - 20 * px,
            height - 40 * px,
        ];
        const [, , pw, ph] = piece.box;
        found.set(x, {
            card,
            picture: onIt(card)[0],
            box,
            place: [
                middle(box)[0] - pw / 2 - 2 * px,
                box[1] + box[3] + 8 * px,
                pw + 4 * px,
                ph + 4 * px,
            ],
        });
    }
    return found.size ? found : undefined;
}

function planChoose({ page, group, all, fileOf, say }) {
    page.kind = "choose";
    const rights = new Set(group.e.v ?? []);
    page.mode = group.t === 2 ? "multiple" : "single";
    const answers = all.filter((x) => x.role === "answer");
    if (!answers.some((x) => rights.has(x.o.i)))
        say("its file does not say which answer is right");
    for (const x of answers) {
        const look = lookOfPiece(x, fileOf);
        page.items.push({
            ...look,
            // White words cannot be read without their dark ground.
            fill: look.text && look.fill,
            line: undefined,
            answer: rights.has(x.o.i),
            sound: fileOf(soundOf(x.o, kOnChosen)),
        });
    }
}

/** What is on a thing, for a box that is smaller by this much. A picture fits by itself. */
const shrink = (item, by) =>
    item.text
        ? {
              ...item,
              look: { ...item.look, size: (item.look?.size ?? 32) * by },
              ...(item.wordsWidth && { wordsWidth: item.wordsWidth * by }),
          }
        : item;

/** Things to put in order: words of a sentence as Order Words, and anything else as places in a row with the things below. */
function planSequence({ page, all, fileOf, behind }) {
    const mixed = all.filter((x) => x.role === "piece");
    const [any] = mixed;
    const isRow = mixed.every(
        (x) => Math.abs(x.box[1] - any.box[1]) < 0.5 * any.box[3],
    );
    // The browser finds them mixed. Each is right where the file has it, whatever their order there.
    const farFrom = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const placed = mixed
        .map((x) => ({
            x,
            slot: mixed
                .map((y) => y.box)
                .sort((a, b) => farFrom(a, x.home) - farFrom(b, x.home))[0],
        }))
        .sort(({ slot: a }, { slot: b }) =>
            Math.abs(a[1] - b[1]) < 0.5 * any.box[3]
                ? a[0] - b[0]
                : a[1] - b[1],
        );
    const things = placed.map(({ x }) => x);
    const looks = things.map((x) => lookOfPiece(x, fileOf));
    const [first] = things;
    const isWords = looks.every(
        (l) =>
            l.text?.length === 1 &&
            typeof l.text[0] === "string" &&
            l.text[0].length < 25,
    );
    const isList = things.every(
        (x) => Math.abs(x.box[0] - first.box[0]) < 0.5 * first.box[2],
    );
    const others = all.filter(
        (x) => x.shows && ["words", "picture"].includes(x.role),
    );
    const row = boxAround(things.map((x) => x.box));
    // Letters that stay where they are, between those that move.
    const isMixed = others.some(
        (x) => overlap(x.box, row) > 0.5 * area(x.box) && !isWholeSlide(x.box),
    );
    // Each stands under or over a picture or words of its own, to which it belongs.
    const partners = things.map((x) =>
        others.find(
            (y) =>
                Math.abs(middle(y.box)[0] - middle(x.box)[0]) < x.box[2] / 4 &&
                y.box[2] < 1.3 * x.box[2],
        ),
    );
    const isOwned =
        partners.every(Boolean) && new Set(partners).size === things.length;
    if (!isList && isWords && !isMixed && !isOwned) {
        page.kind = "order";
        const left = Math.min(...things.map((x) => x.box[0]));
        const right = Math.max(...things.map((x) => x.box[0] + x.box[2]));
        const top = Math.min(...things.map((x) => x.box[1]));
        const bottom = Math.max(...things.map((x) => x.box[1] + x.box[3]));
        page.items.push({
            // A space would cut a label in two.
            order: looks
                .map((l) => l.text[0].replace(/\s+/g, "\u00a0"))
                .join(" "),
            look: looks[0].look,
            fill: looks[0].fill,
            box: [left, top, right - left, bottom - top],
        });
        return;
    }
    page.kind = "drag";
    page.settings.shuffleOptions = true;
    const slots = placed.map(({ slot }) => slot);
    const takeFree = () => {
        const free = placeFreely(all, slots, behind);
        if (!free) return false;
        slots.forEach((_, i) =>
            page.items.push(
                {
                    place: idOfPiece(things[i]),
                    box: free.places[i],
                    isOutlined: true,
                },
                {
                    ...shrink(looks[i], free.pieces[i][2] / slots[i][2]),
                    piece: idOfPiece(things[i]),
                    box: free.pieces[i],
                },
            ),
        );
        return true;
    };
    if (!isRow && !isList && takeFree()) return;
    if (!isRow) {
        // A list from top to bottom: the places on the left half and the things on the right.
        const wide = Math.min(0.46 * 1280, Math.max(...slots.map((b) => b[2])));
        looks.forEach((l, i) => {
            const [, y, , h] = slots[i];
            page.items.push({
                place: idOfPiece(things[i]),
                box: [40, y, wide, h],
                isOutlined: true,
            });
            page.items.push({
                ...l,
                fill: l.fill ?? "#dddddd",
                piece: idOfPiece(things[i]),
                box: [40 + wide + 40, y, wide, h],
            });
        });
        return;
    }
    // The original's row is always full, and its things change places. Here there are empty places and a row of things below, so
    // both are smaller. The numbers under the original's row go above the places.
    const top = Math.min(...slots.map((b) => b[1]));
    const labels = slots.map((slot) =>
        all.find(
            (x) =>
                x.role === "words" &&
                !x.textBox &&
                x.words.words.length < 4 &&
                Math.abs(middle(x.box)[0] - middle(slot)[0]) < slot[2] / 2 &&
                x.box[1] > middle(slot)[1],
        ),
    );
    const labelled = labels.every(Boolean);
    const gap = labelled ? 60 : 0;
    const high = Math.min(slots[0][3], (630 - top - gap - 20) / 2);
    const scale = high / slots[0][3];
    // The row below would lie on something, such as an arrow or a picture.
    const below = [row[0], top + gap + high + 20, row[2], high];
    if (
        (isMixed ||
            blockersOf(all).some(
                (x) =>
                    ["shape", "words"].includes(x.role) &&
                    !labels.includes(x) &&
                    overlap(tightBox(x), below) > 0,
            )) &&
        takeFree()
    )
        return;
    slots.forEach((slot, i) => {
        const [x, , w] = slot;
        const wide = w * scale;
        const left = x + (w - wide) / 2;
        page.items.push({
            place: idOfPiece(things[i]),
            box: [left, top + gap, wide, high],
            isOutlined: true,
        });
        page.items.push({
            ...shrink(looks[i], scale),
            piece: idOfPiece(things[i]),
            box: [left, top + gap + high + 20, wide, high],
        });
        if (labelled) {
            labels[i].box = [left, top, wide, 50];
            labels[i].wordsBox = undefined;
        }
    });
}

/** Where the words of a thing stand, or the thing itself. */
const tightBox = (x) =>
    x.textBox?.box ?? (x.wordsBox?.[3] ? x.wordsBox : x.box);

/** What stands on a slide so that nothing else may stand there. A large shape is a ground for other things. */
const blockersOf = (all) =>
    all.filter(
        (x) =>
            x.shows &&
            !isWholeSlide(x.box) &&
            (["words", "picture", "drawn", "button", "box"].includes(x.role) ||
                (x.role === "shape" &&
                    area(x.box) < 0.15 * 1280 * 720 &&
                    (fillOf(x.o) || lineOf(x.o)))),
    );

/**
 * For things that fill all their places in the original, and change places there: { places, pieces }, with the places where they were and
 * the things in free room beside them, all as large as the room allows. Undefined where there is no room.
 */
function placeFreely(all, slots, behind) {
    const around = boxAround(slots);
    // On the panel that all of them stand on.
    const [left, top, width, height] = behind
        .filter((b) => overlap(b, around) > 0.98 * area(around))
        .sort((a, b) => area(a) - area(b))[0] ?? [0, 0, 1280, 720];
    const edge = 14;
    const [right, bottom] = [left + width - edge, top + height - edge];
    const blockers = blockersOf(all).map(tightBox);
    const gap = 16;
    const isFree = ([x, y, w, h], taken, room = gap / 2) =>
        taken.every(
            (b) =>
                !overlap([x - room, y - room, w + 2 * room, h + 2 * room], b),
        );
    /** The places and the things at this size: { places, pieces, isRow }, or undefined. */
    const tryAt = (scale) => {
        const placedAt = [0.5, 1, 0].flatMap((down) =>
            [0.5, 1, 0].map((along) =>
                slots.map(([x, y, w, h]) => [
                    x + w * (1 - scale) * along,
                    y + h * (1 - scale) * down,
                    w * scale,
                    h * scale,
                ]),
            ),
        );
        // All in the same part of their old places, and beside a number in the corner, where they can.
        const covered = (boxes) =>
            boxes.filter((box) => !isFree(box, blockers, 0)).length;
        const places = placedAt.reduce((best, boxes) =>
            covered(boxes) < covered(best) ? boxes : best,
        );
        const [wide, high] = [
            Math.max(...places.map((b) => b[2])),
            Math.max(...places.map((b) => b[3])),
        ];
        const taken = [...blockers, ...places];
        const inRow = (y, more = []) => {
            const found = [];
            for (let x = left + edge; x + wide <= right; ) {
                const box = [x, y, wide, high];
                if (isFree(box, [...taken, ...more])) {
                    found.push(box);
                    x += wide + gap;
                } else x += 8;
            }
            return found;
        };
        const heights = [];
        for (let y = top + edge; y + high <= bottom; y += 8) heights.push(y);
        const under = around[1] + around[3];
        heights.sort((a, b) => Math.abs(a - under) - Math.abs(b - under));
        const rows = heights.map((y) => inRow(y));
        let pieces = rows.find((r) => r.length >= slots.length);
        if (pieces) {
            const from = Math.floor((pieces.length - slots.length) / 2);
            pieces = pieces.slice(from, from + slots.length);
        } else {
            pieces = [];
            for (const y of heights) pieces.push(...inRow(y, pieces));
        }
        if (pieces.length >= slots.length)
            return {
                places,
                pieces: places.map(([, , w, h], i) => [
                    pieces[i][0],
                    pieces[i][1],
                    w,
                    h,
                ]),
                isRow: pieces.every((b) => b[1] === pieces[0][1]),
            };
        return undefined;
    };
    let found;
    for (let percent = 100; percent >= 40; percent -= 5) {
        const made = tryAt(percent / 100);
        if (made?.isRow) return made;
        // A little smaller but in one row is tidier.
        if (made && !found) found = { ...made, least: 0.75 * percent };
        if (found && percent <= found.least) break;
    }
    return found;
}

/** Boxes to type in. The right words are in the group's list, one for each box, or in the box itself. */
function planTyped({ page, group, all, say }) {
    page.kind = "type";
    page.settings.tryAgainKeepsPlayersWork = true;
    const answers = all.filter((x) => x.role === "answer");
    const texts = (value) =>
        [value]
            .flat(4)
            .filter((v) => typeof v === "string" || typeof v === "number")
            .map(String);
    for (const [i, x] of answers.entries()) {
        const own = texts(x.o.e?.v ?? group.e?.v?.[i]).map((v) => v.trim());
        if (!own.some(Boolean))
            say(
                `the right words for box ${i + 1} are not where this tool looks`,
            );
        page.items.push({
            rectangle: "#ffffff",
            box: x.box,
            role: "answer",
            value: [...new Set(own)].join("|"),
        });
    }
}

/** Places to tap in a picture, on the script tap-place.js. */
function planHotspots({ page, group, all, fileOf, say }) {
    page.kind = "tap";
    const rights = new Set(group.e?.v ?? []);
    const spots = all.filter((x) => x.role === "answer" && rights.has(x.o.i));
    if (!spots.length) say("its file does not say which place is right");
    page.tasks = [
        { values: { marks: group.e?.tl > 0 ? group.e.tl : spots.length } },
    ];
    for (const x of all)
        if (
            x.role === "picture" &&
            spots.some((s) => overlap(s.box, x.box) > 0.5 * area(s.box))
        ) {
            x.isUsed = true;
            page.items.push({
                image: fileOf(x.o.s[0].im[0]),
                box: x.box,
                role: "picture",
            });
        }
    if (!page.items.length)
        say(
            "the places are not on a picture of their own, so nothing can be tapped there",
        );
    for (const x of spots)
        page.items.push({ rectangle: "#ffd54f", box: x.box, role: "place" });
}

/** The words on a slide, shortened, for telling which one is meant. */
export const wordsOfSlide = ({ objects }) =>
    objects
        .filter(({ o }) => o.k !== kButton)
        .map(({ o }) => readWords(o)?.words.replace(/\s+/g, " "))
        .filter(Boolean)
        .join(" | ")
        .slice(0, 160);
