// Which programs run on this computer (Windows only), and which of them is the AI that runs us.

import { execFileSync } from "node:child_process";

/** Run a script of PowerShell that prints JSON, and return that. */
export function runPowerShellForJson(script) {
    const utf8 = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; ";
    const out = execFileSync(
        "powershell",
        ["-NoProfile", "-Command", utf8 + script],
        { encoding: "utf8", windowsHide: true, maxBuffer: 50 * 1024 * 1024 },
    );
    return JSON.parse(out || "[]");
}

/**
 * Every running program by its process id: { ProcessId, ParentProcessId, Name, CommandLine, Started }. Windows gives
 * the id of a program that has ended to another one, and Started, a time such as "2026-12-26T01:16:42" in UTC, tells
 * the two apart.
 */
export function runningPrograms() {
    const list = runPowerShellForJson(
        "ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine, @{ n = 'Started'; e = { $_.CreationDate.ToUniversalTime().ToString('s') } })",
    );
    return new Map(list.map((p) => [p.ProcessId, p]));
}

/** The AI program that runs us from a terminal, or undefined if we do not know it. */
export function aiProgramAmong(programs) {
    const seen = new Set();
    for (
        let p = programs.get(process.pid);
        p && !seen.has(p);
        p = programs.get(p.ParentProcessId)
    ) {
        seen.add(p);
        // Not just any program above us, since that can be a script that ends long before the AI does.
        if (
            /^(claude|codex|gemini|agy\b|cursor|copilot|opencode)/i.test(
                p.Name,
            ) ||
            (/^node/i.test(p.Name) &&
                /claude-code|codex|gemini-cli/i.test(p.CommandLine ?? ""))
        )
            return p;
    }
    return undefined;
}
