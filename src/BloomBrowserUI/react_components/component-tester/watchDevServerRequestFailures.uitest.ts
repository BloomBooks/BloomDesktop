import { expect, test } from "./playwrightTest";
import * as fs from "node:fs";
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
    // The log is captured rather than printed, and the file and attachment are removed at the end,
    // so that this test leaves no false report in the nightly's log or artifacts.
    test("logs the report, with the worker and its net log, and saves it as a file attached to the test", async () => {
        const testInfo = test.info();
        const reportPath = testInfo.outputPath(
            "dev-server-request-failures.txt",
        );
        const logged: string[] = [];
        try {
            await saveDevServerRequestFailureReport(
                "GET http://127.0.0.1:5183/x (script)",
                testInfo,
                "C:/logs/net-log-worker-3-pid-42.json",
                (message) => logged.push(message),
            );

            const saved = fs.readFileSync(reportPath, "utf8");
            expect(logged).toEqual([saved]);
            expect(testInfo.attachments.map((a) => a.name)).toContain(
                "dev-server-request-failures",
            );
            expect(saved).toContain(
                `in "${testInfo.title}" (worker ${testInfo.workerIndex})`,
            );
            expect(saved).toContain("GET http://127.0.0.1:5183/x (script)");
            expect(saved).toContain(
                "Chromium net log of this worker: C:/logs/net-log-worker-3-pid-42.json",
            );
        } finally {
            for (const attachment of testInfo.attachments.filter(
                (a) => a.name === "dev-server-request-failures",
            )) {
                if (attachment.path) {
                    fs.rmSync(attachment.path, { force: true });
                }
                testInfo.attachments.splice(
                    testInfo.attachments.indexOf(attachment),
                    1,
                );
            }
            fs.rmSync(reportPath, { force: true });
        }
    });
});
