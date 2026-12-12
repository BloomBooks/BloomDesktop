import { expect, type Page } from "@playwright/test";
import type { IProblemDialogWatcher } from "../fixtures/problemDialogWatcher";
import {
    closeReactDialog,
    isDroppedConnection,
    type NoticeCloseSource,
} from "./api";
import { clickBookTile } from "./collection";
import { slowed } from "../fixtures/slowMode";

/** Every page of Bloom's browser but DevTools, which is where a problem dialog may show. */
export function bloomPages(page: Page): Page[] {
    const browser = page.context().browser();
    const pages = browser
        ? browser.contexts().flatMap((c) => c.pages())
        : page.context().pages();
    return pages.filter((p) => !p.url().startsWith("devtools://"));
}

/**
 * The text of every Bloom notify/problem dialog showing in any page of Bloom's browser, each with
 * its runs of white space made one space.
 */
export async function readProblemDialogs(page: Page): Promise<string[]> {
    const texts: string[] = [];
    for (const candidate of bloomPages(page)) {
        try {
            const dialogs = candidate.locator(
                ".problem-dialog .dialog-content",
            );
            for (const text of await dialogs.allInnerTexts())
                texts.push(text.replace(/\s+/g, " ").trim());
        } catch (error) {
            // A page that closed while we asked is not a dialog; any other failure is real.
            if (candidate.isClosed()) continue;
            throw error;
        }
    }
    return texts;
}

/**
 * Wait for Bloom's report dialog (ReportDialog.tsx), the one that gathers a problem report, to show
 * its form, and return the page of Bloom's browser that it shows in: a React dialog
 * (ReactDialog.cs) is a page of its own.
 */
export async function waitForReportDialogPage(page: Page): Promise<Page> {
    let dialogPage: Page | undefined;
    await expect
        .poll(
            async () => {
                for (const candidate of bloomPages(page)) {
                    const count = await candidate
                        .locator(".problem-dialog .what_were_you_doing")
                        .count()
                        // A page that closed or navigated while we asked is not the dialog.
                        .catch(() => 0);
                    if (count > 0) {
                        dialogPage = candidate;
                        return true;
                    }
                }
                return false;
            },
            {
                timeout: slowed(60000),
                message: "Bloom's Report a Problem dialog never showed",
            },
        )
        .toBe(true);
    return dialogPage!;
}

/** One button at the foot of a Bloom problem dialog. */
export interface IProblemDialogButton {
    /** Its data-testid (a BloomButton's l10n key, e.g. "Common.Close"), or "" when it has none. */
    testId: string;
    /** Its id, e.g. "errorReportButton" for a notify dialog's Report button, or "". */
    id: string;
    /** What it says, as shown. */
    text: string;
}

/** What one of Bloom's problem dialogs shows, read from its own page. */
export interface IProblemDialogShown {
    /**
     * "notify" for the small dialog that only tells the user something (NotifyDialog.tsx),
     * "report" for the one that gathers a problem report (ReportDialog.tsx).
     */
    kind: "notify" | "report";
    /** The coloured title bar's text. */
    title: string;
    /**
     * A notify dialog's message, or a report dialog's heading (what went wrong), with runs of white
     * space made one space. "" until the dialog has it.
     */
    message: string;
    /** The buttons at its foot, in document order. */
    buttons: IProblemDialogButton[];
    /**
     * Whether every button at its foot lies inside the dialog's window, so that a long message
     * has not pushed one out of reach.
     */
    buttonsInsideWindow: boolean;
}

interface IFoundProblemDialog {
    page: Page;
    shown: IProblemDialogShown;
}

