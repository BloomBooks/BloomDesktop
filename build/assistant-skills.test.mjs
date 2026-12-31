import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    checkAssistantSkills,
    newFindings,
} from "./check-assistant-skills-against-bloom.mjs";
import {
    findNewPackages,
    findNews,
    findPages,
    isOf,
    readPackageVersions,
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
    // These say how to do a job with what the other pages say about Bloom.
    "skills/big-book/SKILL.md",
    "skills/black-and-white/SKILL.md",
    "skills/remove-empty-panes/SKILL.md",
];

test("every page of assistant-skills says where in Bloom's source it came from", () => {
    const pages = ["core", "format"].flatMap((folder) =>
        fs
            .readdirSync(path.join(repo, "assistant-skills", folder))
            .map((name) => `${folder}/${name}`),
    );
    for (const name of fs.readdirSync(
        path.join(repo, "assistant-skills/skills"),
    ))
        pages.push(`skills/${name}/SKILL.md`);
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

test("what a change adds is found, but not what it moves or what the feature index has", () => {
    const xlf = (id, text) => [
        `<trans-unit id="${id}">`,
        `  <source xml:lang="en">${text}</source>`,
    ];
    const diff = (sign, ...lines) =>
        lines.map((line) => sign + line).join("\n");
    const diffs = new Map([
        [
            "DistFiles/localization/en/Bloom.xlf",
            diff(
                "+",
                ...xlf("Edit.New", "Sparkle"),
                ...xlf("Edit.Moved", "Old"),
                ...xlf("Edit.Known", "Crop"),
            ),
        ],
        [
            "DistFiles/localization/en/BloomLowPriority.xlf",
            diff("-", ...xlf("Edit.Moved", "Old")),
        ],
        ["DistFiles/localization/fr/Bloom.xlf", diff("+", ...xlf("A.B", "C"))],
        [
            "src/BloomExe/SubscriptionAndFeatures/FeatureRegistry.cs",
            diff("+", "    Feature = FeatureName.Sparkle,"),
        ],
        [
            "src/BloomExe/ExperimentalFeatures.cs",
            diff("+", '    public const string kSparkle = "sparkle";'),
        ],
        [
            "src/BloomExe/CLI/SparkleCommand.cs",
            diff("+", "[Verb(", '    "addSparkle",'),
        ],
    ]);
    assert.deepEqual(findNews(diffs, "the [Crop](Edit.Known) button"), [
        { kind: "Strings", names: ["Edit.New: Sparkle"] },
        { kind: "Subscription features", names: ["Sparkle"] },
        { kind: "Experimental features", names: ["sparkle"] },
        { kind: "Commands of Bloom.exe", names: ["addSparkle"] },
    ]);
});

test("a new version of a package of ours is found in the lock file", () => {
    const lockFile = fs.readFileSync(
        path.join(repo, "src/BloomBrowserUI/pnpm-lock.yaml"),
        "utf8",
    );
    const now = readPackageVersions(lockFile);
    assert.match(now["bloom-ai-image-tools"], /^[0-9a-f]{40}$/);
    assert.match(now["bloom-image-gallery"], /^[0-9a-f]{40}$/);
    assert.deepEqual(findNewPackages(now, now), []);
    assert.deepEqual(
        findNewPackages({ ...now, "bloom-image-gallery": "abc" }, now),
        [
            `BloomBooks/bloom-image-gallery: abc to ${now["bloom-image-gallery"]}`,
        ],
    );
});

// The nightly run names the Bloom that it built. It takes a minute.
//
// The Blooms run under a profile of the test's own, so that the test can see whether one of them used the user.config
// that every Bloom of a version shares (%LOCALAPPDATA%\SIL\Bloom\<version>), which the check must keep them away from.
test(
    "the validator accepts what Bloom writes",
    { skip: !process.env.ASSISTANT_SKILLS_BLOOM_EXE },
    async () => {
        const profile = fs.mkdtempSync(
            path.join(os.tmpdir(), "assistant-skills-profile-"),
        );
        const localAppData = path.join(profile, "AppData", "Local");
        const appData = path.join(profile, "AppData", "Roaming");
        try {
            fs.mkdirSync(localAppData, { recursive: true });
            fs.mkdirSync(appData, { recursive: true });
            const { problems } = await checkAssistantSkills(
                process.env.ASSISTANT_SKILLS_BLOOM_EXE,
                {
                    env: {
                        ...process.env,
                        USERPROFILE: profile,
                        LOCALAPPDATA: localAppData,
                        APPDATA: appData,
                    },
                },
            );
            assert.equal(problems.join("\n\n"), "");
            const blooms = path.join(localAppData, "SIL", "Bloom");
            const shared = fs.existsSync(blooms)
                ? fs
                      .readdirSync(blooms)
                      .map((folder) => path.join(blooms, folder, "user.config"))
                      .filter((file) => fs.existsSync(file))
                : [];
            assert.deepEqual(
                shared,
                [],
                "A Bloom that the check started used the user.config that every Bloom of its version shares.",
            );
        } finally {
            fs.rmSync(profile, { recursive: true, force: true });
        }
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
