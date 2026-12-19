// Manual Test Case 12, "Keep Update Dialog Visible": while another program's window is open, the
// window that shows while an update installs must not get lost behind that window.
//
// The window is Velopack's: once the person clicks "Restart Bloom to Update", Bloom quits, and
// Velopack's updater (Update.exe beside the installed Bloom) shows "Installing update <version>..."
// until it has installed the update and started the new Bloom. Bloom's own update messages are
// toasts inside Bloom's main window, which cannot fall behind it.
//
// Another program's window, as big as the monitor's work area, lies just below Bloom's when the
// person clicks, so that when Bloom quits it is the window that Windows brings up next. The test
// records the updater's windows from Windows' window manager while the update installs, and
// checks that each one that showed lay above the other program's window the whole time.
//
// This is the real thing: an installed Bloom, the update feed on bloomlibrary.org, and Velopack's
// updater, as in update-from-previous-version.installed.ts (Test Case 16), on the runner of
// .github/workflows/installed-bloom.yml with Windows' culture set to es-MX, as the case asks
// (README.md, "Testing an installed Bloom").

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installedUpdaterExe,
    installPublishedAlpha,
    kInstallTimeoutMs,
    restartToUpdate,
} from "../helpers/installedBloom";
import {
    describeUpdateWindowSample,
    openOtherProgramWindow,
    startUpdateWindowRecording,
    type IUpdateWindowSample,
} from "../helpers/updateProgressWindow";
import { waitForUpdateReady } from "../helpers/updates";
import { findBloomMainWindow, isWindowAbove } from "../helpers/windowStacking";
import {
    chooseCheckForNewVersionFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-window-in-front", languages: ["en"] },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    await installPublishedAlpha(1);
});

test("the window that shows while an update installs stays above another program's window [Test Case ID 12]", async ({
    bloomApp,
    step,
}) => {
    // A real download and install, and Bloom starts twice.
    test.setTimeout(slowed(600000));

    const oldVersion = await getBloomVersion(bloomApp.page);
    const newVersion = await step(
        "Check for a new version: Bloom finds one and downloads it",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(bloomApp.page);
            return waitForUpdateReady(bloomApp.page, slowed(180000));
        },
    );
    expect(newVersion).not.toBe(oldVersion);

    const other = await openOtherProgramWindow();
    try {
        await step(
            "Another program's window is open, and the person switches back to Bloom",
            async () => {
                const bloomWindow = await findBloomMainWindow(
                    bloomApp.bloomPid,
                );
                const raised = await other.raise(bloomWindow);
                test.info().annotations.push({
                    type: "bloom-raised",
                    description: JSON.stringify(raised),
                });
                expect(
                    await isWindowAbove(bloomWindow, other.hwnd),
                    "Bloom's window lies above the other program's window",
                ).toBe(true);
            },
        );

        await other.topmost(); // MUTATION: temporary
        const recording = await startUpdateWindowRecording(
            installedUpdaterExe(),
            other.hwnd,
        );
        let samples: IUpdateWindowSample[] = [];
        try {
            await step(
                "Click Restart Bloom to Update: the update installs and the new version starts",
                async () => {
                    expect(await restartToUpdate(bloomApp)).toBe(newVersion);
                },
            );
        } finally {
            samples = await recording.stop();
            console.log("TC12-SAMPLES " + JSON.stringify(samples)); // MUTATION: temporary
            await test.info().attach("update-window-samples.json", {
                body: JSON.stringify(samples, null, 2),
                contentType: "application/json",
            });
        }

        await step(
            "The updater's window showed, and lay above the other program's window the whole time",
            () => {
                const described = samples
                    .map(describeUpdateWindowSample)
                    .join("\n");
                const showing = samples.filter((s) => s.visible);
                expect(
                    showing.length,
                    `the updater showed a window while it installed the update. Its windows:\n${described}`,
                ).toBeGreaterThan(0);
                const lost = showing.filter(
                    (s) => s.minimized || !s.aboveOther,
                );
                expect(
                    lost.map(describeUpdateWindowSample),
                    `no window of the updater was minimized or lay below the other program's window. Every reading:\n${described}`,
                ).toEqual([]);
            },
        );
    } finally {
        await other.close();
    }

    await step("The new version opens the collection", async () => {
        const page = await bloomApp.restart();
        expect(await getBloomVersion(page)).toBe(newVersion);
    });
});
