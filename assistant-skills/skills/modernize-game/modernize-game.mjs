#!/usr/bin/env node
// Turns the older game pages of a book into the kind that Bloom makes now, whose words, pictures and answers can be moved.
// It changes nothing without --write. It needs Node 20 or later, and Microsoft Edge or Google Chrome.

import { execFileSync } from "node:child_process";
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
    kids,
    parseBook,
    rawText,
} from "../../tools/lib/books.mjs";
import {
    hintOnQuotes,
    listOption,
    plural,
    runTool,
    ToolError,
} from "../../tools/lib/command.mjs";
import { isUserStyles } from "../../tools/lib/styles.mjs";
import {
    filesFor,
    findBrowserFolder,
    headEdits,
    orientationOf,
    readTemplatePages,
} from "../../tools/pages/add-page.mjs";

const kScript = "tap-to-answer.js";
const kGap = 10;
const kUsage = `Turns older game pages into the kind that Bloom makes now, on which everything can be moved, resized and added to.
It handles Comprehension Quiz, Choose Word from Image and Choose Image from Word. A dry run unless you say --write.

  node modernize-game.mjs <book> --list                       which pages of the book are of the older kind
  node modernize-game.mjs <book> --pages <list> --write       convert these

  --pages <list>    numbers printed on the pages, or page ids, such as 10,11. "all" is every one of the older kind
  --answers <n>     room for this many answers: adds empty ones, for the person to fill in
  --check-button    the reader chooses, and then taps Check. Without this, a tap says at once whether it is right, as before
  --write           change the book

It keeps the words of every language, recordings, pictures with crop and credit, right answers, text styles, theme, sounds,
the place in the book and the page's id. Things stay where they were. A page that it cannot convert faithfully it leaves alone,
and says why. Running it again does no harm. Exit code: 0 done, 3 some page was left alone, 1 could not work.`;

const kKinds = {
    "simple-checkbox-quiz": {
        name: "Comprehension Quiz",
        template: "Multiple Choice with Text",
    },
    "simple-dom-choice": {
        word: {
            name: "Choose Word from Image",
            template: "Choose Word from Image",
        },
        picture: {
            name: "Choose Image from Word",
            template: "Choose Image from Word",
        },
    },
};

const only = (node, name) => all(node, (n) => has(n, name))[0];
const isGroup = (n) => has(n, "bloom-translationGroup");
const hasWords = (group) =>
    kids(group).some((box) => attr(box, "lang") !== "z" && rawText(box).trim());
const isOwnPicture = (img) =>
    img && !/^placeHolder\.png/i.test(attr(img, "src") ?? "");

