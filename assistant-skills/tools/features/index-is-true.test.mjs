// Compares the feature index with Bloom's source. A failure here means that Bloom changed and the index did not:
// correct the entry, as assistant-skills/features/README.md says.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    allEntries,
    kFieldsWithLabels,
    labelsIn,
    readAreas,
    readIndexInfo,
    withLabels,
} from "./feature-index.mjs";
import { kXlfFiles, readXlf } from "./translations.mjs";

const kPackage = fileURLToPath(new URL("../../", import.meta.url));
const kRepo = path.join(kPackage, "..");
const areas = readAreas();
const entries = allEntries(areas);
const read = (...parts) => fs.readFileSync(path.join(...parts), "utf8");
const source = (relative) => read(kRepo, "src/BloomExe", relative);
const withoutComments = (code) =>
    code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** Fails with the whole list, so that one run shows everything that is wrong. */
const none = (problems, message) => assert.deepEqual(problems, [], message);

test("every entry has the fields that the README describes", () => {
    const kKnown =
        "id name bloomCannot says where stores see agent how verb feature tier experimental since note unchecked area".split(
            " ",
        );
    const ids = entries.map(({ id }) => id);
    none(
        ids.filter((id, i) => ids.indexOf(id) !== i),
        "ids that are used twice",
    );
    const problems = entries.flatMap((entry) => {
        const bad = Object.keys(entry).filter((key) => !kKnown.includes(key));
        if (!entry.name || !entry.where) bad.push("no name or where");
        if (!entry.says?.length) bad.push("no words of a person");
        if (!["files", "command", "person"].includes(entry.agent))
            bad.push("agent");
        if (entry.since && !/^\d+\.\d+$/.test(entry.since)) bad.push("since");
        bad.push(
            ...(entry.unchecked ?? []).filter((field) => !(field in entry)),
        );
        // A label that is not in the form [text](id) would be printed raw.
        const rest = kFieldsWithLabels
            .map((f) => withLabels(entry[f] ?? "", () => ""))
            .join(" ");
        if (/\]\(|\{\w+\./.test(rest)) bad.push("a label in the wrong form");
        return bad.map((problem) => `${entry.id}: ${problem}`);
    });
    none(problems);
});

test("every label is a live string of Bloom, with its English of today", () => {
    const strings = new Map(
        kXlfFiles
            .flatMap((name) =>
                readXlf(read(kRepo, "DistFiles/localization/en", name)),
            )
            .map((unit) => [unit.id, unit]),
    );
    assert.ok(strings.size > 1000);
    const problems = entries.flatMap((entry) =>
        kFieldsWithLabels
            .flatMap((field) => labelsIn(entry[field]))
            .map(({ id, english }) => {
                const now = strings.get(id);
                if (!now) return `${entry.id}: there is no string ${id}`;
                if (now.isObsolete) return `${entry.id}: ${id} is obsolete`;
                if (now.english !== english)
                    return `${entry.id}: ${id} is now "${now.english}", not "${english}"`;
                return "";
            })
            .filter(Boolean),
    );
    none(problems);
});

test("every subscription feature has an entry with its tier, or a reason why not", () => {
    const registry = new Map(
        [
            ...withoutComments(
                source("SubscriptionAndFeatures/FeatureRegistry.cs"),
            ).matchAll(
                /Feature = FeatureName\.(\w+),\s*SubscriptionTier = SubscriptionTier\.(\w+)/g,
            ),
        ].map(([, feature, tier]) => [feature, tier]),
    );
    assert.ok(registry.size > 15);
    const { leftOut } = readIndexInfo();
    const named = new Set(entries.map(({ feature }) => feature));
    none(
        [...registry.keys()].filter(
            (feature) => !named.has(feature) && !leftOut[feature],
        ),
        "features without an entry",
    );
    none(
        Object.keys(leftOut).filter(
            (feature) => !registry.has(feature) || named.has(feature),
        ),
        "features in leftOut that need not be there",
    );
    none(
        entries
            .filter(({ feature, tier }) => registry.get(feature) !== tier)
            .map(
                ({ id, feature }) =>
                    `${id}: ${feature} is of the tier ${registry.get(feature)}`,
            ),
    );
});

test("every experimental feature that an entry names exists", () => {
    const tokens = source("ExperimentalFeatures.cs");
    none(
        entries
            .filter(
                ({ experimental }) =>
                    experimental && !tokens.includes(`"${experimental}"`),
            )
            .map(({ id }) => id),
    );
});

test("every command of Bloom.exe has an entry, and no other", () => {
    const classes = [
        ...withoutComments(source("Program.cs")).matchAll(
            /typeof\((\w+(?:Parameters|Options))\)/g,
        ),
    ].map(([, name]) => name);
    const code = ["CLI", "Spreadsheet"]
        .flatMap((folder) =>
            fs
                .readdirSync(path.join(kRepo, "src/BloomExe", folder))
                .filter((name) => name.endsWith("Command.cs"))
                .map((name) => source(`${folder}/${name}`)),
        )
        .map(withoutComments)
        .join("\n");
    const verbs = [
        ...code.matchAll(/\[Verb\(\s*"(\w+)"[\s\S]*?\bclass (\w+)/g),
    ];
    const live = classes.map(
        (name) => verbs.find((verb) => verb[2] === name)?.[1] ?? name,
    );
    assert.ok(live.length > 8);
    assert.deepEqual(
        entries.flatMap(({ verb }) => verb ?? []).sort(),
        live.sort(),
    );
});

test("every page, heading, tool and source that the index points to exists", () => {
    const slugs = (page) =>
        [...read(kPackage, page).matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
            heading
                .toLowerCase()
                .replace(/[^\p{L}\p{N} _-]/gu, "")
                .replace(/ /g, "-"),
        );
    const problems = [];
    for (const { id, see = "", how = "", note = "", stores = "" } of entries)
        for (const [
            ,
            file,
            ,
            anchor,
        ] of `${see} ${how} ${note} ${stores}`.matchAll(
            /((?:core|format|skills|tools)\/[\w./-]+\.(mjs|md))(?:#([\w-]+))?/g,
        )) {
            if (!fs.existsSync(path.join(kPackage, file)))
                problems.push(`${id}: no file ${file}`);
            else if (anchor && !slugs(file).includes(anchor))
                problems.push(`${id}: no heading #${anchor} in ${file}`);
        }
    for (const { id, sources } of areas)
        for (const file of sources)
            if (!fs.existsSync(path.join(kRepo, file)))
                problems.push(`${id}: no source ${file}`);
    none(problems);
});

test("the index was brought up to date for this version of Bloom", () => {
    const [, version] = read(kRepo, "build/Bloom.proj").match(
        /Value="(\d+\.\d+)\.\$\(BuildCounter\)"/,
    );
    assert.equal(
        readIndexInfo().bloomVersion,
        version,
        'Bloom has a new version number. Do what assistant-skills/features/README.md says under "At each release", then change bloomVersion in assistant-skills/features/index.json.',
    );
});
