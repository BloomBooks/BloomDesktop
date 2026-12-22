// Tests of scripts/retriedTests.mjs. Run with `pnpm test:scripts` from src/BloomE2E.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { retriedLines, retriedTests } from "./retriedTests.mjs";

/** A spec as Playwright's json reporter writes it, with one test whose status is `status`. */
const spec = (file, title, status) => ({
    file,
    title,
    tests: [{ projectName: "", status, results: [] }],
});

/** A report holding one spec file with a describe block, in the json reporter's shape. */
const report = {
    suites: [
        {
            title: "tabs.spec.ts",
            file: "tabs.spec.ts",
            specs: [
                spec("tabs.spec.ts", "passes at once", "expected"),
                spec("tabs.spec.ts", "passes on its retry", "flaky"),
                spec("tabs.spec.ts", "fails both times", "unexpected"),
                spec("tabs.spec.ts", "is skipped", "skipped"),
            ],
            suites: [
                {
                    title: "Collection tab",
                    file: "tabs.spec.ts",
                    specs: [
                        spec("tabs.spec.ts", "opens [Test Case ID 7]", "flaky"),
                    ],
                },
            ],
        },
    ],
};

test("picks out only the tests that passed on a retry, with their describe blocks", () => {
    assert.equal(
        report.suites[0].specs.length,
        4,
        "sanity: the report has four top-level tests",
    );
    assert.deepEqual(retriedTests(report), [
        { file: "tabs.spec.ts", title: "passes on its retry" },
        {
            file: "tabs.spec.ts",
            title: "Collection tab › opens [Test Case ID 7]",
        },
    ]);
});

test("a report with no retried test, or no suites, lists nothing", () => {
    assert.deepEqual(
        retriedTests({
            suites: [
                {
                    title: "a.spec.ts",
                    specs: [spec("a.spec.ts", "x", "expected")],
                },
            ],
        }),
        [],
    );
    assert.deepEqual(retriedTests({}), []);
});

test("lists a shard's retried tests with the shard from the file's name", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "retriedTests-"));
    try {
        const file = path.join(folder, "e2e-results-shard-12.json");
        fs.writeFileSync(file, JSON.stringify(report));
        assert.deepEqual(retriedLines(file), [
            '`tabs.spec.ts` › "passes on its retry" (shard 12)',
            '`tabs.spec.ts` › "Collection tab › opens [Test Case ID 7]" (shard 12)',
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
