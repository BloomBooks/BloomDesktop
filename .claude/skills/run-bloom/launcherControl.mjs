// Agent CLI for the go.sh launcher control surface (see
// scripts/watchBloomExeControl.mjs). Lets an agent discover the launcher
// running for this worktree, query its state, and command it — quit Bloom,
// rebuild+relaunch, or tear the whole dev stack down — without a human
// pressing Enter in the launcher terminal.
//
//   node .claude/skills/run-bloom/launcherControl.mjs --status [--json]
//   node ... --restart [--wait-ready] [--json]      # rebuild + relaunch (any state)
//   node ... --start [--wait-ready] [--json]        # relaunch, only when awaiting-restart
//   node ... --quit-bloom [--json]                  # durably stop Bloom, launcher stays
//   node ... --shutdown [--json]                    # stop Bloom + launcher + Vite
//   node ... --ensure-running [--wait-ready] [--nowatch] [--vite-port <n>] [--json]  # start the stack if nobody's home
//   node ... --show [--monitor <n>] [--json]       # bring this worktree's Bloom onto a monitor and to the front
//   options: --repo-root <path> (default: this checkout), --timeout-ms <n> (default 300000),
//            --nowatch (only with --ensure-running: pass --nowatch through to go.mjs, so
//            Bloom runs without "dotnet watch" - halves the time to a running Bloom, at the
//            cost of C# edits no longer rebuilding by themselves; use --restart for those),
//            --vite-port <n> (only with --ensure-running: pass --vite-port through to go.mjs.
//            The Edit tab's page list and toolbox load only from a dev server on 5173, so pass
//            5173 when a check needs them),
//            --monitor <n> (only with --show: 0, the default, is the primary monitor; 1, 2, ...
//            count the monitors left to right, as BLOOM_AUTOMATION_MONITOR does)
//
// --show is for a developer who asks to see the Bloom that an agent started. Under
// BLOOM_AUTOMATION_MONITOR=0 or "headless" that Bloom's window sits off every monitor, and
// activating it alone leaves it there; --show moves it onto a monitor (showBloomWindow.ps1).
// Bloom opens a new Shell window, off-screen again, whenever it reopens the collection in the same
// process (turning on an experimental feature that is marked [RequiresRestart], for one): run
// --show again then.
//
// --ensure-running always starts go.mjs with --dont-disturb: this script is how an agent starts
// Bloom, and a Bloom an agent drives must not take the foreground or the keyboard from the person
// at the machine. (A person testing by hand runs ./go.sh without it, and Bloom behaves as usual.)
// A launcher that is already running keeps whatever it was started with.
//
// Exit codes: 0 = success; 2 = no live launcher found (fall back to
// --ensure-running or launching go.sh yourself); 1 = other failure.

import { execFileSync, spawn } from "node:child_process";
import {
    closeSync,
    mkdirSync,
    openSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    asksForHelp,
    getDefaultRepoRoot,
    requireOptionValue,
} from "./bloomProcessCommon.mjs";
import {
    describeWaitingPrompt,
    findWaitingPrompt,
    lastRows,
    readTerminalScreen,
} from "./launchTabPrompt.mjs";
import {
    getDiscoveryFilePath,
    readDiscoveryFile,
} from "../../../scripts/watchBloomExeControl.mjs";

const actionNames = [
    "--status",
    "--restart",
    "--start",
    "--quit-bloom",
    "--shutdown",
    "--ensure-running",
    "--show",
];

const usage = `Command the go.sh launcher for this worktree.

  node launcherControl.mjs <action> [options]

  actions: ${actionNames.join(", ")}
  options: --json, --wait-ready, --repo-root <path>, --timeout-ms <n>
           --nowatch, --vite-port <n>   (--ensure-running only) passed through to go.mjs
           --monitor <n>   (--show only) 0 = primary (default); 1, 2, ... left to right
           --help, -h   Print this and exit without commanding anything.

  --restart rebuilds and relaunches; --quit-bloom stops Bloom and leaves the launcher;
  --shutdown stops Bloom, the launcher, and Vite; --show brings Bloom's window onto a
  monitor and to the front, for a developer who wants to see it.`;

