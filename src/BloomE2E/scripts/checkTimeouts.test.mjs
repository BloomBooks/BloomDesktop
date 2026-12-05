// Tests of scripts/checkTimeouts.mjs. Run with `node --test scripts/checkTimeouts.test.mjs` from
// src/BloomE2E.

import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkText } from "./checkTimeouts.mjs";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const helperFile = path.join(e2eFolder, "helpers", "example.ts");

test("finds each kind of bare deadline", () => {
    const text = [
        'import { expect } from "@playwright/test";',
        "test.setTimeout(6 * 60 * 1000);",
        'await page.click("a", { timeout: 5000 });',
        "const kProbeTimeoutMs = 2000;",
        "const wait = (timeoutMs = 300) => timeoutMs;",
        "const options = { timeout: given.timeout ?? 15000 };",
        "const { timeout = 40 } = given;",
    ].join("\n");
    const { deadlines } = checkText(helperFile, text);
    assert.deepEqual(deadlines, [
        { line: 2, text: "6 * 60 * 1000" },
        { line: 3, text: "5000" },
        { line: 4, text: "2000" },
        { line: 5, text: "300" },
        { line: 6, text: "15000" },
        { line: 7, text: "40" },
    ]);
});

test("leaves deadlines through slowed(), names, and code that runs in the page alone", () => {
    const text = [
        'await page.click("a", { timeout: slowed(5000) });',
        'await page.click("a", { timeout: timeoutMs });',
        "await page.evaluate(() => setTimeout(done, 100));",
        "await page.waitForFunction(() => wait({ timeout: 100 }));",
        "const kRetryCount = 3;",
        "setTimeout(done, 1000);",
    ].join("\n");
    assert.deepEqual(checkText(helperFile, text).deadlines, []);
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
