// What the scored jobs share: making books from the sample books with a fixed seed, reading and measuring what an AI
// left, and asking a judge yes/no questions. Each other file of this folder is one job: its request, its books, its points.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    all,
    attr,
    bookFile,
    has,
    isMatterPage,
    parseBook,
    pictureUrl,
    rawText,
    readText,
} from "../../../../assistant-skills/tools/lib/books.mjs";
import {
    fileNameFromUrl,
    readableText,
} from "../../../../assistant-skills/tools/compare/book-model.mjs";
import {
    measureBook,
    openBook,
    withBrowser,
} from "../../../../assistant-skills/tools/pictures/browser.mjs";

import { withCreditOf } from "../../../../assistant-skills/tools/lib/pictures.mjs";

export { openBook, readableText, withBrowser };

const kSamples = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../../src/content/templates/Sample Shells",
);
export const kMoon = "The Moon and the Cap";
export const kFamily = "A Family Learns about Immunisations";

// ---------------------------------------------------------------------------------------------
// Making books

/** Random numbers that are the same each time for the same seed, with what the jobs need of them. */
export function randomFrom(seed) {
    let state = seed;
    const next = () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const whole = (below) => Math.floor(next() * below);
    const pick = (list) => list[whole(list.length)];
    const shuffled = (list) =>
        list
            .map((item) => [next(), item])
            .sort((a, b) => a[0] - b[0])
            .map(([, item]) => item);
    const guid = () =>
        "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
            whole(16).toString(16),
        );
    return { next, whole, pick, shuffled, guid };
}

const escape = (text) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One box of a text group. `text` is plain, or HTML when it starts with "<". */
function box(lang, text, languages, style, moreClasses = "") {
    const place = languages.indexOf(lang) + 1;
    const shown = place
        ? ` bloom-visibility-code-on bloom-content${place} bloom-contentNational${place}`
        : "";
    const html = text.startsWith("<") ? text : `<p>${escape(text)}</p>`;
    return `<div class="bloom-editable ${style}${shown}${moreClasses}" contenteditable="true" lang="${lang}">${html}</div>`;
}

