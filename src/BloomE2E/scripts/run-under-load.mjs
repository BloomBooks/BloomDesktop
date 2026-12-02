// Run one spec N times while every core of the machine is kept busy, the way the nightly CI runner
// is busy, and say which runs passed.
//
//   node scripts/run-under-load.mjs <spec> [--runs N] [--load THREADS] [--slow FACTOR]
//        [--out FOLDER] [-- <more playwright test arguments>]
//
//   <spec>       the spec file (or anything else `playwright test` takes as a filter)
//   --runs N     how many times to run it, one after another (default 10)
//   --load T     how many threads spin while it runs (default: one per logical core); 0 runs it
//                with no load, as a control
//   --slow F     BLOOM_E2E_SLOW for the runs (default 1, which triples the suite's timeouts; 0 when
//                --load is 0). See fixtures/slowMode.ts.
//   --out DIR    where each run's output folder and log go: a new or empty folder (default: a new
//                folder under %TEMP%)
//
// Each run gets its own --output folder, so a run that passes does not delete the trace of one that
// failed. A run passes when at least one test passed and none failed; the script exits 1 when any
// run did not pass. Why it loads the CPU rather than throttling the
// renderer: "Running on a busy machine" in ../README.md.

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function usage(message) {
    console.error(message);
    console.error(
        "Usage: node scripts/run-under-load.mjs <spec> [--runs N] [--load THREADS] " +
            "[--slow FACTOR] [--out FOLDER] [-- <more playwright test arguments>]",
    );
    process.exit(2);
}

/** Reads the command line into the options above. */
function parseArguments(args) {
    const options = {
        spec: undefined,
        runs: 10,
        load: os.availableParallelism(),
        slow: undefined,
        out: undefined,
        extra: [],
    };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--") {
            options.extra = args.slice(i + 1);
            if (options.extra.some((a) => /^(--output|-o)(=|$)/.test(a)))
                usage(
                    "Each run's --output is the script's to give; use --out for where they go.",
                );
            break;
        }
        if (arg === "--runs" || arg === "--load") {
            const value = Number(args[++i]);
            if (!Number.isInteger(value) || value < (arg === "--runs" ? 1 : 0))
                usage(`${arg} needs a whole number; it got "${args[i]}".`);
            options[arg.slice(2)] = value;
        } else if (arg === "--slow" || arg === "--out") {
            if (args[i + 1] === undefined) usage(`${arg} needs a value.`);
            options[arg.slice(2)] = args[++i];
        } else if (arg.startsWith("--")) {
            usage(`Unknown option ${arg}.`);
        } else if (options.spec === undefined) {
            options.spec = arg;
        } else {
            usage(
                `Only one spec at a time; got "${options.spec}" and "${arg}".`,
            );
        }
    }
    if (!options.spec) usage("Name the spec to run.");
    options.slow ??= options.load > 0 ? "1" : "0";
    // Absolute, because the runs resolve paths from src/BloomE2E and this script from the caller's
    // folder.
    if (options.out) options.out = path.resolve(options.out);
    options.out ??= path.join(
        os.tmpdir(),
        "bloom-e2e-load",
        `${path.basename(options.spec).replace(/\.[^.]*$/, "")}-${new Date()
            .toISOString()
            .replace(/[:.]/g, "-")}`,
    );
    return options;
}

/**
 * Starts `count` threads that each keep one core busy until this process exits. They run at normal
 * priority, so Bloom, WebView2 and the test runner get the CPU in turn with them rather than ahead
 * of them.
 */
function startLoad(count) {
    const spin =
        "let x = 0; for (;;) x = (x * 1103515245 + 12345) % 2147483648;";
    for (let i = 0; i < count; i++) new Worker(spin, { eval: true });
}

/** Runs `playwright test` once, writing its output to `logFile`, and resolves to its exit code. */
function runOnce(cli, options, outputFolder, logFile) {
    return new Promise((resolve, reject) => {
        const log = fs.createWriteStream(logFile);
        const child = spawn(
            process.execPath,
            [
                cli,
                "test",
                options.spec,
                "--output",
                outputFolder,
                ...options.extra,
            ],
            {
                cwd: e2eFolder,
                env: { ...process.env, BLOOM_E2E_SLOW: options.slow },
                stdio: ["ignore", "pipe", "pipe"],
            },
        );
        child.stdout.pipe(log, { end: false });
        child.stderr.pipe(log, { end: false });
        child.on("error", reject);
        child.on("close", (code) => {
            log.end(() => resolve(code ?? 1));
        });
    });
}

/** The lines of a Playwright log that count results ("1 passed", "1 failed"), for the summary. */
function resultLine(logFile) {
    const lines = fs.readFileSync(logFile, "utf8").split(/\r?\n/);
    const counts = lines.filter((line) =>
        /^\s*\d+ (passed|failed|flaky|skipped|did not run|interrupted)\b/.test(
            line,
        ),
    );
    return counts
        .map((line) => line.trim().replace(/\s*\(.*\)$/, ""))
        .join(", ");
}

const options = parseArguments(process.argv.slice(2));
const cli = createRequire(path.join(e2eFolder, "package.json")).resolve(
    "@playwright/test/cli",
);
// The runs would overwrite an earlier invocation's run-1, run-2, … and with them the only trace of
// a failure, so a folder that already holds anything is refused.
if (fs.existsSync(options.out) && fs.readdirSync(options.out).length > 0)
    usage(
        `${options.out} is not empty. Give each invocation a folder of its own.`,
    );
fs.mkdirSync(options.out, { recursive: true });

console.log(
    `Running ${options.spec} ${options.runs} time(s) with ${options.load} busy thread(s) on ` +
        `${os.availableParallelism()} logical core(s), BLOOM_E2E_SLOW=${options.slow}.`,
);
console.log(`Each run's output and log: ${options.out}`);

// The threads end with this process, however it ends.
startLoad(options.load);

let failed = 0;
for (let run = 1; run <= options.runs; run++) {
    const outputFolder = path.join(options.out, `run-${run}`);
    const logFile = path.join(options.out, `run-${run}.log`);
    const started = Date.now();
    const code = await runOnce(cli, options, outputFolder, logFile);
    const seconds = Math.round((Date.now() - started) / 1000);
    const counts = resultLine(logFile);
    // A spec whose tests all skipped exits 0 too, but it tested nothing.
    const passed = code === 0 && /\b\d+ passed\b/.test(counts);
    if (!passed) failed++;
    console.log(
        `run ${run}/${options.runs}: ${passed ? "passed" : "FAILED"} in ${seconds}s` +
            ` (${counts || `exit code ${code}`})` +
            (passed ? "" : `; log ${logFile}`),
    );
}

console.log(
    `${options.runs - failed} of ${options.runs} run(s) passed, ${failed} failed.`,
);
process.exit(failed ? 1 : 0);
