#!/usr/bin/env node
// Lists, page by page, what a book does not have: recordings, picture descriptions, credits, pictures,
// a topic. It states facts about the files. It only reads, and needs Node 20 or later.

import { plural, runTool, writeOutput } from "../lib/command.mjs";
import { kKinds, readBooks, readDescribedPictures } from "../lib/books.mjs";
import {
    hasCredit,
    licenseName,
    readCredit,
    readEmptyPictures,
    readPictures,
} from "../lib/pictures.mjs";
import { makeXlsx } from "../lib/xlsx.mjs";

const kUsage = `Lists what is not in a book, page by page, with the page numbers that are printed. It only reads.

  node whats-missing.mjs <collection or book>... [--out <file.xlsx>] [--json]

For the whole book: no title, topic, summary, copyright or recordings, and pictures whose license has limits
that the book's own license does not have. For each page:
  no recording           story text that shows, and has no sound file for all of it
  no description         a picture without a description in the book's first language
  marked not to be described   the same, but with the tick "This image should not be described"
  described and marked   it has a description, and that tick too, so ePUBs and Bloom's checker pass over it
  description not recorded
  no credit, no copyright      what neither the picture file nor the page says
  no picture yet         a picture box with Bloom's placeHolder.png in it
  blank page             nothing shows on it: no text, picture, video or activity

These are facts and not mistakes: a book need not be recorded, and a page may be blank on purpose. It cannot
tell whether a recording is silent or says something else, or whether a description is a good one.

  --out <file.xlsx>  one row for each finding, to work on
  --json             the same for a program

Exit code: 0 done, 1 when a book could not be read.`;

const kLimits = ["nc", "nd", "sa"];
const limitsOf = (license) =>
    kLimits.filter((l) => (license ?? "").split("-").includes(l));
const start = (text) =>
    (text.length > 60 ? `${text.slice(0, 59)}…` : text).replaceAll("\n", " / ");

/** What is missing in one book: [{ page, what, lang, file, detail }], where page is "" for the whole book. */
export function whatsMissing(book) {
    const found = [];
    const add = (page, what, rest = {}) => found.push({ page, what, ...rest });
    const lang = book.shownLanguages[0] ?? "";

    if (!book.titles.some((t) => t.lang === lang))
        add("", "no title", { lang });
    if (!book.topic) add("", "no topic");
    if (!book.meta?.summary?.trim()) add("", "no summary");
    if (!book.copyright) add("", "no copyright for the book");
    const hasSound = book.sentences.recorded > 0;
    if (!hasSound) add("", "no recordings at all");

    const pictures = readPictures(book.folder);
    const empty = readEmptyPictures(book.folder);
    const bookLicense = book.meta?.license;
    for (const page of book.pages) {
        const texts = book.texts.filter((t) => t.pageId === page.id && t.shown);
        if (hasSound)
            for (const tag of new Set(texts.map((t) => t.lang))) {
                const story = texts.filter(
                    (t) => t.lang === tag && t.kind === kKinds.story,
                );
                const silent = story.filter((t) => t.recording !== "yes");
                if (silent.length)
                    add(page.name, "no recording", {
                        lang: tag,
                        detail: `${silent.length} of ${plural(story.length, "paragraph")}: “${start(silent[0].text)}”`,
                    });
            }
        for (const picture of readDescribedPictures(page.node)) {
            if (picture.isPlaceholder) continue;
            const { file, isNotToBeDescribed: isMarked } = picture;
            const isDescribed = picture.described.includes(lang);
            const others = picture.described.filter((l) => l !== lang);
            const detail = others.length
                ? `there is one in ${others.join(", ")}`
                : "";
            if (!isDescribed)
                add(
                    page.name,
                    isMarked ? "marked not to be described" : "no description",
                    {
                        lang,
                        file,
                        detail,
                    },
                );
            else if (isMarked)
                add(page.name, "described and marked", { lang, file });
        }
        const isCover = page.name === "front cover";
        const descriptions = book.texts.filter(
            (t) =>
                t.kind === kKinds.description &&
                t.lang === lang &&
                (t.pageId ? t.pageId === page.id : isCover) &&
                t.recording !== "yes",
        );
        if (hasSound && descriptions.length)
            add(page.name, "description not recorded", {
                lang,
                detail: `“${start(descriptions[0].text)}”`,
            });
        const here = pictures.filter((p) => p.pageId === page.id);
        for (const { name: file, exists, bytes, credit } of here) {
            if (!exists) {
                add(page.name, "the picture file is missing", { file });
                continue;
            }
            const inFile = readCredit(bytes);
            const license = licenseName(inFile.license) || credit.license;
            if (
                !hasCredit(inFile) &&
                !credit.creator &&
                !credit.copyright &&
                !credit.license
            )
                add(page.name, "no credit", { file });
            else if (!inFile.copyright && !credit.copyright)
                add(page.name, "no copyright", { file });
            const more = limitsOf(license).filter(
                (l) => !limitsOf(bookLicense).includes(l),
            );
            if (more.length && /^cc/.test(bookLicense ?? ""))
                add(page.name, "stricter license than the book", {
                    file,
                    detail: `${license}, and the book has ${bookLicense}`,
                });
        }
        const waiting = empty.find((e) => e.pageId === page.id);
        if (waiting) add(page.name, "no picture yet");
        const hasOther = page.hasMedia || here.length;
        if (!page.isMatter && !texts.length && !hasOther)
            add(page.name, "blank page");
    }
    return found;
}

const kColumns = [
    ["Book", 34, "book"],
    ["Page", 18, "page"],
    ["What", 30, "what"],
    ["Language", 10, "lang"],
    ["Picture", 34, "file"],
    ["Detail", 70, "detail"],
];

function main(given, options) {
    const { books, problems } = readBooks(given);
    const list = books.map((b) => ({
        book: b.name,
        language: b.shownLanguages[0],
        missing: whatsMissing(b),
    }));
    const rows = list.flatMap(({ book, missing }) =>
        missing.map((m) => ({ book, ...m })),
    );
    if (options.out) {
        const sheet = {
            name: "What is missing",
            columns: kColumns.map(([title, width]) => ({ title, width })),
            rows: rows.map((r) =>
                kColumns.map(
                    ([, , key]) =>
                        r[key] || (key === "page" ? "whole book" : ""),
                ),
            ),
        };
        console.error(
            `${plural(rows.length, "row")}: ${writeOutput(options.out, makeXlsx([sheet]))}`,
        );
    }
    if (options.json)
        console.log(JSON.stringify({ books: list, problems }, null, 1));
    else if (!options.out)
        for (const { book, language, missing } of list) {
            console.log(`== ${book} (${language})`);
            const whole = missing.filter((m) => !m.page).map((m) => m.what);
            if (whole.length) console.log(`   the book: ${whole.join("; ")}`);
            for (const what of new Set(
                missing.filter((m) => m.page).map((m) => m.what),
            )) {
                const those = missing.filter((m) => m.page && m.what === what);
                const pages = [...new Set(those.map((m) => m.page))];
                const details = [
                    ...new Set(those.map((m) => m.detail).filter(Boolean)),
                ];
                console.log(
                    `   ${what}: ${pages.map((p) => p.replace(/^page /, "")).join(", ")}${details.length ? `  (${details.slice(0, 2).join("; ")}${details.length > 2 ? "; …" : ""})` : ""}`,
                );
            }
            if (!missing.length) console.log("   nothing");
        }
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

await runTool(import.meta.url, kUsage, { out: { type: "string" } }, main);
