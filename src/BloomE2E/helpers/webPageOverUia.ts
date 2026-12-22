// Read and press what one of Bloom's web pages shows through Windows UI Automation, for a Bloom whose
// browsers a test cannot reach over CDP. Under --e2e every browser of a Bloom shares one browser
// process, which answers CDP. Without --e2e (IChooserLaunchOptions.firstRun), each dialog's browser
// is a process of its own, and every one of them asks for the same debugging port: one that starts
// while another still holds the port never answers CDP, and which one gets it depends on timing.
// UI Automation reaches them all, since WebView2 shows each page's accessibility tree to it.
//
// A page's elements have no window of their own, so these search the UI Automation tree inside each
// of the Bloom's top-level windows, found by window handle (uiaWindowsByHandle.ts). They match an
// element by its accessible name, which for a button or a heading is its text, so they take that
// text in the UI language the page is expected to show.

import { execFile } from "node:child_process";
import { slowed } from "../fixtures/slowMode";
import { kUiaWindowsByHandle } from "./uiaWindowsByHandle";

// PowerShell that defines FindNamed: the first element, inside any visible top-level window of the
// Bloom whose process id is $env:BLOOM_E2E_PID, whose accessible name is $name, compared without
// regard to case, and, when $controlType is given, whose control type is that one; or $null. Case
// does not count because a page's style can change it: a Material UI button shows its text in
// capitals, and its accessible name is in capitals too.
const kFindNamed = `
$ErrorActionPreference = 'Stop'
# Node reads stdout as UTF-8, and the names are in any language.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
${kUiaWindowsByHandle}
$AE = [System.Windows.Automation.AutomationElement]
$CT = [System.Windows.Automation.ControlType]
function FindNamed($name, $controlType) {
  $condition = New-Object System.Windows.Automation.PropertyCondition($AE::NameProperty, $name, [System.Windows.Automation.PropertyConditionFlags]::IgnoreCase)
  if ($controlType) {
    $condition = New-Object System.Windows.Automation.AndCondition($condition, (New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $controlType)))
  }
  foreach ($window in @(TopLevelWindowsOf $env:BLOOM_E2E_PID)) {
    try {
      $found = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
      if ($found) { return $found }
    } catch [System.Windows.Automation.ElementNotAvailableException] { }
  }
  return $null
}
$deadline = (Get-Date).AddMilliseconds([int]$env:BLOOM_E2E_TIMEOUT_MS)
`;

/** Run `script` (after kFindNamed) in PowerShell for the Bloom `bloomPid`, and return what it printed. */
function runScript(
    bloomPid: number,
    timeoutMs: number,
    script: string,
    env: Record<string, string>,
): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                `${kFindNamed}\n${script}`,
            ],
            {
                encoding: "utf8",
                // Passed in the environment so that no text needs quoting for PowerShell.
                env: {
                    ...process.env,
                    ...env,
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
}

/**
 * Wait up to `timeoutMs` until the Bloom whose process id is `bloomPid` shows, in its windows, an
 * element named each of `names` (a heading's or a button's text, for example). Returns the names
 * that it still did not show by then: empty when it showed them all.
 */
export async function waitForNamesInBloomWindows(
    bloomPid: number,
    names: string[],
    timeoutMs: number,
): Promise<string[]> {
    const output = await runScript(
        bloomPid,
        timeoutMs,
        `
$names = $env:BLOOM_E2E_NAMES -split [char]10 | Where-Object { $_ }
do {
  $missing = @($names | Where-Object { -not (FindNamed $_ $null) })
  if ($missing.Count -eq 0) { break }
  # The pause between scans of a wait that ends as soon as every name shows or the deadline
  # passes. The page belongs to another process, so there is no event to wait on instead.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(500, [int]$left)) }
} while ((Get-Date) -lt $deadline)
ConvertTo-Json -Compress -InputObject @($missing)
`,
        { BLOOM_E2E_NAMES: names.join("\n") },
    );
    return ([] as string[]).concat(JSON.parse(output) ?? []);
}

/**
 * Wait up to `timeoutMs` for a button whose text is `name` in the windows of the Bloom whose process
 * id is `bloomPid`, and press it as a click does. Throws when no such button appears in time.
 */
export async function pressButtonInBloomWindows(
    bloomPid: number,
    name: string,
    timeoutMs: number,
): Promise<void> {
    await runScript(
        bloomPid,
        timeoutMs,
        `
do {
  $button = FindNamed $env:BLOOM_E2E_NAME $CT::Button
  if ($button) {
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    exit 0
  }
  # As in the wait for names above.
  $left = ($deadline - (Get-Date)).TotalMilliseconds
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min(500, [int]$left)) }
} while ((Get-Date) -lt $deadline)
throw "Bloom (process $($env:BLOOM_E2E_PID)) showed no button named '$($env:BLOOM_E2E_NAME)' within $($env:BLOOM_E2E_TIMEOUT_MS) ms."
`,
        { BLOOM_E2E_NAME: name },
    );
}
