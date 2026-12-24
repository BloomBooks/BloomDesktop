#!/usr/bin/env node
// Lists the empty panes in books, with what is on each side of them, and suggests what to do with each.
// It only reads the books. It needs Node 20 or later and no installation.

import {
    plural,
    runTool,
    ToolError,
    writeOutput,
} from "../../tools/lib/command.mjs";
import { readBooks } from "../../tools/lib/books.mjs";
import { themeOf } from "../../tools/lib/theme.mjs";
import {
    hasOwnSpace,
    kEmpty,
    neighbors,
    pathWithout,
    readAreas,
    touching,
} from "../../tools/lib/panes.mjs";

const kUsage = `Lists the empty panes ("blank strips") in books, and sorts them. It only reads.

  node plan-panes.mjs <collection or book>... [--only <place>]... [--plan <plan.json>] [--details] [--json]

For each pane: what is on each side (picture, text, page edge), how much of the page it takes, and a
suggestion with its reason:
  remove   it only makes space, and Bloom's theme gives that space by itself
  ask      it may be there for a reason, or the page will look crowded without it
  keep     removing it loses something: hidden text, an unfinished page, or the only margin that text has
A SUGGESTION COMES FROM THE FILE ALONE AND CAN BE WRONG. Only a trial shows how a page will look: copy the
books elsewhere, remove there with remove-panes.mjs, run tools/pictures/check-fit.mjs with --before, and
look at pages.

  --only <place>       only the panes at this place, in the words of the list, such as
                       "between picture and text". May be repeated. All others become "keep". Use it when
                       the person spoke of one kind.
  --plan <plan.json>   write the list for remove-panes.mjs, which takes out what has "suggest": "remove".
                       First change "suggest" where the person decides otherwise.
  --details            every pane on a line of its own, not only the counts for each book
  --json               print everything as JSON

Front and back matter is left out, since Bloom builds it. A theme marked as a forecast is what Bloom will
probably give a book that has none yet. Exit code: 0 done, 1 when something could not be read.`;

const kSliver = 0.6; // percent of the page: too thin to see
const kLarge = 15; // percent of the page: more than a strip
const isPictureLike = (kinds) => kinds.some((k) => /picture|video/.test(k));
const isTextLike = (kinds) => kinds.some((k) => /text/.test(k));
const isEdge = (kinds) => kinds.includes("page edge");

/** Where a strip is, in words. */
function describePlace([one, two]) {
    const pair = (test1, test2) =>
        (test1(one) && test2(two)) || (test1(two) && test2(one));
    if (pair(isPictureLike, isTextLike)) return "between picture and text";
    if (pair(isEdge, isPictureLike)) return "page edge, beside a picture";
    if (pair(isEdge, isTextLike)) return "page edge, beside text";
    if (isTextLike(one) && isTextLike(two)) return "between two texts";
    if (isPictureLike(one) && isPictureLike(two)) return "between two pictures";
    if (isTextLike([...one, ...two])) return "beside text and an empty pane";
    return "beside other empty panes";
}

/** The suggestion for one empty area: { suggest, why }. */
export function judge(area, place, theme) {
    const remove = (why) => ({ suggest: "remove", why });
    const ask = (why) => ({ suggest: "ask", why });
    const keep = (why) => ({ suggest: "keep", why });
    if (!area.path) return keep("the whole page is one empty area");
    if (area.kind === "hidden text")
        return keep(
            `it holds text in a language that does not show: ${area.detail}`,
        );
    if (
        area.kind === "empty picture box" ||
        area.kind === "empty video or activity box"
    )
        return keep(`an ${area.kind}: the page may be unfinished`);
    const thickness = area.isUpAndDown ? area.height : area.width;
    if (area.kind === "empty text box")
        return thickness > kLarge
            ? keep(
                  "a large text box with no text in any language: it may wait for a translation or an answer",
              )
            : ask(
                  "a text box with no text in any language: perhaps a spacer, perhaps waiting for a translation",
              );
    if (thickness < kSliver) return remove("too thin to see");
    if (thickness > kLarge)
        return ask(
            "a large blank area: without it, what is beside it grows much bigger",
        );
    if (place === "page edge, beside text")
        return area.isUpAndDown
            ? ask(
                  "it may be the only margin between the text and the edge of the page. Try it on a copy, and measure",
              )
            : keep(
                  "a strip at the side of text is often the only margin that the text has",
              );
    if (place === "beside text and an empty pane")
        return ask("it may put the text in its place on the page");
    if (place === "between two texts") return ask("it keeps two texts apart");
    if (place === "between picture and text" && theme.theme !== "default")
        return ask(
            `with the theme ${theme.theme}${theme.isForecast ? " (a forecast)" : ""}, Bloom puts almost no space there, so the text would nearly touch the picture`,
        );
    return remove("it only makes space");
}

const kBetween = "between picture and text";

/**
 * Bloom's page stylesheet gives a text its own space only in some places of a page (see hasOwnSpace). So a
 * strip that was to go becomes a question when the text beside it would have no space without it.
 */
