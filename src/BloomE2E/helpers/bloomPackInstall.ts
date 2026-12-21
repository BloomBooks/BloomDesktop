// Installing a Bloom Pack as a person does: by opening the .BloomPack file, which starts Bloom with
// the pack as its argument. Bloom then shows its Bloom Pack Installation box
// (BloomPackInstallDialog), unpacks the pack into the installed-collections folder of its per-user
// data, copies the pack's reader tools settings beside that folder, and offers OK. The box is a
// WinForms window, out of CDP's reach, so this presses OK through Windows UI Automation, which
// reads and presses its controls with no pointer or keystroke, and finds them by their WinForms
// names, so that nothing depends on the words of Bloom's UI language.
//
// Bloom takes a Bloom Pack only as its sole argument, after it has removed the arguments that
// every e2e launch adds (Program.ParseStartupPortArguments), so this Bloom also runs under --e2e.
// It installs into Bloom's per-user data (ProjectContext.GetInstalledCollectionsDirectory and
// GetBloomAppDataFolder), so the caller moves that away from the person's own, by setting
// USERPROFILE to a folder of the test's (makeDownloadProfile in downloadedBooks.ts).

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import {
    environmentForBloom,
    findBloomExe,
    killProcessTree,
    launchWithDontDisturb,
} from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { readLogLines } from "./bloomLog";
import type { IDownloadProfile } from "./downloadedBooks";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

/**
 * How long the installing Bloom may go without a sign of progress before the wait for its OK gives
 * up. Starting Bloom, before its first window shows, has no sign of progress to watch, and took up
 * to 25 s on GitHub's runners.
 */
const kQuietMs = 120000;

/**
 * The longest that the wait for OK may last however steadily Bloom makes progress. A pack of 26
 * books, 57 MB, took up to 95 s to unpack on GitHub's runners, and 2.4 s on a developer's machine.
 * It stays well inside the 10 minutes that the shortest test using this helper has in all, so that
 * a wait that gives up reports what Bloom showed before the test's own timeout stops it.
 */
const kLongestInstallMs = 300000;

/** The installing Bloom's log, which it keeps in its own temp folder `tempDir`, for an error. */
function installingBloomLog(tempDir: string): string {
    const logPath = Path.join(tempDir, "SIL", "Bloom", "Log.txt");
    const lines = readLogLines(logPath);
    return lines.length
        ? `\nIts log:\n${lines.join("\n")}`
        : `\nIt left no log at ${logPath}.`;
}

/** What installing a Bloom Pack did. */
export interface IBloomPackInstall {
    /** What the Bloom Pack Installation box said when it offered OK. */
    message: string;
    /** Whether the Bloom that installed the pack exited by itself after OK was pressed. */
    exited: boolean;
    /** Everything that Bloom wrote to its standard error, where --e2e sends the problems it reports. */
    stderr: string;
}

/**
 * Start Bloom on the Bloom Pack at `packPath`, using `profile` for its per-user data, wait until
 * its Bloom Pack Installation box has finished installing and offers OK, press OK, and wait for
 * that Bloom to exit. While another Bloom runs, as the test's own does, the installing Bloom exits
 * after OK (BloomPackInstallDialog.ExitWithoutRunningBloom); one that is still running a minute
 * later is killed, and `exited` says so.
 *
 * A pack of many books can take minutes to unpack on a slow disk, so the wait for OK goes on while
 * Bloom makes progress, and gives up once Bloom has gone kQuietMs without a sign of it
 * (pressOkWhenInstalled lists the signs), or after kLongestInstallMs in all.
 */
export async function installBloomPack(
    packPath: string,
    profile: IDownloadProfile,
): Promise<IBloomPackInstall> {
    const tempRoot = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-pack-install-"),
    );
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    const tempDir = Path.join(tempRoot, "temp");
    fs.mkdirSync(userSettingsDir);
    fs.mkdirSync(tempDir);

    const env = environmentForBloom();
    for (const [name, value] of Object.entries(profile.environment)) {
        for (const existing of Object.keys(env))
            if (existing.toUpperCase() === name.toUpperCase())
                delete env[existing];
        env[name] = value;
    }
    // A temp folder of its own, so that its log and single-instance token are its own.
    env.TEMP = tempDir;
    env.TMP = tempDir;

    const args = [packPath, "--e2e", "--automation"];
    if (launchWithDontDisturb()) args.push("--dont-disturb");
    args.push("--user-settings-folder", userSettingsDir);
    // Run in the temp folder, so that any relative path Bloom ends up with stays in it.
    const bloom = execFile(findBloomExe(), args, { env, cwd: tempRoot });
    const pid = bloom.pid;
    if (pid === undefined)
        throw new Error(`Could not start Bloom on ${packPath}.`);
    let stderr = "";
    bloom.stderr?.on("data", (d) => (stderr += String(d)));
    let exited = false;
    const exit = new Promise<void>((resolve) =>
        bloom.on("close", () => {
            exited = true;
            resolve();
        }),
    );
    try {
        const quietMs = slowed(kQuietMs);
        const longestMs = slowed(kLongestInstallMs);
        const wait = await pressOkWhenInstalled(
            pid,
            profile.installedCollectionsFolder,
            quietMs,
            longestMs,
        );
        if (wait.message === null) {
            const gaveUp =
                wait.gaveUp === "quiet"
                    ? `after ${quietMs / 1000} s without a sign of progress, ${wait.seconds} s after it was started`
                    : `in the ${longestMs / 1000} s that the wait lasts at most, after it was started`;
            throw new Error(
                `Bloom (process ${pid}) showed no Bloom Pack Installation box that offered OK, ` +
                    `${gaveUp} on ${packPath}` +
                    (exited ? ", and exited." : ".") +
                    `\nWhat it showed, by milliseconds since the wait began:\n${wait.trail}` +
                    (stderr ? `\nIts standard error:\n${stderr}` : "") +
                    installingBloomLog(tempDir),
            );
        }
        await Promise.race([
            exit,
            new Promise((resolve) => setTimeout(resolve, slowed(60000))),
        ]);
        return { message: wait.message, exited, stderr };
    } finally {
        if (!exited) killProcessTree([pid]);
        fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5 });
    }
}

