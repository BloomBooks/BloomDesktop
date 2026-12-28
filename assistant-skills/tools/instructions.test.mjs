// Checks the skills and pages themselves: that they stay short, that they form a tree as README.md says, and that their links
// lead somewhere.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
    findPaths,
    kGaps,
    kPicturePath,
    kTreePath,
    lengthOfPath,
    makeTreePage,
    makeTreePicture,
    readPage,
    readSkills,
} from "../../build/assistant-skill-tree.mjs";

const kPackage = fileURLToPath(new URL("..", import.meta.url));
const skills = readSkills();
const realSkills = [...skills].filter(([, { isStandIn }]) => !isStandIn);

const kMostInRoot = 12500;
/** The root and what an AI reads after it for one job: some 6,000 tokens. */
const kMostForOneJob = 24000;
/** The jobs that may take more, because they change many pages and need the order of work in many-books too. */
const kMostForBigJobs = {
    "page-size": 26000,
    "big-book": 28000,
    "black-and-white": 29000,
    "remove-empty-panes": 30000,
};

test("each skill has a name, that of its folder, and a description", () => {
    const problems = realSkills.flatMap(([name, { page, fields }]) => {
        const wrong = [];
        const folder = page.split("/").at(-2);
        // The name of the root is that of the whole package.
        if (folder && fields.name !== folder)
            wrong.push(`the name is ${fields.name}`);
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fields.name))
            wrong.push("the name must be in small letters and hyphens");
        const description = fields.description ?? "";
        // With ": " in it, a value without quotes is not valid YAML, and then a program leaves the skill out.
        if (
            !/^"[^"\\]+"$/.test(description) &&
            /: | #|^[^\w]|"/.test(description)
        )
            wrong.push(
                "the description needs quotes around it, and none in it",
            );
        if (description.length < 50 || description.length > 450)
            wrong.push(
                `the description has ${description.length} characters. All descriptions are always in the AI's memory`,
            );
        for (const field of Object.keys(fields))
            if (field !== "name" && field !== "description")
                wrong.push(`unknown field ${field}`);
        return wrong.map((problem) => `${name}: ${problem}`);
    });
    assert.deepEqual(problems, []);
});

test("the skills form a tree", () => {
    const problems = [];
    for (const [name, { up, text }] of skills) {
        const parents = [...skills]
            .filter(([, { children }]) => children.includes(name))
            .map(([parent]) => parent);
        if (parents.length !== (name === "root" ? 0 : 1))
            problems.push(
                `${name} must be under "Which skill to open" in one skill, and is in: ${parents.join(", ") || "none"}`,
            );
        if (up.length > 1)
            problems.push(`${name} has two skills to read first`);
        if (up.length && up[0] !== parents[0])
            problems.push(
                `${name} says to read ${up[0]} first, and not its parent ${parents[0]}`,
            );
        if (parents[0] === "root" && /^Read \[.*first, if you/m.test(text))
            problems.push(
                `${name} need not name the root, which is always read`,
            );
    }
    assert.deepEqual(problems, []);
    // This throws when there is a circle.
    assert.equal(findPaths(skills).length, skills.size);
});

test("a link to a skill elsewhere in the tree says that it is one", () => {
    const problems = realSkills.flatMap(([name, { text, across }]) =>
        across
            .filter(
                (other) =>
                    !new RegExp(
                        `[Tt]he\\s+skill\\s+\\[${other}\\]\\([^)]*/${other}/SKILL\\.md`,
                    ).test(text),
            )
            .map((other) => `${name}: write "the skill [${other}](…)"`),
    );
    assert.deepEqual(problems, []);
});

test("the root stays short", () => {
    const { length } = skills.get("root");
    assert.ok(
        length <= kMostInRoot,
        `SKILL.md has ${length} characters, and at most ${kMostInRoot} are allowed, because every chat reads and pays for all of it. ` +
            "Move what only one kind of job needs to its skill, or to their parent if several need it. " +
            "Do not move a rule that protects the person's books, money or privacy.",
    );
});

test("no job makes the AI read too much", () => {
    const tooLong = findPaths(skills)
        .map((way) => ({
            way: way.join(" > "),
            length: lengthOfPath(skills, way),
            most: kMostForBigJobs[way.at(-1)] ?? kMostForOneJob,
        }))
        .filter(({ length, most }) => length > most);
    assert.deepEqual(
        tooLong,
        [],
        "these skills, with those that are read before them, have too many characters. Split one by what a job is about, or move " +
            "what is only looked up to a page in format/",
    );
});

test("docs/assistant/SKILL-TREE.md shows the skills as they are", () => {
    for (const [file, expected] of [
        [kTreePath, makeTreePage()],
        [kPicturePath, makeTreePicture()],
    ])
        assert.equal(
            fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n"),
            expected,
            "run this: node build/assistant-skill-tree.mjs",
        );
    for (const { name, parent } of kGaps) {
        assert.ok(
            !skills.has(name),
            `${name} is there now: take it out of kGaps`,
        );
        assert.ok(skills.has(parent), `${name}: there is no skill ${parent}`);
    }
});

test("every link in the pages leads to a file, and to a heading of it", () => {
    const pages = fs
        .readdirSync(kPackage, { recursive: true })
        .filter((name) => name.endsWith(".md"))
        .map((name) => name.replaceAll("\\", "/"))
        // It becomes several skills on another branch, which corrects its links. The root tells the AI what to do meanwhile.
        .filter((name) => name !== "format/games.md");
    assert.ok(pages.includes("skills/pictures/SKILL.md"));
    // As GitHub makes them.
    const anchors = (page) =>
        [...readPage(page).matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
            heading
                .toLowerCase()
                .replace(/[^\p{L}\p{N} _-]/gu, "")
                .replaceAll(" ", "-"),
        );
    const problems = pages.flatMap((page) => {
        const text = readPage(page).replace(
            /```[\s\S]*?```|(?<!\[)`[^`\n]*`(?!\])/g,
            "",
        );
        return [...text.matchAll(/\]\(([^)\s#]*)(?:#([^)\s]+))?\)/g)]
            .filter(([, to]) => !/^\w+:/.test(to))
            .map(([link, to, anchor]) => {
                const target = to
                    ? path.posix.join(path.posix.dirname(page), to)
                    : page;
                // A link out of the package is for the Bloom team, and does not ship.
                if (target.startsWith("../")) return "";
                if (!fs.existsSync(path.join(kPackage, target)))
                    return `${page}: no file for ${link}`;
                if (anchor && !anchors(target).includes(anchor))
                    return `${page}: no heading for ${link}`;
                return "";
            })
            .filter(Boolean);
    });
    assert.deepEqual(problems, []);
});
