#!/usr/bin/env node
// Looks for possible misspellings in a language that you do not know, and makes a page on which a
// speaker answers. It only reads the books. It needs Node 20 or later and no installation.

import fs from "node:fs";
import {
    numberOption,
    plural,
    runTool,
    ToolError,
    writeOutput,
} from "../../tools/lib/command.mjs";
import { findSuspects } from "./suspects.mjs";
import { kLabels, makePage } from "./suspects-page.mjs";
import {
    kTextHelp,
    kTextOptions,
    readTexts,
} from "../../tools/text/words-of-books.mjs";

const kUsage = `Looks for words that may be misspelled, in a language that nobody here knows. It only reads the books.

  node find-suspects.mjs <book or collection>... --lang <tag> --out <suspects.json>
  node find-suspects.mjs --from <suspects.json> [--only 1,2,5] --page <page.html>

The evidence is in the books themselves: the same phrase or the same book with a word written in two ways,
two words that differ by one letter or by a doubled one (also after taking off the endings that it learned
from the books), a missing or extra space, a word twice, a letter three times in a row, letters of two
alphabets in one word. A difference that many words share is taken for grammar.

You choose. The list is a start, not the result: read the suspects with their sentences, drop those that
look like grammar or like two different words, and show the person 20 or 30. In the JSON you may change
"why", "group" and the order, delete entries, and translate "labels". Then make the page from it.

${kTextHelp}
  --marks <characters>  the marks that belong to a word between two letters. Usually "'’‘-".
  --most <n>            keep this many suspects, the strongest (40)
  --out <file.json>     write the suspects for you to choose from
  --from <file.json>    read them again
  --only <numbers>      with --from: only these suspects and choices, such as 1,4,7,A
  --page <file.html>    write the numbered page for the person. It can be ticked on the screen, and its
                        button copies the answers; or it can be printed.
  --json                print the suspects as JSON

"first" marks the stronger suspects and "less sure" the others. Exit code: 0 done, 1 when something could
not be read.`;

const kStrong = 2.4;
const kMostChoices = 8;

function find(given, options) {
    const { problems, texts } = readTexts(given, options);
    const found = findSuspects(texts, options);
    const suspects = found.suspects
        .slice(0, numberOption(options, "most", 40))
        .map((s, i) => ({
            id: String(i + 1),
            group: s.score >= kStrong ? "first" : "less sure",
            ...s,
            score: Number(s.score.toFixed(1)),
        }));
    const choices = found.choices.slice(0, kMostChoices).map((c, i) => ({
        id: String.fromCharCode(65 + i),
        ...c,
        score: Number(c.score.toFixed(1)),
    }));
    const result = {
        lang: options.lang,
        runningWords: found.runningWords,
        differentWords: found.differentWords,
        suspectsFound: found.suspects.length,
        labels: kLabels,
        suspects,
        choices,
        endings: found.endings,
    };
    return { result, problems };
}

function readAgain(file, only) {
    let result;
    try {
        result = JSON.parse(
            fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""),
        );
    } catch (error) {
        throw new ToolError(`Cannot read ${file}: ${error.message}`);
    }
    if (only) {
        const wanted = only.split(",").map((x) => x.trim().toUpperCase());
        const known = [...result.suspects, ...result.choices].map((x) => x.id);
        const unknown = wanted.filter((id) => !known.includes(id));
        if (unknown.length)
            throw new ToolError(
                `There is no number ${unknown.join(", ")} in ${file}`,
            );
        for (const list of ["suspects", "choices"])
            result[list] = result[list].filter((x) => wanted.includes(x.id));
    }
    return { result, problems: [] };
}

function describe({ suspects, choices, endings, ...r }) {
    const sentence = (u) =>
        `${u.before}[${u.word}]${u.after}`.replaceAll("\n", " / ");
    const lines = suspects.flatMap((s) => [
        `${s.id}. ${s.word}  (${s.kind}, ${s.group}, ${s.score}${s.here.some((u) => u.recording === "yes") ? ", recorded" : ""})  ${s.why}`,
        ...s.here.map(
            (u) => `     here:  ${sentence(u)}  - ${u.book}, ${u.page}`,
        ),
        ...s.there.map(
            (u) => `     there: ${sentence(u)}  - ${u.book}, ${u.page}`,
        ),
    ]);
    const side = (x) => `${x.forms.join(", ")} (${x.times})`;
    const parts = [
        `${r.runningWords} words, ${r.differentWords} different. ${plural(suspects.length, "suspect")} of ${r.suspectsFound}, the strongest first:`,
        ...lines,
        choices.length
            ? "\nWritten in two ways, both often. This is for the person to decide:"
            : "",
        ...choices.map(
            (c) => `${c.id}. ${side(c.one)}  or  ${side(c.other)}  ${c.why}`,
        ),
        endings.length
            ? "\nTaken for endings, and so left out. Ask whether that is right:"
            : "",
        ...endings.map(
            (e) =>
                `  ${e.change}: ${plural(e.words, "word")}, such as ${e.examples.join("; ")}`,
        ),
    ];
    return parts.filter(Boolean).join("\n");
}

function main(given, options) {
    const { result, problems } = options.from
        ? readAgain(options.from, options.only)
        : find(given, options);
    if (options.out)
        console.error(
            `Wrote ${writeOutput(options.out, JSON.stringify(result, null, 1))}`,
        );
    if (options.page) {
        console.error(`Wrote ${writeOutput(options.page, makePage(result))}`);
        if (result.suspects.length > 30)
            console.error(
                `${result.suspects.length} suspects are many for a person to read. Choose 20 or 30 with --from and --only.`,
            );
    }
    if (options.json) console.log(JSON.stringify(result, null, 1));
    else if (!options.page) console.log(describe(result));
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

const kOptions = {
    ...kTextOptions,
    from: { type: "string" },
    only: { type: "string" },
    page: { type: "string" },
    most: { type: "string" },
};
await runTool(import.meta.url, kUsage, kOptions, main);