async function findProblemDialogsShown(
    page: Page,
): Promise<IFoundProblemDialog[]> {
    const found: IFoundProblemDialog[] = [];
    for (const candidate of bloomPages(page)) {
        let shown: IProblemDialogShown[];
        try {
            shown = await candidate.evaluate(() =>
                Array.from(document.querySelectorAll(".problem-dialog")).map(
                    (dialog) => {
                        const tidy = (text: string | null | undefined) =>
                            (text ?? "").replace(/\s+/g, " ").trim();
                        const notifyContent =
                            dialog.querySelector(".dialog-content");
                        const heading = dialog.querySelector(".report-heading");
                        const buttons = Array.from(
                            dialog.querySelectorAll(
                                ".MuiDialogActions-root button",
                            ),
                        ) as HTMLElement[];
                        return {
                            kind: notifyContent
                                ? ("notify" as const)
                                : ("report" as const),
                            title: tidy(
                                dialog.querySelector(".dialog-title")
                                    ?.textContent,
                            ),
                            // innerText, so that a <br> in the message reads as a space.
                            message: tidy(
                                (
                                    (notifyContent ??
                                        heading) as HTMLElement | null
                                )?.innerText,
                            ),
                            buttons: buttons.map((b) => ({
                                testId: b.getAttribute("data-testid") ?? "",
                                id: b.id,
                                text: tidy(b.textContent),
                            })),
                            buttonsInsideWindow: buttons.every((b) => {
                                const box = b.getBoundingClientRect();
                                return (
                                    box.width > 0 &&
                                    box.height > 0 &&
                                    box.top >= 0 &&
                                    box.left >= 0 &&
                                    box.bottom <= window.innerHeight &&
                                    box.right <= window.innerWidth
                                );
                            }),
                        };
                    },
                ),
            );
        } catch (error) {
            // A page that closed or navigated while we asked is not a dialog.
            if (candidate.isClosed()) continue;
            if (/context was destroyed|Target closed/i.test(String(error)))
                continue;
            throw error;
        }
        for (const one of shown) found.push({ page: candidate, shown: one });
    }
    return found;
}

/** What every Bloom problem dialog showing in any page of Bloom's browser shows. */
export async function readProblemDialogsShown(
    page: Page,
): Promise<IProblemDialogShown[]> {
    return (await findProblemDialogsShown(page)).map((f) => f.shown);
}

/**
 * Close the Report a Problem dialog that waitForReportDialogPage found, and wait until it is gone:
 * its page closed, or the page no longer holds the dialog. A failure to look in a page that is
 * still open fails at once rather than passing for a closed dialog.
 */
export async function closeReportDialog(
    page: Page,
    dialogPage: Page,
): Promise<void> {
    await closeReactDialog(page);
    await expect
        .poll(
            async () => {
                if (dialogPage.isClosed()) return true;
                const count = await dialogPage
                    .locator(".problem-dialog")
                    .count()
                    .catch((error: unknown) => {
                        // The page closing while we looked is the dialog going away.
                        if (dialogPage.isClosed()) return 0;
                        throw error;
                    });
                return count === 0;
            },
            {
                timeout: slowed(30000),
                message: "the Report a Problem dialog should close",
            },
        )
        .toBe(true);
}

/** Whether a process with this id is still running. */
function isProcessRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

/**
 * Do something that is expected to make Bloom show exactly one of its problem dialogs, close that
 * dialog the way its own Close button does, and return what it showed once it had its whole
 * content. Never presses Submit, which sends a report to Bloom's servers. Bloom shows the dialog
 * modally on the thread that raised it, which is often the thread that answers the action's
 * request, so the action is started but not awaited until the dialog has gone. The problem dialog
 * watcher is paused meanwhile, since the test raises this dialog on purpose.
 *
 * A request that a page of Bloom's browser makes after the dialog is raised may wait for the
 * dialog, holding one of the connections that the dialog needs for its message (see
 * helpers/api.ts). After a tab switch Bloom's own pages leave only one connection free, so a
 * dialog raised by a tab switch may never get its message: raise such a dialog with clickTab, and
 * wait for the tab afterwards. Let the tab that shows before the switch finish loading first, or its
 * own unanswered requests can take every connection (fake-error-reports.spec.ts,
 * switchToLoadedCollectionsTab).
 *
 * `bloomQuitsWithPid` is the process id of a Bloom that is expected to quit once the dialog is
 * closed, as it does after a fatal problem; this then waits for that process to end, and the
 * action may fail, since its Bloom is gone.
 */
