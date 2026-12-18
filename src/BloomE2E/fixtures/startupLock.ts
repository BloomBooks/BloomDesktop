// One e2e Bloom on this machine cold-starts at a time.
//
// Two suites running at once (one developer in two worktrees, or several agents on one machine)
// each launch their own Bloom, and two Blooms cold-starting together slow each other badly: a
// Bloom that serves its collection in twenty seconds on its own can take over two minutes with
// another one starting beside it, and its launch then fails with a message about discovery that
// names nothing of the kind. So a launch waits while another suite's Bloom is starting, and, when
// the wait runs out, says whose start it waited for.
//
// The lock is a file in the system temp folder, created with "wx" so that only one process can
// make it. It holds the holder's process id and the time by which the holder's own launch gives
// up, so a waiter can take over a lock whose holder died, or one long past that time, without
// anyone cleaning up by hand. It covers only the start: from spawning Bloom until Bloom serves (or
// the launch fails). A running Bloom does not hold it, so suites still run side by side.
//
// A launch's deadline counts its wait for the lock, so a launch queued behind several slow starts
// can still run out of time; it then fails saying whose start it waited for.

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { slowed } from "./slowMode";

/** The lock file that every suite on this machine shares. */
const kStartupLockPath = Path.join(os.tmpdir(), "BloomE2E-startup.lock");

/**
 * How long past its holder's own `until` a lock is still respected. The holder lets go as soon as
 * its launch ends, so a lock this far past `until` belongs to a process that is stuck or was
 * stopped without running its cleanup.
 */
export const kStaleGraceMs = slowed(60000);

/** How often a waiting launch looks at the lock again. */
const kPollMs = 250;

/** What the lock file says about the launch that holds it. */
export interface IStartupLockHolder {
    /** The test process (not Bloom) that holds the lock. */
    pid: number;
    /** Tells this holder's lock from a later one by the same process. */
    token: string;
    /** When it took the lock (ms since the epoch). */
    since: number;
    /** When its launch gives up (ms since the epoch). */
    until: number;
    /** What it is starting, for the messages of launches that wait for it: the Bloom.exe path. */
    what: string;
}

export interface ITakeStartupLockOptions {
    /** What this launch starts, recorded for anyone who waits for it. */
    what: string;
    /**
     * When this launch gives up. It waits for the lock no later than this, and other launches
     * take the lock over from it once this is well past.
     */
    until: number;
    /** Whether a process is still running: launchBloom.ts's isProcessAlive. */
    isAlive: (pid: number) => boolean;
    /** Told who this launch waits for, when it starts to wait and whenever the holder changes. */
    onWait?: (holder: IStartupLockHolder) => void;
    /** The lock file. Default kStartupLockPath; a test gives its own. */
    lockPath?: string;
    /** How often to look again. Default kPollMs; a test gives a shorter one. */
    pollMs?: number;
}

/** A taken lock: how long the launch waited for it, and how to let it go. */
export interface IStartupLock {
    /** How long this launch waited for the lock. */
    waitedMs: number;
    /** The holder this launch waited for last, if it waited at all. */
    waitedFor?: IStartupLockHolder;
    /** Deletes the lock file, unless another launch has since taken the lock over. */
    release: () => void;
}

/**
 * Take the machine's startup lock, waiting while another live launch holds it. Throws, naming the
 * holder, when `until` comes first.
 */
