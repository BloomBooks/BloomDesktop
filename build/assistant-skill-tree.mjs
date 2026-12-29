// Writes docs/assistant/SKILL-TREE.md and its picture, SKILL-TREE.svg: a graph of the skills in assistant-skills/, for people, made from the skills
// themselves. Run it after you change a skill: node build/assistant-skill-tree.mjs
// The rules for the links between skills are in assistant-skills/README.md, and assistant-skills/tools/instructions.test.mjs
// checks them.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kRepo = fileURLToPath(new URL("..", import.meta.url));
const kPackage = path.join(kRepo, "assistant-skills");
export const kTreePath = path.join(kRepo, "docs/assistant/SKILL-TREE.md");
export const kPicturePath = path.join(kRepo, "docs/assistant/SKILL-TREE.svg");

/** Skills that we want and do not have. Take one out when it is there. */
export const kGaps = [
    [
        "games-quiz",
        "games",
        "a quiz takes facts that the other games do not need",
    ],
    [
        "games-drag",
        "games",
        "things to drag have targets, ids and sounds of their own",
    ],
    [
        "games-scripted",
        "games",
        "a game that runs a script of its own is new and has its own rules",
    ],
    [
        "games-colors",
        "games",
        "a theme for games has its own colors and contrast checks",
    ],
    ["games-modernize", "games", "turns an older game page into the new kind"],
    [
        "games-widget",
        "games",
        "an activity made in another program is only put into a page",
    ],
    [
        "export-files",
        "check-before-publishing",
        "Bloom.exe can make an ePUB or a BloomPUB file, and no page says how",
    ],
    [
        "videos-and-sign-language",
        "root",
        "the feature index has trimming, sizes and files of videos, and no page says more",
    ],
    [
        "spreadsheets",
        "root",
        "Bloom can export and import a book as a spreadsheet, and no page says how",
    ],
].map(([name, parent, why]) => ({ name, parent, why }));

const kRoot = "root";
/** What the root names in place of a skill, until the skill is there. */
const kStandIns = { "format/games.md": "games" };

/** The text of a page. Windows may have checked it out with carriage returns, which do not ship. */
export const readPage = (page) =>
    fs.readFileSync(path.join(kPackage, page), "utf8").replaceAll("\r\n", "\n");

/** The pages that a text links to. */
const linksIn = (page, text) =>
    [...text.matchAll(/\]\(([^)\s#]+\.md)(?:#[^)]*)?\)/g)].map(([, to]) =>
        path.posix.join(path.posix.dirname(page), to),
    );

/** The name of the skill in this page, or undefined if the page is not one. */
const skillIn = (page) =>
    page === "SKILL.md"
        ? kRoot
        : (/^skills\/([^/]+)\/SKILL\.md$/.exec(page)?.[1] ?? kStandIns[page]);

/**
 * All skills, by name: `page`, `length` in characters, the `fields` at its top, the skills that it names under "Which skill
 * to open" (`children`), the ones that it says to read first (`up`), and the others that it links to (`across`).
 */
export function readSkills() {
    const pages = [
        "SKILL.md",
        ...Object.keys(kStandIns),
        ...fs
            .readdirSync(path.join(kPackage, "skills"))
            .sort()
            .map((folder) => `skills/${folder}/SKILL.md`),
    ].filter((page) => fs.existsSync(path.join(kPackage, page)));
    return new Map(
        pages.map((page) => {
            const text = readPage(page);
            const top = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
            const table =
                /\n## Which skill to open\n([\s\S]*?)(?=\n## |$)/.exec(
                    text,
                )?.[1] ?? "";
            const rows = table.split("\n").filter((l) => l.startsWith("|"));
            const skillsIn = (part) => [
                ...new Set(linksIn(page, part).map(skillIn).filter(Boolean)),
            ];
            const children = skillsIn(rows.join("\n"));
            const up = [
                ...text.matchAll(
                    /^Read \[`([\w-]+)`\]\([^)]+\) first, if you have not already\.$/gm,
                ),
            ].map(([, name]) => name);
            return [
                skillIn(page),
                {
                    page,
                    text,
                    length: text.length,
                    fields: Object.fromEntries(
                        top.split("\n").map((line) => {
                            const at = line.indexOf(": ");
                            return [line.slice(0, at), line.slice(at + 2)];
                        }),
                    ),
                    children,
                    up,
                    across: skillsIn(text).filter(
                        (name) =>
                            !children.includes(name) && !up.includes(name),
                    ),
                    isStandIn: page in kStandIns,
                },
            ];
        }),
    );
}

/** The ways from the root to each skill, as lists of names. */
export function findPaths(skills) {
    const from = (name, before) => {
        if (before.includes(name))
            throw new Error(`A circle: ${[...before, name].join(" > ")}`);
        const here = [...before, name];
        return [
            here,
            ...skills.get(name).children.flatMap((child) => from(child, here)),
        ];
    };
    return from(kRoot, []);
}

/** How many characters somebody reads who opens all skills on this way. */
export const lengthOfPath = (skills, names) =>
    names.reduce((sum, name) => sum + skills.get(name).length, 0);