/** What an older game page consists of: { kind, header, question, picture, description, choices }, or { problem }. */
export function readOldGame(page) {
    const activity = attr(page, "data-activity");
    const kinds = kKinds[activity];
    if (!kinds) return undefined;
    const problem = (text) => ({ problem: text });
    const isQuiz = activity === "simple-checkbox-quiz";
    if (!isQuiz && !only(page, "choices"))
        return problem("its answers are not where Bloom puts them");
    const isWord = !!only(page, "imageThenChoices");
    const kind = isQuiz ? kinds : isWord ? kinds.word : kinds.picture;

    const choices = all(page, (n) =>
        has(n, isQuiz ? "checkbox-and-textbox-choice" : "player-button"),
    ).map((node, place) => ({
        place,
        isRight: isQuiz
            ? has(node, "correct-answer")
            : attr(node, "data-activityrole") === "correct-answer",
        words: all(node, isGroup).find(
            (g) => !has(g, "bloom-imageDescription"),
        ),
        canvas: only(node, "bloom-canvas"),
        img: all(node, (n) => n.tagName === "img")[0],
    }));
    const inChoices = new Set(
        all(page, (n) =>
            has(n, isQuiz ? "checkbox-and-textbox-choice" : "player-button"),
        ).flatMap((n) => all(n, () => true)),
    );
    const outside = all(page, (n) => !inChoices.has(n));
    const groups = outside.filter(
        (n) => isGroup(n) && !has(n, "bloom-imageDescription"),
    );
    const canvases = outside.filter((n) => has(n, "bloom-canvas"));
    const [header, question] = groups;
    const expected = isWord
        ? { groups: 1, canvases: 1 }
        : { groups: 2, canvases: 0 };
    if (
        groups.length !== expected.groups ||
        outside.filter((n) => n.tagName === "video" || n.tagName === "iframe")
            .length
    )
        return problem("it has more or less on it than Bloom puts there");
    const pictures = [
        ...canvases,
        ...choices.map((c) => c.canvas).filter(Boolean),
    ];
    if (
        canvases.length !== expected.canvases ||
        all(page, (n) => n.tagName === "img").length !== pictures.length ||
        choices.some((c) => (isQuiz || isWord ? !c.words : !c.canvas))
    )
        return problem(
            "its pictures are not in the form of this Bloom. Have Bloom finish the book first (tools/bloom/bloom.mjs finish)",
        );
    if (
        pictures.some(
            (c) =>
                kids(c).filter((n) => has(n, "bloom-canvas-element")).length >
                1,
        )
    )
        return problem(
            "something lies over one of its pictures, such as a speech bubble",
        );
    if (
        choices.some((c) =>
            all(c.canvas ?? {}, (n) => has(n, "bloom-imageDescription")).some(
                hasWords,
            ),
        )
    )
        return problem(
            "an answer has a picture description, and the newer pages have no place for that",
        );
    const isFilled = (c) =>
        c.canvas ? isOwnPicture(c.img) : hasWords(c.words);
    const filled = choices.filter(isFilled);
    if (!filled.length) return problem("it has no answers yet");
    if (!filled.some((c) => c.isRight))
        return problem("none of its answers is marked as right");
    const canvas = canvases[0];
    return {
        kind,
        isQuiz,
        isWord,
        header,
        question,
        canvas,
        description: canvas && only(canvas, "bloom-imageDescription"),
        choices: filled,
    };
}

/**
 * A text group as it goes on the canvas. A style that is only on the group goes to its boxes, because the colors of a game
 * are for boxes.
 */
function textOf(html, group) {
    const { startOffset, endOffset } = group.sourceCodeLocation;
    const isStyle = (c) => c.endsWith("-style");
    const styles = classes(group).filter(isStyle);
    const edits = !styles.length
        ? []
        : [
              attrEdit(
                  group,
                  "class",
                  classes(group)
                      .filter((c) => !isStyle(c))
                      .join(" "),
              ),
              ...kids(group)
                  .filter((box) => !classes(box).some(isStyle))
                  .map((box) =>
                      attrEdit(
                          box,
                          "class",
                          [...classes(box), ...styles].join(" "),
                      ),
                  ),
          ];
    return applyEdits(
        html.slice(startOffset, endOffset),
        edits.map((e) => ({
            ...e,
            start: e.start - startOffset,
            end: e.end - startOffset,
        })),
    );
}

const round = (n) => Math.round(n * 10) / 10;
const sourceOf = (html, node) =>
    html.slice(
        node.sourceCodeLocation.startOffset,
        node.sourceCodeLocation.endOffset,
    );
/** The picture of an old canvas, with its crop and its credit. */
const pictureOf = (html, canvas) =>
    sourceOf(html, only(canvas, "bloom-imageContainer"));

/** Where the question and the answers of a quiz go, so that they fit in every language: { places, isTight }. */
function stackQuiz(places) {
    const { question, choices, height } = places;
    const boxes = [question, ...choices];
    const stack = (tall) => {
        let bottom = question.top;
        return boxes.map((box, i) => {
            const before = boxes[i - 1];
            const gap = before
                ? Math.max(4, box.top - before.top - before.height)
                : 0;
            const top = bottom + gap;
            const own = box[tall];
            bottom = top + own;
            return { ...box, top, height: own };
        });
    };
    const roomy = stack("tallest");
    const last = roomy.at(-1);
    return last.top + last.height <= height - kGap
        ? { places: roomy, isTight: false }
        : {
              places: stack("height"),
              isTight: boxes.some((b) => b.tallest > b.height + 1),
          };
}

