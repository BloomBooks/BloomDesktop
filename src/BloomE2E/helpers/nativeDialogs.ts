// Answer the plain Windows dialogs that some of Bloom's commands still show: a message box
// (MessageBox.Show), the common Save As dialog (SaveFileDialog), and the common Open dialog
// (OpenFileDialog, which BloomOpenFileDialog wraps) when nothing armed e2e/nextFileToChoose. They
// are native windows, out of CDP's reach, so this goes through Windows UI Automation, which reads
// and presses their controls with no pointer or focus change. A file dialog's file name is typed
// by posting characters to its box, which needs neither the foreground nor the focus.
//
// All are found by the ids that Windows gives every such dialog's controls, so that nothing
// depends on the words of Bloom's UI language: 65535 for a message box's text, 1001 (Save As) or
// 1148 (Open) for the edit box of "File name:", 1 for Save or Open, and 2 for Cancel.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import { slowed } from "../fixtures/slowMode";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

// PowerShell shared by both: UI Automation with the Win32 client-side proxies, the foreground
// helpers, and FindDialogs, which lists the Bloom's #32770 dialogs, found by window handle
// (uiaWindowsByHandle.ts), owned or not. The controls that the helpers use (a message box's text
// and button, a file dialog's "File name:" box and its buttons) are windows of their own, found by
// handle too; a file dialog's folder view and other parts are not, but nothing here uses them.
const kPrelude = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, UIAutomationClientsideProviders
# Without the Win32 client-side proxies, UI Automation in this process shows a common dialog's edit
# box and buttons as inert Panes, with no Value or Invoke pattern. This is the shape winformsUia.ps1
# (the run-bloom skill) found to work: compiled C#, the call inside try/catch, returning a string.
# A void wrapper, or the call made from PowerShell itself, throws a NullReferenceException.
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, UIAutomationClientsideProviders -TypeDefinition @"
using System.Windows.Automation;
public static class BloomUiaProxies {
  public static string Register() {
    try {
      ClientSettings.RegisterClientSideProviders(UIAutomationClientsideProviders.UIAutomationClientSideProviders.ClientSideProviderDescriptionTable);
      return "registered";
    } catch (System.Exception e) { return "failed: " + e.Message; }
  }
}
"@
$proxyState = [BloomUiaProxies]::Register()
if ($proxyState -ne 'registered') { throw "Could not register the Win32 UI Automation proxies: $proxyState" }
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Fg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public const uint WM_CHAR = 0x0102;
  public const uint BM_CLICK = 0x00F5;
}
'@
function ForegroundPid { $p = 0; [Fg]::GetWindowThreadProcessId([Fg]::GetForegroundWindow(), [ref]$p) | Out-Null; $p }
$Scope = [System.Windows.Automation.TreeScope]
$CT = [System.Windows.Automation.ControlType]
$bloomPid = [int]$env:BLOOM_E2E_PID
${kUiaWindowsByHandle}
function FindDialogs { @(TopLevelWindowsOf $bloomPid | Where-Object { $_.Current.ClassName -eq '#32770' }) }
function WindowPid($h) { $p = 0; [Fg]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null; $p }
# The window to give the foreground back to: the last window not Bloom's that had it. It starts as
# the one that had it before the command that shows the dialog was started, when the caller read it
# (getForegroundWindow), and follows the person if they switch to another program meanwhile.
$script:lastOther = [IntPtr]::Zero
function TrackForeground {
  $h = [Fg]::GetForegroundWindow()
  if ($h -ne [IntPtr]::Zero -and (WindowPid $h) -ne $bloomPid) { $script:lastOther = $h }
}
if ($env:BLOOM_E2E_FOREGROUND) {
  $given = [IntPtr][long]$env:BLOOM_E2E_FOREGROUND
  if ((WindowPid $given) -ne $bloomPid) { $script:lastOther = $given }
}
TrackForeground
# Hand the foreground back when Bloom has taken it: a dialog Bloom shows, and the press of its
# button over UI Automation, let Bloom take the foreground, even under --dont-disturb.
function GiveBack {
  TrackForeground
  if ($script:lastOther -ne [IntPtr]::Zero -and (ForegroundPid) -eq $bloomPid) { [Fg]::SetForegroundWindow($script:lastOther) | Out-Null }
}
# Press a button, and return once its dialog has handled the press. Most buttons offer the Invoke
# pattern; the Open button of some Open dialogs offers none, and gets the click as a message sent to
# it instead (SendMessage, which also returns only once the press has been handled).
function Press($button) {
  $pattern = $null
  if ($button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke() }
  else { [Fg]::SendMessage([IntPtr][long]$button.Current.NativeWindowHandle, [Fg]::BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
}
# Press a button, then keep handing the foreground back until the dialog is gone. Bounded, so a
# dialog that never closes is reported instead of hanging.
function PressAndWaitForClose($button, $stillOpen) {
  GiveBack
  Press $button
  $watch = [Diagnostics.Stopwatch]::StartNew()
  do { GiveBack } while ($watch.ElapsedMilliseconds -lt 30000 -and (& $stillOpen))
  GiveBack
  if (& $stillOpen) { throw 'The dialog was still open 30 seconds after its button was pressed.' }
}
$deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
`;

// The pause between scans of a wait that ends as soon as the dialog appears or the deadline passes.
// The dialog belongs to another process, so there is no event to wait on instead.
const kPauseBetweenScans = `
  GiveBack
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(250, [int]$left)) }
`;

// SetName, shared by the Save As and Open dialogs: type $text into the "File name:" box of $found
// (a table with the box's Edit as `edit` and its ValuePattern as `value`), and wait until it holds
// it. The dialog keeps a name of its own, which follows what is typed in the box but not text that
// UI Automation puts there (SetValue): on some machines Save then saves under the name that the
// dialog suggested, in the folder that it opened in. So the box is emptied and the text posted to it
// a character at a time, as a keyboard delivers it. It is typed again if the box comes to hold
// anything but the start of $text, once it has stopped changing: until then, characters posted
// earlier may still be on their way, and would land among the new ones.
const kSetName = `
function SetName($found, $text) {
  $hwnd = [IntPtr][long]$found.edit.Current.NativeWindowHandle
  function TypeText {
    $found.value.SetValue('')
    foreach ($c in $text.ToCharArray()) {
      if (-not [Fg]::PostMessage($hwnd, [Fg]::WM_CHAR, [IntPtr][int]$c, [IntPtr]1)) {
        throw ('Windows refused a character posted to the "File name:" box (error ' + [Runtime.InteropServices.Marshal]::GetLastWin32Error() + ').')
      }
    }
  }
  TypeText
  $before = $null
  do {
    $now = $found.value.Current.Value
    if ($now -eq $text) { return }
    if ($now -eq $before -and -not $text.StartsWith($now, [StringComparison]::Ordinal)) { TypeText; $now = $null }
    $before = $now
${kPauseBetweenScans}
  } while ((Get-Date) -lt $deadline)
  throw ('The "File name:" box did not take ' + $text + '; it holds ' + $found.value.Current.Value)
}
`;

/** Run `script` (after kPrelude) in PowerShell with `env`, and return what it printed. */
function runUiaScript(
    script: string,
    env: Record<string, string>,
    timeoutMs: number,
): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                // UTF-8 out, or a message with letters outside the console's code page reaches
                // Node garbled.
                `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n${kPrelude}\n${script}`,
            ],
            {
                encoding: "utf8",
                // Passed in the environment so that nothing needs quoting for PowerShell.
                env: {
                    ...process.env,
                    ...env,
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
}

/**
 * The window that has the foreground now, as a number for readAndCloseMessageBox and
 * answerSaveAsDialog. Read it before starting a command that shows a dialog, so that the
 * foreground can go back to that window if the dialog takes it.
 */
export async function getForegroundWindow(): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                `Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Fg { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }
'@
[Fg]::GetForegroundWindow().ToInt64()`,
            ],
            { encoding: "utf8", timeout: slowed(60000) },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
}

/**
 * Wait up to `timeoutMs` for a message box (MessageBox.Show) of the Bloom with process id
 * `bloomPid`, read its message, press its button and wait until it has closed. Returns the message.
 * The box must have one button, as the boxes that report the end of a command do. Fails when no
 * such box appeared in time. `foregroundBefore` (from getForegroundWindow, read before the command
 * started) is the window the foreground goes back to if Bloom takes it.
 */
export async function readAndCloseMessageBox(
    bloomPid: number,
    timeoutMs: number,
    foregroundBefore?: string,
): Promise<string> {
    const output = await runUiaScript(
        `
