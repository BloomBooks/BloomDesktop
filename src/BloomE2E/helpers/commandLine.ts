// Run Bloom.exe's command-line verbs ("upload", "login", "processBook", "aiImages"), as a person or a script
// does from a terminal, and read what they print and the exit code they end with.
//
// Such a run has no window and opens no collection for a page to attach to, so a test of one imports
// `test` from @playwright/test rather than using the bloomTest fixture. Like every Bloom a test
// starts, it keeps its user settings (the Bloom Library login among them) in a folder that the test
// gives it, so it never sees or changes the developer's own.

import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as Path from "node:path";
import {
    assertBuildIsNotStale,
    environmentForBloom,
    findBloomExe,
    killProcessTree,
    writeNewCollection,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import type { IBloomLibraryLogin } from "./bloomLibraryServer";

/** What one run of a command-line verb did. */
export interface ICommandLineResult {
    /** 0 when the command succeeded. */
    exitCode: number | null;
    /** Everything it printed, standard output and standard error together. */
    output: string;
    /** What it printed on standard output alone, for a command that prints JSON there. */
    standardOutput: string;
}

/** A command-line Bloom that is running. */
interface IRunningCommand {
    process: ChildProcess;
    /** What it has printed so far. */
    output: () => string;
    /** Resolves when it has exited. */
    finished: Promise<ICommandLineResult>;
}

/** How to run a command, where that differs from the usual. */
interface ICommandOptions {
    timeoutMs?: number;
    /**
     * Start Bloom from a program that has no console, as is usual for a program that has windows of
     * its own.
     */
    withoutConsole?: boolean;
    /** Environment variables for this command alone. */
    environment?: Record<string, string>;
}

// A program for Node that runs the command in its arguments, and passes on what it prints and its exit code.
const kRunCommand = `const [exe, ...args] = process.argv.slice(1);
require("node:child_process")
    .spawn(exe, args, { stdio: "inherit" })
    .on("close", (code) => process.exit(code));`;

/**
 * Start Bloom.exe with these arguments. `workFolder` is a folder of the test's own: Bloom keeps its
 * user settings and its temporary files in it, so commands that are given the same one share a login.
 */
function startBloomCommand(
    workFolder: string,
    args: string[],
    {
        timeoutMs = slowed(90000),
        withoutConsole = false,
        environment = {},
    }: ICommandOptions = {},
): IRunningCommand {
    const exe = findBloomExe();
    assertBuildIsNotStale(exe);
    const tempDir = Path.join(workFolder, "temp");
    fs.mkdirSync(tempDir, { recursive: true });
    const command = [
        exe,
        ...args,
        "--e2e",
        "--dont-disturb",
        "--user-settings-folder",
        Path.join(workFolder, "settings"),
    ];
    // Bloom uses the console of the program that starts it, if that has one. On Windows, a program that is
    // started "detached" has none.
    if (withoutConsole) command.unshift(process.execPath, "-e", kRunCommand);
    const child = spawn(command[0], command.slice(1), {
        env: {
            ...environmentForBloom(),
            ...environment,
            TEMP: tempDir,
            TMP: tempDir,
        },
        detached: withoutConsole,
    });
    let output = "";
    let standardOutput = "";
    // So that a character whose bytes arrive in two chunks is read right.
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
        output += chunk;
        standardOutput += chunk;
    });
    child.stderr.on("data", (chunk) => (output += chunk));
    const finished = new Promise<ICommandLineResult>((resolve, reject) => {
        const timer = setTimeout(() => {
            if (child.pid) killProcessTree([child.pid]);
            reject(
                new Error(
                    `Bloom.exe ${args.join(" ")} did not finish within ${timeoutMs / 1000}s. It printed:\n${output}`,
                ),
            );
        }, timeoutMs);
        child.on("error", (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on("close", (exitCode) => {
            clearTimeout(timer);
            resolve({ exitCode, output, standardOutput });
        });
    });
    return { process: child, output: () => output, finished };
}

/** Run Bloom.exe with these arguments and wait for it to exit. See startBloomCommand. */
export async function runBloomCommand(
    workFolder: string,
    args: string[],
    options?: ICommandOptions,
): Promise<ICommandLineResult> {
    return startBloomCommand(workFolder, args, options).finished;
}

/**
 * Run "Bloom.exe login -d dev" and sign in with `login`, by posting it to the address the command
 * waits at, as the website does once a person has signed in there. (Under --e2e the command prints
 * the sign-in page's address, which holds the port, without opening a browser on it.)
 */
export async function runLoginCommand(
    workFolder: string,
    login: IBloomLibraryLogin,
): Promise<ICommandLineResult> {
    const command = startBloomCommand(workFolder, ["login", "-d", "dev"]);
    const port = await new Promise<string>((resolve, reject) => {
        const look = () => {
            const match = /login-for-editor\?port=(\d+)\s/.exec(
                command.output(),
            );
            if (match) resolve(match[1]);
        };
        command.process.stdout!.on("data", look);
        command.finished.then(
            (result) =>
                reject(
                    new Error(
                        `The login command ended without asking anyone to sign in:\n${result.output}`,
                    ),
                ),
            reject,
        );
    });
    const response = await fetch(
        `http://localhost:${port}/bloom/api/external/login`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                sessionToken: login.sessionToken,
                email: login.email,
                userId: login.userId,
            }),
        },
    );
    if (!response.ok)
        throw new Error(
            `Bloom answered ${response.status} to the login: ${await response.text()}`,
        );
    return command.finished;
}

/**
 * Make a collection holding a book of one page, as an AI would write it: straight to disk, with no
 * front or back matter. `pageContent` goes into the page's margin box. Returns the two folders.
 */
export function makeCollectionWithBook(
    workFolder: string,
    title: string,
    pageContent = "",
    subscriptionCode?: string,
): { collection: string; book: string } {
    const collection = writeNewCollection(workFolder, {
        name: "command-line",
        languages: ["en"],
        subscriptionCode,
    });
    const book = Path.join(collection, title);
    fs.mkdirSync(book);
    fs.writeFileSync(
        Path.join(book, `${title}.htm`),
        `<!DOCTYPE html><html><head><meta charset="UTF-8"/><meta name="Generator" content="Bloom"/><meta name="BloomFormatVersion" content="2.1"/><title>${title}</title></head><body>
<div id="bloomDataDiv"><div data-book="contentLanguage1" lang="*">en</div><div data-book="bookTitle" lang="en"><p>${title}</p></div></div>
<div class="bloom-page numberedPage customPage A5Portrait" id="${randomUUID()}"><div class="marginBox">${pageContent}</div></div>
</body></html>`,
        "utf8",
    );
    fs.writeFileSync(
        Path.join(book, "meta.json"),
        JSON.stringify({ bookInstanceId: randomUUID(), title }),
    );
    return { collection, book };
}
