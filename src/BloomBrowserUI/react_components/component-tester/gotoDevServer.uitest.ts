import { expect, test as base } from "./playwrightTest";
import type { BrowserContext, Page } from "@playwright/test";
import { setTestComponent } from "./setTestComponent";
import { isRefusedConnect } from "./gotoDevServer";

// These tests refuse requests with route.abort("connectionfailed"), which fails them with the
// net::ERR_CONNECTION_FAILED that the nightly's runner gave a refused connect. Each test uses a
// context of its own, so that the requests it refuses on purpose are not also reported by the
// fixture that watches the test's own `context`, which would put false reports in the nightly's
// log.

interface Refusal {
    /** How many of the matching requests fail; the rest go through. */
    count?: number;
    error?: "connectionfailed" | "connectionrefused";
}

/**
 * `pageRefusing(url, refusal)` gives a page, in a context of its own that the test closes,
 * whose requests matching `url` (a glob, or a path on the dev server) fail as `refusal` says, and
 * a count of the requests that matched.
 */
const test = base.extend<{
    pageRefusing: (
        url: string,
        refusal?: Refusal,
    ) => Promise<{ page: Page; matched: () => number }>;
}>({
    pageRefusing: async ({ browser, baseURL }, provide) => {
        const contexts: BrowserContext[] = [];
        await provide(
            async (
                url,
                { count = Infinity, error = "connectionfailed" } = {},
            ) => {
                const context = await browser.newContext({ baseURL });
                contexts.push(context);
                const page = await context.newPage();
                let matched = 0;
                await page.route(
                    url.startsWith("/") ? new URL(url, baseURL).href : url,
                    (route) => {
                        matched++;
                        return matched <= count
                            ? route.abort(error)
                            : route.fallback();
                    },
                );
                return { page, matched: () => matched };
            },
        );
        await Promise.all(contexts.map((context) => context.close()));
    },
});

async function renderTestComponent(page: Page) {
    await setTestComponent(
        page,
        "./gotoDevServerTestComponent",
        "GotoDevServerTestComponent",
        { text: "rendered" },
    );
}

test.describe("gotoDevServer", () => {
    for (const [what, url] of [
        ["the navigation", "/"],
        ["the harness module", "**/component-harness.tsx"],
        ["a module deeper in the harness's graph", "**/utils/reactRender.tsx"],
    ]) {
        test(`the component renders after one refused connect for ${what}`, async ({
            pageRefusing,
        }) => {
            const { page } = await pageRefusing(url, { count: 1 });

            await renderTestComponent(page);

            await expect(
                page.getByTestId("goto-dev-server-test-component"),
            ).toHaveText("rendered");
        });
    }

    test("a navigation that is refused every time still fails", async ({
        pageRefusing,
    }) => {
        const { page } = await pageRefusing("/");

        await expect(renderTestComponent(page)).rejects.toThrow(
            "net::ERR_CONNECTION_FAILED",
        );
    });

    test("a navigation that fails with another error is not made again", async ({
        pageRefusing,
    }) => {
        const { page, matched } = await pageRefusing("/", {
            error: "connectionrefused",
        });

        await expect(renderTestComponent(page)).rejects.toThrow(
            "net::ERR_CONNECTION_REFUSED",
        );
        expect(matched()).toBe(1);
    });
});

// route.abort cannot fail a request with net::ERR_NO_BUFFER_SPACE, so this checks the matcher
// directly.
test.describe("isRefusedConnect", () => {
    test("counts the errors that the nightly's runner gave a refused connect", () => {
        expect(isRefusedConnect("net::ERR_CONNECTION_FAILED")).toBe(true);
        expect(
            isRefusedConnect(
                "page.goto: net::ERR_NO_BUFFER_SPACE at http://127.0.0.1:5183/",
            ),
        ).toBe(true);
    });

    test("does not count other errors", () => {
        expect(isRefusedConnect("net::ERR_CONNECTION_REFUSED")).toBe(false);
        expect(isRefusedConnect("net::ERR_FAILED")).toBe(false);
        expect(isRefusedConnect("net::ERR_ABORTED")).toBe(false);
        expect(isRefusedConnect(undefined)).toBe(false);
    });
});