export async function doThroughOneProblemDialog(
    page: Page,
    problemDialogWatcher: IProblemDialogWatcher,
    action: () => Promise<unknown>,
    bloomQuitsWithPid?: number,
): Promise<IProblemDialogShown> {
    return throughOneProblemDialog(
        page,
        problemDialogWatcher,
        action,
        !!bloomQuitsWithPid,
        async ({ page: dialogPage, shown }) => {
            // Closed through the dialog's own page, which stays open when the action's page does
            // not (the Choose Collection dialog closes as it opens a collection).
            if (!bloomQuitsWithPid) {
                await closeReactDialog(dialogPage);
                await waitForProblemDialogToGo(dialogPage, shown);
                return shown;
            }
            expect(
                isProcessRunning(bloomQuitsWithPid),
                `Bloom (process ${bloomQuitsWithPid}) is still running while its "${shown.title}" dialog shows`,
            ).toBe(true);
            // Bloom quits as soon as the dialog closes, which may be before it answers: a dropped
            // connection is all that may go wrong with the close. Any other failure (an error
            // status, no Bloom listening) means the close did not happen.
            await closeReactDialog(dialogPage).catch((error: unknown) => {
                if (!isDroppedConnection(error)) throw error;
            });
            await expect
                .poll(() => isProcessRunning(bloomQuitsWithPid), {
                    timeout: slowed(30000),
                    message: `Bloom (process ${bloomQuitsWithPid}) should quit once its "${shown.title}" dialog was closed`,
                })
                .toBe(false);
            return shown;
        },
    );
}

/**
 * Do something that is expected to make Bloom show exactly one notice (NotifyDialog.tsx), and press
 * the button of its that sends `closeSource` (see closeReactDialog): Report, or an extra button such
 * as Retry. The button is pressed from Node, as closeReactDialog closes a dialog, because a request
 * from one of Bloom's pages can wait for a connection that never comes free while the notice holds
 * Bloom's UI thread.
 *
 * Bloom runs what the button asks for (the Report a Problem dialog, the extra button's action)
 * before it lets go of the notice, so the notice's page stays, hidden, until that has ended.
 * `followUp` deals with what Bloom shows next, such as closing the dialog that the button opened,
 * and this waits for the notice's page to lose it only once `followUp` is done. Returns what the
 * notice showed and what `followUp` returned. The problem dialog watcher is paused meanwhile,
 * since the test raises these dialogs on purpose.
 */
export async function pressNoticeButtonOfOneProblemDialog<T>(
    page: Page,
    problemDialogWatcher: IProblemDialogWatcher,
    action: () => Promise<unknown>,
    closeSource: NoticeCloseSource,
    followUp: () => Promise<T>,
): Promise<{ shown: IProblemDialogShown; followed: T }> {
    return throughOneProblemDialog(
        page,
        problemDialogWatcher,
        action,
        false,
        async ({ page: noticePage, shown }) => {
            expect(shown.kind, `the dialog that said "${shown.message}"`).toBe(
                "notify",
            );
            await closeReactDialog(page, closeSource);
            const followed = await followUp();
            await waitForProblemDialogToGo(noticePage, shown);
            return { shown, followed };
        },
    );
}

/**
 * Start `action`, which is expected to make Bloom show exactly one problem dialog, wait until that
 * dialog has its whole content, let `deal` deal with it, and then wait for the action to end. Bloom
 * shows the dialog modally on the thread that raised it, which is often the thread that answers the
 * action's request, so the action is not awaited until `deal` is done. An action that fails fails
 * this too, unless `actionMayFail`, as it may when the dialog's Bloom quits. The problem dialog
 * watcher is paused meanwhile, since the test raises this dialog on purpose.
 */
