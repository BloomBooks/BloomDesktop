import { expect, test } from "./playwrightTest";
import type { TestInfo } from "@playwright/test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
    saveDevServerRequestFailureReport,
    watchDevServerRequestFailures,
} from "./watchDevServerRequestFailures";

// Each test uses a context of its own, so that the requests it makes fail on purpose are not
// also reported by the fixture that watches the test's own `context`.
test.describe("watchDevServerRequestFailures", () => {
    test("reports a module request that fails after the page itself loaded, with diagnostics", async ({
        browser,
        baseURL,
    }) => {
        const context = await browser.newContext({ baseURL });
        const page = await context.newPage();
        await page.route("**/component-harness.tsx", (route) =>
            route.abort("connectionfailed"),
        );
        const watcher = watchDevServerRequestFailures(context, baseURL!);
        const harnessFailed = page.waitForEvent("requestfailed");

        await page.goto("/");
        await harnessFailed;
        const report = await watcher.stop();
        await context.close();

        expect(report).toContain("/component-harness.tsx (script)");
        expect(report).toContain("net::ERR_CONNECTION_FAILED");
        expect(report).toMatch(
            /raw TCP connect to 127\.0\.0\.1:5183: connected/,
        );
        expect(report).toMatch(/HTTP GET .* from Node: HTTP 200/);
    });

    test("reports a navigation that fails", async ({ browser, baseURL }) => {
        const context = await browser.newContext({ baseURL });
        const page = await context.newPage();
        await page.route(`${baseURL}/`, (route) =>
            route.abort("connectionfailed"),
        );
        const watcher = watchDevServerRequestFailures(context, baseURL!);

        await expect(page.goto("/")).rejects.toThrow(
            "net::ERR_CONNECTION_FAILED",
        );
        const report = await watcher.stop();
        await context.close();

        expect(report).toContain(`GET ${baseURL}/ (document, navigation)`);
        expect(report).toMatch(/HTTP GET .* from Node: HTTP 200/);
    });

    test("ignores aborted requests and requests to other servers", async ({
        browser,
        baseURL,
    }) => {
        const context = await browser.newContext({ baseURL });
        const page = await context.newPage();
        await page.route("**/component-harness.tsx", (route) =>
            route.abort("aborted"),
        );
        await page.route("http://elsewhere.invalid/**", (route) =>
            route.abort("connectionfailed"),
        );
        const watcher = watchDevServerRequestFailures(context, baseURL!);
        const harnessFailed = page.waitForEvent("requestfailed");

        await page.goto("/");
        expect((await harnessFailed).failure()?.errorText).toBe(
            "net::ERR_ABORTED",
        );
        const elsewhereFailed = page.waitForEvent("requestfailed");
        await page.evaluate(() =>
            fetch("http://elsewhere.invalid/data").catch(() => undefined),
        );
        expect((await elsewhereFailed).failure()?.errorText).toBe(
            "net::ERR_CONNECTION_FAILED",
        );
        const report = await watcher.stop();
        await context.close();

        expect(report).toBeUndefined();
    });
});

test.describe("saveDevServerRequestFailureReport", () => {
    // The report goes to a stand-in for the test's TestInfo, with its own temporary folder, and the
    // log is captured rather than printed. An attachment made through the real TestInfo reaches the
    // runner at once and cannot be taken back, so the nightly's log and JUnit file would carry a
    // false report (or a warning about its missing file) from this passing test.
    test("logs the report, with the worker and its net log, and saves it as a file attached to the test", async () => {
        const folder = fs.mkdtempSync(
            path.join(os.tmpdir(), "dev-server-request-failures-"),
        );
        const attached: { name: string; path?: string }[] = [];
        const standIn = {
            title: "a test that lost its connection",
            workerIndex: 3,
            outputPath: (...segments: string[]) =>
                path.join(folder, ...segments),
            attach: async (name: string, options: { path?: string }) => {
                attached.push({ name, path: options.path });
            },
        } as unknown as TestInfo;
        const reportPath = path.join(folder, "dev-server-request-failures.txt");
        const logged: string[] = [];
        try {
            await saveDevServerRequestFailureReport(
                "GET http://127.0.0.1:5183/x (script)",
                standIn,
                "C:/logs/net-log-worker-3-pid-42.json",
                (message) => logged.push(message),
            );

            const saved = fs.readFileSync(reportPath, "utf8");
            expect(logged).toEqual([saved]);
            expect(attached).toEqual([
                { name: "dev-server-request-failures", path: reportPath },
            ]);
            expect(saved).toContain(
                `in "a test that lost its connection" (worker 3)`,
            );
            expect(saved).toContain("GET http://127.0.0.1:5183/x (script)");
            expect(saved).toContain(
                "Chromium net log of this worker: C:/logs/net-log-worker-3-pid-42.json",
            );
        } finally {
            fs.rmSync(folder, { recursive: true, force: true });
        }
    });
});
