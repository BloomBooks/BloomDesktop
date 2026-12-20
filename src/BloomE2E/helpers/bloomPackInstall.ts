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
 */
const kLongestInstallMs = 900000;

/** Where Bloom installs a Bloom Pack under the profile that `environment` names in USERPROFILE. */
function installedCollectionsFolder(
    environment: Record<string, string>,
): string {
    const profile = Object.entries(environment).find(
        ([name]) => name.toUpperCase() === "USERPROFILE",
    )?.[1];
    if (!profile)
        throw new Error(
            "installBloomPack needs USERPROFILE in its environment (makeDownloadProfile), so that " +
                "the pack goes into a profile of the test's and the wait can watch it being unpacked.",
        );
    return Path.join(
        profile,
        "AppData",
        "Local",
        "SIL",
        "Bloom",
        "Collections",
    );
}

/** The installing Bloom's log, which it keeps in its own temp folder `tempDir`, for an error. */
function installingBloomLog(tempDir: string): string {
    const logPath = Path.join(tempDir, "SIL", "Bloom", "Log.txt");
    if (!fs.existsSync(logPath)) return `\nIt left no log at ${logPath}.`;
    return `\nIts log:\n${fs.readFileSync(logPath, "utf8")}`;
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
 * Start Bloom on the Bloom Pack at `packPath`, with `environment` added to its environment, wait
 * until its Bloom Pack Installation box has finished installing and offers OK, press OK, and wait
 * for that Bloom to exit. While another Bloom runs, as the test's own does, the installing Bloom
 * exits after OK (BloomPackInstallDialog.ExitWithoutRunningBloom); one that is still running a
 * minute later is killed, and `exited` says so.
 *
 * `environment` must set USERPROFILE, so that the pack goes into a profile of the test's. The wait
 * for OK has no fixed length, since a pack of many books can take minutes to unpack on a slow disk:
 * it gives up only once Bloom has gone kQuietMs without a sign of progress, that is, without a
 * window of its own coming or going, the box's message changing, or a file being added to the
 * installed-collections folder.
 */
export async function installBloomPack(
    packPath: string,
    environment: Record<string, string>,
): Promise<IBloomPackInstall> {
    const tempRoot = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-pack-install-"),
    );
    const userSettingsDir = Path.join(tempRoot, "user-settings");
    const tempDir = Path.join(tempRoot, "temp");
    fs.mkdirSync(userSettingsDir);
    fs.mkdirSync(tempDir);

    const env = environmentForBloom();
    for (const [name, value] of Object.entries(environment)) {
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
        const wait = await pressOkWhenInstalled(
            pid,
            installedCollectionsFolder(environment),
            slowed(kQuietMs),
        );
        if (wait.message === undefined)
            throw new Error(
                `Bloom (process ${pid}) showed no Bloom Pack Installation box that offered OK, ` +
                    `${wait.lastChange} on ${packPath}` +
                    (exited ? ", and exited." : ".") +
                    `\nWhat its windows showed, by milliseconds since it started:\n${wait.trail}` +
                    (stderr ? `\nIts standard error:\n${stderr}` : "") +
                    installingBloomLog(tempDir),
            );
        const message = wait.message;
        await Promise.race([
            exit,
            new Promise((resolve) => setTimeout(resolve, slowed(60000))),
        ]);
        return { message, exited, stderr };
    } finally {
        if (!exited) killProcessTree([pid]);
        fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5 });
    }
}

/** What the wait for the Bloom Pack Installation box's OK saw. */
interface IInstallWait {
    /** The box's message when it offered OK, or undefined when it never did. */
    message: string | undefined;
    /**
     * Each change in what the installing Bloom showed, one line each: the milliseconds since the
     * wait began, its top-level windows, the box's message and whether OK was enabled, and how many
     * files the installed-collections folder held.
     */
    trail: string;
    /** When the wait gave up, in words, such as "after 120 s without a sign of progress, 130 s after it was started". */
    lastChange: string;
}

/**
 * Wait for the Bloom Pack Installation box of the Bloom with process id `bloomPid` to offer OK,
 * which it does once it has finished installing, read its message, and press OK. The wait gives up
 * once Bloom has gone `quietMs` without a sign of progress (a top-level window of its own coming or
 * going, the box's message changing, or the number of files under `collectionsFolder` changing), or
 * after kLongestInstallMs in all.
 */
async function pressOkWhenInstalled(
    bloomPid: number,
    collectionsFolder: string,
    quietMs: number,
): Promise<IInstallWait> {
    const longestMs = slowed(kLongestInstallMs);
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
function MessageOf($controls) {
  $label = ControlWithId $controls '_message'
  if (-not $label) { return '' }
  $value = $null
  # A BetterLabel is a read-only text box, whose text UI Automation gives as its value.
  if ($label.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value) -and $value.Current.Value) { return $value.Current.Value }
  return $label.Current.Name
}
function Done($message, $lastChange) {
  @{ message = $message; trail = ($trail -join [string][char]10); lastChange = $lastChange } | ConvertTo-Json -Compress
  exit 0
}
while ($true) {
  $now = Get-Date
  # Counting the files reads the folder that Bloom is writing to, so not on every round.
  if (($now - $filesCountedAt).TotalMilliseconds -ge 2000) {
    $filesCountedAt = $now
    try { $files = @([System.IO.Directory]::EnumerateFiles($collections, '*', [System.IO.SearchOption]::AllDirectories)).Count }
    catch [System.IO.IOException] { }
    catch [System.UnauthorizedAccessException] { }
  }
  $windows = @(TopLevelWindowsOf $bloomPid | ForEach-Object { $_.Current.AutomationId })
  $state = 'windows: ' + ($windows -join ', ')
  $box = TopLevelWindowWithId $bloomPid 'BloomPackInstallDialog'
  if ($box) {
    $controls = @(WindowsInside $box)
    $ok = ControlWithId $controls '_okButton'
    $message = MessageOf $controls
    $okEnabled = [bool]($ok -and $ok.Current.IsEnabled)
    $state += '; OK enabled: ' + $okEnabled + '; message: ' + ($message -replace '\\s+', ' ')
    if ($okEnabled) {
      $ok.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
      $trail.Add([string][int]($now - $start).TotalMilliseconds + ' ' + $state + '; files: ' + $files)
      Done $message ''
    }
  }
  $state += '; files: ' + $files
  if ($state -ne $lastState) {
    $trail.Add([string][int]($now - $start).TotalMilliseconds + ' ' + $state)
    $lastState = $state
    $lastProgress = $now
  }
  $sinceStart = [int]($now - $start).TotalSeconds
  if (($now - $lastProgress).TotalMilliseconds -ge $quietMs) {
    Done $null ('after ' + [int]($quietMs / 1000) + ' s without a sign of progress, ' + $sinceStart + ' s after it was started')
  }
  if ($now -ge $end) { Done $null ('in the ' + $sinceStart + ' s that the wait lasts at most, after being started') }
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
    const wait = JSON.parse(output) as {
        message: string | null;
        trail: string;
        lastChange: string;
    };
    return {
        message: wait.message ?? undefined,
        trail: wait.trail,
        lastChange: wait.lastChange,
    };
}
