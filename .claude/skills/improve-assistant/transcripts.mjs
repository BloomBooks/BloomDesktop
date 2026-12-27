// Reads the transcripts that an AI app keeps, and turns each into a plain list of events, so that the
// rest of this skill does not know which app wrote it. To cover another AI (Codex keeps its sessions
// under ~/.codex), add an object like `claudeCode` to `formats`.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

/**
 * How the words begin that Bloom composes for a person's AI (MakeWordsToPaste in
 * src/BloomExe/AssistantSkills.cs). They are what marks a session as one that worked from assistant-skills.
 * When that sentence changes, add the new one and keep the old one, because old transcripts have it.
 */
export const openings = [
    "Please help me work on the books that I make with Bloom, a program on this computer.",
];

/**
 * The line after which, in the Assistant, the person's first request stands in the same message (kLineBeforeRequest in
 * AssistantSkills.cs).
 */
export const lineBeforeRequest =
    "Bloom wrote everything above this line. Here is what I ask:";

// The words did not exist before this day, so an older transcript need not be opened.
const wordsFirstWritten = Date.parse("2026-12-24T00:00:00Z");

/**
 * What the words that Bloom composed say, or undefined when `text` is not those words. A person may put
 * a greeting before them, but a long text that quotes them further on is a developer's brief about them.
 * `request` is what the person asked in the same message, or undefined.
 */
export function readConnectWords(text) {
    const start = openings
        .map((opening) => text.indexOf(opening))
        .find((at) => at >= 0 && at < 300);
    if (start === undefined) return undefined;
    const [words, request] = text
        .slice(start)
        .replace(/\s*<\/pasted_content[^>]*>\s*$/, "")
        .split(`\n${lineBeforeRequest}\n`);
    // The folder was called "assistant" when the older transcripts were made.
    const firstPage = words.match(
        /^(.*assistant(?:-skills)?)[\\/]SKILL\.md\s*$/m,
    );
    if (!firstPage) return undefined;
    return {
        words,
        request: request?.trim(),
        skillsFolder: firstPage[1].trim(),
        collection: words.match(/^My collection of books: (.+)$/m)?.[1].trim(),
    };
}

/**
 * One transcript as events, in order. An event has `line` (from 1), `time` (milliseconds, or undefined)
 * and a `kind`:
 *   person      `text`, what the person typed; `byProgram` when a program sent it (a headless session)
 *   interrupted the person stopped the AI
 *   said        `text`, what the AI wrote to the person
 *   thinking    `text`, what is kept of the AI's thinking (often nothing, or a summary)
 *   call        `id`, `tool`, `input`
 *   result      `id`, `text`, `failed`, `refused` (the person stopped or refused the call)
 * `cwd` is the folder that the session worked in, and `model` the AI's model, when the line says it.
 */
