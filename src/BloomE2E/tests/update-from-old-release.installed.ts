// Manual Test Case 23, "Update from Old Installer": with the culture set to es-MX, a person installs
// the oldest Bloom they can find, runs the updater until Bloom reaches the current version, and
// checks that it updated. BL-15577 found that an update from a release that Squirrel installed to
// one that Velopack installs could hang, and could leave the desktop shortcut pointing to
// ffmpeg.exe.
//
// This is the real thing: the published installer of Bloom 6.2.8, the last release before Bloom
// moved from Squirrel to Velopack, installed silently on the Windows runner of
// .github/workflows/installed-bloom.yml, which sets the culture to es-MX (README.md, "Testing an
// installed Bloom"); then Bloom 6.2.8 itself, which finds the newest release on the release
// channel's real feed and updates to it, as it does a minute after it opens a collection when
// automatic updates are on, its default. Bloom 6.2 has no --e2e, so the test drives it as a person
// would, and reads its windows through UI Automation.
//
// Not checked: versions older than 6.2.8. The upgrade table (channels/UpgradeTableRelease.txt) sends
// every version from 3.7.0 on to the same feed, but each of those would be a test of its own, of a
// Bloom that people have long since updated.

import { expect, test } from "@playwright/test";
import * as fs from "node:fs";
import * as Path from "node:path";
import { makeCollectionXml } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import {
    kInstallTimeoutMs,
    readBloomShortcuts,
    windowsCulture,
} from "../helpers/installedBloom";
import {
    acceptOldLicenseDialog,
    compareVersions,
    describeReleaseProcesses,
    installOldRelease,
    keepReleaseLogs,
    IWindowsProcess,
    newestPublishedRelease,
    processWithId,
    releaseFolder,
    saveScreenPicture,
    squirrelBloomExe,
    startBloomOn,
    startShortcut,
    stopEverythingInReleaseFolder,
    uninstallRelease,
    velopackBloomExe,
    waitForBloomWindow,
    waitForCollectionWindow,
} from "../helpers/oldBloomRelease";
import { isRunning } from "../helpers/updates";

/** The last release that Squirrel installed, and the oldest that the test installs. */
const kOldRelease = "6.2.8";

/** The collection that the old Bloom opens, and that the new one should open again. */
const kCollectionName = "Old Release";

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    await installOldRelease(kOldRelease);
});

// What the Blooms showed when the test failed, since they are out of the trace's reach.
test.afterEach(async ({}, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) return;
    await testInfo.attach("release-processes.json", {
        body: await describeReleaseProcesses(),
        contentType: "application/json",
    });
    const picture = testInfo.outputPath("screen.png");
    await saveScreenPicture(picture);
    await testInfo.attach("screen.png", {
        path: picture,
        contentType: "image/png",
    });
});

test.afterAll(async () => {
    test.setTimeout(slowed(360000));
    keepReleaseLogs();
    await uninstallRelease();
});

