#!/usr/bin/env node
// Sends a person's request again to a Claude that has only a copy of assistant-skills and of some books, and fails when that
// Claude went to the source of Bloom or to the original books. Run it without arguments for help.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const kUsage = `Replays a request in a new folder with copies of assistant-skills and the books.

  node replay.mjs --folder <new folder> --collection <folder> --book <name> [--book <name>...]
      --words <file> --request "<the request>" --config <Claude config folder> [--model <model>]

  --folder      a folder that does not exist yet, outside every repo and outside Documents/Bloom
  --collection  the collection to copy, as it was before the request
  --words       the words that Bloom gives the AI. {skills}, {collection} and {node} become the paths of the copies
  --request     may be given several times, for requests that follow one another
  --config      a config folder where somebody has signed in, without a developer's instructions and skills
  --prepare     only make the folder

It prints the transcript, for "review.mjs digest". Exit code: 0 done, 1 not done, 2 the AI went outside its folder,
so the replay proves nothing.`;

/** `text` with forward slashes and in lower case, so that a path can be found in any spelling, JSON's too. */
const loose = (text) =>
    text
        .replace(/\\+/g, "/")
        .replace(/\/{2,}/g, "/")
        .replace(/(^|[^\w])\/([a-z])\//gi, "$1$2:/")
        .toLowerCase();

const isInside = (file, folder) =>
    (loose(path.resolve(file)) + "/").startsWith(
        loose(path.resolve(folder)) + "/",
    );

/** The worktrees of this repo, any of which holds Bloom's source. */
const worktrees = () =>
    execFileSync("git", ["worktree", "list", "--porcelain"], {
        cwd: path.dirname(fileURLToPath(import.meta.url)),
        encoding: "utf8",
    })
        .split(/\r?\n/)
        .filter((line) => line.startsWith("worktree "))
        .map((line) => line.slice("worktree ".length));

/** The copied bloom.mjs with no running Bloom to be found, because those belong to the developer. */
export function hideRunningBlooms(source) {
    const start = "async function runningBlooms() {";
    if (source.split(start).length !== 2)
        throw new Error(
            "bloom.mjs no longer has the function runningBlooms, so the replay would find the developer's Blooms. Change hideRunningBlooms in replay.mjs.",
        );
    return source.replace(start, `${start}\n    return [];`);
}

/** Makes the folder of a replay: { skills, collection }. */
export function prepareReplay({
    folder,
    collection,
    books,
    skills,
    forbidden,
}) {
    if (fs.existsSync(folder))
        throw new Error(`${folder} exists already. Name a new folder.`);
    const inRepo = forbidden.find((repo) => isInside(folder, repo));
    if (inRepo)
        throw new Error(`${folder} is in ${inRepo}, beside Bloom's source.`);
    for (const book of books)
        if (!fs.existsSync(path.join(collection, book)))
            throw new Error(`There is no book "${book}" in ${collection}.`);

    const copies = {
        skills: path.join(folder, "assistant-skills"),
        collection: path.join(folder, "books", path.basename(collection)),
    };
    fs.cpSync(skills, copies.skills, { recursive: true });
    const tool = path.join(copies.skills, "tools/bloom/bloom.mjs");
    fs.writeFileSync(tool, hideRunningBlooms(fs.readFileSync(tool, "utf8")));

    fs.mkdirSync(copies.collection, { recursive: true });
    for (const item of fs.readdirSync(collection, { withFileTypes: true }))
        if (item.isFile() || books.includes(item.name))
            fs.cpSync(
                path.join(collection, item.name),
                path.join(copies.collection, item.name),
                { recursive: true },
            );
    return copies;
}