/** A page as Bloom's "Basic Text & Picture", with `share` percent of its height for the picture. */
function storyPage(page, number, languages, random) {
    const { picture, texts, share = 50, style = "normal-style" } = page;
    const boxes = Object.entries(texts).map(([lang, text]) =>
        box(lang, text, languages, style),
    );
    const description = page.description
        ? `<div class="bloom-translationGroup bloom-imageDescription bloom-trailingElement" data-default-languages="auto">${box(languages[0], page.description, languages, "ImageDescriptionEdit-style")}</div>`
        : "";
    return `<div class="bloom-page numberedPage customPage bloom-combinedPage A5Portrait layout-style-Default ${languages.length > 1 ? "bloom-bilingual" : "bloom-monolingual"} side-${number % 2 ? "right" : "left"}" data-page="" id="${random.guid()}" data-pagelineage="adcd48df-e9ab-4a07-afd4-6a24d0398382" lang="" data-page-number="${number}">
            <div class="pageLabel" data-i18n="TemplateBooks.PageLabel.Basic Text &amp; Picture" lang="en">Basic Text &amp; Picture</div>
            <div class="pageDescription" lang="en"></div>
            <div class="marginBox">
                <div style="min-height: 42px" class="split-pane horizontal-percent">
                    <div style="bottom: ${100 - share}%" class="split-pane-component position-top">
                        <div class="split-pane-component-inner">
                            <div class="bloom-canvas bloom-leadingElement bloom-has-canvas-element"><div class="bloom-canvas-element bloom-backgroundImage" style="width: 100%; height: 100%; left: 0px; top: 0px;" data-bubble="{\`version\`:\`1.0\`,\`style\`:\`none\`,\`tails\`:[],\`level\`:1,\`backgroundColors\`:[\`transparent\`],\`shadowOffset\`:0}"><div class="bloom-leadingElement bloom-imageContainer"><img src="${encodeURIComponent(picture)}" alt="" data-copyright="Copyright © 2007, Pratham Books" data-creator="Angie and Upesh" data-license="cc-by" /></div></div>${description}</div>
                        </div>
                    </div>
                    <div style="bottom: ${100 - share}%" class="split-pane-divider horizontal-divider"></div>
                    <div style="height: ${100 - share}%" class="split-pane-component position-bottom">
                        <div class="split-pane-component-inner">
                            <div class="bloom-translationGroup bloom-trailingElement" data-default-languages="auto">
                                ${boxes.join("\n                                ")}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;
}

/** The pictures of The Moon and the Cap, made small, so that a collection of 40 books stays small. */
export async function smallPictures(evals) {
    const folder = path.join(evals, "small-pictures");
    if (fs.existsSync(folder)) return folder;
    const from = path.join(kSamples, kMoon);
    fs.mkdirSync(folder);
    await withBrowser(async (browser) => {
        let i = 0;
        for (const name of fs
            .readdirSync(from)
            .filter((n) => /_Page.*jpg$/.test(n))) {
            const page = path.join(browser.folder, "picture.htm");
            fs.writeFileSync(
                page,
                `<body style="margin:0"><img style="width:520px;display:block" src="data:image/jpeg;base64,${fs.readFileSync(path.join(from, name), "base64")}">`,
            );
            const tab = await browser.open(page);
            const height = await tab.run(
                () => document.querySelector("img").clientHeight,
            );
            const { data } = await tab.send("Page.captureScreenshot", {
                format: "jpeg",
                quality: 70,
                clip: { x: 0, y: 0, width: 520, height, scale: 1 },
            });
            fs.writeFileSync(
                path.join(folder, `picture${++i}.jpg`),
                // Without its credit in it, Bloom drops the credit from the pages too.
                withCreditOf(
                    fs.readFileSync(path.join(from, name)),
                    Buffer.from(data, "base64"),
                ),
            );
            await tab.close();
        }
    });
    return folder;
}

const names = { en: "English", sw: "Kiswahili", tpi: "Tok Pisin" };

/**
 * Makes the collection <evals>/collections/<name> with `books`: { title, titles, pages: [{ texts, picture, share, style,
 * description }], styles, credits }. `languages` are tags, the first one that of the collection. The frame of each book is
 * The Moon and the Cap as Bloom made it (Moon Books).
 */
export function makeCollection(
    evals,
    name,
    languages,
    books,
    random,
    pictures,
) {
    const moon = path.join(evals, "collections", "Moon Books");
    const folder = path.join(evals, "collections", name);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder);
    for (const file of ["customCollectionStyles.css", "colorPalettes.json"])
        fs.copyFileSync(path.join(moon, file), path.join(folder, file));
    const nameOf = (tag) => names[tag] ?? languages.names[tag];
    let settings = readText(path.join(moon, "Moon Books.bloomCollection"))
        .replace(/<CollectionId>[^<]*/, `<CollectionId>${random.guid()}`)
        .replace(/<Collection1Name>[^<]*/, `<Collection1Name>${name}`);
    for (const n of [1, 2]) {
        const tag = languages[n - 1] ?? languages[0];
        settings = settings
            .replace(
                `<Language${n}Name>English`,
                `<Language${n}Name>${nameOf(tag)}`,
            )
            .replace(
                `<Language${n}Iso639Code>en`,
                `<Language${n}Iso639Code>${tag}`,
            )
            .replace(
                new RegExp(
                    `(<Language L${n}="true">\\s*<LanguageName>)English([\\s\\S]*?<LanguageIso639Code>)en`,
                ),
                (_match, a, b) => `${a}${nameOf(tag)}${b}${tag}`,
            );
    }
    fs.writeFileSync(path.join(folder, `${name}.bloomCollection`), settings);
    const source = path.join(moon, kMoon);
    const frame = readText(bookFile(source));
    const supporting = fs
        .readdirSync(source)
        .filter((f) =>
            /\.(css|svg)$|license\.png|^appearance\.json|^publish/.test(f),
        );
    for (const book of books) {
        const titles = book.titles ?? { [languages[0]]: book.title };
        const to = path.join(folder, book.title);
        fs.mkdirSync(to);
        for (const file of supporting)
            fs.copyFileSync(path.join(source, file), path.join(to, file));
        const used = new Set([
            "picture1.jpg",
            ...book.pages.map((p) => p.picture),
        ]);
        for (const picture of used)
            fs.copyFileSync(
                path.join(pictures, picture),
                path.join(to, picture),
            );
        fs.writeFileSync(
            path.join(to, `${book.title}.htm`),
            bookHtml(frame, book, titles, languages, random, nameOf),
        );
        const meta = JSON.parse(readText(path.join(source, "meta.json")));
        Object.assign(meta, {
            bookInstanceId: random.guid(),
            title: book.title,
            allTitles: JSON.stringify(titles),
            originalTitle: book.title,
            pageCount: book.pages.length + 5,
            features: [],
            credits: "",
        });
        fs.writeFileSync(path.join(to, "meta.json"), JSON.stringify(meta));
    }
    return folder;
}

function bookHtml(frame, book, titles, languages, random, nameOf) {
    const [head, ...pages] = frame.split(/(?=<div class="bloom-page)/);
    const isStory = (page) => /numberedPage/.test(page.slice(0, 200));
    const front = pages.slice(0, pages.findIndex(isStory));
    const back = pages.slice(pages.findLastIndex(isStory) + 1);
    const story = book.pages.map((page, i) =>
        storyPage(page, i + 2, languages, random),
    );
    const credits =
        book.credits ?? "Written by the teachers. Pictures by Angie and Upesh.";
    const document = [
        head,
        ...front,
        ...story.map((p) => p + "\n        "),
        ...back,
    ]
        .join("")
        // What the frame has in Tibetan, French and Spanish.
        .replace(
            /<div data-book="[^"]*" lang="(?:fr|bo|es)"[^>]*>[\s\S]*?<\/div>/g,
            "",
        )
        .replace(
            /<div class="bloom-editable[^>]*lang="(?:fr|bo|es)"[^>]*>[\s\S]*?<\/div>/g,
            "",
        )
        .replace(
            /The%20Moon%20and%20The%20Cap_Cover\.jpg|The Moon and The Cap_Cover\.jpg/g,
            "picture1.jpg",
        )
        .replace(
            /Writ(?:ten by Noni Illustrations by Angie and Upesh|er: Noni Illustration: Angie &amp; Upesh)/g,
            escape(credits),
        )
        .replace(
            /(<div data-book="originalAcknowledgments"[^>]*>)[\s\S]*?<\/div>/g,
            "$1</div>",
        )
        .replace(
            /(data-book="originalAcknowledgments"><p>)[\s\S]*?<\/p>/g,
            "$1</p>",
        )
        .replace(/ data-canvas-(?:element-style|imgsizebasedon)="[^"]*"/g, "")
        .replace(/ id="[0-9a-f-]{36}"/g, () => ` id="${random.guid()}"`)
        .replace(
            /<style title="userModifiedStyles"[\s\S]*?<\/style>/,
            () =>
                `<style title="userModifiedStyles" type="text/css">\n/*<![CDATA[*/\n${book.styles ?? ".normal-style { font-size: 16pt !important; }"}/*]]>*/\n</style>`,
        )
        // The languages of the book, which the cover names.
        .replace(
            /English, English/g,
            [languages[0], languages[1] ?? languages[0]].map(nameOf).join(", "),
        )
        .replace(/(data-book="contentLanguage1"[^>]*>)en/, `$1${languages[0]}`)
        .replace(
            /(<div data-book="contentLanguage1Rtl")/,
            languages.length > 1
                ? `<div data-book="contentLanguage2" lang="*">${languages[1]}</div>\n\n            $1`
                : "$1",
        );
    const main = escape(titles[languages[0]] ?? book.title);
    return document
        .replace(
            /<div data-book="bookTitle" lang="en"[^>]*>[\s\S]*?<\/div>/,
            Object.entries(titles)
                .map(
                    ([lang, t]) =>
                        `<div data-book="bookTitle" lang="${lang}"><p>${escape(t)}</p></div>`,
                )
                .join("\n\n            "),
        )
        .replaceAll(
            /(<div class="bloom-editable[^>]*?)lang="en"([^>]*data-book="bookTitle"[^>]*>)<p>[\s\S]*?<\/p>/g,
            `$1lang="${languages[0]}"$2<p>${main}</p>`,
        )
        .replaceAll(kMoon, main);
}

// ---------------------------------------------------------------------------------------------
// Reading books

const readTags = (node) =>
    all(node, (n) => /^(b|strong|em|i|u|sup|sub)$/.test(n.tagName))
        .map((n) => `${n.tagName}:${readableText(rawText(n))}`)
        .join("|");

/** What matters of a book: { id, folder, title, styles, facts, pages: [{ id, size, boxes, pictures }] }. A box has key, lang, text. */
export function readOne(folder) {
    const html = readText(bookFile(folder));
    const document = parseBook(html);
    const pages = all(document, (n) => has(n, "bloom-page"));
    const data = all(document, (n) => attr(n, "id") === "bloomDataDiv")[0];
    const facts = {};
    for (const n of all(data, (n) => attr(n, "data-book")))
        if (/itle$|ontributions|redits|cknowledg/.test(attr(n, "data-book"))) {
            const text = readableText(rawText(n));
            if (text)
                facts[`${attr(n, "data-book")} ${attr(n, "lang")}`] = text;
        }
    const styles = {};
    const css =
        html.match(/<style title="userModifiedStyles"[\s\S]*?<\/style>/)?.[0] ??
        "";
    for (const [, name, rule] of css.matchAll(
        /([.\w-][^{}/]*?)\s*\{([^}]*)\}/g,
    ))
        styles[name.trim()] = readableText(rule).replace(
            /\s*!important|;$/g,
            "",
        );
    return {
        id: JSON.parse(readText(path.join(folder, "meta.json"))).bookInstanceId,
        folder,
        title: Object.entries(facts).find(([k]) =>
            k.startsWith("bookTitle"),
        )?.[1],
        titles: Object.fromEntries(
            Object.entries(facts)
                .filter(([k]) => k.startsWith("bookTitle "))
                .map(([k, v]) => [k.split(" ")[1], v]),
        ),
        styles,
        facts,
        matterPages: pages.filter(isMatterPage).length,
        pages: pages
            .filter((p) => !isMatterPage(p))
            .map((page) => ({
                id: attr(page, "id"),
                size: attr(page, "class").match(/\S+(Portrait|Landscape)/)?.[0],
                boxes: all(page, (n) =>
                    has(n, "bloom-translationGroup"),
                ).flatMap((group, g) =>
                    all(group, (n) => has(n, "bloom-editable"))
                        .map((n) => ({
                            key: `${attr(page, "id")} ${g} ${attr(n, "lang")}`,
                            lang: attr(n, "lang"),
                            isDescription: has(group, "bloom-imageDescription"),
                            isShown: has(n, "bloom-visibility-code-on"),
                            text: readableText(rawText(n)),
                            tags: readTags(n),
                        }))
                        .filter((b) => b.text),
                ),
                pictures: all(page, (n) => n.tagName === "img")
                    .map((n) => fileNameFromUrl(pictureUrl(n) ?? ""))
                    .filter((name) => name && !/^placeHolder/i.test(name)),
            })),
    };
}

/** The books of a collection by their id. */
export const readAll = (collection) =>
    new Map(
        fs
            .readdirSync(collection, { withFileTypes: true })
            .filter(
                (e) =>
                    e.isDirectory() &&
                    fs.existsSync(path.join(collection, e.name, "meta.json")),
            )
            .map((e) => readOne(path.join(collection, e.name)))
            .map((book) => [book.id, book]),
    );

/** The text of a page in a language, without descriptions of pictures. */
export const textOf = (page, lang) =>
    page.boxes
        .filter((b) => b.lang === lang && !b.isDescription)
        .map((b) => b.text)
        .join(" ");

/** What differs between two states of a book: a list of { what, key, was, now }. */
export function changesIn(before, after) {
    const found = [];
    const compare = (what, a, b) => {
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
            if (a[key] !== b[key])
                found.push({ what, key, was: a[key], now: b[key] });
    };
    const boxes = (book, field) =>
        Object.fromEntries(
            book.pages.flatMap((p) => p.boxes.map((b) => [b.key, b[field]])),
        );
    compare("text", boxes(before, "text"), boxes(after, "text"));
    compare("bold or italic", boxes(before, "tags"), boxes(after, "tags"));
    // Bloom copies some facts to the other languages of a book when somebody opens it.
    const known = Object.values(before.facts);
    const isCopy = ([key, text]) =>
        !(key in before.facts) && known.includes(text);
    const facts = Object.entries(after.facts).filter((fact) => !isCopy(fact));
    compare("fact", before.facts, Object.fromEntries(facts));
    compare("style", before.styles, after.styles);
    const pages = (book, field) =>
        Object.fromEntries(book.pages.map((p) => [p.id, field(p)]));
    compare(
        "pictures",
        pages(before, (p) => p.pictures.join()),
        pages(after, (p) => p.pictures.join()),
    );
    compare(
        "page size",
        pages(before, (p) => p.size),
        pages(after, (p) => p.size),
    );
    const order = (book) => ({ order: book.pages.map((p) => p.id).join() });
    compare("order of the pages", order(before), order(after));
    return found;
}

/** What differs between two states of a collection, each with its `book`. Books that are new or gone count as one each. */
export function changesBetween(before, after) {
    const found = [];
    for (const [id, book] of before)
        if (!after.has(id))
            found.push({ book, what: "book is gone", key: book.title });
        else
            found.push(
                ...changesIn(book, after.get(id)).map((c) => ({ book, ...c })),
            );
    for (const [id, book] of after)
        if (!before.has(id))
            found.push({ book, what: "new book", key: book.title });
    return found;
}

/** The words of the AI's last message to the person, or of all messages. */
export const said = (run) =>
    run.messages.filter((m) => m.kind === "assistant").map((m) => m.text);

// ---------------------------------------------------------------------------------------------
// Measuring pages

/**
 * Measures the story pages of a book as the browser shows them. For each: { id, width, height, room: the box inside the margins,
 * texts: [{ text, pt, fits, rect }], pictures: [{ rect, shape }], covered }. Lengths are in CSS pixels.
 */
export const measure = async (browser, folder) =>
    (await measureBook(browser, folder, { isRefitted: true }, measurePages))
        .found;

/* global document, getComputedStyle */
function measurePages() {
    const rectOf = (r) => ({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
    });
    const crosses = (a, b, slack = 4) =>
        Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > slack &&
        Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > slack;
    return [
        ...document.querySelectorAll(
            ".bloom-page:not(.bloom-frontMatter,.bloom-backMatter)",
        ),
    ].map((page) => {
        const at = page.getBoundingClientRect();
        const room = page.querySelector(".marginBox").getBoundingClientRect();
        const pictures = [...page.querySelectorAll("img")]
            .filter((img) => img.naturalWidth && img.getClientRects().length)
            .map((img) => {
                const r = img.getBoundingClientRect();
                const frame = img
                    .closest(".bloom-canvas,.bloom-imageContainer")
                    .getBoundingClientRect();
                const shape = img.naturalWidth / img.naturalHeight;
                // What shows of it: whole inside its box, and no more than its frame.
                const width = Math.min(r.width, r.height * shape);
                const height = width / shape;
                const x = r.x + (r.width - width) / 2;
                const y = r.y + (r.height - height) / 2;
                const left = Math.max(x, frame.x);
                const top = Math.max(y, frame.y);
                const rect = {
                    x: left,
                    y: top,
                    width: Math.min(x + width, frame.right) - left,
                    height: Math.min(y + height, frame.bottom) - top,
                };
                return {
                    rect,
                    shape,
                    cut: (rect.width * rect.height) / (width * height) < 0.97,
                };
            });
        const texts = [
            ...page.querySelectorAll(
                ".bloom-translationGroup:not(.bloom-imageDescription) .bloom-editable",
            ),
        ]
            .filter((e) => e.textContent.trim() && e.getClientRects().length)
            .map((e) => {
                const range = document.createRange();
                range.selectNodeContents(e);
                const lines = [...range.getClientRects()].filter(
                    (r) => r.width && r.height,
                );
                const x = Math.min(...lines.map((r) => r.left));
                const y = Math.min(...lines.map((r) => r.top));
                const rect = {
                    x,
                    y,
                    width: Math.max(...lines.map((r) => r.right)) - x,
                    height: Math.max(...lines.map((r) => r.bottom)) - y,
                };
                const pane = (
                    e.closest(
                        ".split-pane-component-inner,.bloom-canvas-element",
                    ) ?? page
                ).getBoundingClientRect();
                const slack = 8; // 2 mm: the height of a line has room above and below its letters
                const inside = (outer) =>
                    x >= outer.left - slack &&
                    y >= outer.top - slack &&
                    x + rect.width <= outer.right + slack &&
                    y + rect.height <= outer.bottom + slack;
                const first = e.querySelector("p") ?? e;
                return {
                    text: e.textContent.replace(/\s+/g, " ").trim(),
                    lang: e.getAttribute("lang"),
                    pt: parseFloat(getComputedStyle(first).fontSize) * 0.75,
                    fits: inside(pane) && inside(at),
                    rect,
                };
            });
        for (const text of texts) {
            text.onPicture = pictures.some((p) => crosses(text.rect, p.rect));
            text.onText = texts.some(
                (t) => t !== text && crosses(text.rect, t.rect),
            );
        }
        return {
            id: page.id,
            width: at.width,
            height: at.height,
            room: rectOf(room),
            texts,
            pictures,
        };
    });
}

// ---------------------------------------------------------------------------------------------
// The judge

export const kJudge = { model: "claude-opus-5-6", thinking: "medium" };

/** Has the judge answer yes or no to each question about a text. Returns a list of true and false. */
export function judge(text, questions) {
    const ask = `Answer each question about the text below with yes or no, by what the text says and nothing else. When it does not say so, the answer is no.
Reply with one JSON array of ${questions.length} strings, each "yes" or "no", in the order of the questions, and nothing else.

<text>
${text}
</text>

${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`;
    const environment = Object.fromEntries(
        Object.entries(process.env).filter(
            ([name]) => !/^CLAUDE|^ANTHROPIC|KEY|TOKEN/i.test(name),
        ),
    );
    for (let tries = 0; tries < 3; tries++) {
        const { stdout } = spawnSync(
            "claude",
            [
                "-p",
                "--model",
                kJudge.model,
                "--effort",
                kJudge.thinking,
                "--tools=",
                "--setting-sources=",
                "--strict-mcp-config",
                "--no-session-persistence",
            ],
            {
                input: ask,
                encoding: "utf8",
                env: environment,
                cwd: os.tmpdir(),
                windowsHide: true,
            },
        );
        const answers = stdout?.match(/\[[^\]]*\]/)?.[0];
        if (!answers) continue;
        const list = JSON.parse(answers);
        if (list.length === questions.length)
            return list.map((a) => /^yes/i.test(a));
    }
    throw new Error("The judge gave no answer that can be read.");
}

/** Points from 0 to 100, as a whole number. */
export const bounded = (points) =>
    Math.round(Math.max(0, Math.min(100, points)));
