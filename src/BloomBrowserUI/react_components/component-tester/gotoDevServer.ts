/**
 * Navigates a component test's page to the dev server, getting over one connect that the
 * operating system refused, which otherwise fails the test without anything being wrong with the
 * component.
 *
 * The nightly's Windows runner sometimes refuses one of Chromium's connects to the dev server on
 * 127.0.0.1 with WSAENOBUFS (os_error 10055: no buffer space), while the server is up and the
 * browser's other connects at the same moment succeed. Chromium gives up on that request and does
 * not retry it. When the request is the page's navigation, page.goto throws; when it is a module of
 * the harness, the component never renders and the test times out.
 * watchDevServerRequestFailures.ts says what is known about the cause.
 *
 * Chromium reports such a refused connect as net::ERR_CONNECTION_FAILED or as
 * net::ERR_NO_BUFFER_SPACE, so both count as a refused connect here.
 *
 * Each failure is still reported by watchDevServerRequestFailures.ts, so the nightly's log shows
 * every time this happened.
 */

import type { Page, Request } from "@playwright/test";

const refusedConnectErrors = [
    "net::ERR_CONNECTION_FAILED",
    "net::ERR_NO_BUFFER_SPACE",
];

/**
 * Whether `errorText` (a request's failure text, or the message of a failed page.goto) names one
 * of refusedConnectErrors.
 */
export function isRefusedConnect(errorText: string | undefined): boolean {
    return refusedConnectErrors.some((refused) => errorText?.includes(refused));
}

/**
 * page.goto(url), and once more if the navigation failed with a refused connect (one of
 * refusedConnectErrors); or, when the navigation succeeded but a script or stylesheet of the page
 * failed that way, a reload. Any other error, and a second refused connect, fail as page.goto
 * would.
 */
export async function gotoDevServer(page: Page, url: string): Promise<void> {
    let refusedSubresource = false;
    const onRequestFailed = (request: Request) => {
        if (
            isRefusedConnect(request.failure()?.errorText) &&
            ["script", "stylesheet"].includes(request.resourceType()) &&
            request.frame() === page.mainFrame()
        ) {
            refusedSubresource = true;
        }
    };
    page.on("requestfailed", onRequestFailed);
    try {
        await page.goto(url);
    } catch (error) {
        // The error page of a refused navigation may reload the URL itself before page.goto
        // has reported the refusal, and then page.goto reports the interruption instead.
        if (!isRefusedConnect(String(error)) && !interruptedBy(error)) {
            throw error;
        }
        await navigateAgain(page, () => page.goto(url));
        return;
    } finally {
        page.off("requestfailed", onRequestFailed);
    }
    if (refusedSubresource) {
        await navigateAgain(page, () => page.reload());
    }
}

/**
 * Runs `navigate`, getting past the navigations that Chromium makes by itself after a refused
 * one. Chromium commits its own error page a moment after page.goto has thrown, and the error page
 * may then reload the URL by itself, more than once. When the error page interrupts `navigate`,
 * `navigate` is started again, up to three times; when the error page's reload interrupts it,
 * that reload goes where `navigate` was going, so it is waited for instead.
 */
async function navigateAgain(
    page: Page,
    navigate: () => Promise<unknown>,
): Promise<void> {
    for (let attempt = 1; ; attempt++) {
        try {
            await navigate();
            return;
        } catch (error) {
            const otherUrl = interruptedBy(error);
            if (!otherUrl || attempt === 3) {
                throw error;
            }
            if (!otherUrl.startsWith("chrome-error:")) {
                await page.waitForURL(otherUrl, { waitUntil: "load" });
                return;
            }
        }
    }
}

/** The URL of the navigation that interrupted the one that threw `error`, if that is the error. */
function interruptedBy(error: unknown): string | undefined {
    return String(error).match(
        /is interrupted by another navigation to "([^"]+)"/,
    )?.[1];
}
