#!/usr/bin/env node
// For whoever updates the feature index at a release: what changed in Bloom's English strings, and in the sources
// of each area, since an earlier version. It needs the BloomDesktop repo and Git.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { plural, runTool, ToolError } from "../lib/command.mjs";
import {
    allEntries,
    kFieldsWithLabels,
    labelsIn,
    readAreas,
} from "./feature-index.mjs";
import { kXlfFiles, readXlf } from "./translations.mjs";

const kRepo = fileURLToPath(new URL("../../../", import.meta.url));
const kUsage = `Lists what changed since a version of Bloom, for updating the feature index at a release.

  node changed-strings.mjs <git tag, branch or commit> [--json]      such as origin/Version6.5

It gives the ids of the English strings that were added, removed, marked obsolete or reworded, with the entries
that name them, and the areas of the index whose sources changed.`;

const git = (...args) => {
    try {
        return execFileSync("git", ["-C", kRepo, ...args], {
            encoding: "utf8",
            maxBuffer: 1e9,
            stdio: ["ignore", "pipe", "pipe"],
        });
    } catch (error) {
        throw new ToolError(
            `git ${args[0]} failed: ${error.stderr || error.message}`,
        );
    }
};

/** What changed between two sets of strings, each a list as readXlf gives it. */
export function compareStrings(before, after) {
    const live = (units) =>
        new Map(units.filter((u) => !u.isObsolete).map((u) => [u.id, u]));
    const [old, now] = [live(before), live(after)];
    return {
        added: [...now.values()].filter(({ id }) => !old.has(id)),
        gone: [...old.values()].filter(({ id }) => !now.has(id)),
        reworded: [...now.values()]
            .filter(
                ({ id, english }) =>
                    old.has(id) && old.get(id).english !== english,
            )
            .map((unit) => ({ ...unit, before: old.get(unit.id).english })),
    };
}

function main([since], options) {
    git("rev-parse", "--verify", `${since}^{commit}`);
    const files = kXlfFiles.map((name) => `DistFiles/localization/en/${name}`);
    const wereThere = git("ls-tree", "-r", "--name-only", since, "--", ...files)
        .split("\n")
        .filter(Boolean);
    const before = wereThere.flatMap((file) =>
        readXlf(git("show", `${since}:${file}`)),
    );
    const after = files.flatMap((file) =>
        readXlf(fs.readFileSync(path.join(kRepo, file), "utf8")),
    );

    const areas = readAreas();
    const users = new Map();
    for (const entry of allEntries(areas))
        for (const { id } of kFieldsWithLabels.flatMap((field) =>
            labelsIn(entry[field]),
        ))
            users.set(id, (users.get(id) ?? new Set()).add(entry.id));

    const strings = Object.fromEntries(
        Object.entries(compareStrings(before, after)).map(([kind, units]) => [
            kind,
            units.map(({ id, english, before }) => ({
                id,
                english,
                before,
                entries: [...(users.get(id) ?? [])],
            })),
        ]),
    );
    const changedAreas = areas
        .filter(({ sources }) => sources.length)
        .map(({ id, sources }) => ({
            id,
            files: git("diff", "--name-only", since, "--", ...sources)
                .split("\n")
                .filter(Boolean),
        }))
        .filter(({ files }) => files.length);

    if (options.json) {
        console.log(
            JSON.stringify({ ...strings, areas: changedAreas }, null, 2),
        );
        return 0;
    }
    const section = (title, units) => [
        `${title} (${units.length})`,
        ...units.map(
            ({ id, english, before, entries }) =>
                `  ${id} | ${before === undefined ? "" : `${before} -> `}${english}${entries.length ? `   IN ${entries.join(", ")}` : ""}`,
        ),
        "",
    ];
    console.log(
        [
            ...section(
                "NEW STRINGS. Is there a feature without an entry behind them?",
                strings.added,
            ),
            ...section(
                "GONE OR OBSOLETE. Was a feature removed or renamed?",
                strings.gone,
            ),
            ...section("REWORDED", strings.reworded),
            "AREAS WHOSE SOURCES CHANGED. `sources` in the area's file says what to give to git diff.",
            ...changedAreas.map(
                ({ id, files }) => `  ${id} (${plural(files.length, "file")})`,
            ),
        ].join("\n"),
    );
    return 0;
}

await runTool(import.meta.url, kUsage, {}, main);
