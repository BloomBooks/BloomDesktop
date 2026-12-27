// node --test ".claude/skills/improve-assistant/*.test.mjs"

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { analyzeSession, formatDigest } from "./digest.mjs";
import { Ledger } from "./ledger.mjs";
import { pathsIn, placeOf } from "./places.mjs";
import {
    findSessions,
    lineBeforeRequest,
    openings,
    readConnectWords,
} from "./transcripts.mjs";

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "improve-assistant-"));
after(() => fs.rmSync(temp, { recursive: true, force: true }));

const skills = "D:\\Bloom\\assistant-skills";
const collection = "C:\\Users\\ann\\Documents\\Bloom\\Ann's Books";
const words = `${openings[0]} Bloom wrote this message for you.

Read these instructions:
${skills}\\SKILL.md

My collection of books: ${collection}
Node, to run the tools that the instructions describe: use the one on this computer`;

// Each builder makes one line of a transcript. `second` is the time after the start.
const at = (second) =>
    new Date(Date.UTC(2027, 0, 1) + second * 1000).toISOString();
const line = (type, content, second, rest) =>
    JSON.stringify({
        type,
        timestamp: at(second),
        cwd: "C:\\work",
        message: { role: type, content },
        ...rest,
    });
const person = (text, second, rest) => line("user", text, second, rest);
const says = (text, second) =>
    line("assistant", [{ type: "text", text }], second);
const calls = (id, name, input, second) =>
    line("assistant", [{ type: "tool_use", id, name, input }], second);
const result = (id, content, second, isError) =>
    line(
        "user",
        [{ type: "tool_result", tool_use_id: id, content, is_error: isError }],
        second,
    );

function writeSession(name, lines, config = "config") {
    const file = path.join(
        temp,
        config,
        "projects",
        "C--work",
        `${name}.jsonl`,
    );
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join("\n") + "\n");
    return file;
}

test("the opening sentence and the line before the request are still those that Bloom composes", () => {
    const source = path.join(
        import.meta.dirname,
        "../../../src/BloomExe/AssistantSkills.cs",
    );
    assert.ok(
        fs.readFileSync(source, "utf8").includes(`"${lineBeforeRequest}"`),
        `AssistantSkills.cs no longer has "${lineBeforeRequest}"`,
    );
    assert.ok(
        fs.readFileSync(source, "utf8").includes(openings.at(-1)),
        `AssistantSkills.cs no longer has "${openings.at(-1)}". Add its new opening to \`openings\` in transcripts.mjs.`,
    );
});

test("the words are read when they are pasted, in either form of path", () => {
    const pasted = `<pasted_content id="1">\n${words}\n</pasted_content id="1">`;
    const read = readConnectWords(pasted);
    assert.equal(read.skillsFolder, skills);
    assert.equal(read.collection, collection);
    assert.ok(!read.words.includes("pasted_content"));
    const slashes = words.replace(
        `${skills}\\SKILL.md`,
        "/opt/bloom/assistant-skills/SKILL.md",
    );
    assert.equal(
        readConnectWords(slashes).skillsFolder,
        "/opt/bloom/assistant-skills",
    );
});

test("a request in the same message as the words is a request of the person", async () => {
    const file = writeSession(
        "in the Assistant",
        [
            person(
                `${words}\n\n${lineBeforeRequest}\n\n[In Bloom now: edit tab]\n\nremove page 6`,
                0,
            ),
            says("Done.", 10),
        ],
        "together",
    );
    const session = await analyzeSession(file);
    assert.equal(session.collection, collection);
    assert.ok(!session.connect.words.includes("remove page 6"));
    const [removing] = session.requests;
    assert.ok(!removing.connect);
    assert.equal(removing.text, "[In Bloom now: edit tab]\n\nremove page 6");
    const { found } = await findSessions(path.join(temp, "together"));
    assert.equal(found[0].requests, 1);
});

test("a session counts when the person gave the words, first or later, and not when it only has them", async () => {
    writeSession("first", [person(words, 0)], "tag");
    writeSession(
        "later",
        [person("make a comic", 0), person(words, 20)],
        "tag",
    );
    writeSession("brief", [person("x".repeat(400) + words, 0)], "tag");
    writeSession(
        "read by a tool",
        [
            person("Look at AssistantSkills.cs", 0),
            calls("a", "Read", {}, 1),
            result("a", words, 2),
        ],
        "tag",
    );
    writeSession(
        "another agent",
        [person(words, 0, { origin: { kind: "peer" } })],
        "tag",
    );
    writeSession("nothing to do with it", [person("hello", 0)], "tag");
    const { total, found, mentions } = await findSessions(
        path.join(temp, "tag"),
    );
    assert.equal(total, 6);
    assert.deepEqual(found.map((one) => one.id).sort(), ["first", "later"]);
    assert.deepEqual(mentions.map((one) => one.id).sort(), [
        "another agent",
        "brief",
        "read by a tool",
    ]);
});

