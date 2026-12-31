// Makes pages of Bloom's own games from a plan, and puts them in a book. The plan says what stands where, in the
// numbers of the game, and convert-widget.mjs makes it, or an AI writes it. plan.md describes it.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    all,
    applyEdits,
    attr,
    attrEdit,
    bookFile,
    classes,
    has,
    isMatterPage,
    parseBook,
    rawText,
    readCollection,
} from "../../tools/lib/books.mjs";
import { escapeHtml, ToolError } from "../../tools/lib/command.mjs";
import {
    bloomFolders,
    bloomFonts,
    findGm,
} from "../../tools/lib/installed-bloom.mjs";
import {
    isForPrinter,
    licenseName,
    pageMillimeters,
    pictureSize,
    readCredit,
    withCreditOf,
} from "../../tools/lib/pictures.mjs";
import { rgbOf, toLab } from "../../tools/lib/colors.mjs";
import { isTranslatedFrom } from "../../tools/lib/source-languages.mjs";
import { addRulesEdit, isUserStyles } from "../../tools/lib/styles.mjs";
import {
    copyFiles,
    filesFor,
    findBrowserFolder,
    forOrientation,
    headEdits,
    kSizeClass,
    makePage,
    readTemplatePages,
} from "../../tools/pages/add-page.mjs";
import { setsAnySetting } from "../../tools/validate/lib/advanced-games.mjs";
import { textChecksums } from "../../tools/validate/lib/check-html.mjs";
import {
    kLonger,
    lineHeightOf,
    plainOf,
    widthOf,
    withoutBoard,
} from "./fit-words.mjs";
import { colorsIn, drawScene, isOpaque, isStart } from "./button-colors.mjs";
import { marksOf, moveButtons, placeButtons } from "./place-buttons.mjs";
import { chooseThemes, readThemeRules, writeThemeRule } from "./make-theme.mjs";
import {
    findTroubles,
    lettersInOrder,
    spellsWord,
} from "./other-languages.mjs";

const kFolder = path.dirname(fileURLToPath(import.meta.url));
/** Bloom's page for each kind of page in a plan, and what plays it. */
const kPages = {
    drag: "Custom Game",
    choose: "Multiple Choice with Text",
    order: "Order Words",
    type: "Custom Game",
    tap: "Custom Game",
    page: "Custom Game",
    script: "Custom Game",
};
const kScripts = {
    type: "typed-answers.js",
    tap: "tap-place.js",
    page: "just-look.js",
};
/** How far a card reaches around its picture. */
const kCardEdge = 9;

/** What the circle or box beside an answer takes, in Bloom's pixels. */
const kMarker = 34;

/** Words of a plan with their marks, as HTML. */
function drawRun(run) {
    let html = escapeHtml(run.text ?? run);
    if (run.bold) html = `<strong>${html}</strong>`;
    if (run.italic) html = `<em>${html}</em>`;
    if (run.underline) html = `<u>${html}</u>`;
    if (run.color) html = `<span style="color:${run.color};">${html}</span>`;
    return html;
}

const round = (n) => Math.round(n * 10) / 10;

/** ffmpeg, which comes with Bloom, or undefined. */
const findFfmpeg = () =>
    bloomFolders()
        .flatMap((f) =>
            ["ffmpeg.exe", "ffmpeg/ffmpeg.exe"].map((n) => path.join(f, n)),
        )
        .find((f) => fs.existsSync(f) && fs.statSync(f).isFile());

/** Puts the files of the plan in the book under names of their own, once each. */
class BookFiles {
    constructor(folder, planFolder, write) {
        Object.assign(this, {
            folder,
            planFolder,
            write,
            notes: new Set(),
            copied: [],
            sounds: new Map(),
            ffmpeg: findFfmpeg(),
        });
    }
    find(file) {
        const found = path.resolve(this.planFolder, file);
        if (!fs.existsSync(found))
            throw new ToolError(
                `The plan names a file that is not there: ${found}`,
            );
        return found;
    }
    /** The name in the book for these bytes: the wished one, or with a number if another file has that. */
    place(folder, wished, bytes) {
        const extension = path.extname(wished).toLowerCase();
        const stem =
            path
                .basename(wished, path.extname(wished))
                .replace(/^res_/, "activity-")
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") || "activity";
        for (let n = 1; ; n++) {
            // Keep the complete template filename so Games2027.less can color the icon.
            let name = `${stem}${extension}`;
            if (n > 1) {
                name =
                    wished === "game-start.svg"
                        ? `${n}-${name}`
                        : `${stem}-${n}${extension}`;
            }
            const target = path.join(this.folder, folder, name);
            const known = this.copied.find((c) => c.target === target);
            const there =
                known?.bytes ??
                (fs.existsSync(target) && fs.readFileSync(target));
            if (there && !there.equals(bytes)) continue;
            if (!there) {
                this.copied.push({ target, bytes });
                if (this.write) {
                    fs.mkdirSync(path.dirname(target), { recursive: true });
                    fs.writeFileSync(target, bytes);
                }
            }
            return name;
        }
    }
    picture(file, { turn, flip, isStretched, box } = {}) {
        let bytes = fs.readFileSync(this.find(file));
        // Bloom shows a picture in its own shape, and ActivePresenter stretches it to the box that the author drew.
        let stretch;
        const shape =
            isStretched && !/\.(gif|svg)$/i.test(file) && sizeOf(bytes);
        if (
            shape &&
            Math.abs((box[2] / box[3]) * (shape.height / shape.width) - 1) >
                0.04
        )
            stretch = `${shape.width}x${Math.round((shape.width * box[3]) / box[2])}!`;
        let change = "stretched";
        if (flip) change = "flipped";
        if (turn) change = "turned";
        const gm =
            (turn || flip || stretch) && !isForPrinter(bytes) && findGm();
        if (gm) {
            const made = spawnSync(
                gm,
                [
                    "convert",
                    "-",
                    ...(stretch ? ["-resize", stretch] : []),
                    ...(flip ? ["-flop"] : []),
                    ...(turn
                        ? ["-background", "none", "-rotate", String(turn)]
                        : []),
                    "PNG:-",
                ],
                { input: bytes, maxBuffer: 1 << 28, windowsHide: true },
            ).stdout;
            if (made?.length) {
                bytes = withCreditOf(bytes, made);
                file = `${path.parse(file).name}-${change}.png`;
            }
        }
        let credit = {};
        try {
            credit = readCredit(bytes);
        } catch {
            // It is a kind of picture that has none.
        }
        return { name: this.place("", path.basename(file), bytes), credit };
    }
    /** A sound for the page: { name, bytes, seconds, isMp3 }. Bloom records and speaks only .mp3. Many pages can have the same one. */
    sound(file) {
        const from = this.find(file);
        if (!this.sounds.has(from)) this.sounds.set(from, this.addSound(from));
        return this.sounds.get(from);
    }
    addSound(from) {
        const { ffmpeg } = this;
        const run = (args) =>
            spawnSync(ffmpeg, ["-hide_banner", ...args], {
                maxBuffer: 1 << 28,
                windowsHide: true,
            });
        const seconds = (() => {
            if (!ffmpeg) return 0;
            const said = /Duration: (\d+):(\d+):([\d.]+)/.exec(
                run(["-i", from]).stderr.toString(),
            );
            return said ? said[1] * 3600 + said[2] * 60 + Number(said[3]) : 0;
        })();
        let bytes = fs.readFileSync(from);
        let name = path.basename(from);
        if (!/\.mp3$/i.test(from)) {
            const made =
                ffmpeg &&
                run([
                    "-i",
                    from,
                    "-vn",
                    "-f",
                    "mp3",
                    "-q:a",
                    "3",
                    "-map_metadata",
                    "-1",
                    "-fflags",
                    "+bitexact",
                    "pipe:1",
                ]).stdout;
            if (made?.length) {
                bytes = made;
                name = `${path.parse(name).name}.mp3`;
            } else
                this.notes.add(
                    `${name} could not be turned into an .mp3 file, because Bloom's ffmpeg was not found. Recordings of words need it.`,
                );
        }
        return {
            name: this.place("audio", name, bytes),
            bytes,
            seconds,
            isMp3: /\.mp3$/i.test(name),
        };
    }
    video(file) {
        return this.place(
            "video",
            path.basename(file),
            fs.readFileSync(this.find(file)),
        );
    }
}

