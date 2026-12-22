// What Bloom does when the WebView2 process that shows its workspace dies (BL-17612): nothing in the
// window can work again, so Bloom reports it as a fatal problem and closes. Under --e2e Bloom writes
// a fatal problem to its log in place of showing its dialog (FatalExceptionHandler).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { readBloomLogLines } from "../helpers/bloomLog";

test.use({
    collectionSpec: { name: "dead-browser", languages: ["en"] },
});

test("when the process that shows the workspace dies, Bloom reports a fatal problem that says so", async ({
    bloomApp,
    page,
}) => {
    const fatalProblems = () =>
        readBloomLogLines(bloomApp)
            .join("\n")
            .match(/Fatal error during e2e run[\s\S]{0,400}/g) ?? [];
    expect(
        fatalProblems(),
        "test setup: Bloom should have no fatal problem before its browser dies",
    ).toEqual([]);

    // Chromium never answers this command, since the process that would answer is the one that dies.
    const session = await page.context().newCDPSession(page);
    void session.send("Page.crash").catch(() => undefined);

    await expect
        .poll(() => fatalProblems().join("\n"), {
            message:
                "Bloom never reported that the process behind its workspace had died",
            timeout: slowed(30000),
        })
        .toContain("RenderProcessExited");

    // Give the fixture a Bloom that works to finish with.
    await bloomApp.restart();
});