function askWhereNoSpace(panes, areas) {
    const going = panes
        .filter((p) => p.suggest === "remove")
        .map((p) => p.pane);
    return panes.map((pane) => {
        if (pane.suggest !== "remove" || pane.place !== kBetween) return pane;
        const area = areas.find((a) => a.path === pane.pane);
        const texts = touching(area, areas).filter((a) => a.kind === "text");
        // Without this one alone, and without all that are to go.
        const isSafe = [[pane.pane], going].every((gone) =>
            texts.every((t) => hasOwnSpace(pathWithout(t.path, gone, areas))),
        );
        return isSafe
            ? pane
            : {
                  ...pane,
                  suggest: "ask",
                  why: "Bloom gives the text beside it no space of its own there, as for a heading that stands between the picture and a paragraph. Without the strip the text would nearly touch the picture",
              };
    });
}

/** Every empty area of a book's own pages, with a suggestion. */
export function emptyPanes(book, only) {
    const theme = themeOf(book.folder, book.collection);
    const panes = book.pages.flatMap((page) => {
        if (page.isMatter) return [];
        const areas = readAreas(page.node);
        const found = areas
            .filter((a) => kEmpty.includes(a.kind))
            .map((area) => {
                const sides = area.path
                    ? neighbors(area, areas)
                    : [["page edge"], ["page edge"]];
                const place = area.path
                    ? describePlace(sides)
                    : "the whole page";
                return {
                    book: book.name,
                    page: page.name,
                    pageId: page.id,
                    pane: area.path,
                    // So that remove-panes.mjs can tell a page that changed from one that is done.
                    panesOfPage: areas.map((a) => `${a.path} ${a.kind}`),
                    holds: area.kind,
                    place,
                    [area.isUpAndDown ? "above" : "left"]:
                        sides[0].join(" and "),
                    [area.isUpAndDown ? "below" : "right"]:
                        sides[1].join(" and "),
                    percentOfPage: Number(
                        ((area.width * area.height) / 100).toFixed(1),
                    ),
                    thickness: Number(
                        (area.isUpAndDown ? area.height : area.width).toFixed(
                            1,
                        ),
                    ),
                    ...judge(area, place, theme),
                };
            });
        return askWhereNoSpace(found, areas).map((p) =>
            !only || only.includes(p.place)
                ? p
                : {
                      ...p,
                      suggest: "keep",
                      why: "not a place named with --only",
                  },
        );
    });
    return { name: book.name, folder: book.folder, theme, panes };
}

const tally = (list, keyOf) => {
    const counts = new Map();
    for (const item of list)
        counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
};

function describe(books, details) {
    const lines = [];
    for (const b of books) {
        const { theme, isForecast, sure, why } = b.theme;
        lines.push(
            `== ${b.name}: ${plural(b.panes.length, "empty pane")}; theme ${theme}${isForecast ? ` (FORECAST, ${sure}: ${why})` : ""}`,
        );
        if (details)
            for (const p of b.panes) {
                const sides =
                    p.above === undefined
                        ? `${p.left} | ${p.right}`
                        : `${p.above} / ${p.below}`;
                lines.push(
                    `   ${p.suggest}  ${p.page}, pane ${p.pane || "(whole page)"}, ${p.thickness}% thick, ${p.percentOfPage}% of the page, holds ${p.holds}, between ${sides}: ${p.why}`,
                );
            }
        else
            for (const [key, count] of tally(
                b.panes,
                (p) => `${p.suggest}  ${p.place}, ${p.holds}: ${p.why}`,
            ))
                lines.push(`   ${count} x ${key}`);
    }
    return lines;
}

function main(given, options) {
    const { books, problems } = readBooks(given);
    const everything = books.map((b) => emptyPanes(b));
    const places = new Set(
        everything.flatMap((b) => b.panes).map((p) => p.place),
    );
    const unknown = (options.only ?? []).filter((o) => !places.has(o));
    if (unknown.length)
        throw new ToolError(
            `There is no empty pane at the place "${unknown.join('", "')}". The places are: ${[...places].join("; ")}`,
        );
    const found = options.only
        ? books.map((b) => emptyPanes(b, options.only))
        : everything;
    const panes = found.flatMap((b) => b.panes);
    const withPanes = found.filter((b) => b.panes.length);
    if (options.plan) {
        const plan = {
            note: "remove-panes.mjs takes out the panes that have suggest: remove",
            panes,
        };
        console.error(
            `Wrote ${writeOutput(options.plan, JSON.stringify(plan, null, 1))}`,
        );
    }
    if (options.json)
        console.log(JSON.stringify({ books: found, problems }, null, 1));
    else {
        for (const line of describe(withPanes, options.details))
            console.log(line);
        console.log(
            `\n${plural(panes.length, "empty pane")} in ${withPanes.length} of ${plural(books.length, "book")}:`,
        );
        for (const [key, count] of tally(
            panes,
            (p) => `${p.suggest}: ${p.place}`,
        ))
            console.log(`  ${count} ${key}`);
        console.log(
            "These are suggestions from the files alone. Rehearse on a scratch copy, and look at the pages.",
        );
        console.log("Books with empty panes, by theme:");
        for (const [key, count] of tally(
            withPanes,
            (b) => b.theme.theme + (b.theme.isForecast ? " (forecast)" : ""),
        ))
            console.log(`  ${count} ${key}`);
    }
    for (const problem of problems) console.error(`Not read: ${problem}`);
    return problems.length ? 1 : 0;
}

await runTool(
    import.meta.url,
    kUsage,
    {
        plan: { type: "string" },
        only: { type: "string", multiple: true },
        details: { type: "boolean" },
    },
    main,
);
