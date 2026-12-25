#!/usr/bin/env node
// Says what a job changed in a book or a collection: its text, pictures, recordings, pages and
// layout. Run it without arguments for help. It needs Node 20 or later and no installation.

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { SnapshotError } from "../snapshot/snapshot.mjs";
import { compareBooks } from "./book-diff.mjs";
import { CompareError, looseName, pairBooks } from "./book-folders.mjs";
import { openCurrentThroughSnapshots, openSide } from "./sides.mjs";

const kUsage = `Says what changed in Bloom books between two states.

  node compare-books.mjs <before> <after>
  node compare-books.mjs "<collection>@<snapshot>"      (that snapshot, and the collection as it is now)

<before> and <after> are each a book folder, a collection folder, or "<collection>@<snapshot>", where
the snapshot is a number from "snapshot.mjs list", or "latest".

  --expect-no-text-change      Exit with 3 if any wording was removed, added, changed or moved.
  --expect-no-picture-change   Exit with 3 if any picture, or its copyright, changed. A picture that
                               only got more or less room on the page does not count.
  --expect-no-audio-change     Exit with 3 if any recording, sound or video changed, or no longer
                               matches its text.
  --expect-only-added-pages    Exit with 3 if anything on the pages that were there before changed: text,
                               pictures, recordings, layout, or a page removed or moved.
  --book <folder name>         Compare only this book. May be repeated.
  --summary                    Print only the summary, and not what changed in each book.
  --all                        Show every difference. Otherwise each list is cut to 12, and books in
                               which only the layout or files changed get one line each.
  --json                       Everything, for a program to read.

It reads the credits (artist, copyright, license) that are written on the pages. It does not look inside
the picture files, where Bloom takes them from: after a change to pictures, run pictures/check-credits.mjs.

Exit code: 0 compared, 1 could not compare, 3 an expectation was broken.`;

/** The three things that a person minds losing, and how to find changes to them in a result. */
const kLosses = {
    text: (f) => [...f.text.wording, ...f.text.moved],
    pictures: (f) => f.pictures.changed,
    audio: (f) => f.audio.changed,
};
const kExpectations = {
    ...kLosses,
    "pages that were there before": (f) => {
        const added = new Set(
            f.pages.content
                .filter((p) => p.change === "added")
                .map((p) => p.page),
        );
        return [
            ...Object.values(kLosses)
                .flatMap((find) => find(f))
                .filter(
                    (d) =>
                        !(
                            /^((sound|video|activity) )?added$/.test(
                                d.change,
                            ) && added.has(d.page)
                        ),
                ),
            ...f.pages.content.filter((p) => p.change !== "added"),
            ...f.layout.pages,
        ];
    },
};

export function compare(beforePath, afterPath, { books: onlyBooks = [] } = {}) {
    const before = openSide(beforePath);
    let after;
    if (afterPath) after = openSide(afterPath);
    else {
        const match =
            !fs.existsSync(beforePath) &&
            beforePath.match(/^(.+)@(\d+|latest)$/);
        if (!match)
            throw new CompareError(
                `Give a second folder to compare with ${beforePath}`,
            );
        after = openCurrentThroughSnapshots(match[1]);
    }
    if (onlyBooks.length) {
        const wanted = new Set(onlyBooks.map(looseName));
        const isWanted = (book) => wanted.has(looseName(book.name));
        // A renamed book is wanted under either name.
        const ids = new Set(
            [...before.books, ...after.books].filter(isWanted).map((b) => b.id),
        );
        if (!ids.size)
            throw new CompareError(
                `No book is called ${onlyBooks.join(" or ")}`,
            );
        for (const side of [before, after])
            side.books = side.books.filter(
                (b) => isWanted(b) || (b.id && ids.has(b.id)),
            );
    }
    const { pairs, removed, added } = pairBooks(before, after);
    // Read the changed page files of a snapshot in one go, which is far faster than one by one.
    const changedPages = pairs
        .map(([b, a]) => [b.files.get(b.pageFile), a.files.get(a.pageFile)])
        .filter(([b, a]) => b && a && !b.isSameAs(a));
    before.prefetch(changedPages.map(([b]) => b));
    after.prefetch(changedPages.map(([, a]) => a));

    const results = pairs.map(([b, a]) => {
        const found = compareBooks(b, a);
        return {
            book: a.name,
            ...(b.name === a.name ? {} : { renamedFrom: b.name }),
            changed: hasDifferences(found) || b.name !== a.name,
            ...found,
        };
    });
    results.sort((x, y) => x.book.localeCompare(y.book));
    const outcome = {
        before: before.description,
        after: after.description,
        booksRemoved: removed.map((b) => b.name),
        booksAdded: added.map((b) => b.name),
        books: results.filter((r) => r.changed),
    };
    return { ...outcome, summary: summarize(outcome, pairs.length) };
}

