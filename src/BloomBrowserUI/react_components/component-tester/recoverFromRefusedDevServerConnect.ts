/**
 * Lets a component test's page get over a connect to the dev server that the operating system
 * refused, which otherwise fails the test without anything being wrong with the component.
 *
 * The nightly's Windows runner sometimes refuses one of Chromium's connects to the dev server on
 * 127.0.0.1 with WSAENOBUFS (os_error 10055: no buffer space), while the server is up and the
 * browser's other connects at the same moment succeed. Chromium gives up on that request with
 * net::ERR_CONNECTION_FAILED and does not retry it. When the request is the page's navigation,
 * page.goto throws; when it is a module of the harness, the component never renders and the test
 * times out. See "A component test lost its connection to the dev server" in
 * src/BloomE2E/AUTOMATION-DEBT.md.
 *
 * So, once per test, a navigation that fails that way is made again, and a page whose script or
 * stylesheet from the dev server failed that way is reloaded. Each failure is still reported by
 * watchDevServerRequestFailures.ts, so the nightly's log shows every time this happened. Only
 * net::ERR_CONNECTION_FAILED is retried: any other error, and a second such failure in the same
 * test, fails the test as before.
 */

import type { Page, Request } from "@playwright/test";

const refusedConnect = "net::ERR_CONNECTION_FAILED";

/**
 * Makes `page` retry, at most `maxRetries` times in all, a navigation or a reload of the page
 * after a request to `baseUrl`'s origin failed with net::ERR_CONNECTION_FAILED.
 */
export function recoverFromRefusedDevServerConnect(
    page: Page,
    baseUrl: string,
    maxRetries = 1,
): void {
    const devServerOrigin = new URL(baseUrl).origin;
    let retriesLeft = maxRetries;

    const goto = page.goto.bind(page);
    // After a failed navigation, Chromium commits its own error page a moment after page.goto has
    // thrown, and the error page may then reload the URL by itself. Either one interrupts a
    // navigation that the retry started in the meantime: an interruption by the error page is
    // followed by the retry's navigation once more, and one by the reload is waited out.
    const gotoPastErrorPage: typeof goto = async (url, options) => {
        const href = new URL(url, baseUrl).href;
        for (let attempt = 1; ; attempt++) {
            try {
                return await goto(url, options);
            } catch (error) {
                const message = String(error);
                if (
                    attempt < 3 &&
                    message.includes('another navigation to "chrome-error://')
                ) {
                    continue;
                }
                if (message.includes(`another navigation to "${href}"`)) {
                    await page.waitForURL(href, {
                        waitUntil: options?.waitUntil ?? "load",
                        timeout: options?.timeout,
                    });
                    return null;
                }
                throw error;
            }
        }
    };
    page.goto = async (url, options) => {
        try {
            return await goto(url, options);
        } catch (error) {
            if (
                retriesLeft > 0 &&
                String(error).includes(refusedConnect) &&
                new URL(url, baseUrl).origin === devServerOrigin
            ) {
                retriesLeft--;
                return await gotoPastErrorPage(url, options);
            }
            throw error;
        }
    };

    page.on("requestfailed", (request: Request) => {
        if (
            retriesLeft > 0 &&
            !request.isNavigationRequest() &&
            (request.resourceType() === "script" ||
                request.resourceType() === "stylesheet") &&
            request.failure()?.errorText === refusedConnect &&
            new URL(request.url()).origin === devServerOrigin &&
            request.frame() === page.mainFrame()
        ) {
            retriesLeft--;
            // A reload that the test's own navigation or the page's closing interrupts has
            // nothing left to recover; the test goes on, or ends, as it would have.
            page.reload().catch(() => undefined);
        }
    });
}
