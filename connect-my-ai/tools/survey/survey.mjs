#!/usr/bin/env node
// The first look at a person's books: which collections there are, and what each book is like.
// It only reads. It needs Node 20 or later and no installation.

import fs from "node:fs";
import path from "node:path";
import { plural, runTool, ToolError } from "../lib/command.mjs";
import {
    collectionsIn,
    findBooks,
    kKinds,
    readBooks,
    readCollection,
} from "../lib/books.mjs";
import { pageMillimeters, readPictures } from "../lib/pictures.mjs";
import { themeOf } from "../lib/theme.mjs";
import { countWords } from "../lib/words.mjs";

const kUsage = `Says what is in Bloom books, before you do anything with them. It only reads.

  node survey.mjs <folder of collections>     each collection, with its languages and number of books
  node survey.mjs <collection or book>...     what each book is like
  node survey.mjs <book> --pages              the text of each page, by language

  --lang <tag>       only books that have words in this language (with --pages: only this language)
  --json             everything, for a program to read

Exit code: 0 done, 1 when something could not be read.`;

const kIncluded = /^(Include|IncludeByDefault)$/;

/** Which languages the Publish tab has ticked: { bloomLibrary: { fr: false }, bloomPUB: {} }. */
function publishingChoices(book) {
    // Books from before publish-settings.json have the same thing in meta.json, and Bloom reads it from there.
    const from = (place) =>
        book.publishSettings
            ? book.publishSettings[place]?.textLangs
            : book.meta?.textLangsToPublish?.[place];
    return Object.fromEntries(
        ["bloomLibrary", "bloomPUB"].map((place) => [
            place,
            Object.fromEntries(
                Object.entries(from(place) ?? {}).map(([lang, v]) => [
                    lang,
                    kIncluded.test(v),
                ]),
            ),
        ]),
    );
}

