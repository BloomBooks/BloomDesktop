// Lists the BloomE2E tests that passed only on a retry, from a JSON report of Playwright's json
// reporter. The nightly (.github/workflows/nightly.yml) retries a failed test once, and Playwright's
// junit reporter writes a test that failed and then passed on its retry as a plain pass, so the
// junit files cannot say which tests those were; the json reporter records each attempt.
//
//   node scripts/retriedTests.mjs <path>/e2e-results-shard-<n>.json
//
// It prints one line per retried test, in the form the nightly report and the "Nightly Failure"
// cards name tests by, then its tries: `<spec file>` › "<title>" (shard <n>): failed, then passed.
// The shard comes from the file's name.
// A report that cannot be read is an error, so a night cannot pass quietly with its retries unknown.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Whether a try (a json result) was marked to fail with test.fail(). A try's own annotations
 * say so, whether the test.fail() is in the declaration or reached during the try; the test's
 * annotations are those of its last try only. */
const markedToFail = (result) =>
    result.annotations.some((a) => a.type === "fail");

/** Whether a try did what it expected: passed, or failed when marked to fail. A try that the
 * shard's deadline cut short ("interrupted") says nothing about the test, and is never retried. */
const tryWasExpected = (result) =>
    result.status === "skipped" ||
    result.status === "interrupted" ||
    result.status === (markedToFail(result) ? "failed" : "passed");

/** What a try did, in words: "passed", "timed out", "failed as marked" and so on. */
const describeTry = (result) => {
    if (result.status === "failed" && markedToFail(result))
        return "failed as marked";
    return result.status === "timedOut" ? "timed out" : result.status;
};

/** The tests in one Playwright JSON report that did not fail in the end but had a try that did not
 * do what it expected, each as {file, title, attempts}: mostly tests that failed and then passed
 * on their retry. Playwright's own "flaky" status misses some (see the tests), so each try is
 * judged here. file is the spec file that ran the test, not a helper that declared it; title joins
 * the describe blocks' titles and the test's own with " › ", as the junit reporter does. */
export function retriedTests(report) {
    const found = [];
    // The top-level suites are the spec files, whose titles are the files' names, not describe
    // blocks.
    for (const fileSuite of report.suites ?? []) {
        const visit = (suite, describeTitles) => {
            for (const spec of suite.specs ?? []) {
                // One entry per project; BloomE2E has one, but a test retried in any project counts.
                const test = spec.tests.find(
                    (t) =>
                        t.status !== "unexpected" &&
                        !t.results.every(tryWasExpected),
                );
                if (test) {
                    found.push({
                        file: fileSuite.file,
                        title: [...describeTitles, spec.title].join(" › "),
                        attempts: test.results.map(describeTry),
                    });
                }
            }
            for (const child of suite.suites ?? []) {
                visit(child, [...describeTitles, child.title]);
            }
        };
        visit(fileSuite, []);
    }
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
            `\`${path.basename(test.file)}\` › "${test.title}" (shard ${shard}): ${test.attempts.join(", then ")}`,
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
