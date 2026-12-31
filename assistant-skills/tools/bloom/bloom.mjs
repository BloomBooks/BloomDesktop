#!/usr/bin/env node
// Has Bloom do the parts of a job that only Bloom can do, with its window or without. Run it
// without arguments for help. It needs Node 20 or later on Windows, and no installation.

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
    all,
    attr,
    bookFile,
    has,
    parseBook,
    rawText,
    readText,
} from "../lib/books.mjs";
import {
    hintOnQuotes,
    isMainProgram,
    plural,
    ToolError,
} from "../lib/command.mjs";
import {
    kAskToBeLetOut,
    localAppData,
    runThroughBloom,
} from "../lib/sandbox.mjs";

const kUsage = `Asks Bloom about itself, and has it finish or check books and redraw their pictures.

  node bloom.mjs find                      Which Blooms are installed and running, and what each can do.
  node bloom.mjs finish <book folder...>   After you changed a book's files: have Bloom bring it up to
                                           date and lay out every page again. A folder may get a new
                                           name, which is printed. A collection folder means all its
                                           books. Then run pictures/check-fit.mjs.
  node bloom.mjs lock <book folder...>     Before you change a book's files, and before "snapshot.mjs take":
                                           have a running Bloom save what the person typed, and keep the
                                           person from changing the book until "refresh".
  node bloom.mjs refresh <book folder...>  When you have changed a book's files: have a running Bloom read
                                           it again, so that it does not save its older copy over the
                                           change. The person can then use the book again.
  node bloom.mjs select <book folder>      When you have made a new book: show it to the person, by selecting
                                           it in Bloom's Collection tab. In another tab it does nothing.
  node bloom.mjs sign-in                   When the person wants something that needs their Bloom Library
                                           account: open the sign-in page in their browser, wait for them,
                                           and say who is signed in, and to which site. With --again,
                                           also when somebody is signed in: when an upload says that the
                                           sign-in was not accepted, or the person wants another account.
  node bloom.mjs check-upload <book folder>
                                           Whether Bloom Library would take this book from the person who is
                                           signed in, as a new book or in place of the one that is there.
                                           Uploads nothing.
  node bloom.mjs check <book folder>       Have Bloom publish a temporary copy, and say which pages and
                                           languages a reader would get. Changes nothing.

Redrawing or cleaning pictures with Bloom's AI Image Editor, without its window:
  node bloom.mjs picture-tools <book folder>
                                           What the editor can do, its styles, and the book's pictures.
  node bloom.mjs estimate-pictures <book folder> --tool <id> [--set <name>=<value>]...
                                           What a job would cost. Spends nothing.
  node bloom.mjs make-pictures <book folder> --tool <id> [--set <name>=<value>]...
                                           Do it. The new pictures are files beside the book's own; the
                                           book does not show them yet.
  node bloom.mjs use-pictures <book folder> <result id>...
                                           Put pictures that were made into the book, with their credits.
  Options for these:
    --picture <file>     Only this picture of the book, by its file name. Repeat it for more.
    --max-cost <dollars> The person agreed that the job may cost this much. Needed above 1 US dollar.
    --replace-changed    use-pictures: the person said that you may replace a picture that somebody has
                         changed since the new one was made from it.
    --model <id>         Another of the tool's models than the one that the person uses in the editor.

  --bloom <Bloom.exe>    Use this Bloom to finish or check. The environment variable BLOOM_EXE does the
                         same. Otherwise it is the Bloom that has the collection open, or else the one
                         that this tool came with, or else the installed release.
  --json                 Everything, for a program to read.

Exit code: 0 done, 1 something failed, 2 the person has to do something first (it says what).`;

/** We can go no further until the person does what the message says. */
export class PersonMustAct extends Error {}

// ---------------------------------------------------------------------------------------------
// What a Bloom program file can do, found out without running it.

/** The version in a Windows program file, e.g. "6.4.5", or null. */
function versionOfExe(exe) {
    const bytes = fs.readFileSync(exe);
    // The start of the VS_FIXEDFILEINFO structure: its signature, then its own version (1.0).
    const at = bytes.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe, 0, 0, 1, 0]));
    if (at < 0) return null;
    const part = (offset) => bytes.readUInt16LE(at + offset);
    return `${part(10)}.${part(8)}.${part(14)}`;
}

const isRelease = (exe) => path.basename(exe).toLowerCase() === "bloom.exe";

/**
 * Describe the Bloom at `exe`. We look in its code for the names of the things we would ask of it,
 * since asking a Bloom for an endpoint or a command that it lacks can put a dialog in front of the
 * person, and the version number does not settle it for alpha, beta and developer builds.
 */
function describeExe(exe) {
    const full = path.resolve(exe);
    if (!fs.existsSync(full))
        throw new ToolError(`There is no Bloom at ${full}`);
    const dll = path.join(path.dirname(full), "Bloom.dll");
    const code = fs.readFileSync(fs.existsSync(dll) ? dll : full); // before 6.3, it was all in the .exe
    const names = (text) => code.includes(Buffer.from(text));
    const says = (text) => code.includes(Buffer.from(text, "utf16le"));
    return {
        exe: full,
        version: versionOfExe(full),
        isRelease: isRelease(full),
        answersInstanceInfo: says("common/instanceInfo"),
        // Whether it has everything that this script asks of a Bloom.
        isNewEnough:
            names("ProcessBookCommand") &&
            names("AiImagesCommand") &&
            says("external/lock-book"),
    };
}

/**
 * The Blooms installed for this user, releases first. Bloom's older installer leaves earlier versions of a product
 * beside the new one, in folders such as app-6.2.7111. Only the newest of each product counts.
 */
function installedBlooms() {
    const root = localAppData();
    const newestOf = (product) =>
        fs
            .readdirSync(path.join(root, product))
            .filter((name) => name === "current" || name.startsWith("app-"))
            .map((name) => path.join(root, product, name, product + ".exe"))
            .filter((exe) => fs.existsSync(exe))
            .map((exe) => ({ exe, version: versionOfExe(exe) ?? "" }))
            .sort((a, b) =>
                b.version.localeCompare(a.version, "en", { numeric: true }),
            )[0];
    return fs
        .readdirSync(root)
        .filter((d) => /^bloom/i.test(d))
        .map(newestOf)
        .filter(Boolean)
        .map(({ exe }) => describeExe(exe))
        .sort((a, b) => b.isRelease - a.isRelease);
}

// ---------------------------------------------------------------------------------------------
// Running Blooms

