// The fixture every e2e test builds on: `import { test, expect } from "../fixtures/bloomTest"`.
//
// It launches a dedicated Bloom.exe on a temp copy of a test-input collection, attaches to the
// embedded WebView2 over CDP, and hands the test a Playwright `page` pointed at Bloom's own shell
// document. The launch is worker-scoped, so one Bloom serves every test in a file rather than one
// per test (launching takes tens of seconds).
//
// Choose the collection per file with:
//
//     test.use({ collectionName: "basic" });
//
// See README.md for the whole story, including the UI-vs-API policy.

import {
    expect,
    test as base,
    type Browser,
    type Page,
} from "@playwright/test";
import {
    describeBloomProcess,
    type IBloomProcessRef,
    launchBloom,
    launchBloomIntoChooser,
    LAUNCH_DEADLINE_MS,
    type ILaunchedBloom,
    type ILaunchedChooserBloom,
    type ICollectionSpec,
    type IRelaunchChanges,
    takeUnwrittenBookChangeReports,
    takeWouldBeDialogProblems,
} from "./launchBloom";
import { chromium } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import {
    describeProblems,
    startProblemDialogWatcher,
    type IProblemDialogWatcher,
} from "./problemDialogWatcher";
import {
    beginCaption,
    finishCaption,
    runStep,
    type StepFunction,
} from "../helpers/caption";
import { applyRequestedViewport } from "./viewport";
import {
    restoreNotedRegistrations,
    startWatchingRegistration,
} from "./registrationFile";
import { slowed } from "./slowMode";
import { getTabs, switchTab } from "../helpers/workspace";
import { copyFolder } from "../helpers/folders";

/** What every launched Bloom gives a test, whichever mode it started in. */
interface IBloomAppBase {
    /** The current page in the embedded WebView2 this test drives. */
    page: Page;
    /** The port Bloom's HTTP server opened on. */
    httpPort: number;
    /** The port the embedded WebView2 answers CDP on. */
    cdpPort: number;
    /** The process id of the Bloom this test drives. */
    bloomPid: number;
    /**
     * The messages of the problems that Bloom reported with NonFatalProblem since the last call,
     * and that a person would have seen as a dialog, which it then forgets. Under --e2e Bloom
     * shows such a problem to nobody and writes it to stderr instead, and failOnBloomProblem fails
     * a test that leaves any (one reported while Bloom starts fails the worker's setup), so a test
     * that expects one takes it here. Covers every Bloom this
     * worker started, across restarts.
     */
    takeWouldBeDialogProblems: () => string[];
    /**
     * The log files of this test's Blooms so far, oldest first, and of no other Bloom
     * (ILaunchedBloom.logPaths): one for each Bloom, so a restart adds one.
     */
    logPaths: () => string[];
}

/**
 * A Bloom launched on a collection (the normal case). Every field except collectionDir is
 * replaced by restart(), and followRelaunch() replaces collectionDir too, so read them from this
 * object each time rather than copying them into a local.
 */
export interface IBloomApp extends IBloomAppBase {
    mode: "collection";
    /** The collection folder Bloom has open: a temp folder, never the inputs repository itself. */
    collectionDir: string;
    /**
     * The folder this Bloom keeps its user settings in (its user.config and its Registration.json),
     * beside the collection in the temp folder, so nothing it saves reaches the developer's own
     * Bloom or the next run. It starts empty, and a restart keeps it. See helpers/userSettings.ts
     * to read what is in it.
     */
    userSettingsDir: string;
    /** The folder Bloom has as TEMP and TMP when the test set tempFolderName, else undefined. */
    tempDir: string | undefined;
    /**
     * Quit Bloom and start it again on the same collection folder, and return the new shell page.
     *
     * `betweenStopAndStart` runs while no Bloom holds the folder, which is the only safe moment to
     * rewrite the .bloomCollection; use it to change collection settings, which have no API and
     * live in a WinForms dialog CDP cannot reach.
     *
     * `changes` replaces launch options that Bloom reads only at startup, such as which
     * experimental features are on; see IRelaunchChanges.
     *
     * A restart invalidates the `page` fixture and the old ports. Take the page this returns, or
     * read bloomApp.page afterwards; the old Page object throws once its target is gone.
     *
     * It returns once the shell page is there, before Bloom has listed the collection and
     * restored the book that was selected when it last closed. Call waitForCollectionReady
     * before reading or changing the selection.
     */
    restart: (
        betweenStopAndStart?: () => void | Promise<void>,
        changes?: IRelaunchChanges,
    ) => Promise<Page>;
    /**
     * Quit Bloom the way a person does (closing its window, so it saves on the way out), wait for
     * it to exit, start it again on the same collection folder, and return the new shell page.
     * Like restart(), this invalidates the `page` fixture and the old ports.
     */
    quitAndRestart: (timeoutMs?: number) => Promise<Page>;
    /**
     * Find Bloom's shell document again after an action that made Bloom rebuild it in the same
     * process — changing the UI language, for example, reopens the whole project, which destroys
     * the WebView2 page and creates a new one on the same ports. Updates bloomApp.page and
     * returns it; the old Page object throws once its target is gone. The caller is responsible
     * for making sure the old shell page has actually closed first (wait for its "close" event),
     * or this can find the outgoing page.
     */
    reattachToShell: () => Promise<Page>;
    /**
     * Follow Bloom to the new copy of itself that it starts on `newCollectionDir`, as it does to
     * finish renaming a collection, and return that copy's shell page. Updates every field here,
     * collectionDir included, and teardown then stops the new copy. The caller makes sure the old
     * Bloom is on its way out first (wait for the old page's "close" event).
     */
    followRelaunch: (newCollectionDir: string) => Promise<Page>;
    /**
     * The messages of the problems that Bloom reported with NonFatalProblem since the last call
     * (or since it started), which it then forgets. Under --e2e Bloom shows such a problem to
     * nobody, not even in the problem dialog that failOnBloomProblem watches, and writes it to
     * stderr instead.
     */
    takeNonFatalProblems: () => string[];
}

