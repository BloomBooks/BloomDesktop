// describeBloomProcess (fixtures/launchBloom.ts) of a process that has exited, on ports where
// nothing answers: what the error of a wait on a Bloom that died says. It needs no Bloom, so it
// uses Playwright's own test rather than the fixture that launches one;
// bloom-process-description.spec.ts checks the description of a Bloom that is up. It is
// infrastructure, so it has no "[Test Case ID N]" tag.

import { expect, test } from "@playwright/test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { describeBloomProcess } from "../fixtures/launchBloom";

test("describes a process that has exited, and ports where nothing answers", async () => {
    const exited = spawn(process.execPath, ["-e", ""]);
    const bloomPid = exited.pid!;
    await new Promise((resolve) => exited.on("exit", resolve));
    const freePort = await portWhereNothingListens();

    const description = await describeBloomProcess({
        bloomPid,
        httpPort: freePort,
        cdpPort: freePort,
    });

    expect(description).toContain(
        `Bloom's process (pid ${bloomPid}): it has exited.`,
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
