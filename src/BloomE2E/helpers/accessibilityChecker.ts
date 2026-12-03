// The Bloom Accessibility Checker: the window that the ePUB screen's "Accessibility Checker" link
// opens (AccessibilityCheckWindow.cs), with its tabs, one of which runs Ace by DAISY on the book's
// ePUB (daisyChecks.tsx, AccessibilityCheckApi.MakeAceByDaisyReport).
//
// The window is a form of its own that hosts a React page (ReactControl.cs). That page is one of
// Bloom's browser's pages, so CDP reads it, as it does Bloom's message boxes.

import { expect, type Page } from "@playwright/test";
import * as fs from "fs";
import * as Path from "path";
import { getUiString } from "./api";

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
                timeout: 30000,
                message:
                    'The "Accessibility Checker" link never opened the Bloom Accessibility Checker.',
            },
        )
        .toBe(true);
    await checker!
        .getByRole("tab")
        .first()
        .waitFor({ state: "visible", timeout: 30000 });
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
        { timeout: 240000 },
    );
    await tab.click();
    await expect(
        tab,
        `The checker's "${label}" tab should be selected after a click.`,
    ).toHaveAttribute("aria-selected", "true", { timeout: 15000 });
    await checker
        .locator(ACE_LOG)
        .waitFor({ state: "attached", timeout: 15000 });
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
    timeoutMs = 60000,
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
    ).toHaveAttribute("aria-selected", "true", { timeout: 15000 });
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
                ).toBeVisible({ timeout: 15000 });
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
                timeout: 60000,
                message:
                    "Bloom never answered every automatic accessibility check.",
            },
        )
        .toBe(true);
    return Object.fromEntries(
        kAutomaticChecks.map((check, i) => [check, results[i]]),
    ) as Record<AutomaticCheck, ICheckResult>;
}
