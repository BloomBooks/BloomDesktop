#!/usr/bin/env node
// Takes empty panes out of books, as "Change Layout" does. It changes nothing without --write.
// It needs Node 20 or later and no installation.

import fs from "node:fs";
import path from "node:path";
import { plural, runTool, ToolError } from "../../tools/lib/command.mjs";
import {
    all,
    applyEdits,
    attr,
    bookFile,
    findBooks,
    has,
    layoutAgainEdit,
    parseBook,
} from "../../tools/lib/books.mjs";
import {
    isBare,
    readAreas,
    thicknessOf,
    withoutPanes,
} from "../../tools/lib/panes.mjs";

const kUsage = `Takes empty panes out of books, by a plan that plan-panes.mjs made. A dry run unless you say --write.

  node remove-panes.mjs <collection or book> <plan.json> [--books <name>]... [--write] [--json]

It removes the panes whose "suggest" in the plan is "remove", and nothing else. It replaces each split by
what its other pane holds, so no text, picture or recording changes. It refuses a pane that is not empty.
A page where the plan is carried out already is counted as done, so you can run the same plan on two or three
books first, and then on all. A page that has changed in any other way since the plan was made is skipped.

In every book that it changes, it sets pageLayoutUpdateLevel to -1, which tells Bloom 6.5 and later to lay
out the pages again. Bloom 6.4 does that only for each page that somebody opens in the Edit tab.

  --books <name>   only this book (its folder name). May be repeated. Use it for the first two or three.
  --write          change the books. First save a copy: tools/snapshot/snapshot.mjs take
  --json           print what was done, or would be, as JSON

Exit code: 0 done, now or already; 1 when a page was skipped or something could not be read.`;

/** The change to one book: { html, removed, problems, done }, where `done` counts the pages that need nothing more. */
function removePanes(html, panes) {
    const document = parseBook(html, true);
    const pages = new Map(
        all(document, (n) => has(n, "bloom-page")).map((n) => [
            attr(n, "id"),
            n,
        ]),
    );
    const edits = [];
    const removed = [];
    const problems = [];
    let done = 0;
    for (const [pageId, wanted] of groupByPage(panes)) {
        const page = pages.get(pageId);
        const areas = page && readAreas(page);
        const name = wanted[0].page;
        const planned = wanted[0].panesOfPage;
        const kindOf = (text) => text.slice(text.indexOf(" ") + 1);
        const left = planned
            .filter((p) => !wanted.some((w) => p.startsWith(`${w.pane} `)))
            .map(kindOf);
        if (areas && `${areas.map((a) => a.kind)}` === `${left}`) {
            done++;
            continue;
        }
        if (!areas || areas.length !== planned.length) {
            problems.push(
                `${name}: not as in the plan${areas ? `, it has ${areas.length} panes and not ${planned.length}` : ", the page is gone"}. Skipped. Make a new plan for this book`,
            );
            continue;
        }
        const full = wanted.filter((p) => {
            const area = areas.find((a) => a.path === p.pane);
            return (
                !area?.path || !(isBare(area) || area.kind === "empty text box")
            );
        });
        if (full.length) {
            problems.push(
                `${name}: pane ${full.map((p) => p.pane || "(whole page)").join(", ")} is not empty. Skipped the page`,
            );
            continue;
        }
        // The suggestion was made for what lay beside each pane, and for a strip as thin as it was.
        const isAsPlanned =
            `${areas.map((a) => `${a.path} ${a.kind}`)}` === `${planned}` &&
            wanted.every(
                (p) =>
                    Number(
                        thicknessOf(
                            areas.find((a) => a.path === p.pane),
                        ).toFixed(1),
                    ) === p.thickness,
            );
        if (!isAsPlanned) {
            problems.push(
                `${name}: its panes hold something else than in the plan, or have another size. Skipped. Make a new plan for this book`,
            );
            continue;
        }
        const edit = withoutPanes(
            page,
            wanted.map((p) => p.pane),
            html,
        );
        if (!edit) {
            problems.push(
                `${name}: nothing would be left of the page. Skipped`,
            );
            continue;
        }
        edits.push(edit);
        removed.push(...wanted);
    }
    if (edits.length) edits.push(layoutAgainEdit(document));
    return { html: applyEdits(html, edits), removed, problems, done };
}

function groupByPage(panes) {
    const map = new Map();
    for (const p of panes) map.set(p.pageId, [...(map.get(p.pageId) ?? []), p]);
    return map;
}

function main([given, planFile, ...others], options) {
    if (!planFile || others.length) throw new ToolError(kUsage);
    let plan;
    try {
        plan = JSON.parse(
            fs.readFileSync(planFile, "utf8").replace(/^\uFEFF/, ""),
        );
    } catch (error) {
        throw new ToolError(
            `Cannot read the plan ${planFile}: ${error.message}`,
        );
    }
    if (!Array.isArray(plan.panes) || plan.panes.some((p) => !p.panesOfPage))
        throw new ToolError(
            `${planFile} is not a plan. Make one with plan-panes.mjs --plan`,
        );
    const loose = (name) => name.normalize("NFC").toLowerCase();
    const only = options.books?.map(loose);
    const books = findBooks([given]).map((b) => ({
        ...b,
        name: path.basename(b.folder),
    }));
    const unknown =
        only?.filter((n) => !books.some((b) => loose(b.name) === n)) ?? [];
    if (unknown.length)
        throw new ToolError(
            `There is no book folder called ${unknown.join(", ")}`,
        );

    const outcome = [];
    for (const { folder, name } of books) {
        if (only && !only.includes(loose(name))) continue;
        const panes = plan.panes.filter(
            (p) => p.book === name && p.suggest === "remove",
        );
        if (!panes.length) continue;
        const file = bookFile(folder);
        const before = fs.readFileSync(file, "utf8"); // with its byte-order mark, which stays
        const { html, removed, problems, done } = removePanes(before, panes);
        if (options.write && removed.length) fs.writeFileSync(file, html);
        outcome.push({
            book: name,
            removed: removed.length,
            pages: new Set(removed.map((p) => p.pageId)).size,
            pagesAlreadyDone: done,
            problems,
        });
    }
    const total = outcome.reduce((sum, b) => sum + b.removed, 0);
    const skipped = outcome.flatMap((b) => b.problems);
    if (options.json)
        console.log(
            JSON.stringify(
                { written: !!options.write, panes: total, books: outcome },
                null,
                1,
            ),
        );
    else {
        for (const b of outcome) {
            console.log(
                `${b.book}: ${plural(b.removed, "pane")} on ${plural(b.pages, "page")}${b.pagesAlreadyDone ? `; already done: ${plural(b.pagesAlreadyDone, "page")}` : ""}`,
            );
            for (const problem of b.problems) console.log(`   ${problem}`);
        }
        const changed = outcome.filter((b) => b.removed).length;
        console.log(
            options.write && total
                ? `\nRemoved ${plural(total, "pane")} from ${plural(changed, "book")}. Now: snapshot.mjs done, validate-book.mjs, compare-books.mjs --expect-no-text-change --expect-no-picture-change --expect-no-audio-change, and pictures/check-fit.mjs --before "<collection>@<snapshot>".`
                : `\n${options.write ? "Nothing to remove" : `Would remove ${plural(total, "pane")} from ${plural(changed, "book")}`}. Nothing was written.${options.write ? "" : " Add --write to do it."}`,
        );
    }
    return skipped.length ? 1 : 0;
}

await runTool(
    import.meta.url,
    kUsage,
    { books: { type: "string", multiple: true }, write: { type: "boolean" } },
    main,
);
