// An old release of Bloom, installed from its published installer, that updates itself to the
// newest release through the release channel's real feed.
//
// Releases before 6.3 were installed by Squirrel, and later ones by Velopack, both in the folder of
// the product "Bloom", not BloomAlpha's:
//
//     Bloom\Update.exe            Squirrel's updater, and Velopack's once Bloom has updated to it
//     Bloom\app-<version>\Bloom.exe   a release that Squirrel installed
//     Bloom\current\Bloom.exe     a release that Velopack installed or updated to
//     Bloom\velopack.log          what Velopack did
//
// Like the helpers of installedBloom.ts, these replace the Bloom on the machine, so they refuse to
// run anywhere but on CI (README.md, "Testing an installed Bloom").

import { expect } from "@playwright/test";
import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { killProcessTree } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { runPowerShell } from "./fileExplorer";
import { refuseUnlessOnCI } from "./installedBloom";

/** The packages that the release channel offers, as Velopack's releases.win.json lists them. */
const kReleaseFeed = "https://bloomlibrary.org/deltas/releases.win.json";

/** Where the installers of Bloom's releases are published. */
const kReleaseInstallers =
    "https://s3.amazonaws.com/bloomlibrary.org/installers";

const kRepoRoot = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "..",
);

/** The folder that installed-bloom.yml uploads, for the logs of the install and the update. */
const kLogFolder = Path.join(kRepoRoot, "output", "installed-bloom");

/** The folder that both Squirrel and Velopack install the release of Bloom in. */
export function releaseFolder(): string {
    return Path.join(process.env.LOCALAPPDATA ?? "", "Bloom");
}

/** The exe of a release that Squirrel installed, such as 6.2.8. */
export function squirrelBloomExe(version: string): string {
    return Path.join(releaseFolder(), `app-${version}`, "Bloom.exe");
}

/** The exe of the release that Velopack installed or updated to. */
export function velopackBloomExe(): string {
    return Path.join(releaseFolder(), "current", "Bloom.exe");
}

/** The newest version that the release channel's feed offers, such as "6.4.5". */
export async function newestPublishedRelease(): Promise<string> {
    const response = await fetch(kReleaseFeed);
    expect(response.ok, `${kReleaseFeed} answered ${response.status}`).toBe(
        true,
    );
    const feed = (await response.json()) as {
        Assets: { Version: string }[];
    };
    const versions = feed.Assets.map((asset) => asset.Version);
    expect(versions.length, `${kReleaseFeed} lists no package`).toBeGreaterThan(
        0,
    );
    return versions.sort(compareVersions).at(-1)!;
}

/** Compare two versions such as "6.2.8" and "6.4.5" part by part, as numbers. */
export function compareVersions(a: string, b: string): number {
    const as = a.split(".").map(Number);
    const bs = b.split(".").map(Number);
    for (let i = 0; i < Math.max(as.length, bs.length); i++) {
        const difference = (as[i] ?? 0) - (bs[i] ?? 0);
        if (difference !== 0) return difference;
    }
    return 0;
}

/**
 * Download the published installer of the release `version` (a Squirrel Setup.exe for 6.2 and
 * earlier) and run it with --silent, which shows no window and, unlike an install that a person
 * runs, does not start Bloom afterwards. Returns the installed exe.
 */
export async function installOldRelease(version: string): Promise<string> {
    refuseUnlessOnCI();
    const installer = `BloomInstaller.${version}.exe`;
    const response = await fetch(`${kReleaseInstallers}/${installer}`);
    expect(response.ok, `downloading ${installer}: ${response.status}`).toBe(
        true,
    );
    const setup = Path.join(
        fs.mkdtempSync(Path.join(os.tmpdir(), "old-release-")),
        installer,
    );
    fs.writeFileSync(setup, Buffer.from(await response.arrayBuffer()));
    await promisify(execFile)(setup, ["--silent"], {
        timeout: slowed(600000),
    });
    const exe = squirrelBloomExe(version);
    await expect
        .poll(() => fs.existsSync(exe), {
            timeout: slowed(60000),
            message: `the installer of ${version} should have installed ${exe}`,
        })
        .toBe(true);
    return exe;
}

/**
 * Start `exe` as a person's double-click on a .bloomCollection does, with no --e2e (a release
 * before 6.5 has none). Returns its process id.
 */