const parseArgs = () => {
    const args = process.argv.slice(2);
    // Asking a destructive script how to use it must never be the destructive move, and the
    // request counts wherever it sits: see asksForHelp.
    if (asksForHelp(args)) {
        console.log(usage);
        process.exit(0);
    }
    const options = {
        action: undefined,
        json: false,
        waitReady: false,
        repoRoot: getDefaultRepoRoot(),
        timeoutMs: 300000,
        // Only meaningful for --ensure-running, the one action that starts go.mjs.
        noWatch: false,
        vitePort: undefined,
        // Only meaningful for --show.
        monitor: undefined,
    };

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];

        // Print the usage and stop, before any action can run. Asking a destructive script how to
        // use it must never be the destructive move.
        if (arg === "--help" || arg === "-h") {
            console.log(usage);
            process.exit(0);
        }

        if (actionNames.includes(arg)) {
            if (options.action) {
                throw new Error(
                    `Only one action may be given (saw ${options.action} and ${arg}).`,
                );
            }
            options.action = arg.slice(2);
            continue;
        }

        if (arg === "--json") {
            options.json = true;
            continue;
        }

        if (arg === "--wait-ready") {
            options.waitReady = true;
            continue;
        }

        if (arg === "--nowatch" || arg === "--no-watch") {
            options.noWatch = true;
            continue;
        }

        if (arg === "--vite-port") {
            options.vitePort = Number(
                requireOptionValue(args, i, "--vite-port"),
            );
            if (
                !Number.isInteger(options.vitePort) ||
                options.vitePort < 1 ||
                options.vitePort > 65535
            ) {
                throw new Error(
                    "--vite-port must be a port number, 1 to 65535.",
                );
            }
            i++;
            continue;
        }

        if (arg === "--monitor") {
            options.monitor = Number(requireOptionValue(args, i, "--monitor"));
            if (!Number.isInteger(options.monitor) || options.monitor < 0) {
                throw new Error(
                    "--monitor must be 0 (the primary monitor) or a monitor's number, 1 or more, counted left to right.",
                );
            }
            i++;
            continue;
        }

        if (arg === "--repo-root") {
            options.repoRoot = path.resolve(
                requireOptionValue(args, i, "--repo-root"),
            );
            i++;
            continue;
        }

        if (arg === "--timeout-ms") {
            options.timeoutMs = Number(
                requireOptionValue(args, i, "--timeout-ms"),
            );
            if (
                !Number.isInteger(options.timeoutMs) ||
                options.timeoutMs <= 0
            ) {
                throw new Error("--timeout-ms must be a positive integer.");
            }
            i++;
            continue;
        }

        throw new Error(
            `Unsupported option ${arg}. Actions: ${actionNames.join(", ")}; options: --json, --wait-ready, --nowatch, --vite-port <n>, --monitor <n>, --repo-root <path>, --timeout-ms <n>.`,
        );
    }

    if (!options.action) {
        throw new Error(`An action is required: ${actionNames.join(", ")}.`);
    }

    // Fail rather than silently ignoring it: --nowatch only has anywhere to go when we
    // are the ones starting go.mjs. An existing launcher keeps whatever mode it started in.
    if (options.noWatch && options.action !== "ensure-running") {
        throw new Error(
            "--nowatch only applies to --ensure-running (it is passed through to go.mjs when the stack is started).",
        );
    }
    if (options.vitePort !== undefined && options.action !== "ensure-running") {
        throw new Error(
            "--vite-port only applies to --ensure-running (it is passed through to go.mjs when the stack is started).",
        );
    }

    if (options.monitor !== undefined && options.action !== "show") {
        throw new Error("--monitor only applies to --show.");
    }

    return options;
};

