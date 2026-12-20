// The dialogs of Bloom's installer, which Bloom's fork of Velopack (BloomBooks/velopack-l10n-fork)
// shows in the language of Windows' culture, from the velopack.xlf files that the installer carries
// (DistFiles/localization/<language>/velopack.xlf, which build/Bloom.proj passes to vpk). Velopack
// takes the culture from GetUserDefaultLocaleName, which Set-Culture changes, and falls back from
// "pt-BR" to "pt" and then to English (src/bins/src/shared/localization.rs in the fork).
//
// The installer's dialogs are Windows task dialogs, native windows out of CDP's reach, so this reads
// them over Windows UI Automation, as helpers/messageBox.ts reads a MessageBox.

import * as fs from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { slowed } from "../fixtures/slowMode";
import { runPowerShell } from "./fileExplorer";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

const kRepoRoot = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "..",
);

/** What a dialog of the installer said. */
export interface ISetupDialog {
    /** The dialog's title. */
    title: string;
    /** The Name and the HelpText of every element in the dialog, in UI Automation's order. */
    texts: string[];
}

/**
 * Start `installer` with no --silent, so that it shows its dialogs, wait up to `timeoutMs` for its
 * first dialog, read what it says, and close it as its Cancel button does. Returns undefined when no
 * dialog appeared in time. The installer's log goes to output/installed-bloom/`logName`, which
 * installed-bloom.yml uploads.
 *
 * An installer run over an installed Bloom shows its "already installed" dialog (Repair, Update or
 * Downgrade, by the installed version) before it changes anything, and closing that dialog ends the
 * installer with nothing changed.
 */
export async function readAndCancelSetupDialog(
    installer: string,
    logName: string,
    timeoutMs: number,
): Promise<ISetupDialog | undefined> {
    const logFolder = Path.join(kRepoRoot, "output", "installed-bloom");
    fs.mkdirSync(logFolder, { recursive: true });
    const output = await runPowerShell(
        `$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$setup = Start-Process $env:BLOOM_E2E_SETUP -ArgumentList '--log', ('"' + $env:BLOOM_E2E_LOG + '"') -PassThru
# Reading the handle now is what makes ExitCode available later.
$null = $setup.Handle
# The installer, and anything that it started, which may be what shows the dialog.
function InstallerProcesses {
  $ids = @($setup.Id)
  $queue = @($setup.Id)
  while ($queue.Count -gt 0) {
    $parent = $queue[0]
    $queue = @($queue | Select-Object -Skip 1)
    foreach ($child in @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$parent")) {
      $ids += [int]$child.ProcessId
      $queue += [int]$child.ProcessId
    }
  }
  $ids
}
function ReadDialog($window) {
  $texts = @()
  $named = 0
  $all = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($el in $all) {
    if ($el.Current.Name) { $named++ }
    foreach ($text in @($el.Current.Name, $el.Current.HelpText)) {
      if ($text) { $texts += $text }
    }
  }
  @{ texts = @($texts); named = $named }
}
# Whatever happens below, no installer that this started is left running for the next test.
try {
  $deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
  $dialog = $null
  do {
    foreach ($id in @(InstallerProcesses)) {
      foreach ($window in @(TopLevelWindowsOf $id)) {
        # A task dialog's window class, the same as a plain dialog's.
        if ($window.Current.ClassName -eq '#32770') { $dialog = $window; break }
      }
      if ($dialog) { break }
    }
    if ($dialog -or $setup.HasExited) { break }
    # The pause between scans of a wait that ends as soon as the dialog appears or the deadline
    # passes. The dialog belongs to another process, so there is no event to wait on instead.
    Start-Sleep -Milliseconds 500
  } while ((Get-Date) -lt $deadline)
  if (-not $dialog) {
    'none'
    exit 0
  }
  # On a busy machine UI Automation can lag behind a window's contents (uiaWindowsByHandle.ts). So
  # read the dialog until it shows at least its instruction, its text, its two buttons and its
  # footer (five named elements) and two reads a second apart agree, so that nothing is still
  # arriving.
  $read = ReadDialog $dialog
  do {
    Start-Sleep -Milliseconds 1000
    $previous = $read
    $read = ReadDialog $dialog
    $settled = $read.named -ge 5 -and (($read.texts -join "\`n") -ceq ($previous.texts -join "\`n"))
  } while (-not $settled -and (Get-Date) -lt $deadline)
  $title = $dialog.Current.Name
  # Closing a task dialog that has a Cancel button is pressing that button.
  $dialog.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close()
  $null = $setup.WaitForExit(60000)
  @{ title = $title; texts = @($read.texts) } | ConvertTo-Json -Compress
}
finally {
  if (-not $setup.HasExited) { taskkill /T /F /PID $setup.Id | Out-Null }
}`,
        {
            BLOOM_E2E_SETUP: installer,
            BLOOM_E2E_LOG: Path.join(logFolder, logName),
            BLOOM_E2E_TIMEOUT_MS: String(timeoutMs),
        },
        timeoutMs + slowed(120000),
    );
    if (output === "none") return undefined;
    const dialog = JSON.parse(output) as ISetupDialog;
    // ConvertTo-Json writes a one-element array as a bare string.
    dialog.texts = ([] as string[]).concat(dialog.texts ?? []);
    return dialog;
}

/**
 * The strings of the installer's dialogs in one language, by id, as Velopack reads them from
 * DistFiles/localization/`language`/velopack.xlf: each unit's target, or its source when it has
 * none, with a written "\n" made a line break.
 */
export function velopackStrings(language: string): Record<string, string> {
    const xlf = fs.readFileSync(
        Path.join(
            kRepoRoot,
            "DistFiles",
            "localization",
            language,
            "velopack.xlf",
        ),
        "utf8",
    );
    const strings: Record<string, string> = {};
    for (const unit of xlf.matchAll(
        /<trans-unit\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/trans-unit>/g,
    )) {
        const body = unit[2];
        const text =
            /<target\b[^>]*>([\s\S]*?)<\/target>/.exec(body)?.[1] ??
            /<source\b[^>]*>([\s\S]*?)<\/source>/.exec(body)?.[1];
        if (text === undefined) continue;
        strings[unit[1]] = decodeXml(text).replace(/\\n/g, "\n");
    }
    return strings;
}

function decodeXml(text: string): string {
    return text
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&");
}

/**
 * Whether `dialog` shows `text`, a string from velopackStrings(), with each {placeholder} that
 * `values` names filled in. A placeholder that `values` does not name, such as {app_title}, matches
 * any text. Markup such as the footer's <A HREF> link is left out, since the dialog shows only the
 * link's words, and so is every space and line break, since UI Automation may give a line of the
 * dialog in pieces (a command link's first line and its note) or with its line breaks changed.
 */
export function dialogShows(
    dialog: ISetupDialog,
    text: string,
    values: Record<string, string>,
): boolean {
    const squeeze = (s: string) => s.replace(/\s+/g, "");
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = text
        .replace(/<[^>]*>/g, "")
        .split(/(\{\w+\})/)
        .map((piece) => {
            const name = /^\{(\w+)\}$/.exec(piece)?.[1];
            if (!name) return escape(squeeze(piece));
            return name in values ? escape(squeeze(values[name])) : ".+?";
        })
        .join("");
    return new RegExp(pattern).test(
        squeeze([dialog.title, ...dialog.texts].join("")),
    );
}
