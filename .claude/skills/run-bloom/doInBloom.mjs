// Runs JavaScript against a Bloom that openBloom.mjs opened, with the e2e helpers in scope.
// See `usage` below, and "Explore in an open Bloom" in SKILL.md.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import vm from "node:vm";
import { asksForHelp, requireOptionValue } from "./bloomProcessCommon.mjs";
import {
    chooseSession,
    e2eRoot,
    importE2e,
    liveSessions,
} from "./openBloomSessions.mjs";

const usage = `Runs JavaScript against a Bloom that openBloom.mjs opened, and prints what it returns.

  node doInBloom.mjs [--name <name>] [--timeout <seconds>] '<javascript>'
  node doInBloom.mjs [--name <name>] [--timeout <seconds>] --file <file, or - for stdin>
  node doInBloom.mjs --helpers [<text>]

  --name <name>        which open Bloom. Not needed when this worktree has only one.
  --timeout <seconds>  give up after this long. Default 110.
  --helpers            list the helpers to know first.
  --helpers <text>     list every helper whose name, file or description has the text.

In scope: page (Bloom's main window, a Playwright Page), books (the book folders), session (its
collectionDir, log, httpPort ...), expect, fs, path, and every function that a file in
src/BloomE2E/helpers exports. The code may use await. An expression's value is printed; code with
statements prints what it returns. Give code with quotes in it on stdin:

  node doInBloom.mjs --file - <<'EOF'
  await editBook(page, books[0]);
  await goToPage(page, (await getPages(page))[4].id);
  await expandToolByHeader(page, "talkingBook");
  return getTalkingBookState(page);
  EOF`;

/** The helpers that --helpers lists when it is given no text. */
export const helpersToKnowFirst = {
    "collection.ts": ["selectBook", "chooseFromSelectedBookMenuByTestId"],
    "bookMaking.ts": [
        "editBook",
        "getPages",
        "goToPage",
        "editablePageFrame",
        "clickInGroup",
        "typeInGroup",
    ],
    "workspace.ts": ["switchTab"],
    "toolbox.ts": ["showToolbox", "toolboxFrame", "expandToolByHeader"],
    "talkingBook.ts": [
        "openToolboxWithTalkingBook",
        "getTalkingBookState",
        "recordWithSpeak",
        "setRecordingMode",
        "getTalkingBookControlStates",
        "clickTalkingBookButton",
    ],
    "api.ts": ["apiGetJson", "apiPost"],
    "screenshot.ts": ["captureCurrentBookPage"],
};

/** What the command line asks for. Throws on anything it does not understand. */
export const parseDoArgs = (args) => {
    const options = { timeoutSeconds: 110 };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--name") options.name = requireOptionValue(args, i++, arg);
        else if (arg === "--timeout") {
            options.timeoutSeconds = Number(requireOptionValue(args, i++, arg));
            if (!(options.timeoutSeconds > 0))
                throw new Error("--timeout needs a number of seconds.");
        } else if (arg === "--file") {
            // Not requireOptionValue, which takes "-" for another option.
            options.file = args[++i];
            if (!options.file) throw new Error("--file requires a value.");
        } else if (arg === "--helpers") options.helpers = args[++i] ?? "";
        else if (arg.startsWith("--"))
            throw new Error(`Unknown option ${arg}.`);
        else if (options.code !== undefined)
            throw new Error("Give the code as one argument, in quotes.");
        else options.code = arg;
    }
    if (
        options.helpers === undefined &&
        (options.code === undefined) === (options.file === undefined)
    )
        throw new Error(
            "Give the code, or --file with the file that holds it.",
        );
    return options;
};

/**
 * Every function and constant that the e2e helper files export: its name, file, signature, and the
 * first sentence of its comment. Read from the text, so that nothing has to be loaded.
 */
export const readHelperIndex = (folder = path.join(e2eRoot, "helpers")) =>
    fs
        .readdirSync(folder)
        .filter((file) => file.endsWith(".ts"))
        .flatMap((file) => {
            const text = fs
                .readFileSync(path.join(folder, file), "utf8")
                .replaceAll("\r\n", "\n");
            const exported =
                /^export (?:(?:async )?function (\w+)([\s\S]*?) \{$|const (\w+))/gm;
            return [...text.matchAll(exported)].map((match) => {
                const before = text.slice(0, match.index).trimEnd();
                const comment = before.endsWith("*/")
                    ? before
                          .slice(before.lastIndexOf("/**") + 3, -2)
                          .replace(/^\s*\*/gm, "")
                          .replace(/\s+/g, " ")
                          .trim()
                    : "";
                return {
                    name: match[1] ?? match[3],
                    file,
                    signature: (match[2] ?? "")
                        .replace(/\s+/g, " ")
                        .replace("( ", "(")
                        .replace(/,? \)/, ")"),
                    summary: /^.*?\.(?= |$)/.exec(comment)?.[0] ?? comment,
                };
            });
        });

