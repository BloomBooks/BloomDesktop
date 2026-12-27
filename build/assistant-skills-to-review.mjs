// Tells what a change to Bloom may mean for assistant-skills, which a person's own AI reads: which pages it may have made
// untrue, and what is new in it that the AI may have to know. The skill update-assistant-skills runs this. The pages
// and the parts of Bloom's source that they came from are in assistant-skills/sources.json; the areas of the feature index
// name theirs in "sources". It only finds candidates: what they mean, somebody has to read.
//
//   node build/assistant-skills-to-review.mjs                   what is new here since checkedUpTo in features/index.json
//   node build/assistant-skills-to-review.mjs <base> [<head>]   what <head> (these files) changes, compared with <base>
//
// Exit code: 0 nothing to review, 2 there is something, 1 a mistake.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const skills = path.join(repo, "assistant-skills");

// Packages of ours that Bloom shows to people. Each is in the repo BloomBooks/<name>.
const kPackages = ["bloom-ai-image-tools", "bloom-image-gallery"];
// package.json may name only a repo, so the version that Bloom gets stands here.
const kLockFile = "src/BloomBrowserUI/pnpm-lock.yaml";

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

/** What `pattern` finds in the added lines of a diff and not in its removed lines, so that a moved line is not new. */
function addedIn(diff, pattern) {
    const find = (sign) =>
        [
            ...diff
                .split("\n")
                .filter((line) => line.startsWith(sign))
                .map((line) => line.slice(1))
                .join("\n")
                .matchAll(pattern),
        ].map(([, name, text]) => (text ? `${name}: ${text}` : name));
    const removed = find("-");
    return find("+").filter((name) => !removed.includes(name));
}

/**
 * What a change adds that the Assistant may have to know: [{ kind, names }]. `index` is the text of the feature index;
 * a string that it names already is left out.
 */
export function findNews(diffs, index) {
    const diffOf = (isWanted) =>
        [...diffs]
            .filter(([file]) => isWanted(file) && !kIsTest.test(file))
            .map(([, diff]) => diff)
            .join("\n");
    const kindsOf = (...kinds) =>
        kinds.map(([kind, isWanted, pattern]) => ({
            kind,
            names: addedIn(diffOf(isWanted), pattern),
        }));
    return kindsOf(
        [
            "Strings",
            (file) => /^DistFiles\/localization\/en\/.*\.xlf$/.test(file),
            /<trans-unit id="([^"]*)"[^>]*>\s*(?:<source[^>]*>([^<]*))?/g,
        ],
        [
            "Subscription features",
            (file) => file.endsWith("/FeatureRegistry.cs"),
            /^\s*Feature = FeatureName\.(\w+)/gm,
        ],
        [
            "Experimental features",
            (file) => file.endsWith("/ExperimentalFeatures.cs"),
            /^\s*public const string \w+ = "([^"]+)"/gm,
        ],
        [
            "Commands of Bloom.exe",
            (file) => /^src\/BloomExe\/.*\.cs$/.test(file),
            /\[Verb\(\s*"(\w+)"/g,
        ],
    )
        .map(({ kind, names }) => ({
            kind,
            names: names.filter(
                (name) => !index.includes(`](${name.split(": ")[0]})`),
            ),
        }))
        .filter(({ names }) => names.length);
}

/** The version of each of our packages in the text of pnpm's lock file: the commit of its repo. */
export const readPackageVersions = (lockFile) =>
    Object.fromEntries(
        kPackages.map((name) => {
            const version = lockFile.match(
                new RegExp(
                    `^ {6}${name}:\\r?\\n {8}specifier: .*\\n {8}version: (\\S+)`,
                    "m",
                ),
            )?.[1];
            if (!version) throw new Error(`${name} is not in ${kLockFile}`);
            return [name, version.replace(/\(.*/, "").replace(/^.*\//, "")];
        }),
    );

/** What has changed between two of those: ["<repo>: <old commit> to <new commit>"]. */
export const findNewPackages = (before, after) =>
    kPackages
        .filter((name) => before[name] !== after[name])
        .map((name) => `BloomBooks/${name}: ${before[name]} to ${after[name]}`);

/**
 * What has changed since a commit, up to another or to the files as they are: Map of file → its diff. One call for all of them, since a call for each takes many
 * seconds on a large branch. A file that moved is one that is gone and one that is new, so its old place is there too.
 */
const diffsBetween = (...commits) =>
    new Map(
        git(
            "-c",
            "core.quotepath=off",
            "diff",
            "-U0",
            "--no-renames",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            ...commits,
        )
            .split(/^diff --git /m)
            .slice(1)
            .map((diff) => [diff.match(/^a\/(.*) b\/\1$/m)[1], diff]),
    );

function main(base, head) {
    const from = git(
        "merge-base",
        base ?? readJson(path.join(skills, "features/index.json")).checkedUpTo,
        head ?? "HEAD",
    ).trim();
    const to = head ? [head] : [];
    const diffs = diffsBetween(from, ...to);
    const diffOf = (file) => diffs.get(file);
    const changedFiles = [...diffs.keys()].filter(
        (file) => !kIsTest.test(file),
    );
    const show = (found) => {
        for (const { page, sources } of found) {
            const isChanged = changedFiles.includes(`assistant-skills/${page}`);
            console.log(
                `\nassistant-skills/${page}${isChanged ? "  (this change has it too)" : ""}`,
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
    const index = fs
        .readdirSync(path.join(skills, "features"))
        .map((name) =>
            fs.readFileSync(path.join(skills, "features", name), "utf8"),
        )
        .join("\n");
    const news = findNews(diffs, index);
    if (diffs.has(kLockFile)) {
        const names = findNewPackages(
            readPackageVersions(git("show", `${from}:${kLockFile}`)),
            readPackageVersions(
                head
                    ? git("show", `${head}:${kLockFile}`)
                    : fs.readFileSync(path.join(repo, kLockFile), "utf8"),
            ),
        );
        if (names.length) news.push({ kind: "Packages of ours", names });
    }
    if (!base)
        console.log(
            `When all of this is done, set checkedUpTo to ${git("merge-base", "origin/master", "HEAD").trim()}\n`,
        );
    if (!pages.length && !areas.length && !news.length) {
        console.log("Nothing in this change concerns assistant-skills.");
        return 0;
    }
    console.log(
        `Read these changes: git diff ${[from.slice(0, 10), ...to].join(" ")} -- <file>`,
    );
    if (pages.length || areas.length)
        console.log(
            "\n===== What may be untrue now. Is every statement of these still true?",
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
    if (news.length)
        console.log(
            "\n===== What is new. Does the Assistant have to know it? Mostly not",
        );
    for (const { kind, names } of news)
        console.log(`\n== ${kind}\n    ${names.join("\n    ")}`);
    return 2;
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
    try {
        process.exitCode = main(...process.argv.slice(2));
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