/** The new page: { html, notes }. `source` is the page of Bloom's template. */
function makePage(
    html,
    page,
    game,
    source,
    places,
    { check, answers, script },
) {
    const notes = [];
    let level = 1;
    const element = ({ left, top, width, height } = {}, names, inner) =>
        `<div class="bloom-canvas-element${names ? ` ${names}` : ""}"${
            width === undefined
                ? ""
                : ` style="left: ${round(left)}px; top: ${round(top)}px; width: ${round(width)}px; height: ${round(height)}px;"`
        } data-bubble="{\`version\`:\`1.0\`,\`style\`:\`none\`,\`tails\`:[],\`level\`:${++level},\`backgroundColors\`:[\`transparent\`],\`shadowOffset\`:0}">${inner}</div>`;

    let { question } = places;
    let spots = places.choices;
    if (game.isQuiz) {
        // Only the answers that count take up room.
        const used = {
            ...places,
            choices: game.choices.map((c) => places.choices[c.place]),
        };
        const stacked = stackQuiz(used);
        [question, ...spots] = stacked.places;
        if (stacked.isTight)
            notes.push(
                "In another language of this page the text is longer, and may not fit. Look at it in that language.",
            );
    } else {
        spots = game.choices.map((c) => places.choices[c.place]);
        // The edge of the card goes around the picture, not over it.
        if (!game.isWord)
            spots = spots.map((s) => ({
                left: s.left - 1,
                top: s.top - 1,
                width: s.width + 2,
                height: s.height + 2,
            }));
    }
    const choices = game.choices.map((c, i) => ({
        spot: spots[i],
        isRight: c.isRight,
        inner: c.canvas ? pictureOf(html, c.canvas) : textOf(html, c.words),
    }));
    // More answers go below the last, or on top of it a little lower when there is no more room.
    const step =
        spots.length > 1
            ? spots.at(-1).top - spots.at(-2).top || spots.at(-1).height + kGap
            : spots[0].height + kGap;
    while (choices.length < (answers ?? 0)) {
        const { spot } = choices.at(-1);
        const top = Math.min(
            spot.top + step,
            places.height - spot.height - kGap,
        );
        if (top < spot.top + spot.height)
            notes.push(
                "There was no room for another answer, so it lies over the one before it. Move the answers apart.",
            );
        const box = (style) =>
            `<div class="bloom-translationGroup" data-default-languages="${attr(game.choices[0].words, "data-default-languages") ?? "auto"}"><div class="bloom-editable ${style}" lang="z" contenteditable="true"><p></p></div></div>`;
        choices.push({
            spot: { ...spot, top },
            isRight: false,
            inner: game.choices[0].canvas
                ? '<div class="bloom-imageContainer"><img src="placeHolder.png" alt=""></div>'
                : box(styleOf(game.choices[0].words)),
        });
    }

    const parts = [
        `<div class="bloom-canvas-element bloom-backgroundImage" style="left: 0px; top: 0px; width: ${round(places.width)}px; height: ${round(places.height)}px;" data-bubble="{\`version\`:\`1.0\`,\`style\`:\`none\`,\`tails\`:[],\`level\`:1,\`backgroundColors\`:[\`transparent\`],\`shadowOffset\`:0}"><div class="bloom-imageContainer"><img src="placeHolder.png" alt=""></div></div>`,
        element(undefined, "bloom-passive-element", textOf(html, game.header)),
        game.isWord
            ? element(places.picture, "", pictureOf(html, game.canvas))
            : element(question, "", textOf(html, game.question)),
        ...choices.map((c) =>
            element(
                c.spot,
                `game-choice bloom-noAutoHeight${c.isRight ? " game-choice-correct" : ""}`,
                c.inner,
            ),
        ),
    ];
    if (check) parts.push(...feedback(source, places, choices, element));
    if (game.description) parts.push(sourceOf(html, game.description));

    const canvas = only(source.page, "bloom-canvas");
    const own = source.html.slice(
        source.page.sourceCodeLocation.startTag.endOffset,
        source.page.sourceCodeLocation.endOffset,
    );
    const start = source.page.sourceCodeLocation.startTag.endOffset;
    const { startTag, endTag } = canvas.sourceCodeLocation;
    const canvasTag = `<div class="bloom-canvas bloom-has-canvas-element"${game.canvas && attr(game.canvas, "aria-hidden") ? ' aria-hidden="true"' : ""}>`;
    const body = applyEdits(own, [
        {
            start: startTag.startOffset - start,
            end: endTag.startOffset - start,
            text: `${canvasTag}\n${parts.join("\n")}\n`,
        },
    ]);

    // The page keeps its id, number, side, size, colors, sounds and all other marks that it has.
    const rights = choices.filter((c) => c.isRight).length;
    const settings = {
        ...JSON.parse(attr(page, "data-game-settings") ?? "{}"),
        ...(check ? {} : { showCheckButton: false, showResultScreens: false }),
        ...(game.isQuiz ? {} : { shuffleOptions: true }),
    };
    const names = classes(page).filter(
        (c) => c !== "simple-comprehension-quiz",
    );
    for (const name of ["customPage", "no-margin-page"])
        if (!names.includes(name)) names.push(name);
    if (!names.some((c) => c.startsWith("game-theme-")))
        names.push("game-theme-blue-on-white");
    const tag = page.sourceCodeLocation.startTag;
    const marks = {
        class: names.join(" "),
        "data-activity": "multiple-choice",
        "data-pagelineage": attr(source.page, "id"),
        "data-reader-version": undefined,
        "data-choice-mode": rights > 1 ? "multiple" : "single",
        "data-show-choice-markers": game.isQuiz ? undefined : "false",
        "data-tool-id": "game",
        "data-feature": "game",
        "data-game-settings": Object.keys(settings).length
            ? JSON.stringify(settings)
            : undefined,
        "data-game-script": check ? undefined : script,
        "data-game-script-uses": check
            ? undefined
            : game.isQuiz
              ? "theme"
              : "theme shuffleOptions",
    };
    const startTagText = applyEdits(
        html.slice(tag.startOffset, tag.endOffset),
        Object.entries(marks)
            .filter(([name, value]) => value !== undefined || attr(page, name))
            .map(([name, value]) => attrEdit(page, name, value))
            .map((e) => ({
                ...e,
                start: e.start - tag.startOffset,
                end: e.end - tag.startOffset,
            })),
    );
    return { html: startTagText + body, notes };
}

