#!/usr/bin/env node
// Says whether Bloom books are well formed. See README.md, or run it with --help.
import fs from "node:fs";
import path from "node:path";
import {
    booksInCollection,
    checkBook,
    checkUniqueInstanceIds,
} from "./lib/check-book.mjs";
import { hintOnQuotes, plural } from "../lib/command.mjs";
import { RULES, RULES_BY_ID } from "./lib/rules.mjs";

const USAGE = `Usage: node validate-book.mjs <book folder, .htm file, or collection folder> [more...] [options]

Checks Bloom books for structure that Bloom would refuse, repair or show wrongly.
One book gets a full report. Several books, or a collection, get one line each and then the errors.

  --details        for several books, list the warnings too
  --info           list the info findings too (a single book's report has them already)
  --only <rules>   report only these rules, separated by commas (such as layout/empty-pane)
  --html-only      check only the HTML file, not the pictures, recordings and meta.json near it, and
                   without the collection's languages
  --json           print the findings as JSON
  --rules          list the rules

Exit code: 0 when no book has an error, 1 when one has, 2 when a path cannot be read.
Warnings and info never change the exit code.`;

const SEVERITIES = ["error", "warning", "info"];
const MAX_PER_RULE = 8;

const countBySeverity = (findings) =>
    Object.fromEntries(
        SEVERITIES.map((s) => [
            s,
            findings.filter((f) => f.severity === s).length,
        ]),
    );

/** Where a finding is, for a reader of the report. */
const whereText = (finding) => {
    const { page } = finding;
    return [
        page &&
            `${page.number ? `page ${page.number}` : `page at position ${page.position}`} id=${page.id ?? "(none)"}`,
        finding.element,
        finding.line && `line ${finding.line}`,
    ]
        .filter(Boolean)
        .join(", ");
};

/** The findings of one book, by severity and rule, with long lists cut short. */
const reportFindings = (findings, severities) => {
    const lines = [];
    for (const severity of severities) {
        const byRule = new Map();
        for (const finding of findings.filter((f) => f.severity === severity))
            byRule.set(finding.rule, [
                ...(byRule.get(finding.rule) ?? []),
                finding,
            ]);
        for (const [rule, those] of byRule) {
            lines.push(
                `  ${severity.toUpperCase()} ${rule} (${those.length}): ${RULES_BY_ID.get(rule).why}`,
            );
            for (const finding of those.slice(0, MAX_PER_RULE)) {
                const where = whereText(finding);
                lines.push(
                    `    - ${finding.message}${where ? ` [${where}]` : ""}`,
                );
            }
            if (those.length > MAX_PER_RULE)
                lines.push(
                    `    - … and ${those.length - MAX_PER_RULE} more (use --json or --only ${rule} --json for all)`,
                );
        }
    }
    return lines;
};

const summaryLine = (book) => {
    const counts = countBySeverity(book.findings);
    const status = counts.error ? "ERROR" : counts.warning ? "warn " : "ok   ";
    const rules = new Map();
    for (const { rule, severity } of book.findings)
        if (severity !== "info") rules.set(rule, (rules.get(rule) ?? 0) + 1);
    const list = [...rules].map(([rule, n]) =>
        n > 1 ? `${rule} x${n}` : rule,
    );
    return `${status} ${book.name}: ${plural(counts.error, "error")}, ${plural(counts.warning, "warning")}, ${counts.info} info${list.length ? ` (${list.join(", ")})` : ""}`;
};

const main = (args) => {
    if (args.includes("--rules")) {
        for (const { severity, id, rule } of RULES)
            console.log(`${severity.padEnd(8)}${id}: ${rule}`);
        return 0;
    }
    const flags = { details: false, info: false, json: false, htmlOnly: false };
    const inputs = [];
    let only;
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--details") flags.details = true;
        else if (arg === "--info") flags.info = true;
        else if (arg === "--json") flags.json = true;
        else if (arg === "--html-only") flags.htmlOnly = true;
        else if (arg === "--only") {
            only = new Set((args[++i] ?? "").split(",").filter(Boolean));
            const unknown = [...only].filter((id) => !RULES_BY_ID.has(id));
            if (only.size === 0 || unknown.length > 0) {
                console.error(
                    `--only needs rule names${unknown.length ? `; there is no rule ${unknown.join(", ")}` : ""}. Run with --rules to list them.`,
                );
                return 2;
            }
        } else if (arg === "--help" || arg === "-h") {
            console.log(USAGE);
            return 0;
        } else if (arg.startsWith("--")) {
            console.error(`Unknown option ${arg}\n\n${USAGE}`);
            return 2;
        } else inputs.push(arg);
    }
    if (inputs.length === 0) {
        console.error(USAGE);
        return 2;
    }

    const books = [];
    let unreadable = false;
    let isWholeCollection = false;
    const check = (input) => {
        try {
            books.push(checkBook(input, flags));
        } catch (error) {
            unreadable = true;
            console.error(`Cannot check ${input}: ${error.message}`);
        }
    };
    for (const input of inputs) {
        if (!fs.existsSync(input)) {
            unreadable = true;
            console.error(
                `There is no file or folder ${input}.${hintOnQuotes(input)}`,
            );
            continue;
        }
        const inCollection = fs.statSync(input).isDirectory()
            ? booksInCollection(input, { withLostPages: true })
            : undefined;
        if (!inCollection) {
            check(input);
            continue;
        }
        isWholeCollection = true;
        if (inCollection.length === 0)
            console.error(`The collection ${input} has no books.`);
        const start = books.length;
        inCollection.forEach(check);
        checkUniqueInstanceIds(books.slice(start));
    }
    if (only)
        for (const book of books)
            book.findings = book.findings.filter((f) => only.has(f.rule));

    const totals = countBySeverity(books.flatMap((b) => b.findings));
    const booksWithErrors = books.filter((b) =>
        b.findings.some((f) => f.severity === "error"),
    ).length;

    if (flags.json)
        console.log(
            JSON.stringify(
                {
                    books: books.map((b) => ({
                        name: b.name,
                        folder: b.folder,
                        htmlPath: b.htmlPath,
                        counts: countBySeverity(b.findings),
                        findings: b.findings,
                    })),
                    totals: { books: books.length, booksWithErrors, ...totals },
                },
                null,
                1,
            ),
        );
    else if (books.length === 1 && !isWholeCollection) {
        const [book] = books;
        console.log(
            `${book.name}  (${path.resolve(book.htmlPath ?? book.folder)})`,
        );
        for (const line of reportFindings(book.findings, SEVERITIES))
            console.log(line);
        console.log(
            totals.error
                ? `${plural(totals.error, "error")}, ${plural(totals.warning, "warning")}, ${totals.info} info. Fix the errors before you open this book in Bloom.`
                : `No errors. ${plural(totals.warning, "warning")}, ${totals.info} info.`,
        );
    } else {
        for (const book of books) {
            console.log(summaryLine(book));
            const shown = SEVERITIES.filter(
                (s) =>
                    s === "error" ||
                    only ||
                    (s === "warning" && (flags.details || flags.info)) ||
                    (s === "info" && flags.info),
            );
            for (const line of reportFindings(book.findings, shown))
                console.log(`  ${line}`);
        }
        console.log(
            `\n${plural(books.length, "book")}: ${booksWithErrors} with errors. In all ${plural(totals.error, "error")}, ${plural(totals.warning, "warning")}, ${totals.info} info.`,
        );
    }
    if (unreadable) return 2;
    return totals.error > 0 ? 1 : 0;
};

process.exitCode = main(process.argv.slice(2));