/** Ask a running Bloom something. Throws a ToolError with Bloom's own words if it refuses. */
async function ask(httpPort, endpoint, body, timeout = 20000) {
    const response = await fetch(
        `http://localhost:${httpPort}/bloom/api/${endpoint}`,
        {
            method: body === undefined ? "GET" : "POST",
            headers: {
                Connection: "close",
                "Content-Type": "application/json",
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(timeout),
        },
    );
    const text = await response.text();
    if (!response.ok) throw new ToolError(text || response.statusText);
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

/** Run a script of PowerShell that prints JSON, and return that. */
function runPowerShellForJson(script) {
    const utf8 = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; ";
    const out = execFileSync(
        "powershell",
        ["-NoProfile", "-Command", utf8 + script],
        { encoding: "utf8", windowsHide: true, maxBuffer: 50 * 1024 * 1024 },
    );
    return JSON.parse(out || "[]");
}

/**
 * The Bloom processes, each with the ports it listens on. Bloom takes the first free group of three
 * ports from 8089, 8092, 8095... The first is for HTTP, but Windows itself listens there for Bloom, so
 * what identifies a Bloom is the second, its web socket.
 */
const bloomProcesses = () =>
    bloomsAmong(
        runPowerShellForJson(`
        $ports = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
            Where-Object { $_.LocalPort -ge 8089 -and $_.LocalPort -lt 8149 })
        ConvertTo-Json -Compress -Depth 4 @{
            # Process 4 is Windows itself, which always runs.
            seesOthers = [bool](Get-Process -Id 4 -ErrorAction SilentlyContinue)
            processes = @(Get-Process Bloom* -ErrorAction SilentlyContinue | ForEach-Object {
                $id = $_.Id
                @{ id = $id; name = $_.ProcessName; path = $_.Path; ports = @($ports | Where-Object OwningProcess -eq $id | ForEach-Object { [int]$_.LocalPort }) }
            })
        }`),
    );

/**
 * The Blooms among some processes. Throws when there can be one that we do not see, since a caller that
 * takes this for "no Bloom is running" changes a book that Bloom then saves its older copy over.
 */
export function bloomsAmong({ seesOthers, processes }) {
    if (!seesOthers)
        throw new PersonMustAct(
            `Not known whether Bloom is running, so change no books yet. ${kAskToBeLetOut}`,
        );
    if (
        processes.some(
            (p) =>
                !p.path &&
                /^bloom(alpha|beta|release)?(internal)?$/i.test(p.name),
        )
    )
        throw new PersonMustAct(
            "Bloom is running, but this command may not find out what it has open, so change no books yet. If the app that runs you shuts its commands in (a sandbox), ask for permission to run this command outside of that. Otherwise the person has started Bloom as an administrator: ask them to close it and start it in the usual way.",
        );
    return processes.filter(({ path: exe }) => {
        if (!exe) return false;
        const name = path.basename(exe).toLowerCase();
        // Not Bloom's helper programs, nor other products whose names start the same way.
        return (
            fs.existsSync(path.join(path.dirname(exe), "BloomPdfMaker.exe")) &&
            !/pdfmaker|doctor/.test(name)
        );
    });
}

/** What a Bloom says about itself, in the form of an entry of searchForBlooms. */
const describeAnswer = (info) => ({
    collectionName: info.collectionName,
    collectionFolder: info.editableCollectionFolder,
    path: info.path,
    isTeamCollection: info.isTeamCollection,
    selectedBookFolder: info.selectedBookFolder,
    selectedBookIsOpenInEditTab: info.selectedBookIsOpenInEditTab,
    openPageId: info.openPageId,
    gameMode: info.gameMode,
    openTool: info.openTool,
});

/** The Bloom whose Assistant we work for, which has given us its address. Undefined if there is none, or it does not answer. */
async function hostBloom() {
    const address = process.env.BLOOM_ASSISTANT_HOST;
    if (!address) return undefined;
    const httpPort = Number(new URL(address).port);
    try {
        const info = await ask(
            httpPort,
            "common/instanceInfo",
            undefined,
            5000,
        );
        return {
            processId: info.processId,
            exe: info.executablePath,
            version: versionOfExe(info.executablePath),
            isRelease: isRelease(info.executablePath),
            // We came with it.
            isNewEnough: true,
            httpPort,
            ...describeAnswer(info),
        };
    } catch {
        return undefined;
    }
}

/**
 * The running Blooms that matter for these collections. That is only the one whose Assistant we work for, if it has them
 * open: to search for others takes seconds.
 */
export async function runningBlooms(
    collections = [],
    search = searchForBlooms,
) {
    const host = await hostBloom();
    return host?.collectionFolder &&
        collections.every((c) => sameFolder(c, host.collectionFolder))
        ? [host]
        : search();
}

/** What is known about each running Bloom. One that is not new enough tells us less, or nothing. */
async function searchForBlooms() {
    return Promise.all(
        bloomProcesses().map(async ({ id, path: exe, ports }) => {
            const program = describeExe(exe);
            const bloom = { processId: id, ...program };
            const webSocketPort = ports.find((p) => (p - 8089) % 3 === 1);
            if (!webSocketPort) {
                bloom.problem =
                    "It is starting, or running a command, or has no collection open yet.";
                return bloom;
            }
            bloom.httpPort = webSocketPort - 1;
            if (!program.answersInstanceInfo) {
                bloom.problem =
                    "This version is too old to say what it has open.";
                return bloom;
            }
            try {
                const info = await ask(
                    bloom.httpPort,
                    "common/instanceInfo",
                    undefined,
                    5000,
                );
                Object.assign(bloom, describeAnswer(info));
                // Its own word counts for more than the file, which can have been updated since it started.
                if (bloom.collectionFolder)
                    bloom.isNewEnough = Boolean(
                        info.externalEndpoints?.includes("external/lock-book"),
                    );
            } catch (e) {
                bloom.problem = `It does not answer, perhaps because it is showing a message that somebody must close. (${e.message})`;
            }
            return bloom;
        }),
    );
}

// ---------------------------------------------------------------------------------------------
// Books and collections

/** The .bloomCollection file in a folder, or null. */
function settingsFile(folder) {
    const files = fs
        .readdirSync(folder)
        .filter((f) => f.endsWith(".bloomCollection"));
    const own = path.basename(folder) + ".bloomCollection";
    const name = files.includes(own) ? own : files[0];
    return name ? path.join(folder, name) : null;
}

const isTeamCollection = (folder) =>
    fs.existsSync(path.join(folder, "TeamCollectionLink.txt"));

const isBook = (folder) =>
    fs.existsSync(path.join(folder, "meta.json")) &&
    fs.readdirSync(folder).some((f) => /\.html?$/i.test(f));

const bookId = (folder) =>
    JSON.parse(readText(path.join(folder, "meta.json"))).bookInstanceId;

/** Turn the folders that somebody gave us into book folders. */
function findBooks(folders) {
    return folders.flatMap((given) => {
        const folder = path.resolve(given);
        if (!fs.existsSync(folder))
            throw new ToolError(
                `There is no such folder as ${folder}.${hintOnQuotes(folder)}`,
            );
        if (isBook(folder)) {
            if (!settingsFile(path.dirname(folder)))
                throw new ToolError(`${folder} is not in a collection`);
            return [folder];
        }
        const books = fs
            .readdirSync(folder, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => path.join(folder, d.name))
            .filter(isBook);
        if (!settingsFile(folder) || !books.length)
            throw new ToolError(
                `${folder} is neither a book nor a collection with books in it`,
            );
        return books;
    });
}

const sameFolder = (a, b) =>
    path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** The running Bloom that has this collection open, if any. */
const bloomWithCollection = (running, collection) =>
    running.find(
        (b) => b.collectionFolder && sameFolder(b.collectionFolder, collection),
    );

const kUpdate =
    "This Bloom needs updating: ask the person to install the newest version.";

/**
 * The running Bloom that has this collection open, if any. Throws while a Bloom that is not new enough has it open,
 * or can have, because that Bloom would save its older copy of a book over a change and we cannot stop it.
 */
export function newBloomWithCollection(running, collection) {
    const openIn = bloomWithCollection(running, collection);
    const old = openIn
        ? !openIn.isNewEnough && openIn
        : running.find((b) => !b.isNewEnough && !b.collectionFolder);
    if (old)
        throw new PersonMustAct(
            `Bloom ${old.version} ${openIn ? `has "${path.basename(collection)}" open` : "is running and does not say which collection it has open"}, and it is too old to work with you. Change no books yet. Ask the person to close it, without going to another tab or page first if you have changed a book already, since it can save its older copy over the change. ${kUpdate}`,
        );
    return openIn;
}

/** The Bloom that this tool came with: the one whose program folder holds the assistant folder, if any. */
function bloomWeCameWith() {
    const programFolder = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../..",
    );
    if (!fs.existsSync(path.join(programFolder, "Bloom.dll"))) return undefined;
    const name = fs
        .readdirSync(programFolder)
        .find((f) => /^bloom.*\.exe$/i.test(f) && !/pdfmaker|doctor/i.test(f));
    return name && describeExe(path.join(programFolder, name));
}

/** As chooseBloom, but throws if that Bloom cannot do what we ask. */
function chooseNewBloom(option, openIn) {
    const bloom = chooseBloom(option, openIn);
    if (!bloom.isNewEnough)
        throw new PersonMustAct(
            `Bloom ${bloom.version} is too old to do this. ${kUpdate}`,
        );
    return bloom;
}

/** The Bloom program to run commands with. `openIn` is the running Bloom that has the collection open. */
export function chooseBloom(option, openIn) {
    const named = option ?? process.env.BLOOM_EXE;
    if (named) return describeExe(named);
    if (openIn) return openIn;
    const host = process.env.BLOOM_ASSISTANT_HOST_EXE;
    if (host) return describeExe(host);
    const ours = bloomWeCameWith();
    if (ours) return ours;
    const installed = installedBlooms();
    // A beta or alpha may save a book in a way that the person's own Bloom can't read, so it is
    // theirs to choose, unless it is all they have.
    const releases = installed.filter((b) => b.isRelease);
    const choices = releases.length ? releases : installed;
    if (choices.length > 1)
        throw new PersonMustAct(
            `Only test versions of Bloom are installed. Ask the person which one they use, then name it with --bloom: ${choices.map((b) => b.exe).join(", ")}`,
        );
    if (!choices.length)
        throw new PersonMustAct("Bloom is not installed on this computer.");
    return choices[0];
}

/** Run a Bloom (from describeExe) with a command. Resolves to { code, stdout, stderr }. `onStderr` gets
 * standard error as it comes. */
export function runBloom({ exe }, args, onStderr) {
    // Then we run outside of the sandbox of the AI that asked, which can start a program that passes for a Bloom.
    const only = process.env.BLOOM_ASSISTANT_ONLY_BLOOM;
    if (only && !sameFolder(exe, only))
        throw new ToolError(
            `You may only use the Bloom that you work for, and not ${exe}.`,
        );
    // For trying this out without touching the settings of the Bloom that the person uses.
    const settings = process.env.BLOOM_USER_SETTINGS_FOLDER;
    if (settings) args = [...args, "--user-settings-folder", settings];
    return new Promise((resolve, reject) => {
        const child = spawn(exe, args, {
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        child.stdout.setEncoding("utf8").on("data", (t) => (stdout += t));
        child.stderr.setEncoding("utf8").on("data", (t) => {
            stderr += t;
            onStderr?.(t);
        });
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, stdout, stderr }));
    });
}

