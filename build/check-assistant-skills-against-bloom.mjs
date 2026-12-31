// Tells whether the validator in assistant-skills still agrees with Bloom. It has Bloom
// update and save copies of the shared test books, and then nothing that Bloom wrote may break a rule of the validator.
// When it fails, Bloom's format has changed or a rule is wrong. Correct the rule, its page and its test.
//
//   node build/get-testing-inputs.mjs
//   node build/check-assistant-skills-against-bloom.mjs <Bloom.exe>

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const kBloomsAtOnce = 4;
// Bloom marks text for recording when it updates a book, so a word that nobody recorded shows up only then.
const kUnfinished = ["audio/file-missing"];
const repo = fileURLToPath(new URL("..", import.meta.url));
const testCollections = path.join(repo, "output/testing-inputs/collections");
const validator = path.join(
    repo,
    "assistant-skills/tools/validate/validate-book.mjs",
);

/** What the validator says about each book of a collection: Map of book id → { name, folder, findings }. */
function validate(collection) {
    let output;
    try {
        output = execFileSync(
            process.execPath,
            [validator, collection, "--json"],
            { encoding: "utf8", maxBuffer: 1e9 },
        );
    } catch (error) {
        // It exits with 1 when a book has an error, and still prints everything.
        if (error.status !== 1) throw error;
        output = error.stdout;
    }
    return new Map(
        JSON.parse(output).books.map((book) => {
            const meta = path.join(book.folder, "meta.json");
            const id = JSON.parse(fs.readFileSync(meta, "utf8")).bookInstanceId;
            return [id, book];
        }),
    );
}

/**
 * Has Bloom update every book of a collection. Rejects when Bloom reports a failure.
 *
 * Each Bloom keeps its user settings in a folder of its own (`settingsFolder`): several Blooms run at once, and a
 * Bloom that starts while another one writes the user.config that every Bloom of its version shares cannot open it,
 * and exits at once. A folder of its own also leaves the settings of whoever runs the check alone.
 */
const update = (bloom, collection, settingsFolder, env) =>
    new Promise((resolve, reject) => {
        const child = spawn(
            bloom,
            [
                "processBook",
                collection,
                "--user-settings-folder",
                settingsFolder,
            ],
            { windowsHide: true, env },
        );
        let output = "";
        child.stdout.on("data", (data) => (output += data));
        child.stderr.on("data", (data) => (output += data));
        child.on("error", reject);
        child.on("close", (code) =>
            code === 0
                ? resolve()
                : reject(
                      new Error(
                          `Bloom could not update ${path.basename(collection)} (exit code ${code}):\n${output}`,
                      ),
                  ),
        );
    });

/**
 * The findings that `after` has more often than `before`, by rule, without those that tell what is unfinished in the
 * book and nothing about Bloom's format: the severity "info", and kUnfinished.
 */
export function newFindings(before, after) {
    const count = (book) => {
        const counts = new Map();
        for (const { rule, severity } of book?.findings ?? [])
            if (severity !== "info" && !kUnfinished.includes(rule))
                counts.set(rule, (counts.get(rule) ?? 0) + 1);
        return counts;
    };
    const had = count(before);
    return [...count(after)]
        .filter(([rule, times]) => times > (had.get(rule) ?? 0))
        .map(([rule]) => after.findings.find((f) => f.rule === rule));
}

/** Runs the whole check: { problems, bookCount }. `env` is the environment of the Blooms that it starts. */
export async function checkAssistantSkills(bloom, { env = process.env } = {}) {
    if (!bloom || !fs.existsSync(bloom))
        throw new Error(
            "Name the Bloom.exe to check with: node build/check-assistant-skills-against-bloom.mjs <Bloom.exe>",
        );
    if (!fs.existsSync(testCollections))
        throw new Error(
            "The test books are not here. Run: node build/get-testing-inputs.mjs",
        );
    const temp = fs.mkdtempSync(
        path.join(os.tmpdir(), "assistant-skills-check-"),
    );
    const collections = path.join(temp, "collections");
    const problems = [];
    let bookCount = 0;
    try {
        fs.cpSync(testCollections, collections, { recursive: true });
        const checkCollection = async (name) => {
            const collection = path.join(collections, name);
            const settingsFolder = path.join(temp, "settings", name);
            fs.mkdirSync(settingsFolder, { recursive: true });
            const before = validate(collection);
            try {
                await update(bloom, collection, settingsFolder, env);
            } catch (error) {
                problems.push(error.message);
                return;
            }
            const after = validate(collection);
            for (const [id, book] of after) {
                bookCount++;
                const found = newFindings(before.get(id), book);
                console.log(
                    `${found.length ? "FAIL" : "ok  "} ${name}: ${book.name}`,
                );
                for (const { rule, message, line } of found)
                    problems.push(
                        `${name}, "${book.name}"${line ? `, line ${line}` : ""}: Bloom wrote something that breaks ${rule}: ${message}`,
                    );
            }
            if (after.size !== before.size)
                problems.push(
                    `${name} had ${before.size} books, and has ${after.size} after Bloom updated it.`,
                );
        };
        // Most of the time is each Bloom starting, so several work at once.
        const waiting = fs.readdirSync(collections);
        await Promise.all(
            Array.from({ length: kBloomsAtOnce }, async () => {
                while (waiting.length) await checkCollection(waiting.shift());
            }),
        );
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
    if (bookCount === 0) problems.push("No book was checked.");
    return { problems, bookCount };
}

async function main(bloom) {
    const { problems, bookCount } = await checkAssistantSkills(bloom);
    console.log(
        problems.length
            ? `\n${problems.join("\n\n")}`
            : `\nThe validator agrees with what Bloom wrote in ${bookCount} books.`,
    );
    return problems.length ? 1 : 0;
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url))
    try {
        process.exitCode = await main(process.argv[2]);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
