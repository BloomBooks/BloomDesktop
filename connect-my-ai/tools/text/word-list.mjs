#!/usr/bin/env node
// Makes a word list of one language across books, with counts and places.
// It only reads the books. It needs Node 20 or later and no installation.

import { plural, runTool, writeOutput } from "../lib/command.mjs";
import { kKinds } from "../lib/books.mjs";
import { sentenceAround, sortOrder } from "../lib/words.mjs";
import { makeXlsx } from "../lib/xlsx.mjs";
import {
    describeMarks,
    kTextHelp,
    kTextOptions,
    marksInside,
    placeOf,
    readTexts,
    wordsOf,
} from "./words-of-books.mjs";

const kUsage = `Makes a word list of one language across books. It only reads them.

  node word-list.mjs <book or collection>... --lang <tag> --out <file.xlsx or file.json> [--json]

Each word has how often it occurs, in how many books, how it is written there (capitals), its places and
an example sentence. Capitals are counted together, accents apart.

${kTextHelp}
  --marks <characters>  the marks that belong to a word when they stand between two letters.
                        Usually "'’‘-". For a language that writes a:b or a.b, add those.
  --out <file>          write a spreadsheet (.xlsx) or .json
  --json                print the list as JSON

It cannot split text that has no spaces between its words, such as Thai or Burmese.
Exit code: 0 done, 1 when something could not be read.`;

/** The word list: [{ word, times, books, forms, places, example, onlyInDescriptions }]. */
export function makeWordList(texts, options) {
    const found = new Map();
    for (const text of texts)
        for (const w of wordsOf(text, options)) {
            if (!found.has(w.word)) found.set(w.word, []);
            found.get(w.word).push(w);
        }
    const compare = sortOrder(options.lang);
    return [...found]
        .sort(([a], [b]) => compare(a, b))
        .map(([word, uses]) => {
            const places = new Map();
            for (const { source } of uses) {
                if (!places.has(source.book))
                    places.set(source.book, new Set());
                places.get(source.book).add(placeOf(source));
            }
            // A short paragraph from a page shows a word best.
            const length = (u) =>
                u.source.text.length +
                (u.source.kind === kKinds.story ? 0 : 1000);
            const best = uses.reduce((a, b) => (length(b) < length(a) ? b : a));
            const around = sentenceAround(
                best.source.text,
                best.at,
                best.form.length,
            );
            return {
                word,
                times: uses.length,
                books: places.size,
                forms: [...new Set(uses.map((u) => u.form))],
                places: Object.fromEntries(
                    [...places].map(([book, pages]) => [book, [...pages]]),
                ),
                example:
                    `${around.before}${around.word}${around.after}`.replaceAll(
                        "\n",
                        " ",
                    ),
                onlyInDescriptions: uses.every(
                    (u) => u.source.kind === kKinds.description,
                ),
            };
        });
}

const kColumns = [
    { title: "Word", width: 24, value: (w) => w.word },
    { title: "Times", width: 8, value: (w) => w.times },
    { title: "Books", width: 8, value: (w) => w.books },
    { title: "As written", width: 24, value: (w) => w.forms.join(", ") },
    {
        title: "Where",
        width: 60,
        value: (w) =>
            Object.entries(w.places)
                .map(([book, pages]) => `${book}: ${pages.join(", ")}`)
                .join("; "),
    },
    { title: "Example", width: 60, value: (w) => w.example },
    {
        title: "Only in picture descriptions",
        width: 16,
        value: (w) => (w.onlyInDescriptions ? "yes" : ""),
    },
];

function main(given, options) {
    const { problems, texts } = readTexts(given, options);
    const list = makeWordList(texts, options);
    const times = list.reduce((sum, w) => sum + w.times, 0);
    const marks = marksInside(texts, options.marks);
    const json = () =>
        JSON.stringify(
            {
                lang: options.lang,
                runningWords: times,
                marks,
                words: list,
                problems,
            },
            null,
            1,
        );
    if (options.out) {
        const content = /\.json$/i.test(options.out)
            ? json()
            : makeXlsx([
                  {
                      name: `Words ${options.lang}`,
                      columns: kColumns,
                      rows: list.map((w) => kColumns.map((c) => c.value(w))),
                  },
              ]);
        console.error(`Wrote ${writeOutput(options.out, content)}`);
    }
    if (options.json) console.log(json());
    else {
        const once = list.filter((w) => w.times === 1).length;
        const described = list.filter((w) => w.onlyInDescriptions).length;
        console.log(
            `${plural(list.length, "different word")} in ${plural(times, "running word")} from ${plural(new Set(texts.map((t) => t.book)).size, "book")}. ${once} occur once.`,
        );
        if (described)
            console.log(
                `${described} are only in picture descriptions, which readers do not see. Tell the person that they are counted, or leave them out with --no-descriptions.`,
            );
        console.log(describeMarks(marks));
        if (!options.out) {
            const often = [...list]
                .sort((a, b) => b.times - a.times)
                .slice(0, 40);
            console.log(
                `Most frequent: ${often.map((w) => `${w.word} ${w.times}`).join(", ")}\nUse --out <file.xlsx> for the whole list.`,
            );
        }
    }
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

await runTool(import.meta.url, kUsage, kTextOptions, main);
