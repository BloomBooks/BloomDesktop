// Finds the file in which an AI program kept the conversation of a run, and counts its tokens and what they cost.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const loose = (folder) => folder.replace(/[\\/]+/g, "/").toLowerCase();
const lines = (file) =>
    fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line));

function filesUnder(folder, extension) {
    if (!fs.existsSync(folder)) return [];
    return fs
        .readdirSync(folder, { recursive: true })
        .filter((name) => name.endsWith(extension))
        .map((name) => path.join(folder, name));
}

/** Claude Code has a folder for each folder that it worked in, with the helpers of the conversation in a folder below. */
function readClaude(run) {
    const name = run.collectionDir.replace(/[^a-z0-9]/gi, "-");
    const files = filesUnder(
        path.join(os.homedir(), ".claude", "projects", name),
        ".jsonl",
    );
    const calls = new Map();
    const steps = new Map();
    const levels = new Set();
    for (const record of files.flatMap(lines)) {
        if (record.type !== "assistant") continue;
        const { id, usage, content } = record.message;
        levels.add(record.effort);
        const at = Date.parse(record.timestamp);
        for (const part of content)
            if (part.type === "tool_use")
                steps.set(part.id, { at, does: JSON.stringify(part.input) });
        const written = usage.cache_creation_input_tokens ?? 0;
        const writtenLong =
            usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
        // Each part of an answer has a line of its own, and the last has the final numbers.
        calls.set(id, {
            at,
            input: usage.input_tokens + written + usage.cache_read_input_tokens,
            cached: usage.cache_read_input_tokens,
            written: written - writtenLong,
            writtenLong,
            output: usage.output_tokens,
        });
    }
    return {
        files,
        levels,
        calls: [...calls.values()],
        steps: [...steps.values()],
    };
}

/** Codex has one folder for all, by day. The first line of a file says where it worked. */
function readCodex(run, home) {
    const files = filesUnder(path.join(home, "sessions"), ".jsonl").filter(
        (file) =>
            fs.statSync(file).mtimeMs >= run.sent &&
            loose(lines(file)[0].payload.cwd) === loose(run.collectionDir),
    );
    const calls = [];
    const steps = [];
    const levels = new Set();
    for (const { type, timestamp, payload } of files.flatMap(lines)) {
        if (type === "turn_context") levels.add(payload.effort);
        const at = Date.parse(timestamp);
        if (/_call$/.test(payload?.type))
            steps.push({
                at,
                does: JSON.stringify(payload.arguments ?? payload.input),
            });
        if (type !== "token_usage_record") continue;
        const { usage } = payload;
        calls.push({
            at,
            input: usage.input_tokens,
            cached: usage.cached_input_tokens,
            written: usage.cache_write_input_tokens ?? 0,
            writtenLong: 0,
            output: usage.output_tokens,
        });
    }
    return { files, levels, calls, steps };
}

/** Gemini has a folder for each conversation. The first line of its transcript is the message that names the collection. */
function readGemini(run, home) {
    const files = filesUnder(
        path.join(home, "antigravity-cli", "brain"),
        "transcript_full.jsonl",
    ).filter(
        (file) =>
            !file.includes("chunks") &&
            lines(file)[0].content.includes(run.collectionDir),
    );
    const calls = [];
    const steps = [];
    const levels = new Set();
    for (const record of files.flatMap(lines)) {
        const at = Date.parse(record.created_at);
        for (const call of record.tool_calls ?? [])
            steps.push({ at, does: JSON.stringify(call) });
        if (record.input_tokens === undefined) continue;
        // Such as gemini-helium-medium.
        levels.add(record.model.split("-").at(-1));
        calls.push({
            at,
            // Gemini counts what it has cached apart from the rest.
            input: record.input_tokens + record.cache_read_tokens,
            cached: record.cache_read_tokens,
            written: 0,
            writtenLong: 0,
            output: record.output_tokens,
        });
    }
    return { files, levels, calls, steps };
}

/**
 * The model's calls for the job, the thinking levels that the program noted, the number of steps, which are the uses of a tool, and those that went to one of the `forbidden` folders. Copies the conversation to `folder`.
 */
export function tokensOf(run, folder, forbidden) {
    const evals = path.resolve(folder, "../..");
    let found;
    if (run.assistant === "claude") found = readClaude(run);
    else if (run.assistant === "codex")
        found = readCodex(run, path.join(os.homedir(), ".codex"));
    else if (run.assistant === "openrouter")
        found = readCodex(run, path.join(evals, "programs", "openrouter"));
    else found = readGemini(run, path.join(evals, "programs", "gemini"));
    if (!found.calls.length)
        throw new Error(`No conversation of ${run.collectionDir} was found.`);
    for (const file of found.files)
        fs.copyFileSync(file, path.join(folder, path.basename(file)));
    return {
        calls: found.calls,
        levels: [...found.levels],
        steps: found.steps.length,
        outside: found.steps
            .map((step) => loose(step.does))
            .filter((does) =>
                forbidden.some((place) => does.includes(loose(place) + "/")),
            )
            .map((does) => does.slice(0, 200)),
    };
}

/** What the calls cost in dollars, with OpenRouter's prices for a model. A long prompt can have a higher price. */
export function costOf(calls, prices) {
    const total = calls.reduce((sum, call) => {
        const long = (prices.overrides ?? [])
            .filter((o) => call.input >= o.min_prompt_tokens)
            .at(-1);
        const price = { ...prices, ...long };
        const written = price.input_cache_write ?? price.prompt;
        const plain =
            call.input - call.cached - call.written - call.writtenLong;
        return (
            sum +
            plain * price.prompt +
            call.cached * (price.input_cache_read ?? price.prompt) +
            call.written * written +
            call.writtenLong * (price.input_cache_write_1h ?? written) +
            call.output * price.completion
        );
    }, 0);
    return +total.toFixed(4);
}