const kPageSize = "page size";

const hasDifferences = (value) => {
    if (Array.isArray(value)) return value.length > 0;
    if (value && typeof value === "object")
        return Object.entries(value).some(
            ([key, v]) => key !== "emptyPanesLeft" && hasDifferences(v),
        );
    return Boolean(value);
};

function summarize(outcome, compared) {
    const { books } = outcome;
    const count = (list) => {
        const sizes = books.map((b) => list(b).length).filter(Boolean);
        return { books: sizes.length, items: sizes.reduce((a, b) => a + b, 0) };
    };
    const total = (pick) => books.reduce((sum, b) => sum + pick(b), 0);
    return {
        booksCompared: compared,
        booksChanged: books.length,
        booksRemoved: outcome.booksRemoved.length,
        booksAdded: outcome.booksAdded.length,
        panesRemoved: total((b) => b.layout.panesRemoved),
        emptyPanesRemoved: total((b) => b.layout.emptyPanesRemoved),
        panesAdded: total((b) => b.layout.panesAdded),
        emptyPanesLeftInChangedBooks: total((b) => b.layout.emptyPanesLeft),
        layoutChanged: count((b) => b.layout.pages),
        textChanged: count(kExpectations.text),
        spacingChanged: count((b) => b.text.spacing),
        formattingChanged: count((b) => b.text.formatting),
        visibilityChanged: count((b) => b.text.visibility),
        picturesChanged: count(kExpectations.pictures),
        picturesPlacedDifferently: count((b) => b.pictures.placed),
        audioChanged: count(kExpectations.audio),
        pagesChanged: count((b) =>
            b.pages.content.filter((p) => p.change !== kPageSize),
        ),
        pageSizeChanged: count((b) =>
            b.pages.content.filter((p) => p.change === kPageSize),
        ),
        stylesChanged: count((b) => b.styles),
        settingsChanged: count((b) => b.settings),
        problems: count((b) => b.problems),
    };
}

/** Which of the named expectations are broken, as sentences. A deleted book breaks them all. */
export function brokenExpectations(outcome, names) {
    return names.flatMap((name) => {
        const broken = outcome.books
            .filter((b) => kExpectations[name](b).length)
            .map((b) => b.book);
        const all = [
            ...broken,
            ...outcome.booksRemoved.map((b) => `${b} (deleted)`),
        ];
        return all.length
            ? [
                  `You expected no change to the ${name}, but there is one in ${all.length} books: ${all.slice(0, 20).join("; ")}${all.length > 20 ? "; ..." : ""}`,
              ]
            : [];
    });
}

// ---------------------------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------------------------

const quote = (text) => (text === undefined ? "" : `"${text}"`);
const change = (d) =>
    d.before !== undefined && d.after !== undefined
        ? `${quote(d.before)} -> ${quote(d.after)}`
        : quote(d.before ?? d.after);
const lang = (d) => (d.lang && d.lang !== "*" ? ` (${d.lang})` : "");
const optional = (text) => (text ? `: ${text}` : "");

/** The changes to pages, with one line for a new page size where many pages have the same. */
function pagesInFewLines(changes) {
    const sizes = new Map();
    for (const d of changes)
        if (d.change === kPageSize)
            sizes.set(d.detail, (sizes.get(d.detail) ?? 0) + 1);
    const isShared = (d) => d.change === kPageSize && sizes.get(d.detail) > 2;
    return [
        ...[...sizes]
            .filter(([, count]) => count > 2)
            .map(([detail, count]) => ({
                page: `${count} pages`,
                change: kPageSize,
                detail,
            })),
        ...changes.filter((d) => !isShared(d)),
    ];
}

