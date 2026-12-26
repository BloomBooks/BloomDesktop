#!/usr/bin/env node
// Has Bloom do the parts of a job that only Bloom can do, whichever version of Bloom is here. Run it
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
                                           date and lay out every page again. Says which text does not
                                           fit. A folder may get a new name, which is printed. A
                                           collection folder means all its books.
  node bloom.mjs lock <book folder...>     Before you change a book's files, and before "snapshot.mjs take":
                                           have a running Bloom save what the person typed, and keep the
                                           person from changing the book until "refresh".
  node bloom.mjs refresh <book folder...>  When you have changed a book's files: have a running Bloom read
                                           it again, so that it does not save its older copy over the
                                           change. The person can then use the book again.
  node bloom.mjs check <book folder>       Have Bloom publish a temporary copy, and say which pages and
                                           languages a reader would get. Changes nothing.
  node bloom.mjs connect [collection folder]
                                           Print the words that a person pastes into their AI, as
                                           "Copy prompt" in Bloom's AI Helper tab gives them. Bloom must be running.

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
    --replace-changed    use-pictures, or make-pictures with --use: the person said that you may replace a
                         picture that somebody has changed since the new one was made from it.
    --use                make-pictures: put the pictures into the book at once.
    --model <id>         Another of the tool's models than the one that the person uses in the editor.

  --bloom <Bloom.exe>    Use this Bloom to finish or check. The environment variable BLOOM_EXE does the
                         same. Otherwise it is the Bloom that has the collection open, or else the one
                         that this tool came with, or else the installed release.
  --json                 Everything, for a program to read.

Exit code: 0 done, 1 something failed, 2 the person has to do something first (it says what).`;

/** We can go no further until the person does what the message says. */
class PersonMustAct extends Error {}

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
        isRelease: path.basename(full).toLowerCase() === "bloom.exe",
        canProcessBookFromCommandLine: names("ProcessBookCommand"),
        canProcessBookWhenRunning: says("external/process-book"),
        canBeToldOfChanges: says("external/update-book"),
        canCheck: names("CreateArtifactsCommand") && names("NoAnalytics"),
        canSayWhyPagesAreDropped: names("CheckBookCommand"),
        canMakePictures: names("AiImagesCommand"),
        answersInstanceInfo: says("common/instanceInfo"),
        acceptsSettingsFolder: says("--user-settings-folder"),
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

/** What is known about each running Bloom. A fact that this Bloom can't tell us is undefined. */
async function runningBlooms() {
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
                bloom.collectionName = info.collectionName;
                bloom.collectionFolder = info.editableCollectionFolder;
                bloom.activeTab = info.activeTab;
                bloom.isTeamCollection = info.isTeamCollection;
                bloom.selectedBookFolder = info.selectedBookFolder;
                bloom.selectedBookIsOpenInEditTab =
                    info.selectedBookIsOpenInEditTab;
                bloom.openPageId = info.openPageId;
                bloom.publishTool = info.publishTool;
                bloom.externalEndpoints = info.externalEndpoints;
                // Older ones don't say, but we can see it in the files.
                if (
                    bloom.isTeamCollection === undefined &&
                    bloom.collectionFolder
                )
                    bloom.isTeamCollection = isTeamCollection(
                        bloom.collectionFolder,
                    );
            } catch (e) {
                bloom.problem = `It does not answer, perhaps because it is showing a message that somebody must close. (${e.message})`;
            }
            return bloom;
        }),
    );
}

/** The facts about a running Bloom that it could not give, in the words of the report. */
function missingFacts(bloom) {
    const facts = {
        collectionFolder: "which collection is open",
        activeTab: "which tab is showing",
        selectedBookFolder: "which book is selected",
    };
    return Object.keys(facts)
        .filter((key) => bloom[key] === undefined)
        .map((key) => facts[key]);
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

/** The Bloom that this tool came with: the one whose program folder holds the connect-my-ai folder, if any. */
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

/** The Bloom program to run commands with. `openIn` is the running Bloom that has the collection open. */
export function chooseBloom(option, openIn) {
    const named = option ?? process.env.BLOOM_EXE;
    if (named) return describeExe(named);
    if (openIn) return openIn;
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
export function runBloom({ exe, acceptsSettingsFolder }, args, onStderr) {
    // Then we run outside of the sandbox of the AI that asked, which can start a program that passes for a Bloom.
    const only = process.env.CONNECT_MY_AI_ONLY_BLOOM;
    if (only && !sameFolder(exe, only))
        throw new ToolError(
            `You may only use the Bloom that you work for, and not ${exe}.`,
        );
    // For trying this out without touching the settings of the Bloom that the person uses.
    const settings = process.env.BLOOM_USER_SETTINGS_FOLDER;
    if (settings && acceptsSettingsFolder)
        args = [...args, "--user-settings-folder", settings];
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
    const installed = installedBlooms();
    let running = [];
    let notKnown;
    try {
        running = await runningBlooms();
    } catch (e) {
        if (!(e instanceof PersonMustAct)) throw e;
        notKnown = e.message;
    }
    const lines = ["Installed:"];
    const abilities = (b) =>
        [
            b.canProcessBookFromCommandLine && "can finish books while closed",
            b.canProcessBookWhenRunning && "can finish books while running",
            b.canCheck && "can check books",
            b.canMakePictures && "can redraw pictures",
        ]
            .filter(Boolean)
            .join(", ") || "can do none of what this tool asks for";
    for (const b of installed)
        lines.push(
            `  ${b.version}${b.isRelease ? "" : " (test version)"}  ${path.dirname(b.exe)}`,
            `      ${abilities(b)}`,
        );
    if (!installed.length) lines.push("  none");
    lines.push("Running:");
    for (const b of running) {
        lines.push(
            `  ${b.version}  process ${b.processId}, port ${b.httpPort ?? "none"}  ${b.exe}`,
        );
        if (b.problem) {
            lines.push(`      ${b.problem}`);
            continue;
        }
        const folder = b.collectionFolder ?? "";
        lines.push(
            `      collection: ${b.collectionName ?? "not known"}  ${folder}${b.isTeamCollection ? "  (Team Collection)" : ""}`,
        );
        if (b.activeTab)
            lines.push(
                `      tab: ${b.activeTab}${b.publishTool ? `, tool: ${b.publishTool}` : ""}`,
            );
        if (b.selectedBookFolder)
            lines.push(
                `      selected book: ${b.selectedBookFolder}${b.selectedBookIsOpenInEditTab ? "  (open in the Edit tab)" : ""}`,
            );
        if (b.openPageId)
            lines.push(
                `      open page: the one whose id in the book's file is ${b.openPageId}`,
            );
        const missing = missingFacts(b);
        if (missing.length)
            lines.push(
                `      This version of Bloom does not say ${missing.join(", or ")}.`,
            );
    }
    if (!running.length) lines.push(`  ${notKnown ?? "none"}`);
    return {
        exitCode: notKnown ? 2 : 0,
        result: { installed, running, notKnown },
        lines,
    };
}