const inTokens = (characters) =>
    Math.round(characters / 4).toLocaleString("en-US");

/** The text of SKILL-TREE.svg. */
export function makeTreePicture() {
    const skills = readSkills();
    const [rowHeight, boxHeight, boxWidth, columnWidth] = [32, 24, 250, 310];
    const lines = [];
    const boxes = [];
    let rows = 0;

    /** Draw a skill and all below it, each in a row of its own but beside the middle of its children. Returns its y. */
    const draw = (name, depth) => {
        const skill = skills.get(name); // undefined for one that we do not have yet
        const children = [
            ...(skill?.children ?? []),
            ...kGaps
                .filter((gap) => gap.parent === name)
                .map((gap) => gap.name),
        ];
        const left = depth * columnWidth;
        const heights = children.map((child) => draw(child, depth + 1));
        const y = heights.length
            ? (heights[0] + heights.at(-1)) / 2
            : rows++ * rowHeight + boxHeight;
        const right = left + boxWidth;
        const middle = right + (columnWidth - boxWidth) / 2;
        for (const to of heights)
            lines.push(
                `<path d="M${right} ${y}C${middle} ${y} ${middle} ${to} ${left + columnWidth} ${to}"/>`,
            );
        const kind = !skill ? "gap" : name === kRoot ? "root" : "skill";
        const label = `${skill?.up.length ? "↑ " : ""}${name}`;
        const across = skill?.across.length
            ? `<text class="across" x="${children.length ? left : right + 10}" y="${y + (children.length ? 28 : 5)}">→ ${skill.across.join(", ")}</text>`
            : "";
        boxes.push(
            `<g class="${kind}"><rect x="${left}" y="${y - boxHeight / 2}" width="${boxWidth}" height="${boxHeight}" rx="${skill?.isStandIn ? 12 : 4}"/>` +
                `<text x="${left + 10}" y="${y + 5}">${label}</text>` +
                `<text x="${right - 10}" y="${y + 5}" text-anchor="end">${skill ? inTokens(skill.length) : ""}</text></g>${across}`,
        );
        return y;
    };
    draw(kRoot, 0);

    // Its own white background, because GitHub also shows it on a dark page.
    const [width, height] = [columnWidth * 3 + 330, rows * rowHeight + 16];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 0 ${width} ${height}" width="${width}" height="${height}">
<!-- Written by build/assistant-skill-tree.mjs. Do not edit this file by hand. -->
<style>
    text { font: 13px "Segoe UI", sans-serif; fill: #222; }
    path { fill: none; stroke: #aaa; }
    rect { fill: #e8f4f6; stroke: #1d94a4; }
    .root rect { fill: #1d94a4; }
    .root text { fill: #fff; }
    .gap rect { fill: none; stroke: #999; stroke-dasharray: 5 4; }
    .gap text { fill: #777; }
    .across { font-size: 11px; fill: #777; }
</style>
<rect x="-12" width="${width}" height="${height}" style="fill: #fff; stroke: none"/>
${[...lines, ...boxes].join("\n")}
</svg>
`;
}

/** The text of SKILL-TREE.md. */
export function makeTreePage() {
    const skills = readSkills();
    const paths = findPaths(skills)
        .slice(1)
        .map((way) => ({ way, length: lengthOfPath(skills, way) }))
        .sort((a, b) => b.length - a.length);
    return `# The skills of Bloom's Assistant

<!-- Written by build/assistant-skill-tree.mjs from the skills themselves. Do not edit this file by hand. -->

The Assistant's AI always reads the root, \`assistant-skills/SKILL.md\`. Every other skill is for one kind of job. The number is the size of
a skill in tokens (characters divided by 4).

- **A line** goes from a skill to one that it names as a choice.
- **↑** marks a skill that says to read the skill before it first.
- **→** beside a skill names others, elsewhere in the tree, to which it sends the AI for a part of the job.
- **A dashed box** is a skill that we want and do not have yet.
- **A round box** is a page that is not a skill yet.

![The tree of the skills](SKILL-TREE.svg)

## What each job costs to read

The root and the skills on the way to this one, in tokens. The pages that are only looked up (\`core/\` and \`format/\`) are not counted.

| Skill | On the way | Tokens | May send the AI on to |
| --- | --- | --- | --- |
${paths.map(({ way, length }) => `| ${way.at(-1)} | ${way.slice(0, -1).join(", ")} | ${inTokens(length)} | ${skills.get(way.at(-1)).across.join(", ")} |`).join("\n")}

## Skills that we do not have yet

The list is in \`build/assistant-skill-tree.mjs\`.

| Skill | Under | Why |
| --- | --- | --- |
${kGaps.map(({ name, parent, why }) => `| ${name} | ${parent} | ${why} |`).join("\n")}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    fs.writeFileSync(kTreePath, makeTreePage());
    fs.writeFileSync(kPicturePath, makeTreePicture());
    console.log(`Wrote ${path.relative(kRepo, kTreePath)} and its picture`);
}
