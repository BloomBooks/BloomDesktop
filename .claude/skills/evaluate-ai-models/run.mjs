#!/usr/bin/env node
// Has Bloom's Assistant do jobs with an AI model, and keeps the books, the time and what it cost. SKILL.md has the steps.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { costOf, tokensOf } from "./tokens.mjs";

const kUsage = `  node run.mjs setup <evals folder>
      Once: builds the trial Bloom and the test book there. Afterwards Windows opens Bloom files with it, until "finish".
  node run.mjs try <evals folder> <model>... [--jobs landscape,quiz,game] [--tries 2]
          [--max-plan-used 70] [--max-dollars <n> --key-name <variable>]
      Has each model of models.json do each job, until there are so many valid tries. It counts those that are there.
      --max-plan-used  stop when so many percent of a limit of the plan are used
      --max-dollars    for OpenRouter: what each model may cost, with what it has cost already. A try starts only when it
                       fits, by the price of the model and the dearest try so far.
      --key-name       for OpenRouter: the name of the Windows User variable that holds the key
  node run.mjs look <evals folder> <run>
      Makes the pictures and the report of a run again.
  node run.mjs finish <evals folder>
      Gives Bloom's files in Windows back to the Bloom that had them.
  Exit code: 0 done, 1 something failed, 2 stopped at a limit.

<evals folder> is a folder of about 1 GB outside the folder that holds your checkouts of Bloom.`;

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const tools = path.join(repo, "connect-my-ai", "tools");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, data) =>
    fs.writeFileSync(file, JSON.stringify(data, null, 4));
const foldersIn = (folder) =>
    fs.existsSync(folder)
        ? fs
              .readdirSync(folder, { withFileTypes: true })
              .filter((entry) => entry.isDirectory())
              .map((entry) => entry.name)
        : [];

// ---------------------------------------------------------------------------------------------
// Setting up

/** What a Bloom that starts takes over in Windows, so that a double-click on a file opens that Bloom. */
const kAssociations = [
    ".BloomCollection",
    ".BloomPack",
    ".BloomProblemBook",
    ".JoinBloomTC",
    "Bloom.BloomCollectionFile",
    "Bloom.BloomPackFile",
    "Bloom.BloomProblemBookFile",
    "Bloom.JoinBloomTCFile",
    ".BloomCollectionFile",
    ".BloomPackFile",
    ".BloomProblemBookFile",
    ".JoinBloomTCFile",
    "bloom",
].map((name) => `HKCU\\Software\\Classes\\${name}`);
const reg = (...args) => spawnSync("reg", args, { windowsHide: true }).status;

function saveAssociations(evals) {
    const folder = path.join(evals, "associations");
    if (fs.existsSync(folder)) return;
    fs.mkdirSync(folder);
    kAssociations.forEach((key, i) =>
        reg("export", key, path.join(folder, `${i}.reg`), "/y"),
    );
}

function finish(evals) {
    const folder = path.join(evals, "associations");
    kAssociations.forEach((key, i) => {
        const saved = path.join(folder, `${i}.reg`);
        reg("delete", key, "/f");
        if (fs.existsSync(saved) && reg("import", saved))
            throw new Error(`Windows did not take ${saved}.`);
    });
    fs.rmSync(folder, { recursive: true });
    console.log("Bloom's files belong to the Bloom again that had them.");
}

/** Has git put the patch into the source, or take it out, whatever the ends of the lines are in this checkout. */
function patchSource(...options) {
    const patch = fs
        .readFileSync(path.join(here, "trial-build.patch"), "utf8")
        .replaceAll("\r\n", "\n");
    execFileSync(
        "git",
        ["-C", repo, "apply", "--whitespace=nowarn", ...options, "-"],
        { input: patch, stdio: ["pipe", "inherit", "inherit"] },
    );
}

