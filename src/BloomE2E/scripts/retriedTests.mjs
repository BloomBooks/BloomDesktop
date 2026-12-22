// Lists the BloomE2E tests that passed only on a retry, from a JSON report of Playwright's json
// reporter. The nightly (.github/workflows/nightly.yml) retries a failed test once, and Playwright's
// junit reporter writes a test that failed and then passed on its retry as a plain pass, so the
// junit files cannot say which tests those were; the json reporter marks each one "flaky".
//
//   node scripts/retriedTests.mjs <path>/e2e-results-shard-<n>.json
//
// It prints one line per retried test, in the form the nightly report and the "Nightly Failure"
// cards name tests by: `<spec file>` › "<title>" (shard <n>), with the shard from the file's name.
// A report that cannot be read is an error, so a night cannot pass quietly with its retries unknown.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The tests that passed only on a retry in one Playwright JSON report, each as {file, title},
 * where title joins the titles of the describe blocks around the test and the test's own with
 * " › ", as Playwright's junit reporter does. */
export function retriedTests(report) {
    const found = [];
    const visit = (suite, describeTitles) => {
        for (const spec of suite.specs ?? []) {
            // One entry per project; BloomE2E has one, but a test retried in any project counts.
            if (spec.tests.some((test) => test.status === "flaky")) {
                found.push({
                    file: spec.file,
                    title: [...describeTitles, spec.title].join(" › "),
                });
            }
        }
        for (const child of suite.suites ?? []) {
            visit(child, [...describeTitles, child.title]);
        }
    };
    // The top-level suites are the spec files, whose titles are the files' names, not describe
    // blocks.
    for (const fileSuite of report.suites ?? []) visit(fileSuite, []);
    return found;
}

/** The lines for a shard's report file, whose name ends in -shard-<n>.json. */
export function retriedLines(file) {
    const shard = /-shard-(\d+)\.json$/.exec(file)?.[1];
    if (!shard)
        throw new Error(
            `${file} is not named for its shard (…-shard-<n>.json)`,
        );
    return retriedTests(JSON.parse(fs.readFileSync(file, "utf8"))).map(
        (test) =>
            `\`${path.basename(test.file)}\` › "${test.title}" (shard ${shard})`,
    );
}

// Node resolves links in the main module's path, so compare real paths, as checkTimeouts.mjs does.
if (
    process.argv[1] &&
    fs.realpathSync(process.argv[1]) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
) {
    const file = process.argv[2];
    if (!file)
        throw new Error(
            "usage: node scripts/retriedTests.mjs <e2e-results-shard-<n>.json>",
        );
    for (const line of retriedLines(file)) console.log(line);
}
