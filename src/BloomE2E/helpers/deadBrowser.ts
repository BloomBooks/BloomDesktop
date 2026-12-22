// Kill the WebView2 process that shows a page, and check what Bloom does about it (BL-17612): with no
// person using it, as under --e2e, Bloom says why in its log and on standard error, and quits with no
// dialog (ReactControl.ReportDeadBrowserAndQuit).

import { expect, type Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import { readLogLines } from "./bloomLog";

/** Whether the process is still there. */
function isRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/**
 * Kill the process that shows `page`, a page of the Bloom with this process id and these logs, and
 * wait until that Bloom has quit with the reason in its log. A Bloom that opened a dialog would wait
 * in it, and would not quit.
 */
export async function expectBloomToQuitWhenBrowserDies(
    page: Page,
    bloomPid: number,
    logPaths: string[],
): Promise<void> {
    expect(
        isRunning(bloomPid),
        "test setup: Bloom should be running before its browser dies",
    ).toBe(true);
    // Chromium never answers this command, since the process that would answer is the one that dies.
    const session = await page.context().newCDPSession(page);
    void session.send("Page.crash").catch(() => undefined);

    await expect
        .poll(() => isRunning(bloomPid), {
            message: "Bloom should quit, with no dialog, when its browser dies",
            timeout: slowed(30000),
        })
        .toBe(false);
    expect(
        logPaths.flatMap(readLogLines).join("\n"),
        "Bloom's log should say why it quit",
    ).toContain(
        "A process of the WebView2 browser failed: RenderProcessExited",
    );
}
