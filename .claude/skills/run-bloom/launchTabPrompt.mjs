// Reads the Orca terminal tab that launcherControl.mjs --ensure-running opened for go.mjs, to tell
// whether the tab's shell stopped at a prompt of its own before go.mjs could start.
//
// `orca terminal create --command` types the command into whatever interactive shell the tab
// starts. A shell profile that asks for something as it starts (ssh-add's "Enter passphrase for
// ~/.ssh/id_rsa", a password, an ssh host-key "yes/no") takes the typed go.mjs command as its
// answer, so go.mjs never runs and no launcher ever appears.

import { execFileSync } from "node:child_process";

// What a shell profile waits at. Matched against the last line that the tab shows, so a line of
// go.mjs's own output that happens to mention a password does not count unless the tab stops there.
const promptPatterns = [
    /passphrase/i,
    /password/i,
    /\bPIN\b/,
    /verification code/i,
    /\(yes\/no(\/\[fingerprint\])?\)\?/i,
    // OpenSSH's second ask, after the typed go.mjs command was not a valid answer to the first.
    /^Please type 'yes'/i,
];

// The terminal's last logical line: the last non-empty row, joined with the rows before it that
// the screen wrapped it from. `tailRows[i].wrapped` is true when row i continues row i - 1, and
// `tailRows[i].trailingSpaces` counts the spaces that the read trimmed from the end of row i.
export const lastLogicalLine = (tail, tailRows) => {
    let end = tail.length - 1;
    while (end >= 0 && tail[end].trim() === "") {
        end--;
    }
    if (end < 0) {
        return "";
    }
    let start = end;
    while (start > 0 && tailRows?.[start]?.wrapped) {
        start--;
    }
    let line = "";
    for (let i = start; i <= end; i++) {
        line += tail[i];
        if (i < end) {
            line += " ".repeat(tailRows?.[i]?.trailingSpaces ?? 0);
        }
    }
    return line.trim();
};

// The last `count` non-empty rows of the screen, for a message that says what the tab shows. A
// go.mjs that failed leaves its reason a few rows above the shell's next prompt.
export const lastRows = (tail, count) =>
    (tail ?? [])
        .map((row) => row.trimEnd())
        .filter((row) => row.trim() !== "")
        .slice(-count);

// The prompt that the tab is waiting at, or null when its last line is not one. A prompt ends in
// ":" or "?"; the shell's own prompt and the typed go.mjs command do not, so a worktree path that
// contains one of the words ("BL-12345-password-dialog") is not taken for a prompt.
export const findWaitingPrompt = (tail, tailRows) => {
    const line = lastLogicalLine(tail ?? [], tailRows);
    if (!/[:?]$/.test(line)) {
        return null;
    }
    return promptPatterns.some((pattern) => pattern.test(line)) ? line : null;
};

// The rendered screen of an Orca terminal, as `orca terminal read --screen` returns it, or null
// when Orca cannot read it within timeoutMs (at most 15 s).
export const readTerminalScreen = (handle, timeoutMs = 15000) => {
    try {
        const output = execFileSync(
            "orca",
            ["terminal", "read", "--terminal", handle, "--screen", "--json"],
            {
                encoding: "utf8",
                timeout: Math.min(timeoutMs, 15000),
                windowsHide: true,
                stdio: ["ignore", "pipe", "ignore"],
            },
        );
        const terminal = JSON.parse(output)?.result?.terminal;
        if (!Array.isArray(terminal?.tail)) {
            return null;
        }
        return { tail: terminal.tail, tailRows: terminal.tailRows };
    } catch {
        return null;
    }
};

// command: the go.mjs command line that was typed into the tab. A profile that asks in every new
// shell asks again in the tab that a second --ensure-running opens, so the developer runs the
// command in the tab where they answered.
export const describeWaitingPrompt = (prompt, command) =>
    `The "go.sh" tab that --ensure-running opened in Orca is waiting at a prompt from its shell, ` +
    `so go.mjs never started: "${prompt}". The go.mjs command that was typed into the tab went ` +
    `to that prompt, so answering it will not start go.mjs. Have the developer answer the prompt ` +
    `in that tab and then run this command there:\n  ${command}\nRunning --ensure-running ` +
    `again instead opens a new tab, where a shell profile that asks in every new shell asks ` +
    `again. Once go.mjs is running, --ensure-running finds it.`;