# A message box is the dialog with a text of id 65535 among its own child windows; a Save As
# dialog has none there, though it has such texts deeper in. Returns the box with its text and its
# buttons (the title bar's Close is not a window), or $null.
function FindBox {
  foreach ($d in (FindDialogs)) {
    $controls = @(WindowsInside $d -Direct)
    $text = ControlWithId $controls '65535'
    if ($text) { return @{ text = $text; buttons = @($controls | Where-Object { $_.Current.ControlType -eq $CT::Button }) } }
  }
  return $null
}
do {
  $box = FindBox
  if ($box) {
    # Read before the button is pressed: the box is gone once it has been.
    $message = $box.text.Current.Name
    $buttons = $box.buttons
    if ($buttons.Count -ne 1) { throw "The message box has $($buttons.Count) buttons, not one: $message" }
    PressAndWaitForClose $buttons[0] { [bool](FindBox) }
    @{ message = $message } | ConvertTo-Json -Compress
    exit 0
  }
${kPauseBetweenScans}
} while ((Get-Date) -lt $deadline)
'none'`,
        {
            BLOOM_E2E_PID: String(bloomPid),
            BLOOM_E2E_FOREGROUND: foregroundBefore ?? "",
        },
        timeoutMs,
    );
    if (output === "none")
        throw new Error(
            `Bloom (process ${bloomPid}) showed no message box within ${timeoutMs} ms.`,
        );
    return (JSON.parse(output) as { message: string }).message;
}

/**
 * Wait up to `timeoutMs` for the Save As dialog of the Bloom with process id `bloomPid` to show
 * its suggested file name, type `filePath` into its "File name:" box in its place, press Save, and
 * wait until it has closed. `filePath` must not exist yet, so that no "replace it?" box comes up,
 * and must be outside the collection folder, which Bloom refuses. `foregroundBefore` is as for
 * readAndCloseMessageBox. Returns the file name that the dialog suggested, as its box showed it
 * (Windows leaves the extension out of it where Explorer hides known extensions).
 */
export async function answerSaveAsDialog(
    bloomPid: number,
    filePath: string,
    timeoutMs: number,
    foregroundBefore?: string,
): Promise<string> {
    if (fs.existsSync(filePath))
        throw new Error(
            `${filePath} exists already; give answerSaveAsDialog a new path.`,
        );
    const output = await runUiaScript(
        `
