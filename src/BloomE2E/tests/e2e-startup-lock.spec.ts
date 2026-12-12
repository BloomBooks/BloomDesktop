// The machine-wide lock that makes e2e Blooms on one machine take turns to start
// (fixtures/startupLock.ts). These tests start no Bloom: each one uses a lock file of its own in a
// temp folder and plays both launches itself.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import {
    type IStartupLockHolder,
    type ITakeStartupLockOptions,
    kStaleGraceMs,
    takeStartupLock,
} from "../fixtures/startupLock";

/** How often a launch in these tests looks at the lock again: short, to keep the tests quick. */
const kTestPollMs = 20;

/** A process id that the tests' isAlive calls dead. */
const kDeadPid = 999999;

/** How long ago a lock left by a launch that has ended was written: well past its grace. */
const kLongAgoMs = 2 * kStaleGraceMs;

let folder: string;
let lockPath: string;

test.beforeEach(() => {
    folder = fs.mkdtempSync(Path.join(os.tmpdir(), "e2e-startup-lock-"));
    lockPath = Path.join(folder, "startup.lock");
});

test.afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
});

/** Take this test's lock as the launch `what`, with a minute to spare unless `options` differ. */
function take(what: string, options: Partial<ITakeStartupLockOptions> = {}) {
    return takeStartupLock({
        what,
        until: Date.now() + 60000,
        isAlive: (pid) => pid !== kDeadPid,
        lockPath,
        pollMs: kTestPollMs,
        ...options,
    });
}

/** An onWait for take(), and a promise of the holder that it is first told about. */
function watchForWaiting() {
    let toldOf!: (holder: IStartupLockHolder) => void;
    const firstHolder = new Promise<IStartupLockHolder>(
        (resolve) => (toldOf = resolve),
    );
    return {
        onWait: (holder: IStartupLockHolder) => toldOf(holder),
        firstHolder,
    };
}

function holderInFile(): IStartupLockHolder {
    return JSON.parse(fs.readFileSync(lockPath, "utf8")) as IStartupLockHolder;
}

/** Write a lock that another launch on this machine holds, with `holder` changing its fields. */
function writeOthersLock(holder: Partial<IStartupLockHolder>): void {
    fs.writeFileSync(
        lockPath,
        JSON.stringify({
            pid: process.pid,
            token: "someone-else",
            since: Date.now(),
            until: Date.now() + 60000,
            what: "C:/other-worktree/output/Debug/Bloom.exe",
            ...holder,
        }),
    );
}

test("a launch waits while another launch holds the lock, and starts once that one lets go", async () => {
    const first = await take("first");
    expect(first.waitedFor).toBeUndefined();

    const watch = watchForWaiting();
    const second = take("second", { onWait: watch.onWait });
    expect((await watch.firstHolder).what).toBe("first");
    // While the second launch waits, the lock is still the first one's.
    expect(holderInFile().what).toBe("first");

    first.release();
    const secondLock = await second;
    expect(secondLock.waitedFor?.what).toBe("first");
    expect(holderInFile().what).toBe("second");

    secondLock.release();
    expect(fs.existsSync(lockPath)).toBe(false);
});

for (const [why, holder] of [
    ["whose test process has gone", { pid: kDeadPid }],
    [
        "long past its holder's own deadline, though the holder still runs",
        { until: Date.now() - kLongAgoMs },
    ],
] as const) {
    test(`a lock ${why} is taken over at once`, async () => {
        writeOthersLock(holder);
        let waited = false;
        const lock = await take("mine", { onWait: () => (waited = true) });
        expect(waited).toBe(false);
        expect(holderInFile().what).toBe("mine");
        lock.release();
    });
}

test("a launch whose deadline comes while it waits fails, naming the launch it waited for", async () => {
    writeOthersLock({});
    await expect(take("mine", { until: Date.now() + 200 })).rejects.toThrow(
        /another e2e Bloom on this machine was still starting: C:\/other-worktree\/output\/Debug\/Bloom\.exe/,
    );
    // The other launch's lock is left as it was.
    expect(holderInFile().token).toBe("someone-else");
});

test("a launch whose deadline has already come takes no lock, even a free one", async () => {
    await expect(take("mine", { until: Date.now() - 1 })).rejects.toThrow(
        /so it never started its own Bloom: its deadline had passed before it first tried/,
    );
    expect(fs.existsSync(lockPath)).toBe(false);
});

test("a lock file that cannot be read at all still lets the launch's deadline end the wait", async () => {
    // A folder where the lock file should be: creating it fails as "already exists", and reading
    // it fails every time, as a file that another process keeps open can on Windows.
    fs.mkdirSync(lockPath);
    await expect(take("mine", { until: Date.now() + 200 })).rejects.toThrow(
        /the machine's startup lock file could not be read or cleared/,
    );
});

test("letting go after another launch took the lock over leaves that launch's lock alone", async () => {
    const mine = await take("mine");
    // Another launch judged this one stale and replaced its lock.
    writeOthersLock({ token: "the-new-holder" });
    mine.release();
    expect(holderInFile().token).toBe("the-new-holder");
});

test("a lock file that cannot be parsed counts as held until it is old", async () => {
    fs.writeFileSync(lockPath, "");
    const watch = watchForWaiting();
    const lock = take("mine", { onWait: watch.onWait });
    await watch.firstHolder;
    expect(fs.readFileSync(lockPath, "utf8")).toBe("");

    // Make the file old: its writer would have given up long ago.
    const longAgo = new Date(Date.now() - kLongAgoMs);
    fs.utimesSync(lockPath, longAgo, longAgo);
    const taken = await lock;
    expect(holderInFile().what).toBe("mine");
    taken.release();
});
