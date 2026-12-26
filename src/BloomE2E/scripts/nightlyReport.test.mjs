// Tests of how the nightly's Slack report (the "Compose the nightly report" step of
// .github/workflows/nightly.yml) shows BloomE2E tests that passed only on a retry. It runs that
// step's own PowerShell, taken from the workflow, in a scratch folder laid out as the report job's
// workspace. Run with `pnpm test:scripts` from src/BloomE2E; it needs Windows PowerShell or pwsh.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scriptsFolder = path.dirname(fileURLToPath(import.meta.url));
const workflow = path.join(
    scriptsFolder,
    "../../../.github/workflows/nightly.yml",
);

/** The body of the step's `run: |` block, unindented. */
function reportScript() {
    const lines = fs.readFileSync(workflow, "utf8").split(/\r?\n/);
    const step = lines.findIndex((l) =>
        l.includes("- name: Compose the nightly report"),
    );
    assert.ok(
        step >= 0,
        "nightly.yml has no step named 'Compose the nightly report'",
    );
    const run = lines.findIndex((l, i) => i > step && /^\s+run: \|$/.test(l));
    const indent = lines[run + 1].match(/^\s*/)[0].length;
    const body = [];
    for (const line of lines.slice(run + 1)) {
        if (line.trim() !== "" && line.match(/^\s*/)[0].length < indent) break;
        body.push(line.slice(indent));
    }
    return body.join("\n");
}

const junit = (failed) =>
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<testsuites><testsuite name="a.spec.ts" tests="2" failures="${failed ? 1 : 0}" skipped="0" errors="0">` +
    `<testcase name="x" classname="a.spec.ts">${failed ? '<failure message="m"/>' : ""}</testcase>` +
    '<testcase name="y" classname="a.spec.ts"/></testsuite></testsuites>\n';

/** Runs the report step on one shard's junit file and the shards' lists of retried tests (each
 * shard's number to its lines, as scripts/retriedTests.mjs writes them), and returns the message
 * it composed. */
function composeReport({ junitText, retried = {}, e2eResult = "success" }) {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "nightlyReport-"));
    try {
        const results = path.join(workspace, "output/Tests/e2e");
        fs.mkdirSync(results, { recursive: true });
        fs.writeFileSync(
            path.join(results, "e2e-junit-shard-1.xml"),
            junitText,
        );
        for (const [shard, lines] of Object.entries(retried)) {
            fs.writeFileSync(
                path.join(results, `e2e-retried-shard-${shard}.txt`),
                lines.map((line) => `${line}\n`).join(""),
            );
        }
        const script = path.join(workspace, "report.ps1");
        // Wrapped as GitHub wraps a pwsh step's script, so that a step that would fail on the
        // runner, and so skip posting the report, fails here (execFileSync throws on its exit
        // code). Windows PowerShell reads a script as UTF-8 only when it has a BOM.
        const wrapped = [
            "$ErrorActionPreference = 'stop'",
            reportScript(),
            "if ((Test-Path -LiteralPath variable:\\LASTEXITCODE)) { exit $LASTEXITCODE }",
        ].join("\n");
        fs.writeFileSync(script, "\uFEFF" + wrapped);
        const output = path.join(workspace, "github-output.txt");
        fs.writeFileSync(output, "");
        const shell = process.platform === "win32" ? "powershell.exe" : "pwsh";
        execFileSync(
            shell,
            ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
            {
                cwd: workspace,
                stdio: "pipe",
                env: {
                    ...process.env,
                    // Port 0 cannot be connected to, so the timings lookup fails at once, as the step allows.
                    GH_TOKEN: "",
                    API_URL: "http://127.0.0.1:0",
                    REPO: "x/y",
                    RUN_ID: "1",
                    E2E_JOB_PREFIX: "BloomE2E shard ",
                    E2E_TEST_STEP: "Run BloomE2E tests",
                    INSTALLED_JOB_SUFFIX: "Installed Bloom tests",
                    INSTALLED_TEST_STEP: "Run the tests of an installed Bloom",
                    BUILD_AND_TEST_RESULT: "success",
                    REPORT_JOB_STATUS: "success",
                    E2E_RESULT: e2eResult,
                    INSTALLED_RESULT: "skipped",
                    DOWNLOAD_OTHER: "success",
                    RUN_URL: "https://example.invalid/run",
                    BRANCH: "master",
                    FRONTEND_BUILD: "success",
                    CSHARP_BUILD: "success",
                    FRONTEND_TESTS: "skipped",
                    CSHARP_TESTS: "skipped",
                    COMPONENT_TESTS: "skipped",
                    VISUAL_REGRESSION: "skipped",
                    GITHUB_OUTPUT: output,
                },
            },
        );
        const match =
            /content<<REPORT_MESSAGE_EOF\n([\s\S]*)\nREPORT_MESSAGE_EOF/.exec(
                fs.readFileSync(output, "utf8"),
            );
        assert.ok(match, "the step wrote no `content` output");
        return match[1];
    } finally {
        fs.rmSync(workspace, { recursive: true, force: true });
    }
}

test("a night whose only blemish is retried tests says so in the headline, its line and a list", () => {
    const message = composeReport({
        junitText: junit(false),
        // Shard 10 sorts after shard 2, not before it as text would.
        retried: {
            10: ['`b.spec.ts` › "z" (shard 10)'],
            2: ['`a.spec.ts` › "y – ünï" (shard 2)'],
        },
    });
    const lines = message.split("\n");
    assert.equal(
        lines[0],
        "⚠️ **Nightly run passed, but 2 test(s) needed a retry** on master",
    );
    assert.ok(
        lines.includes("* ⚠️ BloomE2E tests - 2 passed (2 needed a retry)"),
        message,
    );
    const list = lines.indexOf("Passed only on a retry:");
    assert.ok(list > 0, message);
    assert.deepEqual(lines.slice(list + 1, list + 3), [
        '* `a.spec.ts` › "y – ünï" (shard 2)',
        '* `b.spec.ts` › "z" (shard 10)',
    ]);
});

test("a night with no retried test passes plainly, with no list", () => {
    // A shard with no retried test writes an empty list.
    const message = composeReport({
        junitText: junit(false),
        retried: { 1: [] },
    });
    assert.equal(message.split("\n")[0], "✅ **Nightly run passed** on master");
    assert.ok(message.includes("* ✅ BloomE2E tests - 2 passed\n"), message);
    assert.ok(!message.includes("needed a retry"), message);
    assert.ok(!message.includes("only on a retry"), message);
});

test("a failed night still lists its retried tests", () => {
    const message = composeReport({
        junitText: junit(true),
        retried: { 1: ['`a.spec.ts` › "y" (shard 1)'] },
        e2eResult: "failure",
    });
    assert.equal(message.split("\n")[0], "❌ **Nightly run failed** on master");
    assert.ok(
        message.includes(
            "* ❌ BloomE2E tests - 1 failed, 1 passed (1 needed a retry)",
        ),
        message,
    );
    assert.ok(
        message.includes(
            'Passed only on a retry:\n* `a.spec.ts` › "y" (shard 1)',
        ),
        message,
    );
});
