// Bloom's C# reads output/browser/pageSizesLookup.json (SizeAndOrientation.cs) and cannot do
// without it: C# unit tests that touch page sizes throw, and a Debug Bloom stops on a "Could not
// locate the required file" assertion dialog. Only the front-end build writes that file (the
// build:pageSizes script of src/content), so a worktree whose output/browser was built before the
// file existed, or before DistFiles/pageSizes.json last changed, lacks it or has a stale one until
// someone runs the full `pnpm build`, which agents must not run (src/BloomBrowserUI/AGENTS.md).
//
// ensurePageSizesLookup runs that generator alone when the file is missing or older than its
// inputs. The generator takes well under a second. Besides the lookup it rewrites
// src/content/bookLayout/page-size-mixin.less, from the same pageSizes.json, and touches nothing
// else in output/browser.
//
// go.mjs, build/agent-dotnet.sh and the BloomE2E launch fixture call it. Run it by hand with
// `node scripts/ensurePageSizesLookup.mjs` from the repository root.

import { spawnSync } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const lookupPath = "output/browser/pageSizesLookup.json";
export const generatorInputs = [
    "DistFiles/pageSizes.json",
    "src/content/pageSizes.ts",
];

// True when output/browser/pageSizesLookup.json exists and is at least as new as every file
// that the generator reads.
export const isPageSizesLookupCurrent = (repoRoot) => {
    const lookup = path.join(repoRoot, lookupPath);
    if (!existsSync(lookup)) {
        return false;
    }
    const lookupTime = statSync(lookup).mtimeMs;
    return generatorInputs.every(
        (input) => statSync(path.join(repoRoot, input)).mtimeMs <= lookupTime,
    );
};

// Writes output/browser/pageSizesLookup.json when it is missing or stale. Returns true when it
// ran the generator, false when the file was already current. Throws when the generator fails.
export const ensurePageSizesLookup = (repoRoot, log = console.log) => {
    if (isPageSizesLookupCurrent(repoRoot)) {
        return false;
    }
    log(
        `[pageSizes] ${lookupPath} is missing or older than ${generatorInputs.join(" or ")}; ` +
            "regenerating it with src/content's build:pageSizes.",
    );
    // The same command as build:pageSizes in src/content/package.json, run without pnpm so that
    // it works before `pnpm install` and from any shell.
    const result = spawnSync(
        process.execPath,
        [
            "--experimental-strip-types",
            "--disable-warning=ExperimentalWarning",
            "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
            "pageSizes.ts",
        ],
        { cwd: path.join(repoRoot, "src", "content"), encoding: "utf8" },
    );
    if (result.status !== 0) {
        throw new Error(
            `Could not generate ${lookupPath}: ` +
                (result.error?.message ??
                    (result.stderr || `exit code ${result.status}`)),
        );
    }
    return true;
};

if (
    process.argv[1] &&
    realpathSync(process.argv[1]) ===
        realpathSync(fileURLToPath(import.meta.url))
) {
    const repoRoot = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "..",
    );
    try {
        ensurePageSizesLookup(repoRoot);
    } catch (error) {
        console.error(`[pageSizes] ${error.message}`);
        process.exit(1);
    }
}
