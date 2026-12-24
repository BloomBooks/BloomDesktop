// Kill the WebView2 process that shows a page, and check what Bloom does about it (BL-17631): with no
// person using it, as under --e2e, Bloom says why in its log and on standard error, and quits with no
// dialog and exit code 1 (ReactControl.ReportDeadBrowserAndQuit).

import { expect } from "@playwright/test";
import type { IBloomApp } from "../fixtures/bloomTest";
import { bloomExitOf } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { readLogLines } from "./bloomLog";
import { isRunning } from "./updates";

/**
 * Kill the process that shows the page of this Bloom (the workspace's, or the Choose Collection
 * dialog's), and wait until that Bloom has quit with exit code 1, with the reason in its log and on
 * standard error. A Bloom that opened a dialog would wait in it, and would not quit.
 */
export async function expectBloomToQuitWhenBrowserDies(
    app: Pick<IBloomApp, "page" | "bloomPid" | "logPaths">,
): Promise<void> {
    expect(
        isRunning(app.bloomPid),
        "test setup: Bloom should be running before its browser dies",
    ).toBe(true);
    // Chromium never answers this command, since the process that would answer is the one that dies.
    const session = await app.page.context().newCDPSession(app.page);
    void session.send("Page.crash").catch(() => undefined);

    await expect
        .poll(() => bloomExitOf(app.bloomPid) !== undefined, {
            message: "Bloom should quit, with no dialog, when its browser dies",
            timeout: slowed(30000),
        })
        .toBe(true);
    const exit = bloomExitOf(app.bloomPid)!;
    expect(
        exit.code,
        `Bloom should tell whatever started it that it quit because of a problem. It wrote:\n${exit.output}`,
    ).toBe(1);
    expect(
        exit.output,
        "Bloom should say on standard error why it quit",
    ).toContain(
        "BLOOM_BROWSER_DIED A process of the WebView2 browser failed: RenderProcessExited",
    );
    expect(
        app.logPaths().flatMap(readLogLines).join("\n"),
        "Bloom's log should say why it quit",
    ).toContain(
        "A process of the WebView2 browser failed: RenderProcessExited",
    );
}
