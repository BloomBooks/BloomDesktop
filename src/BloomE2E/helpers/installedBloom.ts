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

import { expect, test, type Page } from "@playwright/test";
import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { IBloomApp } from "../fixtures/bloomTest";
import {
    getInstalledBloomExe,
    kInstalledExeVariable,
} from "../fixtures/installedExe";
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
 * Throw unless this run is on CI. Every helper here that installs or removes software on the
 * machine calls it before it changes anything, since a developer's machine has their own Bloom
 * alpha and .NET, which these helpers would replace or remove. So do the helpers of
 * oldBloomRelease.ts, which replace a developer's Bloom release.
 */
export function refuseUnlessOnCI() {
    if (!process.env.CI)
        throw new Error(
            "Tests of an installed Bloom replace the Bloom alpha on the machine and may remove " +
                ".NET, so they run only on CI: see README.md, 'Testing an installed Bloom'.",
        );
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
    refuseUnlessOnCI();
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

/** The kinds of local account that installPublishedAlphaAsLocalUser() can install as. */
export type LocalAccountKind = "standard" | "administrator";

/** What installPublishedAlphaAsLocalUser() found, as the account that installed Bloom saw it. */
export interface ILocalUserInstall {
    /** The account that ran the installer, as DOMAIN\name. */
    user: string;
    /**
     * Whether that account's token acts as the Administrators group. Under UAC, an administrator's
     * process that was not elevated does not: its token has that group only to deny access.
     */
    isAdministrator: boolean;
    /** Whether that account's token lists the Administrators group at all, to use or only to deny. */
    hasAdministratorsGroup: boolean;
    /**
     * The SID of the token's integrity level: S-1-16-8192 (Medium) for a process that is not
     * elevated, S-1-16-12288 (High) for an elevated one.
     */
    integrityLevel: string | null;
    /** The culture of that account when the installer ran, such as "es-MX". */
    culture: string;
    /** The exit code of build/ci/install-published-alpha.ps1, which fails when the installer does. */
    exitCode: number;
    /** What that script printed, its errors included. */
    output: string;
    /** That account's own LocalAppData folder. */
    localAppData: string;
    /** The installed Bloom in that folder, or null when there is none. */
    exe: string | null;
    /** The version of that exe, such as "6.6.1809", or null. */
    version: string | null;
    /** The DisplayName of Bloom's entry under that account's HKCU uninstall key, or null. */
    uninstallEntry: string | null;
    /** What the installer wrote to its log (setup.log), or null when it wrote none. */
    setupLog: string | null;
}

/** The local accounts that installPublishedAlphaAsLocalUser() makes, and removes afterwards. */
export const kLocalUsers: Record<LocalAccountKind, string> = {
    standard: "BloomE2EStandard",
    administrator: "BloomE2EAdmin",
};

/** The folder that each local account runs the install in, which that account may write to. */
const kLocalUserFolders: Record<LocalAccountKind, string> = {
    standard: "C:\\bloom-e2e-standard-user",
    administrator: "C:\\bloom-e2e-administrator",
};

/** The well-known SIDs of the local groups that the accounts join, whatever the language of Windows. */
const kGroupSids: Record<LocalAccountKind, string> = {
    standard: "S-1-5-32-545", // Users
    administrator: "S-1-5-32-544", // Administrators
};

/**
 * Make a local account, a member of Users (`standard`) or of Administrators (`administrator`), and,
 * signed in as that account, set its culture to `culture` and install the newest published alpha
 * silently with build/ci/install-published-alpha.ps1, as a person signed in to that account would.
 * Then read, as that account, what the install left: the installed exe in its own LocalAppData and
 * its own uninstall entry in HKCU, and what its token was.
 *
 * It signs in with Start-Process -Credential -LoadUserProfile, which starts the process with that
 * account's own token and an environment made from its own profile, not the runner's. Under UAC
 * that token is not elevated, even for an administrator, as after signing in to Windows. Making
 * the account needs the administrator's rights that a runner's user has, and changes the machine,
 * so this refuses to run anywhere but on CI. removeLocalUser() takes the account away again.
 */
export async function installPublishedAlphaAsLocalUser(
    kind: LocalAccountKind,
    culture: string,
): Promise<ILocalUserInstall> {
    refuseUnlessOnCI();
    if (!/^[a-z]{2}-[A-Z]{2}$/.test(culture))
        throw new Error(`"${culture}" is not a culture name such as es-MX.`);
    const folder = kLocalUserFolders[kind];
    await removeLocalUser(kind);
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(
        Path.join(kRepoRoot, "build", "ci", "install-published-alpha.ps1"),
        Path.join(folder, "install-published-alpha.ps1"),
    );
    // What the account runs. It gets none of this process's environment, so the culture is written
    // into it. It always writes result.json, so that a failed install still says why.
    fs.writeFileSync(
        Path.join(folder, "as-local-user.ps1"),
        `$ErrorActionPreference = 'Stop'
$folder = $PSScriptRoot
$pwsh = (Get-Process -Id $PID).Path
Set-Culture '${culture}'
$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
# whoami lists every group of the token, those that only deny access and its integrity level too.
# Its SID column is the same in every language of Windows.
$groups = @(whoami /groups /fo csv | ConvertFrom-Csv -Header Name, Type, SID, Attributes | Select-Object -ExpandProperty SID)
$localAppData = [Environment]::GetFolderPath('LocalApplicationData')
# Windows makes the Startup folder when a person first signs in to the desktop, which this account
# never does. Without it, Velopack's search for Bloom's shortcuts logs an [ERROR] that it cannot
# find the folder, which a person's install never shows.
New-Item -ItemType Directory -Force -Path (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\Startup') | Out-Null
# A new process, so that it starts with the culture just set, as it would after signing in again.
$output = & $pwsh -NoProfile -File (Join-Path $folder 'install-published-alpha.ps1') -VersionsBeforeNewest 0 -LogFolder $folder 2>&1 | Out-String
$exitCode = $LASTEXITCODE
$exe = Join-Path $localAppData 'BloomAlpha\\current\\BloomAlpha.exe'
$version = $null
if (Test-Path -LiteralPath $exe) {
  $v = (Get-Item -LiteralPath $exe).VersionInfo
  $version = "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"
} else { $exe = $null }
$entry = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue |
  Where-Object { $_.DisplayName -like 'Bloom*' } | Select-Object -First 1
[ordered]@{
  user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  isAdministrator = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  hasAdministratorsGroup = $groups -contains 'S-1-5-32-544'
  integrityLevel = $groups | Where-Object { $_ -like 'S-1-16-*' } | Select-Object -First 1
  culture = (& $pwsh -NoProfile -Command '(Get-Culture).Name' | Out-String).Trim()
  exitCode = $exitCode
  output = $output
  localAppData = $localAppData
  exe = $exe
  version = $version
  uninstallEntry = if ($entry) { $entry.DisplayName } else { $null }
} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $folder 'result.json') -Encoding utf8
`,
    );
    try {
        await runPowerShell(
            `$ErrorActionPreference = 'Stop'
$name = $env:BLOOM_E2E_USER
$folder = $env:BLOOM_E2E_FOLDER
# A password that meets Windows' complexity rules, used only here.
$secure = ConvertTo-SecureString ('Aa1!' + [guid]::NewGuid().ToString('N')) -AsPlainText -Force
New-LocalUser -Name $name -Password $secure -PasswordNeverExpires -AccountNeverExpires -Description 'Bloom e2e: a local user' | Out-Null
Add-LocalGroupMember -SID $env:BLOOM_E2E_GROUP_SID -Member $name
icacls $folder /grant "$($name):(OI)(CI)M" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "icacls could not let $name write to $folder." }
$credential = New-Object System.Management.Automation.PSCredential("$env:COMPUTERNAME\\$name", $secure)
$pwsh = (Get-Command pwsh).Source
$process = Start-Process $pwsh -Credential $credential -LoadUserProfile -WorkingDirectory $folder -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile', '-File', (Join-Path $folder 'as-local-user.ps1')
# Reading the handle now is what makes ExitCode available later.
$null = $process.Handle
if (-not $process.WaitForExit([int]$env:BLOOM_E2E_WAIT_MS)) {
  $process.Kill()
  throw "The install as $name had not finished in time."
}
if (-not (Test-Path -LiteralPath (Join-Path $folder 'result.json'))) {
  throw "The install as $name exited with code $($process.ExitCode) and wrote no result.json."
}`,
            {
                BLOOM_E2E_USER: kLocalUsers[kind],
                BLOOM_E2E_FOLDER: folder,
                BLOOM_E2E_GROUP_SID: kGroupSids[kind],
                BLOOM_E2E_WAIT_MS: String(kInstallTimeoutMs),
            },
            kInstallTimeoutMs + slowed(60000),
        );
    } finally {
        // installed-bloom.yml uploads this folder. The installer's log is copied even when the
        // install failed or timed out, since afterAll deletes the folder that it was written in.
        const logFolder = Path.join(kRepoRoot, "output", "installed-bloom");
        fs.mkdirSync(logFolder, { recursive: true });
        const log = Path.join(folder, "setup.log");
        if (fs.existsSync(log))
            fs.copyFileSync(
                log,
                Path.join(logFolder, `setup-${kind}-user-${culture}.log`),
            );
    }
    const log = Path.join(folder, "setup.log");
    // Set-Content -Encoding utf8 in Windows PowerShell and pwsh alike may start with a BOM.
    return {
        ...JSON.parse(
            fs
                .readFileSync(Path.join(folder, "result.json"), "utf8")
                .replace(/^\uFEFF/, ""),
        ),
        setupLog: fs.existsSync(log) ? fs.readFileSync(log, "utf8") : null,
    } as ILocalUserInstall;
}

/**
 * Remove the account that installPublishedAlphaAsLocalUser() made, with its profile, which holds
 * the Bloom that it installed, and the folder that it ran in. Does nothing when there is none.
 */
export async function removeLocalUser(kind: LocalAccountKind): Promise<void> {
    refuseUnlessOnCI();
    await runPowerShell(
        `$ErrorActionPreference = 'Stop'
$user = Get-LocalUser -Name $env:BLOOM_E2E_USER -ErrorAction Ignore
if ($user) {
  Get-CimInstance Win32_UserProfile | Where-Object { $_.SID -eq $user.SID.Value } | Remove-CimInstance
  Remove-LocalUser -SID $user.SID
}
if (Test-Path -LiteralPath $env:BLOOM_E2E_FOLDER) { Remove-Item -LiteralPath $env:BLOOM_E2E_FOLDER -Recurse -Force }`,
        {
            BLOOM_E2E_USER: kLocalUsers[kind],
            BLOOM_E2E_FOLDER: kLocalUserFolders[kind],
        },
        slowed(120000),
    );
}

/** Windows' settings for User Account Control, from HKLM\...\Policies\System. */
export interface IUacSettings {
    /** 1 when UAC is on. Changing it takes a restart of Windows. */
    EnableLUA: number | null;
    /** What UAC does when an administrator's program asks to be elevated: 5, Windows' default, asks for consent. */
    ConsentPromptBehaviorAdmin: number | null;
    /** 1 when UAC asks on the secure desktop, as Windows does by default. */
    PromptOnSecureDesktop: number | null;
}

const kUacKey =
    "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System";

/** Read Windows' User Account Control settings. */
export async function readUacSettings(): Promise<IUacSettings> {
    return JSON.parse(
        await runPowerShell(
            `$key = Get-ItemProperty -LiteralPath $env:BLOOM_E2E_KEY
[ordered]@{
  EnableLUA = $key.EnableLUA
  ConsentPromptBehaviorAdmin = $key.ConsentPromptBehaviorAdmin
  PromptOnSecureDesktop = $key.PromptOnSecureDesktop
} | ConvertTo-Json -Compress`,
            { BLOOM_E2E_KEY: kUacKey },
            slowed(30000),
        ),
    ) as IUacSettings;
}

/**
 * Set User Account Control to ask an administrator for consent, on the secure desktop, as Windows
 * does by default (a GitHub runner's image elevates without asking). These settings take effect
 * without a restart; whether UAC is on at all (EnableLUA) does not, so this leaves that alone.
 * Returns the settings as they were, for restoreUacSettings(). It changes the machine, so it
 * refuses to run anywhere but on CI.
 */
export async function setDefaultUacPrompts(): Promise<IUacSettings> {
    refuseUnlessOnCI();
    const before = await readUacSettings();
    await writeUacSettings({
        ConsentPromptBehaviorAdmin: 5,
        PromptOnSecureDesktop: 1,
    });
    return before;
}

/** Put back the UAC prompt settings that setDefaultUacPrompts() returned. */
export async function restoreUacSettings(
    before: IUacSettings | undefined,
): Promise<void> {
    if (!before) return;
    refuseUnlessOnCI();
    await writeUacSettings({
        ConsentPromptBehaviorAdmin: before.ConsentPromptBehaviorAdmin,
        PromptOnSecureDesktop: before.PromptOnSecureDesktop,
    });
}

/** Write each UAC prompt setting given; one given as null is removed, as it was missing before. */
async function writeUacSettings(
    settings: Pick<
        IUacSettings,
        "ConsentPromptBehaviorAdmin" | "PromptOnSecureDesktop"
    >,
): Promise<void> {
    await runPowerShell(
        `$ErrorActionPreference = 'Stop'
$settings = $env:BLOOM_E2E_SETTINGS | ConvertFrom-Json
foreach ($name in 'ConsentPromptBehaviorAdmin', 'PromptOnSecureDesktop') {
  $value = $settings.$name
  if ($null -eq $value) {
    Remove-ItemProperty -LiteralPath $env:BLOOM_E2E_KEY -Name $name -ErrorAction Ignore
  } else {
    Set-ItemProperty -LiteralPath $env:BLOOM_E2E_KEY -Name $name -Value ([int]$value) -Type DWord
  }
}`,
        {
            BLOOM_E2E_KEY: kUacKey,
            BLOOM_E2E_SETTINGS: JSON.stringify(settings),
        },
        slowed(30000),
    );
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

/**
 * The newest version that the alpha update feed lists now, such as "6.6.1809": the version of its
 * newest full package, as install-published-alpha.ps1 orders them.
 */
export async function newestPublishedAlpha(): Promise<string> {
    const versions = (await readAlphaFeed())
        .map(
            (name) =>
                /^BloomAlpha-(\d+\.\d+\.\d+)-full\.nupkg$/.exec(name)?.[1],
        )
        .filter((version): version is string => !!version);
    expect(versions, `${kAlphaFeed} lists no full package`).not.toHaveLength(0);
    return versions.reduce((newest, version) =>
        compareVersions(version, newest) > 0 ? version : newest,
    );
}

/**
 * The versions that the alpha update feed lists now, the newest first, as
 * install-published-alpha.ps1 orders them: so `[n]` is the version that installPublishedAlpha(n)
 * installs.
 */
export async function publishedAlphaVersions(): Promise<string[]> {
    const response = await fetch(kAlphaFeed, {
        signal: AbortSignal.timeout(slowed(30000)),
    });
    expect(response.ok, `${kAlphaFeed} answered ${response.status}`).toBe(true);
    const feed = (await response.json()) as { Assets: { Version: string }[] };
    return [...new Set(feed.Assets.map((asset) => asset.Version))].sort(
        (a, b) => compareVersions(b, a),
    );
}

/**
 * Download the installer of a published alpha, such as "6.6.1809", into a folder of the system's
 * temporary folder, and return its path. Nothing is run or installed.
 */
export async function downloadPublishedAlphaInstaller(
    version: string,
): Promise<string> {
    if (!/^\d+\.\d+\.\d+$/.test(version))
        throw new Error(`"${version}" is not a version such as 6.6.1809.`);
    const name = `BloomInstaller.${version}.Alpha.x64.exe`;
    const url = `https://s3.amazonaws.com/bloomlibrary.org/installersAlpha/${name}`;
    const response = await fetch(url, {
        signal: AbortSignal.timeout(slowed(600000)),
    });
    expect(response.ok, `${url} answered ${response.status}`).toBe(true);
    const folder = Path.join(os.tmpdir(), "bloom-e2e-installers");
    fs.mkdirSync(folder, { recursive: true });
    const file = Path.join(folder, name);
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    return file;
}

/**
 * Run an installer that downloadPublishedAlphaInstaller() gave, silently, as
 * install-published-alpha.ps1 runs one, and check that the installed Bloom is then `version`. Its
 * log goes to output/installed-bloom/`logName`, which installed-bloom.yml uploads. It replaces this
 * user's Bloom alpha, so it refuses to run anywhere but on CI.
 */
export async function installAlphaSilently(
    installer: string,
    version: string,
    logName: string,
): Promise<void> {
    refuseUnlessOnCI();
    const logFolder = Path.join(kRepoRoot, "output", "installed-bloom");
    fs.mkdirSync(logFolder, { recursive: true });
    // Waiting for the installer's own exit, with no pipes that something it leaves running could
    // hold open, as install-published-alpha.ps1 avoids Start-Process -Wait.
    const exitCode = await new Promise<number | null>((resolve, reject) => {
        const child = spawn(
            installer,
            ["--silent", "--log", Path.join(logFolder, logName)],
            { stdio: "ignore", timeout: kInstallTimeoutMs },
        );
        child.on("error", reject);
        child.on("exit", (code) => resolve(code));
    });
    expect(
        exitCode,
        `${Path.basename(installer)} --silent failed; see ${logName} in the installed-bloom-logs artifact`,
    ).toBe(0);
    expect(
        await installedBloomVersion(),
        `${Path.basename(installer)} should have installed Bloom ${version}; see ${logName} in the installed-bloom-logs artifact`,
    ).toBe(version);
}

/**
 * Set the culture that Windows gives the processes that this user starts from now on, such as
 * "fr-FR", as Settings > Time & language > Region does. It changes the runner's user, so it
 * refuses to run anywhere but on CI.
 */
export async function setWindowsCulture(culture: string): Promise<void> {
    refuseUnlessOnCI();
    if (!/^[a-z]{2}-[A-Z]{2}$/.test(culture))
        throw new Error(`"${culture}" is not a culture name such as es-MX.`);
    await runPowerShell(
        "$ErrorActionPreference = 'Stop'; Set-Culture $env:BLOOM_E2E_CULTURE",
        { BLOOM_E2E_CULTURE: culture },
        slowed(60000),
    );
    expect(await windowsCulture()).toBe(culture);
}

/** Compare two versions such as "6.6.1809" part by part, as numbers. */
function compareVersions(a: string, b: string): number {
    const aParts = a.split(".").map(Number);
    const bParts = b.split(".").map(Number);
    for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
        const difference = (aParts[i] ?? 0) - (bParts[i] ?? 0);
        if (difference !== 0) return difference;
    }
    return 0;
}

/**
 * Attach what explains a failure of a test that expected a certain answer from the real update
 * server: the text that Bloom shows on its page now, the installed version, and the packages that
 * the alpha feed lists, since an alpha published while the test ran makes Bloom offer it rather
 * than say that it is up to date.
 */
export async function attachWhatInstalledBloomShows(page: Page, name: string) {
    const text = await page
        .locator("body")
        .innerText({ timeout: slowed(10000) })
        .catch((error: Error) => `(could not read the page: ${error.message})`);
    const installed = await installedBloomVersion().catch(
        (error: Error) => `(could not read it: ${error.message})`,
    );
    const feed = await readAlphaFeed()
        .then((names) => names.join("\n"))
        .catch((error: Error) => `(could not read it: ${error.message})`);
    await test.info().attach(name, {
        body: `${text}\n\n--- installed version ---\n${installed}\n\n--- alpha feed ---\n${feed}`,
        contentType: "text/plain",
    });
}

/** The folder that Velopack installed Bloom in, the parent of `current`. */
function installFolder(): string {
    return Path.dirname(Path.dirname(installedBloomExe()));
}

/**
 * Velopack's updater beside the installed Bloom. When Bloom restarts to update, this exe waits for
 * Bloom to quit, shows the "Installing update" window while it installs, and starts the new Bloom.
 */
export function installedUpdaterExe(): string {
    return Path.join(installFolder(), "Update.exe");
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

/** The version of the installed Bloom's exe, such as "6.6.1809", as Bloom reports its own. */
export async function installedBloomVersion(): Promise<string> {
    return runPowerShell(
        `$v = (Get-Item -LiteralPath $env:BLOOM_E2E_EXE).VersionInfo
"$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart)"`,
        { BLOOM_E2E_EXE: installedBloomExe() },
        slowed(30000),
    );
}

/** A shortcut (.lnk) to Bloom on the desktop or in the Start menu, as readBloomShortcuts() reads it. */
export interface IBloomShortcut {
    /** The .lnk file. */
    path: string;
    /** What the shortcut starts. */
    target: string;
    /** Whether `target` exists. */
    targetExists: boolean;
    workingDirectory: string;
    /** As the shortcut holds it, "<file>,<index>", or "" for the target's own icon. */
    iconLocation: string;
    /** The file that the icon comes from, with environment variables expanded. */
    iconFile: string;
    /**
     * Whether the icon that Windows shows for the shortcut is Bloom's icon (src/BloomExe/bloom.ico):
     * the icon at `iconLocation`, at the size that Windows extracts it, compared pixel for pixel
     * with bloom.ico's image of that size. False when the file holds no icon at that index.
     */
    showsBloomIcon: boolean;
}

/**
 * The shortcuts to Bloom on this user's and the public desktop and in this user's and the common
 * Start menu: every .lnk there whose name has "Bloom" in it, or that starts the installed Bloom.
 */
export async function readBloomShortcuts(): Promise<IBloomShortcut[]> {
    const output = await runPowerShell(
        `Add-Type -AssemblyName System.Drawing
Add-Type -Namespace BloomE2E -Name Icons -MemberDefinition @'
[DllImport("shell32.dll", CharSet = CharSet.Unicode)]
public static extern uint ExtractIconEx(string file, int index, IntPtr[] large, IntPtr[] small, uint count);
[DllImport("user32.dll")]
public static extern bool DestroyIcon(IntPtr icon);
'@
function Get-PngBytes($bitmap) {
    $stream = New-Object IO.MemoryStream
    $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    return [Convert]::ToBase64String($stream.ToArray())
}
function Test-ShowsBloomIcon([string] $file, [int] $index) {
    if (-not (Test-Path -LiteralPath $file)) { return $false }
    $large = New-Object IntPtr[] 1
    if ([BloomE2E.Icons]::ExtractIconEx($file, $index, $large, $null, 1) -lt 1 -or $large[0] -eq [IntPtr]::Zero) { return $false }
    try {
        $shown = [System.Drawing.Icon]::FromHandle($large[0]).ToBitmap()
        $bloom = (New-Object System.Drawing.Icon($env:BLOOM_E2E_ICON, $shown.Width, $shown.Height)).ToBitmap()
        return ($bloom.Width -eq $shown.Width) -and ((Get-PngBytes $shown) -eq (Get-PngBytes $bloom))
    } finally { [void][BloomE2E.Icons]::DestroyIcon($large[0]) }
}
$shell = New-Object -ComObject WScript.Shell
$folders = @("Desktop", "CommonDesktopDirectory", "Programs", "CommonPrograms") |
    ForEach-Object { [Environment]::GetFolderPath($_) } |
    Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Sort-Object -Unique
$found = @(foreach ($folder in $folders) {
    Get-ChildItem -LiteralPath $folder -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        $link = $shell.CreateShortcut($_.FullName)
        if ($_.Name -like "*Bloom*" -or $link.TargetPath -ieq $env:BLOOM_E2E_EXE) {
            $iconFile, $iconIndex = $link.IconLocation -split ",(?=-?\\d+$)"
            if (-not $iconFile) { $iconFile = $link.TargetPath; $iconIndex = 0 }
            $iconFile = [Environment]::ExpandEnvironmentVariables($iconFile)
            [pscustomobject]@{
                path = $_.FullName
                target = $link.TargetPath
                targetExists = [bool]($link.TargetPath -and (Test-Path -LiteralPath $link.TargetPath))
                workingDirectory = $link.WorkingDirectory
                iconLocation = $link.IconLocation
                iconFile = $iconFile
                showsBloomIcon = (Test-ShowsBloomIcon $iconFile ([int]$iconIndex))
            }
        }
    }
})
ConvertTo-Json -InputObject $found -Depth 3 -Compress`,
        {
            BLOOM_E2E_EXE: process.env[kInstalledExeVariable]?.trim() ?? "",
            BLOOM_E2E_ICON: Path.join(
                kRepoRoot,
                "src",
                "BloomExe",
                "bloom.ico",
            ),
        },
        slowed(60000),
    );
    return JSON.parse(output || "[]") as IBloomShortcut[];
}

/** The name of the culture that Windows gives processes started now, such as "es-MX". */
export async function windowsCulture(): Promise<string> {
    return runPowerShell("(Get-Culture).Name", {}, slowed(30000));
}

/**
 * Uninstall the Bloom alpha that an earlier test file installed, with Velopack's own uninstaller,
 * so that the next install starts from a machine with no Bloom. Does nothing when there is none.
 * Unlike installedBloomExe(), this accepts a BLOOM_E2E_INSTALLED_EXE that does not exist yet.
 */
export async function uninstallBloomAlpha(): Promise<void> {
    refuseUnlessOnCI();
    const exe = process.env[kInstalledExeVariable]?.trim();
    if (!exe) installedBloomExe(); // throws the usual message
    const updater = Path.join(Path.dirname(Path.dirname(exe!)), "Update.exe");
    if (!fs.existsSync(updater)) return;
    await promisify(execFile)(updater, ["--silent", "uninstall"], {
        timeout: slowed(300000),
    });
    await expect
        .poll(() => fs.existsSync(exe!), {
            timeout: slowed(60000),
            message: `Velopack's uninstaller should have removed ${exe}`,
        })
        .toBe(false);
}

/**
 * The shared frameworks of .NET that Bloom runs on. Velopack's installer decides whether .NET 8 is
 * installed by looking for a folder named for an 8.0 version in the second one
 * (velopack src/bins/src/windows/runtimes.rs), and the Windows Desktop Runtime installs both.
 */
const kBloomDotnetFrameworks = [
    "Microsoft.NETCore.App",
    "Microsoft.WindowsDesktop.App",
];

function dotnetSharedFolder(): string {
    return Path.join(
        process.env.ProgramFiles ?? "C:\\Program Files",
        "dotnet",
        "shared",
    );
}

/**
 * The .NET 8 runtimes that Bloom could run on that are installed now, as "<framework> <version>",
 * such as "Microsoft.WindowsDesktop.App 8.0.22".
 */
export function installedDotnet8Runtimes(): string[] {
    return kBloomDotnetFrameworks.flatMap((framework) => {
        const folder = Path.join(dotnetSharedFolder(), framework);
        if (!fs.existsSync(folder)) return [];
        return fs
            .readdirSync(folder)
            .filter((version) => version.startsWith("8."))
            .map((version) => `${framework} ${version}`);
    });
}

/** The .NET 8 runtimes that removeDotnet8Runtimes() took off the machine. */
export interface IRemovedRuntimes {
    /** The Windows Installer entries that it uninstalled, by their names in Apps. */
    uninstalled: string[];
    /** The version folders that it moved aside: where each one is now, and where it was. */
    moves: { from: string; to: string }[];
}

/**
 * Uninstall every x64 .NET 8 runtime that Windows Installer has registered, the Windows Desktop
 * Runtime's bundle first and then any of its packages left, and return their names. While Windows
 * Installer holds such an entry, Microsoft's runtime installer counts the runtime as installed and
 * does nothing, even when its files are gone.
 */
async function uninstallRegisteredDotnet8Runtimes(): Promise<string[]> {
    const output = await runPowerShell(
        `
$ErrorActionPreference = 'Stop'
function Get-Dotnet8Entries {
  Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
                   'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -match '^Microsoft (Windows Desktop Runtime|\\.NET Runtime) - 8\\.' -and $_.DisplayName -match 'x64' }
}
function Get-Description($entry) {
  "$($entry.DisplayName) [key $($entry.PSChildName); UninstallString '$($entry.UninstallString)'; BundleCachePath '$($entry.BundleCachePath)']"
}
$names = @()
$done = @()
$before = @(Get-Dotnet8Entries | ForEach-Object { Get-Description $_ })
# Bundles first: uninstalling one removes the packages that it installed and nothing else needs.
foreach ($entry in @(Get-Dotnet8Entries | Where-Object { $_.BundleCachePath })) {
  $names += $entry.DisplayName
  $p = Start-Process -FilePath $entry.BundleCachePath -ArgumentList '/uninstall', '/quiet', '/norestart' -Wait -PassThru
  $done += "bundle $($entry.DisplayName): exit code $($p.ExitCode)"
}
# Then the packages themselves. Another product, such as Visual Studio, may be registered as
# depending on them, which makes their own uninstall refuse; IGNOREDEPENDENCIES=ALL overrides that.
foreach ($entry in @(Get-Dotnet8Entries | Where-Object { $_.PSChildName -match '^\\{.*\\}$' })) {
  $names += $entry.DisplayName
  $p = Start-Process -FilePath msiexec.exe -ArgumentList '/x', $entry.PSChildName, '/qn', '/norestart', 'IGNOREDEPENDENCIES=ALL' -Wait -PassThru
  $done += "package $($entry.DisplayName): exit code $($p.ExitCode)"
}
$left = @(Get-Dotnet8Entries | ForEach-Object { Get-Description $_ })
if ($left.Count) {
  throw ("Still registered after uninstalling:" + [char]10 + ($left -join [char]10) + [char]10 +
    "Registered before:" + [char]10 + ($before -join [char]10) + [char]10 +
    "Uninstallers run:" + [char]10 + ($done -join [char]10))
}
$names | Select-Object -Unique | ForEach-Object { $_ }`,
        {},
        slowed(600000),
    );
    return output ? output.split("\n").map((name) => name.trim()) : [];
}

/**
 * Take the .NET 8 runtimes that Bloom needs off this machine, as on a Windows where nobody has
 * installed .NET, so that Bloom's installer must install .NET itself. First it uninstalls the ones
 * that Windows Installer knows of. The runner's image also installs .NET by copying its files
 * (actions/runner-images, Install-DotnetSDK.ps1), so it then moves the version folders that are
 * left out of dotnet\shared, which removes them as far as Velopack and .NET can tell. They go to a
 * folder beside dotnet\shared, on the same drive, so that restoreDotnetRuntimes() can move them
 * back. All this needs the administrator's rights that a runner's user has.
 */
export async function removeDotnet8Runtimes(): Promise<IRemovedRuntimes> {
    refuseUnlessOnCI();
    const uninstalled = await uninstallRegisteredDotnet8Runtimes();
    const aside = Path.join(
        Path.dirname(dotnetSharedFolder()),
        "shared-removed-by-e2e",
    );
    const moves = installedDotnet8Runtimes().map((runtime) => {
        const [framework, version] = runtime.split(" ");
        return {
            from: Path.join(dotnetSharedFolder(), framework, version),
            to: Path.join(aside, framework, version),
        };
    });
    const done: IRemovedRuntimes = { uninstalled, moves: [] };
    try {
        for (const move of moves) {
            fs.mkdirSync(Path.dirname(move.to), { recursive: true });
            fs.renameSync(move.from, move.to);
            done.moves.push(move);
        }
    } catch (error) {
        // The caller gets no IRemovedRuntimes to restore from, so put back what moved already.
        restoreDotnetRuntimes(done);
        throw error;
    }
    return done;
}

/**
 * Put back each runtime folder that removeDotnet8Runtimes() moved aside, unless the same version
 * has been installed again meanwhile, so that the test files after this one have the runner's .NET
 * even when the install under test failed. The runtimes that it uninstalled stay uninstalled; the
 * install under test puts the newest .NET 8 back.
 */
export function restoreDotnetRuntimes(removed: IRemovedRuntimes | undefined) {
    for (const move of removed?.moves ?? []) {
        if (!fs.existsSync(move.to)) continue;
        if (fs.existsSync(move.from)) fs.rmSync(move.to, { recursive: true });
        else fs.renameSync(move.to, move.from);
    }
}

/** The name that the Windows Firewall rule and the DNS rules of takeInstalledBloomOffline() carry. */
const kOfflineRuleName = "Bloom e2e: installed Bloom offline";

/** The domains whose names stop resolving while Bloom is offline: its update servers'. */
const kOfflineDomains = [
    "bloomlibrary.org",
    ".bloomlibrary.org",
    ".amazonaws.com",
];

/**
 * Leave the installed Bloom as a computer that has lost the internet leaves it, while the runner
 * and the suite stay online:
 *
 * - The names of Bloom's update servers stop resolving, as names do with no network to ask. A
 *   Name Resolution Policy Table rule sends their lookups to a DNS server that is not there
 *   (127.0.0.1), and the DNS cache is emptied, so that no answer from before is used.
 * - A Windows Firewall rule blocks every outbound connection of the installed Bloom's exe, so
 *   that no address that Bloom has from elsewhere gets through either. Traffic on the computer
 *   itself (localhost) does not go through the firewall, so the suite still drives Bloom.
 *
 * A firewall rule covers only the connections opened after it, so take Bloom offline before
 * starting the Bloom that should be offline. Both rules need the administrator's rights that a
 * runner's user has, and change the machine, so this refuses to run anywhere but on CI.
 * bringInstalledBloomOnline() takes the rules away.
 */
export async function takeInstalledBloomOffline(): Promise<void> {
    refuseUnlessOnCI();
    await removeOfflineRules();
    await runPowerShell(
        `$ErrorActionPreference = 'Stop'
foreach ($domain in $env:BLOOM_E2E_DOMAINS.Split(',')) {
  Add-DnsClientNrptRule -Namespace $domain -NameServers '127.0.0.1' -Comment $env:BLOOM_E2E_RULE | Out-Null
}
Clear-DnsClientCache
New-NetFirewallRule -DisplayName $env:BLOOM_E2E_RULE -Direction Outbound -Action Block -Program $env:BLOOM_E2E_EXE | Out-Null`,
        {
            BLOOM_E2E_RULE: kOfflineRuleName,
            BLOOM_E2E_DOMAINS: kOfflineDomains.join(","),
            BLOOM_E2E_EXE: installedBloomExe(),
        },
        slowed(60000),
    );
}

/** Remove the rules that takeInstalledBloomOffline() added, if there are any. */
export async function bringInstalledBloomOnline(): Promise<void> {
    refuseUnlessOnCI();
    await removeOfflineRules();
}

/**
 * Remove the rules that takeInstalledBloomOffline() adds. Finding none is not an error, but failing
 * to remove one is: the test files after this one would then run offline.
 */
async function removeOfflineRules(): Promise<void> {
    await runPowerShell(
        `$ErrorActionPreference = 'Stop'
Get-DnsClientNrptRule | Where-Object { $_.Comment -eq $env:BLOOM_E2E_RULE } | ForEach-Object { Remove-DnsClientNrptRule -Name $_.Name -Force }
Get-NetFirewallRule | Where-Object { $_.DisplayName -eq $env:BLOOM_E2E_RULE } | Remove-NetFirewallRule
Clear-DnsClientCache`,
        { BLOOM_E2E_RULE: kOfflineRuleName },
        slowed(60000),
    );
}