/** Run a Bloom with a command that prints JSON, and return that. */
async function runBloomForJson(bloom, args, onStderr) {
    const run = await runBloom(bloom, args, onStderr);
    try {
        return JSON.parse(run.stdout);
    } catch {
        throw new ToolError(
            `Bloom's ${args[0]} stopped with exit code ${run.code} and no answer. ${run.stderr.slice(-1000)}`,
        );
    }
}

// ---------------------------------------------------------------------------------------------
// The commands. Each returns { exitCode, result, lines }.

async function find() {
    let running = [];
    let notKnown;
    try {
        running = await runningBlooms();
    } catch (e) {
        if (!(e instanceof PersonMustAct)) throw e;
        notKnown = e.message;
    }
    // It does not matter to the Assistant which others there are.
    const installed = process.env.BLOOM_ASSISTANT_HOST ? [] : installedBlooms();
    const lines = [];
    const describe = (b) =>
        `${b.version}${b.isRelease ? "" : " (test version)"}${b.isNewEnough ? "" : "  TOO OLD to work with this tool"}`;
    if (!process.env.BLOOM_ASSISTANT_HOST) {
        lines.push("Installed:");
        for (const b of installed)
            lines.push(`  ${describe(b)}  ${path.dirname(b.exe)}`);
        if (!installed.length) lines.push("  none");
    }
    lines.push("Running:");
    for (const b of running) {
        lines.push(
            `  ${describe(b)}  process ${b.processId}, port ${b.httpPort ?? "none"}  ${b.exe}`,
        );
        if (b.problem) {
            lines.push(`      ${b.problem}`);
            continue;
        }
        const folder = b.collectionFolder ?? "";
        lines.push(
            `      collection: ${b.collectionName ?? "not known"}  ${folder}${b.isTeamCollection ? "  (Team Collection)" : ""}`,
        );
        // Such as "edit", or "publish/epub" for a tool of the Publish tab.
        if (b.path) lines.push(`      tab: ${b.path}`);
        if (b.selectedBookFolder)
            lines.push(
                `      selected book: ${b.selectedBookFolder}${b.selectedBookIsOpenInEditTab ? "  (open in the Edit tab)" : ""}`,
            );
        if (b.openPageId)
            lines.push(
                `      open page: the one whose id in the book's file is ${b.openPageId}`,
            );
        if (b.gameMode) lines.push(`      game mode: ${b.gameMode}`);
        if (b.openTool) lines.push(`      open tool: ${b.openTool}`);
    }
    if (!running.length) lines.push(`  ${notKnown ?? "none"}`);
    if ([...installed, ...running].some((b) => !b.isNewEnough))
        lines.push(
            "One that is too old must not have a collection open whose books you change, and cannot finish or check them. The person can install the newest version.",
        );
    return {
        exitCode: notKnown ? 2 : 0,
        result: { installed, running, notKnown },
        lines,
    };
}

