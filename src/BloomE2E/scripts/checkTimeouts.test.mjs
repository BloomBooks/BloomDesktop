// Tests of scripts/checkTimeouts.mjs. Run with `pnpm test:scripts` from src/BloomE2E.

import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkText, deadlineParameters, parse } from "./checkTimeouts.mjs";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const helperFile = path.join(e2eFolder, "helpers", "example.ts");

/** The deadline parameters of helper files, given as { path under src/BloomE2E: source }. */
function helperDeadlineParams(files) {
    return deadlineParameters(
        Object.entries(files).map(([file, text]) =>
            parse(path.join(e2eFolder, file), text),
        ),
    );
}

test("finds each kind of bare deadline", () => {
    const text = [
        'import { expect } from "@playwright/test";',
        "test.setTimeout(6 * 60 * 1000);",
        'await page.click("a", { timeout: 5000 });',
        "const kProbeTimeoutMs = 2000;",
        "const wait = (timeoutMs = 300) => timeoutMs;",
        "const options = { timeout: given.timeout ?? 15000 };",
        "const { timeout = 40 } = given;",
        "const LAUNCH_DEADLINE_MS = 300000;",
        "const kTableWaitMs = 5000;",
        "const deadline = Date.now() + 1000 + kTableWaitMs;",
        "await closeDialog({ timeoutMs: 30000 });",
        "testInfo.setTimeout(120000);",
        "const t = { timeout: kBaseTimeout + 2 * kOtherTimeout + 15000 };",
        "test.setTimeout(kLayouts.length * 90000 + 120000);",
    ].join("\n");
    const { deadlines } = checkText(helperFile, text);
    assert.deepEqual(deadlines, [
        { line: 2, text: "6 * 60 * 1000" },
        { line: 3, text: "5000" },
        { line: 4, text: "2000" },
        { line: 5, text: "300" },
        { line: 6, text: "15000" },
        { line: 7, text: "40" },
        { line: 8, text: "300000" },
        { line: 9, text: "5000" },
        { line: 10, text: "1000" },
        { line: 11, text: "30000" },
        { line: 12, text: "120000" },
        { line: 13, text: "15000" },
        { line: 14, text: "90000" },
        { line: 14, text: "120000" },
    ]);
});

test("leaves deadlines through slowed(), names, and code that runs in the page alone", () => {
    const text = [
        'await page.click("a", { timeout: slowed(5000) });',
        'await page.click("a", { timeout: timeoutMs });',
        "await page.evaluate(() => setTimeout(done, 100));",
        "await page.waitForFunction(() => wait({ timeout: 100 }));",
        "const kRetryCount = 3;",
        "const NOT_COMING_MS = 1500;",
        "const start = Date.now() - 100;",
        "const later = new Date(Date.now() + minutes * 60000);",
        "setTimeout(done, 1000);",
        "const probe = () => { const deadline = Date.now() + 1000; };",
        "function measure() { return wait({ timeout: 100 }); }",
        "await page.evaluate(probe);",
        "await locator.evaluate(measure, undefined, { timeout: slowed(15000) });",
    ].join("\n");
    assert.deepEqual(checkText(helperFile, text).deadlines, []);
});

test("finds the delay of a timer that races something, and only there", () => {
    const text = [
        "await Promise.race([",
        "    exited,",
        '    new Promise((resolve) => setTimeout(() => resolve("x"), 60000)),',
        "]);",
        "await Promise.race([held, new Promise((_, no) => setTimeout(no, kLoadTimeout))]);",
        "await new Promise((resolve) => setTimeout(resolve, 250));",
        "await Promise.all([new Promise((resolve) => setTimeout(resolve, 500))]);",
    ].join("\n");
    assert.deepEqual(checkText(helperFile, text).deadlines, [
        { line: 3, text: "60000" },
    ]);
});

test("finds a number passed by position as a deadline parameter", () => {
    const helpers = helperDeadlineParams({
        "helpers/recycle.ts":
            "export async function confirmRecycleBox(bloomPid, timeoutMs) {}",
        "helpers/box.ts":
            "export const waitForBox = (page, name, kWaitMs) => {};",
        // The same name in another module, with the deadline elsewhere.
        "helpers/other.ts":
            "export function confirmRecycleBox(timeoutMs, bloomPid) {}",
    });
    const text = [
        'import { confirmRecycleBox } from "./recycle";',
        'import { waitForBox as waitFor } from "./box";',
        "async function local(page, deadlineMs) {}",
        "await confirmRecycleBox(bloomPid, 30000);",
        'waitFor(page, "x", 5000);',
        "await local(page, 2000);",
        "await confirmRecycleBox(bloomPid, kTimeout);",
        "await other(bloomPid, 30000);",
        "await confirmRecycleBox(4000, 30000);",
    ].join("\n");
    assert.deepEqual(checkText(helperFile, text, helpers).deadlines, [
        { line: 4, text: "30000" },
        { line: 5, text: "5000" },
        { line: 6, text: "2000" },
        { line: 9, text: "30000" },
    ]);
});

test("--fix wraps each deadline and imports slowed after the last import", () => {
    const text = [
        'import { expect } from "@playwright/test";',
        'import { other } from "./other";',
        'await page.click("a", { timeout: 5000 });',
        "test.setTimeout(6 * 60 * 1000);",
        "",
    ].join("\r\n");
    assert.equal(
        checkText(helperFile, text).fixed,
        [
            'import { expect } from "@playwright/test";',
            'import { other } from "./other";',
            'import { slowed } from "../fixtures/slowMode";',
            'await page.click("a", { timeout: slowed(5000) });',
            "test.setTimeout(slowed(6 * 60 * 1000));",
            "",
        ].join("\r\n"),
    );
});

test("--fix does not import slowed twice", () => {
    const text = [
        'import { slowed } from "../fixtures/slowMode";',
        'await page.click("a", { timeout: 5000 });',
    ].join("\n");
    assert.equal(
        checkText(helperFile, text).fixed,
        [
            'import { slowed } from "../fixtures/slowMode";',
            'await page.click("a", { timeout: slowed(5000) });',
        ].join("\n"),
    );
});