/** Which of the `forbidden` folders the AI named in a call, from the lines of a transcript. */
export function foldersTouched(lines, forbidden) {
    const calls = lines
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line))
        .filter((record) => record.type === "assistant")
        .flatMap((record) => record.message?.content ?? [])
        .filter((part) => part.type === "tool_use")
        .map((part) => loose(JSON.stringify(part.input)));
    return forbidden.filter((folder) => {
        const wanted = loose(path.resolve(folder));
        return calls.some((call) => {
            const at = call.indexOf(wanted);
            // "D:/bloom/one" is not in "D:/bloom/one-more".
            return at >= 0 && !/[\w-]/.test(call[at + wanted.length] ?? "");
        });
    });
}

/**
 * The environment of the Claude in a replay. It must not find out that a Claude Code session started this program: some
 * versions then refuse to start, and others take themselves for a part of that session. ClaudeAssistant.cs does the same.
 */
export function replayEnvironment(environment, config) {
    const isOfSession = (name) => /^(CLAUDECODE$|CLAUDE_CODE_)/.test(name);
    return {
        ...Object.fromEntries(
            Object.entries(environment).filter(([name]) => !isOfSession(name)),
        ),
        CLAUDE_CONFIG_DIR: path.resolve(config),
    };
}

function findTranscript(config, sessionId) {
    const projects = path.join(config, "projects");
    const found = fs
        .readdirSync(projects)
        .map((name) => path.join(projects, name, `${sessionId}.jsonl`))
        .find((file) => fs.existsSync(file));
    if (!found)
        throw new Error(`No transcript of ${sessionId} is in ${projects}.`);
    return found;
}

function main() {
    const text = { type: "string" };
    const { values } = parseArgs({
        options: {
            folder: text,
            collection: text,
            book: { ...text, multiple: true },
            words: text,
            request: { ...text, multiple: true },
            config: text,
            model: text,
            prepare: { type: "boolean" },
        },
    });
    const needed = ["folder", "collection", "book"].concat(
        values.prepare ? [] : ["words", "request", "config"],
    );
    if (needed.some((name) => !values[name])) {
        console.log(kUsage);
        return 1;
    }
    const folder = path.resolve(values.folder);
    const forbidden = worktrees();
    const copies = prepareReplay({
        folder,
        collection: path.resolve(values.collection),
        books: values.book,
        skills: fileURLToPath(
            new URL("../../../assistant-skills", import.meta.url),
        ),
        forbidden,
    });
    console.log(`Copies: ${folder}`);
    if (values.prepare) return 0;

    const words = fs
        .readFileSync(values.words, "utf8")
        .replaceAll("{skills}", copies.skills)
        .replaceAll("{collection}", copies.collection)
        .replaceAll("{node}", process.execPath);
    let sessionId;
    for (const prompt of [words, ...values.request]) {
        const run = spawnSync(
            "claude",
            [
                "-p",
                "--output-format",
                "json",
                "--allowedTools",
                "Bash,PowerShell,Read,Write,Edit,Glob,Grep",
                ...(values.model ? ["--model", values.model] : []),
                ...(sessionId ? ["--resume", sessionId] : []),
            ],
            {
                cwd: folder,
                input: prompt,
                encoding: "utf8",
                env: replayEnvironment(process.env, values.config),
                maxBuffer: 1e8,
            },
        );
        if (run.error) throw run.error;
        if (run.status !== 0)
            throw new Error(`Claude failed: ${run.stderr || run.stdout}`);
        const reply = JSON.parse(run.stdout);
        sessionId = reply.session_id;
        console.log(
            `\n> ${prompt === words ? "(the words)" : prompt}\n${reply.result}\n(${Math.round(reply.duration_ms / 1000)} s)`,
        );
    }
    const transcript = findTranscript(path.resolve(values.config), sessionId);
    console.log(`\nTranscript: ${transcript}`);
    const touched = foldersTouched(
        fs.readFileSync(transcript, "utf8").split("\n"),
        [...forbidden, path.resolve(values.collection)],
    );
    if (!touched.length) return 0;
    console.log(
        `The AI went outside its folder, so this replay proves nothing: ${touched.join(", ")}`,
    );
    return 2;
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
    try {
        process.exitCode = main();
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
