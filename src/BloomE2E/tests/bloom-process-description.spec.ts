// When the fixture gives up waiting for Bloom's shell document (findShellPage in
// fixtures/bloomTest.ts), its error says what Bloom's process was doing, from describeBloomProcess
// in fixtures/launchBloom.ts, so that a failure tells a Bloom still starting from one that never got
// there. That wait gives up only rarely, so this spec checks the description of a Bloom that is up;
// bloom-process-description-exited.spec.ts checks it for a process that has exited. It is
// infrastructure, so it has no "[Test Case ID N]" tag.

import { expect, test } from "../fixtures/bloomTest";
import { describeBloomProcess } from "../fixtures/launchBloom";

test.use({
    collectionSpec: { name: "bloom-process-description", languages: ["en"] },
});

test("describes a running Bloom: alive, its WebView2, its server and its shell page", async ({
    bloomApp,
}) => {
    const description = await describeBloomProcess(bloomApp);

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