function sizeOf(bytes) {
    try {
        return pictureSize(bytes);
    } catch {
        return undefined;
    }
}

/** The size of letters in points, for a size in the numbers of the plan. */
const pointsOf = (size, scale) =>
    Math.max(6, Math.round(size * scale * 0.75 * 2) / 2);

/**
 * Whether a text carries its box as Bloom's Canvas Tool stores one, in `data-bubble`. Bloom draws all of these in one picture of the page. So
 * a text that a script may move or hide, or that shows only after an answer, has its color in its style instead.
 */
const isTextBox = (item) =>
    Boolean(item.text && (item.fill || item.line)) &&
    !item.piece &&
    !item.shows &&
    !item.goTo &&
    item.answer === undefined &&
    (item.isBox ?? !item.role);

/** Bloom makes no text lower than this, and its style sheet no box lower than the other, unless the box says so. */
const kLeastHeight = 27;
const kUsualLeastHeight = 30;
/** Bloom makes a text as high as its words and their spacing need and this much more, and leaves a box that is less than 4 higher as it is. */
const kBloomAdds = 4;
/** Bloom draws the color of a text so far around it. */
const kBloomEdge = 3;

/**
 * The place of a text that carries its box, for the `drawn` box that a reader sees, and the room around its words as [top, right, bottom,
 * left], all in Bloom's pixels. With this room Bloom's own height for these words is that of the original, and more words make it higher.
 * `edge` is how far around the text its color reaches, `inBox` where the words stand on the page of the original, and `wide` what the
 * longest line needs.
 */
function placeInTextBox(drawn, { edge, align, high, wide, inBox }) {
    const box = {
        left: drawn.left + edge,
        top: drawn.top + edge,
        width: drawn.width - 2 * edge,
        height: drawn.height - 2 * edge,
    };
    const height = Math.max(box.height, kLeastHeight, high + kBloomAdds);
    const top = box.top - (height - box.height) / 2;
    const free = Math.max(0, Math.floor(height - high - kBloomAdds - 2));
    const lower = inBox
        ? inBox.top + inBox.height / 2 - (box.top + box.height / 2)
        : 0;
    const above = Math.round(
        Math.min(
            free,
            Math.max(0, free / 2 + (Math.abs(lower) < 2 ? 0 : lower)),
        ),
    );
    const beside = Math.max(0, Math.floor(box.width - wide));
    // Centered words that are not in the middle of their box stay where they are.
    const aside = inBox
        ? 2 * (inBox.left + inBox.width / 2 - (box.left + box.width / 2))
        : 0;
    const more = Math.abs(aside) < 4 ? 0 : Math.min(beside, Math.abs(aside));
    const usual = Math.min(5, (beside - more) / 2);
    let left = Math.round(usual + (aside > 0 ? more : 0));
    let right = Math.round(usual + (aside < 0 ? more : 0));
    if (align !== "center" && inBox) {
        const atRight = align === "right";
        const from = atRight
            ? box.left + box.width - inBox.left - inBox.width
            : inBox.left - box.left;
        const near = Math.round(Math.min(beside, Math.max(0, from)));
        const far = Math.min(near, beside - near);
        [left, right] = atRight ? [far, near] : [near, far];
    }
    return {
        box: {
            ...box,
            top,
            height,
            ...(height < kUsualLeastHeight && { "min-height": height }),
        },
        padding: [above, right, free - above, left],
    };
}

/**
 * A text that carries its box, for the `drawn` box that a reader sees: { box, padding, look, radius }. `words` has how many lines there are,
 * the height of a letter in pixels and how long the longest line is in letters, and `lineWidth` is that of the line around it. `from` turns
 * a box of the plan into one of the page.
 */