const normalizeComparablePath = (value) =>
    path.resolve(value).replace(/\//g, "\\").toLowerCase();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isPidAlive = (pid) => {
    if (!Number.isInteger(pid) || pid <= 0) {
        return false;
    }
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

// Reads the discovery file and verifies over HTTP that the launcher it
// advertises is actually alive and belongs to this worktree. The file alone
// proves nothing: a hard-killed launcher leaves it behind.
const probeLauncher = async (repoRoot) => {
    const discoveryFilePath = getDiscoveryFilePath(repoRoot);
    const discovery = readDiscoveryFile(discoveryFilePath);

    if (!discovery?.controlUrl) {
        // go.mjs writes an early record (state "starting", no controlUrl yet)
        // during init / dev-server startup, which can take minutes. A live
        // goPid means a launch is underway: wait for it, don't start another.
        if (
            discovery?.kind === "bloom-launcher" &&
            discovery.state === "starting" &&
            isPidAlive(discovery.goPid)
        ) {
            return {
                launcherFound: false,
                starting: true,
                phase: discovery.phase,
                goPid: discovery.goPid,
                startedAt: discovery.startedAt,
                discoveryFilePath,
            };
        }

        return {
            launcherFound: false,
            staleFile: !!discovery,
            discoveryFilePath,
        };
    }

    try {
        const response = await fetch(`${discovery.controlUrl}/status`, {
            signal: AbortSignal.timeout(2000),
        });
        if (!response.ok) {
            throw new Error(`status ${response.status}`);
        }

        const status = await response.json();
        if (
            !status.repoRoot ||
            normalizeComparablePath(status.repoRoot) !==
                normalizeComparablePath(repoRoot)
        ) {
            return {
                launcherFound: false,
                staleFile: true,
                mismatchedRepoRoot: status.repoRoot,
                discoveryFilePath,
            };
        }

        return { launcherFound: true, discovery, status, discoveryFilePath };
    } catch {
        return { launcherFound: false, staleFile: true, discoveryFilePath };
    }
};

const postAction = async (controlUrl, route) => {
    const response = await fetch(`${controlUrl}${route}`, {
        method: "POST",
        signal: AbortSignal.timeout(5000),
    });
    return { statusCode: response.status, body: await response.json() };
};

const fetchStatus = async (controlUrl) => {
    const response = await fetch(`${controlUrl}/status`, {
        signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) {
        throw new Error(`GET /status returned ${response.status}`);
    }
    return response.json();
};

// Polls /status until predicate(status) is true. Tolerates transient fetch
// failures (e.g. mid-teardown) by re-probing via the discovery file, which a
// relaunched launcher rewrites.
const waitForStatus = async (repoRoot, controlUrl, predicate, deadline) => {
    let lastStatus;

    while (Date.now() < deadline) {
        try {
            lastStatus = await fetchStatus(controlUrl);
            if (predicate(lastStatus)) {
                return lastStatus;
            }
        } catch {
            const probe = await probeLauncher(repoRoot);
            if (probe.launcherFound) {
                controlUrl = probe.discovery.controlUrl;
            }
        }

        await sleep(1000);
    }

    throw new Error(
        `Timed out waiting for the launcher to reach the requested state. Last observed: ${JSON.stringify(lastStatus)}`,
    );
};

const waitForLauncherGone = async (controlUrl, deadline) => {
    while (Date.now() < deadline) {
        try {
            await fetchStatus(controlUrl);
        } catch {
            return true;
        }
        await sleep(500);
    }
    return false;
};

// --- ensure-running helpers --------------------------------------------------

const isOrcaRuntimeReachable = () => {
    try {
        const output = execFileSync("orca", ["status", "--json"], {
            encoding: "utf8",
            timeout: 15000,
            windowsHide: true,
            stdio: ["ignore", "pipe", "ignore"],
        });
        const parsed = JSON.parse(output);
        return (
            parsed?.ok === true && parsed?.result?.runtime?.reachable === true
        );
    } catch {
        return false;
    }
};

const goMjsPath = (repoRoot) =>
    path.join(repoRoot, "src", "BloomBrowserUI", "scripts", "go.mjs");

// Launches the go.sh flow in its own Orca terminal tab. The tab is owned by
// the Orca app — visible to the human, independent of the agent session that
// requested it, and controllable by any agent via the HTTP API.
const launchViaOrca = (repoRoot, goArgs) => {
    // "node <go.mjs>" rather than "./go.sh" because the Orca terminal's shell
    // may not be bash; go.sh is a 4-line shim around exactly this command.
    const command = [`node "${goMjsPath(repoRoot)}"`, ...goArgs].join(" ");
    const output = execFileSync(
        "orca",
        [
            "terminal",
            "create",
            "--worktree",
            `path:${repoRoot}`,
            "--title",
            "go.sh",
            "--command",
            command,
            "--json",
        ],
        {
            encoding: "utf8",
            timeout: 30000,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        },
    );

    const parsed = JSON.parse(output);
    if (parsed?.ok !== true) {
        throw new Error(`orca terminal create failed: ${output}`);
    }

    return { method: "orca-terminal", orcaResult: parsed.result, command };
};

// Non-Orca fallback: a fully detached process. It has no terminal window, but
// it survives the agent session that started it; its output goes to a log
// file that /status advertises as logPath.
const launchDetached = (repoRoot, goArgs) => {
    const logPath = path.join(repoRoot, "output", "bloom-launcher.log");
    mkdirSync(path.dirname(logPath), { recursive: true });
    const logFd = openSync(logPath, "a");

    try {
        const child = spawn(
            process.execPath,
            [goMjsPath(repoRoot), ...goArgs],
            {
                cwd: repoRoot,
                detached: true,
                stdio: ["ignore", logFd, logFd],
                env: { ...process.env, BLOOM_LAUNCHER_LOG: logPath },
                windowsHide: true,
            },
        );
        child.unref();
        return { method: "detached", goPid: child.pid, logPath };
    } finally {
        closeSync(logFd);
    }
};

const startingLockPath = (repoRoot) =>
    path.join(repoRoot, "output", "bloom-launcher.starting.lock");

const startingLockStaleMs = 5 * 60 * 1000;

// Guards against two agents racing --ensure-running into a double launch.
// Best-effort: O_EXCL create wins; a lock older than 5 minutes is presumed
// abandoned and stolen.
const tryAcquireStartingLock = (repoRoot) => {
    const lockPath = startingLockPath(repoRoot);
    mkdirSync(path.dirname(lockPath), { recursive: true });
    const lockContent = JSON.stringify({
        pid: process.pid,
        startedAt: new Date().toISOString(),
    });

    try {
        writeFileSync(lockPath, lockContent, { flag: "wx" });
        return { acquired: true, lockPath };
    } catch {}

    try {
        const ageMs = Date.now() - statSync(lockPath).mtimeMs;
        if (ageMs > startingLockStaleMs) {
            rmSync(lockPath, { force: true });
            writeFileSync(lockPath, lockContent, { flag: "wx" });
            return { acquired: true, lockPath };
        }
    } catch {}

    return { acquired: false, lockPath };
};

const releaseStartingLock = (lockPath) => {
    try {
        rmSync(lockPath, { force: true });
    } catch {}
};

const launchTabCheckIntervalMs = 5000;
const launchTabFinalReadMs = 2000;

// note: why the wait happens, for the timeout message. launchTerminalHandle: the Orca tab that
// this call typed launchCommand into, if any. That tab is read every few seconds; while go.mjs
// has not written its "starting" record, a shell that waits at a prompt of its own ends the wait
// at once with what it asks.
const waitForLauncher = async (
    repoRoot,
    deadline,
    { note, launchTerminalHandle, launchCommand } = {},
) => {
    // The last moments before the deadline are kept for one more read of the tab, so that the
    // timeout message shows what the tab shows then and no read runs past the deadline.
    const waitDeadline = launchTerminalHandle
        ? deadline - launchTabFinalReadMs
        : deadline;
    let lastScreen = null;
    let nextTabCheck = Date.now() + launchTabCheckIntervalMs;
    while (Date.now() < waitDeadline) {
        const probe = await probeLauncher(repoRoot);
        if (probe.launcherFound) {
            return probe;
        }
        const remainingMs = waitDeadline - Date.now();
        if (
            launchTerminalHandle &&
            remainingMs > 0 &&
            Date.now() >= nextTabCheck
        ) {
            nextTabCheck = Date.now() + launchTabCheckIntervalMs;
            const screen = readTerminalScreen(
                launchTerminalHandle,
                remainingMs,
            );
            lastScreen = screen ?? lastScreen;
            const prompt =
                !probe.starting &&
                screen &&
                findWaitingPrompt(screen.tail, screen.tailRows);
            if (prompt) {
                throw new Error(describeWaitingPrompt(prompt, launchCommand));
            }
        }
        await sleep(1000);
    }

    const finalReadMs = deadline - Date.now();
    const finalScreen =
        launchTerminalHandle && finalReadMs > 0
            ? readTerminalScreen(launchTerminalHandle, finalReadMs)
            : null;
    // A launcher that appeared while the tab was read is not a timeout.
    const lastProbe = await probeLauncher(repoRoot);
    if (lastProbe.launcherFound) {
        return lastProbe;
    }
    const tabRows = lastRows((finalScreen ?? lastScreen)?.tail, 6);
    throw new Error(
        `Timed out waiting for a launcher to appear for ${repoRoot}${note ? ` (${note})` : ""}.` +
            (tabRows.length
                ? `\nThe last lines of the "go.sh" tab in Orca:\n${tabRows.map((row) => `  ${row}`).join("\n")}`
                : ""),
    );
};

const ensureRunning = async (options, deadline) => {
    let probe = await probeLauncher(options.repoRoot);
    let launch;

    if (!probe.launcherFound && probe.starting) {
        // A launcher (possibly human-started) is mid-startup — init.sh or the
        // Vite dev server can take minutes. Wait for it instead of launching.
        probe = await waitForLauncher(options.repoRoot, deadline, {
            note: `a launcher is already starting (phase: ${probe.phase})`,
        });
        launch = { method: "waited-for-starting-launcher" };
    } else if (!probe.launcherFound) {
        const lock = tryAcquireStartingLock(options.repoRoot);

        if (!lock.acquired) {
            // Another agent is already starting the stack; wait for it.
            probe = await waitForLauncher(options.repoRoot, deadline, {
                note: "another agent holds the starting lock",
            });
            launch = { method: "waited-for-other-agent" };
        } else {
            try {
                const goArgs = [
                    "--dont-disturb",
                    ...(options.noWatch ? ["--nowatch"] : []),
                    ...(options.vitePort !== undefined
                        ? ["--vite-port", String(options.vitePort)]
                        : []),
                ];
                launch = isOrcaRuntimeReachable()
                    ? launchViaOrca(options.repoRoot, goArgs)
                    : launchDetached(options.repoRoot, goArgs);
                probe = await waitForLauncher(options.repoRoot, deadline, {
                    launchTerminalHandle: launch.orcaResult?.terminal?.handle,
                    launchCommand: launch.command,
                });
            } finally {
                releaseStartingLock(lock.lockPath);
            }
        }
    }

    let status = probe.status;

    // The launcher may be parked with Bloom stopped; nudge it.
    if (status.state === "awaiting-restart") {
        await postAction(probe.discovery.controlUrl, "/start");
        status = await fetchStatus(probe.discovery.controlUrl);
    }

    if (options.waitReady) {
        status = await waitForStatus(
            options.repoRoot,
            probe.discovery.controlUrl,
            (current) => current.state === "bloom-running",
            deadline,
        );
    }

    return { launcherFound: true, launch, status };
};

// --- show helpers ------------------------------------------------------------

// Moves the Bloom process's main window onto a monitor and activates it (see showBloomWindow.ps1,
// which prints one line of JSON). Throws with the script's own message when it fails.
const showBloomWindow = (processId, monitor) => {
    const scriptPath = path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "showBloomWindow.ps1",
    );
    try {
        const output = execFileSync(
            "powershell",
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                scriptPath,
                "-ProcessId",
                String(processId),
                ...(monitor !== undefined ? ["-Monitor", String(monitor)] : []),
            ],
            {
                encoding: "utf8",
                timeout: 60000,
                windowsHide: true,
                stdio: ["ignore", "pipe", "pipe"],
            },
        );
        return JSON.parse(output.trim());
    } catch (error) {
        const stderr = error?.stderr?.toString().trim();
        throw new Error(
            `showBloomWindow.ps1 could not show Bloom (PID ${processId}): ${stderr || (error instanceof Error ? error.message : String(error))}`,
        );
    }
};

