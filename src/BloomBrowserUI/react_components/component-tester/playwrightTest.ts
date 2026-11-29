// Re-export @playwright/test from this package's node_modules to ensure
// component tests use the correct version instead of the parent repo's version
export * from "@playwright/test";

import * as fs from "node:fs";
import * as path from "node:path";
import { test as base } from "@playwright/test";
import { watchDevServerRequestFailures } from "./watchDevServerRequestFailures";

/**
 * The tests' `test`, with two diagnostics for a lost connection to the dev server (see "A component
 * test lost its connection to the dev server" in src/BloomE2E/AUTOMATION-DEBT.md):
 *
 * - A request to the dev server that fails at the network level is reported on stderr, so it shows
 *   in the nightly's log beside the test, and as `dev-server-request-failures.txt` in the test's
 *   output folder (an attachment of the test, too).
 * - When BLOOM_COMPONENT_TESTER_NET_LOG_DIR is set, each worker's Chromium writes a net log there.
 */
export const test = base.extend<{ reportDevServerRequestFailures: void }>({
    reportDevServerRequestFailures: [
        async ({ context, baseURL }, use, testInfo) => {
            const watcher = baseURL
                ? watchDevServerRequestFailures(context, baseURL)
                : undefined;
            await use();
            const report = await watcher?.stop();
            if (!report) {
                return;
            }
            const message = `A request to the dev server failed at the network level in "${testInfo.title}":\n\n${report}`;
            console.error(message);
            // A file of its own, so that it is in test-results/ (which the nightly uploads) as
            // plain text, not only inside the trace.
            const reportPath = testInfo.outputPath(
                "dev-server-request-failures.txt",
            );
            fs.writeFileSync(reportPath, message);
            await testInfo.attach("dev-server-request-failures", {
                path: reportPath,
                contentType: "text/plain",
            });
        },
        { auto: true },
    ],

    launchOptions: [
        async ({ launchOptions }, use, workerInfo) => {
            const netLogDirectory =
                process.env.BLOOM_COMPONENT_TESTER_NET_LOG_DIR;
            if (!netLogDirectory) {
                await use(launchOptions);
                return;
            }
            fs.mkdirSync(netLogDirectory, { recursive: true });
            const netLogPath = path.resolve(
                netLogDirectory,
                `net-log-worker-${workerInfo.workerIndex}.json`,
            );
            await use({
                ...launchOptions,
                args: [
                    ...(launchOptions.args ?? []),
                    `--log-net-log=${netLogPath}`,
                ],
            });
        },
        { scope: "worker" },
    ],
});