function layOutTextBox(
    item,
    drawn,
    { lines, letter, longest },
    lineWidth,
    from,
) {
    const look = { size: 32, ...item.look };
    const scale = letter / look.size;
    const edge = item.fill ? kBloomEdge : 0;
    const isOneLine = item.lines === 1;
    // In another font, words are seldom so much wider than they were. If they are, Bloom makes the box higher.
    const widest = 1.05 * (item.wordsBox?.[2] ?? Infinity) * scale;
    const wanted = Math.min(longest * letter, widest) + 4;
    const room = drawn.width - 2 * edge;
    if (isOneLine && wanted > room) look.size *= Math.max(0.6, room / wanted);
    const inBox = item.wordsBox && from(item.wordsBox);
    const { box, padding } = placeInTextBox(drawn, {
        edge,
        align: look.align,
        high: (lines * lineHeightOf(item) * pointsOf(look.size, scale)) / 0.75,
        // Words break into the same lines only where they have as much room as there.
        wide: isOneLine ? wanted : 1.06 * (inBox?.width ?? 0),
        inBox,
    });
    const inside = item.lineWidth ? item.lineWidth / 2 : 0;
    const radius = round(Math.max(0, (item.corner ?? 0) - inside) * scale);
    box["border-radius"] = Math.max(0, radius - edge);
    if (item.line)
        box["box-shadow"] = `${item.line} 0px 0px 0px ${lineWidth + edge}px`;
    return { box, padding, look, radius };
}

/** The boxes that texts carry, as Bloom draws them when it opens the page, so that they also show before that. */
function drawTextBoxes(boxes, { width, height }, lang, id) {
    if (!boxes.length) return [];
    const edge = kBloomEdge;
    const drawn = boxes.map(({ box, fill, corner }, i) => {
        const colors = [fill].flat();
        const name = `textbox-${id}-${i + 1}`;
        const stops = colors
            .map(
                (color, j) =>
                    `<stop offset="${round(j / (colors.length - 1))}" stop-color="${color}"></stop>`,
            )
            .join("");
        const gradient =
            colors.length > 1
                ? `<defs><linearGradient id="${name}" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>`
                : "";
        return `${gradient}<rect x="${round(box.left - edge)}" y="${round(box.top - edge)}" width="${round(box.width + 2 * edge)}" height="${round(box.height + 2 * edge)}" rx="${corner}" ry="${corner}" fill="${gradient ? `url(#${name})` : colors[0]}"></rect>`;
    });
    return [
        `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${round(width)}" height="${round(height)}" viewBox="0,0,${round(width)},${round(height)}" class="comical-generated" data-lang="${lang}">${drawn.join("")}</svg>`,
    ];
}

/** The styles that the plan's words need, each once, and shared with those that an earlier build put in the book. */
class Styles {
    constructor(css, lang) {
        this.lang = lang;
        this.known = new Map(
            [...css.matchAll(/\.(GameText\d+)-style\s*\{([^}]*)\}/g)].map(
                ([, name, rules]) => [this.normal(rules), name],
            ),
        );
        this.added = [];
        this.fonts = new Set(bloomFonts().map((f) => f.family));
    }
    normal(rules) {
        return rules.replace(/\s+/g, " ").trim();
    }
    nameFor(look = {}, scale, lineHeight = 1.3, padding = undefined) {
        const size = pointsOf(look.size, scale);
        const rules = [
            `font-size: ${size}pt !important;`,
            look.color && `color: ${look.color} !important;`,
            `font-weight: ${look.bold ? "bold" : "normal"} !important;`,
            look.italic && "font-style: italic !important;",
            `text-align: ${look.align === "left" || !look.align ? "start" : look.align} !important;`,
            `line-height: ${lineHeight} !important;`,
            this.fonts.has(look.font) &&
                `font-family: "${look.font}" !important;`,
            padding &&
                `padding: ${padding.map((n) => `${n}px`).join(" ")} !important;`,
        ]
            .filter(Boolean)
            .join(" ");
        const key = this.normal(rules);
        if (!this.known.has(key)) {
            const numbers = [...this.known.values()].map((n) =>
                Number(n.slice("GameText".length)),
            );
            const name = `GameText${Math.max(0, ...numbers) + 1}`;
            this.known.set(key, name);
            this.added.push(`.${name}-style { ${rules} }`);
        }
        return `${this.known.get(key)}-style`;
    }
}

/** Puts rules at the end of the book's own styles. */
function addRules(html, rules) {
    if (!rules.length) return html;
    const text = `${rules.join("\n")}\n`;
    return applyEdits(html, [addRulesEdit(parseBook(html, true), html, text)]);
}

