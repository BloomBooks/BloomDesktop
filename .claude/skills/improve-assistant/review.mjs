// The command of the improve-assistant skill. SKILL.md says how to use it.

import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { analyzeSession, formatDigest, stamp } from "./digest.mjs";
import { Ledger } from "./ledger.mjs";
import { findSessions, formats } from "./transcripts.mjs";

const usage = `node review.mjs find [--all]
    Lists the sessions that worked from assistant-skills and have something not yet reviewed (--all: every one).
node review.mjs digest <session id | transcript.jsonl> [--whole]
    Writes a digest of what has not been reviewed (--whole: of everything) and prints where it is.
node review.mjs mark <session id> "<outcome in one line>"
    Records that the findings of that session's digest have been dealt with or written down.
node review.mjs add-folder <Claude config folder>
    Searches this folder too, from now on. For sessions that ran with CLAUDE_CONFIG_DIR.

--home <folder> keeps the settings, ledger and digests there instead of ~/.claude/bloom-connect-my-ai.`;

const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
        all: { type: "boolean" },
        whole: { type: "boolean" },
        home: { type: "string" },
    },
});
const ledger = new Ledger(values.home);
const [command, target, outcome] = positionals;

if (command === "find") await find();
else if (command === "digest" && target) await digest();
else if (command === "mark" && target && outcome) {
    ledger.markReviewed(target, outcome);
    console.log(`Session ${target} is recorded as reviewed.`);
} else if (command === "add-folder" && target) ledger.addConfigFolder(target);
else {
    console.error(usage);
    process.exitCode = 1;
}

async function find() {
    for (const folder of ledger.configFolders()) {
        const { total, found, mentions } = await findSessions(folder);
        console.log(
            `${folder}: ${total} sessions, ${found.length} from assistant-skills`,
        );
        for (const session of found.sort((a, b) => a.first - b.first)) {
            const review = ledger.review(session.id);
            const state = !review
                ? "NEW"
                : session.messageLines > review.lines
                  ? `GROWN since the review of ${review.reviewed}`
                  : `reviewed ${review.reviewed}: ${review.outcome}`;
            if (review && session.messageLines <= review.lines && !values.all)
                continue;
            const idle = (Date.now() - session.last) / 60_000;
            console.log(
                `  ${session.id}  ${state}\n` +
                    `    ${stamp(session.first)}, ${session.requests} requests besides the connecting words, in ${session.cwd}\n` +
                    `    collection: ${session.connect.collection}` +
                    (session.byProgram
                        ? "\n    SENT BY A PROGRAM, so it may be a rehearsal and not a person"
                        : "") +
                    (idle < 30
                        ? "\n    PERHAPS STILL OPEN: last used less than 30 minutes ago"
                        : ""),
            );
        }
        if (mentions.length) {
            console.log(
                `  Not counted: ${mentions.length} that have Bloom's words only in tool calls or in a longer text:`,
            );
            for (const session of mentions)
                console.log(`    ${session.project}/${session.id}`);
        }
    }
}

/** The transcript that the person named by its session id or its path. */
async function transcriptOf(name) {
    if (fs.existsSync(name))
        return { id: path.basename(name, ".jsonl"), file: path.resolve(name) };
    for (const folder of ledger.configFolders())
        for (const format of formats) {
            const session = format
                .sessionFiles(folder)
                .find((one) => one.id === name);
            if (session) return session;
        }
    throw new Error(
        `No transcript ${name} is in ${ledger.configFolders().join(" or ")}.`,
    );
}

async function digest() {
    const { id, file } = await transcriptOf(target);
    const review = values.whole ? undefined : ledger.review(id);
    const afterLine = review?.lines ?? 0;
    const session = await analyzeSession(file, { afterLine });
    if (!session.requests.length) {
        console.log(
            "Nothing came after the last review. --whole gives a digest of everything.",
        );
        return;
    }
    const subagents = [];
    for (const one of formats[0].subagentFiles(file)) {
        const agent = await analyzeSession(one);
        if (agent.lastTime >= session.requests[0].start) subagents.push(agent);
    }
    const saved = ledger.saveDigest(
        id,
        formatDigest(session, { id, afterLine, subagents }),
        {
            transcript: file,
            lines: session.lines,
            lastTimestamp: new Date(session.lastTime).toISOString(),
        },
    );
    console.log(
        `${saved}  (${Math.round(fs.statSync(saved).size / 1024)} KB, from ${Math.round(fs.statSync(file).size / 1024)} KB)`,
    );
}
