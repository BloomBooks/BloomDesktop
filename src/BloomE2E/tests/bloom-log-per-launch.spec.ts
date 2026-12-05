// When a test fails, the fixture attaches its Blooms' logs to it, and they are often the only
// evidence of what went wrong. Every Bloom on a machine logs to %TEMP%\SIL\Bloom\Log.txt unless it
// is told otherwise, so the fixture gives each Bloom it launches a log of its own (--log-name; see
// point 6 in fixtures/launchBloom.ts). Otherwise a failure would carry the log of whichever Bloom
// started last: another test's, or another worktree's.
//
// This spec checks that it holds. It is infrastructure, so it has no "[Test Case ID N]" tag.

import * as os from "node:os";
import * as Path from "node:path";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { readLogLines } from "../helpers/bloomLog";
import {
    getCollectionSettingsOkLabel,
    openCollectionSettings,
    restartFromCollectionSettings,
    setCollectionSettingsText,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";

test.use({
    collectionSpec: { name: "bloom-log-per-launch", languages: ["en"] },
});

// What libpalaso's Logger writes first when a Bloom starts, followed by its whole command line.
const kLaunchLine = "App Launched with [";

// The log that every Bloom shares unless it is given a log of its own.
const kMachineWideLog = Path.join(os.tmpdir(), "SIL", "Bloom", "Log.txt");

// The starts that a log file records of this test's Blooms: the launch lines that name
// `bloomApp.userSettingsDir`, which every Bloom of this test is given as its
// --user-settings-folder and no other Bloom is.
function startsOfThisTestsBlooms(
    logPath: string,
    bloomApp: IBloomApp,
): string[] {
    return readLogLines(logPath).filter(
        (line) =>
            line.includes(kLaunchLine) &&
            line.includes(bloomApp.userSettingsDir),
    );
}

// Whether each of this test's own logs, oldest first, records the start of one of its Blooms. (A
// Bloom that shuts down normally writes its start twice: Logger adds its recent events, the start
// among them, at the end of the file.)
function logsRecordingAStart(bloomApp: IBloomApp): boolean[] {
    return bloomApp
        .logPaths()
        .map(
            (logPath) => startsOfThisTestsBlooms(logPath, bloomApp).length > 0,
        );
}

test("a restarted Bloom writes a log of its own beside the first Bloom's", async ({
    bloomApp,
}) => {
    await expect
        .poll(() => logsRecordingAStart(bloomApp).at(-1), {
            message:
                "The newest of this test's logs does not record its Bloom's start.",
        })
        .toBe(true);
    const logsBefore = bloomApp.logPaths();

    await bloomApp.restart();

    await expect
        .poll(() => logsRecordingAStart(bloomApp), {
            message:
                "After the restart, the earlier logs should still record their Blooms' starts, " +
                "and one more log should record the restarted Bloom's.",
        })
        .toEqual([...logsBefore.map(() => true), true]);
    expect(
        startsOfThisTestsBlooms(kMachineWideLog, bloomApp),
        "starts of this test's Blooms in the log that every Bloom shares",
    ).toEqual([]);
});

// Renaming a collection makes Bloom start a copy of itself while it still runs (and still holds
// its own log open), and the copy is given the same --log-name.
test("the copy that finishes a collection rename writes a log of its own", async ({
    page,
    bloomApp,
}) => {
    await expect.poll(() => logsRecordingAStart(bloomApp).at(-1)).toBe(true);
    const logsBefore = bloomApp.logPaths();

    await openCollectionSettings(page);
    await showCollectionSettingsPage(page, "Advanced");
    await setCollectionSettingsText(
        page,
        "Collection Name",
        "renamed for its log",
    );
    await expect.poll(() => getCollectionSettingsOkLabel(page)).toBe("Restart");
    await restartFromCollectionSettings(bloomApp, "renamed for its log");

    await expect
        .poll(() => logsRecordingAStart(bloomApp), {
            message:
                "After the rename, the Bloom that started the copy should still have its log, " +
                "and the copy a log of its own that records its start.",
        })
        .toEqual([...logsBefore.map(() => true), true]);
    const copysLog = bloomApp.logPaths().at(-1)!;
    expect(
        startsOfThisTestsBlooms(copysLog, bloomApp)[0],
        "Sanity check: the newest log is the copy's, which Bloom started with --rename",
    ).toContain("--rename");
    expect(
        startsOfThisTestsBlooms(kMachineWideLog, bloomApp),
        "starts of this test's Blooms in the log that every Bloom shares",
    ).toEqual([]);
});