test(`Bloom ${kOldRelease}, installed by Squirrel, updates itself to the newest release, which its shortcuts then start [Test Case ID 23]`, async ({}, testInfo) => {
    // Bloom waits a minute before it checks for an update, then downloads the full package of
    // the new release, and Bloom starts four times.
    test.setTimeout(slowed(1200000));

    await test.step("Windows' culture is es-MX, as the case asks", async () => {
        expect(
            await windowsCulture(),
            "installed-bloom.yml should have set Windows' culture to es-MX",
        ).toBe("es-MX");
    });

    const newest = await newestPublishedRelease();
    console.log(`The newest release is ${newest}.`);
    expect(compareVersions(newest, kOldRelease)).toBeGreaterThan(0);

    const collectionFolder = testInfo.outputPath(kCollectionName);
    fs.mkdirSync(collectionFolder, { recursive: true });
    const collectionFile = Path.join(
        collectionFolder,
        `${kCollectionName}.bloomCollection`,
    );
    fs.writeFileSync(collectionFile, makeCollectionXml(["en"]));

    const oldExe = squirrelBloomExe(kOldRelease);
    const oldBloom =
        await test.step(`Start Bloom ${kOldRelease} on a collection and accept its license`, async () => {
            const pid = startBloomOn(oldExe, collectionFile);
            const title = await acceptOldLicenseDialog(pid, slowed(180000));
            expect(title).toBe(`Bloom ${kOldRelease}.0`);
            const started = await processWithId(pid);
            expect(
                started,
                `Bloom ${kOldRelease} (process ${pid}) should be running`,
            ).toBeDefined();
            return started!;
        });

    await test.step(`Bloom ${kOldRelease} opens the collection`, async () => {
        const shown = await waitForCollectionWindow(
            oldExe,
            kCollectionName,
            slowed(180000),
        );
        console.log(`Bloom ${kOldRelease} shows: ${JSON.stringify(shown)}`);
        expect(shown.version).toBe(kOldRelease);
    });

    const updated =
        await test.step(`Bloom ${kOldRelease} updates itself, quits, and the newest release starts`, async () => {
            const newBloom = await waitForBloomWindow(
                velopackBloomExe(),
                slowed(900000),
            );
            console.log(`After the update: ${JSON.stringify(newBloom)}`);
            expect(newBloom.version).toBe(newest);
            // Bloom 6.2.8 starts Velopack's Update.exe and then calls Environment.Exit, which
            // can take a few seconds to end the process; Update.exe may meanwhile start the
            // newest release, whose window can therefore show before the old process is gone.
            // Once it has ended, Windows may give its id to another process, which may run for
            // minutes, so the test checks for this process, by its id and the time it started,
            // and not for any process with its id.
            let holder: IWindowsProcess | undefined;
            await expect
                .poll(
                    async () => {
                        holder = await processWithId(oldBloom.pid);
                        return holder?.started === oldBloom.started;
                    },
                    {
                        timeout: slowed(60000),
                        message: `Bloom ${kOldRelease} should have quit for the update`,
                    },
                )
                .toBe(false);
            if (holder)
                console.log(
                    `Bloom ${kOldRelease} quit, and its process id ${oldBloom.pid} now belongs to another process: ${JSON.stringify(holder)}`,
                );
            return newBloom;
        });

    await test.step(`Bloom ${newest} opens the collection that Bloom ${kOldRelease} had open`, async () => {
        const shown = await waitForCollectionWindow(
            velopackBloomExe(),
            kCollectionName,
            slowed(180000),
        );
        console.log(`Bloom ${newest} shows: ${JSON.stringify(shown)}`);
        expect(shown.pid).toBe(updated.pid);
    });

    await stopEverythingInReleaseFolder();
    await expect
        .poll(() => isRunning(updated.pid), {
            message: "the updated Bloom should have stopped",
        })
        .toBe(false);

    const shortcuts = (await readBloomShortcuts()).filter(
        // An alpha that an earlier test file installed has shortcuts of its own.
        (shortcut) =>
            !/alpha/i.test(Path.basename(shortcut.path)) &&
            !shortcut.target.toLowerCase().includes("\\bloomalpha\\"),
    );
    console.log(
        `The release's shortcuts after the update:\n${JSON.stringify(shortcuts, null, 2)}`,
    );

    await test.step("There is a Bloom shortcut on the desktop and one in the Start menu", async () => {
        for (const folder of ["Desktop", "Start Menu"]) {
            expect(
                shortcuts.filter((shortcut) =>
                    shortcut.path
                        .toLowerCase()
                        .includes(`\\${folder.toLowerCase()}\\`),
                ),
                `the install should have put a Bloom shortcut in ${folder}, and the update kept it`,
            ).toHaveLength(1);
        }
        expect(shortcuts).toHaveLength(2);
    });

    for (const shortcut of shortcuts) {
        await test.step(`${Path.basename(shortcut.path)} in ${Path.basename(Path.dirname(shortcut.path))} starts the newest release`, async () => {
            // After a failed update a shortcut once pointed to ffmpeg.exe (BL-15577).
            expect(
                shortcut.target
                    .toLowerCase()
                    .startsWith(`${releaseFolder().toLowerCase()}\\`),
                `${shortcut.path} should start something in ${releaseFolder()}, not ${shortcut.target}`,
            ).toBe(true);
            expect(shortcut.targetExists).toBe(true);
            await startShortcut(shortcut.path);
            const started = await waitForBloomWindow(
                velopackBloomExe(),
                slowed(180000),
            );
            console.log(`${shortcut.path} started: ${JSON.stringify(started)}`);
            expect(started.version).toBe(newest);
            await stopEverythingInReleaseFolder();
            await expect
                .poll(() => isRunning(started.pid), {
                    message:
                        "the Bloom that the shortcut started should have stopped",
                })
                .toBe(false);
        });
    }
});