/** The inside of the page's canvas, and the marks of the page. */
function drawPage(
    plan,
    page,
    {
        id,
        idOf,
        size,
        lang,
        isOtherLanguage,
        files,
        styles,
        notes,
        theme,
        template,
    },
) {
    const [width, height] = plan.from ?? [1280, 720];
    const scale = Math.min(size.width / width, size.height / height);
    const [left, top] = [
        (size.width - width * scale) / 2,
        (size.height - height * scale) / 2,
    ];
    const toPage = ([x, y, w, h]) => ({
        left: left + x * scale,
        top: top + y * scale,
        width: w * scale,
        height: h * scale,
    });
    let level = 1;
    const css = (box) =>
        Object.entries(box)
            .map(
                ([name, n]) =>
                    `${name}: ${typeof n === "number" ? `${round(n)}px` : n};`,
            )
            .join(" ");
    const element = (box, names, inner, marks = {}, bubble = {}) =>
        `<div class="${["bloom-canvas-element", ...names].filter(Boolean).join(" ")}" style="${css(box)}"${Object.entries(
            marks,
        )
            .filter(([, value]) => value !== undefined && value !== "")
            .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
            .join("")} data-bubble="${JSON.stringify({
            version: "1.0",
            style: "none",
            tails: [],
            level: level++,
            backgroundColors: ["transparent"],
            shadowOffset: 0,
            ...bubble,
        }).replaceAll('"', "`")}">${inner}</div>`;
    const image = (item, style = "") => {
        const { name, credit } = files.picture(item.image, item);
        return `<div tabindex="0" class="bloom-imageContainer bloom-leadingElement"><img src="${encodeURIComponent(name)}" alt=""${page.background ? ' class="bloom-opaque"' : ""}${style && ` style="${style}"`} data-copyright="${escapeHtml(credit.copyright ?? "")}" data-creator="${escapeHtml(credit.artist ?? "")}" data-license="${escapeHtml(credit.license ? (licenseName(credit.license) ?? credit.license) : "")}"></img></div>`;
    };
    /** The color of words in their style. One of the theme goes by its name, so that the words follow it. */
    const colorOf = ({ look, piece, fill }) => {
        const isColor = (name) => look?.color === theme[name];
        const isTile =
            piece && (!fill || fill === theme["--game-draggable-bg-color"]);
        if (isTile && isColor("--game-draggable-color")) return undefined;
        return !piece && isColor("--game-text-color")
            ? "var(--game-text-color)"
            : look?.color;
    };
    const words = (item) => {
        const lines = [item.text].flat();
        let inner = lines
            .map((line) => `<p>${[line].flat().map(drawRun).join("")}</p>`)
            .join("");
        const style =
            item.style ??
            styles.nameFor(
                { size: 32, ...item.look, color: colorOf(item) },
                scale,
                lineHeightOf(item),
                item.padding,
            );
        let recording = "";
        let names = "";
        if (item.sound && !item.piece) {
            const { bytes, seconds, isMp3 } = files.sound(item.sound);
            if (isMp3) {
                // Each recording belongs to one text, whose id is the name of its file. The name has a number when a file with
                // another recording has this one, as after a build with another sound.
                const wished = `i${crypto
                    .createHash("md5")
                    .update(`${id} ${lines.map(plainOf).join(" ")} ${level}`)
                    .digest("hex")}`;
                const own = path.parse(
                    files.place("audio", `${wished}.mp3`, bytes),
                ).name;
                const duration = seconds.toFixed(2);
                recording = ` id="${own}" data-audiorecordingmode="TextBox" data-duration="${duration}" recordingmd5="${textChecksums(lines.map(plainOf).join("\n"))[0]}"`;
                names = " audio-sentence bloom-postAudioSplit";
                if (lines.length === 1) {
                    recording += ` data-audiorecordingendtimes="${duration}"`;
                    inner = inner.replace(
                        /^<p>(.*)<\/p>$/s,
                        '<p><span class="bloom-highlightSegment">$1</span></p>',
                    );
                }
            }
        }
        return `<div class="bloom-translationGroup bloom-leadingElement" data-default-languages="${isOtherLanguage ? lang : "V"}"><div class="bloom-editable ${style} bloom-content1 bloom-visibility-code-on${names}" lang="${lang}" contenteditable="true" tabindex="0" spellcheck="false" role="textbox"${recording}>${inner}</div></div>`;
    };

    const parts = [];
    const background =
        page.background &&
        files.picture(page.background, {
            box: [0, 0, width, height],
            isStretched: true,
        });
    parts.push(
        element(
            background
                ? toPage([0, 0, width, height])
                : { left: 0, top: 0, width: size.width, height: size.height },
            ["bloom-backgroundImage"],
            `<div class="bloom-imageContainer"><img src="${background ? encodeURIComponent(background.name) : "placeHolder.png"}" alt=""></img></div>`,
        ),
    );
    const isShown = { right: "drag-item-correct", wrong: "drag-item-wrong" };
    const pieces = new Map();
    const textBoxes = [];
    // Behind, the pictures; then the words; the places; and in front what the reader moves.
    const order = (item) => {
        if (item.drawer) return 0;
        if (item.shows) return 5;
        if (item.piece) return 4;
        if (item.place || item.role === "answer" || item.role === "place")
            return 3;
        return item.text || item.answer !== undefined ? 2 : 1;
    };
    const items = [...page.items, ...(page.results ?? [])]
        .map((item, i) => ({ item, i }))
        .sort((a, b) => order(a.item) - order(b.item) || a.i - b.i)
        .map(({ item }) => item);
    for (let item of items) {
        const box = toPage(item.box);
        // Bloom draws a card around its picture.
        if (item.card && !item.in)
            Object.assign(box, {
                left: box.left + kCardEdge,
                top: box.top + kCardEdge,
                width: box.width - 2 * kCardEdge,
                height: box.height - 2 * kCardEdge,
            });
        const names = [isShown[item.shows]];
        if (item.drawer) {
            parts.push(
                element(
                    box,
                    ["game-drawer"],
                    '<div tabindex="0" class="game-drawer-tray"></div>',
                    {
                        "data-drawer-id": item.drawer,
                        ...Object.fromEntries(
                            Object.entries(
                                drawerOptions(page, item, files),
                            ).map(([name, value]) => [
                                `data-drawer-${name}`,
                                String(value),
                            ]),
                        ),
                    },
                ),
            );
            continue;
        }
        const marks = {
            "data-in-drawer": item.in,
            "data-drawer-order":
                item.in &&
                page.items.filter((x) => x.in === item.in).indexOf(item) + 1,
            "data-show-as-card":
                item.card === undefined ? undefined : String(item.card),
            "data-get-attention":
                (item.attention ?? (pulses(page, item) && "gentle-pulse")) ||
                undefined,
            "data-game-role": item.role,
            "data-game-value": item.value,
            "data-href": item.goTo && `#${idOf(item.goTo)}`,
        };
        if (isStart(item)) {
            Object.assign(box, toPage(startBox(item, [width, height])));
            names.push("bloom-canvas-button", "bloom-noAutoHeight");
            if (item.sound) marks["data-sound"] = files.sound(item.sound).name;
            let content;
            if (item.text) {
                box["background-color"] = "var(--game-control-button-bg-color)";
                box["border-color"] = "var(--game-control-button-color)";
                content = words({
                    text: item.text,
                    look: {
                        size: 32,
                        ...item.look,
                        bold: true,
                        align: "center",
                        font: undefined,
                        color: "var(--game-control-button-color)",
                    },
                });
            } else {
                // data-game-button is reserved for navigation to the menu or a replay.
                names.push("game-start-button");
                const symbol = files.place(
                    "",
                    "game-start.svg",
                    fs.readFileSync(path.join(template, "game-start.svg")),
                );
                content = `<div tabindex="0" class="bloom-imageContainer bloom-leadingElement"><img src="${symbol}" alt=""></img></div>`;
            }
            parts.push(element(box, names, content, marks));
            continue;
        }
        if (item.goTo) names.push("bloom-canvas-button", "bloom-noAutoHeight");
        if (item.place) {
            parts.push(
                `<div data-target-of="${item.place}" tabindex="0"${item.puzzle || page.items.some((x) => x.piece === item.place && x.puzzle) ? ' class="game-piece-notch"' : ""}${item.holds ? ` data-target-holds="${item.holds}"` : ""}${item.count !== undefined ? ` data-target-count="${item.count}"` : ""}${item.accepts ? ` data-target-accepts="${item.accepts.join(" ")}"` : ""} style="${css(box)}"></div>`,
            );
            continue;
        }
        if (item.answer !== undefined) {
            names.push(
                "game-choice",
                "bloom-noAutoHeight",
                item.answer && "game-choice-correct",
            );
            if (page.showsMarkers !== false) {
                box.left += kMarker;
                box.width -= kMarker;
            }
        }
        if (item.piece) {
            marks["data-draggable-id"] = item.piece;
            pieces.set(item.piece, (pieces.get(item.piece) ?? 0) + 1);
            if (item.sound) marks["data-sound"] = files.sound(item.sound).name;
            if (item.text) names.push("draggable-text", "bloom-noAutoHeight");
        }
        const lineWidth = Math.max(1, round((item.lineWidth ?? 0) * scale));
        if (item.puzzle)
            names.push(`game-piece-${item.puzzle}`, "game-piece-wood");
        else {
            // What the theme colors changes with the theme.
            const isOfTheme =
                item.text &&
                item.piece &&
                item.fill === theme["--game-draggable-bg-color"];
            if (item.fill && !isOfTheme && !isTextBox(item))
                box["background-color"] = item.fill;
            // Bloom does not draw a border.
            if (item.line && !isTextBox(item))
                box["box-shadow"] = `${item.line} 0px 0px 0px ${lineWidth}px`;
            // A line with a width stands half inside of the box, as in the original.
            if (item.lineWidth) {
                box.left += lineWidth / 2;
                box.top += lineWidth / 2;
                box.width -= lineWidth;
                box.height -= lineWidth;
            }
        }
        if (item.text) {
            // Bloom starts words at the top of their box. A letter is about half as wide as it is high.
            const letter = (item.look?.size ?? 32) * scale;
            const lines =
                item.lines ??
                [item.text]
                    .flat()
                    .reduce(
                        (sum, line) =>
                            sum +
                            Math.max(
                                1,
                                Math.ceil(
                                    (plainOf(line).length * letter * 0.45) /
                                        box.width,
                                ),
                            ),
                        0,
                    );
            let longest = Math.max(
                ...[item.text]
                    .flat()
                    .map((line) => widthOf(plainOf(line), item.look)),
            );
            // In the original's own font, words are as wide as they were there.
            if (item.wordsWidth && styles.fonts.has(item.look?.font))
                longest = Math.min(
                    longest,
                    (item.wordsWidth * scale * 1.02) / letter,
                );
            // Bloom's font can be wider than the original's, and a line that breaks would be cut off or push the others down.
            const edge = item.piece ? 14 : 8;
            const isOneLine = item.lines === 1 || (item.piece && lines === 1);
            if (isTextBox(item)) {
                const { radius, ...made } = layOutTextBox(
                    item,
                    box,
                    { lines, letter, longest },
                    lineWidth,
                    toPage,
                );
                if (item.fill)
                    textBoxes.push({
                        box: made.box,
                        fill: item.fill,
                        corner: radius,
                    });
                parts.push(
                    element(
                        made.box,
                        names,
                        words({ ...item, ...made }),
                        marks,
                        // Every other style of Bloom's has a black edge.
                        item.fill && {
                            backgroundColors: [item.fill].flat(),
                            ...(radius && {
                                cornerRadiusX: radius,
                                cornerRadiusY: radius,
                            }),
                        },
                    ),
                );
                continue;
            }
            if (isOneLine && longest * letter + edge > box.width) {
                if (!item.piece) {
                    const middle = box.left + box.width / 2;
                    const isCentered = item.look?.align === "center";
                    const room = isCentered
                        ? 2 * Math.min(middle, size.width - middle)
                        : size.width - box.left;
                    box.width = Math.min(room, longest * letter + edge);
                    if (isCentered) box.left = middle - box.width / 2;
                }
                const fits = (box.width - edge) / (longest * letter);
                if (fits < 1)
                    item = {
                        ...item,
                        look: {
                            ...item.look,
                            size: (item.look?.size ?? 32) * Math.max(0.6, fits),
                        },
                    };
            }
            const needs = Math.ceil(
                letter * (lineHeightOf(item) + 0.05) * lines,
            );
            const isInMiddle = item.isMiddle || item.answer !== undefined;
            if (
                !item.puzzle &&
                !item.piece &&
                (box.height < needs || isInMiddle)
            ) {
                box.top += (box.height - needs) / 2;
                box.height = needs;
            }
            parts.push(element(box, names, words(item), marks));
        } else if (item.image) {
            if (item.sound && !item.piece)
                marks["data-sound"] = files.sound(item.sound).name;
            let style = "";
            if (item.crop) {
                const [cx, cy, cw, ch] = item.crop;
                style = `width: ${round(box.width / cw)}px; left: ${round((-cx * box.width) / cw)}px; top: ${round((-cy * box.height) / ch)}px;`;
            }
            parts.push(element(box, names, image(item, style), marks));
        } else if (item.video)
            parts.push(
                element(
                    box,
                    names,
                    `<div tabindex="0" class="bloom-videoContainer bloom-leadingElement"><video><source src="video/${files.video(item.video)}"></source></video></div>`,
                    marks,
                ),
            );
        else if (item.rectangle) {
            box["background-color"] = item.rectangle;
            parts.push(
                element(
                    box,
                    names,
                    '<div tabindex="0" class="bloom-rectangle"></div>',
                    marks,
                ),
            );
        } else if (item.order)
            parts.push(
                element(
                    box,
                    [
                        "bloom-allowAutoShrink",
                        "drag-item-order-sentence",
                        "bloom-userCannotModifyStyles",
                    ],
                    `<div class="bloom-translationGroup bloom-noAudio" data-default-languages="${isOtherLanguage ? lang : "auto"}"><div class="bloom-editable ${styles.nameFor({ ...item.look, color: undefined, bold: false, align: "center" }, scale)} bloom-content1 bloom-visibility-code-on" lang="${lang}" contenteditable="true" tabindex="0" role="textbox"><p>${escapeHtml(item.order)}</p></div></div>`,
                    {
                        "data-hint":
                            "Type a sentence. The reader will be asked to sort the words.",
                    },
                ),
            );
        else
            throw new ToolError(
                `An item of the page "${page.name}" is none of the things in plan.md: ${JSON.stringify(item).slice(0, 200)}`,
            );
    }
    for (const item of page.items)
        if (item.place && !pieces.has(item.place))
            notes.push(
                `"${page.name}": no piece belongs to the place "${item.place}".`,
            );

    const settings = {
        ...page.settings,
        ...(plan.score && page.kind !== "page" && { addScoreTo: plan.score }),
        ...(page.next && { goToPageWhenFinished: idOf(page.next) }),
    };
    const soundOf = (name) => {
        const file = page.sounds?.[name];
        return !file || file === "none" ? "none" : files.sound(file).name;
    };
    const from = scriptOf(page, files);
    const script =
        from && files.place("", path.basename(from), fs.readFileSync(from));
    return {
        canvas: [...drawTextBoxes(textBoxes, size, lang, id), ...parts].join(
            "\n",
        ),
        marks: {
            "data-game-settings":
                page.kind !== "page" && Object.keys(settings).length
                    ? JSON.stringify(settings)
                    : undefined,
            "data-correct-sound": soundOf("right"),
            "data-wrong-sound": soundOf("wrong"),
            "data-choice-mode":
                page.kind === "choose" ? (page.mode ?? "single") : undefined,
            "data-show-choice-markers":
                page.kind === "choose" && page.showsMarkers === false
                    ? "false"
                    : undefined,
            "data-show-targets-during-play":
                page.items.some((x) => x.place) &&
                !page.items.some((x) => x.isOutlined)
                    ? "false"
                    : undefined,
            "data-game-script": script,
            "data-game-script-uses":
                script &&
                (judgesNothing(from)
                    ? "theme judges-nothing"
                    : "theme allowTriesPerTask") +
                    (describesRounds(from) ? " rounds" : ""),
            ...marksOf(page.places, size),
            // Next moves when it is the next thing to press. The player knows when.
            "data-game-buttons-attention": offersNext(settings, from)
                ? "gentle-pulse"
                : undefined,
            "data-game-tasks": page.tasks && JSON.stringify(page.tasks),
        },
    };
}

