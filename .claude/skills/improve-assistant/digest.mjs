// Makes a digest of one session: for each request, what it cost and what the AI did, said and looked for.
// It points at places to look, and leaves the judging to whoever reads it.

import { formats, readConnectWords } from "./transcripts.mjs";
import { normalize, pathsIn, placeOf, spellOut } from "./places.mjs";

const programFile = /\.(mjs|cjs|js|ts|py|ps1|sh)$/i;
const slowCall = 20_000;

/**
 * Reads a transcript and splits it at each thing that the person said. `afterLine` leaves out the
 * requests that ended by that line, because an earlier review covered them.
 */
export async function analyzeSession(
    file,
    { afterLine = 0, format = formats[0] } = {},
) {
    const session = {
        file,
        skillsFolders: [],
        requests: [],
        models: new Set(),
        lines: 0,
    };
    const calls = new Map();
    let request;
    for await (const event of format.events(file)) {
        session.lines = event.line;
        session.lastTime = event.time ?? session.lastTime;
        session.cwd ??= event.cwd;
        if (event.model) session.models.add(event.model);
        if (event.kind === "person") {
            const connect = readConnectWords(event.text);
            if (connect) {
                session.connect = connect;
                session.skillsFolders.push(connect.skillsFolder);
                session.collection = connect.collection;
            }
            request = newRequest(event, connect);
            session.requests.push(request);
            continue;
        }
        if (!request) continue;
        request.lastLine = event.line;
        if (event.kind === "said" || event.kind === "result")
            request.end = event.time ?? request.end;
        request.events.push(event);
        if (event.kind === "call") calls.set(event.id, event);
        if (event.kind === "result" && calls.has(event.id))
            calls.get(event.id).result = event;
    }
    session.requests = session.requests.filter(
        (one) => one.lastLine > afterLine,
    );
    for (const one of session.requests) summarize(one, session);
    const slowest = session.requests
        .filter((one) => one.seconds > 60)
        .sort((a, b) => b.seconds - a.seconds)
        .slice(0, 3);
    for (const one of slowest) one.slow = true;
    return session;
}

function newRequest(event, connect) {
    return {
        text: connect?.request ?? event.text,
        // The whole message is the words that Bloom composed.
        connect: !!connect && !connect.request,
        whileWorking: event.whileWorking,
        start: event.time,
        end: event.time,
        firstLine: event.line,
        lastLine: event.line,
        events: [],
    };
}

