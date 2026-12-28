// Opens a Bloom on a copy of a collection and leaves it running, for doInBloom.mjs to drive.
// See `usage` below, and "Explore in an open Bloom" in SKILL.md.

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { asksForHelp, requireOptionValue } from "./bloomProcessCommon.mjs";
import { attach } from "./doInBloom.mjs";
import {
    askSessionsBloom,
    chooseSession,
    importE2e,
    isSameSessionName,
    liveSessions,
    openBloomRoot,
    readSessions,
    repoRoot,
    sessionsFolder,
    toSessionName,
} from "./openBloomSessions.mjs";

const usage = `Opens Bloom on a copy of a collection and leaves it running, to be driven with doInBloom.mjs.

  node openBloom.mjs <collection folder | card id> [--name <name>] [--fresh] [--vite-port 5173] [--json]
  node openBloom.mjs --list [--json]
  node openBloom.mjs --stop <name>

  <collection folder>  holds a .bloomCollection file. Bloom gets a copy, never the folder itself.
  <card id>            such as BL-12345: the problem book that a user sent for that card.
  --name <name>        what to call this Bloom. Default: the card id or the collection's name.
  --fresh              when a Bloom of that name is open, stop it and start again on a new copy.
  --vite-port 5173     load the front end from this worktree's dev server, so that edits to .ts and
                       .tsx files show. Default: the built bundle in output/browser.
  --list               this worktree's open Blooms.
  --stop <name>        stop that Bloom and delete its copy.

Bloom's window opens off-screen. Set BLOOM_AUTOMATION_MONITOR=1 (the leftmost monitor) to see it.`;

/** What the command line asks for. Throws on anything it does not understand. */
export const parseOpenArgs = (args) => {
    const options = { action: "open", fresh: false, json: false };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--fresh") options.fresh = true;
        else if (arg === "--json") options.json = true;
        else if (arg === "--list") options.action = "list";
        else if (arg === "--stop") {
            options.action = "stop";
            options.name = requireOptionValue(args, i++, arg);
        } else if (arg === "--name")
            options.name = requireOptionValue(args, i++, arg);
        else if (arg === "--vite-port") {
            options.vitePort = requireOptionValue(args, i++, arg);
            if (options.vitePort !== "5173")
                throw new Error(
                    "--vite-port must be 5173: the Edit tab's page list and toolbox load from no other port.",
                );
        } else if (arg.startsWith("-"))
            throw new Error(`Unknown option ${arg}.`);
        else if (options.source)
            throw new Error(
                `Give one collection. Got "${options.source}" and "${arg}".`,
            );
        else options.source = arg;
    }
    if (options.action === "open" && !options.source)
        throw new Error("Give a collection folder or a card id.");
    if (options.name && toSessionName(options.name) !== options.name)
        throw new Error(
            `"${options.name}" cannot be a name: use up to 40 letters, digits, "-", "_" and ".".`,
        );
    return options;
};

/** The card id that `source` is, in capitals, or undefined when it names a folder. */
export const cardIdOf = (source) =>
    /^[a-z]+-\d+$/i.test(source) && !fs.existsSync(source)
        ? source.toUpperCase()
        : undefined;

/** The name of the .bloomCollection file in `folder`. Throws when there is not exactly one. */
export const collectionFileIn = (folder) => {
    if (!fs.existsSync(folder))
        throw new Error(`There is no folder ${folder}.`);
    const files = fs
        .readdirSync(folder)
        .filter((f) => f.endsWith(".bloomCollection"));
    if (files.length !== 1)
        throw new Error(
            `${folder} must hold one .bloomCollection file, but it holds ${files.length}.`,
        );
    return files[0];
};

/** The name of the session that `options` open. Never empty, since open() empties the folder of that name. */
export const sessionNameFor = (options) => {
    const text =
        options.name ??
        cardIdOf(options.source) ??
        path.parse(collectionFileIn(options.source)).name;
    const name = toSessionName(text);
    if (!name)
        throw new Error(
            `No session name can be made from "${text}". Give one with --name.`,
        );
    return name;
};

/** The folder of the problem book for `cardId`, downloaded unless an earlier call already did. */
const getProblemBook = (cardId) => {
    const downloads = path.join(openBloomRoot(), "problem-books");
    const folder = path.join(downloads, ".problem-book", cardId);
    if (!fs.existsSync(folder)) {
        fs.mkdirSync(downloads, { recursive: true });
        execFileSync(
            process.execPath,
            [
                path.join(
                    os.homedir(),
                    ".claude/skills/bloom-services/tools.mjs",
                ),
                "problem-book",
                cardId,
            ],
            { cwd: downloads, stdio: ["ignore", "ignore", "inherit"] },
        );
    }
    return folder;
};

