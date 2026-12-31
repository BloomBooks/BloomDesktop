#!/usr/bin/env node
// Turns a game from another program (a widget) into pages of Bloom's own games, after the page that has it. The page with
// the game, and its folder, stay as they are. It needs Node 20 or later, and Microsoft Edge or Google Chrome.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    all,
    attr,
    bookFile,
    has,
    isMatterPage,
    parseBook,
    readText,
} from "../../tools/lib/books.mjs";
import {
    checkOutputPlace,
    hintOnQuotes,
    listOption,
    plural,
    runTool,
    ToolError,
} from "../../tools/lib/command.mjs";
import { buildPages } from "./build-pages.mjs";
import { findSameRules, groupBy, tellDifferences } from "./read-rules.mjs";
import {
    describeSlide,
    dialogRequestsFor,
    hasOwnRules,
    isTapGame,
    isWorthAPage,
    planSlide,
    readSlides,
    requestsFor,
    wordsOfSlide,
} from "./read-presenter.mjs";

const kUsage = `Turns a game from another program into pages of Bloom's own games. The old page and its folder stay as they are.

  node convert-widget.mjs <book> --list                                  the pages with a game from another program, what each is, and what can become of it
  node convert-widget.mjs <book> --page <number or id> --work <folder>   makes plan.json there and says what would be built
      ... --write                                                        and builds the pages after that page
  node convert-widget.mjs <book> --page <number or id> --plan <plan.json> --write     builds from a plan that you wrote or changed

Building again from the same plan or work folder puts the pages in the place of those built before. Several pages: --page 12,13,14.

  --lang <tag>          the language of the words, if it is not the first language of the book's collection
  --cards               pictures on a ground with a line of their own become Bloom's cards, whose edge is thicker
  --letters-in-order    where readers spell a word with letter tiles, they put its letters in order instead
  --plain-results       a message on a picture of a board stands in a plain box instead

In a language that others translate from, a line with ~ says what a translator could not change by typing, and another way to make it.

It knows ActivePresenter's own kinds of question. For any other game, such as one of H5P, write a plan: see plan.md.
Exit code: 0 done, 3 something of the game is not on the new pages, 1 could not work.`;

/**
 * Programs whose files show what they are, and whether Bloom has nothing that their work could become. The words of the
 * game itself are searched too, so no sign may be a word, or a part of one, that a story could have.
 */