/** What to call a page: its number, or what kind of front or back matter it is. */
const pageName = (page) => page.name || `(number ${page.position} in the file)`;

/** The lines that report one finished book. `book` is an entry of processBook's --json summary. */
function finishedLines(book) {
    if (!book.ok) {
        const where = book.failedPage
            ? ` on page ${pageName(book.failedPage)}`
            : "";
        return [`FAILED${where}: ${book.bookFolder}`, `    ${book.error}`];
    }
    const lines = [`Finished: ${book.newBookFolder} (${book.pages} pages)`];
    if (!sameFolder(book.newBookFolder, book.bookFolder))
        lines.push(
            `    Bloom renamed the folder, which was ${book.bookFolder}`,
        );
    for (const page of book.pagesWhereTextDoesNotFit ?? []) {
        const problem = page.readerCanScroll
            ? "needs scrolling"
            : "DOES NOT FIT";
        for (const box of page.boxes)
            lines.push(
                `    Page ${pageName(page.page)}: text ${problem} [${box.lang}] ${box.textStart}`,
            );
    }
    for (const page of book.pagesNotChecked ?? [])
        lines.push(
            `    Page ${pageName(page.page)}: ${page.notCheckedBecause}`,
        );
    if (!book.pagesWhereTextDoesNotFit)
        lines.push(
            "    This version of Bloom does not say whether the text fits. Look at pictures of the pages.",
        );
    return lines;
}

/** Have a running Bloom finish one book, and wait for it. */
async function finishInRunningBloom(bloom, folder) {
    const id = bookId(folder);
    const { jobId } = await ask(bloom.httpPort, "external/process-book", {
        path: folder,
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
            failedPage: job.failedPage ?? null,
            newBookFolder:
                job.bookFolderPath && path.resolve(job.bookFolderPath),
            htmPath: job.htmPath,
            pages: job.processed,
            pagesWhereTextDoesNotFit: job.pagesWhereTextDoesNotFit,
            pagesNotChecked: job.pagesNotChecked,
        };
    }
}

