/* eslint-env node */
// Runs showBloomWindow.ps1 against a stand-in for a headless Bloom: a Windows Forms window that
// opens below the primary monitor, out of the task bar, as Bloom's Shell does under
// BLOOM_AUTOMATION_MONITOR=0. Needs Windows and a desktop session.
//   node --test .claude/skills/run-bloom/showBloomWindow.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const scriptPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "showBloomWindow.ps1",
);

// The process's first ShowWindow takes the SW_HIDE that a hidden PowerShell starts with, so a
// throwaway form spends it before the stand-in opens.
const standInScript = `
Add-Type -AssemblyName System.Windows.Forms
$w = New-Object System.Windows.Forms.Form
$w.ShowInTaskbar = $false; $w.StartPosition = 'Manual'; $w.Location = New-Object System.Drawing.Point(-30000, -30000)
$w.Show(); $w.Close()
$f = New-Object System.Windows.Forms.Form
$f.Text = 'showBloomWindow test stand-in'
$f.ShowInTaskbar = $false
$f.StartPosition = 'Manual'
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$f.Bounds = New-Object System.Drawing.Rectangle($wa.Left, ($wa.Bottom + 4000), 1024, 720)
$f.add_Shown({ [Console]::Out.WriteLine('shown'); [Console]::Out.Flush() })
[System.Windows.Forms.Application]::Run($f)
`;

const openStandIn = async (testContext) => {
    const child = spawn(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "-"],
        { stdio: ["pipe", "pipe", "inherit"], windowsHide: true },
    );
    testContext.after(() => child.kill());
    child.stdin.end(standInScript);
    await new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error("The stand-in window never opened.")),
            30000,
        );
        child.stdout.on("data", (data) => {
            if (data.toString().includes("shown")) {
                clearTimeout(timer);
                resolve();
            }
        });
        child.on("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`The stand-in exited with ${code}.`));
        });
    });
    return child.pid;
};

const runShow = (...args) => {
    const result = spawnSync(
        "powershell",
        [
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            scriptPath,
            ...args,
        ],
        { encoding: "utf8", windowsHide: true, timeout: 60000 },
    );
    return {
        status: result.status,
        stderr: result.stderr,
        json:
            result.status === 0 ? JSON.parse(result.stdout.trim()) : undefined,
    };
};

test(
    "moves an off-screen window onto the primary monitor and on top",
    { skip: process.platform !== "win32" },
    async (t) => {
        const pid = await openStandIn(t);
        const result = runShow("-ProcessId", String(pid));
        assert.equal(result.status, 0, result.stderr);
        const shown = result.json;
        assert.equal(shown.title, "showBloomWindow test stand-in");
        const [, workTop, , workHeight] = shown.workingArea;
        assert.ok(
            shown.before[1] >= workTop + workHeight,
            `the stand-in should start below the primary monitor, but was at ${shown.before}`,
        );
        assert.equal(shown.onMonitor, true);
        assert.equal(shown.showsAtCentre, true);
    },
);

test(
    "refuses a monitor number that the machine does not have",
    { skip: process.platform !== "win32" },
    async (t) => {
        const pid = await openStandIn(t);
        const result = runShow("-ProcessId", String(pid), "-Monitor", "99");
        assert.equal(result.status, 1);
        assert.match(result.stderr, /-Monitor 99 names no monitor/);
    },
);

test(
    "fails for a process that has no window",
    { skip: process.platform !== "win32" },
    () => {
        const result = runShow("-ProcessId", String(process.pid));
        assert.equal(result.status, 1);
        assert.match(result.stderr, /has no visible top-level window/);
    },
);
