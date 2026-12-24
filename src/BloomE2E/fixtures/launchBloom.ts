// Launch a dedicated Bloom.exe on a throwaway copy of a test-input collection, discover the ports
// it actually opened, and shut the whole thing down again.
//
// This is the CI-proven loop from src/BloomVisualRegressionTests/index.spec.ts, factored out so
// every e2e test gets it for free. Three things about it are load-bearing and easy to get wrong:
//
//  1. We ALWAYS launch our own Bloom rather than reusing the developer's. That makes a run
//     deterministic and keeps it away from whatever book the developer has open.
//  2. Bloom rewrites the collection it opens (books are brought up to date, thumbnails are
//     regenerated, branding files are copied in), so we never point it at output/testing-inputs.
//     Each run copies the collection to a temp folder and Bloom operates on the copy.
//  3. Discovery matches on the OPEN COLLECTION FOLDER, not on a port. Bloom takes the next free
//     port block, and a developer's own Bloom may already hold 8089, so the folder is the only
//     reliable way to tell our instance from theirs. A Bloom launched with no collection (at the
//     Choose Collection dialog) is matched on its user-settings folder instead (point 4), which is
//     just as unique to one launch.
//  4. Every Bloom we launch keeps its user settings (user.config: UI language, page zoom, the Bloom
//     Library login, and the rest of Settings.Default) in a folder of its own inside the temp
//     folder, passed as --user-settings-folder. Every Bloom of one build otherwise shares one
//     user.config, so a run would start from whatever the developer's Bloom, or the previous run,
//     saved last, and leave its own changes behind for them. This way it starts from defaults, or
//     from whatever a test puts in the folder first, and its settings die with the temp folder.
//  5. On a developer's machine every Bloom we launch gets --dont-disturb, so none of its windows
//     takes the foreground or the keyboard from the developer while the run goes on. On CI it does
//     not: nobody is at that screen, and a Bloom that activates its windows as it would for a user
//     keeps focus-dependent behavior covered. BLOOM_E2E_DONT_DISTURB overrides the choice, so a
//     developer can run exactly as CI does; see launchWithDontDisturb.
//  6. Only one e2e Bloom on the machine starts at a time, whichever suite or worktree launched it:
//     two Blooms cold-starting together slow each other past any sensible deadline. A launch waits
//     for the machine's startup lock, and a running Bloom does not hold it (fixtures/startupLock.ts).
//  7. Every Bloom we launch writes a log of its own, named with --log-name after its temp folder
//     (ILaunchedBloom.logPaths). Without it every Bloom on the machine writes %TEMP%\SIL\Bloom\Log.txt,
//     so a failed test would carry the log of whichever Bloom started last: another test's, or
//     another worktree's.
//
// Nothing here knows about Playwright; fixtures/bloomTest.ts adds the CDP attachment on top.

import { execFile, execFileSync, type ChildProcess } from "node:child_process";
import { deleteFolderOnceLetGo } from "./deleteTempFolder";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { getInstalledBloomExe } from "./installedExe";
import { slowed } from "./slowMode";
import { takeStartupLock } from "./startupLock";
import { registrationFileOf } from "../helpers/registration";
import type { ITestUser } from "../helpers/teamCollection";
import { copyFolder } from "../helpers/folders";
import { runPowerShell } from "../helpers/fileExplorer";
import { readAndCloseMessageBox } from "../helpers/messageBox";

/** A launched Bloom instance, with everything a test needs to talk to it. */
export interface ILaunchedBloom {
    /** The HTTP port Bloom's own server opened on, e.g. 8089. */
    httpPort: number;
    /** The port the embedded WebView2 is listening on for CDP, normally httpPort + 2. */
    cdpPort: number;
    /** The process id of the Bloom actually serving the collection (see stopBloom). */
    bloomPid: number;
    /** The temp copy of the collection folder that this Bloom has open. */
    collectionDir: string;
    /**
     * The folder this Bloom keeps its user settings in (its user.config), a sibling of the
     * collection in the temp folder. It starts empty, so Bloom starts from default settings; a
     * restart keeps it, so what one launch saved the next one reads, as on a real machine.
     */
    userSettingsDir: string;
    /** The folder this Bloom has as TEMP and TMP (ILaunchBloomOptions.tempFolderName), if any. */
    tempDir?: string;
    /**
     * The log files of this launch's Blooms so far, oldest first, and of no other Bloom (point 7
     * at the top). Each Bloom writes its own: the first, each restart's, and the copy that
     * finishes a collection rename. stop() deletes them, except on CI, where the nightly uploads
     * them.
     */
    logPaths: () => string[];
    /** Kill the process tree, confirm the HTTP port went dark, and delete the temp copy. */
    stop: () => Promise<void>;
    /**
     * Shut Bloom down and start it again on the SAME collection folder, so the folder and
     * everything in it survive. `betweenStopAndStart` runs while no Bloom holds the files, which
     * is the only safe moment to rewrite the .bloomCollection: collection settings have no API,
     * and their dialog is a WinForms surface CDP cannot reach (see AUTOMATION-DEBT.md).
     *
     * The ports change, so the caller must re-attach. This object's httpPort, cdpPort and
     * bloomPid are updated in place; fixtures/bloomTest.ts reconnects over CDP.
     *
     * `changes` replaces launch options for this start and every later one, for the options a
     * person changes in the collection Settings dialog and Bloom then reads only at startup.
     */
    restart: (
        betweenStopAndStart?: () => void | Promise<void>,
        changes?: IRelaunchChanges,
    ) => Promise<void>;
    /**
     * Follow a Bloom that started a new copy of itself on `newCollectionDir`, as Bloom does to
     * finish renaming a collection: wait for the new process to serve that folder, then take it
     * over, so its ports, pid and collectionDir replace the old ones here and stop() kills it.
     * The new copy is not a child of the process we spawned, so without this it would outlive the
     * test.
     */
    followRelaunch: (newCollectionDir: string) => Promise<void>;
    /**
     * Quit Bloom the way a person does, by asking its main window to close, wait for it to exit,
     * and start it again on the same collection folder. Unlike restart(), which kills Bloom, this
     * lets Bloom run everything it does on the way out -- above all, saving the page being edited
     * -- so a test can check what a person's quit leaves on disk. Throws if Bloom has not exited
     * within `timeoutMs`. The ports change, as for restart().
     */
    quitAndRestart: (timeoutMs?: number) => Promise<void>;
    /**
     * Return the messages of the problems that the Bloom running now reported with
     * NonFatalProblem since the last call, and forget them. Under --e2e Bloom shows such a
     * problem to nobody and writes it to stderr instead, so this is the only place a test can see
     * it. Each restart starts a new, empty list. A problem that a person would have seen as a
     * dialog is not here: see takeWouldBeDialogProblems.
     */
    takeNonFatalProblems: () => string[];
}

/**
 * What a restart may change about how Bloom is launched. Everything else stays as the first
 * launch had it.
 */
export interface IRelaunchChanges {
    /**
     * The experimental features the restarted Bloom has on, replacing whatever the last launch
     * had. An empty array means none, which is how a test asks what Bloom does with an
     * experiment turned off.
     */
    experimentalFeatures?: string[];
    /**
     * The web proxy that the restarted Bloom sends its own internet traffic through, as a URL
     * such as "http://127.0.0.1:5123", or "" for whatever the test runner's environment says.
     * A test that needs Bloom offline points this at a proxy it runs itself and that refuses
     * every request (helpers/refusingProxy.ts): Bloom then fails to reach the internet just as
     * it does with no connection, and the test sees what Bloom tried to reach. Given to Bloom as
     * HTTP_PROXY and HTTPS_PROXY, which .NET's HttpClient reads at startup, with NO_PROXY keeping
     * Bloom's own localhost server out of it. Bloom's browser (WebView2) does not read them.
     */
    proxy?: string;
    /**
     * The PATH the restarted Bloom runs with, or "" for the test runner's own. Bloom finds the
     * programs it runs by name (npm, for Ace by DAISY) on its PATH, so a test that needs one of
     * them missing gives a PATH without it: helpers/accessibilityChecker.ts makes one without
     * Node.js (pathWithoutNodeJs).
     */
    path?: string;
    /**
     * Environment variables the restarted Bloom runs with besides the test runner's own, replacing
     * whatever the launch (ILaunchBloomOptions.environment) or the last restart gave. Bloom passes
     * its environment on to the programs it runs, so this is how a test points one of them
     * somewhere: helpers/accessibilityChecker.ts points npm at a copy of Ace by DAISY the test
     * installed (aceByDaisyEnvironment).
     */
    environment?: Record<string, string>;
    /**
     * True to start the restarted Bloom WITHOUT --e2e, as a person starts Bloom, and false to give
     * it --e2e again. Bloom then behaves as it does for a person wherever --e2e changes what it
     * does, such as remembering the folder that a file chooser opened in (FileIOApi), but it has
     * no e2e/ endpoints, a helper that asks one fails, and its dialogs take the foreground: use it
     * only where launchWithDontDisturb() is false. Such a Bloom also takes its front end from a
     * Vite dev server on port 5173 when one answers there, so the restart fails when one does and
     * BLOOM_E2E_VITE_PORT names none. It gets none of the run's experimental features, which
     * Bloom takes on its command line only with --e2e. A test that restarts this way restarts with false before it
     * ends, since the next test of its worker gets the same Bloom.
     */
    withoutE2e?: boolean;
}

/**
 * What languages a created collection has. Bloom fills in everything else itself the first time
 * it opens the collection.
 */
export interface ICollectionSpec {
    /** The collection's folder and file name, e.g. "text-languages". */
    name: string;
    /**
     * Language tags for Language1, Language2 and Language3, in that order. Give one, two or
     * three; two entries mean the collection has no Language3.
     */
    languages: string[];
    /**
     * A subscription code to open the collection with, which is what decides the collection's
     * subscription tier. Left out, the collection has no code and so is Basic. Use
     * kEnterpriseSubscriptionCode (helpers/collectionSettings.ts) for a test of a tier-gated
     * feature.
     */
    subscriptionCode?: string;
    /**
     * The Bloom Library bookshelf every book of the collection is uploaded to, by its url key, e.g.
     * "test-bookshelf-1" (see kTestBookshelves). Bloom honours it only under an enterprise
     * subscription whose bookshelves include it, which is what the Settings dialog offers a person.
     */
    bookshelf?: string;
    /**
     * The tags, among `languages`, of the languages the collection writes right to left (Arabic,
     * Hebrew). Bloom does not work this out from the tag: it is a setting of its own in the
     * collection, which a person ticks in the Settings dialog. When Language 1 is one of them,
     * Bloom lays books out to be read from the other side.
     */
    rightToLeftLanguages?: string[];
    /**
     * The collection's sign language, by tag, or "" for none. Left out, the file says nothing
     * about a sign language, and Bloom then reads it as English (BL-16983, closed as something a
     * user cannot reach); a test whose subject is the sign language says which it wants.
     */
    signLanguage?: string;
    /**
     * The Default Font of Language1, Language2 and Language3, in that order, as the Languages page
     * of the Settings dialog sets it, e.g. ["Andika", "ABeeZee"]. A language this leaves out gets
     * Andika.
     */
    fonts?: string[];
    /**
     * The "Font size when displayed in tools" of Language1, Language2 and Language3, in points,
     * as the More box of the Languages page of the Settings dialog sets it. 0, or a language this
     * leaves out, is Auto.
     */
    toolFontSizes?: number[];
}

/** Options for launchBloom. Give exactly one of collectionName and collectionSpec. */
export interface ILaunchBloomOptions {
    /**
     * Name of a prepared folder under <testing-inputs>/collections, e.g. "basic". Use this only
     * for a fixture too expensive to build at run time, such as a collection of hundreds of
     * books. A shared fixture couples every test that uses it: whoever changes it next changes
     * the assumptions of tests they have never read. Otherwise use collectionSpec.
     */
    collectionName?: string;
    /** Create a collection for this test alone. The default choice. */
    collectionSpec?: ICollectionSpec;
    /**
     * Experimental features this Bloom should have on, by the tokens ExperimentalFeatures.cs uses:
     * "tables", "team-collections", "experimental-source-books". A person turns these on in the
     * Experimental page of the Collection Settings dialog (collection-settings-experimental.spec.ts
     * drives that); a test that only needs one on from the start names it here, and the launch
     * hands them to this instance on its command line (--experimental-features, which Bloom accepts only beside
     * --e2e). See ExperimentalFeatures.TokensOfEnabledFeatures.
     */
    experimentalFeatures?: string[];
    /**
     * True to give this Bloom's browser a fake camera and microphone, so a test can record a
     * video. Bloom then grants the camera instead of refusing it (WebView2Browser.cs), and Chromium
     * makes up the picture and the sound. Passed as BLOOM_E2E_FAKE_CAMERA=1, which Bloom reads only
     * under --e2e.
     */
    fakeCamera?: boolean;
    /**
     * The display scaling this Bloom's browser draws at, as Windows' Scale setting gives it (1.25
     * for 125%), whatever the monitor's own scaling. Passed as BLOOM_E2E_DEVICE_SCALE_FACTOR, which
     * Bloom reads only under --e2e and turns into Chromium's --force-device-scale-factor among its
     * own browser arguments (WebView2Browser.DeviceScaleFactorSwitchForE2eTests says why it does
     * not go through WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS). Unlike CDP's device-metrics
     * emulation, this lays the page out as a scaled monitor does, font metrics rounded to whole
     * device pixels included. Left out, the browser draws at the monitor's scaling.
     */
    displayScaling?: number;
    /**
     * A name for a folder of this Bloom's own, beside the collection in the temp folder, that it
     * gets as its TEMP and TMP, so every temporary file it makes (Path.GetTempPath) goes there.
     * A name with a space in it puts Bloom where a person whose Windows user name has a space is:
     * their temp folder is C:\Users\<user name>\AppData\Local\Temp. Left out, Bloom uses the test
     * runner's temp folder.
     */
    tempFolderName?: string;
    /**
     * Environment variables this Bloom runs with besides the test runner's own, from its first
     * launch, as IRelaunchChanges.environment gives them to a restart (which replaces these). A
     * test that needs Bloom to do something while it starts, before any test runs, asks for it
     * here: would-be-dialog-startup.spec.ts sets BLOOM_E2E_REPORT_STARTUP_PROBLEM.
     */
    environment?: Record<string, string>;
    /** How long to wait for Bloom to start serving the collection. Default LAUNCH_DEADLINE_MS. */
    readyTimeoutMs?: number;
    /**
     * Change the collection folder after it is made and before Bloom first opens it, such as
     * linking it to a Team Collection that another Bloom made (helpers/teammate.ts). Only for a
     * folder of this launch's own: it runs on the temp copy, never on a prepared fixture.
     */
    prepareCollection?: (collectionDir: string) => void;
}

// This file lives in <repoRoot>/src/BloomE2E/fixtures. Resolve paths from the file itself rather
// than from process.cwd(), so they hold however the runner was invoked.
const repoRoot = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "..",
);

// Ports Bloom uses: it takes the next free block starting at 8089 (8089, 8092, 8095, ...). We probe
// these to find the port our instance opened on.
const CANDIDATE_PORTS = [8089, 8092, 8095, 8098, 8101, 8104];

// How much of Bloom's stdout/stderr we keep. Enough to diagnose a failed launch, bounded so a
// chatty-but-healthy Bloom cannot grow it without limit.
const MAX_BLOOM_OUTPUT = 20000;

