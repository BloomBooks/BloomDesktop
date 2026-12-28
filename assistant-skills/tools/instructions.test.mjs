// Checks the pages themselves: that the ones that nearly every chat reads stay short, and that their links lead somewhere.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const kPackage = fileURLToPath(new URL("..", import.meta.url));
// Windows may have checked the pages out with a carriage return on each line, which is not in the shipped text.
const read = (page) =>
    fs.readFileSync(path.join(kPackage, page), "utf8").replaceAll("\r\n", "\n");

const kMostInSkill = 12500;
/** SKILL.md with one page about what the job is about: some 6,000 tokens. */
const kMostForOnePageJob = 24000;

/** The pages that SKILL.md offers for a job on one page. */
const pagesForOnePageJob = () => {
    const section = /\n### Which page to read\n([\s\S]*?)\n## /.exec(
        read("SKILL.md"),
    );
    assert.ok(section, 'SKILL.md has no section "Which page to read"');
    return [...section[1].matchAll(/\]\(([\w./-]+\.md)\)/g)].map(
        ([, page]) => page,
    );
};

test("SKILL.md stays short", () => {
    const { length } = read("SKILL.md");
    assert.ok(
        length <= kMostInSkill,
        `SKILL.md has ${length} characters, and at most ${kMostInSkill} are allowed, because every chat reads and pays for all of it. ` +
            "Move what only a job on many books, on layout or on uploading needs to a page in core/, and what is about one part of a book to its page in format/. " +
            "Do not move a rule that protects the person's books, money or privacy and that holds for a job on one page.",
    );
});

test("a job on one page reads little", () => {
    const pages = pagesForOnePageJob();
    assert.ok(pages.length > 10, "found too few pages: " + pages.join(", "));
    const skill = read("SKILL.md").length;
    const tooLong = pages
        .map((page) => ({ page, length: read(page).length }))
        .filter(({ length }) => skill + length > kMostForOnePageJob)
        .map(({ page, length }) => `${page}: ${length}`);
    assert.deepEqual(
        tooLong,
        [],
        `with SKILL.md (${skill}), these pages have more than ${kMostForOnePageJob} characters. Split such a page in two by what a job is about, ` +
            'as format/canvas.md and format/canvas-elements.md are, and give both a place under "Which page to read" in SKILL.md',
    );
});

test("every link in the pages leads to a file, and to a heading of it", () => {
    const pages = fs
        .readdirSync(kPackage, { recursive: true })
        .filter((name) => name.endsWith(".md"))
        .map((name) => name.replaceAll("\\", "/"));
    assert.ok(pages.includes("format/canvas.md"));
    // As GitHub makes them.
    const anchors = (page) =>
        [...read(page).matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
            heading
                .toLowerCase()
                .replace(/[^\p{L}\p{N} _-]/gu, "")
                .replaceAll(" ", "-"),
        );
    const problems = pages.flatMap((page) => {
        const text = read(page).replace(/```[\s\S]*?```|`[^`\n]*`/g, "");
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