/** The headings of a book's report, with how to write one line of each. */
const kSections = [
    ["PROBLEM", (b) => b.problems, (d) => d, true],
    [
        "Text",
        (b) => b.text.wording,
        (d) => `${d.page}${lang(d)} ${d.change}: ${change(d)}`,
        true,
    ],
    [
        "Text moved",
        (b) => b.text.moved,
        (d) => `${d.page}${lang(d)} ${quote(d.text)} to ${d.to}`,
        true,
    ],
    [
        "Text shown or hidden",
        (b) => b.text.visibility,
        (d) => `${d.page}${lang(d)} ${quote(d.text)} ${d.detail}`,
        true,
    ],
    [
        "Pictures",
        (b) => b.pictures.changed,
        (d) => `${d.page}: ${d.picture} ${d.change}${optional(d.detail)}`,
        true,
    ],
    [
        "Recordings, sounds, videos",
        (b) => b.audio.changed,
        (d) =>
            `${d.page}: ${d.recording ?? d.sound ?? d.video ?? d.activity} ${d.change}${optional(d.before !== undefined ? change(d) : d.text && quote(d.text))}${d.detail ? ` (${d.detail})` : ""}`,
        true,
    ],
    [
        "Pages",
        (b) => pagesInFewLines(b.pages.content),
        (d) => `${d.page} ${d.change}${optional(d.detail)}`,
        true,
    ],
    [
        "Styles",
        (b) => b.styles,
        (d) => `${d.selector}: ${d.before} -> ${d.after}`,
        true,
    ],
    [
        "Text formatting only",
        (b) => b.text.formatting,
        (d) => `${d.page}${lang(d)} ${change(d)}`,
    ],
    [
        "Spacing only",
        (b) => b.text.spacing,
        (d) => `${d.page}${lang(d)} ${quote(d.text)}: ${d.detail}`,
    ],
    [
        "Layout",
        (b) => b.layout.pages,
        (d) => `${d.page}: ${d.before} -> ${d.after}`,
    ],
    [
        "Moved, resized or cropped on a picture",
        (b) => b.layout.onPictures,
        (d) => `${d.page}: ${quote(d.what)} ${d.change}`,
    ],
    [
        "Picture size or place",
        (b) => b.pictures.placed,
        (d) => `${d.page}: ${d.picture}, ${d.change}: ${d.detail}`,
    ],
    [
        "Notes on recordings",
        (b) => b.audio.notes,
        (d) => `${d.page ? `${d.page}: ` : ""}${d.change}`,
    ],
    [
        "Front and back matter pages (Bloom makes these)",
        (b) => pagesInFewLines(b.pages.matter),
        (d) => `${d.page} ${d.change}${optional(d.detail)}`,
    ],
    [
        "Settings",
        (b) => b.settings,
        (d) => `${d.file} ${d.field}: ${d.before} -> ${d.after}`,
    ],
    ["Files added", (b) => b.files.added, (d) => d],
    ["Files removed", (b) => b.files.removed, (d) => d],
    ["Files changed", (b) => b.files.changed, (d) => d],
];

export function writeReport(outcome, { all = false, summary = false } = {}) {
    if (summary) return writeSummary(outcome.summary).join("\n");
    const out = [`Before: ${outcome.before}`, `After: ${outcome.after}`, ""];
    const max = all ? Infinity : 12;
    const showEach = (names) =>
        names.slice(0, max === Infinity ? undefined : 40).join("; ") +
        (names.length > 40 && !all ? `; and ${names.length - 40} more` : "");
    if (outcome.booksRemoved.length)
        out.push(`Books that are gone: ${showEach(outcome.booksRemoved)}`, "");
    if (outcome.booksAdded.length)
        out.push(`Books that are new: ${showEach(outcome.booksAdded)}`, "");
    const quiet = [];
    for (const book of outcome.books) {
        const sections = kSections
            .map(([title, pick, write, matters]) => ({
                title,
                items: pick(book),
                write,
                matters,
            }))
            .filter((s) => s.items.length);
        const title = book.renamedFrom
            ? `${book.book} (was ${book.renamedFrom})`
            : book.book;
        const isOneOfMany =
            outcome.books.length > 3 && !sections.some((s) => s.matters);
        if (isOneOfMany && !all) {
            quiet.push(
                `  ${title}: ${sections.map((s) => `${s.title.toLowerCase()} ${s.items.length}`).join(", ") || "only files that Bloom writes by itself, or its folder name"}`,
            );
            continue;
        }
        out.push(`== ${title}`);
        for (const { title: heading, items, write } of sections) {
            out.push(`  ${heading} (${items.length}):`);
            for (const item of items.slice(0, max))
                out.push(`    ${write(item)}`);
            if (items.length > max)
                out.push(
                    `    ... and ${items.length - max} more (--all shows them)`,
                );
        }
        if (!sections.length)
            out.push(
                "  Only files that Bloom writes by itself, or the folder name, changed",
            );
        out.push("");
    }
    if (quiet.length)
        out.push(
            `Books in which no text, picture, recording or page changed (${quiet.length}):`,
            ...quiet.slice(0, all ? undefined : 500),
            "",
        );
    out.push(...writeSummary(outcome.summary));
    return out.join("\n");
}