const styleOf = (group) =>
    [group, ...kids(group)]
        .flatMap(classes)
        .find((c) => c.endsWith("-style")) ?? "normal-style";

/** The smiling and the sad face of the template, beside the buttons, where they cover nothing. */
function feedback(source, places, choices, element) {
    const { spot } = choices.at(-1);
    const free = places.height - spot.top - spot.height - 2 * kGap;
    const size = Math.max(80, Math.min(170, free));
    return all(source.page, (n) => has(n, "bloom-gif")).map((gif) =>
        element(
            {
                left: 24,
                top: places.height - size - kGap,
                width: size,
                height: size,
            },
            classes(gif)
                .filter((c) => c !== "bloom-canvas-element")
                .join(" "),
            sourceOf(source.html, only(gif, "bloom-imageContainer")),
        ),
    );
}

/**
 * Writes down in these styles what the words had from the old page itself: the color of the theme, and in a quiz the start of
 * the line. On a canvas they would be black and in the middle. What a style says already stays.
 */
function styleEdits(document, html, styles, isQuiz) {
    const kLooks = {
        color: "color: var(--game-text-color) !important;",
        ...(isQuiz && { "text-align": "text-align: start !important;" }),
    };
    const block = all(document, isUserStyles)[0].sourceCodeLocation;
    const css = html.slice(block.startTag.endOffset, block.endTag.startOffset);
    const at = (n) => block.startTag.endOffset + n;
    const missing = [];
    const edits = [];
    for (const style of styles) {
        const rule = new RegExp(`(^|[}\\s/])\\.${style}\\s*\\{([^}]*)\\}`).exec(
            css,
        );
        const lacking = Object.entries(kLooks)
            .filter(
                ([name]) =>
                    !new RegExp(`(^|[;\\s])${name}\\s*:`).test(rule?.[2] ?? ""),
            )
            .map(([, text]) => text)
            .join(" ");
        if (!rule) missing.push(`.${style} { ${lacking} }\n`);
        else if (lacking) {
            const end = at(rule.index + rule[0].length - 1);
            const isOpen = rule[2].trim() && !/;\s*$/.test(rule[2]);
            edits.push({
                start: end,
                end,
                text: `${isOpen ? ";" : ""} ${lacking} `,
            });
        }
    }
    if (missing.length) {
        const mark = css.search(/\/\*\]\]>\s*\*\//);
        const end = mark < 0 ? block.endTag.startOffset : at(mark);
        edits.push({ start: end, end, text: missing.join("") });
    }
    return edits;
}