const kOthers = [
    [
        /\bPhET\b|phet\.colorado|\bphet-(io|core|lib|brand)|window\.phet\b/,
        "a PhET simulation",
        true,
    ],
    [
        /\bc[23]runtime|Scirra|content=["']Construct\b/i,
        "a game made with Construct",
        true,
    ],
    [
        /(?<![a-z])unity(web|loader)|createUnityInstance/i,
        "a game made with Unity",
        true,
    ],
    [/turbowarp|scratch-(vm|render)|scratch\.mit/i, "a Scratch project", true],
    [/geogebra|ggbApplet/i, "a GeoGebra sheet", true],
    [
        /story_content|articulate\.com|\bArticulate (Storyline|Rise|Studio)/i,
        "a game made with Articulate Storyline",
    ],
    [
        /\bCPM\.js|Adobe Captivate|captivate\.css/i,
        "a game made with Adobe Captivate",
    ],
    [/\biSpring/i, "a game made with iSpring"],
    [/learningapps/i, "a game from LearningApps"],
];

/**
 * Where the questions of an H5P game are, in words, or undefined if this is none. H5P is saved for the web as a folder
 * with h5p.json, or as one .html file with everything in it. `names` are the files beside `file` and in the folders there.
 */
function findH5pQuestions(file, names, html) {
    const isNamed = (end) => (name) =>
        `/${name.replaceAll("\\", "/")}`.endsWith(end);
    const content = names.find(isNamed("/content/content.json"));
    if (content && names.some(isNamed("/h5p.json")))
        return path.join(path.dirname(file), content);
    return /\bH5PIntegration\s*=/.test(html)
        ? `the JSON after "H5PIntegration =" in ${file}`
        : undefined;
}

/** What kind of game a .html file is: { kind, name, … }. */
export function recognize(file) {
    const folder = path.dirname(file);
    if (!fs.existsSync(file))
        return { kind: "missing", name: "a game whose files are missing" };
    if (fs.existsSync(path.join(folder, "rlprez.js"))) {
        try {
            const show = readSlides(folder);
            return {
                kind: "presenter",
                name: `ActivePresenter ${show.version ?? ""}`.trim(),
                show,
            };
        } catch (error) {
            return {
                kind: "other",
                name: `ActivePresenter, in a form that this tool cannot read (${error.message})`,
                files: 0,
                code: 0,
                mainFile: file,
                scripts: ["rlprez.js"],
            };
        }
    }
    const names = fs.readdirSync(folder, { recursive: true }).map(String);
    const html = readText(file);
    const signs = `${names.join("\n")}\n${html.slice(0, 200000)}`;
    const questions = findH5pQuestions(file, names, html);
    const other = questions
        ? [/H5P/, "an H5P game"]
        : kOthers.find(([sign]) => sign.test(signs));
    const sizeOf = (name) => fs.statSync(path.join(folder, name));
    const files = names.filter((n) => sizeOf(n).isFile());
    const scripts = files.filter((n) => /\.m?js$/i.test(n));
    return {
        kind: "other",
        name:
            other?.[1] ??
            "a web page made by hand, by an AI or by another program",
        isHopeless: other?.[2],
        files: files.length,
        code: html.length + scripts.reduce((sum, n) => sum + sizeOf(n).size, 0),
        mainFile: file,
        scripts,
        questions,
    };
}

/** The pages of a book that have a widget: [{ id, number, file }]. */
export function widgetPages(folder) {
    const document = parseBook(readText(bookFile(folder)));
    return all(
        document,
        (n) => has(n, "bloom-page") && !isMatterPage(n),
    ).flatMap((page) => {
        const frame = all(
            page,
            (n) =>
                n.tagName === "iframe" &&
                has(n.parentNode, "bloom-widgetContainer"),
        )[0];
        const src = frame && attr(frame, "src");
        if (!src || /^\w+:/.test(src)) return [];
        return [
            {
                id: attr(page, "id"),
                number: attr(page, "data-page-number") || "without a number",
                file: path.join(
                    folder,
                    decodeURIComponent(src.split(/[?#]/)[0]),
                ),
            },
        ];
    });
}

/** The screens of a game that the tool converts, those that need a plan of the AI, and those that ask nothing. */
function judge({ kind, show }) {
    const parts = [];
    if (kind === "presenter")
        for (const slide of show.slides) {
            let group = "none";
            if (slide.question?.type || isTapGame(slide) || isWorthAPage(slide))
                group = "auto";
            else if (slide.question || hasOwnRules(slide)) group = "own";
            parts.push({ group, name: slide.name, what: describeSlide(slide) });
        }
    return Object.fromEntries(groupBy(parts, (p) => p.group));
}

function list(folder, isJson) {
    const pages = widgetPages(folder).map((page) => {
        const known = recognize(page.file);
        return { ...page, ...known, ...judge(known) };
    });
    if (isJson) {
        console.log(
            JSON.stringify(
                pages.map(({ show, ...page }) => ({
                    ...page,
                    showsScore: show?.showsScore,
                })),
            ),
        );
        return;
    }
    if (!pages.length)
        console.log("No page of this book has a game from another program.");
    for (const page of pages) {
        const { auto = [], own = [], none = [], show, scripts } = page;
        console.log(`page ${page.number} (${page.id}): ${page.name}`);
        if (page.kind === "missing") continue;
        if (page.isHopeless)
            console.log(
                "   Bloom has nothing like it. Tell the person so, and do not start.",
            );
        else if (page.questions)
            console.log(
                `   Its questions are in ${page.questions}. Read only that, because the rest is H5P's own code, and write a plan (plan.md)`,
            );
        else if (page.kind === "other")
            console.log(
                `   ${plural(page.files, "file")}, ${Math.round(page.code / 1000)} thousand characters of code. Read ${page.mainFile}${scripts.length ? ` and ${scripts.slice(0, 5).join(", ")}` : ""}, and write a plan (plan.md)`,
            );
        if (page.kind === "other") continue;
        const count = (parts) =>
            [...groupBy(parts, (p) => p.what)]
                .map(([what, those]) => `${those.length} × ${what}`)
                .join(", ");
        console.log(`   this tool converts: ${count(auto) || "nothing"}`);
        if (own.length)
            console.log(
                `   needs a plan of yours: ${count(own)} (${own.map((s) => s.name).join(", ")})`,
            );
        if (none.length)
            console.log(
                `   ${plural(none.length, "screen")} without a question`,
            );
        const pool = show?.slides.find((s) => s.pool && s.drawn < s.poolSize);
        if (pool)
            console.log(
                `   the reader sees ${pool.drawn} of ${pool.poolSize} questions, drawn at random. New pages without a script have them all. A script with rounds can draw them too`,
            );
        if (show?.showsScore) console.log("   it shows a score");
    }
}

/** Makes the plan of an ActivePresenter widget: { plan, problems }. */
function planPresenter(show, file, work, isInOrder, withCards) {
    show.withCards = withCards;
    const requests = requestsFor(show, isInOrder);
    const problems = [];
    const pages = [];
    const ownRules = [];
    if (requests.length) {
        const wanted = path.join(work, "requests.json");
        fs.writeFileSync(
            wanted,
            JSON.stringify([...requests, ...dialogRequestsFor(show)]),
        );
        execFileSync(
            process.execPath,
            [
                fileURLToPath(
                    new URL(
                        "../../tools/pictures/play-page.mjs",
                        import.meta.url,
                    ),
                ),
                file,
                "--measure",
                wanted,
                "--out",
                work,
            ],
            { stdio: ["ignore", "ignore", "inherit"], windowsHide: true },
        );
        const measured = new Map(
            JSON.parse(readText(path.join(work, "slides.json"))).map((s) => [
                s.slide ?? s.dialog,
                s,
            ]),
        );
        show.drawings = measured;
        for (const slide of show.slides) {
            const found = measured.get(slide.id);
            if (!found) continue;
            const planned = planSlide(show, slide, found, work);
            for (const p of planned.problems) problems.push([slide.name, p]);
            if (planned.rules) {
                const file = path.join(work, `rules-${slide.id}.txt`);
                fs.writeFileSync(file, planned.rules);
                ownRules.push({ ...slide, file, rules: planned.rules });
                continue;
            }
            if (pages.some((p) => p.name === planned.page.name))
                planned.page.name += ` (${slide.id})`;
            pages.push(planned.page);
        }
    }
    for (const group of findSameRules(ownRules)) {
        const [{ id, file }] = group.slides;
        let text = `HAS NO NEW PAGE, because it has rules that this tool does not know. They are in ${file}: see active-presenter.md`;
        if (group.slides.length > 1) {
            const table = path.join(work, `same-rules-${id}.txt`);
            fs.writeFileSync(table, tellDifferences(group));
            text = `HAVE NO NEW PAGE, because they have rules that this tool does not know. These ${group.slides.length} slides PLAY BY THE SAME RULES, which are in ${file}. What differs is in ${table}: see "Slides that are rounds of one game" in active-presenter.md`;
        }
        for (const slide of group.slides) problems.push([slide.name, text]);
    }
    for (const slide of show.slides) {
        if (requests.some((r) => r.slide === slide.id)) continue;
        const words = wordsOfSlide(slide);
        problems.push([
            slide.name,
            `${slide.question ? "HAS NO NEW PAGE, because this tool does not know its kind of question" : "has no new page, because it asks nothing"}${words && `. Its words: ${words}`}`,
        ]);
    }
    const isScored =
        show.showsScore && pages.filter((p) => p.kind !== "page").length > 1;
    return {
        plan: { from: [1280, 720], ...(isScored && { score: "score" }), pages },
        problems: gather(problems),
    };
}

/** The same thing about several slides, said once. */
function gather(problems) {
    const slidesOf = groupBy(problems, ([, text]) => text);
    return [...slidesOf].map(([text, those]) => {
        const names = [...new Set(those.map(([name]) => name))];
        return `${names.slice(0, 6).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}: ${text}`;
    });
}

/** The page whose game the plan in a folder is of. Undefined without a plan, or when it does not say. */
function pageOfPlan(folder) {
    const file = path.join(folder, "plan.json");
    return fs.existsSync(file)
        ? JSON.parse(readText(file)).activityPage
        : undefined;
}

/**
 * The folder for the plan of this page. It is the work folder, unless the plan there is of another page or several
 * pages are converted. Then the page has a folder of its own in it.
 */
function planFolderOf(work, page, isOneOfSeveral) {
    if (pageOfPlan(work) === page.id) return work;
    const own = path.join(work, page.id);
    if (isOneOfSeveral || pageOfPlan(own) === page.id) return own;
    if (!fs.existsSync(path.join(work, "plan.json"))) return work;
    console.log(
        `The plan in ${work} is not of page ${page.number}, so it stays, and this page gets a folder of its own there.`,
    );
    return own;
}

/** Converts the game of one page, and says what it did. Returns how many things are not as they were. */
function convert(folder, page, options, work) {
    const known = recognize(page.file);
    const planFile = options.plan
        ? path.resolve(options.plan)
        : path.join(work, "plan.json");
    let plan;
    let problems = [];
    if (options.plan) {
        plan = JSON.parse(readText(planFile));
        if (plan.activityPage && plan.activityPage !== page.id)
            throw new ToolError(
                `This plan is of another page (${plan.activityPage}), and would replace the pages made from that. For page ${page.number}, use a copy without its "activityPage" and "id"s.`,
            );
    } else {
        checkOutputPlace(planFile);
        fs.mkdirSync(work, { recursive: true });
        // An earlier run may have built pages, whose place the new ones take.
        const before =
            pageOfPlan(work) === page.id && JSON.parse(readText(planFile));
        if (known.kind === "presenter")
            ({ plan, problems } = planPresenter(
                known.show,
                page.file,
                work,
                options["letters-in-order"],
                options.cards,
            ));
        else
            throw new ToolError(
                `Page ${page.number} has ${known.name}. This tool cannot read that by itself. Write a plan (plan.md), and give it with --plan.`,
            );
        for (const p of plan.pages)
            p.id = before?.pages?.find((q) => q.name === p.name)?.id;
    }
    plan.activityPage = page.id;
    if (options.lang) plan.lang = options.lang;
    if (options["letters-in-order"]) plan.lettersInOrder = true;
    if (options["plain-results"]) plan.plainResults = true;
    const result = plan.pages.length
        ? buildPages(folder, plan, {
              planFolder: path.dirname(planFile),
              after: page.id,
              write: options.write,
          })
        : { notes: [], troubles: [], numbers: {} };
    if (!options.plan || options.write)
        fs.writeFileSync(planFile, JSON.stringify(plan, null, 1));
    console.log(
        `page ${page.number}: ${known.name}. ${options.write ? "Built" : "Would build"} ${plural(plan.pages.length, "page")}${result.lang ? ` in the language ${result.lang}` : ""}`,
    );
    for (const p of plan.pages)
        console.log(
            `   ${p.name}: ${result.numbers[p.id] ? `page ${result.numbers[p.id]}, ` : ""}${p.kind}${options.write ? `, page id ${p.id}` : ""}`,
        );
    for (const p of [...problems, ...result.notes]) console.log(`   ! ${p}`);
    for (const p of gather(result.troubles)) console.log(`   ~ ${p}`);
    console.log(`   plan: ${planFile}`);
    return problems.length + result.notes.length;
}

function main([given, ...others], options) {
    if (others.length) throw new ToolError(`Name one book.\n\n${kUsage}`);
    if (!fs.existsSync(given))
        throw new ToolError(
            `There is nothing at ${given}.${hintOnQuotes(given)}`,
        );
    const folder = path.resolve(given);
    if (options.list) return list(folder, options.json);
    const wanted = listOption(options, "page");
    if (!wanted || (!options.work && !options.plan))
        throw new ToolError(kUsage);
    if (options.plan && wanted.length > 1)
        throw new ToolError("A plan is for one page.");
    const pages = widgetPages(folder);
    let left = 0;
    for (const name of wanted) {
        const page = pages.find((p) => p.id === name || p.number === name);
        if (!page)
            throw new ToolError(
                `Page ${name} has no game from another program. --list shows which have.`,
            );
        const work = options.plan
            ? undefined
            : planFolderOf(path.resolve(options.work), page, wanted.length > 1);
        left += convert(folder, page, options, work);
    }
    if (!options.write)
        console.log("Nothing was written to the book. Add --write to do it.");
    return left ? 3 : 0;
}

const text = { type: "string" };
await runTool(
    import.meta.url,
    kUsage,
    {
        list: { type: "boolean" },
        page: text,
        work: text,
        plan: text,
        lang: text,
        write: { type: "boolean" },
        cards: { type: "boolean" },
        "letters-in-order": { type: "boolean" },
        "plain-results": { type: "boolean" },
    },
    main,
    [],
);
