// When the fixture gives up waiting for Bloom's shell document (findShellPage in
// fixtures/bloomTest.ts), its error says what Bloom's process was doing, from describeBloomProcess
// in fixtures/launchBloom.ts, so that a failure tells a Bloom still starting from one that never got
// there. That wait gives up only rarely, so this spec checks the description itself: of a Bloom
// that is up, and of a process that has exited. It is infrastructure, so it has no
// "[Test Case ID N]" tag.

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { expect, test } from "../fixtures/bloomTest";
import { describeBloomProcess } from "../fixtures/launchBloom";

test.use({
    collectionSpec: { name: "bloom-process-description", languages: ["en"] },
});

test("describes a running Bloom: alive, its WebView2, its server and its shell page", async ({
    bloomApp,
}) => {
    const description = await describeBloomProcess({
        pid: bloomApp.bloomPid,
        httpPort: bloomApp.httpPort,
        cdpPort: bloomApp.cdpPort,
    });

    expect(description).toContain(
        `Bloom's process (pid ${bloomApp.bloomPid}): alive`,
    );
    expect(description).toMatch(/[1-9]\d* WebView2 child process/);
    expect(description).toContain(
        `answered common/instanceInfo as pid ${bloomApp.bloomPid}`,
    );
    // The CDP endpoint's own list holds the page that the fixture attached to.
    expect(description).toContain(`page ${bloomApp.page.url()}`);
});

test("describes a process that has exited, and ports where nothing answers", async () => {
    const exited = spawn(process.execPath, ["-e", ""]);
    const pid = exited.pid!;
    await new Promise((resolve) => exited.on("exit", resolve));
    const freePort = await portWhereNothingListens();

    const description = await describeBloomProcess({
        pid,
        httpPort: freePort,
        cdpPort: freePort,
    });

    expect(description).toContain(
        `Bloom's process (pid ${pid}): it has exited.`,
    );
    expect(description).not.toContain("Its visible windows");
    expect(description).toContain(
        `Its HTTP server on port ${freePort}: did not answer common/instanceInfo`,
    );
    expect(description).toMatch(
        new RegExp(`127\\.0\\.0\\.1:${freePort} lists: \\(it did not answer`),
    );
});

/** A port that nothing listens on: one that the system just handed out and that is closed again. */
async function portWhereNothingListens(): Promise<number> {
    const server = createServer();
    await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
    );
    const port = (server.address() as { port: number }).port;
    await new Promise((resolve) => server.close(resolve));
    return port;
}
