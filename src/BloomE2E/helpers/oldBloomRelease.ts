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
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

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

/**
 * Wait up to `timeoutMs` for the license dialog of the old Bloom whose process id is `bloomPid`,
 * press its Accept button, and return the dialog's title. Bloom 6.2's WinForms controls reach UI
 * Automation only as plain panes, with no WinForms Name (`LicenseDialog`, `_acceptButton`, which
 * helpers/licenseDialog.ts looks for) and no Invoke pattern. So this finds the dialog as the window
 * that holds one WinForms button, and presses the button with the Win32 message BM_CLICK, which
 * needs no pointer or focus.
 */
export async function acceptOldLicenseDialog(
    bloomPid: number,
    timeoutMs: number,
): Promise<string> {
    return runPowerShell(
        `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
Add-Type -Namespace BloomE2E -Name ButtonClick -MemberDefinition @'
[DllImport("user32.dll")]
public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
'@
$kBmClick = 0x00F5
$deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
do {
  foreach ($window in @(TopLevelWindowsOf $env:BLOOM_E2E_PID)) {
    $buttons = @(WindowsInside $window | Where-Object { $_.Current.ClassName -like 'WindowsForms10.BUTTON.*' })
    if ($buttons.Count -eq 1 -and $buttons[0].Current.IsEnabled) {
      $title = $window.Current.Name
      if (-not [BloomE2E.ButtonClick]::PostMessage([IntPtr]$buttons[0].Current.NativeWindowHandle, $kBmClick, [IntPtr]::Zero, [IntPtr]::Zero)) {
        throw "Could not send BM_CLICK to the Accept button of Bloom's license dialog."
      }
      $title
      exit 0
    }
  }
  # The dialog belongs to another process, so there is no event to wait on instead.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(500, [int]$left)) }
} while ((Get-Date) -lt $deadline)
throw "Bloom (process $($env:BLOOM_E2E_PID)) showed no license dialog with an enabled Accept button within $($env:BLOOM_E2E_TIMEOUT_MS) ms."`,
        {
            BLOOM_E2E_PID: String(bloomPid),
            BLOOM_E2E_TIMEOUT_MS: String(timeoutMs),
        },
        timeoutMs + slowed(30000),
    );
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
async function findBloomWithWindow(
    exe: string,
    otherThanPid: number,
): Promise<IRunningBloom | undefined> {
    // While Bloom updates, its processes start and quit all the time, and reading one that has
    // just quit throws: such a process is passed over, and the script still succeeds.
    const output = await runPowerShell(
        `
foreach ($process in @(Get-Process -Name Bloom -ErrorAction SilentlyContinue)) {
  try {
    if ($process.Id -eq [int]$env:BLOOM_E2E_OTHER_PID -or $process.Path -ne $env:BLOOM_E2E_EXE -or $process.MainWindowHandle -eq 0) { continue }
    $v = (Get-Item -LiteralPath $process.Path).VersionInfo
    ConvertTo-Json -Compress -InputObject @{ pid = $process.Id; version = "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"; title = $process.MainWindowTitle }
    break
  } catch { }
}
exit 0`,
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

/**
 * Wait up to `timeoutMs` for a Bloom whose exe is `exe` to show a main window whose title names the
 * collection `collectionName`, as Bloom's window does once the collection is open, and return it.
 */
export async function waitForCollectionWindow(
    exe: string,
    collectionName: string,
    timeoutMs: number,
): Promise<IRunningBloom> {
    let shown: IRunningBloom | undefined;
    await expect
        .poll(
            async () => {
                shown = await findBloomWithWindow(exe, 0);
                return shown?.title ?? "";
            },
            {
                timeout: timeoutMs,
                intervals: [2000],
                message: `${exe}'s main window should name the collection ${collectionName}`,
            },
        )
        .toContain(collectionName);
    return shown!;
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
        `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:BLOOM_E2E_FOLDER + '\\', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { $_.ProcessId }`,
        { BLOOM_E2E_FOLDER: releaseFolder() },
        slowed(30000),
    );
    killProcessTree(output.split(/\s+/).filter(Boolean).map(Number));
}

/** One process as Windows lists it: `started` tells it apart from a later process with its id. */
export interface IWindowsProcess {
    pid: number;
    /** When Windows started it, as an ISO time in UTC. */
    started: string;
    name: string;
    exe: string;
}

/**
 * The process that has the id `pid` now, or undefined when none has. Windows gives the id of a
 * process that has ended to a process that starts later, so a check by id alone (isRunning) can
 * take another process for one that has ended; compare `started` to tell them apart.
 */
export async function processWithId(
    pid: number,
): Promise<IWindowsProcess | undefined> {
    const output = await runPowerShell(
        `$p = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$env:BLOOM_E2E_PID)"
if ($p) { ConvertTo-Json -Compress -InputObject @{ pid = [int]$p.ProcessId; started = $p.CreationDate.ToUniversalTime().ToString('o'); name = "$($p.Name)"; exe = "$($p.ExecutablePath)" } }`,
        { BLOOM_E2E_PID: String(pid) },
        slowed(30000),
    );
    return output ? (JSON.parse(output) as IWindowsProcess) : undefined;
}

/**
 * What every process in the release's folder is and shows, as JSON: its id, exe, command line, and
 * the title and UI Automation id (a WinForms form's Name) of each of its visible top-level windows.
 * For a failure's evidence.
 */
export async function describeReleaseProcesses(): Promise<string> {
    return runPowerShell(
        `Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$found = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:BLOOM_E2E_FOLDER + '\\', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object {
  [pscustomobject]@{
    pid = $_.ProcessId
    exe = $_.ExecutablePath
    commandLine = $_.CommandLine
    windows = @(TopLevelWindowsOf $_.ProcessId | ForEach-Object {
      [pscustomobject]@{
        window = "$($_.Current.AutomationId): $($_.Current.Name)"
        controls = @(WindowsInside $_ | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName) $($_.Current.ClassName) '$($_.Current.AutomationId)': $($_.Current.Name)" })
      }
    })
  }
})
ConvertTo-Json -InputObject $found -Depth 5`,
        { BLOOM_E2E_FOLDER: releaseFolder() },
        slowed(60000),
    );
}

/** Save a picture of the whole screen as the PNG `file`. For a failure's evidence. */
export async function saveScreenPicture(file: string): Promise<void> {
    await runPowerShell(
        `Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bitmap.Save($env:BLOOM_E2E_FILE, [System.Drawing.Imaging.ImageFormat]::Png)`,
        { BLOOM_E2E_FILE: file },
        slowed(60000),
    );
}

/**
 * Copy the logs of the install and the update into the folder that installed-bloom.yml uploads:
 * Squirrel's and Velopack's logs in the release's folder, the Setup's own, and Bloom's. Bloom's
 * log (%TEMP%\SIL\Bloom\Log.txt) the workflow collects too, but the uninstall starts Bloom, which
 * replaces it, so it is kept here before the uninstall.
 */
export function keepReleaseLogs(): void {
    fs.mkdirSync(kLogFolder, { recursive: true });
    const bloomLogs = Path.join(os.tmpdir(), "SIL", "Bloom");
    const logs = [
        Path.join(releaseFolder(), "velopack.log"),
        Path.join(releaseFolder(), "SquirrelSetup.log"),
        Path.join(
            process.env.LOCALAPPDATA ?? "",
            "SquirrelTemp",
            "SquirrelSetup.log",
        ),
        ...(fs.existsSync(bloomLogs)
            ? fs
                  .readdirSync(bloomLogs)
                  .filter((name) => /^Log.*\.txt$/i.test(name))
                  .map((name) => Path.join(bloomLogs, name))
            : []),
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
