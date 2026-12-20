// Bloom's own part of manual Test Case 18, "Require Approval for Update": with automatic updates
// turned off, a check that finds a newer Bloom offers it and downloads nothing until the person
// clicks Update Now. A second test is the control: with automatic updates on (the default), the
// same check downloads the update without asking.
//
// These tests also cover Bloom's own part of manual Test Case ID 21, "Check New Version
// Available": after Help > Check For New Version, Bloom reports that a new version is available.
// With automatic updates off it offers the update ("A new version of Bloom is available."), and
// with them on, as by default, it says that the update is ready. The rest of case 21 is in
// update-requires-approval.installed.ts: an installed alpha, with Windows' culture set to es-MX,
// checks the real update server and reports a new version.
//
// The update server is the fake that BLOOM_E2E_FAKE_UPDATES chooses (FakeUpdateSource in
// src/BloomExe/UpdateSource.cs), which offers version 99.9.9 and "downloads" it at once, and
// BLOOM_E2E_UPDATES_AS_RELEASE lets the update code run in a developer build. Bloom reads both
// only under --e2e, at startup, so each test restarts Bloom with them. The Bloom that a test
// starts with may be the one that the test before it left, update toasts and all, so each test
// first restarts Bloom without them and sets "Automatically Update Bloom" there. The check that
// Bloom makes by itself a minute after a collection opens (WorkspaceView's update timer) then
// finds the option already set.
//
// The case's other steps stay manual: setting the operating system's culture to es-MX, and
// running the real installer that Velopack starts once the update is applied.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    fakeUpdateServer,
    setAutomaticUpdates,
    updateToastStrings,
} from "../helpers/updates";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-approval", languages: ["en"] },
});

const kFakeUpdateServer = fakeUpdateServer("updateAvailable");

test("with automatic updates off, Bloom waits for approval before it downloads an update [Test Case ID 18]", async ({
    bloomApp,
    step,
}) => {
    const cleanPage = (await step(
        "Start Bloom with the real update server and no update toasts",
        () => bloomApp.restart(undefined, { environment: {} }),
    ))!;
    await step("Turn off Automatically Update Bloom", () =>
        setAutomaticUpdates(cleanPage, bloomApp.userSettingsDir, false),
    );

    const page = (await step(
        "Start Bloom with an update server that offers a newer Bloom",
        () => bloomApp.restart(undefined, { environment: kFakeUpdateServer }),
    ))!;
    const strings = await updateToastStrings(page);
    const offer = page.getByText(strings.available, { exact: true });
    const ready = page.getByText(strings.ready, { exact: true });

    await step("Check for a new version: Bloom offers the update", async () => {
        await chooseCheckForNewVersionFromHelpMenu(page);
        await expect(
            offer,
            "Bloom should say that a new version is available",
        ).toBeVisible({ timeout: slowed(30000) });
        await expect(
            page.getByRole("button", { name: strings.updateNow, exact: true }),
            "the offer should come with an Update Now button",
        ).toBeVisible();
    });

    await step(
        "Check again once the offer has gone: Bloom offers it again, because it downloaded nothing",
        async () => {
            // The offer toast lasts 10 seconds.
            await expect(offer, "the offer toast should go away").toBeHidden({
                timeout: slowed(30000),
            });
            // A Bloom that had downloaded the update on its own would now answer with "is ready"
            // and a Restart button instead (CheckForAVelopackUpdate, DownloadedWaitingForRestart).
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                offer.first(),
                "Bloom should offer the update again",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                ready,
                "Bloom should not have downloaded the update without approval",
            ).toHaveCount(0);
        },
    );

    await step(
        "Approve the update: Bloom downloads it and offers to restart",
        async () => {
            await page
                .getByRole("button", { name: strings.updateNow, exact: true })
                .first()
                .click();
            await expect(
                ready,
                "Bloom should say the approved update is ready",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                page.getByRole("button", {
                    name: strings.restart,
                    exact: true,
                }),
                "the ready update should come with a Restart Bloom to Update button",
            ).toBeVisible();
        },
    );
});

test("with automatic updates on, Bloom downloads an update without asking [Test Case ID 18]", async ({
    bloomApp,
    step,
}) => {
    const cleanPage = (await step(
        "Start Bloom with the real update server and no update toasts",
        () => bloomApp.restart(undefined, { environment: {} }),
    ))!;
    // The user settings folder outlives a test, so the test before this one may have left
    // automatic updates off.
    await step("Turn on Automatically Update Bloom", () =>
        setAutomaticUpdates(cleanPage, bloomApp.userSettingsDir, true),
    );

    const page = (await step(
        "Start Bloom with an update server that offers a newer Bloom",
        () => bloomApp.restart(undefined, { environment: kFakeUpdateServer }),
    ))!;
    const strings = await updateToastStrings(page);

    await step(
        "Check for a new version: Bloom downloads it at once",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                page.getByText(strings.ready, { exact: true }),
                "Bloom should say the update is ready",
            ).toBeVisible({ timeout: slowed(30000) });
            // An offer would still be on screen: it lasts 10 seconds, and the fake download
            // finishes at once.
            await expect(
                page.getByText(strings.available, { exact: true }),
                "Bloom should not have asked before downloading",
            ).toHaveCount(0);
        },
    );
});
