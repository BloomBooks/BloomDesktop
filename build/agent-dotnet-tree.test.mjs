// Tests of agent-dotnet-tree.ps1, which chooses the build tree for one agent-dotnet command.
// Run them with `node --test build/agent-dotnet-tree.test.mjs` (Windows only).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const helper = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "agent-dotnet-tree.ps1",
);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-dotnet-tree-"));
// Forward slashes, as agent-dotnet.sh passes the tree (cygpath -m).
const base = path.join(root, "key").replace(/\\/g, "/");
const started = [];

// The command line that runs the helper for a command whose process id is ownerPid.
function helperArgs(ownerPid) {
    return [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        helper,
        "-BaseDir",
        base,
        "-OwnerPid",
        String(ownerPid),
    ];
}

function chooseTree(ownerPid = process.pid) {
    const result = spawnSync("powershell.exe", helperArgs(ownerPid), {
        encoding: "utf8",
    });
    return {
        status: result.status,
        tree: result.stdout.trim(),
        notes: result.stderr,
    };
}

function isAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

function writeOwner(tree, pid) {
    fs.mkdirSync(tree, { recursive: true });
    fs.writeFileSync(path.join(tree, "agent-dotnet.owner"), String(pid));
}

// A process that stays alive for a minute and whose parent is this test, so it is no orphan.
function startChild(extraArg) {
    const child = spawn(
        process.execPath,
        ["-e", "setTimeout(() => {}, 60000)", "--", extraArg],
        { stdio: "ignore" },
    );
    started.push(child.pid);
    return child.pid;
}

// ping.exe copied into the tree's bin folder, so that it runs from the tree as a test host does.
function copyPingIntoTree(tree) {
    const bin = path.join(tree, "bin");
    fs.mkdirSync(bin, { recursive: true });
    const exe = path.join(bin, "ping.exe");
    fs.copyFileSync(
        path.join(process.env.SystemRoot, "System32", "ping.exe"),
        exe,
    );
    return exe;
}

// Starts the program through a PowerShell that exits at once, so the program's parent is gone:
// what a stopped command leaves behind.
function startOrphan(exe) {
    const result = spawnSync(
        "powershell.exe",
        [
            "-NoProfile",
            "-Command",
            `(Start-Process -FilePath '${exe}' -ArgumentList '-n','60','127.0.0.1' -WindowStyle Hidden -PassThru).Id`,
        ],
        { encoding: "utf8" },
    );
    const pid = Number(result.stdout.trim());
    assert.ok(pid > 0, `could not start ${exe}: ${result.stderr}`);
    started.push(pid);
    return pid;
}