/** The file of a page's script. Those that come with this skill are here, and another one is beside the plan. */
function scriptOf(page, files) {
    const name = page.script ?? kScripts[page.kind];
    const ours = name && path.join(kFolder, name);
    return ours && !fs.existsSync(ours) ? files.find(name) : ours;
}
/** Whether a script says that it judges no answers. Its page has no buttons. */
const judgesNothing = (script) =>
    !!script &&
    /judgesAnswers\s*:\s*false/.test(fs.readFileSync(script, "utf8"));

/** Whether a script says what its rounds hold, so that the Game Tool can offer "Edit Rounds". */
const describesRounds = (script) =>
    /export\s+(function|const)\s+describeRounds\b/.test(
        fs.readFileSync(script, "utf8"),
    );

/** What to call an item of a plan. */
const nameOf = (item) =>
    item.place !== undefined
        ? "a place for a piece"
        : `"${plainOf([item.text ?? item.order ?? path.basename(item.image ?? item.video ?? (item.drawer ? "the drawer" : "a box"))].flat()[0])}"`;

/** Whether a page shows Next at its end: by its settings, or with a script that judges. */
const offersNext = (settings, script) =>
    script ? !judgesNothing(script) : setsAnySetting(settings);

/** Makes the boxes of answers wide enough for longer words, up to what stands at their right. */
function giveAnswersRoom(items, [width], buttons) {
    return items.map((item) => {
        // On grounds of their own, answers of different widths would look untidy.
        if (item.answer === undefined || !item.text || item.fill) return item;
        const [x, y, w, h] = item.box;
        const size = item.look?.size ?? 32;
        const longest = Math.max(
            ...[item.text]
                .flat()
                .map((line) => widthOf(plainOf(line), item.look)),
        );
        const edge = Math.min(
            width - 30,
            ...[...items, ...(buttons ? [{ box: buttons }] : [])]
                .filter(
                    ({ box: [ox, oy, , oh] }) =>
                        ox >= x + w - 2 && oy < y + h && oy + oh > y,
                )
                .map(({ box }) => box[0] - 12),
        );
        const wished = longest * size * kLonger + 80;
        return {
            ...item,
            box: [x, y, Math.max(w, Math.min(wished, edge - x)), h],
        };
    });
}

