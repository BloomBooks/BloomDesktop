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
        const probeStart = Date.now();
        const probe = await pressOkWhenInstalled(pid, slowed(900000));
        const message = probe.message;
        const logs: string[] = [];
        const walk = (d: string) => {
            for (const e of fs.readdirSync(d, { withFileTypes: true })) {
                const f = Path.join(d, e.name);
                if (e.isDirectory()) walk(f);
                else if (/log/i.test(e.name) && e.name.endsWith(".txt"))
                    logs.push(f + ":\n" + fs.readFileSync(f, "utf8"));
            }
        };
        try {
            walk(tempDir);
        } catch (e) {
            logs.push(String(e));
        }
        console.log(
            `PROBE install took ${(Date.now() - probeStart) / 1000} s; message=${message}\nPROBE trail:\n${probe.trail}\nPROBE logs:\n${logs.join("\n")}`,
        );
        if (Date.now() - probeStart > 120000)
            throw new Error(
                `PROBE: install took ${(Date.now() - probeStart) / 1000} s\n${probe.trail}\n${logs.join("\n")}`,
            );
        if (message === undefined)
            throw new Error(
                `Bloom (process ${pid}) showed no Bloom Pack Installation box that offered OK within ` +
                    `${slowed(120000) / 1000} s of being started on ${packPath}` +
                    (exited ? ", and exited." : ".") +
                    (stderr ? `\nIts standard error:\n${stderr}` : ""),
            );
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

/**
 * Wait up to `timeoutMs` for the Bloom Pack Installation box of the Bloom with process id
 * `bloomPid` to offer OK, which it does once it has finished installing, read its message, and
 * press OK. Returns the message, or undefined when no such box offered OK in time.
 */
async function pressOkWhenInstalled(
    bloomPid: number,
    timeoutMs: number,
): Promise<{ message: string | undefined; trail: string }> {
    const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$bloomPid = [int]$env:BLOOM_E2E_PID
$deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
$probeStart = Get-Date
$probeLast = ''
$trail = New-Object System.Collections.Generic.List[string]
do {
  $tops = @(TopLevelWindowsOf $bloomPid | ForEach-Object { $_.Current.AutomationId + '/' + $_.Current.Name })
  $box = TopLevelWindowWithId $bloomPid 'BloomPackInstallDialog'
  $probeState = 'tops=' + ($tops -join ';')
  if ($box) {
    $pc = @(WindowsInside $box)
    $pok = ControlWithId $pc '_okButton'
    $pm = ControlWithId $pc '_message'
    $pv = $null; $pmt = ''
    if ($pm -and $pm.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pv)) { $pmt = $pv.Current.Value }
    $probeState += ' ok=' + ($pok -and $pok.Current.IsEnabled) + ' msg=' + $pmt
  }
  if ($probeState -ne $probeLast) { $trail.Add([string][int]((Get-Date) - $probeStart).TotalMilliseconds + ' ' + $probeState); $probeLast = $probeState }
  if ($box) {
    $controls = @(WindowsInside $box)
    $ok = ControlWithId $controls '_okButton'
    if ($ok -and $ok.Current.IsEnabled) {
      $label = ControlWithId $controls '_message'
      $message = ''
      if ($label) {
        $value = $null
        # A BetterLabel is a read-only text box, whose text UI Automation gives as its value.
        if ($label.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) { $message = $value.Current.Value }
        if (-not $message) { $message = $label.Current.Name }
      }
      $ok.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
      @{ message = $message; trail = ($trail -join [string][char]10) } | ConvertTo-Json -Compress
      exit 0
    }
  }
  # The box belongs to another process, so there is no event to wait on instead.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(250, [int]$left)) }
} while ((Get-Date) -lt $deadline)
@{ message = $null; trail = ($trail -join [string][char]10) } | ConvertTo-Json -Compress`;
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
                    BLOOM_E2E_TIMEOUT_MS: String(timeoutMs),
                },
                timeout: timeoutMs + slowed(60000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
    const parsed = JSON.parse(output) as {
        message: string | null;
        trail: string;
    };
    return { message: parsed.message ?? undefined, trail: parsed.trail };
}
