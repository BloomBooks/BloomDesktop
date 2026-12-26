#!/usr/bin/env node
// Has Bloom's AI Helper do a job with a model, and keeps the books, the time and what it cost. SKILL.md has the steps.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { costOf, tokensOf } from "./tokens.mjs";

const kUsage = `  node run.mjs make-books <evals folder>                        Once: makes the collection "Moon Books".
  node run.mjs job <evals folder> <model> <job> [<number>]      Does a job of jobs.json. Prints what came out.
  node run.mjs look <evals folder> <run> [<book>]                Plays the quizzes and games of the book, or of a new one.
  node run.mjs tokens <evals folder> <run>                      Counts the tokens of a run again.

<evals folder> is a folder outside every repo, with "collections" in it. <model> is a name in models.json.`;

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Only harmless variables, so that no key of the developer reaches the AI. */
const kHarmless =
    /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES.*|COMMONPROGRAM.*|PROGRAMW6432|OS|NUMBER_OF_PROCESSORS|PROCESSOR_.*|USERNAME|USERDOMAIN|COMPUTERNAME|PSMODULEPATH|ALLUSERSPROFILE|PUBLIC|TEMP|TMP|SHELL|DOTNET_ROOT|NVM_.*|VOLTA_HOME|PNPM_HOME)$/i;

function drive(evals, name, run, spec = "ai-helper-jobs", inputs = evals) {
    fs.mkdirSync(path.join(evals, "logs"), { recursive: true });
    const file = path.join(evals, "logs", `${name}.json`);
    fs.writeFileSync(file, JSON.stringify(run, null, 4));
    const log = fs.openSync(path.join(evals, "logs", `${name}.log`), "w");
    return spawnSync(
        "cmd.exe",
        [
            "/c",
            `pnpm exec playwright test tests/${spec}.manual.ts --trace off --output ${path.join(evals, "logs", name)}`,
        ],
        {
            cwd: path.join(repo, "src/BloomE2E"),
            stdio: ["ignore", log, log],
            windowsHide: true,
            env: {
                ...Object.fromEntries(
                    Object.entries(process.env).filter(([key]) =>
                        kHarmless.test(key),
                    ),
                ),
                FEEDBACK: "off",
                PLAYWRIGHT_INCLUDE_MANUAL: "1",
                BLOOM_AUTOMATION_MONITOR: "headless",
                BLOOM_TESTING_INPUTS_DIR: inputs,
                BLOOM_EVALS_RUN: file,
                // For trial-build.patch.
                BLOOM_EVALS_FOLDER: path.join(evals, "programs"),
                BLOOM_EVALS_KEY_NAME: process.env.BLOOM_EVALS_KEY_NAME ?? "",
                BLOOM_EVALS_HIDDEN: path.join(repo, "src"),
            },
        },
    ).status;
}

/** Opens what a run left in Bloom's preview, plays it, and prints what happened. The pictures are in "played". */
function look(evals, name, book) {
    const run = path.join(evals, "runs", name);
    const result = read(path.join(run, "run.json"));
    const inputs = path.join(evals, "look", name);
    fs.cpSync(
        path.join(run, "after", result.collection),
        path.join(inputs, "collections", result.collection),
        { recursive: true },
    );
    const folder = path.join(run, "played");
    fs.mkdirSync(folder, { recursive: true });
    const status = drive(
        evals,
        `look-${name}`,
        { collection: result.collection, book: book ?? result.book, folder },
        "ai-helper-jobs-look",
        inputs,
    );
    fs.rmSync(inputs, { recursive: true });
    const played = path.join(folder, "played.txt");
    if (fs.existsSync(played)) console.log(fs.readFileSync(played, "utf8"));
    if (status) console.log(`Not all went well. See logs/look-${name}.log`);
    return status;
}

/** Adds the tokens and what they cost at OpenRouter's prices to the result of a run, and prints the row. */
function count(folder, prices) {
    const file = path.join(folder, "run.json");
    const result = read(file);
    const { steps, calls, opening, sourceReads } = tokensOf(result, folder);
    Object.assign(result, {
        steps,
        sourceReads,
        tokens: {
            input: calls.reduce((sum, c) => sum + c.input, 0),
            cached: calls.reduce((sum, c) => sum + c.cached, 0),
            output: calls.reduce((sum, c) => sum + c.output, 0),
        },
        dollars: costOf(calls, prices[result.model]),
        dollarsOfOpening: costOf(opening, prices[result.model]),
    });
    fs.writeFileSync(file, JSON.stringify(result, null, 4));
    const { minutes, tokens, dollars, dollarsOfOpening, problem } = result;
    console.log(
        JSON.stringify({
            run: path.basename(folder),
            minutes,
            steps,
            tokens,
            dollars,
            dollarsOfOpening,
            problem,
            asked: result.asked.length,
        }),
    );
    if (sourceReads)
        console.log(
            `The AI read Bloom's source in ${sourceReads} steps, which a person's AI cannot do. This run proves nothing.`,
        );
    for (const m of result.messages) console.log(`[${m.kind}] ${m.text}`);
}

async function main() {
    const [command, evalsGiven, modelName, job, number = "1"] =
        process.argv.slice(2);
    if (!command || !evalsGiven) {
        console.log(kUsage);
        return 1;
    }
    const evals = path.resolve(evalsGiven);
    if (command === "make-books") {
        const folder = path.join(evals, "collections", "Moon Books");
        return drive(evals, "make-books", { do: "make-books", folder });
    }
    if (command === "look") return look(evals, modelName, job);
    const models = read(path.join(here, "models.json"));
    const reply = await fetch("https://openrouter.ai/api/v1/models");
    const offered = (await reply.json()).data;
    const prices = Object.fromEntries(
        Object.values(models).map((m) => [
            m.model,
            offered.find((o) => o.id === m.onOpenRouter)?.pricing,
        ]),
    );
    if (command === "tokens") {
        count(path.join(evals, "runs", modelName), prices);
        return 0;
    }
    const jobs = read(path.join(here, "jobs.json"));
    const name = `${modelName}-${job}-${number}`;
    const folder = path.join(evals, "runs", name);
    if (fs.existsSync(folder)) throw new Error(`${folder} exists already.`);
    const { assistant, model, thinking } = models[modelName];
    const { book, page, text, collection } = jobs[job];
    const status = drive(evals, name, {
        do: "job",
        folder,
        assistant,
        model,
        thinking,
        book,
        page,
        text,
        collection,
        minutes: 40,
    });
    if (!fs.existsSync(path.join(folder, "run.json"))) {
        console.log(`${name} failed. See logs/${name}.log`);
        return status || 1;
    }
    count(folder, prices);
    return status;
}

process.exitCode = await main();
