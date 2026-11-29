import { expect, test } from "./playwrightTest";
import { watchDevServerRequestFailures } from "./watchDevServerRequestFailures";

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
