// Bloom's own part of manual Test Case 685, "Unplug Internet During Update": when the connection
// drops while Bloom is downloading an update, Bloom does not crash, it tells the person what
// happened, and it is not left in a state where updates no longer work once the connection is
// back.
//
// The update server is the fake that helpers/updates.ts describes. Its "downloadFails" scenario
// offers version 99.9.9 and then fails the download at 40% with an IOException, which is what a
// dropped connection looks like to Bloom (FakeUpdateSource.DownloadUpdatesAsync). Automatic
// updates are on, so Bloom downloads as soon as it finds the update, without an Update Now click.
//
// After a failed download, Bloom keeps the rest of this session away from the update code on
// purpose (ApplicationUpdateSupport.ReportFailure: "not confident of being in a state where it is
// safe to try again this session") and says "Restart to try again". So the test checks that a
// check made after reconnecting, in the same session, says to restart rather than crashing or
// claiming success, and then that a restarted Bloom, back online, downloads the update.
//
// Pulling a real network cable during a real Velopack download, against the real update server,
// stays with testers.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    fakeUpdateServer,
    isRunning,
    setAutomaticUpdates,
    setFakeUpdateServer,
    updateToastStrings,
} from "../helpers/updates";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-interrupted", languages: ["en"] },
});

// The words of ApplicationUpdateSupport's failure messages (kUnableToDownloadMessage and
// kRestartToTryAgainMessage). They are "should not happen" messages, which Bloom does not
// localize, so the test cannot read them with getUiString.
const kUnableToDownload =
    "Bloom was unable to download and install updates. Restart to try again.";
const kRestartToTryAgain = "Restart Bloom to try checking for updates again";

test("when the connection drops during an update download, Bloom says so without crashing, and updates work again once reconnected [Test Case ID 685]", async ({
    bloomApp,
    step,
}) => {
    // Bloom starts three times.
    test.setTimeout(slowed(300000));

    const cleanPage = (await step(
        "Start Bloom with the real update server and no update toasts",
        () => bloomApp.restart(undefined, { environment: {} }),
    ))!;
    await step("Turn on Automatically Update Bloom", () =>
        setAutomaticUpdates(cleanPage, bloomApp.userSettingsDir, true),
    );

    const page = (await step(
        "Start Bloom with an update server whose download fails partway",
        () =>
            bloomApp.restart(undefined, {
                environment: fakeUpdateServer("downloadFails"),
            }),
    ))!;
    const strings = await updateToastStrings(page);
    const unableToDownload = page.getByText(kUnableToDownload, {
        exact: true,
    });
    const restartToTryAgain = page.getByText(kRestartToTryAgain, {
        exact: true,
    });
    const ready = page.getByText(strings.ready, { exact: true });
    bloomApp.takeNonFatalProblems();

    await step(
        "Check for a new version: the download fails partway, and Bloom says it could not download the update",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                unableToDownload,
                "Bloom should say that it could not download the update",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                ready,
                "Bloom should not say that an update is ready when its download failed",
            ).toHaveCount(0);
            expect(
                isRunning(bloomApp.bloomPid),
                "Bloom should still be running after the failed download",
            ).toBe(true);
            expect(
                bloomApp.takeNonFatalProblems(),
                "the failed download should report no other problem",
            ).toEqual([]);
            // The error toast lasts 10 seconds. Waiting for it to go means that any message seen
            // later comes from the next check.
            await expect(
                unableToDownload,
                "the could-not-download message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
        },
    );

    await step("Reconnect to the update server", () =>
        setFakeUpdateServer(page, "updateAvailable"),
    );

    await step(
        "Check again in the same session: Bloom says to restart to try again",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                restartToTryAgain,
                "Bloom should say that a restart lets it check for updates again",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                ready,
                "Bloom should not download in the session whose download failed",
            ).toHaveCount(0);
            expect(
                isRunning(bloomApp.bloomPid),
                "Bloom should still be running after the second check",
            ).toBe(true);
        },
    );

    const onlinePage = (await step("Restart Bloom, back online", () =>
        bloomApp.restart(undefined, {
            environment: fakeUpdateServer("updateAvailable"),
        }),
    ))!;
    const onlineStrings = await updateToastStrings(onlinePage);

    await step(
        "Check for a new version: Bloom downloads the update and says it is ready",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(onlinePage);
            await expect(
                onlinePage.getByText(onlineStrings.ready, { exact: true }),
                "Bloom should download the update once it is back online",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                onlinePage.getByRole("button", {
                    name: onlineStrings.restart,
                    exact: true,
                }),
                "the ready update should come with a Restart Bloom to Update button",
            ).toBeVisible();
            await expect(
                onlinePage.getByText(kUnableToDownload, { exact: true }),
                "Bloom should not say again that it could not download",
            ).toHaveCount(0);
            await expect(
                onlinePage.getByText(kRestartToTryAgain, { exact: true }),
                "a restarted Bloom should not still say to restart",
            ).toHaveCount(0);
        },
    );

    await step(
        "Start Bloom again with the real update server, so that no update waits for the next test",
        () => bloomApp.restart(undefined, { environment: {} }),
    );
});
