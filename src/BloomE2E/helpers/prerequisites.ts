// The prerequisites that Bloom's installer installs when Windows lacks them (the WebView2 runtime,
// beside the .NET 8 runtimes of installedBloom.ts), a network that the installer cannot download
// them over, and an installed Bloom started as a person starts it, outside the suite's fixture.
//
// Everything here that changes the machine refuses to run anywhere but on CI, as installedBloom.ts
// does: a developer's machine has their own WebView2, which every Bloom needs.

import { expect } from "@playwright/test";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { getInstalledBloomExe } from "../fixtures/installedExe";
import { slowed } from "../fixtures/slowMode";
import { runPowerShell } from "./fileExplorer";

const kRepoRoot = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "..",
);

/** The packages that the alpha channel offers, as Velopack's releases.win.json lists them. */
const kAlphaFeed = "https://bloomlibrary.org/deltasAlpha/releases.win.json";

/**
 * The log that build/ci/install-published-alpha.ps1 has the installer write, in the folder that
 * installPublishedAlpha gives it.
 */
export const kSetupLog = Path.join(
    kRepoRoot,
    "output",
    "installed-bloom",
    "setup.log",
);

function refuseUnlessOnCI() {
    if (!process.env.CI)
        throw new Error(
            "This test removes WebView2 or blocks the network, so it runs only on CI: see " +
                "README.md, 'Testing an installed Bloom'.",
        );
}

/**
 * The PowerShell function WebView2Version, which prints the version of the WebView2 Evergreen
 * runtime that Windows has registered, machine-wide or for this user, or nothing when there is
 * none. Velopack's installer and Microsoft's WebView2 loader both look for the runtime under this
 * key of EdgeUpdate; a version of 0.0.0.0 there means that it was uninstalled.
 */
const kWebView2VersionFunction = `
function WebView2Version {
  $key = 'Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  foreach ($path in "HKLM:\\SOFTWARE\\WOW6432Node\\$key", "HKLM:\\SOFTWARE\\$key", "HKCU:\\SOFTWARE\\$key") {
    $pv = (Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue).pv
    if ($pv -and $pv -ne '0.0.0.0') { return $pv }
  }
}`;

/**
 * The version of the WebView2 Evergreen runtime installed now, such as "143.0.3650.80", or
 * undefined when there is none.
 */
export async function installedWebView2Version(): Promise<string | undefined> {
    const version = await runPowerShell(
        `${kWebView2VersionFunction}
WebView2Version`,
        {},
        slowed(30000),
    );
    return version || undefined;
}

/**
 * Uninstall the WebView2 Evergreen runtime, as on a Windows where it was never installed, with the
 * uninstaller that it installs beside itself, and return what that did. The runner's image has it
 * machine-wide. Throws when it is still installed afterwards.
 */
export async function removeWebView2Runtime(): Promise<string> {
    refuseUnlessOnCI();
    const output = await runPowerShell(
        `${kWebView2VersionFunction}
# Every step reports what it did and any error, and none stops the script, so that a WebView2
# that will not go says why in the test's failure.
function Report($what, [scriptblock]$step) {
  try { & $step } catch { "$what failed: $($_.Exception.Message)" }
}
$roots = @("\${env:ProgramFiles(x86)}\\Microsoft\\EdgeWebView\\Application", "$env:ProgramFiles\\Microsoft\\EdgeWebView\\Application")
$userRoot = "$env:LOCALAPPDATA\\Microsoft\\EdgeWebView\\Application"
function ListWebView2 {
  foreach ($root in $roots + $userRoot + "$env:SystemRoot\\System32\\Microsoft-Edge-WebView") {
    foreach ($exe in @(Get-ChildItem -Path "$root\\*\\msedgewebview2.exe", "$root\\msedgewebview2.exe" -ErrorAction SilentlyContinue)) { "  $($exe.FullName) $($exe.VersionInfo.FileVersion)" }
  }
}
"Registered before: $(WebView2Version)"
"Files before:"
ListWebView2
foreach ($root in $roots + $userRoot) {
  foreach ($setup in @(Get-ChildItem -Path "$root\\*\\Installer\\setup.exe" -ErrorAction SilentlyContinue)) {
    $level = if ($root -eq $userRoot) { @() } else { @('--system-level') }
    $arguments = @('--uninstall', '--msedgewebview', '--verbose-logging', '--force-uninstall') + $level
    Report "Running $($setup.FullName)" {
      $p = Start-Process -FilePath $setup.FullName -ArgumentList $arguments -Wait -PassThru
      "Ran $($setup.FullName) $($arguments -join ' '): exit code $($p.ExitCode)"
    }
  }
}
"Registered after: $(WebView2Version)"
"Files after:"
ListWebView2
foreach ($log in "$env:TEMP\\msedge_installer.log", "$env:SystemRoot\\Temp\\msedge_installer.log") {
  if (Test-Path -LiteralPath $log) { "The end of $($log):"; Get-Content -LiteralPath $log -Tail 25 }
}
exit 0`,
        {},
        slowed(600000),
    );
    const left = await installedWebView2Version();
    expect(
        left,
        `WebView2 should be uninstalled. What the uninstall did:\n${output}`,
    ).toBeUndefined();
    return output;
}

