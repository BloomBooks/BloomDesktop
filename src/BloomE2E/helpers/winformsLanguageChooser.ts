// Answer L10NSharp's "Choose a Language" box (L10NSharp.Windows.Forms.UIComponents.
// LanguageChoosingDialog), which Bloom shows while it starts when the UI language that it wants has
// no translation: GetDesiredUiLanguage in Program.cs asks for the stored UI language, or, when the
// user has never chosen one, for the language of Windows, and LocalizationManagerWinforms.Create
// shows the box when that language is not one that Bloom has. It is a native window, out of CDP's
// reach, so this goes through Windows UI Automation.
//
// The box comes up before Bloom serves anything, so the test cannot know the new Bloom's process id
// while it waits: this watches every process named Bloom that started after the watch began. Only
// a Bloom that wants a language it has no translation for shows the box, so another test's Bloom
// does not.
//
// The box and its controls are found by window handle (uiaWindowsByHandle.ts) and told apart by
// their WinForms names, which UI Automation gives as their AutomationId. Their words are no use for
// that: the box asks an online translator for its message in the language that it could not find,
// and may show that translation at any moment.

import { execFile } from "node:child_process";
import { slowed } from "../fixtures/slowMode";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

/** What the Choose a Language box showed, read before it was answered. */
export interface ILanguageChooser {
    /** The box's message, which names the language that has no translation. */
    message: string;
    /** The language that was selected when the box opened, as the box lists it. */
    selectedAtFirst: string;
    /** The language that was selected when OK was pressed, as the box lists it. */
    chosen: string;
}

/**
 * Wait up to `timeoutMs` for the Choose a Language box of a Bloom that started after this call,
 * select the first language whose name in the box starts with `languageNamePrefix` (the box lists
 * each language by its own name, such as "français"; case does not matter), press OK, and wait
 * until the box has closed. Returns what the box showed, or null when no such box appeared in
 * time. Fails when the box has no such language or did not close.
 *
 * Start it before the Bloom that should show the box starts (in a restart's betweenStopAndStart,
 * without awaiting it), since that Bloom waits for the answer before it serves anything. A Bloom
 * that serves its collection can no longer show the box, so a test that checks that the box did
 * not come up aborts the watch with `signal` then, which resolves it as null.
 */
export function answerLanguageChooserOfNextBloom(
    languageNamePrefix: string,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<ILanguageChooser | null> {
    const script = `
$ErrorActionPreference = 'Stop'
# Language names such as "français" are not in the console's code page.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Lc {
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, string l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, StringBuilder l);
  public const int CB_GETCURSEL = 0x0147, CB_SETCURSEL = 0x014E, CB_FINDSTRING = 0x014C,
    CB_GETLBTEXT = 0x0148, CB_GETLBTEXTLEN = 0x0149;
  public static string ItemText(IntPtr combo, int index) {
    int length = (int)SendMessage(combo, CB_GETLBTEXTLEN, (IntPtr)index, IntPtr.Zero);
    if (length < 0) return "";
    var text = new StringBuilder(length + 1);
    SendMessage(combo, CB_GETLBTEXT, (IntPtr)index, text);
    return text.ToString();
  }
}
'@
${kUiaWindowsByHandle}
# The time at which the test asked for the watch, which comes before the Bloom to watch starts.
# PowerShell itself starts later, and may still be loading the code above when that Bloom starts.
$since = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$env:BLOOM_E2E_SINCE_MS).LocalDateTime
function FindBox {
  foreach ($p in @(Get-Process -Name Bloom -ErrorAction SilentlyContinue)) {
    $started = $null
    try { $started = $p.StartTime } catch { continue }
    # A second's leeway for the two clocks' rounding.
    if ($started -lt $since.AddSeconds(-1)) { continue }
    $box = TopLevelWindowWithId $p.Id 'LanguageChoosingDialog'
    if ($box) { return $box }
  }
  return $null
}
function Control($controls, $id) {
  $c = ControlWithId $controls $id
  if (-not $c) { throw "The Choose a Language box has no $id." }
  return $c
}
$deadline = $since.AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
do {
  $box = FindBox
  if ($box) {
    $controls = @(WindowsInside $box)
    $message = (Control $controls '_messageLabel').Current.Name
    $combo = [IntPtr](Control $controls 'uiLanguageComboBox1').Current.NativeWindowHandle
    $ok = Control $controls '_OKButton'
    $selectedAtFirst = [Lc]::ItemText($combo, [int][Lc]::SendMessage($combo, [Lc]::CB_GETCURSEL, [IntPtr]::Zero, [IntPtr]::Zero))
    # CB_FINDSTRING finds the first item that starts with the text, whatever its case. WinForms
    # reads its SelectedIndex back from the native box, so CB_SETCURSEL is what OK then takes.
    $index = [int][Lc]::SendMessage($combo, [Lc]::CB_FINDSTRING, [IntPtr](-1), $env:BLOOM_E2E_LANGUAGE)
    if ($index -lt 0) { throw "The Choose a Language box lists no language that starts with $($env:BLOOM_E2E_LANGUAGE)." }
    [Lc]::SendMessage($combo, [Lc]::CB_SETCURSEL, [IntPtr]$index, [IntPtr]::Zero) | Out-Null
    $chosen = [Lc]::ItemText($combo, [int][Lc]::SendMessage($combo, [Lc]::CB_GETCURSEL, [IntPtr]::Zero, [IntPtr]::Zero))
    $ok.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    # Bounded, so a box that never closes is reported below instead of hanging the test.
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while ($watch.ElapsedMilliseconds -lt 30000 -and (FindBox)) { Start-Sleep -Milliseconds 100 }
    if (FindBox) { throw 'The Choose a Language box was still open 30 seconds after its OK button was pressed.' }
    @{ message = $message; selectedAtFirst = $selectedAtFirst; chosen = $chosen } | ConvertTo-Json -Compress
    exit 0
  }
  # The box belongs to another process, so there is no event to wait on instead of this pause.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(250, [int]$left)) }
} while ((Get-Date) -lt $deadline)
'none'`;
    return new Promise<ILanguageChooser | null>((resolve, reject) => {
        execFile(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            {
                encoding: "utf8",
                // Passed in the environment so that nothing needs quoting for PowerShell.
                env: {
                    ...process.env,
                    BLOOM_E2E_SINCE_MS: String(Date.now()),
                    BLOOM_E2E_TIMEOUT_MS: String(timeoutMs),
                    BLOOM_E2E_LANGUAGE: languageNamePrefix,
                },
                timeout: timeoutMs + slowed(60000),
                signal,
            },
            (error, stdout, stderr) => {
                if (error && signal?.aborted) {
                    resolve(null);
                    return;
                }
                if (error) {
                    reject(new Error(`${error.message}\n${stderr}`));
                    return;
                }
                const output = stdout.trim();
                if (output === "none") {
                    resolve(null);
                    return;
                }
                try {
                    resolve(JSON.parse(output) as ILanguageChooser);
                } catch {
                    reject(
                        new Error(
                            `Could not read the Choose a Language box's answer: ${output}`,
                        ),
                    );
                }
            },
        );
    });
}