/** Builds Bloom with trial-build.patch, and puts all that an installed Bloom has into <evals>/bloom. */
function buildBloom(evals) {
    if (!fs.existsSync(path.join(repo, "output/browser")))
        throw new Error("Run ./init.sh first, which builds the front end.");
    execFileSync("git", ["-C", repo, "diff", "--quiet", "--", "src/BloomExe"]);
    patchSource();
    let output;
    try {
        output = execFileSync(
            "powershell",
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                path.join(repo, "build/agent-dotnet.ps1"),
                "build",
                path.join(repo, "src/BloomExe/BloomExe.csproj"),
                "-p:UseAppHost=true",
            ],
            { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
        );
    } finally {
        patchSource("--reverse");
    }
    const built = output.match(/ -> (.*)[\\/]Bloom\.dll/m)?.[1];
    if (!built) throw new Error(`No Bloom came out of the build:\n${output}`);
    const bloom = path.join(evals, "bloom");
    fs.rmSync(bloom, { recursive: true, force: true });
    const isForDevelopers =
        /\.test\.mjs$|\.map$|connect-my-ai.(README\.md|sources\.json)$/;
    for (const [from, to] of [
        [built, ""],
        [path.join(repo, "DistFiles"), ""],
        [path.join(repo, "output/browser"), "browser"],
        [path.join(repo, "connect-my-ai"), "connect-my-ai"],
    ])
        fs.cpSync(from, path.join(bloom, to), {
            recursive: true,
            filter: (file) => !isForDevelopers.test(file),
        });
}

// ---------------------------------------------------------------------------------------------
// Running

/** Only harmless variables, so that no key of the developer reaches the AI. */
const kHarmless =
    /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES.*|COMMONPROGRAM.*|PROGRAMW6432|OS|NUMBER_OF_PROCESSORS|PROCESSOR_.*|USERNAME|USERDOMAIN|COMPUTERNAME|PSMODULEPATH|ALLUSERSPROFILE|PUBLIC|TEMP|TMP|SHELL|DOTNET_ROOT|NVM_.*|VOLTA_HOME|PNPM_HOME)$/i;

/** Runs one of the two programs for Playwright that drive Bloom. Returns whether it went well. */
function drive(
    evals,
    name,
    run,
    { spec, inputs = evals, keyName = "", openRouter = "" },
) {
    fs.mkdirSync(path.join(evals, "logs"), { recursive: true });
    const file = path.join(evals, "logs", `${name}.json`);
    write(file, run);
    const log = fs.openSync(path.join(evals, "logs", `${name}.log`), "w");
    const { status } = spawnSync(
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
                BLOOM_EVALS_EXE: path.join(evals, "bloom", "Bloom.exe"),
                // For trial-build.patch.
                BLOOM_EVALS_FOLDER: path.join(evals, "programs"),
                BLOOM_EVALS_MODEL: run.model ?? "none",
                BLOOM_EVALS_KEY_NAME: keyName,
                BLOOM_EVALS_OPENROUTER: openRouter || "none",
                BLOOM_EVALS_HIDDEN: forbidden(evals)
                    .map((folder) => path.win32.normalize(folder))
                    .join(";"),
            },
        },
    );
    if (status) console.log(`${name} did not go well. See logs/${name}.log`);
    return status === 0;
}

/** Where an AI must not go: a person's computer has no source of Bloom, and other runs give answers away. */
const forbidden = (evals) => [path.dirname(repo), path.join(evals, "runs")];

/** Starts relay.mjs. Returns its program, and its address for Bloom. */
async function startRelay(notes, dollars, plugins) {
    const program = spawn(
        process.execPath,
        [
            path.join(here, "relay.mjs"),
            notes,
            String(dollars),
            ...(plugins ? [JSON.stringify(plugins)] : []),
        ],
        { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] },
    );
    const port = await new Promise((resolve, reject) => {
        program.stdout.once("data", (data) => resolve(Number(data)));
        program.once("exit", () => reject(new Error("relay.mjs ended.")));
    });
    return { program, address: `http://127.0.0.1:${port}/api/v1` };
}

