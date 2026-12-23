// How much memory a running Bloom uses, as its Performance tool counts it: the private bytes of
// Bloom.exe and of every process it started (the WebView2 browser and renderer processes), summed.
// Bloom's own figure (PerformanceMeasurement.PerfPoint) is only reported once a person starts
// measuring, which opens the performance page in front of everything; this reads the same numbers
// from Windows without disturbing the window.

import { execFile } from "node:child_process";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

/**
 * The private memory of Bloom and the processes it started, read once the page's JavaScript has
 * had its garbage collected. Without the collection, what the browser has not yet freed swings
 * the reading by 50 MB or more from one reading to the next, which hides how much was kept.
 */
export async function getMegabytesAfterGarbageCollection(
    page: Page,
    bloomPid: number,
): Promise<number> {
    const cdp = await page.context().newCDPSession(page);
    try {
        await cdp.send("HeapProfiler.collectGarbage");
    } finally {
        await cdp.detach();
    }
    return getProcessTreePrivateMegabytes(bloomPid);
}

/**
 * The private bytes, in megabytes, of the process `pid` and all its descendants, as Windows reports
 * them now.
 */
export async function getProcessTreePrivateMegabytes(
    pid: number,
): Promise<number> {
    const script = `
$ErrorActionPreference = 'Stop'
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, PrivatePageCount
$root = [int]$env:BLOOM_E2E_PID
$inTree = @{ $root = $true }
do {
  $added = $false
  foreach ($p in $all) {
    if (-not $inTree.ContainsKey([int]$p.ProcessId) -and $inTree.ContainsKey([int]$p.ParentProcessId)) {
      $inTree[[int]$p.ProcessId] = $true
      $added = $true
    }
  }
} while ($added)
if (-not ($all | Where-Object { [int]$_.ProcessId -eq $root })) { throw "There is no process $root." }
$total = [long]0
foreach ($p in $all) { if ($inTree.ContainsKey([int]$p.ProcessId)) { $total += [long]$p.PrivatePageCount } }
[Console]::Out.Write($total)
`;
    const output = await new Promise<string>((resolve, reject) => {
        execFile(
            "powershell",
            ["-NoProfile", "-NonInteractive", "-Command", script],
            {
                encoding: "utf8",
                // Passed in the environment so that nothing needs quoting for PowerShell.
                env: { ...process.env, BLOOM_E2E_PID: String(pid) },
                timeout: slowed(60000),
            },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(`${error.message}\n${stderr}`))
                    : resolve(stdout.trim()),
        );
    });
    const bytes = Number(output);
    if (!Number.isFinite(bytes) || bytes <= 0)
        throw new Error(
            `getProcessTreePrivateMegabytes: Windows reported "${output}" for process ${pid}.`,
        );
    return bytes / (1024 * 1024);
}