/**
 * Install the WebView2 Evergreen runtime with Microsoft's bootstrapper, unless it is installed
 * already, so that the test files after one that removed it have it even when the install under
 * test failed to put it back.
 */
export async function restoreWebView2Runtime(): Promise<void> {
    if (await installedWebView2Version()) return;
    refuseUnlessOnCI();
    const bootstrapper = Path.join(
        os.tmpdir(),
        "MicrosoftEdgeWebview2Setup.exe",
    );
    const response = await fetch(
        "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
        { signal: AbortSignal.timeout(slowed(120000)) },
    );
    expect(
        response.ok,
        `The WebView2 bootstrapper answered ${response.status}`,
    ).toBe(true);
    fs.writeFileSync(bootstrapper, Buffer.from(await response.arrayBuffer()));
    await runPowerShell(
        `Start-Process -FilePath $env:BLOOM_E2E_SETUP -ArgumentList '/silent', '/install' -Wait`,
        { BLOOM_E2E_SETUP: bootstrapper },
        slowed(600000),
    );
    expect(
        await installedWebView2Version(),
        "Microsoft's bootstrapper should have put WebView2 back",
    ).toBeTruthy();
}

/** The newest version that the alpha feed offers, as build/ci/install-published-alpha.ps1 finds it. */
export async function newestAlphaVersion(): Promise<string> {
    const response = await fetch(kAlphaFeed, {
        signal: AbortSignal.timeout(slowed(30000)),
    });
    expect(response.ok, `${kAlphaFeed} answered ${response.status}`).toBe(true);
    const feed = (await response.json()) as { Assets: { Version: string }[] };
    const parts = (version: string) => version.split(".").map(Number);
    return feed.Assets.map((asset) => asset.Version).sort((a, b) => {
        const [x, y] = [parts(a), parts(b)];
        for (let i = 0; i < Math.max(x.length, y.length); i++)
            if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
        return 0;
    })[0];
}

/**
 * Where build/ci/install-published-alpha.ps1 saves the installer of `version`, in both the forms
 * that the temp folder's path can take (a runner's TEMP is an 8.3 short path).
 */
function installerPaths(version: string): string[] {
    const name = `BloomInstaller.${version}.Alpha.x64.exe`;
    return [
        ...new Set([
            Path.join(os.tmpdir(), name),
            Path.join(fs.realpathSync.native(os.tmpdir()), name),
        ]),
    ];
}

/** The name that the rules of blockInstallerDownloads() carry. */
const kNoDownloadsRuleName = "Bloom e2e: installer cannot download";

/**
 * The names that the installer's downloads of .NET and WebView2 go to (Velopack's runtimes.rs, and
 * the servers that Microsoft's links send them on to).
 */
const kPrerequisiteDomains = [
    "go.microsoft.com",
    "download.microsoft.com",
    "download.visualstudio.microsoft.com",
    "builds.dotnet.microsoft.com",
    "dotnetcli.azureedge.net",
    "dotnetcli.blob.core.windows.net",
    "msedge.sf.dl.delivery.mp.microsoft.com",
    "msedge.f.dl.delivery.mp.microsoft.com",
];