/**
 * The root of the test-input collections: output/testing-inputs/collections, or the same folder
 * inside whatever checkout BLOOM_TESTING_INPUTS_DIR names. Throws with the fix if it is missing.
 */
export function getSourceCollectionsRoot(): string {
    const testingInputsRoot =
        process.env.BLOOM_TESTING_INPUTS_DIR ??
        Path.join(repoRoot, "output", "testing-inputs");
    const collectionsRoot = Path.join(testingInputsRoot, "collections");
    if (!fs.existsSync(collectionsRoot)) {
        throw new Error(
            `Could not find the test-input collections at ${collectionsRoot}.\n` +
                (process.env.BLOOM_TESTING_INPUTS_DIR
                    ? `BLOOM_TESTING_INPUTS_DIR is set to ${process.env.BLOOM_TESTING_INPUTS_DIR}; it must be a ` +
                      `checkout of https://github.com/BloomBooks/bloom-testing-inputs (the folder containing collections/).`
                    : `Run: node build/get-testing-inputs.mjs`),
        );
    }
    return collectionsRoot;
}

/**
 * Find the Bloom.exe to launch: the installed one when the run names one (getInstalledBloomExe),
 * and otherwise the built one. The built exe lands in a config/platform-specific folder depending on the
 * build, so several of the known locations can hold one at once, and the MOST RECENTLY BUILT wins.
 *
 * Newest rather than a fixed order, because the order is not a preference anybody holds: a
 * worktree that once built x64 and now builds AnyCPU keeps the old exe forever (output/ is
 * gitignored and nothing cleans it), and a fixed order silently runs the whole suite against a
 * months-old Bloom. That failure is not diagnosable from a test: the old exe lacks whatever the
 * test is about, so the test fails exactly as if Bloom were broken. Seen 2026-09-04, where a June
 * x64 build beat the AnyCPU one built minutes before and opened the developer's own collection
 * instead of the one it was given. Throws naming every folder it looked in.
 */
export function findBloomExe(): string {
    const installed = getInstalledBloomExe();
    if (installed) return installed;
    const candidates = [
        "Debug/x64",
        "Debug/AnyCPU",
        "Debug",
        "Release/x64",
        "Release/AnyCPU",
        "Release",
    ].map((sub) => Path.join(repoRoot, "output", sub, "Bloom.exe"));
    const built = candidates
        .filter((c) => fs.existsSync(c))
        .map((path) => ({ path, builtAt: fs.statSync(path).mtimeMs }))
        .sort((a, b) => b.builtAt - a.builtAt);
    if (built.length === 0) {
        throw new Error(
            `Could not find a built Bloom.exe (looked in: ${candidates.join(", ")}). ` +
                `Build Bloom, then re-run.`,
        );
    }
    return built[0].path;
}

/**
 * The newest file under `root`, by modification time, with the folders in `skip` left out and,
 * when `counts` is given, only files it accepts counted; it is handed the file's path relative
 * to `root`, with forward slashes. Returns undefined for a folder that does not exist or holds no
 * such file.
 */
function newestFileUnder(
    root: string,
    skip: Set<string>,
    counts?: (relativePath: string) => boolean,
): { path: string; mtimeMs: number } | undefined {
    let newest: { path: string; mtimeMs: number } | undefined;
    const visit = (dir: string) => {
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (skip.has(entry.name)) continue;
            const path = Path.join(dir, entry.name);
            if (entry.isDirectory()) {
                visit(path);
            } else if (entry.isFile()) {
                if (
                    counts &&
                    !counts(Path.relative(root, path).replace(/\\/g, "/"))
                )
                    continue;
                const mtimeMs = fs.statSync(path).mtimeMs;
                if (!newest || mtimeMs > newest.mtimeMs)
                    newest = { path, mtimeMs };
            }
        }
    };
    visit(root);
    return newest;
}

/**
 * The folders under a source tree whose contents never call for a rebuild: dependencies, build
 * products, editor and tool settings, and the folders that hold only tests and their fixtures.
 */
const FOLDERS_THAT_ARE_NOT_SOURCE = new Set([
    "node_modules",
    "obj",
    "bin",
    ".vite-hooks",
    ".vscode",
    ".storybook",
    "__tests__",
    "component-tests",
    "inline-images-e2e",
    "test",
    // Playwright's own output. Every Playwright run in src/BloomBrowserUI (the component tests,
    // pnpm e2e ...) writes .last-run.json into test-results, and an HTML report into
    // playwright-report. Both are inside the source tree, so without these entries the next e2e
    // run would refuse to start and name a file nobody edited.
    "test-results",
    "playwright-report",
]);

/**
 * Whether a change to this source file (path relative to the source tree, forward slashes) calls
 * for a rebuild. Tests and stories are not part of what the build produces, so editing one must
 * not stop the suite. Nor is most Markdown, but the build compiles the help and info pages from
 * it (compileMarkdownPlugin in vite.config.mts), so Markdown in those two folders counts.
 */
function isBuiltSource(relativePath: string): boolean {
    const lower = relativePath.toLowerCase();
    if (lower.endsWith(".md"))
        return lower.startsWith("help/") || lower.startsWith("infopages/");
    return !/\.(spec|test|uitest|stories)\.[jt]sx?$/.test(lower);
}

/** Whether the build wrote this file into output/browser (as opposed to a running Bloom). */
function isBuildOutput(fileName: string): boolean {
    return [".js", ".css", ".html", ".htm"].includes(
        Path.extname(fileName).toLowerCase(),
    );
}

/** The newest of several newestFileUnder results, or undefined when none found a file. */
function newestOf(
    ...found: ({ path: string; mtimeMs: number } | undefined)[]
): { path: string; mtimeMs: number } | undefined {
    return found.reduce(
        (best, f) => (f && (!best || f.mtimeMs > best.mtimeMs) ? f : best),
        undefined,
    );
}

let pageSizesLookupEnsured = false;

/**
 * Write output/browser/pageSizesLookup.json when it is missing or older than DistFiles/pageSizes.json.
 * Bloom's C# reads it at startup, and only the full front-end build writes it, so an output/browser
 * built before the file existed (or a run with BLOOM_E2E_VITE_PORT, which skips the bundle check)
 * would otherwise launch a Bloom that stops on a "Could not locate the required file" assertion and
 * fails as if the Edit tab were broken. Checked once per worker process.
 */
function ensurePageSizesLookupOnce(): void {
    if (pageSizesLookupEnsured) return;
    pageSizesLookupEnsured = true;
    execFileSync(
        process.execPath,
        [Path.join(repoRoot, "scripts", "ensurePageSizesLookup.mjs")],
        { stdio: "inherit" },
    );
}

let freshnessChecked = false;

/**
 * Refuse to launch a Bloom whose front-end bundle or whose Bloom.dll is older than its source.
 *
 * The launched Bloom serves its React UI from output/browser, and nothing rebuilds that bundle when
 * a .tsx file changes or a merge brings in someone else's; the same goes for Bloom.dll and the C#
 * under src/BloomExe. A run against a stale build fails in the way a real regression does, in a
 * test whose feature is simply not in the build yet, and nothing in the output says so. On
 * 2026-09-05 a whole-suite run failed one of master's own tests that way, against a bundle a day
 * older than the commit the test needed. So this compares the newest file on each side and stops
 * the run, naming the newer source file, before a single test can misreport.
 *
 * The bundle check is skipped when BLOOM_E2E_VITE_PORT is set, because then the dev server serves
 * the React controls and the editable page from the working tree (but not bookPreviewBundle.js; see
 * README.md, "Testing a front-end change"). Checked once per worker process.
 */
export function assertBuildIsNotStale(exe: string): void {
    if (freshnessChecked) return;
    freshnessChecked = true;
    const complaints: string[] = [];

    if (!getViteDevPort()) {
        const bundleDir = Path.join(repoRoot, "output", "browser");
        // Only what the build writes. A running Bloom writes into this folder too (a template
        // book's history.db, for one), and such a file would make a stale bundle look fresh.
        const bundle = newestFileUnder(bundleDir, new Set(), isBuildOutput);
        // The build reads three trees (compileMarkdownPlugin in vite.config.mts): the front end,
        // the templates' ReadMe files, and the Markdown at the top of DistFiles.
        const source = newestOf(
            newestFileUnder(
                Path.join(repoRoot, "src", "BloomBrowserUI"),
                FOLDERS_THAT_ARE_NOT_SOURCE,
                isBuiltSource,
            ),
            newestFileUnder(
                Path.join(repoRoot, "src", "content", "templates"),
                new Set(),
                (relativePath) => /(^|\/)readme[^/]*\.md$/i.test(relativePath),
            ),
            newestFileUnder(
                Path.join(repoRoot, "DistFiles"),
                new Set(),
                (relativePath) =>
                    !relativePath.includes("/") &&
                    relativePath.toLowerCase().endsWith(".md"),
            ),
        );
        if (!bundle) {
            complaints.push(
                `There is no front-end bundle in ${bundleDir}; the launched Bloom would show an empty UI.`,
            );
        } else if (source && source.mtimeMs > bundle.mtimeMs) {
            complaints.push(
                `The front-end bundle in ${bundleDir} is older than the source: ` +
                    `${source.path} was modified ${new Date(source.mtimeMs).toISOString()}, ` +
                    `the bundle ${new Date(bundle.mtimeMs).toISOString()}.`,
            );
        }
        if (complaints.length) {
            complaints.push(
                "Either start a Vite dev server and set BLOOM_E2E_VITE_PORT to its port, so the " +
                    'suite tests the working tree (see README.md, "Testing a front-end change"), ' +
                    "or have the developer rebuild the bundle: pnpm build in src/BloomBrowserUI " +
                    "empties output/browser, so it is their call and no Bloom may be running from " +
                    'this tree (AGENTS.md, "Don\'t run the full pnpm build yourself").',
            );
        }
    }

    const dll = Path.join(Path.dirname(exe), "Bloom.dll");
    const dllBuilt = fs.existsSync(dll) ? fs.statSync(dll).mtimeMs : undefined;
    const csSource = newestFileUnder(
        Path.join(repoRoot, "src", "BloomExe"),
        FOLDERS_THAT_ARE_NOT_SOURCE,
        isBuiltSource,
    );
    if (dllBuilt !== undefined && csSource && csSource.mtimeMs > dllBuilt) {
        complaints.push(
            `${dll} is older than the C# source: ${csSource.path} was modified ` +
                `${new Date(csSource.mtimeMs).toISOString()}, Bloom.dll was built ` +
                `${new Date(dllBuilt).toISOString()}. Rebuild it with ` +
                `"dotnet build src/BloomExe/BloomExe.csproj" from ${repoRoot}, not ` +
                "build/agent-dotnet.sh, after stopping any Bloom that runs from this tree, then " +
                're-run (see README.md, "Testing a front-end change").',
        );
    }

    if (complaints.length) {
        throw new Error(
            "BloomE2E refuses to test a stale build.\n  " +
                complaints.join("\n  "),
        );
    }
}

/**
 * Resolve a path to its canonical on-disk form. On Windows this is essential: os.tmpdir() returns
 * an 8.3 short path (C:\Users\JOHNTH~1\...) while Bloom reports the long form, so the two would
 * never compare equal. Falls back to Path.resolve for a path that does not exist yet.
 */
function canonicalPath(p: string): string {
    try {
        return fs.realpathSync.native(p);
    } catch {
        return Path.resolve(p);
    }
}