/**
 * A Bloom launched with NO collection, showing the Choose Collection dialog (test.use
 * startAtChooser). `page` is the dialog's document until the test opens a collection.
 *
 * Note the two distinct collection roles: there is no open collection here (nothing like
 * collectionDir), and `collectionToOpen` is the collection card the test can "click" - the
 * argument openCollectionFromChooser posts, exactly what clicking that card in the dialog posts.
 */
export interface IChooserBloomApp extends IBloomAppBase {
    mode: "chooser";
    /** The .bloomCollection file of the collection created for this test to open from the dialog. */
    collectionToOpen: string;
    /**
     * The folder this Bloom keeps its user settings in, as for IBloomApp. It starts empty, which
     * is what brings Bloom up at the chooser: there is no recent collection for it to reopen.
     */
    userSettingsDir: string;
    /**
     * Find the Choose Collection dialog's page again after an action that made Bloom rebuild the
     * dialog - choosing a language there does. Reconnects over CDP (a connection from before the
     * rebuild never sees the new page), updates page, and returns it. The caller makes sure the
     * old page has closed first (wait for its "close" event).
     */
    reattachToChooser: () => Promise<Page>;
    /**
     * Find the workspace shell page after the test leaves the dialog by opening a collection.
     * Reconnects over CDP, updates page, and returns it.
     */
    reattachToShell: () => Promise<Page>;
}

/** Whichever kind of Bloom this worker launched; tests use bloomApp or chooserApp. */
type IAnyBloomApp = IBloomApp | IChooserBloomApp;

/** Worker-scoped fixtures: one Bloom per worker. */
interface IBloomWorkerFixtures {
    /**
     * Which prepared folder under <testing-inputs>/collections to open. Set it with test.use().
     * Use it only for a fixture too expensive to build at run time; otherwise set collectionSpec,
     * so the test owns its collection and nobody else's change can move its assumptions.
     */
    collectionName: string | undefined;
    /** A collection to create for this test alone. Set it with test.use(). Preferred. */
    collectionSpec: ICollectionSpec | undefined;
    /**
     * Experimental features this Bloom should have on, by their ExperimentalFeatures.cs tokens
     * (e.g. ["tables"]). Set it with test.use(). See
     * ILaunchBloomOptions.experimentalFeatures for why this is not done the way a person does it.
     * Honoured only for a Bloom launched on a collection.
     */
    experimentalFeatures: string[] | undefined;
    /**
     * Set with test.use() to give this Bloom a fake camera and microphone, for a test that records
     * a video. See ILaunchBloomOptions.fakeCamera. Honoured only for a Bloom launched on a collection.
     */
    fakeCamera: boolean;
    /**
     * Set with test.use() to have this Bloom's browser draw at a display scaling such as 1.25
     * (Windows' 125%), whatever the monitor's own. See ILaunchBloomOptions.displayScaling.
     * Honoured only for a Bloom launched on a collection.
     */
    displayScaling: number | undefined;
    /**
     * Set with test.use() to give this Bloom a temp folder of its own by this name, such as one
     * with a space in it. See ILaunchBloomOptions.tempFolderName. Honoured only for a Bloom
     * launched on a collection.
     */
    tempFolderName: string | undefined;
    /**
     * Set with test.use() to give this Bloom environment variables besides the test runner's own
     * from its first launch. See ILaunchBloomOptions.environment. Honoured only for a Bloom
     * launched on a collection.
     */
    bloomEnvironment: Record<string, string> | undefined;
    /**
     * Set with test.use() to launch Bloom with NO collection, at the Choose Collection dialog;
     * the test then uses the chooserApp fixture instead of bloomApp. collectionSpec still names
     * the collection the test can open FROM the dialog (chooserApp.collectionToOpen).
     *
     * Bloom reaches the chooser because its user-settings folder, its own like every launched
     * Bloom's, starts with an empty most-recently-used list (see launchBloomIntoChooser).
     */
    startAtChooser: boolean;
    /** The launched Bloom, whichever mode. Internal: tests use bloomApp or chooserApp. */
    _launchedApp: IAnyBloomApp;
    /** The Bloom launched on a collection. Prefer the `page` fixture unless you need more. */
    bloomApp: IBloomApp;
    /** The Bloom sitting at the Choose Collection dialog (test.use startAtChooser). */
    chooserApp: IChooserBloomApp;
    problemDialogWatcher: IProblemDialogWatcher;
}

