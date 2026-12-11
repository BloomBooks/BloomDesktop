// Re-export @playwright/test from this package's node_modules to ensure
// component tests use the correct version instead of the parent repo's version
export * from "@playwright/test";

import * as fs from "node:fs";
import * as path from "node:path";
import { test as base } from "@playwright/test";
import {
    saveDevServerRequestFailureReport,
    watchDevServerRequestFailures,
} from "./watchDevServerRequestFailures";

const netLogDirectory = process.env.BLOOM_COMPONENT_TESTER_NET_LOG_DIR;

/**
 * The net log of this worker's Chromium, or undefined when net logs are off. Fixtures run in the
 * worker's own process, so the pid tells this worker's file from those of a later run into the
 * same directory, which would otherwise overwrite it.
 */
function netLogPathOfThisWorker(workerIndex: number): string | undefined {
    return netLogDirectory
        ? path.resolve(
              netLogDirectory,
              `net-log-worker-${workerIndex}-pid-${process.pid}.json`,
          )
        : undefined;
}

/**
 * The tests' `test`, with two diagnostics for a lost connection to the dev server (see "A component
 * test lost its connection to the dev server" in src/BloomE2E/AUTOMATION-DEBT.md):
 *
 * - A request to the dev server that fails at the network level is reported as
 *   saveDevServerRequestFailureReport says.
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
            if (report) {
                await saveDevServerRequestFailureReport(
                    report,
                    testInfo,
                    netLogPathOfThisWorker(testInfo.workerIndex),
                );
            }
        },
        { auto: true },
    ],

    launchOptions: [
        async ({ launchOptions }, use, workerInfo) => {
            const netLogPath = netLogPathOfThisWorker(workerInfo.workerIndex);
            if (netLogPath) {
                fs.mkdirSync(path.dirname(netLogPath), { recursive: true });
            }
            await use(
                netLogPath
                    ? {
                          ...launchOptions,
                          args: [
                              ...(launchOptions.args ?? []),
                              `--log-net-log=${netLogPath}`,
                          ],
                      }
                    : launchOptions,
            );
        },
        { scope: "worker" },
    ],
});
