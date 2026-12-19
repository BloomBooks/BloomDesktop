// Tests of scripts/checkCpSync.mjs. Run with `pnpm test:scripts` from src/BloomE2E.

import assert from "node:assert/strict";
import { test } from "node:test";
import { cpCallLines } from "./checkCpSync.mjs";

test("finds fs.cpSync and fs.cp calls, and nothing else", () => {
    const text = [
        'import * as fs from "node:fs";',
        "fs.cpSync(a, b, { recursive: true });",
        "copyFolder(a, b);",
        "// fs.cpSync(a, b) in a comment",
        'const s = "fs.cpSync(a, b)";',
        "await fs.promises.cp(a, b, { recursive: true });",
        "fs.copyFileSync(a, b);",
    ].join("\n");
    assert.deepEqual(cpCallLines("example.ts", text), [2, 6]);
});