/** The name under which our script goes into the book: another when the book has something else of that name. */
function scriptName(folder) {
    const own = fs.readFileSync(new URL(kScript, import.meta.url));
    for (let i = 1; ; i++) {
        const name = i === 1 ? kScript : kScript.replace(".js", `-${i}.js`);
        const file = path.join(folder, name);
        if (!fs.existsSync(file)) return { name, isNew: true };
        if (fs.readFileSync(file).equals(own)) return { name, isNew: false };
    }
}

const numberOf = (page) => attr(page, "data-page-number") || attr(page, "id");

/** Converts the pages, or plans it: { converted, refused, others, written }. */
export function modernize(folder, { pages: wanted, check, answers, write }) {
    const browser = findBrowserFolder();
    const file = bookFile(folder);
    let html = fs.readFileSync(file, "utf8");
    let document = parseBook(html, true);
    const isPage = (n) => has(n, "bloom-page");
    const old = all(
        document,
        (n) => isPage(n) && attr(n, "data-activity") in kKinds,
    );
    const describe = (page) => {
        const game = readOldGame(page);
        return {
            id: attr(page, "id"),
            page: numberOf(page),
            kind: game.kind?.name,
            problem: game.problem,
        };
    };
    const isNamed = (page) =>
        wanted === "all" ||
        wanted?.some(
            (w) =>
                w === attr(page, "id") || w === attr(page, "data-page-number"),
        );
    if (Array.isArray(wanted)) {
        const pages = all(document, isPage);
        const missing = wanted.filter(
            (w) =>
                !pages.some(
                    (p) =>
                        w === attr(p, "id") ||
                        w === attr(p, "data-page-number"),
                ),
        );
        if (missing.length)
            throw new ToolError(`There is no page ${missing.join(", ")}.`);
    }
    const named = old.filter(isNamed).map(describe);
    const result = {
        converted: named.filter((p) => !p.problem),
        refused: named.filter((p) => p.problem),
        others: old.filter((p) => !isNamed(p)).map(describe),
        files: [],
        written: !!write,
    };
    if (!result.converted.length) return result;

    const measured = JSON.parse(
        execFileSync(
            process.execPath,
            [
                fileURLToPath(
                    new URL(
                        "../../tools/pictures/old-game-places.mjs",
                        import.meta.url,
                    ),
                ),
                folder,
                "--pages",
                result.converted.map((p) => p.id).join(","),
            ],
            {
                encoding: "utf8",
                windowsHide: true,
                maxBuffer: 1 << 26,
                stdio: ["ignore", "pipe", "inherit"],
            },
        ),
    );
    const script = scriptName(folder);
    const templates = readTemplatePages(browser);
    const toCopy = new Map();
    for (const done of [...result.converted]) {
        const find = () =>
            all(document, (n) => isPage(n) && attr(n, "id") === done.id)[0];
        const page = find();
        const game = readOldGame(page);
        const places = measured.find((m) => m.id === done.id);
        const spots = [
            game.isWord ? places.picture : places.question,
            ...game.choices.map((c) => places.choices[c.place]),
        ];
        if (spots.some((s) => !(s?.width > 5 && s?.height > 5))) {
            result.converted.splice(result.converted.indexOf(done), 1);
            result.refused.push({
                ...done,
                problem:
                    "the places of its answers cannot be measured. A stylesheet such as Activity.css may be missing",
            });
            continue;
        }
        const sizeClass =
            classes(page).find((c) => /^\w+(Portrait|Landscape)$/.test(c)) ??
            "A5Portrait";
        const same = templates.filter(
            (t) => t.template === "Games" && t.name === game.kind.template,
        );
        const source =
            same.find(
                (t) =>
                    attr(t.page, "data-initial-page-orientation") ===
                    orientationOf(sizeClass),
            ) ?? same[0];
        if (!source)
            throw new ToolError(
                `This Bloom has no page "${game.kind.template}".`,
            );
        const made = makePage(html, page, game, source, places, {
            check,
            answers,
            script: script.name,
        });
        done.notes = made.notes;
        done.answers = Math.max(game.choices.length, answers ?? 0);
        const { startOffset, endOffset } = page.sourceCodeLocation;
        html = html.slice(0, startOffset) + made.html + html.slice(endOffset);
        document = parseBook(html, true);
        const { edits, sheets } = headEdits(source, document, html);
        html = applyEdits(html, edits);
        document = parseBook(html, true);
        // The words of a card take the color of the card (see Games2027.less).
        const texts = [
            game.isWord ? undefined : game.question,
            ...(game.isQuiz ? game.choices.map((c) => c.words) : []),
        ].filter(Boolean);
        const styles = new Set(
            texts
                .flatMap((g) => [g, ...kids(g)])
                .flatMap(classes)
                .filter((c) => c.endsWith("-style")),
        );
        html = applyEdits(
            html,
            styleEdits(document, html, styles, game.isQuiz),
        );
        document = parseBook(html, true);
        for (const f of filesFor(source, sheets, folder, browser))
            toCopy.set(f.to, f.from);
    }
    if (!check && script.isNew && result.converted.length)
        toCopy.set(
            script.name,
            fileURLToPath(new URL(kScript, import.meta.url)),
        );
    result.files = [...toCopy.keys()];
    if (write && result.converted.length) {
        for (const [to, from] of toCopy) {
            fs.mkdirSync(path.dirname(path.join(folder, to)), {
                recursive: true,
            });
            fs.copyFileSync(from, path.join(folder, to));
        }
        fs.writeFileSync(file, html);
    }
    return result;
}