async function throughOneProblemDialog<T>(
    page: Page,
    problemDialogWatcher: IProblemDialogWatcher,
    action: () => Promise<unknown>,
    actionMayFail: boolean,
    deal: (found: IFoundProblemDialog) => Promise<T>,
): Promise<T> {
    const resumeWatcher = await problemDialogWatcher.pause();
    try {
        let actionError: unknown;
        let actionFailed = false;
        const acted = action().catch((error: unknown) => {
            actionFailed = true;
            actionError = error;
        });
        const found = await waitForOneReadyProblemDialog(page, () => {
            if (actionFailed && !actionMayFail) throw actionError;
        });
        const result = await deal(found);
        await acted;
        if (actionFailed && !actionMayFail)
            throw new Error(
                `The action failed after Bloom's dialog said "${found.shown.message}": ${String(actionError)}`,
                { cause: actionError },
            );
        return result;
    } finally {
        resumeWatcher();
    }
}

/**
 * Whether a problem dialog has its whole content: its title, its message and its buttons. A report
 * dialog asks Bloom for its heading after it opens. In a UI language other than English, the title
 * and labels show in English until their translations arrive, so a test that checks them pins the
 * UI language.
 */
function hasWholeContent(shown: IProblemDialogShown): boolean {
    return (
        shown.title !== "" &&
        shown.message !== "" &&
        shown.buttons.length > 0 &&
        shown.buttons.every((b) => b.text !== "")
    );
}

/**
 * Wait until Bloom shows exactly one problem dialog of `kind` (of any kind when it is not given),
 * and it has its whole content, and return it with the page that it shows in. `checkAction` runs on
 * each look, so that an action that failed meanwhile fails the wait at once by throwing.
 */
async function waitForOneReadyProblemDialog(
    page: Page,
    checkAction: () => void,
    kind?: IProblemDialogShown["kind"],
): Promise<IFoundProblemDialog> {
    let found: IFoundProblemDialog[] = [];
    // Polling what the dialogs show, so that a failure says what each one showed.
    await expect
        .poll(
            async () => {
                checkAction();
                found = (await findProblemDialogsShown(page)).filter(
                    (f) => !kind || f.shown.kind === kind,
                );
                return found.length === 1 && hasWholeContent(found[0].shown)
                    ? found.length
                    : found.map((f) => f.shown);
            },
            {
                timeout: slowed(60000),
                message: `Bloom should show exactly one ${kind ?? "problem"} dialog, with its whole content`,
            },
        )
        .toBe(1);
    return found[0];
}

/** Wait until the problem dialog that showed `shown` in `dialogPage` has gone from that page. */
async function waitForProblemDialogToGo(
    dialogPage: Page,
    shown: IProblemDialogShown,
): Promise<void> {
    await expect
        .poll(
            async () =>
                dialogPage.isClosed() ||
                (await dialogPage
                    .locator(".problem-dialog")
                    .count()
                    // A page that closed or navigated no longer shows the dialog.
                    .catch(() => 0)) === 0,
            {
                timeout: slowed(30000),
                message: `the dialog that said "${shown.message}" never closed`,
            },
        )
        .toBe(true);
}

/**
 * Wait for Bloom's Report a Problem dialog (ReportDialog.tsx) to show with its whole content, read
 * what it shows, close it the way its Close button does (never Submit, which sends a report to
 * Bloom's servers), wait until it has gone, and return what it showed. Another problem dialog may be
 * showing meanwhile, such as the notice whose Report button opened this one.
 */
export async function readAndCloseReportDialog(
    page: Page,
): Promise<IProblemDialogShown> {
    const report = await waitForOneReadyProblemDialog(
        page,
        () => undefined,
        "report",
    );
    await closeReportDialog(page, report.page);
    return report.shown;
}

/**
 * Click a book's tile in the Collections tab when selecting it is expected to raise exactly one
 * Bloom notify dialog, as reading a damaged book does. Waits for that dialog, closes it, waits for
 * the selection to finish, and returns the dialog's text. The problem dialog watcher is paused
 * meanwhile, since the test raises this dialog on purpose.
 */
export async function clickBookTileThroughOneProblemDialog(
    page: Page,
    problemDialogWatcher: IProblemDialogWatcher,
    bookId: string,
): Promise<string> {
    const shown = await doThroughOneProblemDialog(
        page,
        problemDialogWatcher,
        () => clickBookTile(page, bookId),
    );
    return shown.message;
}