/**
 * Copy the collection in `source` to `destination` with `copyFolder`, leaving out the link to a Team
 * Collection: with it, Bloom would work on the team's shared collection.
 */
export const copyCollection = (source, destination, copyFolder) =>
    copyFolder(source, destination, {
        filter: (from) => path.basename(from) !== "TeamCollectionLink.txt",
    });

/** Throw unless the dev server on `vitePort` serves this worktree's front end. */
const requireOwnDevServer = async (vitePort) => {
    // Vite answers 403 for a file outside the worktree that it was started from.
    const file = path
        .join(repoRoot, "src/BloomBrowserUI/bookEdit/toolbox/toolIds.ts")
        .replaceAll("\\", "/");
    const status = await fetch(`http://localhost:${vitePort}/@fs/${file}`).then(
        (response) => response.status,
        () => undefined,
    );
    if (status === 200) return;
    throw new Error(
        status === undefined
            ? `No dev server answers on port ${vitePort}. Start one in the background, in src/BloomBrowserUI: ` +
              `PORT=${vitePort} pnpm exec vite --port ${vitePort} --strictPort`
            : `The dev server on port ${vitePort} belongs to another worktree. Leave it alone, and either ` +
              "wait for the port or open without --vite-port, on the built bundle.",
    );
};

/** Wait until `condition` gives something, and return it. Throws `failure` after `ms`. */
const waitUntil = async (condition, ms, failure) => {
    const deadline = Date.now() + ms;
    for (;;) {
        const result = await condition();
        if (result) return result;
        if (Date.now() > deadline) throw new Error(failure);
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
};

/** The id of the process that is the Bloom of `session`, or undefined when it has gone. */
export const findSessionsProcess = async (session, launch) => {
    // Bloom's own answer comes first, because a Bloom that reopened itself has a new process.
    const info = await askSessionsBloom(session);
    if (info) return info.processId;
    if (!launch.isProcessAlive(session.processId)) return undefined;
    // Either Bloom is hung, or it has gone and Windows gave its process id to something else.
    const commandLine = execFileSync("powershell", [
        "-NoProfile",
        "-Command",
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${session.processId}").CommandLine`,
    ]).toString();
    return commandLine.includes(session.settingsDir)
        ? session.processId
        : undefined;
};

/** Stop the Bloom of `session`, and only that Bloom, then delete its folder. */
const stopSession = async (session, launch) => {
    const processId = await findSessionsProcess(session, launch);
    if (processId) {
        launch.killProcessTree([processId]);
        await waitUntil(
            () => !launch.isProcessAlive(processId),
            15000,
            `Bloom (process ${processId}) did not exit.`,
        );
    }
    const { deleteFolderOnceLetGo } = await importE2e(
        "fixtures/deleteTempFolder.ts",
    );
    await deleteFolderOnceLetGo(session.folder, 15000);
};

/** The ports and process id in the line that Bloom writes when its server is up, if it has. */
export const parseReadyLine = (log) => {
    const line = /BLOOM_AUTOMATION_READY (\{.*\})/.exec(log)?.[1];
    return line ? JSON.parse(line) : undefined;
};

/** Start Bloom on `session`'s collection, and fill in what is known once it can be driven. */
const startBloom = async (session, exe, vitePort, launch) => {
    const { takeStartupLock } = await importE2e("fixtures/startupLock.ts");
    const deadline = Date.now() + 180000;
    const lock = await takeStartupLock({
        what: exe,
        until: deadline,
        isAlive: launch.isProcessAlive,
        onWait: (holder) =>
            console.error(`Waiting for ${holder.what} to finish starting.`),
    });
    let bloom;
    try {
        const log = fs.openSync(session.log, "w");
        bloom = spawn(
            exe,
            [
                path.join(
                    session.collectionDir,
                    collectionFileIn(session.collectionDir),
                ),
                "--e2e",
                "--automation",
                "--dont-disturb",
                ...(vitePort ? ["--vite-port", vitePort] : []),
                "--user-settings-folder",
                session.settingsDir,
            ],
            {
                detached: true,
                stdio: ["ignore", log, log],
                env: {
                    ...launch.environmentForBloom(),
                    BLOOM_AUTOMATION_MONITOR:
                        process.env.BLOOM_AUTOMATION_MONITOR || "headless",
                },
            },
        );
        fs.closeSync(log);
        bloom.unref();
        Object.assign(
            session,
            await waitUntil(
                () => {
                    if (bloom.exitCode !== null)
                        throw new Error(`Bloom exited with ${bloom.exitCode}.`);
                    return parseReadyLine(fs.readFileSync(session.log, "utf8"));
                },
                deadline - Date.now(),
                "Bloom never said that it was ready.",
            ),
        );
        // Bloom says so as soon as its server is up, which is before its main window exists.
        const { browser, page } = await attach(session);
        const { waitForCollectionReady, listEditableBooks } = await importE2e(
            "helpers/collection.ts",
        );
        await waitForCollectionReady(page);
        session.books = (await listEditableBooks(page)).map(
            (b) => b.folderPath,
        );
        await browser.close();
    } catch (error) {
        if (bloom?.pid && bloom.exitCode === null)
            launch.killProcessTree([bloom.pid]);
        throw new Error(
            `${error.message}\nBloom's log ends:\n${fs.readFileSync(session.log, "utf8").slice(-3000)}`,
        );
    } finally {
        lock.release();
    }
};

/**
 * Run `action` while no other process opens the session called `name`. Opening empties the session's
 * folder well before it records the session there, so a second open in between would empty it again.
 */
export const whileOpeningAlone = async (
    name,
    isAlive,
    action,
    folder = sessionsFolder(),
) => {
    const { takeStartupLock } = await importE2e("fixtures/startupLock.ts");
    fs.mkdirSync(folder, { recursive: true });
    const lock = await takeStartupLock({
        what: `the session "${name}"`,
        // Time for a download, a wait for another Bloom to finish starting, and the start itself.
        until: Date.now() + 600000,
        isAlive,
        onWait: () =>
            console.error(`Waiting for another command to open "${name}".`),
        lockPath: path.join(folder, `${name.toLowerCase()}.lock`),
    });
    try {
        return await action();
    } finally {
        lock.release();
    }
};

/** Open a Bloom as `options` ask, and return its session. Call it through whileOpeningAlone. */
const open = async (options, name, launch) => {
    const cardId = cardIdOf(options.source);
    const earlier = readSessions().find((s) => isSameSessionName(s.name, name));
    if (earlier && !options.fresh && (await askSessionsBloom(earlier)))
        throw new Error(
            `A Bloom called "${earlier.name}" is open already. Use it, pass --fresh to start again on a new copy, or pass another --name.`,
        );
    if (options.vitePort) await requireOwnDevServer(options.vitePort);
    // launchBloom.ts reads this variable, and skips the check of the bundle's age when it is set.
    process.env.BLOOM_E2E_VITE_PORT = options.vitePort ?? "";
    const exe = launch.findBloomExe();
    launch.assertBuildIsNotStale(exe);
    launch.ensurePageSizesLookupOnce();
    const source = cardId ? getProblemBook(cardId) : options.source;
    collectionFileIn(source);

    if (earlier) await stopSession(earlier, launch);
    const folder = path.join(sessionsFolder(), name);
    const session = {
        name,
        source: path.resolve(source),
        folder,
        collectionDir: path.join(folder, "collection"),
        settingsDir: path.join(folder, "settings"),
        log: path.join(folder, "bloom.log"),
    };
    const { copyFolder, removeFolder } = await importE2e("helpers/folders.ts");
    // What a failed open left, kept until now for its log.
    removeFolder(folder);
    fs.mkdirSync(session.settingsDir, { recursive: true });
    copyCollection(source, session.collectionDir, copyFolder);
    await startBloom(session, exe, options.vitePort, launch);
    fs.writeFileSync(
        path.join(folder, "session.json"),
        JSON.stringify(session, undefined, 2),
    );
    return session;
};

const describeSession = (s) =>
    [
        `${s.name}: http port ${s.httpPort}, CDP port ${s.cdpPort}, process ${s.processId}`,
        `  collection: ${s.collectionDir}`,
        `  log: ${s.log}`,
        ...s.books.map((b) => `  book: ${b}`),
    ].join("\n");

const main = async () => {
    const args = process.argv.slice(2);
    if (asksForHelp(args) || args.length === 0) return console.log(usage);
    const options = parseOpenArgs(args);
    const print = (value, text) =>
        console.log(options.json ? JSON.stringify(value, undefined, 2) : text);
    if (options.action === "list") {
        const sessions = await liveSessions();
        return print(
            sessions,
            sessions.map(describeSession).join("\n") ||
                "This worktree has no open Bloom.",
        );
    }
    const launch = await importE2e("fixtures/launchBloom.ts");
    if (options.action === "stop") {
        const session = chooseSession(readSessions(), options.name);
        await stopSession(session, launch);
        return print({ stopped: session.name }, `Stopped ${session.name}.`);
    }
    const name = sessionNameFor(options);
    const session = await whileOpeningAlone(name, launch.isProcessAlive, () =>
        open(options, name, launch),
    );
    print(
        session,
        `${describeSession(session)}\nReady. Next: node .claude/skills/run-bloom/doInBloom.mjs --name ${session.name} '<javascript>'`,
    );
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
    main().then(
        () => process.exit(0),
        (error) => {
            console.error(error.message);
            process.exit(1);
        },
    );
