// Read and accept the license dialog (Registration/LicenseDialog.cs) that a Bloom whose user has not
// accepted the license shows before anything else at startup. Under --e2e Bloom accepts it for the
// user, so only a Bloom started without --e2e shows it (IChooserLaunchOptions.firstRun). It is a
// WinForms window, out of CDP's reach, and comes before Bloom's server is up, so this goes through
// Windows UI Automation, which reads and presses its controls with no pointer, keystroke or focus
// change. The dialog and its controls are found by window handle (uiaWindowsByHandle.ts), by their
// WinForms names (`LicenseDialog`, `_acceptButton`).

import { execFile } from "node:child_process";
import { slowed } from "../fixtures/slowMode";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

/** What the license dialog showed, and what else its Bloom showed at the time. */
export interface ILicenseDialog {
    /** The dialog's title. */
    title: string;
    /** The text of its Accept button. */
    acceptButton: string;
    /**
     * The UI Automation ids (a WinForms form's Name) of the other top-level windows that the same
     * Bloom showed while the dialog was open, read just before Accept was pressed.
     */
    otherWindows: string[];
}

/**
 * Wait up to `timeoutMs` for the license dialog of the Bloom whose process id is `bloomPid`, read
 * it, press its Accept button, and return what it showed. Throws when the dialog does not appear
 * in time, or has no enabled Accept button.
 */
export async function readAndAcceptLicenseDialog(
    bloomPid: number,
    timeoutMs: number,
): Promise<ILicenseDialog> {
    const script = `
$ErrorActionPreference = 'Stop'
# Node reads stdout as UTF-8; PowerShell otherwise writes it in the console's code page.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$CT = [System.Windows.Automation.ControlType]
$deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
do {
  $dialog = TopLevelWindowWithId $env:BLOOM_E2E_PID 'LicenseDialog'
  if ($dialog) {
    $accept = ControlWithId @(WindowsInside $dialog) '_acceptButton' $CT::Button
    if (-not $accept) { throw "Bloom's license dialog has no Accept button." }
    if (-not $accept.Current.IsEnabled) { throw "The Accept button of Bloom's license dialog is disabled." }
    $others = @(TopLevelWindowsOf $env:BLOOM_E2E_PID | Where-Object { $_.Current.AutomationId -ne 'LicenseDialog' } | ForEach-Object { $_.Current.AutomationId })
    $title = $dialog.Current.Name
    $acceptText = $accept.Current.Name
    $accept.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    @{ title = $title; acceptButton = $acceptText; otherWindows = @($others) } | ConvertTo-Json -Compress
    exit 0
  }
  # The pause between scans of a wait that ends as soon as the dialog appears or the deadline
  # passes. The dialog belongs to another process, so there is no event to wait on instead.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(500, [int]$left)) }
} while ((Get-Date) -lt $deadline)
throw "Bloom (process $($env:BLOOM_E2E_PID)) showed no license dialog within $($env:BLOOM_E2E_TIMEOUT_MS) ms."`;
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
                timeout: timeoutMs + slowed(30000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
    const dialog = JSON.parse(output) as ILicenseDialog;
    // ConvertTo-Json writes a one-element array as a bare string.
    dialog.otherWindows = ([] as string[]).concat(dialog.otherWindows ?? []);
    return dialog;
}