/**
 * The options of a drawer. Pictures that fill their box need no card of Bloom's, and make a stack as they are. Bloom puts others on cards, and
 * stacks those by itself.
 */
function drawerOptions(page, { drawer, options = {} }, files) {
    const pictures = page.items.filter((i) => i.in === drawer && i.image);
    const areCards =
        options.cards === undefined &&
        pictures.length > 0 &&
        pictures.length === page.items.filter((i) => i.in === drawer).length &&
        pictures.every(
            (i) => i.fill || isOpaque(files.find(i.image), findGm()),
        );
    return areCards ? { cards: false, ends: "stack", ...options } : options;
}

/** The box of a start button of the plan: in the middle of the original's, and as large as a finger and longer words need. */
function startBox({ box: [x, y, w, h], text, look }, [width, height]) {
    const size = look?.size ?? 32;
    const wide = text
        ? Math.max(
              ...[text].flat().map((line) => widthOf(plainOf(line), look)),
          ) *
              size *
              kLonger +
          60
        : 100;
    const high = text
        ? Math.max(88, size * 1.4 * [text].flat().length + 34)
        : wide;
    const within = (middle, long, most) =>
        Math.max(8, Math.min(middle - long / 2, most - 8 - long));
    return [
        within(x + w / 2, wide, width),
        within(y + h / 2, high, height),
        wide,
        high,
    ];
}

