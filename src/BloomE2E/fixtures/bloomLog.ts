// Which of the logs in a temp folder's SIL\Bloom folder is the log of one e2e Bloom.
//
// Bloom logs to %TEMP%\SIL\Bloom\Log.txt, and when another Bloom already holds Log.txt, it logs to
// a randomly named Log-tmpXXXX.txt beside it instead. Every Bloom on the machine that shares the
// temp folder writes there: the developer's own Bloom, and every e2e Bloom in every worktree. So
// Log.txt is often some other Bloom's log, and the log of the Bloom under test is one of the
// Log-tmp files. Each log starts with an "App Launched with [...]" line that gives Bloom's command
// line, and an e2e Bloom's command line names a user settings folder that no other Bloom has
// (launchBloom.ts makes a new one for every launch), so that line says whose log it is.

import * as fs from "node:fs";
import * as Path from "node:path";

/** How a log's first entry begins; its command line follows up to the closing bracket. */
const kLaunchMarker = "App Launched with [";

/** How much of each log is read to find its launch line, which is near the top. */
const kHeadBytes = 8192;

/**
 * The log, among the Log*.txt files in `logFolder`, of the Bloom that was launched with
 * `--user-settings-folder <userSettingsDir>`, or undefined when there is none. Only files written
 * since `since` (milliseconds since the epoch) are read, since the folder keeps every log that
 * Bloom ever wrote on the machine. A restarted Bloom has the same user settings folder and writes
 * a new log, so when several logs match, the one written last is the log of the Bloom running now.
 */
export function findBloomLog(
    logFolder: string,
    userSettingsDir: string,
    since: number,
): string | undefined {
    if (!fs.existsSync(logFolder)) return undefined;
    const wanted = `--user-settings-folder ${userSettingsDir}`.toLowerCase();
    let newest: { path: string; written: number } | undefined;
    for (const name of fs.readdirSync(logFolder)) {
        if (!/^Log.*\.txt$/i.test(name)) continue;
        const path = Path.join(logFolder, name);
        let written: number;
        try {
            written = fs.statSync(path).mtimeMs;
        } catch {
            // Another Bloom deleted or replaced it while we looked.
            continue;
        }
        if (written < since) continue;
        if (newest && written <= newest.written) continue;
        const commandLine = readLaunchCommandLine(path);
        // The whole argument, not the start of a longer path.
        if (
            commandLine?.includes(`${wanted} `) ||
            commandLine?.endsWith(wanted)
        )
            newest = { path, written };
    }
    return newest?.path;
}

/**
 * The command line in the log's "App Launched with [...]" line, lower case and without quotes
 * (a path with a space in it may be quoted; the quotes are not part of the path), or undefined if
 * the log has no such line.
 */
function readLaunchCommandLine(path: string): string | undefined {
    let head: string;
    try {
        const file = fs.openSync(path, "r");
        try {
            const buffer = Buffer.alloc(kHeadBytes);
            const length = fs.readSync(file, buffer, 0, kHeadBytes, 0);
            head = buffer.toString("utf8", 0, length);
        } finally {
            fs.closeSync(file);
        }
    } catch {
        return undefined;
    }
    const start = head.indexOf(kLaunchMarker);
    if (start < 0) return undefined;
    // The line ends with the closing bracket. A path on the command line may hold a "]" too, so
    // only the last one closes it.
    const lineEnd = head.indexOf("\n", start);
    const line = head
        .slice(start + kLaunchMarker.length, lineEnd < 0 ? undefined : lineEnd)
        .trimEnd();
    return (line.endsWith("]") ? line.slice(0, -1) : line)
        .replace(/"/g, "")
        .toLowerCase();
}