function FindSaveAs {
  foreach ($d in (FindDialogs)) {
    # The "File name:" ComboBox holds an Edit of the same id; only the Edit takes a value.
    $edit = ControlWithId @(WindowsInside $d) '1001' $CT::Edit
    $save = ControlWithId @(WindowsInside $d -Direct) '1'
    if ($edit -and $save) { return @{ edit = $edit; value = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern); save = $save } }
  }
  return $null
}
${kSetName}
do {
  # The dialog shows before its controls do, and its "File name:" box shows before the dialog puts
  # its suggested name in it (Bloom always gives one), which would replace a path typed earlier. So
  # the dialog is waited on until its box holds a name.
  $found = FindSaveAs
  if ($found -and $found.value.Current.Value) {
    $suggested = $found.value.Current.Value
    SetName $found $env:BLOOM_E2E_FILE
    PressAndWaitForClose $found.save { [bool](FindSaveAs) }
    # As JSON, so that the output's trimming keeps any space at the end of the name.
    'saved'
    @{ suggested = $suggested } | ConvertTo-Json -Compress
    exit 0
  }
${kPauseBetweenScans}
} while ((Get-Date) -lt $deadline)
# Say what the Bloom's dialogs have instead, so that a failure shows which control was missing.
$dialogs = @(FindDialogs)
if ($dialogs.Count) {
  'controls:'
  foreach ($d in $dialogs) {
    foreach ($e in $d.FindAll($Scope::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
      '  ' + $e.Current.ControlType.ProgrammaticName + ' id=' + $e.Current.AutomationId + ' name=' + $e.Current.Name
    }
  }
} else { 'none' }`,
        {
            BLOOM_E2E_PID: String(bloomPid),
            BLOOM_E2E_FILE: filePath,
            BLOOM_E2E_FOREGROUND: foregroundBefore ?? "",
        },
        timeoutMs,
    );
    const [first, ...rest] = output.split(/\r?\n/);
    if (first === "saved")
        return (JSON.parse(rest.join("\n")) as { suggested: string }).suggested;
    if (output === "none")
        throw new Error(
            `Bloom (process ${bloomPid}) showed no Save As dialog within ${timeoutMs} ms.`,
        );
    throw new Error(
        `Bloom's dialog had no "File name:" box and Save button that UI Automation could use. ${output}`,
    );
}

// FindOpen, shared by the helpers of the Open dialog: the dialog of the Bloom with process id
// $bloomPid that has a "File name:" box and Open and Cancel buttons, as a table of the dialog and
// those controls (`edit`, its ValuePattern as `value`, `open` and `cancel`), or $null.
const kFindOpen = `
# The "File name:" box is id 1148 in the Open dialog that Windows shows now and 1001 in the older
# one; either way only the Edit inside the ComboBox takes a value. 1 is Open and 2 is Cancel.
function FindOpen {
  foreach ($d in (FindDialogs)) {
    $inside = @(WindowsInside $d)
    $edit = ControlWithId $inside '1148' $CT::Edit
    if (-not $edit) { $edit = ControlWithId $inside '1001' $CT::Edit }
    $buttons = @(WindowsInside $d -Direct)
    $open = ControlWithId $buttons '1'
    $cancel = ControlWithId $buttons '2'
    if ($edit -and $open -and $cancel) { return @{ dialog = $d; edit = $edit; value = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern); open = $open; cancel = $cancel } }
  }
  return $null
}
`;

