/* eslint-env node */
// Runs connectToBloom and saveCollectionSettings against stand-ins for Bloom's main window: headless
// Chromium pages with a workspace tab. Needs component-tester's Playwright and its Chromium.
//   node --test .claude/skills/run-bloom/driveCollectionSettings.test.mjs
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
    connectToBloom,
    saveCollectionSettings,
} from "./driveCollectionSettings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(
    path.join(
        here,
        "../../../src/BloomBrowserUI/react_components/component-tester/package.json",
    ),
)("playwright");

// Listens on `port`, or on a port that the system picks, and returns the port.
const listen = (server, host, port = 0) =>
    new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address().port));
    });

// The stand-in's CDP port is reached through a proxy that listens only on [::1], as the web view of
// a reopened Bloom workspace can.
test("connectToBloom finds Bloom when its CDP port listens only on [::1]", async () => {
    const probe = net.createServer();
    const chromePort = await listen(probe, "127.0.0.1");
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
        const cdpPort = await listen(proxy, "::1");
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

const shellWithSettingsDialog = `
    <div data-testid="workspace-tab-collection">Collections</div>
    <div role="dialog">
        <div role="tablist"><button role="tab" aria-selected="true">Languages</button></div>
        <button onclick="bloomRestart()">Restart</button>
    </div>`;

// Bloom takes collection/settings off while it reopens a collection, and a request for it then
// raises a modal "Cannot Find API Endpoint" box that blocks the reopening. The stand-in's Restart
// closes its shell page and opens a new one two seconds later; its HTTP server counts the requests
// for collection/settings, and answers them with settings so that a driver that asks returns at once.
test("saveCollectionSettings waits out a Restart without asking for collection/settings", async () => {
    let settingsRequests = 0;
    const bloomHttp = http.createServer((request, response) => {
        if (request.url === "/bloom/api/collection/settings")
            settingsRequests++;
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end('{"values":{}}');
    });
    // Bloom's CDP port is its HTTP port + 2: let the system pick the CDP port, and put the HTTP
    // stand-in two below it, trying again when that port is taken.
    let cdpPort;
    for (let i = 0; i < 20 && !cdpPort; i++) {
        const probe = net.createServer();
        const port = await listen(probe, "127.0.0.1");
        await new Promise((resolve) => probe.close(resolve));
        if (await listen(bloomHttp, "localhost", port - 2).catch(() => false))
            cdpPort = port;
    }
    let browser;
    try {
        assert.ok(cdpPort, "no free pair of ports");
        browser = await chromium.launch({
            args: [`--remote-debugging-port=${cdpPort}`],
        });
        let reopening = false;
        const context = await browser.newContext();
        await context.exposeFunction("bloomRestart", () => {
            reopening = true;
            setTimeout(() => oldShell.close().catch(() => {}), 100);
            setTimeout(async () => {
                const newShell = await context.newPage();
                // Before the shell shows, so a driver that finds it never sees reopening still set.
                reopening = false;
                await newShell.setContent(shellWithSettingsDialog);
            }, 2000);
        });
        const oldShell = await context.newPage();
        await oldShell.setContent(shellWithSettingsDialog);

        const bloom = await connectToBloom(cdpPort - 2);
        assert.equal(await saveCollectionSettings(bloom), "Restart");
        assert.equal(settingsRequests, 0);
        assert.equal(reopening, false, "it returned before the new shell came");
    } finally {
        bloomHttp.close();
        await browser?.close();
    }
});