function median(numbers) {
    const sorted = [...numbers].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    if (!sorted.length) return 0;
    return sorted.length % 2
        ? sorted[middle]
        : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

const pagesText = (names) =>
    `${names.length === 1 ? "page" : "pages"} ${names.map((n) => n.replace(/^page /, "")).join(", ")}`;

/** The named styles of the story text that shows: [{ style, lang, pages }], the most used first. */
function storyStyles(book) {
    const found = new Map();
    for (const { style, lang, page } of book.texts.filter(
        (t) => t.kind === kKinds.story && t.shown,
    )) {
        const key = `${style} ${lang}`;
        if (!found.has(key)) found.set(key, { style, lang, pages: new Set() });
        found.get(key).pages.add(page);
    }
    return [...found.values()]
        .map((f) => ({ ...f, pages: [...f.pages] }))
        .sort((a, b) => b.pages.length - a.pages.length);
}

function describeRecordings({ marked, recorded, story }) {
    if (!recorded) return "no recordings";
    const left = story.pagesNotRecorded;
    let ofStory = "no story text shows";
    if (story.pagesWithText)
        ofStory = left.length
            ? `story text that shows is recorded on ${story.pagesWithText - left.length} of ${plural(story.pagesWithText, "page")} (not in full: ${pagesText(left)})`
            : `all the story text that shows is recorded`;
    return `${ofStory}; with hidden languages, descriptions and credits, ${recorded} of ${marked} marked sentences`;
}

const describeStyles = (styles) => {
    const [first, ...others] = styles;
    const one = (s) => `${s.style} in ${s.lang}`;
    return `story text uses ${one(first)}${others.length ? `; also ${others.map((s) => `${one(s)} (${pagesText(s.pages)})`).join(", ")}` : ""}`;
};

/** Everything that the survey says about one book. */
export function surveyBook(book) {
    const words = {};
    for (const t of book.texts) {
        const counts = (words[t.lang] ??= {
            story: 0,
            descriptions: 0,
            matter: 0,
        });
        const count = countWords(t.text);
        if (t.kind === kKinds.story) counts.story += count;
        else if (t.kind === kKinds.description) counts.descriptions += count;
        else counts.matter += count;
    }
    const content = book.pages.filter((p) => !p.isMatter);
    const perPage = content.map((p) =>
        book.texts
            .filter(
                (t) => t.pageId === p.id && t.kind === kKinds.story && t.shown,
            )
            .reduce((sum, t) => sum + countWords(t.text), 0),
    );
    const largest = Math.max(0, ...perPage);
    const pictures = readPictures(book.folder);
    const measured = pictures.filter((p) => p.estimate);
    const smallest = measured.sort((a, b) => a.estimate - b.estimate)[0];
    const meta = book.meta ?? {};
    const branding = meta.brandingProjectName || "Default";
    return {
        folder: book.folder,
        name: book.name,
        titles: Object.fromEntries(book.titles.map((t) => [t.lang, t.text])),
        shows: book.shownLanguages,
        words,
        pages: content.length,
        matterPages: book.pages.length - content.length,
        sizes: [...new Set(book.pages.map((p) => p.size))],
        pagesWithNoWords: perPage.filter((n) => !n).length,
        wordsPerPage: {
            median: median(perPage),
            largest,
            on: largest ? content[perPage.indexOf(largest)].name : "",
        },
        theme: themeOf(book.folder, book.collection),
        matterPack:
            book.html.match(/href="([^"]*?)-XMatter\.css"/i)?.[1] ?? null,
        collectionMatterPack: book.collection?.xmatter ?? null,
        branding,
        collectionBranding: book.collection?.branding ?? null,
        losesBranding:
            branding !== "Default" &&
            !!book.collection &&
            branding !== book.collection.branding,
        recordings: { ...book.sentences, story: book.storyRecording },
        storyStyles: storyStyles(book),
        pictures: {
            count: new Set(pictures.map((p) => p.name)).size,
            missing: [
                ...new Set(
                    pictures.filter((p) => !p.exists).map((p) => p.name),
                ),
            ],
            smallest: smallest && {
                file: smallest.name,
                page: smallest.page,
                ...smallest.size,
                dotsPerInch: smallest.estimate,
            },
        },
        license: meta.license ?? null,
        originalTitle: meta.originalTitle || null,
        isLocked: book.metas.get("lockedDownAsShell") === "true",
        nameLocked: !!meta.nameLocked,
        summary: meta.summary || null,
        publishing: publishingChoices(book),
        isTeamBook:
            !!book.collection?.isTeamCollection ||
            fs.existsSync(path.join(book.folder, "TeamCollection.status")),
        damagedFiles: ["meta", "appearance", "publishSettings"].filter(
            (k) => book[k]?.damaged,
        ),
        madeWith:
            book.metas
                .get("Generator")
                ?.match(/Bloom(?: Version)? ([\d.]+)/)?.[1] ?? null,
        id: meta.bookInstanceId ?? null,
    };
}

const languageNames = (collection) =>
    collection.languages.map((l) => `${l.name} (${l.tag})`).join(", ");
const shorten = (text, most) =>
    text.length > most ? `${text.slice(0, most - 1)}…` : text;

function describeWords(words) {
    const parts = Object.entries(words)
        .sort(
            ([, a], [, b]) =>
                b.story - a.story ||
                b.descriptions - a.descriptions ||
                b.matter - a.matter,
        )
        .map(([lang, c]) => {
            const extra = [
                c.descriptions && `${c.descriptions} in picture descriptions`,
                c.matter && `${c.matter} front/back`,
            ].filter(Boolean);
            return {
                lang,
                story: c.story,
                text: `${lang} ${c.story}${extra.length ? ` (+${extra.join(", +")})` : ""}`,
                c,
            };
        });
    const minor = parts.filter((p) => !p.story && !p.c.descriptions);
    const main = parts.filter((p) => !minor.includes(p)).map((p) => p.text);
    if (minor.length)
        main.push(
            `only on front/back pages: ${minor.map((p) => p.lang).join(" ")}`,
        );
    return main.join("; ") || "none";
}