/**
 * Wait up to `timeoutMs` for an Open dialog of the Bloom with process id `bloomPid`, as
 * tryFileInOpenDialog does, and return the text of each toolbar inside it, leaving the dialog open.
 * One of them is the address bar, whose text is a label in the UI's language and then the folder
 * that the dialog shows: its full path, such as "Address: C:\Users\Pat\Recordings", or the name of
 * a special folder, such as "Address: Documents". So a caller tells whether the dialog opened in a
 * folder of its own by how a text ends, whatever the language.
 */
export async function readOpenDialogToolbars(
    bloomPid: number,
    timeoutMs: number,
): Promise<string[]> {
    const output = await runUiaScript(
        `
${kFindOpen}
do {
  $found = FindOpen
  if ($found) {
    $texts = @(WindowsInside $found.dialog | Where-Object { $_.Current.ClassName -eq 'ToolbarWindow32' -and $_.Current.Name } | ForEach-Object { $_.Current.Name })
    ConvertTo-Json -Compress -InputObject $texts
    exit 0
  }
${kPauseBetweenScans}
} while ((Get-Date) -lt $deadline)
'none'`,
        { BLOOM_E2E_PID: String(bloomPid) },
        timeoutMs,
    );
    if (output === "none")
        throw new Error(
            `Bloom (process ${bloomPid}) showed no Open dialog with a "File name:" box within ${timeoutMs} ms.`,
        );
    return JSON.parse(output) as string[];
}

/** What became of a file typed into an Open dialog by tryFileInOpenDialog. */
export interface IOpenDialogAnswer {
    /**
     * "refused": the dialog stayed open after Open was pressed with the file, so the caller did
     * not get it (tryFileInOpenDialog then chose `thenChoose`, or pressed Cancel). "accepted": the
     * dialog closed, so the caller got the file.
     */
    result: "refused" | "accepted";
    /** The dialog's title, to name it in a failure. */
    title: string;
}

/**
 * Wait up to `timeoutMs` for an Open dialog of the Bloom with process id `bloomPid` (a native
 * "choose a file" dialog that nothing armed through e2e/nextFileToChoose), type `filePath` into its
 * "File name:" box, as a person types or pastes a path there, and press Open. When the dialog is
 * still open after the press, which is how it refuses the file, type `thenChoose` and press Open
 * when it is given, or else press Cancel, and wait until the dialog has closed. `foregroundBefore`
 * is as for readAndCloseMessageBox. The dialog takes the foreground, so a
 * test that calls this runs only where Bloom may take it (see launchWithDontDisturb).
 */
export async function tryFileInOpenDialog(
    bloomPid: number,
    filePath: string,
    timeoutMs: number,
    thenChoose?: string,
    foregroundBefore?: string,
): Promise<IOpenDialogAnswer> {
    if (!fs.existsSync(filePath))
        throw new Error(
            `${filePath} does not exist; an Open dialog refuses a missing file whatever its type, so the test would prove nothing.`,
        );
    const output = await runUiaScript(
        `
${kFindOpen}
${kSetName}
do {
  $found = FindOpen
  if ($found) {
    $title = $found.dialog.Current.Name
    SetName $found $env:BLOOM_E2E_FILE
    GiveBack
    # Press returns once the dialog has handled the press, so by now the dialog has either refused
    # the file or ended.
    Press $found.open
    GiveBack
    $still = FindOpen
    if ($still) {
      if ($env:BLOOM_E2E_THEN_FILE) {
        SetName $still $env:BLOOM_E2E_THEN_FILE
        PressAndWaitForClose $still.open { [bool](FindOpen) }
      } else {
        PressAndWaitForClose $still.cancel { [bool](FindOpen) }
      }
      @{ result = 'refused'; title = $title } | ConvertTo-Json -Compress
    } else {
      @{ result = 'accepted'; title = $title } | ConvertTo-Json -Compress
    }
    exit 0
  }
${kPauseBetweenScans}
} while ((Get-Date) -lt $deadline)
'none'`,
        {
            BLOOM_E2E_PID: String(bloomPid),
            BLOOM_E2E_FILE: filePath,
            BLOOM_E2E_THEN_FILE: thenChoose ?? "",
            BLOOM_E2E_FOREGROUND: foregroundBefore ?? "",
        },
        timeoutMs,
    );
    if (output === "none")
        throw new Error(
            `Bloom (process ${bloomPid}) showed no Open dialog with a "File name:" box within ${timeoutMs} ms.`,
        );
    return JSON.parse(output) as IOpenDialogAnswer;
}