const claudeCode = {
    /** The transcripts in a config folder. A session's subagents are in a folder beside it, and are left out. */
    sessionFiles(configFolder) {
        const projects = path.join(configFolder, "projects");
        if (!fs.existsSync(projects)) return [];
        return fs
            .readdirSync(projects, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .flatMap((entry) => {
                const folder = path.join(projects, entry.name);
                return fs
                    .readdirSync(folder)
                    .filter((name) => name.endsWith(".jsonl"))
                    .map((name) => ({
                        id: path.basename(name, ".jsonl"),
                        project: entry.name,
                        file: path.join(folder, name),
                    }));
            });
    },

    /** The transcripts of the subagents that a session started. */
    subagentFiles(file) {
        const folder = path.join(file.replace(/\.jsonl$/, ""), "subagents");
        if (!fs.existsSync(folder)) return [];
        return fs
            .readdirSync(folder)
            .filter((name) => name.endsWith(".jsonl"))
            .map((name) => path.join(folder, name));
    },

    async *events(file) {
        const lines = readline.createInterface({
            input: fs.createReadStream(file, "utf8"),
            crlfDelay: Infinity,
        });
        let line = 0;
        for await (const text of lines) {
            line++;
            if (!text) continue;
            let record;
            try {
                record = JSON.parse(text);
            } catch {
                continue; // the last line of a session that is still being written
            }
            const at = {
                line,
                time: Date.parse(record.timestamp) || undefined,
                cwd: record.cwd,
                model: record.message?.model,
            };
            for (const event of claudeEvents(record)) yield { ...at, ...event };
        }
    },
};

export const formats = [claudeCode];

function claudeEvents(record) {
    // What the person types while the AI is working is kept as an attachment.
    if (record.type === "attachment") {
        const queued = record.attachment;
        if (
            queued?.type !== "queued_command" ||
            queued.origin?.kind !== "human"
        )
            return [];
        return [
            {
                kind: "person",
                text: blocksText(queued.prompt),
                whileWorking: true,
            },
        ];
    }
    const content = record.message?.content;
    if (record.type === "assistant" && Array.isArray(content))
        return content.flatMap((block) => {
            if (block.type === "text" && block.text.trim())
                return [{ kind: "said", text: block.text.trim() }];
            if (block.type === "thinking" && block.thinking?.trim())
                return [{ kind: "thinking", text: block.thinking.trim() }];
            if (block.type === "tool_use")
                return [
                    {
                        kind: "call",
                        id: block.id,
                        tool: block.name,
                        input: block.input ?? {},
                    },
                ];
            return [];
        });
    if (record.type !== "user" || record.isMeta || record.isCompactSummary)
        return [];
    const events = (Array.isArray(content) ? content : [])
        .filter((block) => block.type === "tool_result")
        .map((block) => {
            const text = blocksText(block.content);
            const refused =
                /^The user doesn't want to proceed with this tool use/.test(
                    text,
                );
            return {
                kind: "result",
                id: block.tool_use_id,
                text,
                refused,
                failed: !!block.is_error && !refused,
            };
        });
    const text = blocksText(content).trim();
    if (/^\[Request interrupted by user/.test(text))
        events.push({ kind: "interrupted" });
    else if (text && isFromPerson(record, text))
        events.push({
            kind: "person",
            text,
            byProgram: record.promptSource === "sdk",
        });
    return events;
}

/**
 * Whether the app got this text from a person (or from the program that spoke for one, in a headless
 * session), rather than from a background task, another agent or a command of the app.
 */
function isFromPerson(record, text) {
    if (record.origin && record.origin.kind !== "human") return false;
    if (record.promptSource === "system") return false;
    return !/^<(task-notification|agent-message|system-reminder|command-|local-command)/.test(
        text,
    );
}

/** The text of a message, which is a string or a list of blocks. */
function blocksText(content) {
    if (typeof content === "string") return content;
    return (content ?? [])
        .map((block) =>
            block.type === "text" ? block.text : `[${block.type}]`,
        )
        .filter((text) => text !== "[tool_result]")
        .join("\n");
}

/**
 * Looks through a config folder for the sessions that worked from assistant-skills. Returns those, how many
 * transcripts the folder holds, and those that have the opening sentence anywhere else (sessions about
 * the words, such as a developer's).
 */
export async function findSessions(configFolder) {
    const found = [];
    const mentions = [];
    let total = 0;
    for (const format of formats)
        for (const session of format.sessionFiles(configFolder)) {
            total++;
            if (fs.statSync(session.file).mtimeMs < wordsFirstWritten) continue;
            if (!fileContains(session.file, openings)) continue;
            const details = await readSession(format, session);
            (details.connect ? found : mentions).push(details);
        }
    return { total, found, mentions };
}

/** What the list of sessions tells about one: when, how long, and the words that connected it. */
async function readSession(format, session) {
    const details = { ...session, requests: 0, messageLines: 0 };
    for await (const event of format.events(session.file)) {
        details.messageLines = event.line;
        details.cwd ??= event.cwd;
        details.first ??= event.time;
        details.last = event.time ?? details.last;
        if (event.kind !== "person") continue;
        const connect = readConnectWords(event.text);
        if (connect) details.connect ??= connect;
        if (!connect || connect.request) details.requests++;
        details.byProgram ||= event.byProgram;
    }
    return details;
}

/** Whether a file has one of these ASCII texts, without reading the whole of it into memory. */
function fileContains(file, texts) {
    const longest = Math.max(...texts.map((text) => text.length));
    const buffer = Buffer.alloc(4 * 1024 * 1024);
    const handle = fs.openSync(file, "r");
    try {
        let kept = 0;
        for (;;) {
            const read = fs.readSync(
                handle,
                buffer,
                kept,
                buffer.length - kept,
                null,
            );
            if (!read) return false;
            const filled = buffer.subarray(0, kept + read);
            if (texts.some((text) => filled.includes(text))) return true;
            // Keep the end, in case a text lies across two reads.
            kept = Math.min(longest, filled.length);
            filled.copy(buffer, 0, filled.length - kept);
        }
    } finally {
        fs.closeSync(handle);
    }
}
