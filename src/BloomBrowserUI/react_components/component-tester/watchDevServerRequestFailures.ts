/**
 * Watches a browser context for requests to the dev server that fail at the network level, and
 * runs describeConnectionFailure.ts at the moment the first one fails. This catches a lost
 * connection on the page's navigation and equally on a module the page loads afterwards, where
 * nothing throws and the test only times out later.
 *
 * Why a connection gets lost: about once in twenty nightlies (2026-09-21, 10-27, 11-09, 11-28,
 * 12-12), one request to the dev server on 127.0.0.1:5183 failed at once with
 * net::ERR_CONNECTION_FAILED while the server was up, the browser's other connects at the same
 * moment succeeded, and a raw TCP connect and an HTTP GET from Node 2 ms earlier succeeded too. The
 * Chromium net log of the 2026-12-12 nightly (run 48926489577) showed the socket's
 * TCP_CONNECT_ATTEMPT ending with os_error 10055, WSAENOBUFS ("no buffer space available"), which
 * Chromium reports as ERR_CONNECTION_FAILED and does not retry. netstat showed 765 TIME_WAIT
 * connections, far fewer than the ephemeral ports Windows has, so why the runner ran out of buffers
 * at that moment is not known. 2,988 local runs never showed it. In the 2026-12-22 nightly (run
 * 50965202168) Chromium reported the same shortage on a navigation as net::ERR_NO_BUFFER_SPACE,
 * with 595 TIME_WAIT connections. gotoDevServer.ts gets a test over one such refused connect per
 * navigation, whichever of the two errors Chromium reports.
 *
 * What every occurrence leaves, whether or not the test got over it:
 *
 * - In the nightly log, beside the test, and as `dev-server-request-failures.txt` in the test's
 *   folder of the test results (saveDevServerRequestFailureReport): every request to the dev server
 *   that failed with a `net::ERR_` other than ERR_ABORTED, and what describeConnectionFailure.ts
 *   found at the first one. Search the log for "A request to the dev server failed".
 * - Each worker's Chromium net log, only when BLOOM_COMPONENT_TESTER_NET_LOG_DIR names a folder
 *   for them. The nightly leaves it unset, because a full suite writes about 440 MB of net logs
 *   (23 MB compressed). To get them from the nightly again, set it on the "Run component-tester
 *   tests" step and upload that folder as an artifact when the step fails. The failed URL's
 *   TCP_CONNECT_ATTEMPT event names the OS error.
 *
 * When a test still fails this way, the report says whether it was a second refused connect in the
 * same test or another error. If refused connects become frequent in the logs of passing
 * nightlies, look at the runner: trace Windows' TCPIP provider into a ring buffer at the moment of
 * the failure.
 */

import * as fs from "node:fs";
import type { BrowserContext, Request, TestInfo } from "@playwright/test";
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
            if (failures.length === 0) {
                return undefined;
            }
            return `${failures.join("\n\n")}\n\n${await diagnosis}`;
        },
    };
}

/**
 * Puts a watcher's report where the nightly keeps it: on stderr, so it shows in the nightly's log
 * beside the test, and as `dev-server-request-failures.txt` in the test's output folder (which the
 * nightly uploads with the traces; an attachment of the test, too). The report names the net log
 * of the worker that ran the test, when there is one.
 */
export async function saveDevServerRequestFailureReport(
    report: string,
    testInfo: TestInfo,
    netLogPath: string | undefined,
    log: (message: string) => void = console.error,
): Promise<void> {
    const message = [
        `A request to the dev server failed at the network level in "${testInfo.title}" (worker ${testInfo.workerIndex}):`,
        report,
        netLogPath
            ? `Chromium net log of this worker: ${netLogPath}`
            : "No Chromium net log: net logs were off.",
    ].join("\n\n");
    log(message);
    const reportPath = testInfo.outputPath("dev-server-request-failures.txt");
    fs.writeFileSync(reportPath, message);
    await testInfo.attach("dev-server-request-failures", {
        path: reportPath,
        contentType: "text/plain",
    });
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