/** Whether a start button pulses by itself. On a page that asks a question there is more to do, and only one thing may ask for attention. */
const pulses = (page, item) =>
    isStart(item) &&
    ["page", "script"].includes(page.kind) &&
    !page.items.some((other) => other !== item && other.attention) &&
    page.items.find(isStart) === item;

/** What is behind the buttons of a page, the colors of its scene, and those of what the reader moves or chooses. */
function lookOf(page, boxes, { screen, files }) {
    const ground = page.colors?.box ?? "#ffffff";
    const scene = drawScene(page, screen, {
        gm: findGm(),
        find: (file) => files.find(file),
        ground,
    });
    const plain = [{ rgb: rgbOf(ground), lab: toLab(rgbOf(ground)), share: 1 }];
    const area = boxes.reduce((sum, [, , w, h]) => sum + w * h, 0);
    return {
        scene: scene ? colorsIn(scene) : plain,
        behind: scene
            ? boxes.flatMap((box) =>
                  colorsIn(scene, box).map((c) => ({
                      ...c,
                      share: (c.share * box[2] * box[3]) / area,
                  })),
              )
            : plain,
        pieces: page.items
            .filter((i) => i.piece || i.answer !== undefined || i.order)
            .map((i) => i.fill),
    };
}

/** What a page of this size has room for, in Bloom's pixels. */
function pageSize(sizeClass) {
    const mm = pageMillimeters(sizeClass);
    if (!mm)
        throw new ToolError(
            `This tool does not know the page size ${sizeClass}.`,
        );
    return { width: (mm.width / 25.4) * 96, height: (mm.height / 25.4) * 96 };
}

const readIfThere = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";

/**
 * Builds the pages of a plan after the page `after`, or in place of those that an earlier build made from it. Returns
 * { ids, files, notes }. It changes the plan: each page gets the id that it has in the book.
 */
