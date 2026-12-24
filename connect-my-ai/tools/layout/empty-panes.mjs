#!/usr/bin/env node
// Lists the empty panes in books, with what is on each side of them and how large they are.
// It only reads the books. It needs Node 20 or later and no installation.

import { plural, runTool } from "../lib/command.mjs";
import { readBooks } from "../lib/books.mjs";
import { themeOf } from "../lib/theme.mjs";
import { kEmpty, neighbors, readAreas } from "./panes.mjs";

const kUsage = `Lists the empty panes of the pages in books: what holds nothing that shows. It only reads, and it does not judge.

  node empty-panes.mjs <collection or book>... [--details] [--json]

For each pane: what it holds, what is on each side of it (picture, text, page edge), how thick it is, and
how much of the page it takes, in percent. A pane holds one of these:
${kEmpty.map((k) => `  ${k}`).join("\n")}
"Hidden text" is text in a language that does not show: the pane looks empty and is not.

The way to a pane is in letters: BL is the left (L) part of the bottom (B) pane.

  --details   every pane on a line of its own, and not only the counts for each book
  --json      everything, for a program to read

Front and back matter is left out, since Bloom builds it. The book's theme is there because it decides how
much space Bloom puts around pictures and text by itself; FORECAST marks what Bloom will probably give a book
that has no theme yet. Exit code: 0 done, 1 when something could not be read.`;

/** Every empty pane on a book's own pages. */
export function emptyPanes(book) {
    const panes = book.pages
        .filter((page) => !page.isMatter)
        .flatMap((page) => {
            const areas = readAreas(page.node);
            return areas
                .filter((a) => kEmpty.includes(a.kind))
                .map((area) => {
                    const [one, two] = area.path
                        ? neighbors(area, areas)
                        : [["page edge"], ["page edge"]];
                    return {
                        page: page.name,
                        pageId: page.id,
                        pane: area.path,
                        panesOnPage: areas.length,
                        holds: area.kind,
                        ...(area.detail ? { languages: area.detail } : {}),
                        direction: area.isUpAndDown
                            ? "above and below"
                            : "left and right",
                        sides: [one, two],
                        thickness: Number(
                            (area.isUpAndDown
                                ? area.height
                                : area.width
                            ).toFixed(1),
                        ),
                        percentOfPage: Number(
                            ((area.width * area.height) / 100).toFixed(1),
                        ),
                    };
                });
        });
    return {
        name: book.name,
        folder: book.folder,
        theme: themeOf(book.folder, book.collection),
        panes,
    };
}

const sidesText = (p) => {
    const [one, two] = p.sides.map((s) => s.join(" and ") || "?");
    return p.direction === "above and below"
        ? `${one} above, ${two} below`
        : `${one} left, ${two} right`;
};

const tally = (list, keyOf) => {
    const counts = new Map();
    for (const item of list)
        counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
};

function describe({ name, theme, panes }, details) {
    const look = `theme ${theme.theme}${theme.isForecast ? ` (FORECAST, ${theme.sure}: ${theme.why})` : ""}`;
    const lines = details
        ? panes.map(
              (p) =>
                  `${p.page}, pane ${p.pane || "(the whole page)"}: ${p.holds}${p.languages ? ` (${p.languages})` : ""}; ${sidesText(p)}; ${p.thickness}% thick, ${p.percentOfPage}% of the page`,
          )
        : tally(panes, (p) => `${p.holds}; ${sidesText(p)}`).map(
              ([key, count]) => {
                  const sizes = panes
                      .filter((p) => `${p.holds}; ${sidesText(p)}` === key)
                      .map((p) => p.thickness);
                  return `${count} x ${key}; ${Math.min(...sizes)} to ${Math.max(...sizes)}% thick`;
              },
          );
    return [
        `== ${name}: ${plural(panes.length, "empty pane")}; ${look}`,
        ...lines.map((l) => `   ${l}`),
    ].join("\n");
}

function main(given, options) {
    const { books, problems } = readBooks(given);
    const found = books.map(emptyPanes);
    const withPanes = found.filter((b) => b.panes.length);
    if (options.json)
        console.log(JSON.stringify({ books: found, problems }, null, 1));
    else {
        for (const book of withPanes)
            console.log(describe(book, options.details));
        const panes = withPanes.flatMap((b) => b.panes);
        console.log(
            `\n${plural(panes.length, "empty pane")} in ${withPanes.length} of ${plural(books.length, "book")}`,
        );
        for (const [key, count] of tally(
            panes,
            (p) => `${p.holds}; ${sidesText(p)}`,
        ))
            console.log(`  ${count} x ${key}`);
        if (withPanes.length) console.log("Books with empty panes, by theme:");
        for (const [key, count] of tally(
            withPanes,
            (b) => b.theme.theme + (b.theme.isForecast ? " (forecast)" : ""),
        ))
            console.log(`  ${count} ${key}`);
    }
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

await runTool(import.meta.url, kUsage, { details: { type: "boolean" } }, main);
