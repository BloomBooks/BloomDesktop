/* eslint-env node */
// Runs connectToBloom against a stand-in for Bloom's main window: a headless Chromium page with a
// workspace tab, whose CDP port is reached through a proxy that listens only on [::1], as the web
// view of a reopened Bloom workspace can. Needs component-tester's Playwright and its Chromium.
//   node --test .claude/skills/run-bloom/driveCollectionSettings.test.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { connectToBloom } from "./driveCollectionSettings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(
    path.join(
        here,
        "../../../src/BloomBrowserUI/react_components/component-tester/package.json",
    ),
)("playwright");

// Listens on a port that the system picks, and returns that port.
const listenOnFreePort = (server, host) =>
    new Promise((resolve, reject) => {
        server.on("error", reject);
        server.listen(0, host, () => resolve(server.address().port));
    });

test("connectToBloom finds Bloom when its CDP port listens only on [::1]", async () => {
    const probe = net.createServer();
    const chromePort = await listenOnFreePort(probe, "127.0.0.1");
    await new Promise((resolve) => probe.close(resolve));
    const browser = await chromium.launch({
        args: [`--remote-debugging-port=${chromePort}`],
    });
    const proxy = net.createServer((client) => {
        const upstream = net.connect(chromePort, "127.0.0.1");
        client.pipe(upstream).pipe(client);
        upstream.on("error", () => client.destroy());
        client.on("error", () => upstream.destroy());
    });
    try {
        const page = await browser.newPage();
        await page.setContent(
            '<div data-testid="workspace-tab-edit">Edit</div>',
        );
        const cdpPort = await listenOnFreePort(proxy, "::1");
        await assert.rejects(
            fetch(`http://127.0.0.1:${cdpPort}/json/version`),
            "the stand-in must not answer on 127.0.0.1",
        );

        const started = Date.now();
        const bloom = await connectToBloom(cdpPort - 2);
        try {
            assert.equal(
                await bloom.page
                    .locator('[data-testid^="workspace-tab-"]')
                    .innerText(),
                "Edit",
            );
            assert.ok(
                Date.now() - started < 5000,
                "it should connect at once, not after retrying",
            );
        } finally {
            await bloom.browser.close().catch(() => {});
        }
    } finally {
        proxy.close();
        await browser.close();
    }
});