/** The lines that report one finished book. `book` is an entry of what processBook prints. */
function finishedLines(book) {
    if (!book.ok) return [`FAILED: ${book.bookFolder}`, `    ${book.error}`];
    const lines = [`Finished: ${book.newBookFolder} (${book.pages} pages)`];
    if (!sameFolder(book.newBookFolder, book.bookFolder))
        lines.push(
            `    Bloom renamed the folder, which was ${book.bookFolder}`,
        );
    return lines;
}

/** Have a running Bloom finish one book, and wait for it. */
async function finishInRunningBloom(bloom, folder) {
    const id = bookId(folder);
    const { jobId } = await ask(bloom.httpPort, "external/process-book", {
        path: folder,
        chat: process.env.BLOOM_ASSISTANT_CHAT,
    });
    for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const job = await ask(
            bloom.httpPort,
            `external/process-book-status?jobId=${jobId}`,
        );
        if (job.state === "running") continue;
        const ok = job.state === "done" && !job.bookErrors && job.processed > 0;
        // This also makes the thumbnail and the title in Bloom's list right.
        if (ok) await ask(bloom.httpPort, "external/update-book", { id });
        return {
            bookFolder: folder,
            ok,
            error: ok
                ? null
                : (job.error ?? job.bookErrors) ||
                  "Bloom processed no pages, which means that it found errors in the book.",
            newBookFolder:
                job.bookFolderPath && path.resolve(job.bookFolderPath),
            htmPath: job.htmPath,
            pages: job.processed,
        };
    }
}

/**
 * If Bloom refused to finish a book because of what the person has open, say what to do about it.
 * Otherwise return undefined. `refusal` is what Bloom said (see WhyNotProcessBookNow in ProcessBookApi.cs).
 */
