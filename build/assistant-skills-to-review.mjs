// Tells which pages of assistant-skills, which a person's own AI reads, a change to Bloom may have made untrue. The pages
// and the parts of Bloom's source that they came from are in assistant-skills/sources.json; the areas of the feature index
// name theirs in "sources". It only finds candidates: whether a page is still true, somebody has to read.
//
//   node build/assistant-skills-to-review.mjs [<base>]     what this branch changes, compared with <base> (origin/master)
//
// Exit code: 0 no page to review, 2 there are some, 1 a mistake.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const skills = path.join(repo, "assistant-skills");

const kIsTest = /\.(spec|test|uitest)\.tsx?$|Tests\//;

const git = (...args) =>
    execFileSync("git", ["-C", repo, ...args], {
        encoding: "utf8",
        maxBuffer: 1e9,
        stdio: ["ignore", "pipe", "ignore"],
    });

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** { page: ["<file or folder/>" or "<file>#<name in it>", ...] } */
export const readPageSources = () =>
    readJson(path.join(skills, "sources.json"));

/** { "features/<area>.json": [file or folder, ...] } */
export const readIndexSources = () =>
    Object.fromEntries(
        fs
            .readdirSync(path.join(skills, "features"))
            .filter((name) => name.endsWith(".json") && name !== "index.json")
            .map((name) => [
                `features/${name}`,
                readJson(path.join(skills, "features", name)).sources ?? [],
            ]),
    );

/** Whether a changed file is what a source names: that file, or one in that folder. */
export const isOf = (file, source) =>
    file === source || file.startsWith(source.replace(/\/?$/, "/"));

/**
 * The lines of a diff that show a change to `name`: a changed line that has it, or a changed place inside the function
 * of that name, which Git puts at the end of the "@@" line.
 */
export const showsChangeOf = (diff, name) =>
    diff
        .split("\n")
        .some(
            (line) =>
                (/^[-+](?![-+]{2} )/.test(line) && line.includes(name)) ||
                (line.startsWith("@@") &&
                    line.replace(/^@@.*?@@/, "").includes(name)),
        );

/**
 * Whether a diff may change which controls a person sees, or when: a changed line has a string's id, a subscription
 * feature, or a condition. Other changes of a control's source say nothing about the feature index.
 */
export const showsChangeOfControls = (diff) =>
    diff
        .split("\n")
        .some(
            (line) =>
                /^[-+](?![-+]{2} )/.test(line) &&
                /"[A-Z]\w*(\.[\w ]+)+"|[fF]eatureName|\bdisabled\b|[eE]nabled|[eE]xperimental|<trans-unit/.test(
                    line,
                ),
        );

/** What each page has to be reviewed for: [{ page, sources }]. */
export function findPages(sourcesOfPages, changedFiles, diffOf) {
    return Object.entries(sourcesOfPages)
        .map(([page, sources]) => ({
            page,
            sources: sources.flatMap((source) => {
                const [where, name] = source.split("#");
                return changedFiles
                    .filter((file) => isOf(file, where))
                    .filter(
                        (file) => !name || showsChangeOf(diffOf(file), name),
                    )
                    .map((file) => (name ? `${file} (${name})` : file));
            }),
        }))
        .filter(({ sources }) => sources.length);
}

/**
 * What has changed since a commit: Map of file → its diff. One call for all of them, since a call for each takes many
 * seconds on a large branch. A file that moved is one that is gone and one that is new, so its old place is there too.
 */
const diffsSince = (commit) =>
    new Map(
        git(
            "-c",
            "core.quotepath=off",
            "diff",
            "-U0",
            "--no-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            commit,
        )
            .split(/^diff --git /m)
            .slice(1)
            .map((diff) => [diff.match(/^a\/(.*) b\/\1$/m)[1], diff]),
    );

function main(base = "origin/master") {
    const from = git("merge-base", base, "HEAD").trim();
    const diffs = diffsSince(from);
    const diffOf = (file) => diffs.get(file);
    const changedFiles = [...diffs.keys()].filter(
        (file) => !kIsTest.test(file),
    );
    const show = (found) => {
        for (const { page, sources } of found) {
            const isChanged = changedFiles.includes(`assistant-skills/${page}`);
            console.log(
                `\nassistant-skills/${page}${isChanged ? "  (this branch changes it too)" : ""}`,
            );
            for (const source of [...new Set(sources)])
                console.log(`    ${source}`);
        }
    };
    const pages = findPages(readPageSources(), changedFiles, diffOf);
    const areas = findPages(
        readIndexSources(),
        changedFiles.filter((file) => showsChangeOfControls(diffOf(file))),
        diffOf,
    );
    if (!pages.length && !areas.length) {
        console.log(
            "Nothing in this change is a source of a page or of the feature index.",
        );
        return 0;
    }
    console.log(
        `Read these changes: git diff ${from.slice(0, 10)} -- <file>. For each page below, is every statement still true?`,
    );
    if (pages.length) {
        console.log(
            "\n== Pages: how a book is stored, and what Bloom does to it",
        );
        show(pages);
    }
    if (areas.length) {
        console.log(
            "\n== Feature index: only a control that is new, gone, renamed, moved, or shown under another condition matters",
        );
        show(areas);
    }
    return 2;
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
    try {
        process.exitCode = main(process.argv[2]);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
