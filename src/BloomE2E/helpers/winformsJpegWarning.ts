// Answer the WinForms "JPEG Warning" box (Bloom.Edit.JpegWarningDialog), which Bloom shows when a
// picture that it adds is a JPEG that looks like black-and-white line art
// (JpegWarningDialog.ShouldWarnAboutJpeg). It is a native window, out of CDP's reach, so this goes
// through Windows UI Automation, which reads and presses its controls with no pointer or keystroke.
//
// The box and its controls are found by their WinForms names, which UI Automation gives as their
// AutomationId, so that nothing depends on the words of Bloom's UI language.

import { execFile } from "node:child_process";
import { slowed } from "../fixtures/slowMode";

/** Which of the box's two choices to take before pressing OK. */
export type JpegWarningChoice = "useJpeg" | "cancelImport";

/** What the JPEG Warning box showed, read before it was answered. */
export interface IJpegWarning {
    /** The box's title. */
    title: string;
    /** The box's warning text, with Windows line ends. */
    message: string;
    /** The labels of its two choices, "use the JPEG" first. */
    choices: [string, string];
    /** Whether "Cancel this import" was the choice selected when the box opened. */
    cancelWasSelected: boolean;
}

/**
 * Wait up to `timeoutMs` for the JPEG Warning box of the Bloom with process id `bloomPid`, take
 * `choice`, press OK, and wait until the box has closed. Returns what the box showed, or null
 * when no such box appeared in time. Fails when the box did not close.
 *
 * Pressing a button over UI Automation lets Bloom take the foreground as the box closes, even
 * under --dont-disturb, so the foreground is handed back to whoever had it until the box is gone,
 * as winformsConfirmRecycle.ts does.
 */
export async function answerJpegWarning(
    bloomPid: number,
    timeoutMs: number,
    choice: JpegWarningChoice,
): Promise<IJpegWarning | null> {
    const script = `
$ErrorActionPreference = 'Stop'
# The warning has curly quotes and bullets, which the console's code page would garble.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int p);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  public const int BM_CLICK = 0x00F5;
}
'@
function ForegroundPid { $p = 0; [Fg]::GetWindowThreadProcessId([Fg]::GetForegroundWindow(), [ref]$p) | Out-Null; $p }
$A = [System.Windows.Automation.AutomationElement]
$Scope = [System.Windows.Automation.TreeScope]
$bloomPid = [int]$env:BLOOM_E2E_PID
$byPid = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, $bloomPid)
function ById($id) { New-Object System.Windows.Automation.PropertyCondition($A::AutomationIdProperty, $id) }
# The box is owned by Bloom's main window, so UI Automation may show it inside that window.
function FindBox {
  foreach ($top in $A::RootElement.FindAll($Scope::Children, $byPid)) {
    if ($top.Current.AutomationId -eq 'JpegWarningDialog') { return $top }
    $box = $top.FindFirst($Scope::Subtree, (ById 'JpegWarningDialog'))
    if ($box) { return $box }
  }
  return $null
}
function Control($box, $id) {
  $c = $box.FindFirst($Scope::Descendants, (ById $id))
  if (-not $c) { throw "The JPEG Warning box has no $id." }
  return $c
}
$deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
do {
  $box = FindBox
  if ($box) {
    $text = Control $box '_warningText'
    $useJpeg = Control $box '_photographRadioButton'
    $cancel = Control $box '_cancelRadioButton'
    $ok = Control $box '_okButton'
    $Sel = [System.Windows.Automation.SelectionItemPattern]::Pattern
    $message = ''
    $vp = $null
    if ($text.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) { $message = $vp.Current.Value }
    if (-not $message) { $message = $text.Current.Name }
    $cancelWasSelected = $cancel.GetCurrentPattern($Sel).Current.IsSelected
    # Read before OK is pressed: the box is gone once it has been.
    $choices = @($useJpeg.Current.Name, $cancel.Current.Name)
    $title = $box.Current.Name
    $target = if ($env:BLOOM_E2E_CHOICE -eq 'useJpeg') { $useJpeg } else { $cancel }
    $before = [Fg]::GetForegroundWindow()
    $beforeWasBloom = (ForegroundPid) -eq $bloomPid
    # Click the radio button with BM_CLICK, which fires its Click so that WinForms checks it.
    # SelectionItemPattern.Select can leave it unchecked, and OK would then take "Cancel this import".
    [Fg]::SendMessage([IntPtr]$target.Current.NativeWindowHandle, [Fg]::BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    if (-not $target.GetCurrentPattern($Sel).Current.IsSelected) { throw "Could not select $($target.Current.Name) in the JPEG Warning box." }
    $ok.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    function GiveBack { if (-not $beforeWasBloom -and (ForegroundPid) -eq $bloomPid) { [Fg]::SetForegroundWindow($before) | Out-Null } }
    # Bounded, so a box that never closes is reported below instead of hanging the test.
    $watch = [Diagnostics.Stopwatch]::StartNew()
    do { GiveBack } while ($watch.ElapsedMilliseconds -lt 30000 -and (FindBox))
    GiveBack
    if (FindBox) { throw 'The JPEG Warning box was still open 30 seconds after its OK button was pressed.' }
    @{ title = $title; message = $message; choices = $choices; cancelWasSelected = $cancelWasSelected } | ConvertTo-Json -Compress
    exit 0
  }
  # The pause between scans of a wait that ends as soon as the box appears or the deadline
  # passes. The box belongs to another process, so there is no event to wait on instead.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(250, [int]$left)) }
} while ((Get-Date) -lt $deadline)
'none'`;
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
                    BLOOM_E2E_CHOICE: choice,
                },
                timeout: timeoutMs + slowed(60000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
    if (output === "none") return null;
    try {
        return JSON.parse(output) as IJpegWarning;
    } catch {
        throw new Error(
            `Could not read the JPEG Warning box's answer: ${output}`,
        );
    }
}
