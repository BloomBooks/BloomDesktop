// What every tool here does with its command line, its errors and its output files.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// Windows looks for a program that is named without its folder, such as powershell, first in the folder that a command
// is started in. That can be a collection, or another folder in which an AI may write.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

/** A problem with what the caller asked for. Its message is for the AI to act on; no stack trace is shown. */
export class ToolError extends Error {}

/** Whether a file is the program that Node was started with, also when it was named through a link to its folder. */
export const isMainProgram = (importMetaUrl) =>
    !!process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(importMetaUrl);

/**
 * Runs a tool's main function when its file is the program that Node was started with.
 * `main(positionals, options)` returns the exit code. `--help` prints the usage and exits with 0.
 * A call that names nothing is refused with the usage, unless it has one of the options in `enough`.
 */
export async function runTool(importMetaUrl, usage, options, main, enough = ["from", "list"]) {
    if (!isMainProgram(importMetaUrl)) return;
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
        if (!parsed.positionals.length && !enough.some((name) => parsed.values[name]))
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

/** The parts of an option that is a list, such as "fr,en", or undefined when it was not given. */
export const listOption = (options, name) =>
    options[name]
        ?.split(",")
        .map((part) => part.trim())
        .filter(Boolean);

const kQuotes = /['‘’‚‛"“”„]/g;
/**
 * What to say about a path that does not exist, when the shell seems to have broken it at a quote in a
 * name: PowerShell takes the curly ’ of "The dog can’t swim" for the end of a text in single quotes.
 */
export function hintOnQuotes(missing) {
    const plain = (name) => name.replace(kQuotes, "").normalize("NFC").toLowerCase();
    const parent = path.dirname(path.resolve(missing));
    const meant =
        fs.existsSync(parent) &&
        fs
            .readdirSync(parent)
            .find(
                (n) =>
                    n.search(kQuotes) >= 0 && plain(n).startsWith(plain(path.basename(missing))),
            );
    return meant
        ? ` If you mean "${meant}": the quote in this name ended your text, and the rest of your command is broken too. In PowerShell, write the path in double quotes. If the name has double quotes, let the shell find it: $book = (Get-Item "<start of the path>*").FullName`
        : "";
}

/** Whether a path is that of a folder or of something in it. */
export const isInside = (inner, folder) => {
    const relative = path.relative(folder, inner);
    return !relative.startsWith("..") && !path.isAbsolute(relative);
};

/** The folder that holds a file, or the nearest one above it that exists, without links. */
export function realFolderOf(file) {
    let folder = path.dirname(file);
    while (!fs.existsSync(folder)) folder = path.dirname(folder);
    return fs.realpathSync.native(folder);
}

/**
 * Refuses a place inside a collection or a book, where Bloom could take the file for part of a book or delete it.
 * When Bloom runs us for an AI that is shut in, it also names the one folder in which that AI may write.
 */
export function checkOutputPlace(file) {
    const absolute = path.resolve(file);
    const only = process.env.BLOOM_ASSISTANT_OUTPUT;
    if (only && !isInside(realFolderOf(absolute), fs.realpathSync.native(only)))
        throw new ToolError(`Choose a place in ${only}. You may not write to ${absolute}.`);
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

const kXmlNames = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
/** The plain text of what stands in an XML file, where a character may be written as &amp; or &#38; or &#x26;. */
export const unescapeXml = (text) =>
    text.replace(/&(?:#[xX]([\da-fA-F]+)|#(\d+)|(lt|gt|quot|apos|amp));/g, (_, hex, decimal, name) =>
        name ? kXmlNames[name] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal)),
    );
