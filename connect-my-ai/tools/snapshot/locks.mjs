// Which AI has which book locked in Bloom. Bloom notes that beside the snapshots (see LockRecords.cs), with one file for
// each lock, so that the snapshots of one AI leave out the book that another is in the middle of changing.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ToolError } from "../lib/command.mjs";
import { aiProgramAmong, runningPrograms } from "../lib/programs.mjs";
import { isShutInByWindows, kAskToBeLetOut } from "../lib/sandbox.mjs";

/** The folder that holds every collection's copies. It must never be in a synchronized folder. */
export function storesRoot() {
    if (process.env.CONNECT_MY_AI_SNAPSHOTS)
        return path.resolve(process.env.CONNECT_MY_AI_SNAPSHOTS);
    // What we write in the folder that we would take would be gone when this command ends.
    if (isShutInByWindows()) throw new ToolError(kAskToBeLetOut);
    const parent =
        process.platform === "win32"
            ? (process.env.LOCALAPPDATA ??
              path.join(os.homedir(), "AppData", "Local"))
            : process.platform === "darwin"
              ? path.join(os.homedir(), "Library", "Application Support")
              : (process.env.XDG_DATA_HOME ??
                path.join(os.homedir(), ".local", "share"));
    return path.join(parent, "BloomConnectMyAI", "snapshots");
}

// Windows and Mac folder names ignore case.
export const samePath = (a, b) =>
    process.platform === "linux"
        ? a === b
        : a.toLowerCase() === b.toLowerCase();

/** Bloom gives the file of a lock another name when the lock ends, but we decide when it can go. See findLocks. */
const kEnded = /\.ended\.json$/;

/** Every note of a lock in this collection: { file, book, chat, ai, bloom }. See LockRecords.cs. */
function readLocks(collection) {
    const folder = path.join(storesRoot(), "locks");
    if (!fs.existsSync(folder)) return [];
    try {
        return fs
            .readdirSync(folder)
            .filter((name) => name.endsWith(".json"))
            .map((name) => path.join(folder, name))
            .map((file) => ({
                file,
                ...JSON.parse(fs.readFileSync(file, "utf8")),
            }))
            .filter(
                (l) =>
                    fs.existsSync(l.collection) &&
                    samePath(fs.realpathSync.native(l.collection), collection),
            );
    } catch (error) {
        // A lock ended, or another command deleted its file, while we were reading.
        if (error.code !== "ENOENT") throw error;
        return readLocks(collection);
    }
}

/**
 * The locks in this collection: { file, book, isMine, isHeld }, where `book` is the id of the book, and isMine is whether the
 * caller's AI has the lock. When the lock has ended, or its AI or its Bloom has, isHeld is false. What that AI did to the
 * book may still be in no snapshot then, so the file stays until a snapshot has the book.
 * @param chat the conversation of Bloom's AI Helper that the caller belongs to, if any
 */
export function findLocks(collection, chat) {
    const locks = readLocks(collection);
    const isOfChat = (l) => Boolean(chat) && l.chat === chat;
    // Asking Windows takes a second. Nobody but the AI of a chat, which is at work, needs to know about its own locks.
    const programs = locks.every(isOfChat) ? new Map() : runningPrograms();
    const isRunning = ({ id, started }) =>
        programs.get(id)?.Started === started;
    const caller = chat ? undefined : aiProgramAmong(programs)?.ProcessId;
    return locks.map((l) => {
        const isMine = chat ? isOfChat(l) : !l.chat && l.ai?.id === caller;
        const areBothRunning = isRunning(l.bloom) && (!l.ai || isRunning(l.ai));
        return {
            file: l.file,
            book: l.book,
            isMine,
            isHeld: !kEnded.test(l.file) && (isMine || areBothRunning),
        };
    });
}