export async function takeStartupLock(
    options: ITakeStartupLockOptions,
): Promise<IStartupLock> {
    const lockPath = options.lockPath ?? kStartupLockPath;
    const pollMs = options.pollMs ?? kPollMs;
    const startedWaiting = Date.now();
    const token = randomUUID();
    let waitedFor: IStartupLockHolder | undefined;
    // What the last look at the lock found: the launch holding it, undefined when it named none
    // (it could not be read, or was stale), or "not yet" before the first look.
    let live: IStartupLockHolder | undefined | "not yet" = "not yet";
    for (;;) {
        // Before every try, the first included: a launch whose deadline has come takes no lock,
        // since it would only spawn a Bloom that it has no time left to wait for. Every pass comes
        // back here after a delay, so nothing keeps a launch past its deadline or from yielding.
        if (Date.now() >= options.until)
            throw new Error(
                describeBlockedLaunch(
                    live,
                    lockPath,
                    Date.now() - startedWaiting,
                ),
            );
        const mine: IStartupLockHolder = {
            pid: process.pid,
            token,
            since: Date.now(),
            until: options.until,
            what: options.what,
        };
        try {
            fs.writeFileSync(lockPath, JSON.stringify(mine), { flag: "wx" });
            return {
                waitedMs: Date.now() - startedWaiting,
                waitedFor,
                release: () => deleteLockHeldBy(lockPath, token),
            };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
        // Undefined when the file vanished since the create, or cannot be read this moment (on
        // Windows, while another process has it open); either way, look again after the delay.
        const holder = readHolder(lockPath);
        live = holder && !isStale(holder, options.isAlive) ? holder : undefined;
        if (holder && !live) {
            // Delete only the lock we judged: another waiter may have replaced it a moment ago.
            // Between this read and the delete there is a window of a few milliseconds in which
            // that can still happen, and then two Blooms start together, which is only slow.
            deleteLockHeldBy(lockPath, holder.token);
        } else if (live && waitedFor?.token !== live.token) {
            waitedFor = live;
            options.onWait?.(live);
        }
        // After a stale lock, the next try comes at once.
        await delay(holder && !live ? 0 : pollMs);
    }
}

/**
 * The holder that the lock file names, or undefined when there is no lock file or it cannot be
 * read at all. A file that reads but not as a holder is one being written this moment (or left
 * half-written by a crash): it counts as held by an unknown process since the file was last
 * written, so it goes stale by age alone.
 */
function readHolder(lockPath: string): IStartupLockHolder | undefined {
    let text: string;
    try {
        text = fs.readFileSync(lockPath, "utf8");
    } catch {
        return undefined;
    }
    try {
        const holder = JSON.parse(text) as IStartupLockHolder;
        if (
            typeof holder.pid === "number" &&
            typeof holder.token === "string" &&
            typeof holder.until === "number"
        )
            return holder;
    } catch {
        // fall through to the unknown holder
    }
    let modified: number;
    try {
        modified = fs.statSync(lockPath).mtimeMs;
    } catch {
        return undefined;
    }
    return {
        pid: 0,
        token: `unreadable@${modified}`,
        since: modified,
        until: modified,
        what: "(a launch whose lock file could not be read)",
    };
}

/** A holder whose process has gone, or whose launch is long past its own deadline. */
function isStale(
    holder: IStartupLockHolder,
    isAlive: (pid: number) => boolean,
): boolean {
    if (holder.pid > 0 && !isAlive(holder.pid)) return true;
    return Date.now() > holder.until + kStaleGraceMs;
}

/** Delete the lock file if it still holds `token`. */
function deleteLockHeldBy(lockPath: string, token: string): void {
    const holder = readHolder(lockPath);
    if (holder?.token !== token) return;
    try {
        fs.rmSync(lockPath, { force: true });
    } catch {
        // Another process has it open this moment; the next pass judges the lock again.
    }
}

/**
 * Why a launch whose deadline came while it waited for the lock never started its Bloom: `live` is
 * what its last look at the lock found (see takeStartupLock).
 */
function describeBlockedLaunch(
    live: IStartupLockHolder | undefined | "not yet",
    lockPath: string,
    waitedMs: number,
): string {
    let why: string;
    if (live === "not yet")
        why = `its deadline had passed before it first tried`;
    else if (live)
        why =
            `another e2e Bloom on this machine was still starting: ${live.what}, test ` +
            `process ${live.pid}, starting since ${new Date(live.since).toISOString()}, ` +
            `giving up at ${new Date(live.until).toISOString()}`;
    else why = `the machine's startup lock file could not be read or cleared`;
    return (
        `This launch waited ${Math.round(waitedMs / 1000)}s for its turn to start Bloom and its ` +
        `deadline came first, so it never started its own Bloom: ${why}. Two Blooms ` +
        `cold-starting together slow each other down, so launches on one machine take turns ` +
        `(fixtures/startupLock.ts).\n` +
        `  lock file: ${lockPath}`
    );
}
