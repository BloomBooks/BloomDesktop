// An installed Bloom that updates itself for real: what the update feed offers it, the packages it
// has, and the Bloom that an update starts.
//
// The run names the installed Bloom in BLOOM_E2E_INSTALLED_EXE (README.md, "Testing an installed
// Bloom"). Velopack installs Bloom as
//
//     BloomAlpha\Update.exe              Velopack's updater
//     BloomAlpha\velopack.log            what Velopack did, in Bloom and in the updater
//     BloomAlpha\current\BloomAlpha.exe  Bloom
//     BloomAlpha\packages\*.nupkg        the full package of the installed version, which a delta
//                                        package is applied to

import { expect } from "@playwright/test";
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { IBloomApp } from "../fixtures/bloomTest";
import { getInstalledBloomExe } from "../fixtures/installedExe";
import { killProcessTree } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { runPowerShell } from "./fileExplorer";
import { isRunning, updateToastStrings } from "./updates";

/** The packages that the alpha channel offers, as Velopack's releases.win.json lists them. */
const kAlphaFeed = "https://bloomlibrary.org/deltasAlpha/releases.win.json";

const kRepoRoot = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "..",
);

/** Longer than the download and the installer's own limit in the script put together. */
export const kInstallTimeoutMs = slowed(900000);

/** The exe of the installed Bloom under test. Throws when the run names none. */
function installedBloomExe(): string {
    const exe = getInstalledBloomExe();
    if (!exe)
        throw new Error(
            "This test needs an installed Bloom: see README.md, 'Testing an installed Bloom'.",
        );
    return exe;
}

/**
 * Install the alpha that is `versionsBeforeNewest` versions older than the newest, silently, with
 * build/ci/install-published-alpha.ps1. A test file calls it in a beforeAll that uses no fixture,
 * so that it runs before Bloom starts; then each file begins with the version that it needs,
 * whatever the file before it left. The installer's log goes to output/installed-bloom, which
 * installed-bloom.yml uploads.
 *
 * It replaces this user's Bloom alpha, so it refuses to run anywhere but on CI.
 */
export async function installPublishedAlpha(
    versionsBeforeNewest: number,
): Promise<void> {
    if (!process.env.CI)
        throw new Error(
            "Tests of an installed Bloom replace the Bloom alpha on the machine, so they run " +
                "only on CI: see README.md, 'Testing an installed Bloom'.",
        );
    const { stdout } = await promisify(execFile)(
        "pwsh",
        [
            "-NoProfile",
            "-File",
            Path.join(kRepoRoot, "build", "ci", "install-published-alpha.ps1"),
            "-VersionsBeforeNewest",
            String(versionsBeforeNewest),
            "-LogFolder",
            Path.join(kRepoRoot, "output", "installed-bloom"),
        ],
        { timeout: kInstallTimeoutMs },
    );
    console.log(stdout.trim());
}

/** The file names of the packages that the alpha update feed lists now. */
export async function readAlphaFeed(): Promise<string[]> {
    const response = await fetch(kAlphaFeed, {
        signal: AbortSignal.timeout(slowed(30000)),
    });
    expect(response.ok, `${kAlphaFeed} answered ${response.status}`).toBe(true);
    const feed = (await response.json()) as { Assets: { FileName: string }[] };
    return feed.Assets.map((asset) => asset.FileName);
}

/** The folder that Velopack installed Bloom in, the parent of `current`. */
function installFolder(): string {
    return Path.dirname(Path.dirname(installedBloomExe()));
}

/**
 * What Velopack logged in the Bloom whose process id is `pid`, such as which packages it
 * downloaded. The log also holds the lines of the installer, the updater and every earlier Bloom;
 * each line starts with its process, as "[lib-csharp:6936]".
 */
export function readVelopackLogOf(pid: number): string {
    return fs
        .readFileSync(Path.join(installFolder(), "velopack.log"), "utf8")
        .split(/\r?\n/)
        .filter((line) => line.startsWith(`[lib-csharp:${pid}]`))
        .join("\n");
}

/** The names of the packages that the installed Bloom has on disk. */
export function installedPackages(): string[] {
    return fs
        .readdirSync(Path.join(installFolder(), "packages"))
        .filter((name) => name.endsWith(".nupkg"));
}

/** The Bloom that Velopack started after it installed an update. */
interface IUpdatedBloom {
    pid: number;
    /** The version of the exe that it runs, such as "6.6.1809". */
    version: string;
}

/**
 * Click "Restart Bloom to Update", wait until Velopack has installed the update and started the new
 * Bloom, stop that Bloom, and return its version. bloomApp.restart() then starts the new version
 * on the test's own collection.
 */
export async function restartToUpdate(bloomApp: IBloomApp): Promise<string> {
    const oldPid = bloomApp.bloomPid;
    const { restart } = await updateToastStrings(bloomApp.page);
    await bloomApp.page
        .getByRole("button", { name: restart, exact: true })
        .first()
        .click();
    await expect
        .poll(() => isRunning(oldPid), {
            timeout: slowed(60000),
            message: "Bloom should have quit to install the update",
        })
        .toBe(false);
    const updated = await waitForUpdatedBloom(oldPid);
    killProcessTree([updated.pid]);
    return updated.version;
}

/**
 * Wait for the Bloom that Velopack starts once it has installed an update to show a window, and
 * return it. `oldPid` is the Bloom that quit for the update.
 *
 * Velopack starts it with no arguments, so it is an ordinary Bloom, without --e2e or the test's
 * collection and user settings. On a machine where nobody has used Bloom, it waits at the license
 * dialog, before its server is up, so this looks for its process and not for its server. Velopack
 * also runs the exe for a moment while it installs, to tell the old and the new version about the
 * update; those show no window.
 */
async function waitForUpdatedBloom(oldPid: number): Promise<IUpdatedBloom> {
    const exe = installedBloomExe();
    let updated: IUpdatedBloom | undefined;
    await expect
        .poll(
            async () => {
                updated = await findInstalledBloomWithWindow(exe, oldPid);
                return updated !== undefined;
            },
            {
                timeout: slowed(180000),
                message: `Velopack should have started ${exe} again after the update`,
            },
        )
        .toBe(true);
    return updated!;
}

/**
 * The running Bloom whose exe is `exe` and which shows a window, other than `oldPid`, or undefined
 * when there is none.
 */
async function findInstalledBloomWithWindow(
    exe: string,
    oldPid: number,
): Promise<IUpdatedBloom | undefined> {
    const output = await runPowerShell(
        `
Get-Process |
  Where-Object { $_.Path -eq $env:BLOOM_E2E_EXE -and $_.Id -ne [int]$env:BLOOM_E2E_OLD_PID -and $_.MainWindowHandle -ne 0 } |
  Select-Object -First 1 |
  ForEach-Object {
    $v = $_.MainModule.FileVersionInfo
    "$($_.Id) $($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"
  }`,
        { BLOOM_E2E_EXE: exe, BLOOM_E2E_OLD_PID: String(oldPid) },
        slowed(30000),
    );
    if (!output) return undefined;
    const [pid, version] = output.split(" ");
    return { pid: Number(pid), version };
}
