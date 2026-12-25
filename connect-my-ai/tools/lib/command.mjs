// What every tool here does with its command line, its errors and its output files.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** A problem with what the caller asked for. Its message is for the AI to act on; no stack trace is shown. */
export class ToolError extends Error {}

/**
 * Runs a tool's main function when its file is the program that Node was started with.
 * `main(positionals, options)` returns the exit code. `--help` prints the usage and exits with 0.
 */
export async function runTool(importMetaUrl, usage, options, main) {
    if (!process.argv[1] || fs.realpathSync(process.argv[1]) !== fileURLToPath(importMetaUrl))
        return;
    try {
        let parsed;
        try {
            parsed = parseArgs({
                args: process.argv.slice(2),
                allowPositionals: true,
                options: {
                    ...options,
                    help: { type: "boolean", short: "h" },
                    json: { type: "boolean" },
                },
            });
        } catch (error) {
            throw new ToolError(`${error.message}\n\n${usage}`);
        }
        if (parsed.values.help) {
            console.log(usage);
            return;
        }
        if (!parsed.positionals.length && !parsed.values.from && !parsed.values.list)
            throw new ToolError(usage);
        process.exitCode = (await main(parsed.positionals, parsed.values)) ?? 0;
    } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
    }
}

/** A number given as an option, or its default. */
export function numberOption(options, name, usual) {
    if (options[name] === undefined) return usual;
    const value = Number(options[name]);
    if (!Number.isFinite(value) || value < 0)
        throw new ToolError(`--${name} needs a number, not "${options[name]}"`);
    return value;
}

/** Refuses a place inside a collection or a book, where Bloom could take the file for part of a book or delete it. */
export function checkOutputPlace(file) {
    const absolute = path.resolve(file);
    for (let folder = path.dirname(absolute); ; folder = path.dirname(folder)) {
        if (fs.existsSync(folder)) {
            const names = fs.readdirSync(folder);
            if (names.some((n) => /\.bloomCollection$/i.test(n)) || names.includes("meta.json"))
                throw new ToolError(
                    `${absolute} is inside a Bloom collection or book. Choose a folder outside of it, such as a work folder in Documents.`,
                );
        }
        if (path.dirname(folder) === folder) return absolute;
    }
}

/** Writes a file that is not part of a book, making its folder if needed. */
export function writeOutput(file, content) {
    const absolute = checkOutputPlace(file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    try {
        fs.writeFileSync(absolute, content);
    } catch (error) {
        if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
        throw new ToolError(
            `Could not write ${absolute}. Is it open in another program, such as Excel? Close it there, or choose another name.`,
        );
    }
    return absolute;
}

export const plural = (count, word, words = `${word}s`) => `${count} ${count === 1 ? word : words}`;
export const escapeHtml = (text) =>
    String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