// --- main --------------------------------------------------------------------

let options;
try {
    options = parseArgs();
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
}

const deadline = Date.now() + options.timeoutMs;

const report = (result, exitCode = 0) => {
    if (options.json) {
        console.log(JSON.stringify(result, null, 2));
    } else {
        if (result.launcherFound === false) {
            if (result.starting) {
                console.log(
                    `A launcher is starting for ${options.repoRoot} (phase: ${result.phase}, go PID ${result.goPid}, since ${result.startedAt}).`,
                );
                console.log(
                    "Wait for it (e.g. --ensure-running --wait-ready) instead of launching another.",
                );
            } else {
                console.log(
                    `No live launcher found for ${options.repoRoot}${result.staleFile ? " (stale discovery file: nobody home at its controlUrl)" : ""}.`,
                );
                console.log(
                    "Use --ensure-running to start one, or ./go.sh for an interactive session.",
                );
            }
        }
        if (result.launch?.method) {
            console.log(`Launched via: ${result.launch.method}`);
            if (result.launch.logPath) {
                console.log(`Launcher log: ${result.launch.logPath}`);
            }
        }
        if (result.response) {
            console.log(
                `${result.action}: HTTP ${result.response.statusCode} ${JSON.stringify(result.response.body)}`,
            );
        }
        if (result.status) {
            const s = result.status;
            console.log(`Launcher state: ${s.state}`);
            console.log(
                `Bloom PID: ${s.bloomProcessId ?? "none"}, HTTP ${s.httpPort ?? "-"}, CDP ${s.cdpPort ?? "-"}, Vite ${s.vitePort ?? "-"}`,
            );
            console.log(
                `Launch ${s.launchNumber}, control ${result.controlUrl ?? ""}`,
            );
        }
        if (result.shown) {
            const w = result.shown;
            console.log(
                `Bloom's window "${w.title}" is on the ${w.monitor === "primary" ? "primary monitor" : `monitor ${w.monitor} (left to right)`} at [${w.after.join(", ")}]${w.showsAtCentre ? ", on top of the other windows" : ", but another window covers its centre"}${w.foreground ? ", with the keyboard focus" : " (Windows kept the keyboard focus elsewhere)"}.`,
            );
        }
        if (result.shutdownComplete !== undefined) {
            console.log(
                result.shutdownComplete
                    ? "Launcher stack shut down."
                    : "Shutdown requested, but the launcher was still responding at timeout.",
            );
        }
    }

    process.exit(exitCode);
};

