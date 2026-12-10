// Bloom's own part of manual Test Case 17, "Apply Automatic Update": with automatic updates turned
// on, Bloom finds a newer version by itself, downloads it without asking anyone, says that it is
// ready, and quits so that the update can be installed when the person clicks "Restart Bloom to
// Update".
//
// Nobody asks Bloom to check here: the check is the one that Bloom makes by itself a minute after
// a collection opens (WorkspaceView's update timer). The update server is the fake that
// helpers/updates.ts describes, which offers version 99.9.9 and "downloads" it at once, and whose
// installer does nothing, so Bloom quits but no new Bloom starts. The Bloom that the test starts
// with may be the one that another test left, so the test first restarts Bloom with the real
// update server and turns "Automatically Update Bloom" on there.
//
// The case's other steps stay manual: setting the operating system's culture to es-MX, and what
// Velopack does once Bloom has quit (installing the new version and starting it).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    fakeUpdateServer,
    setAutomaticUpdates,
    updateToastStrings,
} from "../helpers/updates";

test.use({
    collectionSpec: { name: "update-automatic", languages: ["en"] },
});

/** Whether Windows still has a process with this id. */
function isRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

test("with automatic updates on, Bloom downloads an update by itself and quits to apply it [Test Case ID 17]", async ({
    bloomApp,
    step,
}) => {
    // Bloom's own check comes a minute after the collection opens, and Bloom starts three times.
    test.setTimeout(slowed(420000));

    const cleanPage = (await step(
        "Start Bloom with the real update server and no update toasts",
        () => bloomApp.restart(undefined, { environment: {} }),
    ))!;
    await step("Turn on Automatically Update Bloom", () =>
        setAutomaticUpdates(cleanPage, bloomApp.userSettingsDir, true),
    );

    const page = (await step(
        "Start Bloom with an update server that offers a newer Bloom",
        () =>
            bloomApp.restart(undefined, {
                environment: fakeUpdateServer("updateAvailable"),
            }),
    ))!;
    const strings = await updateToastStrings(page);
    const restartButton = page.getByRole("button", {
        name: strings.restart,
        exact: true,
    });

    await step(
        "Wait, asking nothing: Bloom finds the update and downloads it by itself",
        async () => {
            // WorkspaceView's timer checks 60 seconds after the collection opens.
            await expect(
                page.getByText(strings.ready, { exact: true }),
                "Bloom should say by itself that the update is ready",
            ).toBeVisible({ timeout: slowed(150000) });
            await expect(
                restartButton,
                "the ready update should come with a Restart Bloom to Update button",
            ).toBeVisible();
            // An offer would still be on screen: it lasts 10 seconds, and the fake download
            // finishes at once.
            await expect(
                page.getByText(strings.available, { exact: true }),
                "Bloom should not have asked before downloading",
            ).toHaveCount(0);
        },
    );

    await step(
        "Click Restart Bloom to Update: Bloom quits so that the update can be installed",
        async () => {
            const pid = bloomApp.bloomPid;
            expect(isRunning(pid), "test setup: Bloom should be running").toBe(
                true,
            );
            await restartButton.click();
            await expect
                .poll(() => isRunning(pid), {
                    timeout: slowed(60000),
                    message: "Bloom should have quit to apply the update",
                })
                .toBe(false);
        },
    );

    // Leave a running Bloom, without the fake server, for the fixture's teardown and any test after
    // this one.
    await step("Start Bloom again with the real update server", () =>
        bloomApp.restart(undefined, { environment: {} }),
    );
});
