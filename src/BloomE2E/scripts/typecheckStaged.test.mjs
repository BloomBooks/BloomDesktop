// Tests of scripts/typecheckStaged.mjs. Run with `pnpm test:scripts` from src/BloomE2E.
//
// Each test stages its change in an index of its own, named by GIT_INDEX_FILE, so the
// developer's index and source files are untouched.

import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repoRoot = path.dirname(path.dirname(e2eFolder));
const kSpec = "src/BloomE2E/tests/motion-tool-basics.spec.ts";

/**
 * Runs typecheckStaged.mjs with an index that holds HEAD and then what `stage` stages, and returns
 * its exit code and output. `stage` is given a function that runs git on that index.
 */
async function typecheckWithIndex(stage) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "typecheck-staged-"));
    try {
        const env = {
            ...process.env,
            GIT_INDEX_FILE: path.join(folder, "index"),
        };
        const git = (args, input) =>
            execFileSync("git", args, {
                cwd: repoRoot,
                env,
                input,
                encoding: "utf8",
            });
        git(["read-tree", "HEAD"]);
        stage(git);
        return await new Promise((resolve) =>
            execFile(
                process.execPath,
                [path.join(e2eFolder, "scripts", "typecheckStaged.mjs")],
                { cwd: repoRoot, env },
                (error, stdout, stderr) =>
                    resolve({
                        code: error ? error.code : 0,
                        output: stdout + stderr,
                    }),
            ),
        );
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
}

describe(
    "checks the staged files, not the files on disk",
    { concurrency: true },
    () => {
        test("passes when the staged files are sound", async () => {
            const { code, output } = await typecheckWithIndex(() => {});
            assert.equal(code, 0, output);
        });

        test("refuses a staged bare deadline that is wrapped on disk", async () => {
            const wrapped = "test.setTimeout(slowed(400000));";
            const onDisk = fs.readFileSync(path.join(repoRoot, kSpec), "utf8");
            assert.ok(onDisk.includes(wrapped), `${kSpec} lacks ${wrapped}`);
            const { code, output } = await typecheckWithIndex((git) => {
                const bare = onDisk.replace(
                    wrapped,
                    "test.setTimeout(400000);",
                );
                const blob = git(["hash-object", "-w", "--stdin"], bare).trim();
                git(["update-index", "--cacheinfo", `100644,${blob},${kSpec}`]);
            });
            assert.equal(code, 1, output);
            assert.match(
                output,
                /motion-tool-basics\.spec\.ts:\d+: a deadline of 400000/,
            );
        });

        test("refuses an import of a file that is on disk but not staged", async () => {
            const helper = "src/BloomE2E/helpers/processMemory.ts";
            assert.ok(fs.existsSync(path.join(repoRoot, helper)));
            const { code, output } = await typecheckWithIndex((git) =>
                git(["update-index", "--force-remove", helper]),
            );
            assert.notEqual(code, 0, output);
            assert.match(
                output,
                /Cannot find module '\.\.\/helpers\/processMemory'/,
            );
        });
    },
);