function main([given, ...others], options) {
    if (others.length) throw new ToolError(`Name one book.\n\n${kUsage}`);
    if (!fs.existsSync(given))
        throw new ToolError(
            `There is nothing at ${given}.${hintOnQuotes(given)}`,
        );
    const pages = listOption(options, "pages");
    if (!pages && !options.list)
        throw new ToolError(
            `Say which pages, with --pages. --list shows what there is.\n\n${kUsage}`,
        );
    const answers =
        options.answers === undefined ? undefined : Number(options.answers);
    if (
        answers !== undefined &&
        !(Number.isInteger(answers) && answers >= 2 && answers <= 12)
    )
        throw new ToolError(
            `--answers needs a number from 2 to 12, not "${options.answers}"`,
        );
    const result = modernize(path.resolve(given), {
        pages: options.list ? [] : pages[0] === "all" ? "all" : pages,
        check: options["check-button"],
        answers,
        write: options.write && !options.list,
    });
    const { converted, refused, others: rest, files, written } = result;
    if (options.json) console.log(JSON.stringify(result, null, 1));
    else if (options.list) {
        for (const p of rest)
            console.log(
                `page ${p.page}: ${p.problem ? `cannot be converted: ${p.problem}` : p.kind}`,
            );
        console.log(`${plural(rest.length, "older game page")} in this book`);
    } else {
        for (const p of converted) {
            console.log(
                `page ${p.page}: ${written ? "converted" : "would convert"} ${p.kind}, ${plural(p.answers, "answer")}. ${options["check-button"] ? "The reader chooses and then taps Check." : "A tap says at once whether it is right, as before."}`,
            );
            for (const note of p.notes) console.log(`   ${note}`);
        }
        for (const p of refused)
            console.log(`page ${p.page}: LEFT ALONE, because ${p.problem}.`);
        if (!converted.length && !refused.length)
            console.log(
                "None of these pages is of the older kind. Nothing to do.",
            );
        if (files.length) console.log(`files: ${files.join(", ")}`);
        console.log(
            rest.length
                ? `This book has ${plural(rest.length, "other older game page")}: ${rest.map((p) => p.page).join(", ")}`
                : "This book has no other older game pages.",
        );
        if (converted.length && !written)
            console.log("Nothing was written. Add --write to do it.");
    }
    return refused.length ? 3 : 0;
}

await runTool(
    import.meta.url,
    kUsage,
    {
        list: { type: "boolean" },
        pages: { type: "string" },
        answers: { type: "string" },
        "check-button": { type: "boolean" },
        write: { type: "boolean" },
    },
    main,
    [],
);
