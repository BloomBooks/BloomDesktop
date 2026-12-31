// Runs the package's `typecheck` script on the staged version of src/BloomE2E, which is what git is
// about to commit, whatever the files on disk hold. The pre-commit hook runs it
// (src/BloomBrowserUI/.vite-hooks/pre-commit):
//
//   node scripts/typecheckStaged.mjs
//
// It copies the staged files to a folder inside src/BloomE2E, so that the copy finds this package's
// node_modules by the ordinary search up through the parent folders. Do not link node_modules into
// a copy somewhere else instead: a cleanup that follows the link empties the real folder.
//
// The few front-end modules that the helpers import are read from src/BloomBrowserUI on disk, not
// from the staged version.

import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const e2eFolder = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repoRoot = path.dirname(path.dirname(e2eFolder));

/** Copies the staged version of src/BloomE2E into `copyRoot`, and returns the copy's folder. */
function copyStagedFiles(copyRoot) {
    // Git reads the index that GIT_INDEX_FILE names, which is how a hook sees `git commit -a`.
    const git = (args, input) =>
        execFileSync("git", args, { cwd: repoRoot, input });
    const staged = git(["ls-files", "-z", "--", "src/BloomE2E"]);
    const prefix = path.relative(repoRoot, copyRoot).replaceAll("\\", "/");
    git(["checkout-index", "-z", "--stdin", `--prefix=${prefix}/`], staged);
    return path.join(copyRoot, "src", "BloomE2E");
}

/**
 * Makes the copy's imports of ../BloomBrowserUI, which the copy does not hold, resolve to the real
 * folder. Only that folder: were src/BloomE2E a root too, an import of a file that is on disk but
 * not staged would pass.
 */
function resolveFrontEndImports(copy) {
    const config = path.join(copy, "tsconfig.json");
    fs.renameSync(config, path.join(copy, "tsconfig.staged.json"));
    fs.writeFileSync(
        config,
        JSON.stringify({
            extends: "./tsconfig.staged.json",
            compilerOptions: {
                rootDirs: [
                    path.join(path.dirname(copy), "BloomBrowserUI"),
                    path.join(repoRoot, "src", "BloomBrowserUI"),
                ],
            },
        }),
    );
}

// Ctrl-C ends the typecheck too. With a handler here it does not end this process first, so the copy is
// still deleted.
process.on("SIGINT", () => {});

// The name starts with a dot so that a typecheck of src/BloomE2E itself skips the folder.
const copyRoot = fs.mkdtempSync(path.join(e2eFolder, ".staged-"));
try {
    const copy = copyStagedFiles(copyRoot);
    resolveFrontEndImports(copy);
    const { status } = spawnSync(process.execPath, ["--run", "typecheck"], {
        cwd: copy,
        stdio: "inherit",
    });
    process.exitCode = status ?? 1;
} finally {
    fs.rmSync(copyRoot, { recursive: true, force: true });
}