/** What each model did in a run on OpenRouter: { "<model>, <thinking level>": { requests, dollars } }. */
function modelsUsed(notes) {
    const used = {};
    if (!fs.existsSync(notes)) return used;
    const requests = fs.readFileSync(notes, "utf8").trim().split("\n");
    for (const { model, level, dollars } of requests.map(JSON.parse)) {
        if (!model) continue;
        const entry = (used[`${model}, ${level}`] ??= {
            requests: 0,
            dollars: 0,
        });
        entry.requests++;
        entry.dollars += dollars;
    }
    return used;
}
const sumOfDollars = (used) =>
    +Object.values(used)
        .reduce((sum, { dollars }) => sum + dollars, 0)
        .toFixed(4);

/** Whether OpenRouter chooses the model for each request, such as openrouter/auto. Its price is then -1. */
const isRouter = (prices) => prices.prompt < 0;

/** Adds to the result of a run its steps and tokens, what they cost at `prices`, and where the AI should not have been. */
function count(evals, name, prices, used) {
    const folder = path.join(evals, "runs", name);
    const result = read(path.join(folder, "run.json"));
    const { steps, calls, levels, outside } = tokensOf(
        result,
        folder,
        forbidden(evals),
    );
    const sum = (what) => calls.reduce((total, call) => total + call[what], 0);
    Object.assign(result, {
        steps,
        levels,
        used,
        outside,
        tokens: {
            input: sum("input"),
            cached: sum("cached"),
            output: sum("output"),
        },
        dollars: isRouter(prices) ? sumOfDollars(used) : costOf(calls, prices),
    });
    write(path.join(folder, "run.json"), result);
    return result;
}

/** Has a model do a job once. Returns the result, or undefined when it came to nothing. */
async function runOnce(
    evals,
    modelName,
    jobName,
    number,
    { keyName, dollars },
    prices,
) {
    const model = read(path.join(here, "models.json"))[modelName];
    const job = read(path.join(here, "jobs.json"))[jobName];
    const name = `${modelName}-${model.thinking}-${jobName}-${number}`;
    const paysByUse = model.assistant === "openrouter";
    const run = {
        ...{ do: "job", minutes: 40, folder: path.join(evals, "runs", name) },
        ...model,
        ...job,
    };
    fs.mkdirSync(path.join(evals, "logs"), { recursive: true });
    const notes = path.join(evals, "logs", `${name}.requests.jsonl`);
    const relay =
        paysByUse && (await startRelay(notes, dollars, model.plugins));
    drive(evals, name, run, {
        spec: "ai-helper-jobs",
        keyName,
        openRouter: relay.address,
    });
    if (relay) relay.program.kill();
    const used = modelsUsed(notes);
    const charged = sumOfDollars(used);
    if (!fs.existsSync(path.join(run.folder, "run.json"))) {
        // What it cost must count all the same.
        fs.mkdirSync(run.folder, { recursive: true });
        write(path.join(run.folder, "run.json"), { failed: true, charged });
        return undefined;
    }
    const result = { ...count(evals, name, prices, used), charged };
    write(path.join(run.folder, "run.json"), result);
    return result;
}

/** Opens what a run left in Bloom, and makes report.txt and the pictures by which somebody judges it. */
function look(evals, name) {
    const folder = path.join(evals, "runs", name);
    const run = read(path.join(folder, "run.json"));
    const before = path.join(evals, "collections", run.collection);
    const after = path.join(folder, "after", run.collection);
    const old = foldersIn(before);
    const book =
        foldersIn(after).find((name) => !old.includes(name)) ?? run.book;
    const tool = (file, ...args) => {
        const { stdout, stderr } = spawnSync(
            process.execPath,
            [path.join(tools, file), ...args],
            { encoding: "utf8" },
        );
        return `\n===== ${file}\n${stdout}${stderr}`;
    };
    const inputs = path.join(evals, "look", name);
    fs.cpSync(after, path.join(inputs, "collections", run.collection), {
        recursive: true,
    });
    const played = path.join(folder, "played");
    fs.mkdirSync(played, { recursive: true });
    drive(
        evals,
        `look-${name}`,
        { collection: run.collection, book, folder: played },
        { spec: "ai-helper-jobs-look", inputs },
    );
    fs.rmSync(inputs, { recursive: true });
    const file = path.join(played, "played.txt");
    fs.writeFileSync(
        path.join(folder, "report.txt"),
        [
            `${name}: ${run.model}, thinking level ${run.levels.join(" and ")}, ${JSON.stringify(run.used)}, ${run.minutes} minutes, ${run.steps} steps, ${run.dollars} dollars at list price`,
            ...run.messages.map((m) => `[${m.kind}] ${m.text}`),
            `\n===== snapshots\n${run.snapshots}`,
            tool("validate/validate-book.mjs", path.join(after, book)),
            tool("compare/compare-books.mjs", before, after),
            tool("pictures/check-fit.mjs", path.join(after, book)),
            tool(
                "pictures/page-pictures.mjs",
                path.join(after, book),
                "--out",
                path.join(folder, "pages"),
            ),
            `\n===== played in Bloom's preview\n${fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "nothing to play"}`,
        ].join("\n"),
    );
    console.log(`Judge ${folder}: report.txt, pages, played`);
}

