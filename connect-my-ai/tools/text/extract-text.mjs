#!/usr/bin/env node
// Lists all the text of one language across books, with where each piece is.
// It only reads the books. It needs Node 20 or later and no installation.

import { plural, runTool, writeOutput } from "../lib/command.mjs";
import { countWords } from "../lib/words.mjs";
import { makeXlsx } from "../lib/xlsx.mjs";
import {
    kTextHelp,
    kTextOptions,
    placeOf,
    readTexts,
} from "./words-of-books.mjs";

const kUsage = `Lists all the text of one language across books. It only reads them.

  node extract-text.mjs <book or collection>... --lang <tag> [--out <file.xlsx or file.json>] [--json]

One line for each paragraph: book, page, kind of text, whether it shows, whether it has a recording.
Without --out it prints the text, book by book, for you to read. Up to some 20,000 words, do read it all:
you will see things that no count shows.

${kTextHelp}
  --out <file>          write a spreadsheet (.xlsx) or .json. Not .csv: Excel splits a .csv in different
                        ways in different countries.
  --json                print the same as JSON

Recording: "yes", "some" (of its sentences), "none yet" (marked for recording, but there is no sound
file) or "not marked". Exit code: 0 done, 1 when something could not be read.`;

const yesOrNo = (value) => (value ? "yes" : "no");
const kColumns = [
    { title: "Book", width: 30, value: (t) => t.book },
    { title: "Page", width: 16, value: (t) => t.page },
    { title: "Kind", width: 18, value: (t) => t.kind },
    {
        title: "Shows on the page",
        width: 12,
        value: (t) => (t.shown === undefined ? "" : yesOrNo(t.shown)),
    },
    { title: "Recording", width: 12, value: (t) => t.recording },
    { title: "Text", width: 90, value: (t) => t.text },
    { title: "Words", width: 8, value: (t) => countWords(t.text) },
    { title: "Page id", width: 38, value: (t) => t.pageId },
];

function main(given, options) {
    const { problems, texts } = readTexts(given, options);
    const words = texts.reduce((sum, t) => sum + countWords(t.text), 0);
    const total = `${plural(texts.length, "paragraph")}, ${plural(words, "word")} in "${options.lang}" from ${plural(new Set(texts.map((t) => t.book)).size, "book")}`;
    const json = () =>
        JSON.stringify({ lang: options.lang, words, texts, problems }, null, 1);
    if (options.out) {
        const content = /\.json$/i.test(options.out)
            ? json()
            : makeXlsx([
                  {
                      name: `Text ${options.lang}`,
                      columns: kColumns,
                      rows: texts.map((t) => kColumns.map((c) => c.value(t))),
                  },
              ]);
        console.error(`${total}: ${writeOutput(options.out, content)}`);
    }
    if (options.json) console.log(json());
    else if (!options.out) {
        let book;
        let place;
        for (const t of texts) {
            if (t.book !== book) console.log(`== ${t.book}`);
            if (t.book !== book || placeOf(t) !== place)
                console.log(`-- ${placeOf(t)}`);
            book = t.book;
            place = placeOf(t);
            console.log(t.text);
        }
        console.log(`\n${total}.`);
    }
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

const { marks: _marks, ...kOptions } = kTextOptions;
await runTool(import.meta.url, kUsage, kOptions, main);