/** What the wait for the Bloom Pack Installation box's OK saw. */
interface IInstallWait {
    /** The box's message when it offered OK, or null when it never did. */
    message: string | null;
    /** Why the wait gave up: Bloom went quiet too long, or the wait reached its longest. */
    gaveUp: "quiet" | "longest" | null;
    /** The seconds from the start of the wait until it ended. */
    seconds: number;
    /**
     * Each change in what the installing Bloom showed, one line each: the milliseconds since the
     * wait began, how many files the installed-collections folder held, its top-level windows, and
     * the box's message and whether OK was enabled.
     */
    trail: string;
}

/**
 * Wait for the Bloom Pack Installation box of the Bloom with process id `bloomPid` to offer OK,
 * which it does once it has finished installing, read its message, and press OK. The wait gives up
 * once Bloom has gone `quietMs` without a sign of progress (a top-level window of its own coming or
 * going, the box's message changing, or the number of files under `collectionsFolder` changing), or
 * after `longestMs` in all.
 */
async function pressOkWhenInstalled(
    bloomPid: number,
    collectionsFolder: string,
    quietMs: number,
    longestMs: number,
): Promise<IInstallWait> {
    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$bloomPid = [int]$env:BLOOM_E2E_PID
$collections = $env:BLOOM_E2E_COLLECTIONS
$quietMs = [int]$env:BLOOM_E2E_QUIET_MS
$start = Get-Date
$end = $start.AddMilliseconds([int]$env:BLOOM_E2E_LONGEST_MS)
$lastProgress = $start
$lastState = $null
$trail = New-Object System.Collections.Generic.List[string]
$files = 0
$filesCountedAt = [DateTime]::MinValue
function Done($message, $gaveUp) {
  @{ message = $message; gaveUp = $gaveUp; seconds = [int]((Get-Date) - $start).TotalSeconds; trail = ($trail -join [string][char]10) } | ConvertTo-Json -Compress
  exit 0
}
while ($true) {
  $now = Get-Date
  # Counting the files reads the folder that Bloom is writing to, so not on every round.
  if (($now - $filesCountedAt).TotalMilliseconds -ge 2000) {
    $filesCountedAt = $now
    try {
      $files = 0
      foreach ($file in [System.IO.Directory]::EnumerateFiles($collections, '*', [System.IO.SearchOption]::AllDirectories)) { $files++ }
    }
    catch [System.IO.IOException] { }
    catch [System.UnauthorizedAccessException] { }
  }
  $state = $null
  $ok = $null
  $message = ''
  try {
    $box = $null
    $ids = foreach ($window in TopLevelWindowsOf $bloomPid) {
      $id = $window.Current.AutomationId
      if ($id -eq 'BloomPackInstallDialog') { $box = $window }
      $id
    }
    $state = 'files: ' + $files + '; windows: ' + (@($ids) -join ', ')
    if ($box) {
      $label = $null
      foreach ($control in WindowsInside $box) {
        switch ($control.Current.AutomationId) {
          '_okButton' { $ok = $control }
          '_message' { $label = $control }
        }
      }
      # Bloom enables OK and then sets the message in one handler on its UI thread, so OK is read
      # first: reading the message waits for that thread, and so gets the message that goes with OK.
      if (-not ($ok -and $ok.Current.IsEnabled)) { $ok = $null }
      if ($label) {
        $value = $null
        # A BetterLabel is a read-only text box, whose text UI Automation gives as its value.
        if ($label.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) { $message = $value.Current.Value }
        if (-not $message) { $message = $label.Current.Name }
      }
      $state += '; OK enabled: ' + [bool]$ok + '; message: ' + ($message -replace '\\s+', ' ')
    }
  }
  catch [System.Windows.Automation.ElementNotAvailableException] {
    # A window closed while it was being read, as Bloom's splash screen does while it starts:
    # look again next round.
    $state = $null
    $ok = $null
  }
  if ($null -ne $state -and $state -ne $lastState) {
    $trail.Add([string][int]($now - $start).TotalMilliseconds + ' ' + $state)
    $lastState = $state
    $lastProgress = $now
  }
  if ($ok) {
    $ok.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    Done $message $null
  }
  if (($now - $lastProgress).TotalMilliseconds -ge $quietMs) { Done $null 'quiet' }
  if ($now -ge $end) { Done $null 'longest' }
  # The box belongs to another process, so there is no event to wait on instead.
  Start-Sleep -Milliseconds 250
}`;
    const output = await new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            {
                encoding: "utf8",
                // Passed in the environment so that nothing needs quoting for PowerShell.
                env: {
                    ...process.env,
                    BLOOM_E2E_PID: String(bloomPid),
                    BLOOM_E2E_COLLECTIONS: collectionsFolder,
                    BLOOM_E2E_QUIET_MS: String(quietMs),
                    BLOOM_E2E_LONGEST_MS: String(longestMs),
                },
                timeout: longestMs + slowed(60000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
    return JSON.parse(output) as IInstallWait;
}
