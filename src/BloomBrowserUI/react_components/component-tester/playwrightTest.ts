// Re-export @playwright/test from this package's node_modules to ensure
// component tests use the correct version instead of the parent repo's version
export * from "@playwright/test";

import * as fs from "node:fs";
import * as path from "node:path";
import { test as base } from "@playwright/test";
import { recoverFromRefusedDevServerConnect } from "./recoverFromRefusedDevServerConnect";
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
 * The tests' `test`, with a recovery and two diagnostics for a lost connection to the dev server
 * (see "A component test lost its connection to the dev server" in
 * src/BloomE2E/AUTOMATION-DEBT.md):
 *
 * - The `page` gets over one connect to the dev server that the operating system refused, as
 *   recoverFromRefusedDevServerConnect says.
 * - A request to the dev server that fails at the network level is reported as
 *   saveDevServerRequestFailureReport says, whether or not the page got over it.
 * - When BLOOM_COMPONENT_TESTER_NET_LOG_DIR is set, each worker's Chromium writes a net log there.
 */
export const test = base.extend<{ reportDevServerRequestFailures: void }>({
    // Playwright's `use` is named `provide` here, because react-hooks/rules-of-hooks takes a call
    // of `use` in a function named `page` for a React hook.
    page: async ({ page, baseURL }, provide) => {
        if (baseURL) {
            recoverFromRefusedDevServerConnect(page, baseURL);
        }
        await provide(page);
    },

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