/** Works out what the digest says about a request from its events. */
function summarize(request, session) {
    const calls = request.events.filter((event) => event.kind === "call");
    const said = request.events.filter((event) => event.kind === "said");
    request.calls = calls;
    request.seconds = seconds(request.start, request.end);
    request.toolSeconds = secondsCovered(calls);
    request.said = said.map((event) => ({
        text: event.text,
        words: countWords(event.text),
    }));
    request.saidWords = request.said.reduce((sum, one) => sum + one.words, 0);
    calls.forEach((call, index) => {
        call.number = index + 1;
        call.brief = brief(call, session);
        call.seconds = call.result ? seconds(call.time, call.result.time) : 0;
        call.places = pathsIn(call.tool, call.input).map((name) => ({
            name,
            place: placeOf(name, session),
        }));
        call.programs = programsIn(call);
        call.failure = failureOf(call);
    });
    request.skillsFiles = tally(
        calls.flatMap((call) =>
            call.places
                .filter(
                    (one) =>
                        one.place === "assistant-skills" &&
                        /\.\w+$/.test(one.name),
                )
                .map((one) =>
                    one.name.replace(/^.*?assistant(?:-skills)?\//i, ""),
                ),
        ),
    );
    request.interrupted = request.events.some(
        (event) => event.kind === "interrupted" || event.refused,
    );
    request.questions = [
        ...said.flatMap(
            (event) => event.text.match(/[^.!?\n]*\?(?=\s|$|\*)/g) ?? [],
        ),
        ...calls
            .filter((call) => call.tool === "AskUserQuestion")
            .flatMap((call) =>
                (call.input.questions ?? []).map((one) => one.question),
            ),
    ].map((text) => text.replaceAll("**", "").trim());
    request.secondThoughts = request.events
        .filter((event) => event.kind === "said" || event.kind === "thinking")
        .flatMap((event) => event.text.split(/(?<=[.!?])\s+|\n+/))
        .filter((sentence) =>
            /\b(actually|my mistake|I was wrong|oops|didn't work|doesn't work|not what I|should have|instead of|turns out|try (again|another)|hmm|wait,)\b/i.test(
                sentence,
            ),
        );
}

/** The programs that a call wrote or ran inline, each with its first lines. */
export function programsIn(call) {
    const { file_path: file, content, command } = call.input;
    if (call.tool === "Write")
        return programFile.test(file)
            ? [program(normalize(file), content)]
            : [];
    if (typeof command !== "string") return [];
    const found = [];
    const heredoc = /<<-?\s*(["']?)(\w+)\1[^\n]*\n([\s\S]*?)\n\s*\2(?=\s|$)/g;
    for (const match of command.matchAll(heredoc)) {
        const line = command
            .slice(command.lastIndexOf("\n", match.index) + 1)
            .split("\n", 1)[0];
        const target = line.match(/>\s*["']?([^\s"'<>]+)/)?.[1];
        if (target && !programFile.test(target)) continue;
        found.push(
            program(
                target ? normalize(target) : `(typed into: ${clip(line, 60)})`,
                match[3],
            ),
        );
    }
    const inline =
        /\b(node|py|python3?)(?:\s+--?[\w=-]+)*\s+(?:-e|-c|--eval)\s+(["'])([\s\S]*?)\2(?=\s|$)/g;
    for (const match of command.matchAll(inline))
        if (match[3].length > 150)
            found.push(program(`(inline ${match[1]})`, match[3]));
    return found;
}

function program(name, text) {
    const lines = text.split("\n").filter((line) => line.trim());
    return {
        name,
        lines: lines.length,
        characters: text.length,
        start: lines.slice(0, 5),
    };
}

/** Why a call failed. A chain of commands can fail inside and still count as a success, so look there too. */
function failureOf(call) {
    const result = call.result;
    if (!result) return "no result was kept";
    if (result.refused) return "the person stopped it";
    if (result.failed) return clip(oneLine(result.text), 300);
    if (!/^(Bash|PowerShell)$/.test(call.tool)) return undefined;
    return (
        result.text
            .split("\n")
            .filter((line) =>
                /(^|\s)\w*Error: |No such file|not recognized|command not found|Traceback \(|Can't init|Error opening|ENOENT|Invalid argument|exit (code )?[1-9]/.test(
                    line,
                ),
            )
            .slice(0, 2)
            .map((line) => "in its output: " + clip(oneLine(line), 200))
            .join("; ") || undefined
    );
}

/** The digest as Markdown. */
export function formatDigest(session, { id, afterLine = 0, subagents = [] }) {
    const out = [];
    const total = session.requests.reduce((sum, one) => sum + one.seconds, 0);
    out.push(
        `# Session ${id}`,
        "",
        `Transcript: ${session.file} (${session.lines} lines)`,
        `Worked in: ${session.cwd}`,
        `Model: ${[...session.models].join(", ")}`,
        `assistant-skills: ${session.skillsFolders.at(-1) ?? "none"}`,
        `Collection: ${session.collection ?? "none"}`,
        `Last activity: ${stamp(session.lastTime)}`,
    );
    if (afterLine)
        out.push(
            `Reviewed before up to line ${afterLine}. Only what came after is here.`,
        );
    out.push(
        "",
        "Times are from the person's message to the last thing that the AI said or did. Some lists here are",
        "found by pattern (second thoughts, failures inside an output), so check one before you rely on it.",
        "",
        "| # | Request | Time | In tools | Calls | Messages, words | Outside | Programs | Failures | |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    session.requests.forEach((one, index) => {
        const failures = one.calls.filter((call) => call.failure).length;
        const programs = one.calls.reduce(
            (sum, call) => sum + call.programs.length,
            0,
        );
        const marks = [
            one.slow && "SLOW",
            one.interrupted && "INTERRUPTED",
        ].filter(Boolean);
        out.push(
            `| ${index + 1} | ${title(one)} | ${minutes(one.seconds)} | ${minutes(one.toolSeconds)} | ` +
                `${one.calls.length} | ${one.said.length}, ${one.saidWords} | ${outside(one).length} | ` +
                `${programs} | ${failures} | ${marks.join(" ")} |`,
        );
    });
    out.push("", `In all: ${minutes(total)}.`);
    if (session.connect)
        out.push(
            "",
            "## The words that Bloom composed",
            "",
            session.connect.words,
        );
    session.requests.forEach((one, index) =>
        out.push(...formatRequest(one, index + 1)),
    );
    for (const agent of subagents) {
        out.push("", `# A subagent that the AI started: ${agent.file}`);
        agent.requests.forEach((one, index) =>
            out.push(...formatRequest(one, index + 1)),
        );
    }
    return out.join("\n") + "\n";
}

function formatRequest(request, number) {
    const out = [
        "",
        `## Request ${number}: ${title(request)}`,
        "",
        `${stamp(request.start)}, ${minutes(request.seconds)}, of which ${minutes(request.toolSeconds)} in tools. ` +
            `Transcript lines ${request.firstLine} to ${request.lastLine}.` +
            (request.whileWorking
                ? " The person typed it while the AI was working."
                : "") +
            (request.interrupted ? " **The person stopped the AI.**" : ""),
    ];
    if (!request.connect)
        out.push("", "**The person:** " + clip(request.text, 2500));
    section(
        out,
        "Outside assistant-skills, the collection and the AI's own folder",
        outside(request),
    );
    section(
        out,
        "Programs that the AI wrote",
        request.calls.flatMap((call) =>
            call.programs.map(
                (one) =>
                    `#${call.number} ${one.name}, ${one.lines} lines, ${one.characters} characters\n` +
                    one.start
                        .map((line) => "      " + clip(line, 160))
                        .join("\n"),
            ),
        ),
    );
    section(
        out,
        "Failures",
        request.calls
            .filter((call) => call.failure)
            .map((call) => `#${call.number} ${call.tool}: ${call.failure}`),
    );
    section(
        out,
        "Slow calls",
        request.calls
            .filter((call) => call.seconds * 1000 >= slowCall)
            .map(
                (call) =>
                    `#${call.number}, ${minutes(call.seconds)}: ${clip(call.brief, 200)}`,
            ),
    );
    section(
        out,
        "Second thoughts, perhaps",
        request.secondThoughts.map((text) => clip(text, 300)),
    );
    section(out, "Questions to the person", request.questions);
    section(
        out,
        "Of assistant-skills, named in calls",
        request.skillsFiles.map(([name, times]) =>
            times > 1 ? `${name} (${times} times)` : name,
        ),
    );
    out.push(
        "",
        `### What happened (${request.said.length} messages, ${request.saidWords} words)`,
        "",
    );
    for (const event of request.events) {
        if (event.kind === "said")
            out.push(
                `**Said** (${countWords(event.text)} words): ${clip(event.text, 2500)}`,
            );
        if (event.kind === "thinking")
            out.push(`*Thinking:* ${clip(oneLine(event.text), 600)}`);
        if (event.kind === "interrupted")
            out.push("**The person stopped the AI here.**");
        if (event.kind === "call")
            out.push(
                `- #${event.number} ${clock(event.time)} ${Math.round(event.seconds)}s ${clip(event.brief, 400)}`,
            );
    }
    return out;
}

/** What the AI opened or ran where an ordinary user's AI has no business, or no such folder at all. */
function outside(request) {
    const names = {
        bloom: "Bloom's program or source",
        "other books": "other collections",
    };
    return request.calls.flatMap((call) => {
        const paths = call.places.filter(
            (one) => !["assistant-skills", "books", "own"].includes(one.place),
        );
        if (!paths.length) return [];
        const byPlace = Map.groupBy(paths, (one) => one.place);
        return [...byPlace].map(
            ([place, ones]) =>
                `#${call.number} ${names[place] ?? place}: ` +
                clip(ones.map((one) => one.name).join(", "), 500),
        );
    });
}

function section(out, heading, items) {
    if (items.length)
        out.push("", `### ${heading}`, "", ...items.map((item) => `- ${item}`));
}

function title(request) {
    return request.connect
        ? "(connecting, with the words that Bloom composed)"
        : clip(oneLine(request.text), 90).replaceAll("|", "\\|");
}

/** A tool call in one line, with short names for the folders that every line would repeat. */
function brief(call, session) {
    const input = call.input;
    const what =
        (input.command && spellOut(input.command)) ??
        input.file_path ??
        input.pattern ??
        input.prompt ??
        input.query ??
        JSON.stringify(input);
    let line = oneLine(String(what));
    const shorten = (folder, name) => {
        if (!folder) return;
        // The folder in any of its forms: D:\x\y, D:/x/y, /d/x/y, file:///D:/x/y.
        const [drive, ...rest] = normalize(folder).split("/");
        const start = String.raw`(?:file:/+)?/?${drive.replace(":", ":?")}`;
        line = line.replace(
            new RegExp(
                [start, ...rest.map(RegExp.escape)].join(String.raw`[\\/]+`),
                "gi",
            ),
            name,
        );
    };
    for (const folder of session.skillsFolders)
        shorten(folder, "<assistant-skills>");
    shorten(session.collection, "<collection>");
    return `${call.tool}: ${line}`;
}

function tally(names) {
    const counts = new Map();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
}

/** How long at least one of these calls was running, since several can run at once. */
function secondsCovered(calls) {
    const spans = calls
        .filter((call) => call.time && call.result?.time)
        .map((call) => [call.time, call.result.time])
        .sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let until = 0;
    for (const [start, end] of spans) {
        covered += Math.max(0, end - Math.max(start, until));
        until = Math.max(until, end);
    }
    return covered / 1000;
}

export const clip = (text, length) =>
    text.length > length
        ? `${text.slice(0, length)} …[+${text.length - length}]`
        : text;
export const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const countWords = (text) => text.split(/\s+/).filter(Boolean).length;
const seconds = (from, to) => (from && to ? Math.max(0, to - from) / 1000 : 0);
const minutes = (count) =>
    count < 60
        ? `${Math.round(count)}s`
        : `${Math.floor(count / 60)}m ${Math.round(count % 60)}s`;
export const stamp = (time) =>
    time
        ? new Date(time).toISOString().slice(0, 16).replace("T", " ") + " UTC"
        : "?";
const clock = (time) =>
    time ? new Date(time).toISOString().slice(11, 19) : "";
