/* eslint-env node */
// Checks how launcherControl.mjs --ensure-running tells that the go.sh tab's shell waits at a
// prompt of its own, from the screen rows that `orca terminal read --screen --json` returns.
//   node --test .claude/skills/run-bloom/launchTabPrompt.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {
    describeWaitingPrompt,
    findWaitingPrompt,
    lastLogicalLine,
    lastRows,
} from "./launchTabPrompt.mjs";

test("lastRows keeps the last non-empty rows, where go.mjs's reason for failing shows", () => {
    const tail = [
        "[go] Running ./init.sh first; this one-time step takes a few minutes...",
        "[go] Could not run init.sh: spawn bash ENOENT",
        "[go] Shutting down (exit 1)...",
        "PS C:\\work>   ",
        "",
    ];
    assert.deepEqual(lastRows(tail, 3), [
        "[go] Could not run init.sh: spawn bash ENOENT",
        "[go] Shutting down (exit 1)...",
        "PS C:\\work>",
    ]);
    assert.deepEqual(lastRows(undefined, 3), []);
});

test("an ssh-add passphrase prompt is found", () => {
    const tail = [
        "Identity added: /c/Users/dev/.ssh/id_ed25519",
        "Enter passphrase for /c/Users/dev/.ssh/id_rsa: ",
    ];
    assert.equal(
        findWaitingPrompt(tail),
        "Enter passphrase for /c/Users/dev/.ssh/id_rsa:",
    );
});

test("a prompt that the screen wrapped onto two rows is found whole", () => {
    // As Orca rendered a wrapped prompt: the second row continues the first, and the read trimmed
    // the space at the end of the first row.
    const tail = [
        "PS C:\\work> node go.mjs",
        "Enter passphrase for",
        "key ~/.ssh/id_rsa:",
        "",
    ];
    const tailRows = [
        { wrapped: false, trailingSpaces: 1 },
        { wrapped: false, trailingSpaces: 1 },
        { wrapped: true, trailingSpaces: 1 },
        { wrapped: false, trailingSpaces: 0 },
    ];
    assert.equal(
        findWaitingPrompt(tail, tailRows),
        "Enter passphrase for key ~/.ssh/id_rsa:",
    );
});

test("password and host-key prompts are found", () => {
    for (const line of [
        "Password:",
        "[sudo] password for dev:",
        "Are you sure you want to continue connecting (yes/no/[fingerprint])?",
        "Enter PIN for authenticator:",
        "Please type 'yes' or 'no':",
        "Please type 'yes', 'no' or the fingerprint:",
    ]) {
        assert.equal(findWaitingPrompt([line]), line, line);
    }
});

test("a shell waiting for its next command is not a prompt", () => {
    for (const line of [
        "PS C:\\Users\\dev\\BloomDesktop>",
        "dev@machine MINGW64 ~/BloomDesktop (master)",
        "$",
    ]) {
        assert.equal(findWaitingPrompt([line]), null, line);
    }
});

test("a worktree path that contains a prompt's word is not a prompt", () => {
    for (const line of [
        "PS C:\\work\\BL-12345-password-dialog>",
        'PS C:\\work\\BL-12345-password-dialog> node "C:\\work\\BL-12345-password-dialog\\src\\BloomBrowserUI\\scripts\\go.mjs" --dont-disturb',
        "dev@machine MINGW64 /c/work/BL-12345-passphrase-fix (BL-12345-passphrase-fix)",
    ]) {
        assert.equal(findWaitingPrompt([line]), null, line);
    }
});

test("go.mjs output that mentions a password earlier is not a prompt", () => {
    const tail = [
        "warning: no password manager found",
        "[go] starting Vite dev server on port 5174",
    ];
    assert.equal(findWaitingPrompt(tail), null);
});

test("the message gives the go.mjs command to run in the tab where the developer answers", () => {
    const command =
        'node "C:\\work\\src\\BloomBrowserUI\\scripts\\go.mjs" --dont-disturb';
    const message = describeWaitingPrompt("Password:", command);
    assert.match(message, /"Password:"/);
    assert.ok(message.includes(`\n  ${command}\n`), message);
});

test("an empty screen has no last line and no prompt", () => {
    assert.equal(lastLogicalLine([], []), "");
    assert.equal(lastLogicalLine(["", "  "]), "");
    assert.equal(findWaitingPrompt([], []), null);
    assert.equal(findWaitingPrompt(undefined, undefined), null);
});