/** Test-scoped fixtures. */
interface IBloomTestFixtures {
    /** Fails the test when Bloom raised a problem dialog while it ran. Runs automatically. */
    failOnBloomProblem: void;
    /**
     * When a test fails, keeps what explains it beside Playwright's own trace and screenshot: Bloom's
     * log, and a copy of the collection as Bloom left it. Runs automatically. The timeline of Bloom
     * API calls beside them comes from the suite's global teardown (fixtures/apiTimelineTeardown.ts),
     * since the trace it is read from does not exist until every fixture has been torn down.
     */
    keepEvidenceOnFailure: void;
    /**
     * Puts each registration file that a test registered a user in back as it was before, so that
     * the next test in the worker starts with the registration this one found
     * (see fixtures/registrationFile.ts). Runs automatically.
     */
    keepUserRegistration: void;
    /**
     * Puts Bloom on the Collection tab before the first test of each spec file that this worker's
     * Bloom runs, so that a file starts where a freshly launched Bloom starts, whichever file ran
     * before it. Runs automatically. Tests within one file still share state, tab included.
     */
    startOnCollectionTab: void;
    /**
     * Puts this test's name and clock on the caption strip in the Bloom window, and stops the
     * clock when it ends. Runs automatically, so a test that never calls `step` still shows.
     */
    e2eCaption: void;
    /**
     * Run one step of the test: `await step("Add a row", async () => { ... })`. It shows on the
     * caption strip in the Bloom window and nests in the Playwright report. Purely cosmetic in
     * the window; it never changes what the test does or whether it passes.
     */
    step: StepFunction;
}

/**
 * The failure message for `problems` that Bloom reported and that a person would have seen as
 * dialogs. `when` says when Bloom reported them ("While Bloom started"); `advice` says what to do.
 */
function describeWouldBeDialogProblems(
    when: string,
    problems: string[],
    advice: string,
): string {
    return (
        `${when}, Bloom reported ${problems.length} problem(s) that a person would have seen as a dialog. Under --e2e Bloom shows them to nobody (NonFatalProblem). ${advice} Bloom's log has the details. The problems:\n` +
        problems.join("\n")
    );
}

/**
 * Throws if Bloom reported a problem that a person would have seen as a dialog while it started.
 * Called once the worker's Bloom shows its first page, so the failure goes to the worker's setup
 * and fails each of its tests, rather than being charged to whichever test happens to run first.
 */
function failOnStartupWouldBeDialogProblems(): void {
    const problems = takeWouldBeDialogProblems();
    if (problems.length > 0)
        throw new Error(
            describeWouldBeDialogProblems(
                "While Bloom started",
                problems,
                "Fix the cause in Bloom.",
            ),
        );
}

// How long we wait for Bloom's WebView2 to expose the shell document after the HTTP server is up.
// The first navigation after launch is slow: WebView2 starts, the bundle loads, and React mounts.
const SHELL_READY_TIMEOUT_MS = slowed(90000);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The spec file whose test this worker ran last, which startOnCollectionTab reads to tell the first
// test of a file from the ones after it. A worker process holds one launched Bloom for its life.
let lastSpecFile: string | undefined;

// How we recognize a candidate for Bloom's shell document: it is a page holding the top bar, which
// carries this test id (react_components/TopBar/TopBar.tsx).
const SHELL_MARKER = '[data-testid="workspace-top-bar"]';

// Bloom's own answer to "which document are you driving?". The endpoint exists only under --e2e,
// and reports the URL of the shell browser the C# side sends its commands to
// (E2eTestingApi.HandleGetShellUrl).
const SHELL_URL_ENDPOINT = "e2e/shellUrl";

// How we recognize the Choose Collection dialog's document: a dialog title bar with no
// workspace tab strip (the shell has the tab strip; the problem dialog has neither an h1
// title of this shape nor tabs).
const CHOOSER_MARKER = "#draggable-dialog-title h1";

