import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { foldersTouched, prepareReplay, replayEnvironment } from "./replay.mjs";

const kSkills = fileURLToPath(
    new URL("../../../assistant-skills", import.meta.url),
);

function makeCollection(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-replay-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const collection = path.join(root, "Mine");
    for (const book of ["One", "Two"]) {
        fs.mkdirSync(path.join(collection, book), { recursive: true });
        fs.writeFileSync(path.join(collection, book, `${book}.htm`), book);
    }
    fs.writeFileSync(path.join(collection, "Mine.bloomCollection"), "<x/>");
    return { root, collection };
}

test("a replay gets copies of assistant-skills and of the named books, and its tool finds no running Bloom", (t) => {
    const { root, collection } = makeCollection(t);
    const folder = path.join(root, "replay");
    const copies = prepareReplay({
        folder,
        collection,
        books: ["One"],
        skills: kSkills,
        forbidden: [],
    });
    assert.deepEqual(fs.readdirSync(copies.collection).sort(), [
        "Mine.bloomCollection",
        "One",
    ]);
    assert.ok(fs.existsSync(path.join(copies.skills, "SKILL.md")));
    assert.match(
        fs.readFileSync(
            path.join(copies.skills, "tools/bloom/bloom.mjs"),
            "utf8",
        ),
        /async function runningBlooms\(\) \{\s+return \[\];/,
    );
});

test("a replay is refused beside Bloom's source, in a folder that exists, and for a book that is not there", (t) => {
    const { root, collection } = makeCollection(t);
    const prepare = (more) =>
        prepareReplay({
            folder: path.join(root, "replay"),
            collection,
            books: ["One"],
            skills: kSkills,
            forbidden: [],
            ...more,
        });
    assert.throws(() => prepare({ forbidden: [root] }), /beside Bloom's/);
    assert.throws(() => prepare({ folder: collection }), /exists already/);
    assert.throws(() => prepare({ books: ["Three"] }), /no book "Three"/);
    assert.ok(!fs.existsSync(path.join(root, "replay")));
});

test("a call that names a forbidden folder is found in each way of writing the path", () => {
    const line = (command) =>
        JSON.stringify({
            type: "assistant",
            message: { content: [{ type: "tool_use", input: { command } }] },
        });
    const touched = (command) =>
        foldersTouched([line(command), ""], ["D:\\bloom\\one"]).length;
    assert.equal(touched("type D:\\bloom\\one\\src\\Book.cs"), 1);
    assert.equal(touched('cat "d:/bloom/one/src/Book.cs"'), 1);
    assert.equal(touched("ls /d/bloom/one"), 1);
    assert.equal(touched("ls /d/bloom/one-more"), 0);
    assert.equal(touched("ls C:/scratch"), 0);
    assert.equal(
        foldersTouched(
            [
                JSON.stringify({
                    type: "user",
                    message: { content: "D:/bloom/one" },
                }),
            ],
            ["D:/bloom/one"],
        ).length,
        0,
        "what the person or a tool wrote is no call of the AI",
    );
});

test("the Claude of a replay does not find out that a Claude Code session started it", () => {
    const environment = replayEnvironment(
        {
            CLAUDECODE: "1",
            CLAUDE_CODE_CHILD_SESSION: "1",
            CLAUDE_CONFIG_DIR: "C:/mine",
            PATH: "C:/programs",
        },
        "C:/clean",
    );
    assert.deepEqual(environment, {
        CLAUDE_CONFIG_DIR: path.resolve("C:/clean"),
        PATH: "C:/programs",
    });
});