export function startBloomOn(exe: string, collectionFile: string): number {
    const child = spawn(exe, [collectionFile], {
        cwd: Path.dirname(exe),
        detached: true,
        stdio: "ignore",
    });
    child.unref();
    expect(child.pid, `${exe} should have started`).toBeDefined();
    return child.pid!;
}

/** A running Bloom that shows a window. */
export interface IRunningBloom {
    pid: number;
    /** The version of its exe, such as "6.4.5". */
    version: string;
    /** The title of its main window. */
    title: string;
}

/**
 * The running Bloom whose exe is `exe`, other than `otherThanPid`, that shows a window; or undefined
 * when there is none.
 */
export async function findBloomWithWindow(
    exe: string,
    otherThanPid: number,
): Promise<IRunningBloom | undefined> {
    const output = await runPowerShell(
        `
Get-Process -Name Bloom -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -eq $env:BLOOM_E2E_EXE -and $_.Id -ne [int]$env:BLOOM_E2E_OTHER_PID -and $_.MainWindowHandle -ne 0 } |
  Select-Object -First 1 |
  ForEach-Object {
    $v = (Get-Item -LiteralPath $_.Path).VersionInfo
    ConvertTo-Json -Compress -InputObject @{ pid = $_.Id; version = "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"; title = $_.MainWindowTitle }
  }`,
        { BLOOM_E2E_EXE: exe, BLOOM_E2E_OTHER_PID: String(otherThanPid) },
        slowed(30000),
    );
    return output ? (JSON.parse(output) as IRunningBloom) : undefined;
}

/**
 * Wait up to `timeoutMs` for a Bloom whose exe is `exe`, other than `otherThanPid`, to show a
 * window, and return it.
 */
export async function waitForBloomWindow(
    exe: string,
    timeoutMs: number,
    otherThanPid = 0,
): Promise<IRunningBloom> {
    let found: IRunningBloom | undefined;
    await expect
        .poll(
            async () => {
                found = await findBloomWithWindow(exe, otherThanPid);
                return found !== undefined;
            },
            {
                timeout: timeoutMs,
                intervals: [2000],
                message: `${exe} should have shown a window`,
            },
        )
        .toBe(true);
    return found!;
}

/** Start the shortcut `lnk` as a person's double-click does. */
export async function startShortcut(lnk: string): Promise<void> {
    await runPowerShell(
        "Start-Process -FilePath $env:BLOOM_E2E_LNK",
        { BLOOM_E2E_LNK: lnk },
        slowed(30000),
    );
}

/** Kill every process whose exe is in the release's folder: Bloom, and Velopack's updater. */
export async function stopEverythingInReleaseFolder(): Promise<void> {
    const output = await runPowerShell(
        `Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($env:BLOOM_E2E_FOLDER + '\\', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { $_.Id }`,
        { BLOOM_E2E_FOLDER: releaseFolder() },
        slowed(30000),
    );
    killProcessTree(output.split(/\s+/).filter(Boolean).map(Number));
}

/**
 * Copy the logs of the install and the update into the folder that installed-bloom.yml uploads:
 * Squirrel's and Velopack's logs in the release's folder, and the Setup's own. Bloom's own logs
 * (%TEMP%\SIL\Bloom) the workflow collects itself.
 */
export function keepReleaseLogs(): void {
    fs.mkdirSync(kLogFolder, { recursive: true });
    const logs = [
        Path.join(releaseFolder(), "velopack.log"),
        Path.join(releaseFolder(), "SquirrelSetup.log"),
        Path.join(
            process.env.LOCALAPPDATA ?? "",
            "SquirrelTemp",
            "SquirrelSetup.log",
        ),
    ];
    logs.forEach((log, index) => {
        if (fs.existsSync(log))
            fs.copyFileSync(
                log,
                Path.join(kLogFolder, `release-${index}-${Path.basename(log)}`),
            );
    });
}

/**
 * Uninstall the release, with Velopack's uninstaller once Bloom has updated to a Velopack release
 * and with Squirrel's before, so that no later test finds its shortcuts or its Bloom.exe. Does
 * nothing when it is not installed.
 */
export async function uninstallRelease(): Promise<void> {
    refuseUnlessOnCI();
    await stopEverythingInReleaseFolder();
    const updater = Path.join(releaseFolder(), "Update.exe");
    if (!fs.existsSync(updater)) return;
    const args = fs.existsSync(velopackBloomExe())
        ? ["--silent", "uninstall"]
        : ["--uninstall"];
    await promisify(execFile)(updater, args, { timeout: slowed(300000) });
}