/**
 * The file name part of a shell URL, e.g. "bloom45mgnfsl.htm" from
 * "http://localhost:8095/bloom/C$3A/.../bloom45mgnfsl.htm?x=1". Bloom names each shell document
 * after a temp file, so the file name identifies the document while the query string does not:
 * the workspace rewrites its own query as the user moves around (updateWorkspaceUrlParam).
 */
function shellDocumentName(url: string): string {
    const withoutQuery = url.split(/[?#]/)[0];
    return withoutQuery
        .substring(withoutQuery.lastIndexOf("/") + 1)
        .toLowerCase();
}

/**
 * Connect to the WebView2's CDP endpoint, retrying while it comes up. Bloom's HTTP API reports
 * the CDP port (via instanceInfo) as soon as the server is listening, but WebView2 opens its
 * remote-debugging listener slightly later, so a single connect attempt races it and sometimes
 * gets ECONNREFUSED.
 */
export async function connectOverCdpWithRetry(
    cdpPort: number,
): Promise<Browser> {
    const deadline = Date.now() + SHELL_READY_TIMEOUT_MS;
    let lastError: unknown;
    while (Date.now() < deadline) {
        try {
            return await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
        } catch (error) {
            lastError = error;
            await delay(500);
        }
    }
    throw new Error(
        `Could not connect to Bloom's WebView2 CDP endpoint on 127.0.0.1:${cdpPort} within ` +
            `${SHELL_READY_TIMEOUT_MS / 1000}s. Last error: ${lastError}`,
    );
}

/**
 * Find the shell document Bloom is actually driving, among the CDP page targets.
 *
 * Two tests are applied, and both are needed. The top bar's test id finds the candidates, which
 * also excludes the separately-hosted problem dialog and any DevTools target; then Bloom itself is
 * asked which document it drives, and only that one is returned. The marker alone is not enough:
 * a run can expose more than one workspace-root document, and attaching to an undriven one costs
 * an hour, because the test's own clicks work while nothing Bloom loads ever appears (see
 * AUTOMATION-DEBT.md). The hook alone is not enough either: it answers "" until the workspace
 * view has built its browser, and an older Bloom.exe in output/Debug does not have the endpoint at
 * all, so the marker match stays as the fallback for a hook that never answers.
 *
 * Polling matters: the WebView2 target exists, as about:blank, for a second or two before Bloom
 * navigates it to the shell, and the React top bar mounts later still.
 *
 * `bloom` is the Bloom being waited on: its HTTP port tells its documents from another Bloom's,
 * and the error of a wait that gives up says what it was doing (describeBloomProcess).
 *
 * `askBloom` false skips the hook, for a Bloom started without --e2e
 * (IRelaunchChanges.withoutE2e): such a Bloom has no e2e/ endpoints, and reports each request for
 * one as a problem, in a dialog. The first page that carries the marker is then the shell.
 */
export async function findShellPage(
    browser: Browser,
    bloom: IBloomProcessRef,
    askBloom = true,
): Promise<Page> {
    const deadline = Date.now() + SHELL_READY_TIMEOUT_MS;
    let lastUrls: string[] = [];
    let markerOnlyMatch: Page | undefined;
    let hookEverAnswered = false;
    while (Date.now() < deadline) {
        const pages = browser
            .contexts()
            .flatMap((context) => context.pages())
            .filter((page) => !page.url().startsWith("devtools://"))
            // Keep only this Bloom's own documents. Another Bloom (another worktree, or the
            // developer's) can answer on this CDP port, and its pages carry the same marker and
            // answer the same hook, so a page from a different HTTP port must not win.
            .filter(
                (page) =>
                    !page.url().startsWith("http") ||
                    page.url().includes(`:${bloom.httpPort}/`),
            );
        lastUrls = pages.map((page) => page.url());
        for (const page of pages) {
            const hasTopBar = await page
                .evaluate(
                    (marker) => !!document.querySelector(marker),
                    SHELL_MARKER,
                )
                .catch(() => false);
            if (!hasTopBar) continue;
            if (!askBloom) return page;
            if (!markerOnlyMatch) markerOnlyMatch = page;
            // Asked from inside the candidate page, not with helpers/api.ts. Asked from Node at this
            // point, the test's worker process crashed (exit code 0xC0000409) just after a launch in
            // about one run in four of problem-report-reader-folders.spec.ts; why is not known.
            const drivenUrl = await page
                .evaluate(async (endpoint) => {
                    const response = await fetch(`/bloom/api/${endpoint}`);
                    return response.ok ? await response.text() : "";
                }, SHELL_URL_ENDPOINT)
                .catch(() => "");
            if (!drivenUrl) continue;
            hookEverAnswered = true;
            if (shellDocumentName(drivenUrl) === shellDocumentName(page.url()))
                return page;
        }
        await delay(500);
    }
    // Re-check it before handing it back. It was found on some earlier turn of the loop, possibly
    // ninety seconds ago, and Bloom navigates the shell target while it starts up, so by now the
    // page may be gone.
    if (markerOnlyMatch) {
        const stillThere = await markerOnlyMatch
            .evaluate(
                (marker) => !!document.querySelector(marker),
                SHELL_MARKER,
            )
            .catch(() => false);
        if (!stillThere) markerOnlyMatch = undefined;
    }
    if (markerOnlyMatch && !hookEverAnswered) {
        console.warn(
            `Bloom never answered ${SHELL_URL_ENDPOINT}, so the shell document was chosen by ` +
                `${SHELL_MARKER} alone. If this test fails oddly, check that output/Debug holds a ` +
                `Bloom.exe new enough to have that endpoint.`,
        );
        return markerOnlyMatch;
    }
    throw new Error(
        `Bloom's WebView2 never exposed the shell document it is driving within ` +
            `${SHELL_READY_TIMEOUT_MS / 1000}s. Pages carrying ${SHELL_MARKER} were ` +
            `${markerOnlyMatch ? "found" : "not found"}; ${SHELL_URL_ENDPOINT} ` +
            `${hookEverAnswered ? "answered, but named a different document" : "never answered"}. ` +
            `Targets seen: ${lastUrls.join(", ") || "none"}.` +
            "\n" +
            (await describeBloomProcess(bloom)),
    );
}

/**
 * Find the Choose Collection dialog's document among the CDP page targets: a page carrying the
 * dialog's title bar and no workspace top bar. The dialog is rebuilt from scratch when its UI
 * language changes, so this runs against a fresh connection each time (see
 * IChooserBloomApp.reattachToChooser). Polls the way findShellPage does: the target exists, as
 * about:blank, before Bloom navigates it, and React mounts the dialog later still.
 */
async function findChooserPage(
    browser: Browser,
    bloom: IBloomProcessRef,
): Promise<Page> {
    const deadline = Date.now() + SHELL_READY_TIMEOUT_MS;
    let lastUrls: string[] = [];
    while (Date.now() < deadline) {
        const pages = browser
            .contexts()
            .flatMap((context) => context.pages())
            .filter((page) => !page.url().startsWith("devtools://"))
            // Keep only this Bloom's own documents, as findShellPage does: another Bloom's
            // dialog can carry the same title bar.
            .filter(
                (page) =>
                    !page.url().startsWith("http") ||
                    page.url().includes(`:${bloom.httpPort}/`),
            );
        lastUrls = pages.map((page) => page.url());
        for (const page of pages) {
            const found = await page
                .evaluate(
                    ([chooser, shell]) =>
                        !!document.querySelector(chooser) &&
                        !document.querySelector(shell),
                    [CHOOSER_MARKER, SHELL_MARKER],
                )
                .catch(() => false);
            if (found) return page;
        }
        await delay(500);
    }
    throw new Error(
        `Bloom's WebView2 never exposed the Choose Collection dialog within ` +
            `${SHELL_READY_TIMEOUT_MS / 1000}s. Targets seen: ${lastUrls.join(", ") || "none"}.` +
            "\n" +
            (await describeBloomProcess(bloom)),
    );
}

export const test = base.extend<IBloomTestFixtures, IBloomWorkerFixtures>({
    collectionName: [undefined, { scope: "worker", option: true }],
    collectionSpec: [undefined, { scope: "worker", option: true }],
    experimentalFeatures: [undefined, { scope: "worker", option: true }],
    fakeCamera: [false, { scope: "worker", option: true }],
    displayScaling: [undefined, { scope: "worker", option: true }],
    tempFolderName: [undefined, { scope: "worker", option: true }],
    bloomEnvironment: [undefined, { scope: "worker", option: true }],
    startAtChooser: [false, { scope: "worker", option: true }],

    _launchedApp: [
        async (
            {
                collectionName,
                collectionSpec,
                experimentalFeatures,
                fakeCamera,
                displayScaling,
                tempFolderName,
                bloomEnvironment,
                startAtChooser,
            },
            use,
        ) => {
            // Reassigned by restart() and the reattach methods, and read by the teardown below,
            // so the connection we close is always the current one.
            let browser: Browser | undefined;
            // CDP must go to 127.0.0.1: on Windows "localhost" resolves to ::1 first, and
            // WebView2's debugging port does not answer there — you get an empty or wrong
            // target list rather than an error. (Bloom's own HTTP server is the opposite: it
            // rejects a 127.0.0.1 Host header. See helpers/api.ts.) Reconnect rather than reuse
            // after anything that rebuilds the document: a connection from before the rebuild
            // never learns about the new page - its target list just stays empty.
            const reconnectAndFind = async (
                cdpPort: number,
                find: (browser: Browser) => Promise<Page>,
            ): Promise<Page> => {
                await browser?.close();
                browser = await connectOverCdpWithRetry(cdpPort);
                const page = await find(browser);
                await applyRequestedViewport(page, displayScaling);
                return page;
            };

            if (startAtChooser) {
                if (!collectionSpec || collectionName)
                    throw new Error(
                        "startAtChooser needs collectionSpec (the collection the test will open " +
                            "from the dialog) and cannot be combined with collectionName.",
                    );
                let launched: ILaunchedChooserBloom | undefined;
                try {
                    launched = await launchBloomIntoChooser(collectionSpec);
                    const app: IChooserBloomApp = {
                        mode: "chooser",
                        page: await reconnectAndFind(launched.cdpPort, (b) =>
                            findChooserPage(b, launched!),
                        ),
                        httpPort: launched.httpPort,
                        cdpPort: launched.cdpPort,
                        bloomPid: launched.bloomPid,
                        takeWouldBeDialogProblems,
                        logPaths: launched.logPaths,
                        collectionToOpen: launched.collectionToOpen,
                        userSettingsDir: launched.userSettingsDir,
                        reattachToChooser: async () => {
                            app.page = await reconnectAndFind(
                                launched!.cdpPort,
                                (b) => findChooserPage(b, launched!),
                            );
                            return app.page;
                        },
                        reattachToShell: async () => {
                            app.page = await reconnectAndFind(
                                launched!.cdpPort,
                                (b) => findShellPage(b, launched!),
                            );
                            return app.page;
                        },
                    };
                    failOnStartupWouldBeDialogProblems();
                    await use(app);
                } finally {
                    // Close the CDP connection first: it keeps a socket into the process we are
                    // about to kill. Then kill Bloom and delete the temp folder.
                    await browser?.close();
                    await launched?.stop();
                }
                return;
            }

            let launched: ILaunchedBloom | undefined;
            try {
                launched = await launchBloom({
                    collectionName,
                    collectionSpec,
                    experimentalFeatures,
                    fakeCamera,
                    displayScaling,
                    tempFolderName,
                    environment: bloomEnvironment,
                });
                // Whether the Bloom running now was started without --e2e, which a restart may
                // change (IRelaunchChanges.withoutE2e). findShellPage must not ask such a Bloom
                // which document it drives.
                let withoutE2e = false;
                const findShell = (b: Browser) =>
                    findShellPage(b, launched!, !withoutE2e);
                const app: IBloomApp = {
                    mode: "collection",
                    page: await reconnectAndFind(launched.cdpPort, (b) =>
                        findShellPage(b, launched!),
                    ),
                    httpPort: launched.httpPort,
                    cdpPort: launched.cdpPort,
                    bloomPid: launched.bloomPid,
                    logPaths: launched.logPaths,
                    collectionDir: launched.collectionDir,
                    userSettingsDir: launched.userSettingsDir,
                    tempDir: launched.tempDir,
                    takeNonFatalProblems: () =>
                        launched!.takeNonFatalProblems(),
                    takeWouldBeDialogProblems,
                    restart: async (betweenStopAndStart, changes) => {
                        // Close the old CDP connection first: it holds a socket into the process
                        // that is about to be killed.
                        await browser?.close();
                        browser = undefined;
                        await launched!.restart(betweenStopAndStart, changes);
                        if (changes?.withoutE2e !== undefined)
                            withoutE2e = changes.withoutE2e;
                        // Resolve the shell again: the restarted Bloom has a new shell document,
                        // and the old page object points at a dead target.
                        app.page = await reconnectAndFind(
                            launched!.cdpPort,
                            findShell,
                        );
                        app.httpPort = launched!.httpPort;
                        app.cdpPort = launched!.cdpPort;
                        app.bloomPid = launched!.bloomPid;
                        return app.page;
                    },
                    quitAndRestart: async (timeoutMs) => {
                        // As for restart(): drop the CDP connection into the process that is
                        // about to go away.
                        await browser?.close();
                        browser = undefined;
                        await launched!.quitAndRestart(timeoutMs);
                        app.page = await reconnectAndFind(
                            launched!.cdpPort,
                            findShell,
                        );
                        app.httpPort = launched!.httpPort;
                        app.cdpPort = launched!.cdpPort;
                        app.bloomPid = launched!.bloomPid;
                        return app.page;
                    },
                    reattachToShell: async () => {
                        app.page = await reconnectAndFind(
                            launched!.cdpPort,
                            findShell,
                        );
                        return app.page;
                    },
                    followRelaunch: async (newCollectionDir) => {
                        // The old connection points into a process that is exiting.
                        await browser?.close();
                        browser = undefined;
                        await launched!.followRelaunch(newCollectionDir);
                        app.page = await reconnectAndFind(
                            launched!.cdpPort,
                            findShell,
                        );
                        app.httpPort = launched!.httpPort;
                        app.cdpPort = launched!.cdpPort;
                        app.bloomPid = launched!.bloomPid;
                        app.collectionDir = launched!.collectionDir;
                        return app.page;
                    },
                };
                failOnStartupWouldBeDialogProblems();
                await use(app);
            } finally {
                // Close the CDP connection first: it keeps a socket into the process we are about
                // to kill. Then kill Bloom and delete the temp collection.
                await browser?.close();
                await launched?.stop();
            }
        },
        // Longer than every wait in the setup above put together: the launch's own deadline, then
        // connecting over CDP and finding the shell or chooser page, each allowed
        // SHELL_READY_TIMEOUT_MS, plus a minute for the rest. Whichever of those gives up first
        // then says why, rather than being cut off by Playwright's timeout.
        {
            scope: "worker",
            timeout:
                LAUNCH_DEADLINE_MS + 2 * SHELL_READY_TIMEOUT_MS + slowed(60000),
        },
    ],

    // The typed views of _launchedApp. Using the one that does not match the launch mode fails
    // immediately with the fix, instead of silently launching a second Bloom.
    bloomApp: [
        async ({ _launchedApp }, use) => {
            if (_launchedApp.mode !== "collection")
                throw new Error(
                    "This file sets startAtChooser, so Bloom is at the Choose Collection " +
                        "dialog: use the chooserApp fixture instead of bloomApp.",
                );
            await use(_launchedApp);
        },
        { scope: "worker" },
    ],

    chooserApp: [
        async ({ _launchedApp }, use) => {
            if (_launchedApp.mode !== "chooser")
                throw new Error(
                    "chooserApp needs test.use({ startAtChooser: true }); this file launched " +
                        "Bloom on a collection, so use bloomApp (or page).",
                );
            await use(_launchedApp);
        },
        { scope: "worker" },
    ],

    problemDialogWatcher: [
        async ({ _launchedApp }, use) => {
            if (!_launchedApp.page.context().browser())
                throw new Error(
                    "The Bloom page has no browser connection, so problem dialogs cannot be watched.",
                );
            // Read the connection through the app's page each scan rather than capturing it here:
            // restart() and the reattach methods replace both, and a captured connection would go
            // quietly deaf.
            const watcher = startProblemDialogWatcher(
                () => _launchedApp.page.context().browser() ?? undefined,
            );
            await use(watcher);
            watcher.stop();
        },
        { scope: "worker" },
    ],

    // Override Playwright's own `page`, so a test that just wants to click things says `page` and
    // never launches a browser of Playwright's own.
    //
    // This is bound once per worker, so a test that calls bloomApp.restart() (or any reattach)
    // must use the page that returns (or the app's .page) from then on: this one points at a
    // dead target.
    page: async ({ _launchedApp }, use) => {
        await use(_launchedApp.page);
    },

    e2eCaption: [
        async ({ _launchedApp }, use, testInfo) => {
            // Read the app's page at each call rather than capturing it: restart() and the
            // reattach methods replace it.
            await beginCaption(
                () => _launchedApp.page,
                testInfo.file,
                testInfo.title,
            );
            await use();
            await finishCaption(() => _launchedApp.page);
        },
        { auto: true },
    ],

    step: async ({ _launchedApp, e2eCaption }, use) => {
        // Depending on e2eCaption only orders the setup: the caption must know the test before a
        // step can be added to it.
        void e2eCaption;
        await use(((title, body, options) =>
            runStep(
                () => _launchedApp.page,
                title,
                body,
                options,
            )) as StepFunction);
    },

    // Torn down after every other test-scoped fixture (failOnBloomProblem depends on it, so it is
    // set up first), so a failure raised by one of them is still seen here. Everything goes under
    // testInfo.outputDir, which is test-results/<test>/, the folder CI already uploads on failure.
    //
    // For a Bloom launched at the Choose Collection dialog, the collection kept is the one the test
    // opens from it (chooserApp.collectionToOpen), which is the only one that Bloom has.
    //
    // The collection folder is copied rather than described because the failures this is for are
    // the ones where Bloom's state on disk disagrees with what the test saw, such as a title typed
    // on the cover that the collection never learned. The book's HTML and meta.json say which side
    // lost it.
    //
    // The user-settings folder is deliberately NOT kept. These artifacts are public (the repository
    // is), and user.config is where a Bloom that signed in to Bloom Library for real
    // (helpers/bloomLibraryAccount.ts) saves its session token and account, and where the next
    // secret-shaped setting would land too. Redacting known names would protect only against the
    // ones we thought of. helpers/userSettings.ts reads that file for a test while it runs instead.
    keepEvidenceOnFailure: [
        async ({ _launchedApp }, use, testInfo) => {
            await use();
            if (testInfo.status === testInfo.expectedStatus) return;
            // Bloom may still be writing; a moment lets its last save land in the copy.
            await delay(1000);
            // Best effort throughout: this runs on a test that has already failed, and a file
            // Bloom still holds open must cost only that file, never the rest of the evidence or
            // a second error on top of the real one. Each step is contained on its own, and the
            // copy filter really opens each file, because on Windows accessSync checks attributes,
            // not whether another process has the file locked.
            //
            // One log per Bloom the test ran, oldest first: "bloom-log" when there was one,
            // "bloom-log-1", "bloom-log-2" and so on when a restart made more. Each is copied to
            // test-results/<test>/<name>.txt and attached by path, because an attachment's body is
            // reachable only inside the HTML report's embedded data.
            const logPaths = _launchedApp.logPaths();
            for (const [index, logPath] of logPaths.entries()) {
                const name =
                    logPaths.length === 1
                        ? "bloom-log"
                        : `bloom-log-${index + 1}`;
                try {
                    const keptLogPath = testInfo.outputPath(`${name}.txt`);
                    fs.copyFileSync(logPath, keptLogPath);
                    await testInfo.attach(name, {
                        path: keptLogPath,
                        contentType: "text/plain",
                    });
                } catch (error) {
                    console.warn(
                        `Could not keep Bloom's log ${logPath}: ${error}`,
                    );
                }
            }
            try {
                const collectionDir =
                    _launchedApp.mode === "collection"
                        ? _launchedApp.collectionDir
                        : Path.dirname(_launchedApp.collectionToOpen);
                copyFolder(collectionDir, testInfo.outputPath("collection"), {
                    filter: (source) => {
                        if (fs.statSync(source).isDirectory()) return true;
                        try {
                            fs.closeSync(fs.openSync(source, "r"));
                            return true;
                        } catch {
                            console.warn(
                                `Left out of the collection copy (locked?): ${source}`,
                            );
                            return false;
                        }
                    },
                });
            } catch (error) {
                console.warn(`Could not copy the collection folder: ${error}`);
            }
        },
        { auto: true },
    ],

    // Not tied to Bloom: it holds no fixture, so it also covers a test whose Bloom failed to start.
    // eslint-disable-next-line no-empty-pattern
    keepUserRegistration: [
        async ({}, use) => {
            startWatchingRegistration();
            try {
                await use();
            } finally {
                restoreNotedRegistrations();
            }
        },
        { auto: true },
    ],

    // Depends on failOnBloomProblem so that the watcher is already charging problems to this test
    // when the switch runs: a problem dialog that the switch raises fails this test rather than
    // being discarded.
    startOnCollectionTab: [
        async ({ _launchedApp, failOnBloomProblem }, use, testInfo) => {
            void failOnBloomProblem;
            if (
                _launchedApp.mode === "collection" &&
                lastSpecFile !== testInfo.file
            ) {
                lastSpecFile = testInfo.file;
                const tabs = await getTabs(_launchedApp.page);
                if (tabs.tabStates.collection !== "active")
                    await switchTab(_launchedApp.page, "collection");
            }
            await use();
        },
        { auto: true },
    ],

    failOnBloomProblem: [
        async ({ problemDialogWatcher, keepEvidenceOnFailure }, use) => {
            void keepEvidenceOnFailure;
            // Discard anything raised before this test started, so one test's problem is not
            // reported against the next. Would-be dialogs are not discarded: the worker's setup
            // and each test's end take them, so any still waiting arrived after those checks.
            problemDialogWatcher.takeProblems();
            takeUnwrittenBookChangeReports();
            await use();
            // One immediate scan, so a dialog raised in the test's last moments is charged to
            // this test rather than lost or blamed on the next one.
            await problemDialogWatcher.scanNow();
            const problems = problemDialogWatcher.takeProblems();
            // Under --e2e Bloom shows this report to nobody (NonFatalProblem), so no dialog
            // carries it; a person would have seen it as a dialog.
            const unwritten = takeUnwrittenBookChangeReports();
            // Taken before either throw below, so that this test's would-be dialogs are never
            // left for the next test (a test marked test.fail() keeps its worker).
            const wouldBeDialogs = takeWouldBeDialogProblems();
            if (problems.length > 0)
                throw new Error(describeProblems(problems));
            if (unwritten.length > 0)
                throw new Error(
                    `${unwritten.length} time(s) during this test, Bloom found changes to the book that it held in memory but never wrote to disk. Bloom checks only as it leaves the Edit tab, so the change may come from an earlier test on this Bloom that ended in the Edit tab. What differed:\n` +
                        unwritten.join("\n"),
                );
            // Reported after the unwritten changes, whose report is also a would-be dialog but
            // says more about what went wrong.
            if (wouldBeDialogs.length > 0)
                throw new Error(
                    describeWouldBeDialogProblems(
                        "During this test",
                        wouldBeDialogs,
                        "Fix the cause in Bloom, or, if the test means to cause the problem, take it with bloomApp.takeWouldBeDialogProblems().",
                    ),
                );
        },
        { auto: true },
    ],
});

export { expect };