/** What a job of 40 steps costs at some prices, in dollars. */
const kUsualJob = (prices) =>
    isRouter(prices)
        ? 0.25
        : costOf(
              [
                  {
                      input: 1.5e6 / 40,
                      cached: 1.4e6 / 40,
                      written: 0,
                      writtenLong: 0,
                      output: 15e3 / 40,
                  },
              ],
              prices,
          ) * 40;

/** Has a model do the jobs until each has enough valid tries, or a limit is reached. */
async function tryModel(evals, modelName, options) {
    const model = read(path.join(here, "models.json"))[modelName];
    if (!model?.thinking)
        throw new Error(
            `models.json has no ${modelName} with a thinking level. Results without the level are worth nothing.`,
        );
    const row = `${modelName}-${model.thinking}`;
    const paysByUse = model.assistant === "openrouter";
    if (paysByUse && !(options.maxDollars && options.keyName))
        throw new Error("OpenRouter needs --max-dollars and --key-name.");
    const reply = await fetch("https://openrouter.ai/api/v1/models");
    const { pricing } = (await reply.json()).data.find(
        (offer) => offer.id === model.onOpenRouter,
    );
    const charges = () =>
        foldersIn(path.join(evals, "runs"))
            .filter((name) => name.startsWith(`${row}-`))
            .map((name) => path.join(evals, "runs", name, "run.json"))
            .filter((file) => fs.existsSync(file))
            .map((file) => read(file).charged || 0);
    /** Why a run says nothing about the model, or undefined when it counts. */
    const whyNot = ({ outside, levels, messages }) => {
        if (outside.length)
            return `the AI went where a person's AI cannot go:\n${outside.join("\n")}`;
        if (levels.join() !== model.thinking)
            return `the program used the thinking level ${levels.join(" and ")}`;
        // Such as no credit left. It is no fault of the model.
        return messages.find((message) => message.kind === "problem")?.text;
    };
    const isValid = (name) => {
        const file = path.join(evals, "runs", name, "run.json");
        return fs.existsSync(file) && read(file).isValid;
    };
    for (let round = 1; round <= options.tries; round++)
        for (const jobName of options.jobs) {
            const names = (n) => `${row}-${jobName}-${n}`;
            // Two more than needed, for those that do not count.
            for (let number = 1; number <= options.tries + 2; number++) {
                const all = foldersIn(path.join(evals, "runs"));
                const valid = all.filter(
                    (name) =>
                        /^\d+$/.test(name.slice(names("").length)) &&
                        name.startsWith(names("")) &&
                        isValid(name),
                );
                if (valid.length >= round) break;
                if (all.includes(names(number))) continue;
                const costs = charges();
                const spent = costs.reduce((sum, cost) => sum + cost, 0);
                if (paysByUse) {
                    // A game costs much more than the first jobs, so what a usual job costs is the least to have ready.
                    const next = Math.max(kUsualJob(pricing), ...costs);
                    if (spent + next > options.maxDollars) {
                        console.log(
                            `STOPPED: ${modelName} has cost ${spent.toFixed(2)} dollars, and one more try may need ${next.toFixed(2)}, which is more than --max-dollars allows.`,
                        );
                        process.exitCode = 2;
                        return;
                    }
                }
                const result = await runOnce(
                    evals,
                    modelName,
                    jobName,
                    number,
                    {
                        keyName: options.keyName,
                        dollars: options.maxDollars - spent,
                    },
                    pricing,
                );
                if (!result) continue;
                const why = whyNot(result);
                write(path.join(evals, "runs", names(number), "run.json"), {
                    ...result,
                    isValid: !why,
                });
                if (why) {
                    console.log(`${names(number)} does not count: ${why}`);
                    continue;
                }
                look(evals, names(number));
                const used = (result.usageAfter ?? []).map(
                    (limit) => limit.percentUsed,
                );
                if (used.some((percent) => percent >= options.maxPlanUsed)) {
                    console.log(
                        `STOPPED: ${Math.max(...used)}% of a limit of the plan is used.`,
                    );
                    process.exitCode = 2;
                    return;
                }
            }
        }
}