function whatPersonMustDo(refusal, book) {
    const name = path.basename(book);
    if (/open in Bloom's Edit tab/.test(refusal))
        return `"${name}" is open in Bloom's Edit tab, and Bloom would save its own copy over your change. If you locked the book before you changed it, run "refresh" for it now. Bloom shows it again, and lays out its pages by itself if you left it the note pageLayoutUpdateLevel -1, so it needs no "finish". If you did not lock it, "refresh" would be refused, because the person may have typed something. Run "lock" for it, look at the book as it is then, make your change again, and run "refresh".`;
    if (/open in Bloom's Publish tab|^Bloom is busy/.test(refusal))
        return `"${name}": ${refusal}`;
    return undefined;
}

/**
 * Finish the books of one collection in whichever way works. Returns the result of each book that was
 * tried, and adds to `messages` what the person has to do about the others.
 */
async function finishCollection(
    collection,
    books,
    running,
    options,
    report,
    messages,
) {
    if (isTeamCollection(collection))
        throw new PersonMustAct(
            `"${path.basename(collection)}" is a Team Collection. Ask the person to check out the book in Bloom, right-click it, and choose More > Update Book.`,
        );
    const openIn = newBloomWithCollection(running, collection);
    if (openIn) {
        const results = [];
        for (const book of books) {
            try {
                results.push(await finishInRunningBloom(openIn, book));
            } catch (e) {
                const personMustDo = whatPersonMustDo(e.message, book);
                if (personMustDo) {
                    messages.push(personMustDo);
                    continue;
                }
                results.push({ bookFolder: book, ok: false, error: e.message });
            }
            report(finishedLines(results.at(-1)));
        }
        return results;
    }

    const bloom = chooseNewBloom(options.bloom);
    // A few at a time, so that we can report as we go. (Windows limits the length of a command line,
    // too.) Opening the collection again for each batch costs about two seconds.
    const kBatch = 10;
    const results = [];
    for (let i = 0; i < books.length; i += kBatch) {
        const batch = books.slice(i, i + kBatch);
        const summary = await runBloomForJson(bloom, ["processBook", ...batch]);
        for (const book of summary.books) report(finishedLines(book));
        results.push(...summary.books);
    }
    const now = await runningBlooms([collection]);
    const isFinished = (r) => r.ok;
    const finished = results
        .filter(isFinished)
        .map((r) => r.newBookFolder ?? r.bookFolder);
    if (!finished.length || !bloomWithCollection(now, collection))
        return results;
    // Somebody has opened the collection meanwhile. That Bloom can have read a book before it was finished, and
    // the person can have changed it since. It finishes the books again itself, or says what they must do first.
    report([
        "Bloom has opened this collection meanwhile, so it finishes the books again.",
    ]);
    return [
        ...results.filter((r) => !isFinished(r)),
        ...(await finishCollection(
            collection,
            finished,
            now,
            options,
            report,
            messages,
        )),
    ];
}

const kCheckFitNext =
    "Bloom does not say whether the text fits. Now run tools/pictures/check-fit.mjs for these books, by the folders that are named here.";

/** What "bloom.mjs finish" does. With `json` in the options it prints nothing. */
export async function finish(folders, options) {
    const books = findBooks(folders);
    const running = await runningBlooms(books.map(path.dirname));
    const report = (lines) => !options.json && console.log(lines.join("\n"));
    const results = [];
    const messages = [];
    for (const [collection, itsBooks] of groupByCollection(books)) {
        try {
            results.push(
                ...(await finishCollection(
                    collection,
                    itsBooks,
                    running,
                    options,
                    report,
                    messages,
                )),
            );
        } catch (e) {
            if (!(e instanceof PersonMustAct)) throw e;
            messages.push(e.message);
        }
    }
    let exitCode = messages.length ? 2 : 0;
    if (results.some((r) => !r.ok)) exitCode = 1;
    return {
        exitCode,
        result: { books: results, personMustDo: messages },
        lines: [
            ...messages.map((m) => "Not done: " + m),
            ...(results.some((r) => r.ok) ? [kCheckFitNext] : []),
        ],
    };
}

/** [collection folder, its books] for each collection. */
function groupByCollection(books) {
    const groups = new Map();
    for (const book of books) {
        const collection = path.dirname(book);
        groups.set(collection, [...(groups.get(collection) ?? []), book]);
    }
    return groups;
}

/**
 * The id of the AI program that runs us from a terminal, so that Bloom can refuse a second AI a book that the first
 * has locked. Undefined if we do not know it.
 */
function aiProgramId() {
    const list = runPowerShellForJson(
        "ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine)",
    );
    const processes = new Map(list.map((p) => [p.ProcessId, p]));
    const seen = new Set();
    for (
        let p = processes.get(process.pid);
        p && !seen.has(p);
        p = processes.get(p.ParentProcessId)
    ) {
        seen.add(p);
        // Not just any program above us, since that can be a script that ends long before the AI does.
        if (
            /^(claude|codex|gemini|agy\b|cursor|copilot|opencode)/i.test(
                p.Name,
            ) ||
            (/^node/i.test(p.Name) &&
                /claude-code|codex|gemini-cli/i.test(p.CommandLine ?? ""))
        )
            return p.ProcessId;
    }
    return undefined;
}

/** Ask Bloom something, and again for up to ten seconds while it says that it is busy. */
async function askWhenFree(httpPort, endpoint, body) {
    const giveUpAt = Date.now() + 10000;
    for (;;) {
        try {
            return await ask(httpPort, endpoint, body);
        } catch (e) {
            if (!/^Bloom is busy/.test(e.message)) throw e;
            if (Date.now() > giveUpAt) throw new PersonMustAct(e.message);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
}

/** What "bloom.mjs lock" does. */
export async function lock(folders) {
    const lines = [];
    const result = [];
    const groups = groupByCollection(findBooks(folders));
    const running = await runningBlooms([...groups.keys()]);
    // The sidebar in Bloom gives its own AI this name of their conversation.
    const chat = process.env.BLOOM_ASSISTANT_CHAT;
    for (const [collection, books] of groups) {
        const names = books.map((b) => `"${path.basename(b)}"`).join(", ");
        const bloom = newBloomWithCollection(running, collection);
        if (!bloom) {
            // Nothing is wrong with that, so the job goes on.
            lines.push(
                `No running Bloom that can tell us so has the collection of ${names} open, so there is nothing to lock.`,
            );
            result.push(
                ...books.map((b) => ({ bookFolder: b, isLocked: false })),
            );
            continue;
        }
        const reply = await askWhenFree(bloom.httpPort, "external/lock-book", {
            paths: books,
            chat,
            processId: chat ? undefined : aiProgramId(),
        });
        for (const { bookFolder, newBookFolder } of reply.books) {
            lines.push(
                `Locked "${path.basename(newBookFolder)}" in Bloom until you run "refresh" for it. What the person had typed is saved.`,
            );
            if (!sameFolder(bookFolder, newBookFolder))
                lines.push(
                    `    Saving it renamed the folder. It is now ${newBookFolder}`,
                );
            result.push({ bookFolder, newBookFolder, isLocked: true });
        }
    }
    return { exitCode: 0, result, lines };
}

/** What "bloom.mjs refresh" does. */
export async function refresh(folders) {
    const lines = [];
    const result = [];
    let exitCode = 0;
    const books = findBooks(folders);
    const running = await runningBlooms(books.map(path.dirname));
    for (const book of books) {
        const bloom = newBloomWithCollection(running, path.dirname(book));
        const silent = running.filter((b) => !b.collectionFolder);
        const name = path.basename(book);
        let message;
        let done = false;
        if (!bloom && silent.length) {
            exitCode = 2;
            message = `Not known whether Bloom has "${name}" open: Bloom ${silent[0].version} is running and does not say. Ask the person to close Bloom without going to another tab or page first, or Bloom may save its older copy over the change.`;
        } else if (!bloom) {
            done = true;
            message = `No running Bloom has the collection of "${name}" open, so there is nothing to refresh.`;
        } else if (bloom.isTeamCollection) {
            exitCode = 2;
            message = `"${name}" is in a Team Collection, where Bloom does not accept changes from outside.`;
        } else {
            try {
                await ask(bloom.httpPort, "external/update-book", {
                    id: bookId(book),
                    keepPlace: true,
                });
                done = true;
                message = `Bloom read "${name}" again from the disk, and the person can use it.`;
            } catch (e) {
                if (
                    !/^The person (took this book back|has this book open)/.test(
                        e.message,
                    )
                )
                    throw e;
                exitCode = 2;
                message = `"${name}": ${e.message}`;
            }
        }
        lines.push(message);
        result.push({ bookFolder: book, done, message });
    }
    return { exitCode, result, lines };
}

/** What "bloom.mjs select" does. */
export async function select(folders) {
    const [book, ...others] = findBooks(folders);
    if (others.length) throw new ToolError("Select one book at a time.");
    const collection = path.dirname(book);
    const findBloom = async () =>
        newBloomWithCollection(await runningBlooms([collection]), collection);
    const bloom = await findBloom();
    if (bloom)
        await ask(bloom.httpPort, "external/select-book", { id: bookId(book) });
    // Bloom does not say when it ignores this, as it does while the person is in another tab.
    const now = bloom && (await findBloom());
    const isSelected = Boolean(
        now?.selectedBookFolder && sameFolder(now.selectedBookFolder, book),
    );
    const name = path.basename(book);
    let message = `No running Bloom has the collection of "${name}" open, so it is not selected.`;
    if (isSelected) message = `"${name}" is selected in Bloom.`;
    else if (bloom)
        message = `"${name}" is not selected, because the person is not in Bloom's Collection tab. They find it there.`;
    return {
        exitCode: 0,
        result: { bookFolder: book, isSelected },
        lines: [message],
    };
}

/**
 * The running Bloom whose Bloom Library account counts, and what it says about that. `whatToAsk` is what to ask of the person if
 * there is not just one.
 */
async function bloomWithAccount(whatToAsk) {
    const [bloom, ...others] = (await runningBlooms()).filter(
        (b) => b.collectionFolder && b.isNewEnough,
    );
    if (!bloom || others.length)
        throw new PersonMustAct(
            `${bloom ? "More than one Bloom is" : "No Bloom that can do this is"} running. ${whatToAsk}`,
        );
    const getStatus = () => ask(bloom.httpPort, "account/status");
    const status = await getStatus();
    if (!status.destination)
        throw new PersonMustAct(
            `Bloom ${bloom.version} is too old to do this. ${kUpdate}`,
        );
    return { bloom, getStatus, status };
}

/**
 * What "bloom.mjs sign-in" does. The person signs in on the site's own page, which tells Bloom. We never see a password.
 * We stop waiting before the time is up that an AI program gives a command, often two minutes.
 */
export async function signIn(_, options, timeToWait = 100000, pause = 1000) {
    const found = await bloomWithAccount(
        "Ask the person to sign in, in the Publish tab of their Bloom, under Web.",
    );
    const { bloom, getStatus } = found;
    let { status } = found;
    // Each login has its own id, also when the same person signs in again.
    const oldLogin = options.again ? status.loginId : undefined;
    const isDone = () => status.email && status.loginId !== oldLogin;
    if (!isDone()) {
        await ask(bloom.httpPort, "account/login", {});
        const giveUpAt = Date.now() + timeToWait;
        while (!isDone() && Date.now() < giveUpAt) {
            await new Promise((resolve) => setTimeout(resolve, pause));
            status = await getStatus();
        }
    }
    const { destination } = status;
    const email = isDone() ? status.email : "";
    const site =
        destination === "production"
            ? "bloomlibrary.org"
            : "the test site dev.bloomlibrary.org, and not to bloomlibrary.org";
    return {
        exitCode: email ? 0 : 2,
        result: { email, destination },
        lines: [
            email
                ? `Signed in as ${email} to ${site}. For "Bloom.exe upload", that is -u ${email} -d ${destination}.`
                : 'The sign-in page is open in the person\'s browser, and they have not signed in yet. Ask them to tell you when they have, then run "sign-in", without --again.',
        ],
    };
}

const kNotSignedIn =
    'Nobody is signed in to Bloom Library. Tell the person that the sign-in page will open in their browser, run "sign-in", and then this again.';

/**
 * What "bloom.mjs check-upload" does. It only ever starts a dry run: nothing that the caller gives us can take that away or add
 * something. Tests replace `run`.
 */
export async function checkUpload(folders, _options, run = runBloom) {
    if (folders.length > 1) throw new ToolError("Check one book at a time.");
    const book = oneBook(folders[0]);
    const { bloom, status } = await bloomWithAccount(
        "Ask the person to have one Bloom open, and to sign in there, in the Publish tab, under Web.",
    );
    if (!status.email) throw new PersonMustAct(kNotSignedIn);
    // The program that we start finds the login in the settings, where another Bloom can have put its own.
    const { email, destination } = await ask(
        bloom.httpPort,
        "account/saveLogin",
        {},
    );
    if (!email) throw new PersonMustAct(kNotSignedIn);
    const { code, stdout } = await run(bloom, [
        "upload",
        book,
        "-u",
        email,
        "-d",
        destination,
        "--update",
        "--accept-agreements",
        "--dry-run",
    ]);
    const lines = stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
    return {
        exitCode: code === 0 ? 0 : 1,
        result: { wouldUpload: code === 0, email, destination, lines },
        lines: lines.length
            ? lines
            : [`Bloom stopped with exit code ${code}, and did not say why.`],
    };
}

// ---------------------------------------------------------------------------------------------
// check

/** What each page of a book's HTML holds, as [{ id, number, isFrontOrBackMatter, shown, all }], where
 * `shown` and `all` are the languages that have text there, visible or at all. */
function readPages(htmFile) {
    const document = parseBook(readText(htmFile));
    return all(document, (e) => has(e, "bloom-page")).map((page) => {
        const boxes = all(
            page,
            (e) =>
                has(e, "bloom-editable") &&
                /^[a-z]{2,}(-|$)/i.test(attr(e, "lang") ?? "") &&
                rawText(e).trim(),
        );
        const languages = (some) =>
            [...new Set(some.map((b) => attr(b, "lang")))].sort();
        return {
            id: attr(page, "id") ?? "",
            number: attr(page, "data-page-number") ?? "",
            isFrontOrBackMatter: Boolean(attr(page, "data-xmatter-page")),
            shown: languages(
                boxes.filter((b) => has(b, "bloom-visibility-code-on")),
            ),
            all: languages(boxes),
        };
    });
}

/** Compare the pages of a book with what Bloom published from it. */
export function comparePublished(source, published) {
    const byId = new Map(published.map((p) => [p.id, p]));
    const content = source.filter((p) => !p.isFrontOrBackMatter);
    const kept = content.filter((p) => byId.has(p.id));
    return {
        dropped: content
            .filter((p) => !byId.has(p.id))
            .map((p) => ({
                page: p.number,
                id: p.id,
                languagesWithText: p.all,
            })),
        pages: kept.map((p) => ({
            page: p.number,
            id: p.id,
            shows: byId.get(p.id).shown,
        })),
        languagesInBook: [...new Set(content.flatMap((p) => p.all))].sort(),
        languagesPublished: [
            ...new Set(kept.flatMap((p) => byId.get(p.id).all)),
        ].sort(),
    };
}

async function check(folders, options) {
    const [book, ...others] = findBooks(folders);
    if (others.length) throw new ToolError("Check one book at a time.");
    const collection = path.dirname(book);
    const running =
        options.bloom || process.env.BLOOM_EXE
            ? []
            : await runningBlooms([collection]);
    const bloom = chooseNewBloom(
        options.bloom,
        bloomWithCollection(running, collection),
    );
    // Bloom brings the book up to date as it goes, so it gets a copy, in a copy of the collection's own
    // files. (Its settings, and any style sheet that it gives all its books.)
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-check-"));
    try {
        const copyOfCollection = path.join(temp, "collection");
        fs.mkdirSync(copyOfCollection);
        for (const f of fs.readdirSync(collection, { withFileTypes: true }))
            if (f.isFile() && /\.(bloomCollection|css|json|png)$/i.test(f.name))
                fs.copyFileSync(
                    path.join(collection, f.name),
                    path.join(copyOfCollection, f.name),
                );
        const copy = path.join(copyOfCollection, path.basename(book));
        fs.cpSync(book, copy, { recursive: true });
        const output = path.join(temp, "published");
        const fontProblems = path.join(temp, "fonts.txt");
        const run = await runBloom(bloom, [
            "createArtifacts",
            `--bookPath=${copy}`,
            `--collectionPath=${settingsFile(copyOfCollection)}`,
            `--bloomDigitalOutputPath=${output}`,
            `--problemFontsPath=${fontProblems}`,
            "--noAnalytics",
            "--testing",
        ]);
        const publishedHtm = path.join(output, "index.htm");
        if (!fs.existsSync(publishedHtm))
            throw new ToolError(
                `Bloom ${bloom.version} could not publish the book (exit code ${run.code}). ${(run.stdout + run.stderr).trim().slice(0, 1500)}`,
            );
        const result = {
            bloom: bloom.exe,
            bloomVersion: bloom.version,
            exitCode: run.code,
            ...comparePublished(
                readPages(bookFile(book)),
                readPages(publishedHtm),
            ),
            fontProblems: fs.existsSync(fontProblems)
                ? fs.readFileSync(fontProblems, "utf8").trim()
                : null,
        };
        return { exitCode: 0, result, lines: checkLines(book, result) };
    } finally {
        fs.rmSync(temp, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 500,
        });
    }
}

/** The report on a checked book. */
export function checkLines(book, result) {
    const list = (codes) => codes.join(", ") || "none";
    const lines = [
        `${path.basename(book)}, as Bloom ${result.bloomVersion} would publish it for phones and bloomlibrary.org:`,
        `  Pages: ${result.pages.length} of ${result.pages.length + result.dropped.length}, not counting front and back matter`,
    ];
    for (const p of result.dropped)
        lines.push(
            `  DROPPED: page ${p.page || p.id}. It has ${p.languagesWithText.length ? "text in: " + list(p.languagesWithText) : "no text"}.`,
        );
    if (result.dropped.length)
        lines.push(
            '    For the reasons that Bloom can have, see "Why Bloom leaves a page out" in skills/check-before-publishing/SKILL.md.',
        );
    lines.push(
        `  Languages with text in the book: ${list(result.languagesInBook)}`,
        `  Languages that a reader can choose: ${list(result.languagesPublished)}`,
    );
    // Most books show the same languages on every page, so say that once and list the exceptions.
    const groups = new Map();
    for (const p of result.pages) {
        const key = list(p.shows);
        groups.set(key, [...(groups.get(key) ?? []), p.page || "?"]);
    }
    for (const [languages, pages] of groups)
        lines.push(
            `  Showing at first ${languages === "none" ? "no text" : languages}: page ${pages.join(", ")}`,
        );
    if (result.fontProblems)
        lines.push(`  Font problems: ${result.fontProblems}`);
    return lines;
}

// ---------------------------------------------------------------------------------------------
// Pictures. What Bloom takes and answers is in src/BloomExe/AiImages/AiImagesContract.cs.

const kUseTheWindow =
    'Ask the person to use the AI Image Editor in its window: in the Edit tab, select a picture, open its menu, and choose "Edit with AI…".';

// The panel shows a button in place of this line (AiChatConnect.tsx in Bloom's source).
const kConnectInPanel =
    "But in Bloom's Assistant panel, say instead what connecting is for and what the pictures will cost, and end your turn with this line, which shows the person a button that leads to the settings for the key: <!--connect:OpenRouter--> Never ask for the key in the chat.";

const kWhyFirst = {
    finish: "Bloom has not laid out this book's pages since they were changed.",
    lock: "This book is open in Bloom's Edit tab, and Bloom would save its older copy over the pictures.",
};

/** What the options of estimate-pictures and make-pictures ask of Bloom. */
export function picturesRequest(action, bookFolder, options) {
    if (!options.tool)
        throw new ToolError(
            'Say which tool with --tool. "picture-tools" lists them.',
        );
    const params = {};
    for (const setting of options.set ?? []) {
        const at = setting.indexOf("=");
        if (at < 1)
            throw new ToolError(`Write --set ${setting} as name=value.`);
        params[setting.slice(0, at)] = setting.slice(at + 1);
    }
    const maxCostUsd =
        options["max-cost"] === undefined
            ? undefined
            : Number(options["max-cost"]);
    if (Number.isNaN(maxCostUsd))
        throw new ToolError(
            `--max-cost ${options["max-cost"]} is not a number of US dollars.`,
        );
    return {
        action,
        bookFolder,
        tool: options.tool,
        params,
        model: options.model,
        pictures: options.picture,
        maxCostUsd,
    };
}

/** Have a running Bloom answer a request about pictures. */
async function askRunningBloomAboutPictures(bloom, request, onProgress) {
    const { jobId } = await ask(bloom.httpPort, "external/ai-images", {
        ...request,
        // So that the person can stop it.
        chat: process.env.BLOOM_ASSISTANT_CHAT,
    });
    for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const job = await ask(
            bloom.httpPort,
            `external/ai-images-status?jobId=${jobId}`,
        );
        if (job.progress) onProgress(job.progress);
        if (job.state === "done") return job.reply;
        if (job.state === "unknown")
            throw new ToolError(
                "Bloom was closed, or lost track of this job. Pictures that were finished are in the book's .ai-image-editor/history folder.",
            );
    }
}

/** Have a Bloom with no window answer a request about pictures. */
async function askBloomCommandAboutPictures(bloom, request, onProgress) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bloom-pictures-"));
    try {
        const file = path.join(temp, "request.json");
        fs.writeFileSync(file, JSON.stringify(request));
        return await runBloomForJson(bloom, ["aiImages", file], (text) => {
            const found = text.match(/^progress (\S+)/m);
            if (found) onProgress(found[1]);
        });
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
}

/**
 * What to tell the caller when Bloom refuses a request about pictures.
 */
export function refusalMessage({ error, reason, resultFiles }) {
    const first = { "needs-finish": "finish", "needs-lock": "lock" }[reason];
    if (first)
        return `${kWhyFirst[first]} Run "${first}" for it, then run this again.`;
    if (reason === "changed")
        return `${error} If the person wants the new one, run this again with --replace-changed.`;
    if (reason === "not-connected") return `${error} ${kConnectInPanel}`;
    // A run that broke off can have made some, which the person has paid for.
    const finished = Object.entries(resultFiles ?? {});
    if (finished.length)
        return [
            error,
            "These pictures were finished before that. Do not make them again:",
            ...finished.map(([id, file]) => `  ${id}  ${file}`),
        ].join("\n");
    return error;
}

/** Have Bloom answer a request about a book's pictures, in whichever way works. */
async function askAboutPictures(request, options) {
    const collection = path.dirname(request.bookFolder);
    const openIn = newBloomWithCollection(
        await runningBlooms([collection]),
        collection,
    );
    let lastProgress;
    const onProgress = (progress) => {
        if (progress !== lastProgress && !options.json)
            console.error(`Pictures done: ${progress}`);
        lastProgress = progress;
    };
    let reply;
    if (openIn)
        reply = await askRunningBloomAboutPictures(openIn, request, onProgress);
    else
        reply = await askBloomCommandAboutPictures(
            chooseNewBloom(options.bloom),
            request,
            onProgress,
        );
    // When there is something to show as well, the caller reports the error with it.
    if (reply.error && !reply.editor && !reply.applied) {
        const message = refusalMessage(reply);
        if (reply.personMustAct) throw new PersonMustAct(message);
        throw new ToolError(message);
    }
    return reply;
}

/** The one book that a command about pictures works on. */
function oneBook(folder) {
    const books = findBooks([folder]);
    if (books.length > 1 || !isBook(path.resolve(folder)))
        throw new ToolError("Name one book at a time.");
    return books[0];
}

const dollars = (usd) => `$${usd.toFixed(2)}`;

/** A list of pictures, each with where the book shows it. */
const pictureLines = (pictures) =>
    pictures.map((p) => `  ${p.file}  (${p.where.join(", ")})`);

/** The report of picture-tools. */
export function pictureToolsLines({ editor, pictures }) {
    const lines = ["Tools:"];
    for (const tool of editor.tools) {
        lines.push(
            `  ${tool.id}  ${tool.title}. ${tool.description}${tool.costsMoney ? "" : " (free)"}`,
        );
        for (const p of tool.parameters) {
            const isNeeded = p.required ? "needed" : "optional";
            const values = p.artStyleIds ? "a style from the list below" : "";
            lines.push(
                `      --set ${p.name}=…  ${isNeeded}. ${[p.label, values].filter(Boolean).join(": ")}`,
            );
            for (const o of p.options ?? [])
                lines.push(
                    `          "${o.value}"${o.value === p.defaultValue ? " (the default)" : ""}${o.description ? `  ${o.description}` : ""}`,
                );
        }
    }
    lines.push("Styles:");
    for (const style of editor.artStyles)
        lines.push(`  ${style.id}  ${style.name}. ${style.description}`);
    lines.push("Pictures in the book:", ...pictureLines(pictures));
    return lines;
}

/** What to do about each reason for which make-pictures would refuse an estimated job. */
const kWhatToDoAboutRefusal = {
    "over-limit":
        "Tell the person what the job will cost and wait for their yes. Then give the amount to make-pictures with --max-cost.",
    "not-connected": `Their account at OpenRouter pays for the pictures. ${kUseTheWindow} It asks them to connect. ${kConnectInPanel}`,
    "no-price": "Use another of the tool's models.",
};

/** The report of estimate-pictures. */
export function estimateLines({ editor, pictures }) {
    const count = plural(pictures.length, "picture");
    const lines = [];
    if (!editor.costsMoney) lines.push(`${count}, free of charge.`);
    else if (editor.totalUsd !== null)
        lines.push(
            `${count} with ${editor.model.name}: about ${dollars(editor.totalUsd)} in all.`,
        );
    if (typeof editor.creditLeftUsd === "number")
        lines.push(
            `The person can still spend ${dollars(editor.creditLeftUsd)} at OpenRouter.`,
        );
    if (editor.refusal)
        lines.push(
            `make-pictures would refuse: ${editor.refusal.message} ${kWhatToDoAboutRefusal[editor.refusal.reason] ?? ""}`.trim(),
        );
    lines.push(...pictureLines(pictures));
    return lines;
}

/** The report of make-pictures. */
export function madeLines({ editor, pictures, resultFiles }) {
    const lines = [
        `Made ${editor.results.length} of ${pictures.length}, for ${dollars(editor.spentUsd)}:`,
    ];
    const byId = new Map(pictures.map((p) => [p.id, p]));
    for (const result of editor.results) {
        const { file, where } = byId.get(result.imageId);
        lines.push(
            `  ${result.resultId}  from ${file}  (${where.join(", ")})`,
            `      ${resultFiles[result.resultId] ?? "Its file is not in the history of the book."}`,
        );
    }
    for (const failure of editor.failures)
        lines.push(
            `  FAILED: ${byId.get(failure.imageId).file}: ${failure.error}`,
        );
    return lines;
}

async function pictureTools([folder], options) {
    const reply = await askAboutPictures(
        { action: "tools", bookFolder: oneBook(folder) },
        options,
    );
    return { exitCode: 0, result: reply, lines: pictureToolsLines(reply) };
}

async function estimatePictures([folder], options) {
    const reply = await askAboutPictures(
        picturesRequest("estimate", oneBook(folder), options),
        options,
    );
    return { exitCode: 0, result: reply, lines: estimateLines(reply) };
}

async function makePictures([folder], options) {
    const reply = await askAboutPictures(
        picturesRequest("run", oneBook(folder), options),
        options,
    );
    const lines = madeLines(reply);
    if (reply.editor.results.length)
        lines.push(
            "The book does not show them yet. Look at them, then: use-pictures <book folder> <result id>...",
        );
    return { exitCode: reply.error ? 1 : 0, result: reply, lines };
}

async function usePictures([folder, ...results], options) {
    if (!results.length)
        throw new ToolError("Name the results, as make-pictures gave them.");
    const book = oneBook(folder);
    const reply = await askAboutPictures(
        {
            action: "apply",
            bookFolder: book,
            results,
            replaceChanged: options["replace-changed"] ?? false,
        },
        options,
    );
    const lines = [
        `Now in the book: ${reply.applied.length}`,
        ...reply.applied.map(
            (a) => `  ${a.where}: ${a.newFile} in place of ${a.oldFile}`,
        ),
    ];
    if (reply.error) lines.push(`FAILED: ${reply.error}`);
    if (!sameFolder(reply.newBookFolder, book))
        lines.push(`Bloom renamed the folder: ${reply.newBookFolder}`);
    return { exitCode: reply.error ? 1 : 0, result: reply, lines };
}

// ---------------------------------------------------------------------------------------------

/** Read the command line, run the command, print, and return the exit code. */
async function main(args) {
    const text = { type: "string" };
    const flag = { type: "boolean" };
    let parsed;
    try {
        parsed = parseArgs({
            args,
            allowPositionals: true,
            options: {
                json: flag,
                help: flag,
                "replace-changed": flag,
                again: flag,
                bloom: text,
                tool: text,
                model: text,
                "max-cost": text,
                set: { ...text, multiple: true },
                picture: { ...text, multiple: true },
            },
        });
    } catch (e) {
        console.error(`${e.message}\n\n${kUsage}`);
        return 1;
    }
    const options = parsed.values;
    if (options.help) {
        console.log(kUsage);
        return 0;
    }
    const [command, ...folders] = parsed.positionals;
    const run = {
        find,
        finish,
        lock,
        refresh,
        select,
        "sign-in": signIn,
        "check-upload": checkUpload,
        check,
        "picture-tools": pictureTools,
        "estimate-pictures": estimatePictures,
        "make-pictures": makePictures,
        "use-pictures": usePictures,
    }[command];
    if (!run || (run !== find && run !== signIn && !folders.length)) {
        console.log(kUsage);
        return command === undefined ? 0 : 1;
    }
    try {
        const code = await runThroughBloom(import.meta.url);
        if (code !== undefined) return code;
        const { exitCode, result, lines } =
            run === find ? await find() : await run(folders, options);
        if (options.json) console.log(JSON.stringify(result, null, 1));
        else if (lines.length) console.log(lines.join("\n"));
        return exitCode;
    } catch (e) {
        if (!(e instanceof ToolError || e instanceof PersonMustAct)) throw e;
        if (options.json) console.log(JSON.stringify({ error: e.message }));
        else console.error(e.message);
        return e instanceof PersonMustAct ? 2 : 1;
    }
}

if (isMainProgram(import.meta.url))
    process.exitCode = await main(process.argv.slice(2));