test("the digest gives each request its time, calls, programs, failures and words", async () => {
    const file = writeSession("digest", [
        person(words, 0),
        says("I'm ready. What would you like to do?", 10),
        person("remove page 6", 100),
        calls("a", "Read", { file_path: `${skills}\\core\\tools.md` }, 101),
        result("a", "…", 102),
        calls(
            "b",
            "Bash",
            {
                command: `P="D:/Bloom"\ngrep -n page "$P/browser/bloom.js"\ncat > cut.mjs <<'EOF'\nimport fs from "node:fs";\nEOF\nnode cut.mjs`,
            },
            103,
        ),
        result("b", "Error: no such page", 133),
        calls("c", "Bash", { command: "node cut.mjs" }, 134),
        result("c", "Exit code 1", 135, true),
        says("Done.", 190),
        person("no, the other page", 200),
        line(
            "user",
            [{ type: "text", text: "[Request interrupted by user]" }],
            210,
        ),
    ]);
    const session = await analyzeSession(file);
    assert.equal(session.requests.length, 3);
    const [connecting, removing, correcting] = session.requests;
    assert.ok(connecting.connect);
    assert.deepEqual(connecting.questions, ["What would you like to do?"]);
    assert.equal(removing.seconds, 90);
    assert.equal(removing.toolSeconds, 32);
    assert.equal(removing.saidWords, 1);
    assert.ok(removing.slow);
    assert.ok(!connecting.slow);
    const [read, command, retry] = removing.calls;
    assert.deepEqual(read.places, [
        {
            name: "D:/Bloom/assistant-skills/core/tools.md",
            place: "assistant-skills",
        },
    ]);
    assert.deepEqual(
        command.places.map((one) => one.place),
        ["bloom"],
    );
    assert.deepEqual(command.programs[0].start, ['import fs from "node:fs";']);
    assert.match(command.failure, /in its output: Error: no such page/);
    assert.equal(retry.failure, "Exit code 1");
    assert.ok(correcting.interrupted);
    const markdown = formatDigest(session, { id: "digest" });
    assert.match(
        markdown,
        /\| 2 \| remove page 6 \| 1m 30s \| 32s \| 3 \| 1, 1 \| 1 \| 1 \| 2 \| SLOW \|/,
    );
    assert.match(markdown, /Read: <assistant-skills>\\core\\tools\.md/);
});

test("paths are found in commands, whatever way they are written", () => {
    const command =
        `$b="C:\\Users\\ann\\Documents\\Bloom\\Ann's Books"; node x.mjs "$b\\Dog" "$b@2" ` +
        `/d/games/a.txt "file:///C:/Users/ann/Documents/Bloom/Other%20Books/Cat/Cat.htm"`;
    const session = { collection, skillsFolders: [skills], cwd: "C:\\work" };
    const places = Object.fromEntries(
        pathsIn("PowerShell", { command }).map((name) => [
            name,
            placeOf(name, session),
        ]),
    );
    assert.deepEqual(places, {
        "C:/Users/ann/Documents/Bloom/Ann's Books/Dog": "books",
        "C:/Users/ann/Documents/Bloom/Ann's Books@2": "books",
        "C:/Users/ann/Documents/Bloom/Other Books/Cat/Cat.htm": "other books",
        "D:/games/a.txt": "elsewhere",
    });
    assert.equal(placeOf("C:/work/cut.mjs", session), "own");
    assert.equal(placeOf("src/BloomExe/Book/Book.cs", session), "bloom");
});

test("a session that grew after its review is digested from there", async () => {
    const lines = [
        person(words, 0),
        says("Ready.", 5),
        person("first request", 10),
        says("Done.", 20),
    ];
    const file = writeSession("grown", lines);
    const ledger = new Ledger(path.join(temp, "home"));
    assert.equal(ledger.review("grown"), undefined);
    assert.throws(() => ledger.markReviewed("grown", "nothing"), /No digest/);
    const before = await analyzeSession(file);
    ledger.saveDigest("grown", "…", { transcript: file, lines: before.lines });
    assert.equal(ledger.review("grown"), undefined, "a digest is not a review");
    // The session goes on between the digest and the mark.
    writeSession("grown", [
        ...lines,
        person("second request", 30),
        says("Done.", 40),
    ]);
    ledger.markReviewed("grown", "nothing to change");
    const review = ledger.review("grown");
    assert.equal(review.lines, 4);
    const rest = await analyzeSession(file, { afterLine: review.lines });
    assert.deepEqual(
        rest.requests.map((one) => one.text),
        ["second request"],
    );
    assert.equal(rest.collection, collection, "the words are still known");
});