/** Prints a row for each model as the reports have it. Somebody has to put the scores in place of the question marks. */
function printTable(evals, modelNames, jobs) {
    const middle = (numbers) =>
        numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
    console.log(
        `\n| Model, thinking level | ${jobs.join(" | ")} | minutes | cents |\n|${"---|".repeat(jobs.length + 3)}`,
    );
    const models = read(path.join(here, "models.json"));
    for (const modelName of modelNames) {
        const { thinking } = models[modelName];
        const all = [];
        const marks = jobs.map((job) => {
            const runs = foldersIn(path.join(evals, "runs"))
                .filter((name) =>
                    name.startsWith(`${modelName}-${thinking}-${job}-`),
                )
                .map((name) => read(path.join(evals, "runs", name, "run.json")))
                .filter((run) => run.isValid);
            all.push(...runs);
            return runs.map(() => "?").join(" ");
        });
        if (all.length)
            console.log(
                `| ${modelName}, ${thinking} | ${marks.join(" | ")} | ${middle(all.map((r) => r.minutes))} | ${Math.round(100 * middle(all.map((r) => r.dollars)))} |`,
            );
    }
}

async function main() {
    const text = { type: "string" };
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            jobs: { ...text, default: "landscape,quiz,game" },
            tries: { ...text, default: "2" },
            "max-plan-used": { ...text, default: "70" },
            "max-dollars": text,
            "key-name": text,
        },
    });
    const [command, folder, ...names] = positionals;
    if (!command || !folder) {
        console.log(kUsage);
        return 1;
    }
    const evals = path.resolve(folder);
    if (`${evals}${path.sep}`.startsWith(path.dirname(repo) + path.sep))
        throw new Error(`Name a folder outside ${path.dirname(repo)}.`);
    fs.mkdirSync(evals, { recursive: true });
    if (command === "setup") {
        saveAssociations(evals);
        console.log("Building Bloom...");
        buildBloom(evals);
        console.log("Making the test book...");
        const books = path.join(evals, "collections", "Moon Books");
        fs.rmSync(books, { recursive: true, force: true });
        const run = { do: "make-books", folder: books };
        if (!drive(evals, "make-books", run, { spec: "ai-helper-jobs" }))
            return 1;
        console.log(`Ready. Bloom is in ${path.join(evals, "bloom")}.`);
        return 0;
    }
    if (command === "try") {
        const jobs = values.jobs.split(",");
        for (const name of names)
            await tryModel(evals, name, {
                jobs,
                tries: Number(values.tries),
                maxPlanUsed: Number(values["max-plan-used"]),
                maxDollars: Number(values["max-dollars"]),
                keyName: values["key-name"],
            });
        printTable(evals, names, jobs);
    } else if (command === "look") look(evals, names[0]);
    else if (command === "finish") finish(evals);
    else throw new Error(`There is no command "${command}".`);
    return process.exitCode ?? 0;
}

try {
    process.exitCode = await main();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
