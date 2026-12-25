// The text of one language across books, for the tools in this folder and for skills/find-misspellings.

import path from "node:path";
import { plural, ToolError, writeOutput } from "../lib/command.mjs";
import { kKinds, readBooks } from "../lib/books.mjs";
import { countWords, kUsualMarks, splitWords } from "../lib/words.mjs";
import { makeXlsx } from "../lib/xlsx.mjs";

/** Options that these tools share. */
export const kTextOptions = {
    lang: { type: "string" },
    out: { type: "string" },
    "no-descriptions": { type: "boolean" },
    "front-back": { type: "boolean" },
    "shown-only": { type: "boolean" },
    marks: { type: "string" },
};

export const kTextHelp = `  --lang <tag>          the language, such as snk. Without it, the tool lists the languages in the books.
  --no-descriptions     leave out the descriptions of pictures, which are read aloud but not printed
  --front-back          include the front and back matter (credits, thanks), which is otherwise left out.
                        The title is always included, once for each book.
  --shown-only          only text that shows on the page, not that of hidden languages`;

/** The wanted paragraphs: { problems, texts }, where each text also has its `book`, the name, with the place where two books share it. */
export function readTexts(given, options) {
    const { books, problems } = readBooks(given, ({ name, folder, texts }) => ({
        name,
        folder,
        texts,
    }));
    // Books of two collections can have one name, and a list tells books apart by it.
    const names = books.map((b) => b.name);
    for (const book of books)
        if (names.filter((n) => n === book.name).length > 1)
            book.name += ` (in ${path.dirname(book.folder)})`;
    if (!options.lang)
        throw new ToolError(
            `Choose a language with --lang.\n${languagesIn(books)}`,
        );
    const isWanted = (t) =>
        t.lang === options.lang &&
        (t.kind !== kKinds.description || !options["no-descriptions"]) &&
        (t.kind !== kKinds.matter || options["front-back"]) &&
        (!options["shown-only"] || t.shown !== false);
    const texts = books.flatMap((b) =>
        b.texts.filter(isWanted).map((t) => ({ book: b.name, ...t })),
    );
    if (!texts.length)
        throw new ToolError(
            `These books have no text in "${options.lang}".\n${languagesIn(books)}`,
        );
    return { problems, texts };
}

function languagesIn(books) {
    const counts = new Map();
    for (const book of books)
        for (const t of book.texts) {
            const count = counts.get(t.lang) ?? {
                words: 0,
                matter: 0,
                books: new Set(),
            };
            if (t.kind === kKinds.matter) count.matter += countWords(t.text);
            else {
                count.words += countWords(t.text);
                count.books.add(book.name);
            }
            counts.set(t.lang, count);
        }
    const lines = [...counts]
        .sort(([, a], [, b]) => b.words - a.words || b.matter - a.matter)
        .map(
            ([lang, c]) =>
                `  ${lang}: ${c.words} words in ${plural(c.books.size, "book")}${c.matter ? `, and ${c.matter} in front and back matter` : ""}`,
        );
    return `Languages in these ${plural(books.length, "book")}:\n${lines.join("\n")}`;
}

/** The words of a paragraph in order, as [{ word, form, at, source }], where `source` is the paragraph. */
export const wordsOf = (text, options) =>
    splitWords(text.text, {
        marks: options.marks ?? kUsualMarks,
        lang: options.lang,
    }).map((w) => ({
        ...w,
        source: text,
    }));

/** A place, as a person finds it: "page 4", "page 4 (picture description)", "title". */
export const placeOf = (t) =>
    t.kind === kKinds.description ? `${t.page} (picture description)` : t.page;

/**
 * Writes what a tool found where the caller wants it: `json` into a .json file, and into any other a spreadsheet
 * with a row for each of `items`. Each of `columns` is { title, width, value }. Returns the path.
 */
export const writeList = (file, { json, name, columns, items }) =>
    writeOutput(
        file,
        /\.json$/i.test(file)
            ? json
            : makeXlsx([
                  {
                      name,
                      columns,
                      rows: items.map((i) => columns.map((c) => c.value(i))),
                  },
              ]),
    );

const kBetweenLetters =
    /[\p{L}\p{M}]([^\p{L}\p{M}\s\u200C\u200D])(?=[\p{L}\p{M}])/gu;
/** Marks found between two letters, with how often and one example, since they decide what a word is. */
export function marksInside(texts, marks = kUsualMarks) {
    const found = new Map();
    for (const { text } of texts) {
        const nfc = text.normalize("NFC");
        for (const m of nfc.matchAll(kBetweenLetters)) {
            if (!found.has(m[1])) {
                const example = nfc
                    .slice(Math.max(0, m.index - 12), m.index + 14)
                    .split(/\s+/)
                    .find((w) => w.includes(m[1]));
                found.set(m[1], {
                    mark: m[1],
                    times: 0,
                    joins: marks.includes(m[1]),
                    example,
                });
            }
            found.get(m[1]).times++;
        }
    }
    return [...found.values()].sort((a, b) => b.times - a.times);
}

export function describeMarks(marks) {
    if (!marks.length) return "No marks stand between letters.";
    return [
        "Marks between two letters. If you are not sure which belong to words, ask the person. Change with --marks:",
        ...marks.map(
            (m) =>
                `  ${m.mark}  ${plural(m.times, "time")}, ${m.joins ? "taken as part of the word" : "taken as the end of a word"}, as in ${m.example}`,
        ),
    ].join("\n");
}