/**
 * Leave the installer of alpha `version` with no network, as on a computer that went offline after
 * the installer was downloaded: a Windows Firewall rule blocks every outbound connection of the
 * installer's exe, and the names of the servers that it downloads .NET and WebView2 from stop
 * resolving (as takeInstalledBloomOffline does for Bloom). The suite and the script that downloads
 * the installer stay online. allowInstallerDownloads() takes the rules away.
 */
export async function blockInstallerDownloads(version: string): Promise<void> {
    refuseUnlessOnCI();
    await allowInstallerDownloads();
    await runPowerShell(
        `$ErrorActionPreference = 'Stop'
foreach ($domain in $env:BLOOM_E2E_DOMAINS.Split(',')) {
  Add-DnsClientNrptRule -Namespace $domain -NameServers '127.0.0.1' -Comment $env:BLOOM_E2E_RULE | Out-Null
}
Clear-DnsClientCache
foreach ($exe in $env:BLOOM_E2E_EXES.Split('|')) {
  New-NetFirewallRule -DisplayName $env:BLOOM_E2E_RULE -Direction Outbound -Action Block -Program $exe | Out-Null
}`,
        {
            BLOOM_E2E_RULE: kNoDownloadsRuleName,
            BLOOM_E2E_DOMAINS: kPrerequisiteDomains.join(","),
            BLOOM_E2E_EXES: installerPaths(version).join("|"),
        },
        slowed(60000),
    );
}

/** Remove the rules that blockInstallerDownloads() added, if there are any. */
export async function allowInstallerDownloads(): Promise<void> {
    await runPowerShell(
        `$ErrorActionPreference = 'Stop'
Get-DnsClientNrptRule | Where-Object { $_.Comment -eq $env:BLOOM_E2E_RULE } | ForEach-Object { Remove-DnsClientNrptRule -Name $_.Name -Force }
Get-NetFirewallRule | Where-Object { $_.DisplayName -eq $env:BLOOM_E2E_RULE } | Remove-NetFirewallRule
Clear-DnsClientCache`,
        { BLOOM_E2E_RULE: kNoDownloadsRuleName },
        slowed(60000),
    );
}

/** What the installer's log holds now, or "" when there is none yet. */
export function readSetupLog(): string {
    return fs.existsSync(kSetupLog) ? fs.readFileSync(kSetupLog, "utf8") : "";
}

/**
 * Start the installed Bloom as a person does, with no arguments, outside the suite's fixture, and
 * return its process id. A Bloom that lacks WebView2 stops before anything that the fixture could
 * attach to.
 */
export function startInstalledBloom(): number {
    const exe = getInstalledBloomExe();
    if (!exe)
        throw new Error(
            "This test needs an installed Bloom: see README.md, 'Testing an installed Bloom'.",
        );
    const child = spawn(exe, [], { detached: true, stdio: "ignore" });
    child.unref();
    if (!child.pid) throw new Error(`Could not start ${exe}`);
    return child.pid;
}

/** The names of the processes that `pid` started, and that they started, at any depth. */
export async function descendantProcessNames(pid: number): Promise<string[]> {
    const output = await runPowerShell(
        `$all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name)
$ids = @([int]$env:BLOOM_E2E_PID)
$names = @()
do {
  $children = @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId })
  $ids += $children.ProcessId
  $names += $children.Name
} while ($children.Count)
$names`,
        { BLOOM_E2E_PID: String(pid) },
        slowed(30000),
    );
    return output ? output.split("\n").map((name) => name.trim()) : [];
}

/** The ids of the processes whose command line contains `text`. */
export async function processesWhoseCommandLineHas(
    text: string,
): Promise<number[]> {
    const output = await runPowerShell(
        `Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:BLOOM_E2E_TEXT) -and $_.ProcessId -ne $PID } |
  ForEach-Object { $_.ProcessId }`,
        { BLOOM_E2E_TEXT: text },
        slowed(30000),
    );
    return output ? output.split("\n").map((id) => Number(id.trim())) : [];
}
