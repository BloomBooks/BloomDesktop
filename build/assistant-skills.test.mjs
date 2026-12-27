import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    checkAssistantSkills,
    newFindings,
} from "./check-assistant-skills-against-bloom.mjs";
import {
    findPages,
    isOf,
    readPageSources,
    showsChangeOf,
    showsChangeOfControls,
} from "./assistant-skills-to-review.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));

// Pages with no statement about Bloom's source.
const kWithoutSource = [
    "core/talking-with-the-person.md",
    "core/tools.md",
    "core/writing-a-program.md",
    "format/README.md",
    "format/styling-rule.md",
];

test("every page of assistant-skills says where in Bloom's source it came from", () => {
    const pages = ["core", "format"].flatMap((folder) =>
        fs
            .readdirSync(path.join(repo, "assistant-skills", folder))
            .map((name) => `${folder}/${name}`),
    );
    assert.deepEqual(
        [...Object.keys(readPageSources()), ...kWithoutSource].sort(),
        pages.sort(),
        "add the page to assistant-skills/sources.json, or here if it says nothing about Bloom's source",
    );
});

test("every source exists, with the name that it is about", () => {
    const missing = Object.entries(readPageSources()).flatMap(
        ([page, sources]) =>
            sources
                .filter((source) => {
                    const [where, name] = source.split("#");
                    const file = path.join(repo, where);
                    return (
                        !fs.existsSync(file) ||
                        (name && !fs.readFileSync(file, "utf8").includes(name))
                    );
                })
                .map((source) => `${page}: ${source}`),
    );
    assert.deepEqual(
        missing,
        [],
        "something was renamed or removed: is the page still true?",
    );
});

test("a page is found by a changed file, folder, or name in a file", () => {
    const diffs = {
        "a/Book.cs": [
            "--- a/a/Book.cs",
            "+++ b/a/Book.cs",
            "@@ -10 +10 @@ public void Rename()",
            "-    old();",
            "+    Crop();",
        ].join("\n"),
    };
    const pages = findPages(
        {
            inTheFunction: ["a/Book.cs#Rename"],
            onAChangedLine: ["a/Book.cs#Crop"],
            anotherFunction: ["a/Book.cs#Delete"],
            theFolder: ["a/"],
            aFolderWithALikeName: ["a/Boo"],
        },
        ["a/Book.cs"],
        (file) => diffs[file],
    ).map(({ page }) => page);
    assert.deepEqual(pages, ["inTheFunction", "onAChangedLine", "theFolder"]);
    assert.ok(isOf("a/b/c.ts", "a/b"));
    assert.equal(showsChangeOf(diffs["a/Book.cs"], "+++ b"), false);
});

test("the feature index is found by a change that a person could see", () => {
    assert.ok(showsChangeOfControls('+    l10nKey="EditTab.Image.Crop"'));
    assert.ok(showsChangeOfControls("-    disabled={!canEdit}"));
    assert.ok(!showsChangeOfControls(' l10nKey="EditTab.Image.Crop"'));
    assert.ok(!showsChangeOfControls("+    const width = 3;"));
});

// The nightly run names the Bloom that it built. It takes a minute.
test(
    "the validator accepts what Bloom writes",
    { skip: !process.env.ASSISTANT_SKILLS_BLOOM_EXE },
    async () => {
        const { problems } = await checkAssistantSkills(
            process.env.ASSISTANT_SKILLS_BLOOM_EXE,
        );
        assert.equal(problems.join("\n\n"), "");
    },
);

test("only what Bloom's writing adds counts against the validator", () => {
    const book = (...findings) => ({
        findings: findings.map(([rule, severity]) => ({ rule, severity })),
    });
    const rules = (before, after) =>
        newFindings(before, after).map(({ rule }) => rule);
    assert.deepEqual(rules(book(), book(["x", "error"])), ["x"]);
    assert.deepEqual(rules(book(["x", "error"]), book(["x", "error"])), []);
    assert.deepEqual(
        rules(book(["x", "warning"]), book(["x", "warning"], ["x", "warning"])),
        ["x"],
    );
    assert.deepEqual(
        rules(book(), book(["y", "info"], ["audio/file-missing", "warning"])),
        [],
    );
    assert.deepEqual(rules(undefined, book(["x", "error"])), ["x"]);
});
