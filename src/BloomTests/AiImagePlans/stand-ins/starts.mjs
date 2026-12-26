import { appendFileSync, existsSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

// The last one is no key of any company. It shows that a program does get the other variables.
const API_KEYS = [
    "OPENAI_API_KEY",
    "CODEX_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "BLOOM_TESTS_OTHER_KEY",
];

/** Writes to `starts.jsonl` that a stand-in was started, and which API keys it was given. */
export const noteStart = (computer, program, command) =>
    appendFileSync(
        path.join(computer, "starts.jsonl"),
        `${JSON.stringify({
            program,
            command,
            pid: process.pid,
            apiKeys: API_KEYS.filter((name) => process.env[name]),
        })}\n`,
    );

/** Resolves when this file is not there, or not any more. */
export const waitWhileThere = async (file) => {
    while (existsSync(file)) await sleep(50);
};
