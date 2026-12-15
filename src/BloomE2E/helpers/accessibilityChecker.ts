// The Bloom Accessibility Checker: the window that the ePUB screen's "Accessibility Checker" link
// opens (AccessibilityCheckWindow.cs), with its tabs, one of which runs Ace by DAISY on the book's
// ePUB (daisyChecks.tsx, AccessibilityCheckApi.MakeAceByDaisyReport).
//
// The window is a form of its own that hosts a React page (ReactControl.cs). That page is one of
// Bloom's browser's pages, so CDP reads it, as it does Bloom's message boxes.

import { expect, type Frame, type Page } from "@playwright/test";
import { execSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as Path from "path";
import { getUiString } from "./api";
import { slowed } from "../fixtures/slowMode";

/** The root of the checker's page (accessibilityCheckScreen.tsx). */
const CHECKER_ROOT = "#accessibilityCheckReactRoot";

/** The ePUB screen's link that opens the checker (ePUBSettingsGroup.tsx). */
const CHECKER_LINK = "#a11yCheckerLink";

/** The log of what the Ace by DAISY tab says while it looks for Ace and runs it. */
const ACE_LOG = '#daisyChecks [data-testid="progress-box-log"]';

/** Every page of Bloom's browser but DevTools. */
function bloomPages(page: Page): Page[] {
    const browser = page.context().browser();
    const pages = browser
        ? browser.contexts().flatMap((c) => c.pages())
        : page.context().pages();
    return pages.filter((p) => !p.url().startsWith("devtools://"));
}

/** The checker's page, if its window is open and its page has drawn its tabs. */
async function findCheckerPage(page: Page): Promise<Page | undefined> {
    for (const candidate of bloomPages(page)) {
        try {
            if ((await candidate.locator(CHECKER_ROOT).count()) > 0)
                return candidate;
        } catch (error) {
            // A page that closed while we asked is not the checker; any other failure is real.
            if (candidate.isClosed()) continue;
            throw error;
        }
    }
    return undefined;
}

/**
 * Click the ePUB screen's "Accessibility Checker" link, the way a person does, wait until the
 * checker's window shows its tabs, and return the window's page. The ePUB screen must be showing
 * (openEpubPublishScreen in helpers/epubPublish.ts).
 */
export async function openAccessibilityChecker(page: Page): Promise<Page> {
    await page.locator(CHECKER_LINK).click();
    let checker: Page | undefined;
    await expect
        .poll(
            async () => (checker = await findCheckerPage(page)) !== undefined,
            {
                timeout: slowed(30000),
                message:
                    'The "Accessibility Checker" link never opened the Bloom Accessibility Checker.',
            },
        )
        .toBe(true);
    await checker!
        .getByRole("tab")
        .first()
        .waitFor({ state: "visible", timeout: slowed(30000) });
    return checker!;
}

/** The request the Ace by DAISY tab makes for Ace's report as soon as it shows. */
const ACE_REPORT_REQUEST = "/bloom/api/accessibilityCheck/aceByDaisyReportUrl";

/**
 * Click the checker's "Ace by DAISY Automated Checks" tab, the way a person does, and wait until
 * Bloom has answered the tab's request for Ace's report: showing the tab is what starts Bloom
 * looking for Ace by DAISY and running it. The tab is found by its label in Bloom's UI language.
 *
 * Returns the HTTP status of Bloom's answer: 200 with a report, and 417 (Expectation Failed) when
 * Bloom could not make one and has put the reason in the tab's log (getAceByDaisyLog). The tab
 * shows any other failure as an error of its own.
 */
export async function openAceByDaisyTab(checker: Page): Promise<number> {
    const label = await getUiString(
        checker,
        "AccessibilityCheck.ACEByDaisy",
        "Ace by DAISY Automated Checks",
    );
    const tab = checker.getByRole("tab", { name: label, exact: true });
    // Ace takes up to a minute a try, and Bloom tries three times.
    const answer = checker.waitForResponse(
        (response) => response.url().includes(ACE_REPORT_REQUEST),
        { timeout: slowed(240000) },
    );
    await tab.click();
    await expect(
        tab,
        `The checker's "${label}" tab should be selected after a click.`,
    ).toHaveAttribute("aria-selected", "true", { timeout: slowed(15000) });
    await checker
        .locator(ACE_LOG)
        .waitFor({ state: "attached", timeout: slowed(15000) });
    return (await answer).status();
}

/** One line of the Ace by DAISY tab's log. */
export interface IAceLogLine {
    /** The words of the line. */
    text: string;
    /** "error", "fatal" or "warning" for those kinds of message; "" for any other. */
    severity: string;
    /** The address of each link in the line, in order. */
    links: string[];
}

/** The lines the Ace by DAISY tab's log shows now, in order. */
export async function getAceByDaisyLog(checker: Page): Promise<IAceLogLine[]> {
    return checker.locator(`${ACE_LOG} p`).evaluateAll((lines) =>
        lines.map((line) => ({
            text: ((line as HTMLElement).innerText ?? "").trim(),
            severity: line.getAttribute("data-progress-severity") ?? "",
            links: Array.from(line.querySelectorAll("a")).map(
                (a) => a.getAttribute("href") ?? "",
            ),
        })),
    );
}

/**
 * Wait until the Ace by DAISY tab's log has a line that `isLast` accepts, and return every line it
 * shows then. Bloom adds lines one at a time as it looks for Ace, so the caller names the line
 * that ends what it wants to read.
 */
export async function waitForAceByDaisyLog(
    checker: Page,
    isLast: (line: IAceLogLine) => boolean,
    timeoutMs = slowed(60000),
): Promise<IAceLogLine[]> {
    let lines: IAceLogLine[] = [];
    try {
        await expect
            .poll(
                async () => {
                    lines = await getAceByDaisyLog(checker);
                    return lines.some(isLast);
                },
                { timeout: timeoutMs },
            )
            .toBe(true);
    } catch (error) {
        throw new Error(
            `The Ace by DAISY tab never showed the line it was waited for. It showed: ${JSON.stringify(lines)}`,
            { cause: error },
        );
    }
    return lines;
}

/**
 * The test runner's PATH with every folder taken out that holds Node.js or npm (node.exe, npm.cmd,
 * npm), for a Bloom that should run as it does on a computer without Node.js, and so without Ace
 * by DAISY, which Bloom finds through npm. Give it to Bloom as IRelaunchChanges.path.
 */
export function pathWithoutNodeJs(): string {
    const pathVariable =
        Object.keys(process.env).find(
            (name) => name.toUpperCase() === "PATH",
        ) ?? "PATH";
    const programs = ["node.exe", "npm.cmd", "npm", "node"];
    return (process.env[pathVariable] ?? "")
        .split(Path.delimiter)
        .filter(
            (folder) =>
                folder.trim() !== "" &&
                !programs.some((program) =>
                    fs.existsSync(Path.join(folder.trim(), program)),
                ),
        )
        .join(Path.delimiter);
}

/**
 * The version of Ace by DAISY that aceByDaisyEnvironment installs. Pinned, so that what a test
 * expects of Ace's report changes only when someone moves this on, not whenever Ace publishes.
 */
export const kAceByDaisyVersion = "1.4.6";

/** The folder that holds the copy of Ace by DAISY the tests install, as a global npm prefix. */
function aceByDaisyFolder(): string {
    return Path.join(
        os.tmpdir(),
        `bloom-e2e-ace-by-daisy-${kAceByDaisyVersion}`,
    );
}

/** Microsoft Edge, which Windows always has, for Ace by DAISY to check the ePUB's pages in. */
function findEdge(): string {
    const candidates = [
        process.env["ProgramFiles(x86)"],
        process.env.ProgramFiles,
    ]
        .filter((folder): folder is string => !!folder)
        .map((folder) =>
            Path.join(folder, "Microsoft", "Edge", "Application", "msedge.exe"),
        );
    const edge = candidates.find((candidate) => fs.existsSync(candidate));
    if (!edge)
        throw new Error(
            `Ace by DAISY needs a browser to check the ePUB in, and Microsoft Edge is not at any of ${candidates.join(", ")}.`,
        );
    return edge;
}

/**
 * Install Ace by DAISY (kAceByDaisyVersion) where only the tests use it, unless an earlier run
 * already did, and return the environment that makes a Bloom find and run it. Give that to Bloom
 * as IRelaunchChanges.environment.
 *
 * Bloom finds Ace in the global node_modules folder that `npm root -g` names
 * (AccessibilityCheckApi.FindAceByDaisyOrTellUser), and npm takes that folder from
 * NPM_CONFIG_PREFIX. So Bloom looks for Ace just as it does on a person's computer, while the
 * developer's own global packages stay as they are.
 *
 * Ace checks the ePUB's pages in a browser it starts through Puppeteer, which would download one
 * of its own when Ace is installed. That download is left out, and PUPPETEER_EXECUTABLE_PATH gives
 * Ace Microsoft Edge instead, which is on every Windows computer.
 *
 * The first install downloads Ace from npm and takes a few minutes; later runs reuse it.
 */
export function aceByDaisyEnvironment(): Record<string, string> {
    const folder = aceByDaisyFolder();
    const aceScript = Path.join(
        folder,
        "node_modules",
        "@daisy",
        "ace",
        "bin",
        "ace.js",
    );
    if (!fs.existsSync(aceScript)) {
        // Install beside the final folder and move it into place in one rename, so that the folder
        // exists only once it is complete. Two runs on one computer may both get here before
        // either has finished: the first rename wins, and the other run's rename fails because the
        // folder is there, so that run uses the first run's copy and never replaces a copy that a
        // Bloom may already be running.
        const installing = `${folder}-installing-${process.pid}`;
        fs.rmSync(installing, { recursive: true, force: true });
        fs.mkdirSync(installing, { recursive: true });
        try {
            execSync(
                `npm install --prefix "${installing}" --no-audit --no-fund @daisy/ace@${kAceByDaisyVersion}`,
                {
                    env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: "true" },
                    stdio: "pipe",
                    timeout: slowed(600000),
                },
            );
            try {
                fs.renameSync(installing, folder);
            } catch (error) {
                if (!fs.existsSync(aceScript)) throw error;
            }
        } finally {
            fs.rmSync(installing, { recursive: true, force: true });
        }
        if (!fs.existsSync(aceScript))
            throw new Error(
                `Installing Ace by DAISY ${kAceByDaisyVersion} left no ${aceScript}.`,
            );
    }
    return {
        NPM_CONFIG_PREFIX: folder,
        PUPPETEER_EXECUTABLE_PATH: findEdge(),
    };
}

