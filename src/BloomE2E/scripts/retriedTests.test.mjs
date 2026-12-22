// Tests of scripts/retriedTests.mjs. Run with `pnpm test:scripts` from src/BloomE2E.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { retriedLines, retriedTests } from "./retriedTests.mjs";

/** An attempt as Playwright's json reporter writes it. `fail` says whether the attempt reached a
 * test.fail(), which the reporter records in the attempt's own annotations. */
const attempt = (status, fail = false) => ({
    status,
    annotations: fail ? [{ type: "fail" }] : [],
});

/** A spec as the json reporter writes it, declared in a helper file, with its overall `status`
 * (which Playwright works out from the attempts) and its attempts. `annotations` are the test's
 * own, which the reporter takes from its last attempt. */
const spec = (title, status, attempts, annotations = []) => ({
    file: "tabsHelper.ts",
    title,
    tests: [{ status, annotations, results: attempts }],
});

/** A report holding one spec file, whose tests a helper file declares, with a describe block. */
const report = {
    suites: [
        {
            title: "tabs.spec.ts",
            file: "tabs.spec.ts",
            specs: [
                spec("passes at once", "expected", [attempt("passed")]),
                spec("passes on its retry", "flaky", [
                    attempt("failed"),
                    attempt("passed"),
                ]),
                spec("fails both times", "unexpected", [
                    attempt("failed"),
                    attempt("failed"),
                ]),
                spec("is skipped", "skipped", [attempt("skipped")]),
                // Retried with its serial group, and passed both times.
                spec("passes again with its group", "expected", [
                    attempt("passed"),
                    attempt("passed"),
                ]),
                // Declared with test.fail(), and failed both times when its serial group was
                // retried, as it should. Each attempt carries the declaration's annotation.
                spec(
                    "is marked to fail",
                    "expected",
                    [attempt("failed", true), attempt("failed", true)],
                    [{ type: "fail" }],
                ),
                // Timed out before its test.fail(), then failed as expected on its retry; Playwright
                // calls it "expected", and gives the test the last attempt's annotations.
                spec(
                    "fails before its guard",
                    "expected",
                    [attempt("timedOut"), attempt("failed", true)],
                    [{ type: "fail" }],
                ),
                // Passed, then failed when its serial group was retried; Playwright calls it
                // "flaky".
                spec("fails when its group is retried", "flaky", [
                    attempt("passed"),
                    attempt("failed"),
                ]),
                // Cut short by the shard's deadline on its first try, so never retried; Playwright
                // calls it "skipped".
                spec("is interrupted", "skipped", [attempt("interrupted")]),
                // Passed, then cut short by the deadline when its serial group was retried.
                spec("is interrupted on its group's retry", "expected", [
                    attempt("passed"),
                    attempt("interrupted"),
                ]),
            ],
            suites: [
                {
                    title: "Collection tab",
                    file: "tabsHelper.ts",
                    specs: [
                        spec("opens [Test Case ID 7]", "flaky", [
                            attempt("timedOut"),
                            attempt("passed"),
                        ]),
                    ],
                },
            ],
        },
    ],
};

test("lists each test that ended without failing after a try that did not do what it expected", () => {
    assert.equal(
        report.suites[0].specs.length,
        10,
        "sanity: the report has ten top-level tests",
    );
    assert.deepEqual(retriedTests(report), [
        {
            file: "tabs.spec.ts",
            title: "passes on its retry",
            attempts: ["failed", "passed"],
        },
        {
            file: "tabs.spec.ts",
            title: "fails before its guard",
            attempts: ["timed out", "failed as marked"],
        },
        {
            file: "tabs.spec.ts",
            title: "fails when its group is retried",
            attempts: ["passed", "failed"],
        },
        {
            file: "tabs.spec.ts",
            title: "Collection tab › opens [Test Case ID 7]",
            attempts: ["timed out", "passed"],
        },
    ]);
});

test("a report with no retried test, or no suites, lists nothing", () => {
    assert.deepEqual(
        retriedTests({
            suites: [
                {
                    title: "a.spec.ts",
                    file: "a.spec.ts",
                    specs: [spec("x", "expected", [attempt("passed")])],
                },
            ],
        }),
        [],
    );
    assert.deepEqual(retriedTests({}), []);
});

test("lists a shard's retried tests by the spec that ran them, with the shard and the tries", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "retriedTests-"));
    try {
        const file = path.join(folder, "e2e-results-shard-12.json");
        fs.writeFileSync(file, JSON.stringify(report));
        assert.deepEqual(retriedLines(file), [
            '`tabs.spec.ts` › "passes on its retry" (shard 12): failed, then passed',
            '`tabs.spec.ts` › "fails before its guard" (shard 12): timed out, then failed as marked',
            '`tabs.spec.ts` › "fails when its group is retried" (shard 12): passed, then failed',
            '`tabs.spec.ts` › "Collection tab › opens [Test Case ID 7]" (shard 12): timed out, then passed',
        ]);
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});

test("a report not named for its shard, or that cannot be read, is an error", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "retriedTests-"));
    try {
        const unnamed = path.join(folder, "results.json");
        fs.writeFileSync(unnamed, JSON.stringify(report));
        assert.throws(() => retriedLines(unnamed), /not named for its shard/);
        const cut = path.join(folder, "e2e-results-shard-1.json");
        fs.writeFileSync(cut, "{ cut short");
        assert.throws(() => retriedLines(cut), SyntaxError);
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});