const describeTheme = (t) =>
    t.isForecast
        ? `no theme yet (from before Bloom 6.0). FORECAST, ${t.sure}: Bloom will give it ${t.theme}, because ${t.why}`
        : `theme ${t.theme}`;

function describePublishing(publishing) {
    const parts = Object.entries(publishing).flatMap(([place, choices]) => {
        const off = Object.keys(choices).filter((l) => !choices[l]);
        const on = Object.keys(choices).filter((l) => choices[l]);
        if (!on.length && !off.length) return [];
        return [
            `${place} ticks ${on.join(" ") || "none"}${off.length ? `, not ${off.join(" ")}` : ""}`,
        ];
    });
    return parts.join("; ");
}

/** One book in a few short lines, with a line only for what is worth knowing. */
export function describeBook(b) {
    const { recordings: r, pictures: p } = b;
    const titles = Object.entries(b.titles).filter(([, t]) => t !== b.name);
    const paper = pageMillimeters(b.sizes[0] ?? "");
    const recorded = describeRecordings(r);
    const matter =
        b.matterPack === b.collectionMatterPack || !b.collectionMatterPack
            ? b.matterPack
            : `${b.matterPack} (the collection uses ${b.collectionMatterPack}, and so will this book when Bloom updates it)`;
    const lines = [
        titles.length &&
            `titles: ${titles.map(([l, t]) => `${l} "${shorten(t, 60)}"`).join(", ")}`,
        `words: ${describeWords(b.words)}; shows ${b.shows.join(", ") || "?"}`,
        `pages: ${b.pages} + ${b.matterPages} front/back, ${b.sizes.join(" and ")}${paper && b.sizes.length === 1 ? ` (${Math.round(paper.width)} x ${Math.round(paper.height)} mm)` : ""}; words shown on a page: ${b.wordsPerPage.median} usually, ${b.wordsPerPage.largest} at most${b.wordsPerPage.on ? ` (${b.wordsPerPage.on})` : ""}${b.pagesWithNoWords ? `; ${b.pagesWithNoWords} with no words` : ""}`,
        b.storyStyles.length && describeStyles(b.storyStyles),
        `look: ${describeTheme(b.theme)}; front/back pages ${matter}; made with Bloom ${b.madeWith ?? "?"}`,
        `${recorded}; ${plural(p.count, "picture")}${p.smallest ? `, the coarsest about ${p.smallest.dotsPerInch} dots per inch (${p.smallest.file}, ${p.smallest.width}x${p.smallest.height}, ${p.smallest.page})` : ""}; license ${b.license ?? "?"}`,
        b.losesBranding &&
            `CAREFUL: branding ${b.branding}, but the collection has ${b.collectionBranding}. Bloom's update will remove the logos and the sponsor's text.`,
        b.isTeamBook &&
            "CAREFUL: in a Team Collection. The person must check the book out in Bloom first.",
        p.missing.length &&
            `CAREFUL: missing pictures: ${p.missing.join(", ")}`,
        b.damagedFiles.length &&
            `CAREFUL: not valid JSON: ${b.damagedFiles.join(", ")}`,
        b.isLocked &&
            "old lock mark (lockedDownAsShell): no obstacle, since present versions of Bloom ignore it",
        b.nameLocked &&
            "the folder name was chosen by the user (nameLocked), and does not follow the title",
        describePublishing(b.publishing) &&
            `publishing: ${describePublishing(b.publishing)}`,
        b.originalTitle &&
            b.originalTitle !== b.name &&
            `original title: ${b.originalTitle.replace(/\s+/g, " ").trim()}`,
        b.summary && `summary: ${shorten(b.summary.replace(/\s+/g, " "), 300)}`,
    ];
    return [
        `== ${b.name}`,
        ...lines.filter(Boolean).map((l) => `   ${l}`),
    ].join("\n");
}

