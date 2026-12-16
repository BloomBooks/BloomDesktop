/* eslint-env node */
// Checks doInBloom.mjs without a Bloom.
//   node --test .claude/skills/run-bloom/doInBloom.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
    compileCode,
    describeError,
    helperFilesFor,
    helpersToKnowFirst,
    parseDoArgs,
    readHelperIndex,
} from "./doInBloom.mjs";

/** Run `code` as the command does, and return its value, or how its error is described. */
const run = async (code, scope = {}) => {
    try {
        return await compileCode(code, Object.keys(scope))(scope);
    } catch (error) {
        return describeError(error, code);
    }
};

test("parseDoArgs reads the code, or where it is", () => {
    assert.equal(parseDoArgs(["1 + 1"]).code, "1 + 1");
    assert.equal(parseDoArgs(["--file", "-"]).file, "-");
    assert.equal(parseDoArgs(["--timeout", "5", "1"]).timeoutSeconds, 5);
    assert.equal(parseDoArgs(["--helpers"]).helpers, "");
    assert.equal(parseDoArgs(["--helpers", "table"]).helpers, "table");
});

test("parseDoArgs refuses what it cannot do", () => {
    assert.throws(() => parseDoArgs(["--name", "a"]), /Give the code/);
    assert.throws(() => parseDoArgs(["1", "--file", "a.js"]), /Give the code/);
    assert.throws(() => parseDoArgs(["await", "x()"]), /one argument/);
    assert.throws(() => parseDoArgs(["--flie", "a.js"]), /--flie/);
    assert.throws(() => parseDoArgs(["--timeout", "soon", "1"]), /seconds/);
});

test("an expression gives its value, and statements what they return", async () => {
    assert.equal(await run("a + 1", { a: 2 }), 3);
    assert.equal(await run("await a()", { a: async () => 4 }), 4);
    assert.equal(await run("const b = a;\nreturn b * 2;", { a: 2 }), 4);
    assert.equal(await run("const b = 1;"), undefined);
});

test("an error names the line of the code that failed", async () => {
    const thrower = async () => {
        throw new Error("no such page");
    };
    assert.equal(
        await run("const a = 1;\n\n  await thrower(a);\nreturn a;", {
            thrower,
        }),
        "Line 3 failed: await thrower(a);\nno such page",
    );
    assert.match(await run("nothing()"), /^Line 1 failed: nothing\(\)\n/);
    assert.match(
        await run("const a = 1;\nconst b = ;"),
        /^Line 2 failed: const b = ;\nSyntaxError/,
    );
});

test("readHelperIndex reads names, signatures and first sentences", (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "do-in-bloom-test-"));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    fs.writeFileSync(
        path.join(folder, "things.ts"),
        `/**
 * Open a thing, then
 * wait. More about it.
 */
export async function openThing(
    page: Page,
    id = 1,
): Promise<{ id: number }> {
    return { id };
}
function hidden() {
}
/** The first thing. */
export const kThing = 1;
`,
    );
    const index = readHelperIndex(folder);
    assert.deepEqual(index, [
        {
            name: "openThing",
            file: "things.ts",
            signature: "(page: Page, id = 1): Promise<{ id: number }>",
            summary: "Open a thing, then wait.",
        },
        {
            name: "kThing",
            file: "things.ts",
            signature: "",
            summary: "The first thing.",
        },
    ]);
    assert.deepEqual(helperFilesFor("await openThing(page)", index), [
        "things.ts",
    ]);
    assert.deepEqual(helperFilesFor("await openThings(page)", index), []);
});

test("every helper to know first exists", () => {
    const index = readHelperIndex();
    for (const [file, names] of Object.entries(helpersToKnowFirst))
        for (const name of names)
            assert.ok(
                index.some((h) => h.file === file && h.name === name),
                `${file} exports no ${name}`,
            );
});
