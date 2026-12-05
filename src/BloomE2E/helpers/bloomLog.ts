// What the Blooms of a test have written to their logs. Every Bloom the suite launches writes a
// log of its own (point 6 in fixtures/launchBloom.ts), so these are this test's Blooms' lines and
// no other Bloom's.

import * as fs from "node:fs";
import type { IBloomApp } from "../fixtures/bloomTest";

/** The lines of the log file at `logPath`, or none when there is no such file. */
export function readLogLines(logPath: string): string[] {
    if (!fs.existsSync(logPath)) return [];
    return fs.readFileSync(logPath, "utf8").split(/\r?\n/);
}

/**
 * Every line that the Blooms of `bloomApp` have written to their logs so far: the first Bloom's,
 * then each restart's, in the order they started.
 */
export function readBloomLogLines(bloomApp: IBloomApp): string[] {
    return bloomApp.logPaths().flatMap(readLogLines);
}