/** The text of each page of a book, by language. */
function readPageTexts(book, onlyLang) {
    const wanted = book.texts.filter((t) => !onlyLang || t.lang === onlyLang);
    const entry = ({ kind, key, lang, shown, recording, text }) => ({
        kind,
        key,
        lang,
        shown,
        recording,
        text,
    });
    return {
        name: book.name,
        folder: book.folder,
        bookWide: wanted.filter((t) => !t.pageId).map(entry),
        pages: book.pages.map((p) => ({
            name: p.name,
            position: p.position,
            id: p.id,
            texts: wanted
                .filter((t) => t.pageId && t.pageId === p.id)
                .map(entry),
        })),
    };
}

function describePages(book) {
    const line = (t) => {
        const notes = [
            t.kind === kKinds.description && "picture description",
            t.shown === false && t.kind !== kKinds.description && "hidden",
            t.recording === "yes" && "recorded",
        ].filter(Boolean);
        return `   ${t.key ? `${t.key} ` : ""}${t.lang}${notes.length ? ` [${notes.join(", ")}]` : ""}: ${t.text.replaceAll("\n", " / ")}`;
    };
    const pages = book.pages
        .filter((p) => p.texts.length || !/cover|page$/.test(p.name))
        .map((p) =>
            [
                `${p.name}  (id ${p.id})`,
                ...(p.texts.length ? p.texts.map(line) : ["   (no text)"]),
            ].join("\n"),
        );
    return [
        `== ${book.name}`,
        "book-wide text",
        ...book.bookWide.map(line),
        ...pages,
    ].join("\n");
}

function main(given, options) {
    if (given.length === 1 && fs.existsSync(given[0])) {
        const collections = collectionsIn(given[0]);
        if (collections) return listCollections(collections, options);
    }
    if (options.pages && findBooks(given).length > 1)
        throw new ToolError(
            "--pages is for one book. Name a book folder, not a collection.",
        );
    const { books, problems } = readBooks(given);
    if (options.pages) {
        const read = books.map((b) => readPageTexts(b, options.lang));
        console.log(
            options.json
                ? JSON.stringify(read[0], null, 1)
                : describePages(read[0]),
        );
    } else {
        const surveyed = books
            .map(surveyBook)
            .filter((b) => !options.lang || b.words[options.lang]);
        const collections = [
            ...new Map(
                books
                    .filter((b) => b.collection)
                    .map((b) => [b.collection.folder, b.collection]),
            ).values(),
        ];
        if (options.json)
            console.log(
                JSON.stringify(
                    { collections, books: surveyed, problems },
                    null,
                    1,
                ),
            );
        else {
            for (const c of collections)
                console.log(
                    `Collection ${c.name}: ${languageNames(c)}; front/back pages ${c.xmatter}; branding ${c.branding}${c.isTeamCollection ? "; a TEAM COLLECTION" : ""}`,
                );
            for (const b of surveyed) console.log(describeBook(b));
            console.log(
                `${plural(surveyed.length, "book")}${options.lang ? ` of ${books.length} with words in ${options.lang}` : ""}.`,
            );
        }
    }
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

function listCollections(folders, options) {
    const list = folders.map((folder) => ({
        ...readCollection(folder),
        books: findBooks([folder]).length,
    }));
    if (options.json) console.log(JSON.stringify(list, null, 1));
    else
        for (const c of list)
            console.log(
                `${c.name}: ${languageNames(c)}; ${plural(c.books, "book")}${c.isTeamCollection ? "; a Team Collection" : ""}\n   ${c.folder}`,
            );
}

await runTool(
    import.meta.url,
    kUsage,
    { pages: { type: "boolean" }, lang: { type: "string" } },
    main,
);