try {
    if (options.action === "ensure-running") {
        const result = await ensureRunning(options, deadline);
        report({
            ...result,
            controlUrl: (await probeLauncher(options.repoRoot)).discovery
                ?.controlUrl,
        });
    }

    const probe = await probeLauncher(options.repoRoot);

    if (!probe.launcherFound) {
        report(
            {
                launcherFound: false,
                starting: probe.starting,
                phase: probe.phase,
                goPid: probe.goPid,
                startedAt: probe.startedAt,
                staleFile: probe.staleFile,
                discoveryFilePath: probe.discoveryFilePath,
                repoRoot: options.repoRoot,
            },
            2,
        );
    }

    const controlUrl = probe.discovery.controlUrl;

    if (options.action === "status") {
        report({
            launcherFound: true,
            controlUrl,
            discovery: probe.discovery,
            status: probe.status,
        });
    }

    if (options.action === "shutdown") {
        const response = await postAction(controlUrl, "/shutdown");
        const shutdownComplete = await waitForLauncherGone(
            controlUrl,
            Math.min(deadline, Date.now() + 60000),
        );
        report(
            {
                launcherFound: true,
                action: "shutdown",
                response,
                shutdownComplete,
            },
            shutdownComplete ? 0 : 1,
        );
    }

    if (options.action === "show") {
        const status = probe.status;
        if (!status.bloomProcessId) {
            throw new Error(
                `This worktree's launcher has no Bloom running (state: ${status.state}). Start it with --ensure-running or --start first.`,
            );
        }
        report({
            launcherFound: true,
            action: "show",
            controlUrl,
            status,
            shown: showBloomWindow(status.bloomProcessId, options.monitor),
        });
    }

    if (options.action === "quit-bloom") {
        const response = await postAction(controlUrl, "/quit-bloom");
        let status = probe.status;
        if (response.statusCode === 202) {
            status = await waitForStatus(
                options.repoRoot,
                controlUrl,
                (current) => current.state === "awaiting-restart",
                deadline,
            );
        }
        report({
            launcherFound: true,
            action: "quit-bloom",
            response,
            controlUrl,
            status,
        });
    }

    // restart / start
    const baselineLaunchNumber = probe.status.launchNumber ?? 0;
    const route = options.action === "start" ? "/start" : "/restart";
    const response = await postAction(controlUrl, route);

    if (response.statusCode >= 400) {
        report(
            {
                launcherFound: true,
                action: options.action,
                response,
                controlUrl,
                status: probe.status,
            },
            1,
        );
    }

    let status = probe.status;
    if (options.waitReady) {
        status = await waitForStatus(
            options.repoRoot,
            controlUrl,
            (current) =>
                current.state === "bloom-running" &&
                (current.launchNumber ?? 0) > baselineLaunchNumber,
            deadline,
        );
    }

    report({
        launcherFound: true,
        action: options.action,
        response,
        controlUrl,
        status,
        waitedForReady: options.waitReady,
    });
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
}
