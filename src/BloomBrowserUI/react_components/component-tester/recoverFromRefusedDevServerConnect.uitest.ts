import { expect, test } from "./playwrightTest";
import type { Page, Route } from "@playwright/test";
import { setTestComponent } from "./setTestComponent";

// These tests refuse requests with route.abort("connectionfailed"), which fails them with the
// net::ERR_CONNECTION_FAILED that the nightly's runner gave a refused connect. Each refusal is
// also reported by the fixture's watcher, as a real one would be.

/** Makes the first `count` requests that match `url` fail as a refused connect. */
async function refuseFirst(page: Page, url: string, count = 1) {
    let left = count;
    await page.route(url, (route: Route) => {
        if (left > 0) {
            left--;
            return route.abort("connectionfailed");
        }
        return route.fallback();
    });
}

async function renderTestComponent(page: Page) {
    await setTestComponent(
        page,
        "./recoverFromRefusedDevServerConnectTestComponent",
        "RecoveryTestComponent",
        { text: "rendered" },
    );
}

test.describe("recoverFromRefusedDevServerConnect", () => {
    test("a refused navigation is made again", async ({ page }) => {
        await refuseFirst(page, "http://127.0.0.1:5183/");

        await renderTestComponent(page);

        await expect(page.getByTestId("recovery-test-component")).toHaveText(
            "rendered",
        );
    });

    test("a page whose harness module was refused is reloaded", async ({
        page,
    }) => {
        await refuseFirst(page, "**/component-harness.tsx");

        await renderTestComponent(page);

        await expect(page.getByTestId("recovery-test-component")).toHaveText(
            "rendered",
        );
    });

    test("a page whose module deeper in the harness's graph was refused is reloaded", async ({
        page,
    }) => {
        await refuseFirst(page, "**/utils/reactRender.tsx");

        await renderTestComponent(page);

        await expect(page.getByTestId("recovery-test-component")).toHaveText(
            "rendered",
        );
    });

    test("a second refused navigation in the same test still fails it", async ({
        page,
    }) => {
        await refuseFirst(page, "http://127.0.0.1:5183/", 2);

        await expect(renderTestComponent(page)).rejects.toThrow(
            "net::ERR_CONNECTION_FAILED",
        );
    });

    test("a navigation that fails with another error is not made again", async ({
        page,
    }) => {
        let navigations = 0;
        await page.route("http://127.0.0.1:5183/", (route) => {
            navigations++;
            return route.abort("connectionrefused");
        });

        await expect(renderTestComponent(page)).rejects.toThrow(
            "net::ERR_CONNECTION_REFUSED",
        );
        expect(navigations).toBe(1);
    });
});
