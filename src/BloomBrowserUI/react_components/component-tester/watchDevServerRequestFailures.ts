/**
 * Watches a browser context for requests to the dev server that fail at the network level, and
 * runs describeConnectionFailure.ts at the moment the first one fails. This catches a lost
 * connection on the page's navigation and equally on a module the page loads afterwards, where
 * nothing throws and the test only times out later. See "A component test lost its connection to
 * the dev server" in src/BloomE2E/AUTOMATION-DEBT.md.
 */

import type { BrowserContext, Request } from "@playwright/test";
import { describeConnectionFailure } from "./describeConnectionFailure";

export interface DevServerRequestFailureWatcher {
    /**
     * Stops watching, waits for the diagnosis, and returns the report, or undefined when no
     * request failed.
     */
    stop(): Promise<string | undefined>;
}

/**
 * Starts watching `context` for requests to `baseUrl`'s origin that fail at the network level.
 */
export function watchDevServerRequestFailures(
    context: BrowserContext,
    baseUrl: string,
): DevServerRequestFailureWatcher {
    const devServerOrigin = new URL(baseUrl).origin;
    const failures: string[] = [];
    // One diagnosis, taken at the first failure: later failures in a burst would only run
    // netstat again on the same machine state.
    let diagnosis: Promise<string> | undefined;

    const onRequestFailed = (request: Request) => {
        const errorText = request.failure()?.errorText ?? "";
        if (
            !isConnectionFailure(errorText) ||
            new URL(request.url()).origin !== devServerOrigin
        ) {
            return;
        }
        diagnosis ??= describeConnectionFailure(baseUrl);
        failures.push(
            [
                `${request.method()} ${request.url()} (${request.resourceType()}${request.isNavigationRequest() ? ", navigation" : ""})`,
                `  failed at ${new Date().toISOString()} with ${errorText}`,
                `  timing: ${JSON.stringify(request.timing())}`,
            ].join("\n"),
        );
    };
    context.on("requestfailed", onRequestFailed);

    return {
        async stop() {
            context.off("requestfailed", onRequestFailed);
            if (!diagnosis) {
                return undefined;
            }
            return `${failures.join("\n\n")}\n\n${await diagnosis}`;
        },
    };
}

/**
 * Whether a failed request's error is a failure to talk to the server at all. ERR_ABORTED is left
 * out: Chromium gives it to requests that the page itself dropped, such as those still in flight
 * when the test navigates away or closes the page.
 */
function isConnectionFailure(errorText: string): boolean {
    return (
        errorText.startsWith("net::ERR_") && errorText !== "net::ERR_ABORTED"
    );
}