// Stops the processes that the tests started and deletes the tests' folder. A process that was
// just stopped holds its exe until Node has seen it exit, which takes a turn of the event loop,
// so this waits with timers rather than blocking.
async function stopStarted() {
    for (const pid of started.splice(0)) {
        if (isAlive(pid)) process.kill(pid);
    }
    for (let attempt = 1; ; attempt++) {
        try {
            fs.rmSync(root, { recursive: true, force: true });
            return;
        } catch (error) {
            if (attempt === 50) throw error;
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
    }
}

beforeEach(async () => {
    await stopStarted();
    fs.mkdirSync(root);
});

after(stopStarted);

test("a free tree is claimed for the calling command", () => {
    const result = chooseTree();
    assert.equal(result.status, 0, result.notes);
    assert.equal(result.tree, base);
    assert.equal(
        fs.readFileSync(path.join(base, "agent-dotnet.owner"), "utf8"),
        String(process.pid),
    );
});

test("a tree that a live command owns is left to it, and the next tree is used", () => {
    writeOwner(base, startChild("other"));
    const result = chooseTree();
    assert.equal(result.status, 0, result.notes);
    assert.equal(result.tree, `${base}-2`, result.notes);
    assert.match(result.notes, /another agent-dotnet command \(pid \d+\)/);
    assert.match(result.notes, /building in output\/agent\/key-2/);
});

test("a tree whose owner has exited is taken over", () => {
    const child = spawnSync(process.execPath, ["-e", "0"]);
    writeOwner(base, child.pid);
    const result = chooseTree();
    assert.equal(result.status, 0, result.notes);
    assert.equal(result.tree, base);
});

test("a caller that runs the helper in its own process can claim a tree", () => {
    // agent-dotnet.ps1 runs the helper with &, so the helper's $PID is the owner's process id.
    const result = spawnSync(
        "powershell.exe",
        [
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            `& '${helper}' -BaseDir '${base}' -OwnerPid $PID`,
        ],
        { encoding: "utf8" },
    );
    assert.equal(result.stdout.trim(), base, result.stderr);
});

test("the caller's own earlier claim does not keep it out of the tree", () => {
    writeOwner(base, process.pid);
    const result = chooseTree();
    assert.equal(result.tree, base);
});

test("a tree that a build names on its command line is in use", () => {
    const pid = startChild(`-p:OutDir=${base}/bin/`);
    const result = chooseTree();
    assert.equal(result.tree, `${base}-2`, result.notes);
    assert.match(result.notes, new RegExp(`node\\.exe \\(pid ${pid}\\)`));
    assert.ok(isAlive(pid), "a command's live build must not be stopped");
});

test("a program that runs from the tree while its parent lives is left running", () => {
    const exe = copyPingIntoTree(base);
    const child = spawn(exe, ["-n", "60", "127.0.0.1"], { stdio: "ignore" });
    started.push(child.pid);
    const result = chooseTree();
    assert.equal(result.tree, `${base}-2`, result.notes);
    assert.ok(isAlive(child.pid));
});

test("an orphan that runs from the tree is stopped, and the tree is claimed", () => {
    const pid = startOrphan(copyPingIntoTree(base));
    assert.ok(isAlive(pid));
    const result = chooseTree();
    assert.equal(result.status, 0, result.notes);
    assert.equal(result.tree, base);
    assert.match(
        result.notes,
        new RegExp(`stopping ping\\.exe \\(pid ${pid}\\)`),
    );
    assert.ok(!isAlive(pid), "the orphan should have been stopped");
});

test("a sibling tree's processes do not make the base tree busy", () => {
    startChild(`-p:OutDir=${base}-2/bin/`);
    const result = chooseTree();
    assert.equal(result.tree, base);
});

// Each helper is started for its own live "command", as two subagents of one session would be.
function startHelper(ownerPid) {
    return new Promise((resolve) => {
        const helperProcess = spawn("powershell.exe", helperArgs(ownerPid), {
            stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        helperProcess.stdout.on("data", (data) => (stdout += data));
        helperProcess.on("close", () => resolve(stdout.trim()));
    });
}

test("commands that start together get different trees", async () => {
    const trees = await Promise.all(
        [1, 2, 3].map(() => startHelper(startChild("command"))),
    );
    assert.deepEqual(
        [...trees].sort(),
        [base, `${base}-2`, `${base}-3`],
        trees.join(", "),
    );
});

test("when every tree is in use, nothing is claimed and the command fails", () => {
    const other = startChild("other");
    writeOwner(base, other);
    for (let n = 2; n <= 9; n++) writeOwner(`${base}-${n}`, other);
    const result = chooseTree();
    assert.equal(result.status, 1);
    assert.equal(result.tree, "");
    assert.match(result.notes, /every build tree .* is in use/);
});

for (const command of [
    ["build", "nothing.csproj"],
    ["test", "nothing.csproj", "--list-tests"],
]) {
    test(`agent-dotnet.ps1 ${command[0]} fails when dotnet cannot start`, () => {
        // A dotnet that cannot run must fail the command, not pass for a success.
        const system32 = path.join(process.env.SystemRoot, "System32");
        const wrapper = path.join(path.dirname(helper), "agent-dotnet.ps1");
        const env = {
            ...process.env,
            PATH: [
                system32,
                path.join(system32, "WindowsPowerShell", "v1.0"),
            ].join(";"),
        };
        delete env.CLAUDE_CODE_SESSION_ID;
        const result = spawnSync(
            "powershell.exe",
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                wrapper,
                ...command,
            ],
            { encoding: "utf8", env },
        );
        assert.notEqual(result.status, 0, result.stdout + result.stderr);
        assert.match(result.stdout, /could not start dotnet/);
    });
}