/** Compare two paths the way Windows does: canonicalized (see above), then case-insensitively. */
function samePath(a: string, b: string): boolean {
    return canonicalPath(a).toLowerCase() === canonicalPath(b).toLowerCase();
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The variable that overrides whether the Blooms a run launches get --dont-disturb. */
export const kDontDisturbVariable = "BLOOM_E2E_DONT_DISTURB";

let dontDisturbChoiceLogged = false;

/**
 * Whether the Bloom we launch should get --dont-disturb (point 5 at the top): yes on a developer's
 * machine, no on CI (which sets CI, as GitHub Actions does), unless BLOOM_E2E_DONT_DISTURB says
 * otherwise. "0" is how a developer reproduces a CI run exactly, windows that take the foreground
 * and all; "1" asks for the developer's default on CI. Any other value is refused rather than
 * guessed at, since guessing wrong is invisible until a focus-dependent test behaves differently.
 */
export function launchWithDontDisturb(): boolean {
    const asked = process.env[kDontDisturbVariable]?.trim();
    let choice: boolean;
    let reason: string;
    if (asked === "1") {
        choice = true;
        reason = `${kDontDisturbVariable}=1`;
    } else if (asked === "0") {
        choice = false;
        reason = `${kDontDisturbVariable}=0`;
    } else if (asked) {
        throw new Error(
            `${kDontDisturbVariable} must be 1 or 0, not "${asked}". Unset, it means 1 on a ` +
                `developer's machine and 0 on CI.`,
        );
    } else {
        choice = !process.env.CI;
        reason = process.env.CI ? "CI is set" : "not on CI";
    }
    if (!dontDisturbChoiceLogged) {
        dontDisturbChoiceLogged = true;
        console.log(
            choice
                ? `BloomE2E: launching with --dont-disturb (${reason}): Bloom's windows will not take ` +
                      `the foreground. ${kDontDisturbVariable}=0 runs as CI does.`
                : `BloomE2E: launching without --dont-disturb (${reason}): Bloom's windows take the ` +
                      `foreground as they would for a user.` +
                      (process.env.CI
                          ? ` To reproduce this run on a developer machine, set ` +
                            `${kDontDisturbVariable}=0 (and BLOOM_AUTOMATION_MONITOR=headless, as ` +
                            `CI does); see "In CI" in src/BloomE2E/README.md.`
                          : ""),
        );
    }
    return choice;
}

/**
 * How long a launch waits for Bloom to serve its collection (or reach the chooser) before failing
 * with a description of what it saw. Bloom usually gets there in seconds, but startup has taken
 * well over a minute on a machine busy with a build or scanning freshly built files. The deadline
 * also covers the wait for another suite's Bloom on the same machine to finish starting, since
 * launches on one machine take turns (fixtures/startupLock.ts). So this is generous: a slow Bloom
 * is not what these tests are about, and nothing waits this long in a healthy run, since the wait
 * stops the moment Bloom answers. The launching fixture's own timeout (bloomTest.ts) is longer,
 * so a launch that does give up reports why.
 */
export const LAUNCH_DEADLINE_MS = slowed(300000);

/**
 * How long one probe of a port's instanceInfo may take. A probe that times out is simply sent
 * again on the next pass, so this never fails a launch by itself; it only keeps one unanswered
 * request from holding up the whole wait.
 */
const PROBE_TIMEOUT_MS = slowed(30000);

/**
 * The environment the Bloom we launch runs in. One variable decides where its windows go,
 * BLOOM_AUTOMATION_MONITOR, and Bloom reads it itself (see AutomationWindowPlacement.cs):
 * "headless" puts every window off every monitor, a monitor number puts them on that monitor, and
 * anything else, the variable being unset included, leaves Bloom to place its windows as it always
 * does. So the child inherits this process's environment, with four exceptions: BloomSandbox,
 * FEEDBACK and BLOOM_E2E_REPORT_STARTUP_PROBLEM, which the function's own comments explain, and
 * BLOOM_AUTOMATION_MONITOR under Playwright's --debug.
 *
 * That last exception is Playwright's --debug (which sets PWDEBUG): stepping through a test whose window
 * nobody can see is pointless, so a debug session clears a "headless" setting, or the "0" that says
 * the same thing, and gets a window. A setting that names a monitor is left alone, because that
 * window IS visible.
 */
export function environmentForBloom(): NodeJS.ProcessEnv {
    // Every Bloom a test launches talks to the sandbox, dev.bloomlibrary.org, never to
    // bloomlibrary.org: a test signs in there with a test account and uploads for real. A Debug
    // Bloom uses the sandbox anyway; a Release Bloom, which is what CI builds, uses bloomlibrary.org
    // unless this variable says otherwise (see BookUpload.UseSandboxWithoutUserChoice).
    //
    // No Bloom a test launches sends analytics: a run is not a person using Bloom, and a test that
    // registers would report its made-up person as this machine's user. A Debug Bloom sends none
    // anyway; a Release Bloom, which is what CI builds, sends them unless FEEDBACK says otherwise
    // (see Program.IsFeedbackOn). Bloom still writes each event to its log, marked as not sent,
    // which is where a test of an event reads it (helpers/analytics.ts).
    //
    // BLOOM_E2E_REPORT_STARTUP_PROBLEM is cleared, so that a value left in the shell cannot fail
    // every worker; a launch that wants it sets it through ILaunchBloomOptions.environment.
    const env: NodeJS.ProcessEnv = {
        ...process.env,
        BloomSandbox: "true",
        FEEDBACK: "off",
        BLOOM_E2E_REPORT_STARTUP_PROBLEM: "",
    };
    const asked = process.env.BLOOM_AUTOMATION_MONITOR?.trim().toLowerCase();
    if (process.env.PWDEBUG && (asked === "headless" || asked === "0")) {
        env.BLOOM_AUTOMATION_MONITOR = "";
    }
    return env;
}

/**
 * The Vite dev server port the launched Bloom should load its React front end from, or undefined
 * to leave the choice to Bloom.
 *
 * A launched Bloom serves its UI from the built output/browser unless it is told about a dev
 * server, so an edit to a .tsx file does not reach the suite until somebody rebuilds the bundle,
 * which AGENTS.md reserves for a developer or CI. Set BLOOM_E2E_VITE_PORT=<n> and Bloom loads the
 * front end from that dev server instead, so the suite tests the working tree.
 *
 * Leaving the variable unset means the built bundle, every time. A dev build of Bloom normally
 * probes port 5173 by itself (ReactControl.TryGetActiveViteDevPort), but under --e2e it skips that
 * probe, so a developer's own dev server cannot silently change what the suite tests. See
 * AUTOMATION-DEBT.md, "Which front end the e2e suite tests depends on what else is running".
 */
function getViteDevPort(): string | undefined {
    const value = process.env.BLOOM_E2E_VITE_PORT;
    if (!value) return undefined;
    // Fail here rather than hand a bad port to Bloom. Bloom's own ValidateStartupVitePort
    // stops with a dialog no test can dismiss, so every test in the run would instead wait out
    // its launch timeout and report that Bloom never came up.
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error(
            `BLOOM_E2E_VITE_PORT must be a whole number from 1 to 65535. It is "${value}".`,
        );
    return String(port);
}

/**
 * Fail when a Bloom started without --e2e would take its front end from a dev server that this run
 * did not name: such a Bloom uses whatever answers on port 5173, which may be another project's
 * server, and its dialogs then never load (see getViteDevPort).
 */
async function failIfBloomWouldFindADevServer(): Promise<void> {
    if (getViteDevPort()) return;
    const port = 5173;
    const isOpen = await new Promise<boolean>((resolve) => {
        const socket = net.connect({ host: "localhost", port });
        const finish = (open: boolean) => {
            socket.destroy();
            resolve(open);
        };
        socket.once("connect", () => finish(true));
        socket.once("error", () => finish(false));
    });
    if (isOpen)
        throw new Error(
            `A server is listening on port ${port}, and this test's Bloom, which runs without --e2e, ` +
                "would load its front end from it. Stop that server, or, if it is this worktree's " +
                `Vite dev server, set BLOOM_E2E_VITE_PORT=${port}.`,
        );
}

/** What common/instanceInfo tells us about a running Bloom. Only the fields we use. */
interface IInstanceInfo {
    editableCollectionFolder?: string;
    processId?: number;
    cdpPort?: number;
    /** Where this Bloom keeps its user settings; absent from a Bloom built before it reported this. */
    userSettingsFolder?: string;
}

/**
 * Ask the Bloom on `port` who it is. Returns undefined when nothing is listening there or it is
 * not a Bloom. Uses "localhost" deliberately: Bloom's HTTP server validates the Host header and
 * rejects "127.0.0.1" with a 400 (the CDP endpoint is the opposite way round — see bloomTest.ts).
 */
async function readInstanceInfo(
    port: number,
    timeoutMs: number,
): Promise<IInstanceInfo | undefined> {
    try {
        // A request that reaches a Bloom still starting its server can go unanswered for good, and
        // without a timeout that one request would hold up discovery until the launch deadline; a
        // fresh request a moment later is answered at once.
        const response = await fetch(
            `http://localhost:${port}/bloom/api/common/instanceInfo`,
            { signal: AbortSignal.timeout(timeoutMs) },
        );
        if (!response.ok) return undefined;
        return (await response.json()) as IInstanceInfo;
    } catch {
        // Nothing responding on that port, or not in time.
        return undefined;
    }
}

/**
 * How long a probe made during a launch may take: PROBE_TIMEOUT_MS, but no further past the
 * launch's `deadline` than a second. The ports are probed one after another, so without this cap a
 * pass that started just before the deadline could run minutes past it, and the launch's own
 * failure message would lose the race with the launching fixture's timeout.
 */
function probeTimeoutBefore(deadline: number): number {
    return Math.max(1000, Math.min(PROBE_TIMEOUT_MS, deadline - Date.now()));
}

/**
 * Find the running Bloom whose open editable collection is `wantFolder`, or undefined if none is
 * serving it yet. Matching the folder (rather than assuming a port) is what distinguishes our
 * temp-copy instance from a Bloom the developer already has open on some other collection.
 * `deadline` is when the launch gives up (see probeTimeoutBefore).
 */
async function findBloomServingCollection(
    wantFolder: string,
    deadline: number,
): Promise<{ httpPort: number; info: IInstanceInfo } | undefined> {
    for (const httpPort of CANDIDATE_PORTS) {
        const info = await readInstanceInfo(
            httpPort,
            probeTimeoutBefore(deadline),
        );
        if (
            info?.editableCollectionFolder &&
            samePath(info.editableCollectionFolder, wantFolder)
        )
            return { httpPort, info };
    }
    return undefined;
}

/**
 * Find the Bloom that has NO collection open and keeps its user settings in `wantFolder`: the one
 * we launched into the Choose Collection dialog. The settings folder is unique to one launch (it
 * lives in that launch's temp folder), so unlike a port or an exe path it cannot match a
 * developer's own Bloom, even one from the same build sitting at its own chooser.
 * `deadline` is when the launch gives up (see probeTimeoutBefore).
 */
async function findBloomAtChooserUsingSettings(
    wantFolder: string,
    deadline: number,
): Promise<{ httpPort: number; info: IInstanceInfo } | undefined> {
    for (const httpPort of CANDIDATE_PORTS) {
        const info = await readInstanceInfo(
            httpPort,
            probeTimeoutBefore(deadline),
        );
        if (
            info &&
            !info.editableCollectionFolder &&
            info.userSettingsFolder &&
            samePath(info.userSettingsFolder, wantFolder)
        )
            return { httpPort, info };
    }
    return undefined;
}

/**
 * Find the Bloom that keeps its user settings in `wantFolder` and has a browser that answers CDP,
 * whatever collection it reports: the one we started on a .JoinBloomTC file, which serves a
 * stand-in collection in a temp folder while it shows its join dialogs. As for the chooser, the
 * settings folder is unique to one launch. A Bloom has no CDP port until its first browser opens,
 * so this waits for the first dialog. `deadline` is when the launch gives up.
 */
async function findBloomJoiningWithSettings(
    wantFolder: string,
    deadline: number,
): Promise<{ httpPort: number; info: IInstanceInfo } | undefined> {
    for (const httpPort of CANDIDATE_PORTS) {
        const info = await readInstanceInfo(
            httpPort,
            probeTimeoutBefore(deadline),
        );
        if (
            info?.cdpPort &&
            info.userSettingsFolder &&
            samePath(info.userSettingsFolder, wantFolder)
        )
            return { httpPort, info };
    }
    return undefined;
}

/**
 * Find the Bloom that keeps its user settings in `wantFolder`, has a browser that answers CDP, and
 * serves a collection directly inside `collectionParent`: the one we started on a bloom:// book
 * order for editing, once it has downloaded the book and opened the collection made for it. As for
 * the chooser, the settings folder is unique to one launch. `deadline` is when the launch gives up.
 */
async function findBloomServingCollectionInWithSettings(
    collectionParent: string,
    wantFolder: string,
    deadline: number,
): Promise<{ httpPort: number; info: IInstanceInfo } | undefined> {
    for (const httpPort of CANDIDATE_PORTS) {
        const info = await readInstanceInfo(
            httpPort,
            probeTimeoutBefore(deadline),
        );
        if (
            info?.cdpPort &&
            info.editableCollectionFolder &&
            samePath(
                Path.dirname(info.editableCollectionFolder),
                collectionParent,
            ) &&
            info.userSettingsFolder &&
            samePath(info.userSettingsFolder, wantFolder)
        )
            return { httpPort, info };
    }
    return undefined;
}

/**
 * Copy one source collection into `destination`. The screenshots/ folders are left out: they are
 * visual-regression baselines, read and written in the source tree, and copying them would only
 * slow the run down.
 */
function copyCollection(source: string, destination: string): void {
    copyFolder(source, destination, {
        filter: (from) => Path.basename(from) !== "screenshots",
    });
}

/**
 * Write a minimal .bloomCollection for a brand-new collection, and return its folder.
 *
 * Only the fields Bloom needs in order to open the collection are written; it supplies its own
 * defaults for the rest and rewrites the file on first open.
 */
export function writeNewCollection(
    parentFolder: string,
    spec: ICollectionSpec,
): string {
    const collectionDir = Path.join(parentFolder, spec.name);
    fs.mkdirSync(collectionDir, { recursive: true });
    fs.writeFileSync(
        Path.join(collectionDir, `${spec.name}.bloomCollection`),
        makeCollectionXml(spec.languages, "Factory", spec),
        "utf8",
    );
    return collectionDir;
}

/** The settings makeCollectionXml writes beyond the languages and the front/back matter pack. */
export interface ICollectionXmlExtras {
    /** See ICollectionSpec.subscriptionCode. */
    subscriptionCode?: string;
    /** See ICollectionSpec.bookshelf. */
    bookshelf?: string;
    /** See ICollectionSpec.rightToLeftLanguages. */
    rightToLeftLanguages?: string[];
    /** See ICollectionSpec.signLanguage. */
    signLanguage?: string;
    /**
     * The goal the Collection tab's progress bar measures the language's books on Bloom Library
     * against. Left out, the file says nothing and Bloom uses its default.
     */
    booksOnWebGoal?: number;
    /** See ICollectionSpec.fonts. */
    fonts?: string[];
    /** See ICollectionSpec.toolFontSizes. */
    toolFontSizes?: number[];
}

/**
 * The XML of a .bloomCollection with these languages and this front/back matter pack. Exported
 * because a test changes collection settings by rewriting this file between a stop and a start
 * (see ILaunchedBloom.restart).
 *
 * `xmatterPack` is the pack's key, the part of its folder name before "-XMatter": "Factory" (the
 * pack the Settings dialog calls Paper Saver), "Traditional", "SuperPaperSaver", "Device",
 * "SIL-PNG". The default is Factory, which is what the collections here have always had.
 *
 * `extras.subscriptionCode` is written only when given. It is the collection's subscription, and
 * so its tier: Bloom parses the tier out of the code as it opens the collection (since Bloom 6.1
 * from SubscriptionCode alone; BrandingProjectName is written for older Blooms). See
 * kEnterpriseSubscriptionCode in helpers/collectionSettings.ts. `extras.bookshelf`, also written
 * only when given, becomes a "bookshelf:" tag in DefaultBookTags, which is how Bloom keeps it.
 * `extras.rightToLeftLanguages` marks those of `languages` as written right to left.
 * `extras.signLanguage` is written only when given; "" writes the empty sign language Bloom saves
 * for a collection that has none.
 */
export function makeCollectionXml(
    languages: string[],
    xmatterPack = "Factory",
    extras: ICollectionXmlExtras = {},
): string {
    // Bloom treats Language2 as "same as Language1" when a collection names only one language,
    // which is what its own new-collection code writes.
    const [language1 = "en", language2 = languages[0] ?? "en", language3 = ""] =
        languages;
    const languageElements = [language1, language2, language3]
        .map(
            (tag, index) =>
                `  <Language${index + 1}Name>${nameForTag(tag)}</Language${index + 1}Name>\n` +
                `  <Language${index + 1}IsCustomName>false</Language${index + 1}IsCustomName>\n` +
                `  <Language${index + 1}Iso639Code>${tag}</Language${index + 1}Iso639Code>\n` +
                `  <DefaultLanguage${index + 1}FontName>${escapeXmlText(extras.fonts?.[index] ?? "Andika")}</DefaultLanguage${index + 1}FontName>` +
                (extras.rightToLeftLanguages?.includes(tag)
                    ? `\n  <IsLanguage${index + 1}Rtl>true</IsLanguage${index + 1}Rtl>`
                    : "") +
                (extras.toolFontSizes?.[index]
                    ? `\n  <Language${index + 1}BaseUIFontSizeInPoints>${extras.toolFontSizes[index]}</Language${index + 1}BaseUIFontSizeInPoints>`
                    : ""),
        )
        .join("\n");
    return (
        `<?xml version="1.0" encoding="utf-8"?>\n` +
        `<Collection version="0.2">\n` +
        languageElements +
        `\n  <XMatterPack>${xmatterPack}</XMatterPack>\n` +
        `  <BrandingProjectName>Default</BrandingProjectName>\n` +
        (extras.subscriptionCode
            ? `  <SubscriptionCode>${extras.subscriptionCode}</SubscriptionCode>\n`
            : "") +
        (extras.bookshelf
            ? `  <DefaultBookTags>bookshelf:${extras.bookshelf}</DefaultBookTags>\n`
            : "") +
        (extras.signLanguage !== undefined
            ? `  <SignLanguageName>${nameForTag(extras.signLanguage)}</SignLanguageName>\n` +
              `  <SignLanguageIsCustomName>false</SignLanguageIsCustomName>\n` +
              `  <SignLanguageIso639Code>${extras.signLanguage}</SignLanguageIso639Code>\n`
            : "") +
        (extras.booksOnWebGoal !== undefined
            ? `  <BooksOnWebGoal>${extras.booksOnWebGoal}</BooksOnWebGoal>\n`
            : "") +
        `  <AllowNewBooks>True</AllowNewBooks>\n` +
        `  <PageNumberStyle>Decimal</PageNumberStyle>\n` +
        `</Collection>\n`
    );
}

/**
 * The name Bloom should show for a language tag. Bloom knows these names itself, but the
 * collection file wants one and a wrong name would show in the UI, so keep this to the languages
 * the tests use and fall back to the tag.
 */
function nameForTag(tag: string): string {
    const names: Record<string, string> = {
        "": "",
        en: "English",
        fr: "French",
        es: "Spanish",
        de: "German",
        ar: "Arabic",
    };
    return names[tag] ?? tag;
}

/** Text escaped for an XML element's content, e.g. a font name such as "Fira Sans & Co". */
function escapeXmlText(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/** Find the .bloomCollection file in a collection folder. Throws if the folder has none. */
function findCollectionFile(collectionDir: string): string {
    const file = fs
        .readdirSync(collectionDir)
        .find((f) => f.endsWith(".bloomCollection"));
    if (!file)
        throw new Error(
            `${collectionDir} contains no .bloomCollection file, so Bloom cannot open it.`,
        );
    return Path.join(collectionDir, file);
}

/**
 * Kill a Bloom process tree. We kill both the process we spawned and the one actually serving,
 * because Bloom can relaunch itself into a new process during startup; killing only the spawned
 * pid leaves an orphan holding the temp folder open, which then refuses to delete.
 */
export function killProcessTree(pids: number[]): void {
    for (const pid of pids) {
        try {
            if (process.platform === "win32")
                // /T kills the whole tree (Bloom spawns WebView2 children); /F forces it.
                execFileSync("taskkill", ["/pid", String(pid), "/t", "/f"], {
                    stdio: "ignore",
                });
            else process.kill(pid, "SIGTERM");
        } catch {
            // Already gone; nothing to do.
        }
    }
}

/**
 * Ask Bloom to quit, the way closing its window does, and wait until it has exited. Closing the
 * main window runs Shell.OnFormClosing, so Bloom saves and shuts down exactly as for a person's
 * click on the close box. Then kill whatever is left of the tree (WebView2 children can outlive
 * Bloom briefly) and confirm the port went dark.
 */
async function quitAndWaitForExit(
    running: IRunningBloom,
    timeoutMs: number,
): Promise<void> {
    if (process.platform !== "win32")
        throw new Error("quitAndRestart is implemented only on Windows.");
    // Post WM_CLOSE to Bloom's main window, exactly what its close box does. Neither of the
    // obvious tools does that reliably for an automation Bloom: taskkill without /F sends it to
    // whichever top-level windows it finds (Bloom has several, the WebView2 hosts among them), and
    // .NET's CloseMainWindow() does not recognise the --dont-disturb window as the main one. So
    // post it ourselves to the process's visible top-level windows.
    const closed = postCloseToTopLevelWindows(running.servingPid);
    if (closed === 0)
        throw new Error(
            `Could not ask Bloom (pid ${running.servingPid}) to close: no visible top-level ` +
                `window to send it to. Its visible windows: ${visibleWindowTitles(running.servingPid)}.`,
        );
    const deadline = Date.now() + timeoutMs;
    while (isProcessAlive(running.servingPid)) {
        if (Date.now() > deadline)
            throw new Error(
                `Bloom (pid ${running.servingPid}) did not exit within ${timeoutMs}ms of being ` +
                    "asked to close. It may be showing a dialog, or the exit save may have hung. " +
                    `Its visible windows: ${visibleWindowTitles(running.servingPid)}.`,
            );
        await delay(250);
    }
    await killAndWaitForBloomToExit(running);
}

/**
 * Post WM_CLOSE to every visible top-level window of `pid` and return how many there were. In
 * --dont-disturb mode Bloom's main window has a hidden owner, so ownership cannot single it out;
 * normally it is the only visible one.
 */
function postCloseToTopLevelWindows(pid: number): number {
    const script = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class BloomE2eClose {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static int Close(int target) {
    int count = 0;
    EnumWindows((h, l) => { int p; GetWindowThreadProcessId(h, out p);
      if (p == target && IsWindowVisible(h)) { PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); count++; }
      return true; }, IntPtr.Zero);
    return count;
  }
}
"@
[BloomE2eClose]::Close(${pid})`;
    try {
        return Number(
            execFileSync(
                "powershell",
                ["-NoProfile", "-NonInteractive", "-Command", script],
                { encoding: "utf8", timeout: slowed(30000) },
            ).trim(),
        );
    } catch {
        return 0;
    }
}

/**
 * The titles of a process's visible top-level windows, for an error message: a dialog Bloom is
 * showing (and waiting on) appears here by name. Best effort; says so if it cannot tell.
 */
function visibleWindowTitles(pid: number): string {
    const script = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class BloomE2eWindows {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public static string Titles(int target) {
    var titles = new List<string>();
    EnumWindows((h, l) => { int p; GetWindowThreadProcessId(h, out p);
      if (p == target && IsWindowVisible(h)) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256); titles.Add("'" + sb + "'"); }
      return true; }, IntPtr.Zero);
    return string.Join(", ", titles);
  }
}
"@
[BloomE2eWindows]::Titles(${pid})`;
    try {
        const titles = execFileSync(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            { encoding: "utf8", timeout: slowed(30000) },
        ).trim();
        return titles || "none";
    } catch {
        return "(could not list them)";
    }
}

/** One running Bloom process: the ports it opened and every pid worth killing. */
interface IRunningBloom {
    httpPort: number;
    cdpPort: number;
    servingPid: number;
    pids: number[];
    /** See ILaunchedBloom.takeNonFatalProblems. */
    takeNonFatalProblems: () => string[];
    /**
     * For a Bloom started on a book order for reading: every piece of text in the "Download
     * complete" box that it showed, or undefined when it showed none.
     */
    downloadCompleteMessage?: string[];
}

// What Bloom writes to stderr, under --e2e, in place of showing a problem that it reports with
// NonFatalProblem (NonFatalProblem.Report), when a person would at most have seen a toast. The
// problem follows it on the same line, in the form that NonFatalProblem.E2eProblemLine gives.
const NON_FATAL_PROBLEM_MARKER = "Nonfatal problem (e2e): ";

// What Bloom writes to stderr, under --e2e, in place of a NonFatalProblem that a person on this
// build's channel would have seen as a dialog (NonFatalProblem.WouldShowDialog). The problem
// follows it on the same line, as for NON_FATAL_PROBLEM_MARKER.
const WOULD_BE_DIALOG_MARKER = "Nonfatal problem (e2e, would show a dialog): ";

// Every would-be dialog from any Bloom this worker started, kept apart from takeNonFatalProblems
// so that a test that takes its own problems and ignores them cannot swallow one, and kept across
// restarts, since a Bloom reports problems as it goes down too. A copy that Bloom relaunched itself
// is not our child, so its reports never reach this list. The fixture fails a test that leaves
// any, or the worker's setup when Bloom reports one while it starts; a test that expects one takes
// it with takeWouldBeDialogProblems.
const wouldBeDialogProblems: string[] = [];

/**
 * The messages of the problems that Bloom reported with NonFatalProblem since the last call, and
 * that a person would have seen as a dialog, which it then forgets. Under --e2e Bloom shows them
 * to nobody, so the fixture fails a test that leaves any, and the worker's setup when Bloom
 * reports one while it starts.
 */
export function takeWouldBeDialogProblems(): string[] {
    return wouldBeDialogProblems.splice(0);
}

/**
 * A copy of the would-be dialogs that no one has taken yet, which stay untaken. For a test of the
 * fixture itself, which must wait for one to arrive while leaving it for the fixture to find.
 */
export function peekWouldBeDialogProblems(): string[] {
    return [...wouldBeDialogProblems];
}

/** How a Bloom process that this worker started ended. */
export interface IBloomExit {
    code: number | null;
    signal: string | null;
    /** The last of what it wrote to stdout and stderr (MAX_BLOOM_OUTPUT characters). */
    output: string;
}

// How each Bloom process that this worker started ended, by its process id, recorded once all that
// it wrote has arrived. A copy that Bloom relaunched itself is not our child, so it is not here.
// Only the last MAX_BLOOM_EXITS are kept, since a worker starts many Blooms in a long run.
const bloomExits = new Map<number, IBloomExit>();
const MAX_BLOOM_EXITS = 10;

/**
 * How the Bloom with this process id ended: undefined while it runs, until all that it wrote has
 * arrived, and for a Bloom that this worker did not start.
 */
export function bloomExitOf(pid: number): IBloomExit | undefined {
    return bloomExits.get(pid);
}

// What Bloom writes to stderr, under --e2e, when it finds a change to the book that it held in
// memory but never wrote (EditingModel.ReportUnwrittenBookChanges), which is lost work whatever
// the test is about. The differences follow it on the same line.
const UNWRITTEN_BOOK_CHANGES_MARKER = "Unwritten book changes (e2e): ";

// Every unwritten-changes report from any Bloom this worker started (a teammate's included), kept
// apart from takeNonFatalProblems so that a test that takes its own problems cannot swallow one,
// and kept across restarts, since a Bloom that quits writes its last report as it exits. A copy
// that Bloom relaunched itself is not our child, so its reports never reach this list.
const unwrittenBookChangeReports: string[] = [];

/**
 * The reports of book changes that Bloom never wrote (EditingModel.ReportUnwrittenBookChanges)
 * since the last call, which it then forgets. The fixture fails a test that leaves any.
 */
export function takeUnwrittenBookChangeReports(): string[] {
    return unwrittenBookChangeReports.splice(0);
}

/**
 * Collect the problems that Bloom reports with NonFatalProblem from what it writes to stderr,
 * which arrives in chunks that need not end at a line's end. A problem that would have been a
 * dialog goes to wouldBeDialogProblems instead of the list that take() returns. Either way the
 * problem is kept as the text after its marker, on the marker's line: the short message that
 * Bloom would show the person, then its details and the exception that Bloom was given, if any.
 * A problem whose short message is empty and that has no details is still kept, as "".
 * `dialogProblems` is the list for the would-be dialogs when they are not the fixture's to find.
 */
function makeNonFatalProblemCollector(
    dialogProblems: string[] = wouldBeDialogProblems,
): {
    addStderr: (chunk: string) => void;
    take: () => string[];
} {
    let unread = "";
    const problems: string[] = [];
    // Each marker that Bloom writes, and the list that keeps the text after it.
    const markedLists: [string, string[]][] = [
        [UNWRITTEN_BOOK_CHANGES_MARKER, unwrittenBookChangeReports],
        [WOULD_BE_DIALOG_MARKER, dialogProblems],
        [NON_FATAL_PROBLEM_MARKER, problems],
    ];
    return {
        addStderr: (chunk) => {
            unread += chunk;
            const lastNewline = unread.lastIndexOf("\n");
            if (lastNewline < 0) return;
            for (const line of unread.substring(0, lastNewline).split("\n")) {
                for (const [marker, list] of markedLists) {
                    const at = line.indexOf(marker);
                    if (at >= 0)
                        list.push(line.substring(at + marker.length).trim());
                }
            }
            unread = unread.substring(lastNewline + 1);
        },
        take: () => problems.splice(0),
    };
}

/**
 * The error that a launch fails with when its first-run step (startBloomOn's target { firstRun })
 * failed with `error`: that error, with what Bloom said appended, so that the test's own message
 * and assertion details stay first.
 */
function firstRunFailure(error: unknown, bloomOutput: string): Error {
    const failure = error instanceof Error ? error : new Error(String(error));
    failure.message += `\n${bloomOutput}`;
    return failure;
}

/** Type guard for the pid lists below, which hold `number | undefined`. */
function isPid(pid: number | undefined): pid is number {
    return typeof pid === "number";
}

/**
 * Spawn Bloom.exe on an existing collection folder and wait until it is serving that folder.
 * Both the first launch and restart() go through here, so the two cannot drift apart.
 *
 * With target undefined, Bloom is started with no collection named, and this waits until
 * that Bloom is serving with no collection open: at the Choose Collection dialog, provided the
 * settings folder has no collection for it to reopen (see launchBloomIntoChooser).
 *
 * With target { joinFile }, Bloom is started on a Team Collection's .JoinBloomTC file, and this
 * waits until the Bloom keeping its settings in userSettingsDir is serving, whatever collection it
 * reports: before its main window, a joining Bloom serves a stand-in collection in a temp folder
 * of its own while it shows its join dialogs (see launchBloomOnJoinFile).
 *
 * With target { unloadableCollection }, a .bloomCollection file that Bloom cannot load, Bloom is
 * started on it WITHOUT --e2e, under which it would quit in place of telling the user, and this
 * waits as it does with target undefined (see IChooserLaunchOptions.startOnUnloadableCollection).
 *
 * With target { firstRun }, Bloom is started with no collection named and WITHOUT --e2e, as a person
 * starts a newly installed Bloom, and this waits as it does with target undefined. Meanwhile it
 * runs firstRun with the process id of the Bloom it started, for whatever that Bloom shows before
 * the Choose Collection dialog (see IChooserLaunchOptions.firstRun); the launch fails when firstRun
 * does.
 *
 * With target { bookOrder, collectionParent }, Bloom is started on a bloom:// book order, as
 * Bloom Library's download buttons start it, and this waits until the Bloom keeping its settings in
 * userSettingsDir is serving a collection directly inside collectionParent: the one that the
 * download made (see launchBloomOnBookOrder).
 *
 * With target { readingOrder, collectionDir }, Bloom is started on a bloom:// book order for
 * reading, as Bloom Library's "Download into Bloom" button starts it, and this closes the
 * "Download complete" box that it shows with its OK button, then waits until it serves
 * collectionDir, the collection that its settings name as the most recent one (see
 * launchBloomOnReadingOrder).
 *
 * Throws with Bloom's own captured output when the launch fails, so a broken run says WHY instead
 * of just timing out. Cleaning up the temp folder is the caller's job: this function does not
 * know whether the folder is worth keeping.
 */
async function startBloomOn(
    target:
        | string
        | undefined
        | { joinFile: string }
        | { unloadableCollection: string }
        | { firstRun: (bloomPid: number) => Promise<void> }
        | { bookOrder: string; collectionParent: string }
        | { readingOrder: string; collectionDir: string },
    userSettingsDir: string,
    logName: string,
    readyTimeoutMs: number,
    experimentalFeatures?: string[],
    fakeCamera?: boolean,
    proxy?: string,
    path?: string,
    environment?: Record<string, string>,
    tempDir?: string,
    displayScaling?: number,
    withoutE2e?: boolean,
): Promise<IRunningBloom> {
    const readingOrder =
        typeof target === "object" && "readingOrder" in target
            ? target
            : undefined;
    const collectionDir =
        typeof target === "string" ? target : readingOrder?.collectionDir;
    const joinFile =
        typeof target === "object" && "joinFile" in target
            ? target.joinFile
            : undefined;
    const unloadableCollection =
        typeof target === "object" && "unloadableCollection" in target
            ? target.unloadableCollection
            : undefined;
    const firstRun =
        typeof target === "object" && "firstRun" in target
            ? target.firstRun
            : undefined;
    const bookOrder =
        typeof target === "object" && "bookOrder" in target
            ? target
            : undefined;
    const exe = findBloomExe();
    const installed = getInstalledBloomExe() !== undefined;
    // findBloomExe takes the newest build in any configuration (or the installed Bloom), so say
    // which one this run uses: a stray Release or x64 build silently becoming the Bloom under test
    // is otherwise invisible.
    console.log(
        `BloomE2E: launching ${exe} (built ${fs.statSync(exe).mtime.toISOString()})`,
    );
    // An installed Bloom brings everything it needs, and is older than this worktree's source by
    // design.
    if (!installed) {
        assertBuildIsNotStale(exe);
        ensurePageSizesLookupOnce();
    }

    // Everything Bloom says, kept so a failed launch can report the reason.
    let bloomOutput = "";
    const recordOutput = (chunk: string) => {
        bloomOutput = (bloomOutput + chunk).slice(-MAX_BLOOM_OUTPUT);
    };
    const formatOutput = () => {
        const trimmed = bloomOutput.trim();
        return trimmed
            ? `  Bloom output (last ${MAX_BLOOM_OUTPUT} chars):\n${trimmed}`
            : `  Bloom output: (none captured)`;
    };

    // --e2e: skip the DEBUG "attach debugger now" prompt and suppress modal error dialogs.
    // --automation: let this instance run alongside a Bloom the developer already has open, and
    // let BLOOM_AUTOMATION_MONITOR say where its windows go (see environmentForBloom).
    // Whether this Bloom gets --e2e: not on an unloadable collection or a first run, where --e2e
    // would hide the notice or the license that such a test is about, nor in a restart that asks
    // to leave it out (IRelaunchChanges.withoutE2e).
    const withE2e = !(unloadableCollection || firstRun || withoutE2e);
    const args = [
        ...(collectionDir && !readingOrder
            ? [findCollectionFile(collectionDir)]
            : []),
        ...(readingOrder ? [readingOrder.readingOrder] : []),
        ...(joinFile ? [joinFile] : []),
        ...(bookOrder ? [bookOrder.bookOrder] : []),
        ...(unloadableCollection ? [unloadableCollection] : []),
        ...(withE2e ? ["--e2e"] : []),
        "--automation",
    ];
    // --dont-disturb: keep the foreground and the keyboard away from the developer (point 5).
    if (launchWithDontDisturb()) args.push("--dont-disturb");
    // --vite-port: serve the React front end from a dev server, so the suite tests the working
    // tree rather than a stale output/browser (see getViteDevPort).
    const vitePort = getViteDevPort();
    if (vitePort) args.push("--vite-port", vitePort);
    // --user-settings-folder: keep this Bloom's user settings to itself (point 4 at the top).
    args.push("--user-settings-folder", userSettingsDir);
    // --log-name: write a log of its own (point 7 at the top). Not to an installed Bloom: the
    // published alphas that the installed tests start may predate --log-name, and such a Bloom
    // takes "--log-name <name>" for files to open. It logs in %TEMP%\SIL\<its product name>, where
    // the job that runs those tests collects every log.
    if (!installed) args.push("--log-name", logName);
    // --experimental-features: turn these on for the whole run (see
    // ILaunchBloomOptions.experimentalFeatures). Bloom accepts it only beside --e2e, and refuses
    // to start otherwise, in a message box that waits for a click; so a Bloom started without
    // --e2e runs with the experimental features of its user settings.
    if (experimentalFeatures?.length && withE2e)
        args.push("--experimental-features", experimentalFeatures.join(","));
    // BLOOM_E2E_FAKE_CAMERA: a camera and microphone made up by Chromium, which Bloom reads only
    // under --e2e (ILaunchBloomOptions.fakeCamera). Always set, so a value left in the shell
    // never reaches a Bloom that did not ask for it.
    const env = environmentForBloom();
    env.BLOOM_E2E_FAKE_CAMERA = fakeCamera ? "1" : "";
    // The proxy for Bloom's own internet traffic (IRelaunchChanges.proxy).
    if (proxy) {
        env.HTTP_PROXY = proxy;
        env.HTTPS_PROXY = proxy;
        env.ALL_PROXY = proxy;
        env.NO_PROXY = "localhost,127.0.0.1,::1";
    }
    // The PATH Bloom finds the programs it runs on (IRelaunchChanges.path). Windows spells the
    // variable however the shell did, so replace every spelling of it.
    if (path) {
        for (const name of Object.keys(env))
            if (name.toUpperCase() === "PATH") delete env[name];
        env.PATH = path;
    }
    // Variables for Bloom and the programs it runs (ILaunchBloomOptions.environment,
    // IRelaunchChanges.environment). As for PATH, replace every spelling of each: Windows treats
    // them as one variable.
    for (const [name, value] of Object.entries(environment ?? {})) {
        for (const existing of Object.keys(env))
            if (existing.toUpperCase() === name.toUpperCase())
                delete env[existing];
        env[name] = value;
    }
    // Bloom's own temp folder (ILaunchBloomOptions.tempFolderName).
    if (tempDir) {
        env.TEMP = tempDir;
        env.TMP = tempDir;
    }
    // The display scaling its browser draws at (ILaunchBloomOptions.displayScaling). Always set,
    // so a value left in the shell never reaches a Bloom that did not ask for it.
    env.BLOOM_E2E_DEVICE_SCALE_FACTOR = displayScaling
        ? String(displayScaling)
        : "";
    // The launch's deadline counts the wait for the machine's startup lock too, so that the
    // launching fixture's own timeout (bloomTest.ts) still leaves room for this function to say why
    // it gave up.
    const deadline = Date.now() + readyTimeoutMs;
    // Take turns with every other suite on this machine (fixtures/startupLock.ts).
    const startupLock = await takeStartupLock({
        what: exe,
        until: deadline,
        isAlive: isProcessAlive,
        onWait: (holder) =>
            console.log(
                `BloomE2E: waiting for another e2e Bloom on this machine to finish starting ` +
                    `(${holder.what}, test process ${holder.pid}) before starting this one.`,
            ),
    });
    const bloomProcess: ChildProcess = execFile(exe, args, { env });
    let exitStatus: { code: number | null; signal: string | null } | undefined;
    bloomProcess.stdout?.on("data", (d) => recordOutput(String(d)));
    bloomProcess.stderr?.on("data", (d) => recordOutput(String(d)));
    const nonFatalProblems = makeNonFatalProblemCollector();
    bloomProcess.stderr?.on("data", (d) =>
        nonFatalProblems.addStderr(String(d)),
    );
    // 'error' fires when the exe cannot even be spawned.
    bloomProcess.on("error", (err) =>
        recordOutput(`\n[spawn error] ${err.message}\n`),
    );
    bloomProcess.on("exit", (code, signal) => {
        exitStatus = { code, signal };
    });
    // "close", not "exit": by then everything that Bloom wrote has arrived.
    bloomProcess.on("close", (code, signal) => {
        if (bloomProcess.pid === undefined) return;
        bloomExits.delete(bloomProcess.pid);
        bloomExits.set(bloomProcess.pid, {
            code,
            signal,
            output: bloomOutput,
        });
        // A Map keeps insertion order, so its first key is the oldest exit.
        if (bloomExits.size > MAX_BLOOM_EXITS)
            bloomExits.delete(bloomExits.keys().next().value!);
    });

    let found: { httpPort: number; info: IInstanceInfo } | undefined;
    // A Bloom started on a book order for reading shows its "Download complete" box before it
    // opens a window or serves anything, and waits there for OK. Close it as a person does, a few
    // seconds of looking at a time, so that a Bloom that exits or serves without it is not waited on.
    let downloadCompleteMessage: string[] | undefined;
    // Why reading or closing the box failed. The wait below throws it, so that the launch's
    // cleanup stops Bloom, which would otherwise sit at the box until the deadline.
    let downloadBoxError: unknown;
    const closingDownloadBox = (async () => {
        const pid = bloomProcess.pid;
        if (!readingOrder || pid === undefined) return;
        while (
            !downloadCompleteMessage &&
            !found &&
            !exitStatus &&
            Date.now() < deadline
        )
            downloadCompleteMessage = (
                await readAndCloseMessageBox(
                    pid,
                    "Download complete",
                    slowed(5000),
                )
            )?.texts;
    })().catch((error) => {
        downloadBoxError = error;
    });
    // What a first run shows before the Choose Collection dialog waits for the caller, whose
    // failure the wait below throws, as it does the download box's.
    let firstRunError: unknown;
    let firstRunFailed = false;
    const runningFirstRun = (async () => {
        if (!firstRun) return;
        if (bloomProcess.pid === undefined)
            throw new Error(
                "Bloom.exe could not be started, so it has no process id.",
            );
        await firstRun(bloomProcess.pid);
    })().catch((error) => {
        firstRunError = error;
        firstRunFailed = true;
    });
    // When the process we spawned exits, that is USUALLY a startup crash, but Bloom can also
    // hand off to another instance of itself (which is why the serving pid can differ from the
    // spawned pid). So an exit starts a short grace window in which discovery keeps looking
    // for a successor; only when none appears do we treat the exit as a failure.
    let spawnedExitedAt: number | undefined;
    const handOffGraceMs = 10000;
    // How to find the Bloom we started, what a failure message says we were waiting for, and what
    // it says Bloom did not do.
    let findStartedBloom: () => Promise<typeof found>;
    let wanted: string;
    let notDone: string;
    if (collectionDir) {
        findStartedBloom = () =>
            findBloomServingCollection(collectionDir, deadline);
        wanted = collectionDir;
        notDone = readingOrder
            ? "download the book and open its most recent collection"
            : "open the collection";
    } else if (joinFile) {
        findStartedBloom = () =>
            findBloomJoiningWithSettings(userSettingsDir, deadline);
        wanted = `a Bloom joining ${joinFile}, with settings in ${userSettingsDir}`;
        notDone = "start joining the Team Collection";
    } else if (bookOrder) {
        findStartedBloom = () =>
            findBloomServingCollectionInWithSettings(
                bookOrder.collectionParent,
                userSettingsDir,
                deadline,
            );
        wanted = `a Bloom serving a collection in ${bookOrder.collectionParent}, with settings in ${userSettingsDir}`;
        notDone = "download the book and open the collection made for it";
    } else {
        findStartedBloom = () =>
            findBloomAtChooserUsingSettings(userSettingsDir, deadline);
        wanted = `the Choose Collection dialog, with settings in ${userSettingsDir}`;
        notDone = "reach the Choose Collection dialog";
    }
    try {
        while (!found && Date.now() < deadline) {
            if (downloadBoxError)
                throw new Error(
                    `Could not close Bloom's "Download complete" box: ${downloadBoxError}\n` +
                        formatOutput(),
                );
            if (firstRunFailed)
                throw firstRunFailure(firstRunError, formatOutput());
            found = await findStartedBloom();
            if (found) break;
            if (exitStatus) {
                spawnedExitedAt ??= Date.now();
                if (Date.now() - spawnedExitedAt > handOffGraceMs)
                    throw new Error(
                        `Bloom exited before serving the collection, and no successor ` +
                            `instance appeared within ${handOffGraceMs / 1000}s ` +
                            `(code ${exitStatus.code}, signal ${exitStatus.signal}).\n` +
                            `  exe: ${exe}\n  wanted: ${wanted}\n` +
                            formatOutput(),
                    );
            }
            await delay(1000);
        }

        if (!found) {
            // Report which instances we could see, so a mismatch is diagnosable rather than
            // opaque. Quick probes, all at once: the deadline has passed, this is only for the
            // message, and another suite may be waiting for the lock meanwhile.
            const seen = (
                await Promise.all(
                    CANDIDATE_PORTS.map(async (port) => {
                        const info = await readInstanceInfo(port, slowed(2000));
                        return info?.editableCollectionFolder
                            ? `${port} -> ${info.editableCollectionFolder}`
                            : undefined;
                    }),
                )
            ).filter((line) => line !== undefined);
            throw new Error(
                `Bloom did not ${notDone} within ${readyTimeoutMs / 1000}s` +
                    (startupLock.waitedFor
                        ? `, ${Math.round(startupLock.waitedMs / 1000)}s of which went to ` +
                          `waiting for another e2e Bloom on this machine to finish starting ` +
                          `(${startupLock.waitedFor.what})`
                        : "") +
                    `.\n` +
                    `  exe: ${exe}\n  wanted: ${wanted}\n` +
                    `  still running: ${exitStatus ? "no (already exited)" : "yes"}\n` +
                    `  Bloom instances seen: ${seen.length ? seen.join("; ") : "none"}\n` +
                    formatOutput(),
            );
        }
        // A first run's caller is done with what came before the dialog by now, or fails here.
        await runningFirstRun;
        if (firstRunFailed)
            throw firstRunFailure(firstRunError, formatOutput());
    } catch (error) {
        // Kill the Bloom we started before letting go of the lock, so that another suite's start
        // never overlaps the end of this failed one. killProcessTree waits for the kill. A Bloom
        // that has exited is left alone: Windows may already have given its process id to an
        // unrelated process.
        if (!exitStatus) killProcessTree([bloomProcess.pid].filter(isPid));
        throw error;
    } finally {
        startupLock.release();
    }

    if (!found.info.cdpPort) {
        killProcessTree([bloomProcess.pid, found.info.processId].filter(isPid));
        throw new Error(
            `Bloom is serving ${wanted} on port ${found.httpPort} but reported no CDP port, ` +
                `so tests cannot attach to its WebView2. Check that remote debugging is enabled in this build.`,
        );
    }

    // A Bloom that is not keeping its settings where we said would share them with the developer's
    // own Bloom, which is the very thing the folder prevents; a Bloom.exe built before the argument
    // existed reports no folder at all. Either way, no test can be trusted, so stop here.
    if (
        !found.info.userSettingsFolder ||
        !samePath(found.info.userSettingsFolder, userSettingsDir)
    ) {
        killProcessTree([bloomProcess.pid, found.info.processId].filter(isPid));
        throw new Error(
            `Bloom was asked to keep its user settings in ${userSettingsDir} but reports ` +
                `${found.info.userSettingsFolder ?? "no user settings folder"}. ` +
                `Is ${exe} built from current sources?`,
        );
    }

    await closingDownloadBox;
    return {
        httpPort: found.httpPort,
        cdpPort: found.info.cdpPort,
        servingPid: found.info.processId ?? bloomProcess.pid!,
        pids: [bloomProcess.pid, found.info.processId].filter(isPid),
        takeNonFatalProblems: nonFatalProblems.take,
        downloadCompleteMessage,
    };
}

/**
 * Wait for a Bloom that relaunched itself (see ILaunchedBloom.followRelaunch) to serve
 * `collectionDir`, keeping its settings in `userSettingsDir`, and return it. Throws, naming the
 * instances it could see, when none does within `readyTimeoutMs`.
 */
async function waitForRelaunchedBloom(
    collectionDir: string,
    userSettingsDir: string,
    readyTimeoutMs: number,
): Promise<IRunningBloom> {
    const deadline = Date.now() + readyTimeoutMs;
    while (Date.now() < deadline) {
        const found = await findBloomServingCollection(collectionDir, deadline);
        if (found?.info.processId && found.info.cdpPort) {
            // The relaunched copy must have been given our launch options again; one that was not
            // would be sharing the developer's own user settings.
            if (
                !found.info.userSettingsFolder ||
                !samePath(found.info.userSettingsFolder, userSettingsDir)
            ) {
                killProcessTree([found.info.processId]);
                throw new Error(
                    `The relaunched Bloom serving ${collectionDir} keeps its user settings in ` +
                        `${found.info.userSettingsFolder ?? "no folder it reports"}, not ` +
                        `${userSettingsDir}: it was started without the e2e launch options.`,
                );
            }
            return {
                httpPort: found.httpPort,
                cdpPort: found.info.cdpPort,
                servingPid: found.info.processId,
                pids: [found.info.processId],
                // A copy that Bloom started itself is not our child, so its stderr is not ours.
                takeNonFatalProblems: () => {
                    throw new Error(
                        "A Bloom that relaunched itself writes its problems where no test can " +
                            "read them, so this cannot say which problems it reported.",
                    );
                },
            };
        }
        await delay(1000);
    }
    // A copy that came up on something else (another folder, the chooser) is still ours if it
    // keeps its settings in our folder. Nothing else tracks it, so kill it here, or it would
    // outlive the test and hold the temp folder open.
    const seen: string[] = [];
    // Quick probes: the deadline has passed.
    for (const port of CANDIDATE_PORTS) {
        const info = await readInstanceInfo(port, slowed(2000));
        if (!info) continue;
        seen.push(
            `${port} -> ${info.editableCollectionFolder ?? "no collection"}`,
        );
        if (
            info.processId &&
            info.userSettingsFolder &&
            samePath(info.userSettingsFolder, userSettingsDir)
        )
            killProcessTree([info.processId]);
    }
    throw new Error(
        `No Bloom started serving ${collectionDir} within ${readyTimeoutMs / 1000}s after it ` +
            `relaunched itself.\n  Bloom instances seen: ${seen.length ? seen.join("; ") : "none"}`,
    );
}

/** Whether a process with this pid is still running (it may be exiting). */
function isProcessAlive(pid: number): boolean {
    try {
        // Signal 0 sends nothing; it only checks that the process exists.
        process.kill(pid, 0);
        return true;
    } catch (error) {
        // EPERM means it exists but is not ours to signal.
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

/** The Bloom that describeBloomProcess describes: every launched Bloom has these. */
export type IBloomProcessRef = Pick<
    ILaunchedBloom,
    "bloomPid" | "httpPort" | "cdpPort"
>;

/**
 * What a launched Bloom was doing when a wait on it gave up, for that wait's error message: whether
 * its process is alive, busy, responding and showing a window or dialog, whether its WebView2
 * processes exist, whether its HTTP server answers, and which targets its CDP endpoint lists. A
 * Bloom that is still starting is alive and using processor time, and its WebView2 has targets
 * that are not yet the shell; a Bloom that never got there has exited, sits idle, or has no
 * WebView2 at all. Each part is best effort and says so when it cannot tell.
 */
export async function describeBloomProcess(
    bloom: IBloomProcessRef,
): Promise<string> {
    const [processState, http, cdp] = await Promise.all([
        describeProcessState(bloom.bloomPid),
        describeHttpServer(bloom.httpPort),
        describeCdpTargets(bloom.cdpPort),
    ]);
    const windows = processState.alive
        ? `\n  Its visible windows: ${visibleWindowTitles(bloom.bloomPid)}.`
        : "";
    return (
        `Bloom's process (pid ${bloom.bloomPid}): ${processState.text}${windows}\n` +
        `  Its HTTP server on port ${bloom.httpPort}: ${http}\n` +
        `  Its CDP endpoint on 127.0.0.1:${bloom.cdpPort} lists: ${cdp}`
    );
}

// How long describeBloomProcess watches the process's processor time, to tell busy from idle.
const PROCESS_SAMPLE_MS = 2000;

/**
 * Part of describeBloomProcess: the process's own state, from Windows. `alive` is false only when
 * Windows says that the process has exited, not when its state could not be read.
 */
async function describeProcessState(
    pid: number,
): Promise<{ alive: boolean; text: string }> {
    // Get-Process's Responding is false when the window's thread has not pumped messages for five
    // seconds, which is what Windows shows as "Not Responding". The WebView2 browser process is a
    // child of the process that hosts it, so the children say whether WebView2 started at all.
    // The comma keeps the list an array when it comes out of the try: without it, PowerShell
    // unrolls an empty list to $null, which would read as a list that could not be read.
    const script = `
$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue
if (-not $p) { '{"alive":false}'; exit }
$children = try { ,@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" -ErrorAction Stop | ForEach-Object { $_.Name }) } catch { $null }
$before = $p.TotalProcessorTime.TotalSeconds
Start-Sleep -Milliseconds ${PROCESS_SAMPLE_MS}
$p.Refresh()
if ($p.HasExited) { '{"alive":false}'; exit }
[pscustomobject]@{
  alive = $true
  responding = $p.Responding
  cpuUsedSeconds = $p.TotalProcessorTime.TotalSeconds - $before
  workingSetMb = [math]::Round($p.WorkingSet64 / 1MB)
  startedSecondsAgo = [math]::Round(((Get-Date) - $p.StartTime).TotalSeconds)
  children = $children
} | ConvertTo-Json -Compress`;
    try {
        const state = JSON.parse(
            await runPowerShell(script, {}, slowed(30000)),
        ) as
            | { alive: false }
            | {
                  alive: true;
                  responding: boolean;
                  cpuUsedSeconds: number;
                  workingSetMb: number;
                  startedSecondsAgo: number;
                  // null when Windows could not list them, which is not the same as none
                  children: string[] | null;
              };
        if (!state.alive) return { alive: false, text: "it has exited." };
        const webView2 = state.children
            ? `${state.children.filter((name) => /^msedgewebview2\.exe$/i.test(name)).length} ` +
              `WebView2 child process(es) (children: ${state.children.join(", ") || "none"})`
            : "its child processes could not be listed";
        return {
            alive: true,
            text:
                `alive, started ${state.startedSecondsAgo}s ago, ` +
                `${state.responding ? "responding" : "NOT responding"}, ` +
                `used ${state.cpuUsedSeconds.toFixed(2)}s of processor time in the last ` +
                `${PROCESS_SAMPLE_MS / 1000}s, working set ${state.workingSetMb} MB, ` +
                `${webView2}.`,
        };
    } catch (error) {
        // Not known to have exited, so the caller still lists its windows.
        return {
            alive: true,
            text: `(could not read its state: ${(error as Error).message.replace(/\s+/g, " ").trim()})`,
        };
    }
}

/** Part of describeBloomProcess: whether Bloom's HTTP server answers, and as which process. */
async function describeHttpServer(httpPort: number): Promise<string> {
    const info = await readInstanceInfo(httpPort, slowed(5000));
    if (!info) return "did not answer common/instanceInfo within 5s.";
    return (
        `answered common/instanceInfo as pid ${info.processId ?? "(not reported)"}, ` +
        `collection ${info.editableCollectionFolder ?? "none"}.`
    );
}

/**
 * Part of describeBloomProcess: every target that the CDP endpoint itself lists, of every type.
 * Playwright's connection shows only the pages it attached to, so a target listed here and missing
 * from the "Targets seen" of a wait is one that the connection never learned about.
 */
async function describeCdpTargets(cdpPort: number): Promise<string> {
    try {
        const response = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, {
            signal: AbortSignal.timeout(slowed(5000)),
        });
        if (!response.ok) return `(it answered ${response.status}).`;
        const targets = (await response.json()) as {
            type: string;
            url: string;
        }[];
        return targets.length
            ? targets.map((target) => `${target.type} ${target.url}`).join(", ")
            : "no targets.";
    } catch (error) {
        return `(it did not answer: ${(error as Error).message}).`;
    }
}

/**
 * Kill a running Bloom and wait until its HTTP port really goes dark and its processes have
 * exited. Shared by stop() and restart(): a survivor holds file handles on the collection, which
 * breaks both the delete and the rewrite-then-relaunch.
 */
async function killAndWaitForBloomToExit(
    running: IRunningBloom,
): Promise<void> {
    killProcessTree(running.pids);
    // Confirm rather than assume: taskkill has been seen to under-kill.
    const deadline = Date.now() + slowed(15000);
    // "Dark" means OUR Bloom no longer answers there. Another run's Bloom, started side by side with
    // this one, can take the port the moment ours lets it go, and that is no survivor of ours. A
    // Bloom that does not report its process id is taken to be ours.
    let portIsDark = false;
    while (!portIsDark && Date.now() < deadline) {
        const answering = await readInstanceInfo(
            running.httpPort,
            probeTimeoutBefore(deadline),
        );
        portIsDark =
            !answering ||
            (answering.processId !== undefined &&
                answering.processId !== running.servingPid);
        if (!portIsDark) await delay(500);
    }
    if (!portIsDark)
        throw new Error(
            `A Bloom is still answering on port ${running.httpPort} after teardown. ` +
                `Kill pid ${running.servingPid} by hand before re-running.`,
        );
    // taskkill returns before the process is gone, and the port goes dark before a dying Bloom
    // has closed its other handles. Windows closes them all before a process counts as exited,
    // so after this the temp folder can be deleted. Only the serving pid: a spawned Bloom that
    // handed off to a new copy of itself exited long ago, and Windows may have reused its pid.
    // Check at least once, even if the port probe used up the deadline.
    while (isProcessAlive(running.servingPid)) {
        if (Date.now() >= deadline)
            throw new Error(
                `Bloom (pid ${running.servingPid}) had not exited 15s after it was killed.`,
            );
        await delay(100);
    }
}

/**
 * Launch a dedicated Bloom.exe on a collection in a temp folder — one created for this test, or a
 * copy of a prepared fixture — and wait until it is serving it. The returned object carries the
 * discovered ports, a restart(), and a stop() that tears everything down.
 */
/**
 * Delete a run's temp folder, and never in place of the error that made us give up on the launch.
 *
 * A Bloom that failed part way through starting can still hold its collection file open, so
 * removing the folder throws EBUSY. That used to be the only error the run reported, which said
 * nothing about why Bloom had not started. The folder is left behind instead; a later run clears
 * it. Synchronous, because the process's exit handler calls it, so it tries only once.
 */
function removeTempRoot(tempRoot: string): void {
    try {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch (error) {
        process.stderr.write(
            `[e2e] could not delete ${tempRoot}: ${(error as Error).message}
`,
        );
    }
}

/** The logs of one launch's Blooms (point 7 at the top). */
interface ILaunchLogs {
    /** The --log-name every Bloom of the launch is given. */
    name: string;
    /** The log files of the launch's Blooms so far, oldest first. */
    paths: () => string[];
    /**
     * Delete them, except on CI, where the nightly uploads every log in %TEMP%\SIL\Bloom after
     * the run (its "Upload Bloom logs" step). Logs in a temp folder of the test's own
     * (ILaunchBloomOptions.tempFolderName) go with that folder, on CI too. Never throws, as for
     * removeTempRoot.
     */
    removeUnlessOnCi: () => void;
}

/**
 * The logs of the launch whose temp folder is `tempRoot`. Each Bloom given `--log-name <name>`
 * writes `<name>-<its process id>_Log.txt` in the SIL\Bloom folder of its temp folder (`tempDir`,
 * or the machine's when it has none of its own). The name is the temp folder's own name, which
 * mkdtemp made unique and which holds only the letters, digits and hyphens that Bloom accepts in
 * a log name.
 */
function launchLogs(
    tempRoot: string,
    tempDir: string | undefined,
): ILaunchLogs {
    const name = Path.basename(tempRoot);
    const folder = Path.join(tempDir ?? os.tmpdir(), "SIL", "Bloom");
    const fileOfThisLaunch = new RegExp(`^${name}-\\d+_Log\\.txt$`);
    const paths = () => {
        if (!fs.existsSync(folder)) return [];
        return fs
            .readdirSync(folder)
            .filter((file) => fileOfThisLaunch.test(file))
            .map((file) => {
                const path = Path.join(folder, file);
                return { path, born: fs.statSync(path).birthtimeMs };
            })
            .sort((a, b) => a.born - b.born)
            .map((log) => log.path);
    };
    return {
        name,
        paths,
        removeUnlessOnCi: () => {
            if (process.env.CI) return;
            for (const path of paths()) {
                try {
                    fs.rmSync(path, { force: true });
                } catch (error) {
                    process.stderr.write(
                        `[e2e] could not delete ${path}: ${(error as Error).message}
`,
                    );
                }
            }
        },
    };
}

// How long a teardown keeps trying to delete a temp folder that a process other than Bloom
// still holds after Bloom has exited. Such holds seen on CI ended within 2 seconds (BL-17100).
const HELD_TEMP_FOLDER_WAIT_MS = slowed(15000);

export async function launchBloom(
    options: ILaunchBloomOptions,
): Promise<ILaunchedBloom> {
    if (!options.collectionName === !options.collectionSpec)
        throw new Error(
            "launchBloom needs exactly one of collectionName (a prepared fixture) and " +
                "collectionSpec (a collection created for this test).",
        );

    // Canonicalize immediately: os.tmpdir() is an 8.3 short path on Windows but Bloom reports the
    // long form, and discovery compares the two.
    const tempRoot = canonicalPath(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-")),
    );

    let collectionDir: string;
    // Empty, so this Bloom starts from default settings (point 4 at the top). Deleted with tempRoot.
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    // Deleted with tempRoot.
    const tempDir = options.tempFolderName
        ? Path.join(tempRoot, options.tempFolderName)
        : undefined;
    const logs = launchLogs(tempRoot, tempDir);
    try {
        collectionDir = options.collectionSpec
            ? writeNewCollection(tempRoot, options.collectionSpec)
            : copyPreparedCollection(tempRoot, options.collectionName!);
        options.prepareCollection?.(collectionDir);
        fs.mkdirSync(userSettingsDir);
        if (tempDir) fs.mkdirSync(tempDir);
    } catch (error) {
        removeTempRoot(tempRoot);
        throw error;
    }

    const readyTimeoutMs = options.readyTimeoutMs ?? LAUNCH_DEADLINE_MS;

    // The experimental features the Bloom running now was given. A restart may replace them
    // (ILaunchedBloom.restart), so this is a variable rather than a read of the options.
    let experimentalFeatures = options.experimentalFeatures;
    // Likewise the proxy for Bloom's own internet traffic and the PATH Bloom runs with, which only
    // a restart sets, and the extra environment variables, which a restart may replace.
    let proxy: string | undefined;
    let path: string | undefined;
    let environment = options.environment;
    // Whether the Bloom running now was started without --e2e (IRelaunchChanges.withoutE2e).
    let withoutE2e = false;

    // The Bloom running right now. restart() replaces it, so everything that kills or reports on
    // Bloom reads this variable rather than capturing the first launch.
    let running: IRunningBloom | undefined;

    // Tear down even if the run is aborted before the fixture's teardown runs. Armed once, and it
    // reads `running`, so it still names the right pids after a restart.
    const cleanUpOnExit = () => {
        if (running) killProcessTree(running.pids);
        logs.removeUnlessOnCi();
        removeTempRoot(tempRoot);
    };
    process.once("exit", cleanUpOnExit);

    try {
        running = await startBloomOn(
            collectionDir,
            userSettingsDir,
            logs.name,
            readyTimeoutMs,
            experimentalFeatures,
            options.fakeCamera,
            undefined,
            undefined,
            environment,
            tempDir,
            options.displayScaling,
        );
    } catch (error) {
        process.removeListener("exit", cleanUpOnExit);
        logs.removeUnlessOnCi();
        removeTempRoot(tempRoot);
        throw error;
    }

    const launched: ILaunchedBloom = {
        httpPort: running.httpPort,
        cdpPort: running.cdpPort,
        bloomPid: running.servingPid,
        collectionDir,
        userSettingsDir,
        tempDir,
        logPaths: logs.paths,

        takeNonFatalProblems: () => running!.takeNonFatalProblems(),

        restart: async (betweenStopAndStart, changes) => {
            await killAndWaitForBloomToExit(running!);
            // Bloom releases its file handles slightly after it dies, and the caller is usually
            // about to rewrite one of the files it had open.
            await delay(1000);
            if (betweenStopAndStart) await betweenStopAndStart();
            if (changes?.experimentalFeatures)
                experimentalFeatures = changes.experimentalFeatures;
            if (changes?.proxy !== undefined) proxy = changes.proxy;
            if (changes?.path !== undefined) path = changes.path;
            if (changes?.environment !== undefined)
                environment = changes.environment;
            if (changes?.withoutE2e !== undefined)
                withoutE2e = changes.withoutE2e;
            if (withoutE2e) await failIfBloomWouldFindADevServer();
            running = await startBloomOn(
                collectionDir,
                userSettingsDir,
                logs.name,
                readyTimeoutMs,
                experimentalFeatures,
                options.fakeCamera,
                proxy,
                path,
                environment,
                tempDir,
                options.displayScaling,
                withoutE2e,
            );
            launched.httpPort = running.httpPort;
            launched.cdpPort = running.cdpPort;
            launched.bloomPid = running.servingPid;
        },

        followRelaunch: async (newCollectionDir) => {
            running = await waitForRelaunchedBloom(
                newCollectionDir,
                userSettingsDir,
                readyTimeoutMs,
            );
            collectionDir = newCollectionDir;
            launched.collectionDir = newCollectionDir;
            launched.httpPort = running.httpPort;
            launched.cdpPort = running.cdpPort;
            launched.bloomPid = running.servingPid;
        },

        quitAndRestart: async (timeoutMs = slowed(60000)) => {
            await quitAndWaitForExit(running!, timeoutMs);
            // As for restart(): Bloom releases its file handles slightly after it exits.
            await delay(1000);
            running = await startBloomOn(
                collectionDir,
                userSettingsDir,
                logs.name,
                readyTimeoutMs,
                experimentalFeatures,
                options.fakeCamera,
                proxy,
                path,
                environment,
                tempDir,
                options.displayScaling,
                withoutE2e,
            );
            launched.httpPort = running.httpPort;
            launched.cdpPort = running.cdpPort;
            launched.bloomPid = running.servingPid;
        },

        stop: async () => {
            // Waits for Bloom's processes to exit: Node 24's rmSync throws EPERM at once on a
            // file a dying Bloom still holds, whatever maxRetries says.
            await killAndWaitForBloomToExit(running!);
            logs.removeUnlessOnCi();
            await deleteFolderOnceLetGo(tempRoot, HELD_TEMP_FOLDER_WAIT_MS);
            // Only after a fully successful teardown: if anything above threw, the exit handler
            // stays armed and still kills the survivor and deletes the temp folder at process exit.
            process.removeListener("exit", cleanUpOnExit);
        },
    };
    return launched;
}

/** A Bloom launched with no collection, showing the Choose Collection dialog. */
export interface ILaunchedChooserBloom {
    /** The HTTP port Bloom's server opened on. */
    httpPort: number;
    /** The port the WebView2 hosting the chooser dialog answers CDP on. */
    cdpPort: number;
    /** The process id of the Bloom that is showing the chooser. */
    bloomPid: number;
    /**
     * The .bloomCollection file of a collection created for this test, which the test can tell
     * the chooser to open (POST workspace/openCollection with this path as the body).
     */
    collectionToOpen: string;
    /**
     * The folder this Bloom keeps its user settings in, as for ILaunchedBloom. It starts empty,
     * which is what sends Bloom to the chooser: there is no most-recently-used collection to reopen.
     */
    userSettingsDir: string;
    /**
     * This Bloom's own temp folder (its TEMP and TMP), when IChooserLaunchOptions.privateTempFolder
     * asked for one; otherwise undefined, and Bloom uses the test runner's. stop() deletes it.
     */
    tempDir: string | undefined;
    /** The log files of this Bloom, as for ILaunchedBloom. */
    logPaths: () => string[];
    /** Kill the process tree, wait for the port to go dark, and delete the temp folder. */
    stop: () => Promise<void>;
}

/** Options for launchBloomIntoChooser. */
export interface IChooserLaunchOptions {
    /**
     * Start Bloom on this .bloomCollection file, which it cannot load, so that it tells the user
     * and then shows the Choose Collection dialog. The notice is a plain WinForms window that
     * waits for a person, so read and close it (helpers/winformsProblemBox.ts) while the launch
     * is under way.
     *
     * Under --e2e Bloom writes such a failure to stderr and quits, so this Bloom runs without it:
     * it has no e2e/ endpoints, and its dialogs take the foreground. Use it only where
     * launchWithDontDisturb() is false.
     */
    startOnUnloadableCollection?: string;
    /**
     * Start Bloom as a person starts a newly installed one: with no collection, with user settings
     * in which nobody has accepted the license yet, and without --e2e, which would accept it for
     * them. Such a Bloom shows its license dialog, a WinForms window, before anything else, and
     * goes on to the Choose Collection dialog only once someone accepts it. This function is called,
     * with the process id of the Bloom started, while the launch waits for that dialog: it reads the
     * license dialog and presses its Accept button (helpers/licenseDialog.ts). The launch fails when
     * it does.
     *
     * Like startOnUnloadableCollection, this Bloom has no e2e/ endpoints, and its dialogs take the
     * foreground, so use it only where launchWithDontDisturb() is false.
     */
    firstRun?: (bloomPid: number) => Promise<void>;
    /**
     * The person this Bloom is registered to, written into the Registration.json of its new
     * user-settings folder before it starts, as ILaunchJoinOptions.registeredAs does. Without it,
     * nobody is registered.
     */
    registeredAs?: ITestUser;
    /**
     * The web proxy that this Bloom sends its own internet traffic through, as for
     * IRelaunchChanges.proxy. A test that must keep Bloom offline points it at a proxy that it runs
     * itself and that refuses everything (helpers/refusingProxy.ts).
     */
    proxy?: string;
    /**
     * Give this Bloom a temp folder of its own (ILaunchedChooserBloom.tempDir), so that a test can
     * find what Bloom leaves there, such as the zip of a problem report that it could not send.
     */
    privateTempFolder?: boolean;
}

/**
 * Write a Registration.json in `userSettingsDir` that registers `user` with Bloom. The fields are
 * the ones that Bloom's Registration.cs reads. A LaunchCount above -1 and every field filled in keep
 * Bloom from asking again, or from looking for an older registration.
 */
function writeRegistration(userSettingsDir: string, user: ITestUser): void {
    fs.writeFileSync(
        registrationFileOf(userSettingsDir),
        JSON.stringify({
            Email: user.email,
            FirstName: user.firstName,
            Surname: user.surname,
            Organization: "SIL",
            HowUsing: "Testing",
            LaunchCount: 1,
        }),
    );
}

/**
 * Launch Bloom with NO collection, so it opens the Choose Collection dialog — the only way to
 * exercise that dialog's controls, since Bloom otherwise reopens the most recent collection.
 * Like every Bloom launched here it gets an empty user-settings folder of its own (point 4 at the
 * top), so its most-recently-used list is empty and it has nothing to reopen; and whatever the
 * test changes there, such as the UI language, dies with the temp folder.
 *
 * The returned collectionToOpen names a collection created in the temp folder for this test, so
 * the test can leave the chooser by POSTing workspace/openCollection (the same call a click on
 * a collection card makes) without any native file dialog.
 */
export async function launchBloomIntoChooser(
    spec: ICollectionSpec,
    options: IChooserLaunchOptions = {},
): Promise<ILaunchedChooserBloom> {
    const tempRoot = canonicalPath(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-chooser-")),
    );
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    const tempDir = options.privateTempFolder
        ? Path.join(tempRoot, "temp")
        : undefined;
    const logs = launchLogs(tempRoot, tempDir);
    let collectionToOpen: string;
    try {
        collectionToOpen = findCollectionFile(
            writeNewCollection(tempRoot, spec),
        );
        fs.mkdirSync(userSettingsDir);
        if (tempDir) fs.mkdirSync(tempDir);
        // Without --e2e, a Bloom with new settings stops first at its license dialog.
        if (options.startOnUnloadableCollection)
            writeSettingsWithLicenseAccepted(userSettingsDir);
        if (options.registeredAs)
            writeRegistration(userSettingsDir, options.registeredAs);
    } catch (error) {
        fs.rmSync(tempRoot, { recursive: true, force: true });
        throw error;
    }

    let running: IRunningBloom | undefined;
    // Tear down even if the run is aborted before the fixture's teardown runs.
    const cleanUpOnExit = () => {
        if (running) killProcessTree(running.pids);
        logs.removeUnlessOnCi();
        fs.rmSync(tempRoot, { recursive: true, force: true });
    };
    process.once("exit", cleanUpOnExit);

    let target: Parameters<typeof startBloomOn>[0];
    if (options.startOnUnloadableCollection)
        target = { unloadableCollection: options.startOnUnloadableCollection };
    else if (options.firstRun) target = { firstRun: options.firstRun };
    try {
        if (options.startOnUnloadableCollection || options.firstRun)
            await failIfBloomWouldFindADevServer();
        running = await startBloomOn(
            target,
            userSettingsDir,
            logs.name,
            LAUNCH_DEADLINE_MS,
            undefined,
            undefined,
            options.proxy,
            undefined,
            undefined,
            tempDir,
        );
    } catch (error) {
        process.removeListener("exit", cleanUpOnExit);
        logs.removeUnlessOnCi();
        fs.rmSync(tempRoot, { recursive: true, force: true });
        throw error;
    }

    return {
        httpPort: running.httpPort,
        cdpPort: running.cdpPort,
        bloomPid: running.servingPid,
        collectionToOpen,
        userSettingsDir,
        tempDir,
        logPaths: logs.paths,
        stop: async () => {
            await killAndWaitForBloomToExit(running!);
            logs.removeUnlessOnCi();
            await deleteFolderOnceLetGo(tempRoot, HELD_TEMP_FOLDER_WAIT_MS);
            // Only after a fully successful teardown, as in launchBloom's stop().
            process.removeListener("exit", cleanUpOnExit);
        },
    };
}

/**
 * Write a user.config in `userSettingsDir` that says only that the user accepted the license. Bloom
 * crashes at startup, when it saves its settings, on a file without the configSections part.
 */
function writeSettingsWithLicenseAccepted(userSettingsDir: string): void {
    fs.writeFileSync(
        Path.join(userSettingsDir, "user.config"),
        `<?xml version="1.0" encoding="utf-8"?>
<configuration>
    <configSections>
        <sectionGroup name="userSettings" type="System.Configuration.UserSettingsGroup, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089">
            <section name="Bloom.Properties.Settings" type="System.Configuration.ClientSettingsSection, System, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089" />
        </sectionGroup>
    </configSections>
    <userSettings>
        <Bloom.Properties.Settings>
            <setting name="LicenseAccepted" serializeAs="String">
                <value>True</value>
            </setting>
        </Bloom.Properties.Settings>
    </userSettings>
</configuration>
`,
        "utf8",
    );
}

export interface ILaunchedJoiningBloom {
    /** The HTTP port that Bloom serves on now. followToCollection() updates it. */
    httpPort: number;
    /** The port that Bloom's browser answers CDP on now. followToCollection() updates it. */
    cdpPort: number;
    /** The process id of the Bloom that is joining. */
    bloomPid: number;
    /** The folder this Bloom keeps its user settings in, as for ILaunchedBloom. */
    userSettingsDir: string;
    /**
     * The log files of this Bloom so far, oldest first, in a temp folder of its own
     * (ILaunchedBloom.logPaths).
     */
    logPaths: () => string[];
    /**
     * Wait until this Bloom, once its join dialogs are done, is serving `collectionDir` (the
     * collection that joining made or opened, in Documents\Bloom), and return its ports then.
     */
    followToCollection: (
        collectionDir: string,
    ) => Promise<{ httpPort: number; cdpPort: number }>;
    /** See ILaunchedBloom.takeNonFatalProblems. */
    takeNonFatalProblems: () => string[];
    /** Kill the process tree, wait for the port to go dark, and delete the temp folder. */
    stop: () => Promise<void>;
}

/** Options for launchBloomOnJoinFile. */
export interface ILaunchJoinOptions {
    /** Experimental features to turn on, as for ILaunchBloomOptions.experimentalFeatures. */
    experimentalFeatures?: string[];
    /**
     * Start Bloom as if a person had Bloom open: its single-instance token, a file named
     * bloom.locktoken in its temp folder (libpalaso's UniqueToken and SimpleFileLock), names a
     * running process, this test's own. Joining then says "Please close Bloom before joining a Team
     * Collection" and goes no further.
     */
    asIfAnotherBloomRuns?: boolean;
    /**
     * The person this Bloom is registered to, written into the Registration.json of its new
     * user-settings folder before it starts. Without it, nobody is registered, and joining shows
     * the registration dialog first.
     */
    registeredAs?: ITestUser;
}

/**
 * Make the single-instance token in Bloom's temp folder `tempDir` name a running process, as when a
 * person has Bloom open: the token is a file named bloom.locktoken there (libpalaso's UniqueToken
 * and SimpleFileLock). The process is `holder`, or else this test's own.
 */
function writeTakenSingleInstanceToken(
    tempDir: string,
    holder: { pid: number; processName: string } = {
        pid: process.pid,
        processName: Path.parse(process.execPath).name,
    },
): void {
    fs.writeFileSync(
        Path.join(tempDir, "bloom.locktoken"),
        JSON.stringify({
            PID: holder.pid,
            ProcessName: holder.processName,
            Timestamp: 0,
        }),
    );
}

/**
 * Launch Bloom on a Team Collection's "Join this Team Collection.JoinBloomTC" file, as a person
 * does who opens that file to join their team, and return as soon as Bloom shows its first dialog
 * (the Join dialog, or the registration dialog when nobody is registered). Those dialogs come
 * before Bloom's main window, in browsers that answer CDP like any other.
 *
 * Joining takes Bloom's single-instance token, which an e2e launch otherwise skips. The token is a
 * file in Bloom's temp folder, and this Bloom gets a temp folder of its own, so a Bloom that the
 * developer has open does not stop it. Joining makes or opens the collection in Documents\Bloom,
 * named after the Team Collection: give the Team Collection a name of its own and delete that
 * folder after the test.
 */
export async function launchBloomOnJoinFile(
    joinFile: string,
    options: ILaunchJoinOptions = {},
): Promise<ILaunchedJoiningBloom> {
    const tempRoot = canonicalPath(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-join-")),
    );
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    const tempDir = Path.join(tempRoot, "temp");
    const logs = launchLogs(tempRoot, tempDir);
    fs.mkdirSync(userSettingsDir);
    fs.mkdirSync(tempDir);
    if (options.asIfAnotherBloomRuns) writeTakenSingleInstanceToken(tempDir);
    if (options.registeredAs)
        writeRegistration(userSettingsDir, options.registeredAs);

    let running: IRunningBloom | undefined;
    // Tear down even if the run is aborted before the test's own teardown runs.
    const cleanUpOnExit = () => {
        if (running) killProcessTree(running.pids);
        removeTempRoot(tempRoot);
    };
    process.once("exit", cleanUpOnExit);

    try {
        running = await startBloomOn(
            { joinFile },
            userSettingsDir,
            logs.name,
            LAUNCH_DEADLINE_MS,
            options.experimentalFeatures,
            undefined,
            undefined,
            undefined,
            undefined,
            tempDir,
        );
    } catch (error) {
        process.removeListener("exit", cleanUpOnExit);
        removeTempRoot(tempRoot);
        throw error;
    }

    const launched: ILaunchedJoiningBloom = {
        httpPort: running.httpPort,
        cdpPort: running.cdpPort,
        bloomPid: running.servingPid,
        userSettingsDir,
        logPaths: logs.paths,
        followToCollection: async (collectionDir) => {
            // The same process goes on to open the collection, on a server and a browser of its
            // own, so look for it again as for a Bloom that relaunched itself.
            const joined = await waitForRelaunchedBloom(
                collectionDir,
                userSettingsDir,
                LAUNCH_DEADLINE_MS,
            );
            running = {
                ...joined,
                pids: [...new Set([...running!.pids, ...joined.pids])],
                takeNonFatalProblems: running!.takeNonFatalProblems,
            };
            launched.httpPort = running.httpPort;
            launched.cdpPort = running.cdpPort;
            launched.bloomPid = running.servingPid;
            return { httpPort: running.httpPort, cdpPort: running.cdpPort };
        },
        takeNonFatalProblems: () => running!.takeNonFatalProblems(),
        stop: async () => {
            await killAndWaitForBloomToExit(running!);
            await deleteFolderOnceLetGo(tempRoot, HELD_TEMP_FOLDER_WAIT_MS);
            process.removeListener("exit", cleanUpOnExit);
        },
    };
    return launched;
}

/** A Bloom launched on a bloom:// book order for editing, serving the collection made for the book. */
export interface ILaunchedDownloadingBloom {
    /** The HTTP port that Bloom serves on. */
    httpPort: number;
    /** The port that Bloom's browser answers CDP on. */
    cdpPort: number;
    /** The process id of the Bloom that serves the collection. */
    bloomPid: number;
    /** The folder this Bloom keeps its user settings in, as for ILaunchedBloom. */
    userSettingsDir: string;
    /** The collection folder that the download made, which this Bloom has open. */
    collectionDir: string;
    /**
     * The log files of this Bloom so far, oldest first, in a temp folder of its own
     * (ILaunchedBloom.logPaths).
     */
    logPaths: () => string[];
    /** See ILaunchedBloom.takeNonFatalProblems. */
    takeNonFatalProblems: () => string[];
    /**
     * Kill the process tree, wait for the port to go dark, and delete the temp folder. The
     * collection that the download made is left for the caller to delete.
     */
    stop: () => Promise<void>;
}

/**
 * Launch Bloom on a bloom:// book order, as Bloom Library's "Download for Editing" button does
 * through the system browser, and return once Bloom serves the collection that the download made.
 *
 * A book order with forEdit=true makes Bloom download the book into a new collection named
 * "From Bloom Library - <book>" in `collectionParent`, which is DocumentsBloom
 * (NewCollectionWizard.DefaultParentDirectoryForCollections), and open that collection, even while
 * another Bloom runs (Program.Main). Bloom takes a book order only as its sole argument, after it
 * has removed the arguments that every e2e launch adds (Program.ParseStartupPortArguments).
 *
 * This Bloom gets a temp folder of its own, so its log is its own. Its single-instance token is
 * there too, and the launch makes it name a running process, as when a person has Bloom open: the
 * e2e Blooms take no token (they run with --automation), so without this the download would go the
 * way it goes when no other Bloom runs. Give the uploaded book a title of its own and delete the
 * collection after the test, also when this throws: by then the download may have made it.
 */
export async function launchBloomOnBookOrder(
    bookOrder: string,
    collectionParent: string,
): Promise<ILaunchedDownloadingBloom> {
    const tempRoot = canonicalPath(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-download-")),
    );
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    const tempDir = Path.join(tempRoot, "temp");
    const logs = launchLogs(tempRoot, tempDir);
    fs.mkdirSync(userSettingsDir);
    fs.mkdirSync(tempDir);
    writeTakenSingleInstanceToken(tempDir);

    let running: IRunningBloom | undefined;
    // Tear down even if the run is aborted before the test's own teardown runs.
    const cleanUpOnExit = () => {
        if (running) killProcessTree(running.pids);
        removeTempRoot(tempRoot);
    };
    process.once("exit", cleanUpOnExit);

    let collectionDir: string | undefined;
    try {
        running = await startBloomOn(
            { bookOrder, collectionParent },
            userSettingsDir,
            logs.name,
            LAUNCH_DEADLINE_MS,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            tempDir,
        );
        collectionDir = (
            await readInstanceInfo(running.httpPort, slowed(10000))
        )?.editableCollectionFolder;
        if (!collectionDir)
            throw new Error(
                `The Bloom started on ${bookOrder} stopped saying which collection it serves.`,
            );
    } catch (error) {
        if (running) await killAndWaitForBloomToExit(running).catch(() => {});
        process.removeListener("exit", cleanUpOnExit);
        removeTempRoot(tempRoot);
        throw error;
    }

    return {
        httpPort: running.httpPort,
        cdpPort: running.cdpPort,
        bloomPid: running.servingPid,
        userSettingsDir,
        collectionDir,
        logPaths: logs.paths,
        takeNonFatalProblems: () => running!.takeNonFatalProblems(),
        stop: async () => {
            await killAndWaitForBloomToExit(running!);
            await deleteFolderOnceLetGo(tempRoot, HELD_TEMP_FOLDER_WAIT_MS);
            process.removeListener("exit", cleanUpOnExit);
        },
    };
}

/** A Bloom launched on a bloom:// book order for reading while no other Bloom was open. */
export interface ILaunchedReadingBloom {
    /** The HTTP port that Bloom serves on. */
    httpPort: number;
    /** The port that Bloom's browser answers CDP on. */
    cdpPort: number;
    /** The process id of the Bloom that serves the collection. */
    bloomPid: number;
    /** Every piece of text in the "Download complete" box, or undefined when Bloom showed none. */
    completeMessage: string[] | undefined;
    /**
     * The log files of this Bloom so far, oldest first, in a temp folder of its own
     * (ILaunchedBloom.logPaths).
     */
    logPaths: () => string[];
    /** See ILaunchedBloom.takeNonFatalProblems. */
    takeNonFatalProblems: () => string[];
    /** Kill the process tree, wait for the port to go dark, and delete the temp folder. */
    stop: () => Promise<void>;
}

/**
 * Launch Bloom on a bloom:// book order for reading (no forEdit) while no other Bloom is open, as
 * Windows does when a person whose Bloom is closed clicks Bloom Library's "Download into Bloom".
 * Close the "Download complete" box with its OK button, and return once Bloom serves
 * `collectionDir`, which must be the most recent collection in the user.config in
 * `userSettingsDir`: Bloom reopens that collection after the download (Program.Main, the
 * IsBloomBookOrder branch), as for any launch that names no collection.
 *
 * Bloom takes a book order only as its sole argument, after it has removed the arguments that
 * every e2e launch adds (Program.ParseStartupPortArguments). This Bloom gets a temp folder of its
 * own, so its log is its own, and the single-instance token that it finds there is free, as when no
 * Bloom is open. The download goes into the "Books from BloomLibrary.org" collection in Bloom's
 * per-user data (BookDownload.DownloadFolder), so `environment` must move that folder away from
 * the person's own, such as by setting USERPROFILE to a folder of the test's. No Bloom may have
 * `collectionDir` open meanwhile: call this inside a restart's callback.
 */
export async function launchBloomOnReadingOrder(
    bookOrder: string,
    collectionDir: string,
    userSettingsDir: string,
    environment: Record<string, string>,
): Promise<ILaunchedReadingBloom> {
    const tempRoot = canonicalPath(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-reading-order-")),
    );
    const tempDir = Path.join(tempRoot, "temp");
    const logs = launchLogs(tempRoot, tempDir);
    fs.mkdirSync(tempDir);

    let running: IRunningBloom | undefined;
    // Tear down even if the run is aborted before the test's own teardown runs.
    const cleanUpOnExit = () => {
        if (running) killProcessTree(running.pids);
        removeTempRoot(tempRoot);
    };
    process.once("exit", cleanUpOnExit);

    try {
        running = await startBloomOn(
            { readingOrder: bookOrder, collectionDir },
            userSettingsDir,
            logs.name,
            LAUNCH_DEADLINE_MS,
            undefined,
            undefined,
            undefined,
            undefined,
            environment,
            tempDir,
        );
    } catch (error) {
        process.removeListener("exit", cleanUpOnExit);
        removeTempRoot(tempRoot);
        throw error;
    }

    return {
        httpPort: running.httpPort,
        cdpPort: running.cdpPort,
        bloomPid: running.servingPid,
        completeMessage: running.downloadCompleteMessage,
        logPaths: logs.paths,
        takeNonFatalProblems: () => running!.takeNonFatalProblems(),
        stop: async () => {
            await killAndWaitForBloomToExit(running!);
            await deleteFolderOnceLetGo(tempRoot, HELD_TEMP_FOLDER_WAIT_MS);
            process.removeListener("exit", cleanUpOnExit);
        },
    };
}

/** What a Bloom started on a bloom:// book order for reading did, as IDownloadsWhileBloomRuns.download saw it. */
export interface IReadingDownload {
    /** Every piece of text in the "Download complete" box, or undefined when Bloom showed none. */
    completeMessage: string[] | undefined;
    /**
     * The exit code of the Bloom started on the order, or undefined when it was still running a
     * minute after its "Download complete" box closed (or after it showed no box).
     */
    exitCode: number | null | undefined;
    /**
     * Whether that Bloom ever answered on Bloom's HTTP ports, as a Bloom does that goes on to open
     * its main window or the Choose Collection dialog.
     */
    served: boolean;
    /**
     * The messages of the problems that this Bloom reported with NonFatalProblem, whether a person
     * would have seen a dialog or a toast. They do not reach takeWouldBeDialogProblems.
     */
    problems: string[];
}

/** Downloads of books for reading, started one after another while a Bloom is open. */
export interface IDownloadsWhileBloomRuns {
    /**
     * Start Bloom on a bloom:// book order for reading (no forEdit), as Bloom Library's "Download
     * into Bloom" button does through the system browser. Close the "Download complete" box that it
     * shows with its OK button, wait for it to exit, and say what it did. The Bloom is killed if it
     * is still running when this returns.
     */
    download: (bookOrder: string) => Promise<IReadingDownload>;
    /** Delete the temp folder that the downloads shared. */
    dispose: () => Promise<void>;
}

/**
 * Get ready to download books for reading while the Bloom `runningBloom` is open, as a person does
 * who clicks "Download into Bloom" on one book after another.
 *
 * Every download runs in one temp folder, whose single-instance token names `runningBloom`'s
 * process, as on a person's machine, where the e2e Blooms take no token. The token is written once,
 * so a download whose Bloom removed it on its way out would let the next download's Bloom take it
 * and open a window. The downloads share one user-settings folder too, which is how Bloom's HTTP
 * ports would tell their Bloom apart if it went on to open a window.
 *
 * A reading download goes into the "Books from BloomLibrary.org" collection in Bloom's per-user
 * data (BookDownload.DownloadFolder), so `environment` must move that folder away from the
 * person's own, such as by setting USERPROFILE to a folder of the test's.
 */
export function prepareDownloadsWhileBloomRuns(
    runningBloom: { bloomPid: number },
    environment: Record<string, string>,
): IDownloadsWhileBloomRuns {
    const exe = findBloomExe();
    const tempRoot = canonicalPath(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-reading-download-")),
    );
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    const tempDir = Path.join(tempRoot, "temp");
    const logs = launchLogs(tempRoot, tempDir);
    fs.mkdirSync(userSettingsDir);
    fs.mkdirSync(tempDir);
    writeTakenSingleInstanceToken(tempDir, {
        pid: runningBloom.bloomPid,
        processName: Path.parse(exe).name,
    });

    const env = environmentForBloom();
    for (const [name, value] of Object.entries(environment)) {
        for (const existing of Object.keys(env))
            if (existing.toUpperCase() === name.toUpperCase())
                delete env[existing];
        env[name] = value;
    }
    env.TEMP = tempDir;
    env.TMP = tempDir;

    /** The Bloom of the download under way, killed if the run ends while it runs. */
    let runningPid: number | undefined;
    const cleanUpOnExit = () => {
        if (runningPid !== undefined) killProcessTree([runningPid]);
        removeTempRoot(tempRoot);
    };
    process.once("exit", cleanUpOnExit);

    const download = async (bookOrder: string): Promise<IReadingDownload> => {
        // Bloom takes a book order only as its sole argument, after it has removed the arguments
        // that every e2e launch adds (Program.ParseStartupPortArguments).
        const args = [bookOrder, "--e2e", "--automation"];
        if (launchWithDontDisturb()) args.push("--dont-disturb");
        args.push("--user-settings-folder", userSettingsDir);
        // A log of its own (point 7 at the top), except from an installed Bloom, as startBloomOn
        // says.
        if (!getInstalledBloomExe()) args.push("--log-name", logs.name);
        // Run in the temp folder, so that any relative path Bloom ends up with stays in it.
        const bloomProcess = execFile(exe, args, { env, cwd: tempRoot });
        const pid = bloomProcess.pid;
        if (pid === undefined)
            throw new Error(`Could not start Bloom on ${bookOrder}.`);
        runningPid = pid;
        const dialogProblems: string[] = [];
        const otherProblems = makeNonFatalProblemCollector(dialogProblems);
        bloomProcess.stderr?.on("data", (d) =>
            otherProblems.addStderr(String(d)),
        );
        let exited = false;
        let exitCode: number | null | undefined;
        // "close", not "exit": by then everything that Bloom wrote to stderr has arrived.
        bloomProcess.on("close", (code) => {
            exited = true;
            exitCode = code;
        });

        // Watch Bloom's HTTP ports for this Bloom, by its user-settings folder, until it exits.
        let served = false;
        let watching = true;
        const watchPorts = (async () => {
            while (watching && !exited) {
                for (const httpPort of CANDIDATE_PORTS) {
                    const info = await readInstanceInfo(httpPort, slowed(2000));
                    if (
                        info?.userSettingsFolder &&
                        samePath(info.userSettingsFolder, userSettingsDir)
                    )
                        served = true;
                }
                await delay(1000);
            }
        })();

        try {
            // The download itself can take a while on a slow line; the box comes once it is done.
            // Look for it a few seconds at a time, so that a Bloom that exits without it is not
            // waited on.
            const boxDeadline = Date.now() + slowed(180000);
            let box: Awaited<ReturnType<typeof readAndCloseMessageBox>>;
            while (!box && !exited && Date.now() < boxDeadline)
                box = await readAndCloseMessageBox(
                    pid,
                    "Download complete",
                    slowed(5000),
                );
            const exitDeadline = Date.now() + slowed(60000);
            while (!exited && Date.now() < exitDeadline) await delay(250);
            // Let the port watch finish its last pass, so that a reply it was still waiting for
            // counts.
            watching = false;
            await watchPorts;
            return {
                completeMessage: box?.texts,
                exitCode,
                served,
                problems: [...dialogProblems, ...otherProblems.take()],
            };
        } finally {
            watching = false;
            await watchPorts;
            killProcessTree([pid]);
            runningPid = undefined;
        }
    };

    return {
        download,
        dispose: async () => {
            await deleteFolderOnceLetGo(tempRoot, HELD_TEMP_FOLDER_WAIT_MS);
            process.removeListener("exit", cleanUpOnExit);
        },
    };
}

/**
 * Copy a prepared collection from the inputs repository into the temp folder, and return the
 * copy. Throws, naming the collections that do exist, when the name is not one of them.
 */
function copyPreparedCollection(
    tempRoot: string,
    collectionName: string,
): string {
    const sourceCollectionsRoot = getSourceCollectionsRoot();
    const sourceCollection = Path.join(sourceCollectionsRoot, collectionName);
    if (!fs.existsSync(sourceCollection)) {
        const available = fs
            .readdirSync(sourceCollectionsRoot)
            .filter((f) =>
                fs.statSync(Path.join(sourceCollectionsRoot, f)).isDirectory(),
            );
        throw new Error(
            `There is no test-input collection named "${collectionName}". ` +
                `Available collections: ${available.join(", ")}.`,
        );
    }
    const collectionDir = Path.join(tempRoot, collectionName);
    copyCollection(sourceCollection, collectionDir);
    return collectionDir;
}
