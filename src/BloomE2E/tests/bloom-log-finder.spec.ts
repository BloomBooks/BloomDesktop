// How the fixture finds the log of the Bloom under test among the logs of every Bloom on the
// machine (fixtures/bloomLog.ts). These tests start no Bloom: each writes the logs of made-up
// Blooms into a folder of its own. bloom-log-of-bloom-under-test.spec.ts checks a real Bloom.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { findBloomLog } from "../fixtures/bloomLog";

const kOurSettings = String.raw`C:\Users\Tester\AppData\Local\Temp\bloom-e2e-abc123\user-settings`;
const kOtherSettings = String.raw`C:\Users\Tester\AppData\Local\Temp\bloom-e2e-xyz789\user-settings`;

/** When the made-up Bloom under test was launched; every log of its is written after this. */
const kLaunched = new Date("2026-12-14T12:00:00Z").getTime();

let folder: string;

test.beforeEach(() => {
    folder = fs.mkdtempSync(Path.join(os.tmpdir(), "e2e-bloom-log-"));
});

test.afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
});

/**
 * Write a log as Bloom starts one, for a Bloom launched with `settingsFolder` (none: a Bloom not
 * started by the e2e fixture), last written `secondsAfterLaunch` after kLaunched. `content`
 * replaces what Bloom would have written.
 */
function writeLog(
    name: string,
    settingsFolder: string | undefined,
    secondsAfterLaunch: number,
    content?: string,
): string {
    const settings = settingsFolder
        ? ` --e2e --automation --user-settings-folder ${settingsFolder}`
        : "";
    const path = Path.join(folder, name);
    fs.writeFileSync(
        path,
        content ??
            "Monday, 14 December 2026\r\n" +
                `12:00:01\tApp Launched with [C:\\Bloom\\output\\Debug\\AnyCPU\\Bloom.dll C:\\x\\x.bloomCollection${settings}]\r\n` +
                "12:00:02\tEntered Collections Tab\r\n",
    );
    const written = new Date(kLaunched + secondsAfterLaunch * 1000);
    fs.utimesSync(path, written, written);
    return path;
}

function find(): string | undefined {
    return findBloomLog(folder, kOurSettings, kLaunched);
}

test("finds the Bloom's Log-tmp file when another Bloom holds Log.txt", () => {
    writeLog("Log.txt", kOtherSettings, 30);
    const ours = writeLog("Log-tmpq1w2e3.txt", kOurSettings, 20);
    writeLog("Log-tmpa4s5d6.txt", undefined, 40);

    expect(find()).toBe(ours);
});

test("finds the log when the settings folder's path is quoted", () => {
    const spaced = String.raw`C:\Users\A Tester\AppData\Local\Temp\bloom-e2e-abc123\user-settings`;
    const ours = writeLog("Log-tmpq1w2e3.txt", `"${spaced}"`, 20);

    expect(findBloomLog(folder, spaced, kLaunched)).toBe(ours);
});

test("finds the log when a path on the command line has a bracket in it", () => {
    const bracketed = String.raw`C:\work\Bloom [feature]\temp\bloom-e2e-abc123\user-settings`;
    const ours = writeLog("Log-tmpq1w2e3.txt", bracketed, 20);

    expect(findBloomLog(folder, bracketed, kLaunched)).toBe(ours);
});

test("finds Log.txt when the Bloom under test holds it", () => {
    const ours = writeLog("Log.txt", kOurSettings, 20);
    writeLog("Log-tmpq1w2e3.txt", kOtherSettings, 30);

    expect(find()).toBe(ours);
});

test("after a restart, finds the log of the Bloom running now", () => {
    writeLog("Log-tmpfirst1.txt", kOurSettings, 20);
    const restarted = writeLog("Log-tmpsecnd2.txt", kOurSettings, 60);

    expect(find()).toBe(restarted);
});

test("matches the settings folder whatever its case", () => {
    const ours = writeLog("Log-tmpq1w2e3.txt", kOurSettings.toUpperCase(), 20);

    expect(find()).toBe(ours);
});

test("does not take a Bloom whose settings folder only starts with ours", () => {
    writeLog("Log-tmpq1w2e3.txt", `${kOurSettings}-2`, 20);

    expect(find()).toBeUndefined();
});

test("ignores a log written before the Bloom under test was launched", () => {
    writeLog("Log-tmpq1w2e3.txt", kOurSettings, -60);

    expect(find()).toBeUndefined();
});

test("ignores files that are not Bloom logs or have no launch line", () => {
    writeLog("MinorEventsLog.txt", kOurSettings, 20);
    writeLog("Log-tmpempty1.txt", kOurSettings, 30, "");

    expect(find()).toBeUndefined();
});

test("finds nothing when the folder does not exist", () => {
    expect(
        findBloomLog(
            Path.join(folder, "no-such-folder"),
            kOurSettings,
            kLaunched,
        ),
    ).toBeUndefined();
});