/**
 * If Bloom refused to finish a book because of what the person has open, say what to do about it.
 * Otherwise return undefined. `refusal` is what Bloom said (see WhyNotProcessBookNow in ExternalApi.cs).
 */
function whatPersonMustDo(refusal, book) {
    const name = path.basename(book);
    // Bloom 6.5 finishes books only while the Collection tab is showing.
    if (/only allowed while the Collection tab/.test(refusal))
        return `"${name}": ask the person to click Bloom's Collection tab, and leave it there while Bloom works. If "${name}" is open in the Edit tab and you have changed its files, run "refresh" first, or Bloom will save its older copy over your change.`;
    if (/open in Bloom's Edit tab/.test(refusal))
        return `"${name}" is open in Bloom's Edit tab, and Bloom would save its own copy over your change. If you locked the book before you changed it, run "refresh" for it now. Bloom shows it again, and lays out its pages by itself if you left it the note pageLayoutUpdateLevel -1, so it needs no "finish". If you did not lock it, first ask the person whether they have typed something on that page that they want to keep. If not, run "refresh". If they have, ask them to click the Collection tab, then make your change again.`;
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
    const openIn = bloomWithCollection(running, collection);
    if (openIn) {
        if (!openIn.canProcessBookWhenRunning)
            throw new PersonMustAct(
                `Bloom ${openIn.version} has this collection open and cannot lay out a whole book. Ask the person to open every page of the book in the Edit tab, or to install Bloom 6.5 or later.`,
            );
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

    const bloom = chooseBloom(options.bloom);
    if (bloom.canProcessBookFromCommandLine) {
        // A few at a time, so that we can report as we go. (Windows limits the length of a command line,
        // too.) Opening the collection again for each batch costs about two seconds.
        const kBatch = 10;
        const results = [];
        for (let i = 0; i < books.length; i += kBatch) {
            const batch = books.slice(i, i + kBatch);
            const summary = await runBloomForJson(bloom, [
                "processBook",
                "--json",
                ...batch,
            ]);
            for (const book of summary.books) report(finishedLines(book));
            results.push(...summary.books);
        }
        const now = await runningBlooms();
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
    // From here on nothing can be done without the person.
    const unknown = running.find(
        (b) => !b.collectionFolder && b.canProcessBookWhenRunning,
    );
    if (unknown)
        throw new PersonMustAct(
            `Bloom is running, but we can't tell what it has open. ${unknown.problem ?? ""} Ask the person to look at it.`,
        );
    if (bloom.canProcessBookWhenRunning)
        throw new PersonMustAct(
            `Ask the person to open the collection "${path.basename(collection)}" in Bloom and stay on the Collection tab, then run this again.`,
        );
    throw new PersonMustAct(
        `Bloom ${bloom.version} cannot lay out a whole book. Ask the person to open every page of each changed book in the Edit tab, or to install Bloom 6.5 or later.`,
    );
}

async function finish(folders, options) {
    const books = findBooks(folders);
    const running = await runningBlooms();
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
        lines: messages.map((m) => "Not done: " + m),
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
 * The id of the AI program that runs us from a terminal, so that Bloom can unlock the person's books if it
 * ends without doing so. Undefined if we do not know it: then only the person can take their books back.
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

async function lock(folders) {
    const lines = [];
    const result = [];
    const running = await runningBlooms();
    // The sidebar in Bloom gives its own AI this name of their conversation.
    const chat = process.env.CONNECT_MY_AI_CHAT;
    for (const [collection, books] of groupByCollection(findBooks(folders))) {
        const names = books.map((b) => `"${path.basename(b)}"`).join(", ");
        const bloom = bloomWithCollection(running, collection);
        if (!bloom?.externalEndpoints?.includes("external/lock-book")) {
            // Nothing is wrong with that, so the job goes on.
            lines.push(
                bloom
                    ? `Bloom ${bloom.version} has this collection open and cannot lock books. Before you change ${names}, ask the person not to work on it in Bloom until you are done.`
                    : `No running Bloom that can tell us so has the collection of ${names} open, so there is nothing to lock.`,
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

async function refresh(folders) {
    const lines = [];
    const result = [];
    let exitCode = 0;
    const running = await runningBlooms();
    for (const book of findBooks(folders)) {
        const bloom = bloomWithCollection(running, path.dirname(book));
        const silent = running.filter((b) => !b.collectionFolder);
        const name = path.basename(book);
        let message;
        let done = false;
        if (!bloom && silent.length) {
            exitCode = 2;
            message = `Not known whether Bloom has "${name}" open: Bloom ${silent[0].version} is running and does not say. Ask the person to close Bloom without going to another tab or page first, or Bloom may save its older copy over the change.`;
            if (silent[0].answersInstanceInfo && !silent[0].canBeToldOfChanges)
                message = `Bloom ${silent[0].version} is running, does not say which collection it has open, and can't be told about a change. If "${name}" is open in it, its next save undoes the change. Ask the person to close Bloom before files are changed.`;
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
                if (!/^The person took this book back/.test(e.message)) throw e;
                exitCode = 2;
                message = `"${name}": ${e.message}`;
            }
        }
        lines.push(message);
        result.push({ bookFolder: book, done, message });
    }
    return { exitCode, result, lines };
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

/** Have a Bloom that can do so check a book: through its API if it has the collection open. */
async function checkInBloom(bloom, book) {
    if (bloom.externalEndpoints?.includes("external/check-book"))
        return ask(
            bloom.httpPort,
            "external/check-book",
            { path: book },
            180000,
        ).then((result) => {
            if (result.error) throw new ToolError(result.error);
            return result;
        });
    const result = await runBloomForJson(bloom, ["checkBook", book]);
    if (result.error) throw new ToolError(result.error);
    return result;
}

async function check(folders, options) {
    const [book, ...others] = findBooks(folders);
    if (others.length) throw new ToolError("Check one book at a time.");
    const collection = path.dirname(book);
    const running =
        options.bloom || process.env.BLOOM_EXE ? [] : await runningBlooms();
    const bloom = chooseBloom(
        options.bloom,
        bloomWithCollection(running, collection),
    );
    if (!bloom.canCheck)
        throw new PersonMustAct(
            `Bloom ${bloom.version} is too old to check a book this way.`,
        );
    if (bloom.canSayWhyPagesAreDropped) {
        const result = {
            bloom: bloom.exe,
            ...(await checkInBloom(bloom, book)),
        };
        return { exitCode: 0, result, lines: checkLines(book, result) };
    }
    // From here on is for a Bloom that has createArtifacts, but not checkBook, which does all this itself.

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
    if (result.cannotPublish)
        lines.push(`  NOT PUBLISHABLE: ${result.cannotPublish}`);
    for (const p of result.dropped)
        lines.push(
            `  DROPPED: page ${p.page || p.id}. ${p.why ?? `It has ${p.languagesWithText.length ? "text only in: " + list(p.languagesWithText) : "no text"}.`}`,
        );
    if (result.dropped.some((p) => !p.why && p.languagesWithText.length))
        lines.push(
            "    Bloom drops a page when none of its languages is chosen for publishing. See Text Languages in the Publish tab.",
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
        chat: process.env.CONNECT_MY_AI_CHAT,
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
 * What to tell the caller when Bloom refuses a request about pictures. `again` says how to repeat
 * the request without paying again for pictures that are made.
 */
export function refusalMessage({ error, reason }, again = "run this again") {
    const first = { "needs-finish": "finish", "needs-lock": "lock" }[reason];
    if (first)
        return `${kWhyFirst[first]} Run "${first}" for it, then ${again}.`;
    if (reason === "changed")
        return `${error} If it is the new one, ${again} --replace-changed`;
    return error;
}

/** Have Bloom answer a request about a book's pictures, in whichever way works. */
async function askAboutPictures(request, options, again) {
    const running = await runningBlooms();
    const openIn = bloomWithCollection(
        running,
        path.dirname(request.bookFolder),
    );
    let lastProgress;
    const onProgress = (progress) => {
        if (progress !== lastProgress && !options.json)
            console.error(`Pictures done: ${progress}`);
        lastProgress = progress;
    };
    let reply;
    if (openIn) {
        if (!openIn.externalEndpoints?.includes("external/ai-images"))
            throw new PersonMustAct(
                `Bloom ${openIn.version} has this collection open, and can redraw pictures only in the window of its AI Image Editor. ${kUseTheWindow}`,
            );
        reply = await askRunningBloomAboutPictures(openIn, request, onProgress);
    } else {
        const bloom = chooseBloom(options.bloom);
        if (!bloom.canMakePictures)
            throw new PersonMustAct(
                `Bloom ${bloom.version} can redraw pictures only in the window of its AI Image Editor. ${kUseTheWindow}`,
            );
        reply = await askBloomCommandAboutPictures(bloom, request, onProgress);
    }
    // When there is something to show as well, the caller reports the error with it.
    if (reply.error && !reply.editor && !reply.applied) {
        const message = refusalMessage(reply, again);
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
    "not-connected": `Their account at OpenRouter pays for the pictures. ${kUseTheWindow} It asks them to connect.`,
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
            `      ${resultFiles[result.resultId]}`,
        );
    }
    for (const failure of editor.failures)
        lines.push(
            `  FAILED: ${byId.get(failure.imageId).file}: ${failure.error}`,
        );
    return lines;
}

/** How to put results that are made already into a book. */
const usePicturesCommand = (book, results) =>
    `run: use-pictures "${book}" ${results.join(" ")}`;

/** Put results into a book. */
async function applyPictures(book, results, options) {
    const reply = await askAboutPictures(
        {
            action: "apply",
            bookFolder: book,
            results,
            replaceChanged: options["replace-changed"] ?? false,
        },
        options,
        usePicturesCommand(book, results),
    );
    const lines = reply.applied.map(
        (a) => `  ${a.where}: ${a.newFile} in place of ${a.oldFile}`,
    );
    lines.unshift(`Now in the book: ${reply.applied.length}`);
    if (reply.error) lines.push(`FAILED: ${reply.error}`);
    if (!sameFolder(reply.newBookFolder, book))
        lines.push(`Bloom renamed the folder: ${reply.newBookFolder}`);
    return { reply, lines };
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
    const book = oneBook(folder);
    const reply = await askAboutPictures(
        picturesRequest("run", book, options),
        options,
    );
    const lines = madeLines(reply);
    const ids = reply.editor.results.map((r) => r.resultId);
    if (!options.use || !ids.length) {
        if (ids.length)
            lines.push(
                "The book does not show them yet. Look at them, then: use-pictures <book folder> <result id>...",
            );
        return { exitCode: reply.error ? 1 : 0, result: reply, lines };
    }
    // They are paid for, so say what was made even if putting them in the book fails.
    if (!options.json) console.log(lines.join("\n"));
    const bookNow = reply.newBookFolder ?? book;
    let applied;
    try {
        applied = await applyPictures(bookNow, ids, options);
    } catch (e) {
        // The reason stays the same, so keep its kind. JSON has no other place for the ids.
        const again = usePicturesCommand(bookNow, ids);
        e.message = e.message.includes(again)
            ? `The pictures are kept. ${e.message}`
            : `${e.message} The pictures are kept. When that is settled, ${again}`;
        throw e;
    }
    return {
        exitCode: reply.error || applied.reply.error ? 1 : 0,
        result: { ...reply, applied: applied.reply },
        lines: applied.lines,
    };
}

async function usePictures([folder, ...results], options) {
    if (!results.length)
        throw new ToolError("Name the results, as make-pictures gave them.");
    const { reply, lines } = await applyPictures(
        oneBook(folder),
        results,
        options,
    );
    return { exitCode: reply.error ? 1 : 0, result: reply, lines };
}

// ---------------------------------------------------------------------------------------------
// connect

/** Print what "Copy prompt" in Bloom's AI Helper tab gives the person to paste. The words are Bloom's own. */
async function connect([collection]) {
    const running = (await runningBlooms()).filter((b) =>
        b.externalEndpoints?.includes("external/connect-my-ai"),
    );
    const matches = collection
        ? running.filter((b) => bloomWithCollection([b], collection))
        : running;
    if (!matches.length)
        throw new PersonMustAct(
            `Ask the person to open ${collection ? `"${collection}"` : "their collection"} in a Bloom that has the "AI Helper" tab, then run this again.`,
        );
    if (matches.length > 1)
        throw new PersonMustAct(
            `More than one Bloom is running. Name one of their collections: ${matches.map((b) => b.collectionFolder).join(", ")}`,
        );
    const result = await ask(matches[0].httpPort, "external/connect-my-ai");
    return { exitCode: 0, result, lines: [result.words] };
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
                use: flag,
                "replace-changed": flag,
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
        check,
        connect,
        "picture-tools": pictureTools,
        "estimate-pictures": estimatePictures,
        "make-pictures": makePictures,
        "use-pictures": usePictures,
    }[command];
    if (!run || (run !== find && run !== connect && !folders.length)) {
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