export function buildPages(folder, plan, { planFolder, after, write }) {
    const browser = findBrowserFolder();
    const file = bookFile(folder);
    let html = fs.readFileSync(file, "utf8");
    let document = parseBook(html, true);
    const isPage = (n) => has(n, "bloom-page");
    const pagesOf = () => all(document, isPage);
    const anchor = pagesOf().find((p) => attr(p, "id") === after);
    if (!anchor || isMatterPage(anchor))
        throw new ToolError(
            `There is no page ${after} to put the new ones after.`,
        );
    const sizeClass =
        classes(anchor).find((c) => kSizeClass.test(c)) ?? "A5Portrait";
    const ofBook = all(
        document,
        (n) => attr(n, "data-book") === "contentLanguage1",
    ).map((n) => rawText(n).trim())[0];
    const ofCollection = readCollection(path.dirname(folder))?.languages?.[0]
        ?.tag;
    const lang = plan.lang ?? ofCollection ?? ofBook;
    if (!lang)
        throw new ToolError(
            "The language of this book is not known. Say it with --lang.",
        );
    const isOtherLanguage = Boolean(ofCollection) && lang !== ofCollection;

    const files = new BookFiles(folder, planFolder, write);
    const styles = new Styles(
        all(document, isUserStyles).map(rawText).join("\n"),
        lang,
    );
    const notes = [];
    const templates = readTemplatePages(browser).filter(
        (t) => t.template === "Games",
    );
    const isThere = new Set(pagesOf().map((p) => attr(p, "id")));
    const names = new Set();
    for (const page of plan.pages) {
        if (!kPages[page.kind])
            throw new ToolError(
                `"${page.kind}" is not a kind of page. There are: ${Object.keys(kPages).join(", ")}.`,
            );
        if (names.has(page.name))
            throw new ToolError(
                `Two pages of the plan are called "${page.name}".`,
            );
        names.add(page.name);
        if (!isThere.has(page.id)) page.id = crypto.randomUUID();
    }
    const idOf = (name) => {
        const page = plan.pages.find((p) => p.name === name);
        if (!page)
            throw new ToolError(`No page of the plan is called "${name}".`);
        return page.id;
    };
    const toCopy = new Map();
    const themeFile = path.join(folder, "customBookStyles2.css");
    const themeCss = readIfThere(themeFile);
    // For a language that others translate from, longer words get room, and what cannot be translated is told.
    const isSource = isTranslatedFrom(lang);
    const screen = plan.from ?? [1280, 720];
    const troubles = [];
    const size = pageSize(sizeClass);
    const looks = new Map();
    const layouts = plan.pages.map((planned) => {
        const page = { ...planned };
        if (plan.lettersInOrder && spellsWord(page))
            Object.assign(page, lettersInOrder(page));
        if (page.results) {
            if (plan.plainResults) page.results = withoutBoard(page.results);
        }
        if (isSource)
            page.items = giveAnswersRoom(page.items, screen, page.buttons);
        const longer = isSource ? kLonger : 1;
        const hasButtons = !judgesNothing(scriptOf(page, files));
        const { results, places, covers, rows } = hasButtons
            ? placeButtons(page, { screen, size, longer })
            : { places: {}, covers: [], rows: [] };
        page.results = results;
        page.places = places;
        if (covers.length)
            notes.push(
                `"${page.name}": Bloom's buttons cover a part of ${covers.map(nameOf).join(", ")}. Move the buttons (\`buttons\` in the plan) or that`,
            );
        if (isSource) {
            for (const trouble of findTroubles(page))
                troubles.push([page.name, trouble]);
        }
        const buttons = [
            ...rows,
            ...page.items.filter(isStart).map((i) => startBox(i, screen)),
        ];
        if (page.background) planned.colors ??= {};
        if (planned.colors && buttons.length)
            looks.set(planned, lookOf(page, buttons, { screen, files }));
        return { planned, page };
    });
    const { added, known } = plan.theme
        ? { added: new Map(), known: readThemeRules(themeCss) }
        : chooseThemes(plan, themeCss, path.basename(folder), looks);
    let previous = after;
    for (const { planned, page } of layouts) {
        page.theme = planned.theme;
        const same = templates.filter((t) => t.name === kPages[page.kind]);
        const source = forOrientation(same, sizeClass);
        const made = makePage(source, sizeClass);
        const drawn = drawPage(plan, page, {
            id: page.id,
            template: source.folder,
            idOf,
            size,
            lang,
            isOtherLanguage,
            files,
            styles,
            notes,
            theme: known.get(page.theme ?? plan.theme) ?? {},
        });
        const own = parseBook(made.html, true);
        const root = all(own, isPage)[0];
        const canvasNode = all(own, (n) => has(n, "bloom-canvas"))[0];
        const canvas = canvasNode.sourceCodeLocation;
        // Without results in the plan, Bloom's own smiling and sad face, where the least stands.
        const faces =
            page.results || page.kind === "page"
                ? []
                : all(canvasNode, (n) => has(n, "bloom-gif")).map((n) => {
                      const { startOffset, endOffset } = n.sourceCodeLocation;
                      return made.html
                          .slice(startOffset, endOffset)
                          .replace(
                              /style="[^"]*"/,
                              `style="left: 16px; top: ${round(size.height - 106)}px; width: 100px; height: 100px;"`,
                          );
                  });
        // On some of Bloom's pages the buttons are in the canvas.
        const buttons = all(canvasNode, (n) => n.tagName === "button").map(
            (n) =>
                made.html.slice(
                    n.sourceCodeLocation.startOffset,
                    n.sourceCodeLocation.endOffset,
                ),
        );
        const drawnHtml = applyEdits(made.html, [
            attrEdit(root, "id", page.id),
            attrEdit(
                root,
                "class",
                [
                    ...classes(root).filter(
                        (c) =>
                            ![
                                "draggables-need-shuffling",
                                "targets-semi-transparent",
                            ].includes(c) && !c.startsWith("game-theme-"),
                    ),
                    `game-theme-${page.theme ?? plan.theme ?? "blue-on-white"}`,
                ].join(" "),
            ),
            ...Object.entries(drawn.marks)
                .filter(
                    ([name, value]) =>
                        value !== undefined || attr(root, name) !== undefined,
                )
                .map(([name, value]) => attrEdit(root, name, value)),
            {
                start: canvas.startTag.endOffset,
                end: canvas.endTag.startOffset,
                text: `\n${[drawn.canvas, ...faces, ...buttons].join("\n")}\n`,
            },
        ]);
        const pageHtml = moveButtons(
            drawnHtml,
            page.places,
            size,
            page.settings?.offerShowAnswer !== false,
        );
        const old = pagesOf().find(
            (p) => attr(p, "id") === page.id,
        )?.sourceCodeLocation;
        if (old)
            html =
                html.slice(0, old.startOffset) +
                pageHtml +
                html.slice(old.endOffset);
        else {
            const at = pagesOf().find((p) => attr(p, "id") === previous)
                .sourceCodeLocation.endOffset;
            html = `${html.slice(0, at)}\n${pageHtml}${html.slice(at)}`;
        }
        previous = page.id;
        document = parseBook(html, true);
        const { edits, sheets } = headEdits(source, document, html);
        html = applyEdits(html, edits);
        document = parseBook(html, true);
        for (const f of filesFor(source, sheets, folder, browser))
            toCopy.set(f.to, f);
    }
    // Bloom would show the new pages without a number until it brings the book up to date.
    const pagesNow = pagesOf();
    const at = pagesNow.findIndex((p) => attr(p, "id") === after);
    const numbers = {};
    let number = attr(pagesNow[at], "data-page-number");
    if (/^[0-9]+$/.test(number)) {
        const numbered = pagesNow
            .slice(at + 1)
            .filter((p) => has(p, "numberedPage"));
        html = applyEdits(
            html,
            numbered.map((p) => {
                numbers[attr(p, "id")] = ++number;
                return attrEdit(p, "data-page-number", String(number));
            }),
        );
    }
    html = addRules(html, styles.added);
    if (
        plan.pages.some((p) => p.theme) &&
        /"cssThemeName"\s*:\s*"legacy/.test(
            readIfThere(path.join(folder, "appearance.json")),
        )
    )
        notes.push(
            "The book has Bloom's old look (legacy-5-6), which cannot show the colors of the new color theme. Ask the person whether the book may get the new look (skill book-theme-and-colors)",
        );
    if (write && added.size)
        fs.writeFileSync(
            themeFile,
            `${[themeCss.trimEnd(), ...[...added].map(([name, theme]) => writeThemeRule(name, theme))].filter(Boolean).join("\n\n")}\n`,
        );
    if (write) {
        copyFiles(folder, toCopy.values());
        fs.writeFileSync(file, html);
    }
    return {
        ids: plan.pages.map((p) => p.id),
        files: files.copied.length,
        notes: [...notes, ...files.notes],
        troubles,
        lang,
        numbers,
    };
}