function writeSummary(s) {
    const inBooks = ({ books, items }) =>
        `in ${books} books${items ? ` (${items} places)` : ""}`;
    const lines = [
        "SUMMARY",
        `  ${s.booksCompared} books compared: ${s.booksChanged} changed, ${s.booksCompared - s.booksChanged} are the same; ${s.booksAdded} new, ${s.booksRemoved} gone`,
        `  Text changed ${inBooks(s.textChanged)}`,
        `  Pictures changed ${inBooks(s.picturesChanged)}`,
        `  Recordings, sounds or videos changed ${inBooks(s.audioChanged)}`,
        `  Pages added, removed, moved or changed in kind ${inBooks(s.pagesChanged)}`,
        `  Layout changed ${inBooks(s.layoutChanged)}: ${s.panesRemoved} panes removed (${s.emptyPanesRemoved} of them empty), ${s.panesAdded} added; ${s.emptyPanesLeftInChangedBooks} panes with nothing in them left in the changed books`,
        `  Pictures given more or less room, or moved, ${inBooks(s.picturesPlacedDifferently)}`,
    ];
    if (s.picturesChanged.books)
        lines.push(
            "  Credits inside the picture files are not compared here: run pictures/check-credits.mjs",
        );
    const rest = [
        ["Page size changed", s.pageSizeChanged],
        ["Text shown or hidden", s.visibilityChanged],
        ["Text formatting only", s.formattingChanged],
        ["Spacing only", s.spacingChanged],
        ["Style definitions", s.stylesChanged],
        ["Settings", s.settingsChanged],
        ["PROBLEMS", s.problems],
    ];
    for (const [title, count] of rest)
        if (count.books) lines.push(`  ${title} ${inBooks(count)}`);
    return lines;
}

function main(argv) {
    if (argv.includes("--help") || argv.includes("-h")) {
        console.log(kUsage);
        return 0;
    }
    const options = { books: [], expect: [] };
    const paths = [];
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const expectation = {
            "--expect-no-text-change": "text",
            "--expect-no-picture-change": "pictures",
            "--expect-no-audio-change": "audio",
            "--expect-only-added-pages": "pages that were there before",
        }[arg];
        if (expectation) options.expect.push(expectation);
        else if (arg === "--json") options.json = true;
        else if (arg === "--all") options.all = true;
        else if (arg === "--summary") options.summary = true;
        else if (arg === "--book" && argv[i + 1]) options.books.push(argv[++i]);
        else if (arg.startsWith("--"))
            throw new CompareError(`Unknown option ${arg}\n\n${kUsage}`);
        else paths.push(arg);
    }
    if (!paths.length || paths.length > 2) {
        console.log(kUsage);
        return argv.length ? 1 : 0;
    }
    const outcome = compare(paths[0], paths[1], options);
    const broken = brokenExpectations(outcome, options.expect);
    if (options.json)
        console.log(
            JSON.stringify({ ...outcome, brokenExpectations: broken }, null, 1),
        );
    else {
        console.log(writeReport(outcome, options));
        for (const sentence of broken)
            console.log(`EXPECTATION BROKEN: ${sentence}`);
        if (options.expect.length && !broken.length)
            console.log(
                `As expected, no change to the ${options.expect.join(", ")}.`,
            );
    }
    return broken.length ? 3 : 0;
}

if (
    process.argv[1] &&
    fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (error) {
        if (!(error instanceof CompareError || error instanceof SnapshotError))
            throw error;
        console.error(error.message);
        process.exitCode = 1;
    }
}
