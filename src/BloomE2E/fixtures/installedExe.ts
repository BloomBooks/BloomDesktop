// Which installed Bloom a run tests, if any.

import * as fs from "node:fs";

/**
 * The variable that points the suite at an installed Bloom: the full path of its exe, such as
 * %LocalAppData%\BloomAlpha\current\BloomAlpha.exe. Every Bloom that the run launches is then that
 * one, and nothing has to be built. See README.md, "Testing an installed Bloom".
 */
export const kInstalledExeVariable = "BLOOM_E2E_INSTALLED_EXE";

/**
 * The exe of the installed Bloom that this run tests, or undefined when it tests the Bloom built
 * in this worktree. Throws when the variable names a file that does not exist, rather than
 * quietly testing the built Bloom instead.
 */
export function getInstalledBloomExe(): string | undefined {
    const exe = process.env[kInstalledExeVariable]?.trim();
    if (!exe) return undefined;
    if (!fs.existsSync(exe))
        throw new Error(
            `${kInstalledExeVariable} names ${exe}, which does not exist.`,
        );
    return exe;
}