/**
 * The file whose existence says that a test's Bloom is using the folder of Ace by DAISY reports,
 * and whose content is the process id of the test runner that holds it.
 */
const ACE_REPORTS_LOCK = Path.join(
    os.tmpdir(),
    "bloom-e2e-daisy-ace-reports.lock",
);

/** Whether a process with this id is still running. */
function isProcessRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

/** Take ACE_REPORTS_LOCK if nobody holds it, and say whether this process now holds it. */
function tryToTakeAceReportsLock(): boolean {
    try {
        fs.writeFileSync(ACE_REPORTS_LOCK, String(process.pid), { flag: "wx" });
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    // A runner that was killed while it held the lock never released it.
    const holder = Number(fs.readFileSync(ACE_REPORTS_LOCK, "utf8"));
    if (holder && !isProcessRunning(holder)) {
        fs.rmSync(ACE_REPORTS_LOCK, { force: true });
    }
    return false;
}

/**
 * Wait until no other test on this computer uses the folder of Ace by DAISY reports, and keep it
 * until the returned function is called.
 *
 * Bloom empties that folder (daisy-ace-reports in the temp folder,
 * AccessibilityCheckApi.MakeAceByDaisyReport) each time it makes a report, and every test's Bloom
 * shares it unless the test gives Bloom a temp folder of its own. A test run uses one worker, so
 * within a run tests never overlap, but two runs on one computer (two worktrees, or two runs of
 * one spec) can: one run's Bloom would then empty the folder while the other's is making or
 * showing its report. So a test holds this from before it asks for a report until it has read it.
 */
export async function holdAceReportsFolder(): Promise<() => void> {
    await expect
        .poll(() => tryToTakeAceReportsLock(), {
            // Another run's Ace report can take a few minutes.
            timeout: slowed(900000),
            intervals: [1000],
            message: `Another test run kept the Ace by DAISY reports folder (${ACE_REPORTS_LOCK}) for 15 minutes.`,
        })
        .toBe(true);
    return () => {
        try {
            if (
                Number(fs.readFileSync(ACE_REPORTS_LOCK, "utf8")) ===
                process.pid
            )
                fs.rmSync(ACE_REPORTS_LOCK, { force: true });
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
    };
}

/** One violation in Ace by DAISY's report, as the report's table of violations lists it. */
export interface IAceViolation {
    /** The rule the ePUB broke, such as "image-alt". */
    rule: string;
    /** "critical", "serious", "moderate" or "minor". */
    impact: string;
    /**
     * The rule set the report files it under: "wcag2a" for WCAG 2.0 A, "EPUB", "best-practice",
     * "other" and so on.
     */
    ruleset: string;
    /** The ePUB file it is in, such as "content/1.xhtml". */
    file: string;
    /** The element it is about, as markup, or "" when it is about the whole file. */
    html: string;
}

/**
 * The frame of the Ace by DAISY tab that shows Ace's report, once the tab has one (it does when
 * openAceByDaisyTab answered 200), with the report's own script run.
 */
export async function getAceByDaisyReport(checker: Page): Promise<Frame> {
    const reportFrame = checker.locator("#daisyChecks #report iframe");
    await reportFrame.waitFor({ state: "attached", timeout: slowed(30000) });
    const frame = await (await reportFrame.elementHandle())!.contentFrame();
    if (!frame) throw new Error("The Ace by DAISY tab's report has no frame.");
    await frame.waitForFunction(
        () =>
            Array.isArray(
                (window as unknown as { violations?: unknown }).violations,
            ),
        undefined,
        { timeout: slowed(30000) },
    );
    return frame;
}

/**
 * Every violation that Ace by DAISY's report lists. The report keeps them in its own script, from
 * which it fills its table of violations a page at a time, so this reads them there rather than
 * from the table, which shows only one page.
 */
export async function getAceByDaisyViolations(
    report: Frame,
): Promise<IAceViolation[]> {
    return report.evaluate(() =>
        (
            window as unknown as {
                violations: {
                    rule: string;
                    impact: string;
                    applicableRulesetTag: string;
                    file: string;
                    html?: string;
                }[];
            }
        ).violations.map((violation) => ({
            rule: violation.rule,
            impact: violation.impact,
            ruleset: violation.applicableRulesetTag,
            file: violation.file,
            // The report keeps the markup escaped, for its table.
            html: unescape(violation.html ?? ""),
        })),
    );
}

/** One picture in the ePUB, as Ace by DAISY's report lists it on its Images tab. */
export interface IAceImage {
    /** The picture's file in the report's copy of the ePUB, such as "data/content/images/a.png". */
    src: string;
    /** Its alternative text, or undefined when it has none. */
    alt: string | undefined;
}

/**
 * Every picture that Ace by DAISY found in the ePUB, in the order of the report's table of images
 * (the Images tab), which lists them all on one page.
 */
export async function getAceByDaisyImages(report: Frame): Promise<IAceImage[]> {
    return report.locator("#image-table tbody tr").evaluateAll((rows) =>
        rows.map((row) => {
            const cells = (row as HTMLTableRowElement).cells;
            const altCell = cells[1] as HTMLElement;
            return {
                src: cells[0].querySelector("a")?.getAttribute("href") ?? "",
                alt: altCell.classList.contains("missing")
                    ? undefined
                    : altCell.innerText.trim(),
            };
        }),
    );
}

/**
 * The report's summary of violations, as a reader sees it at the top of the report: for each rule
 * set (the summary's row, such as "WCAG 2.0 A"), the number of violations of each impact (its
 * columns, such as "critical").
 */
export async function getAceByDaisySummary(
    report: Frame,
): Promise<Record<string, Record<string, number>>> {
    return report.evaluate(() => {
        const table = document.getElementById(
            "violations-summary-stats-table",
        ) as HTMLTableElement;
        const impacts = Array.from(table.tHead!.rows[0].cells)
            .slice(1)
            .map((cell) => cell.innerText.trim().toLowerCase());
        const summary: Record<string, Record<string, number>> = {};
        for (const row of Array.from(table.tBodies[0].rows)) {
            const counts: Record<string, number> = {};
            Array.from(row.cells)
                .slice(1)
                .forEach((cell, i) => {
                    counts[impacts[i]] = Number(cell.innerText.trim());
                });
            summary[row.cells[0].innerText.trim()] = counts;
        }
        return summary;
    });
}

/** The checks of the checker's "Accessibility Checklist" tab that Bloom makes itself (checkItem.tsx). */
export type AutomaticCheck =
    | "audioForAllText"
    | "descriptionsForAllImages"
    | "audioForAllImageDescriptions";

/** Every automatic check of the "Accessibility Checklist" tab, in the order the tab lists them. */
export const kAutomaticChecks: AutomaticCheck[] = [
    "audioForAllText",
    "descriptionsForAllImages",
    "audioForAllImageDescriptions",
];

/** One problem that an automatic check lists, as AccessibilityCheckers.cs words it. */
export interface ICheckProblem {
    /** What is wrong and on which page, such as "Some text is missing a recording on page 3". */
    message: string;
    /** The text that the problem is about, or "" when the check names none. */
    problemText: string;
}

/** What one automatic check shows once Bloom has answered it. */
export interface ICheckResult {
    /** "passed", "failed" or "unknown" (Bloom's answer was an error). */
    result: string;
    problems: ICheckProblem[];
}

/**
 * Click the checker's "Accessibility Checklist" tab, the way a person does, found by its label in
 * Bloom's UI language, and wait until it is selected. The checker opens on it, so the click
 * changes nothing then.
 */
export async function openAccessibilityChecklistTab(
    checker: Page,
): Promise<void> {
    const label = await getUiString(
        checker,
        "AccessibilityCheck.Checklist",
        "Accessibility Checklist",
    );
    const tab = checker.getByRole("tab", { name: label, exact: true });
    await tab.click();
    await expect(
        tab,
        `The checker's "${label}" tab should be selected after a click.`,
    ).toHaveAttribute("aria-selected", "true", { timeout: slowed(15000) });
}

/**
 * Wait until every automatic check of the "Accessibility Checklist" tab has Bloom's answer, and
 * return what each shows. A check shows "pending" until Bloom answers it. The tab must be showing
 * (openAccessibilityChecklistTab).
 */
export async function readAutomaticCheckResults(
    checker: Page,
): Promise<Record<AutomaticCheck, ICheckResult>> {
    const read = () =>
        Promise.all(
            kAutomaticChecks.map(async (check) => {
                const item = checker.getByTestId(`a11y-check-${check}`);
                await expect(
                    item,
                    `The Accessibility Checklist tab shows no "${check}" check.`,
                ).toBeVisible({ timeout: slowed(15000) });
                return item.evaluate((li) => ({
                    result:
                        ["passed", "failed", "unknown", "pending"].find((c) =>
                            li.classList.contains(c),
                        ) ?? "",
                    problems: Array.from(
                        li.querySelectorAll(":scope > ul > li"),
                    ).map((problem) => {
                        const quote = problem.querySelector("blockquote");
                        const quoted = (
                            (quote as HTMLElement | null)?.innerText ?? ""
                        ).trim();
                        const whole = (
                            (problem as HTMLElement).innerText ?? ""
                        ).trim();
                        return {
                            message: (quoted
                                ? whole.slice(0, whole.lastIndexOf(quoted))
                                : whole
                            ).trim(),
                            problemText: quoted,
                        };
                    }),
                }));
            }),
        );
    let results: ICheckResult[] = [];
    await expect
        .poll(
            async () => {
                results = await read();
                return results.every((r) => r.result && r.result !== "pending");
            },
            {
                timeout: slowed(60000),
                message:
                    "Bloom never answered every automatic accessibility check.",
            },
        )
        .toBe(true);
    return Object.fromEntries(
        kAutomaticChecks.map((check, i) => [check, results[i]]),
    ) as Record<AutomaticCheck, ICheckResult>;
}