/** The helper files that `code` needs, judging by the names in it. */
export const helperFilesFor = (code, index) => {
    const words = new Set(code.match(/\w+/g));
    return [
        ...new Set(index.filter((h) => words.has(h.name)).map((h) => h.file)),
    ];
};

const codeFileName = "your-code.js";

/**
 * Compile the caller's code into an async function of an object with the `names`. Code that is one
 * expression returns its value. The code starts on the first line of what is compiled, so line
 * numbers in its errors are its own.
 */
export const compileCode = (code, names) => {
    const compile = (before, after) =>
        vm.runInThisContext(
            `(async ({${names.join(",")}}) => {${before}${code}\n${after}})`,
            {
                filename: codeFileName,
                importModuleDynamically:
                    vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
            },
        );
    try {
        return compile("return (", ")");
    } catch {
        // It is statements, or it is wrong either way, which this then reports.
        return compile("", "");
    }
};

/** The error's message, after the line of the caller's code that it came from when that is known. */
export const describeError = (error, code) => {
    const message = stripVTControlCharacters(error?.message ?? String(error));
    const text =
        error instanceof SyntaxError ? `SyntaxError: ${message}` : message;
    const number = new RegExp(`${codeFileName}:(\\d+)`).exec(
        error?.stack ?? "",
    )?.[1];
    const line = code.split("\n")[number - 1];
    return line === undefined
        ? text
        : `Line ${number} failed: ${line.trim()}\n${text}`;
};

/** Connect to the Bloom of `session` and find its main window, waiting for it while Bloom starts. */
export const attach = async (session) => {
    const { connectOverCdpWithRetry, findShellPage } = await importE2e(
        "fixtures/bloomTest.ts",
    );
    const browser = await connectOverCdpWithRetry(session.cdpPort);
    const page = await findShellPage(browser, {
        bloomPid: session.processId,
        httpPort: session.httpPort,
        cdpPort: session.cdpPort,
    });
    return { browser, page };
};

/** The problems in what Bloom wrote to its log from `offset` on. Under --e2e it shows no dialog. */
const problemsSince = (log, offset) =>
    fs
        .readFileSync(log)
        .subarray(offset)
        .toString("utf8")
        .split(/\r?\n/)
        .filter((line) => line.includes("Nonfatal problem (e2e"));

const listHelpers = (text) => {
    const index = readHelperIndex();
    const shown = text
        ? index.filter((h) =>
              `${h.name} ${h.file} ${h.summary}`
                  .toLowerCase()
                  .includes(text.toLowerCase()),
          )
        : index.filter((h) => helpersToKnowFirst[h.file]?.includes(h.name));
    let file;
    for (const h of shown) {
        if (h.file !== file) console.log(h.file);
        file = h.file;
        console.log(`  ${h.name}${h.signature}\n      ${h.summary}`);
    }
    if (!shown.length) console.log(`No helper mentions "${text}".`);
};

const main = async () => {
    const args = process.argv.slice(2);
    if (asksForHelp(args) || args.length === 0) return console.log(usage);
    const options = parseDoArgs(args);
    if (options.helpers !== undefined) return listHelpers(options.helpers);
    const code =
        options.code ??
        fs.readFileSync(options.file === "-" ? 0 : options.file, "utf8");
    const session = chooseSession(await liveSessions(), options.name);

    const { browser, page } = await attach(session);
    const { expect } = await import("./playwrightOutsideRunner.mjs");
    const scope = {};
    for (const file of helperFilesFor(code, readHelperIndex()))
        Object.assign(scope, await importE2e(`helpers/${file}`));
    if (/\bbooks\b/.test(code)) {
        const { listEditableBooks } = await importE2e("helpers/collection.ts");
        scope.books = (await listEditableBooks(page)).map((b) => b.folderPath);
    }
    Object.assign(scope, { page, session, expect, fs, path });

    const logOffset = fs.statSync(session.log).size;
    const finish = (failure) => {
        if (failure) console.error(failure);
        for (const problem of problemsSince(session.log, logOffset))
            console.error(`Bloom reported: ${problem}`);
        process.exit(failure ? 1 : 0);
    };
    process.on("unhandledRejection", (error) =>
        finish(`${describeError(error, code)}\n(Is an await missing?)`),
    );
    setTimeout(
        () =>
            finish(
                `The code was still running after ${options.timeoutSeconds} seconds (--timeout).`,
            ),
        options.timeoutSeconds * 1000,
    );

    let failure;
    try {
        const result = await compileCode(code, Object.keys(scope))(scope);
        console.log(
            typeof result === "string"
                ? result
                : (JSON.stringify(result, undefined, 1) ?? "ok"),
        );
    } catch (error) {
        failure = describeError(error, code);
    }
    await browser.close();
    finish(failure);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
    main().catch((error) => {
        console.error(error.message);
        process.exit(1);
    });
