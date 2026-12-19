// Bloom's own part of manual Test Case 14, "Check Updates Offline": when a person checks for a new
// version and Bloom cannot reach the update server, Bloom says that it could not connect, and it
// does not get stuck: checking again gets the same answer, not "already checking".
//
// The update server is the fake that BLOOM_E2E_FAKE_UPDATES chooses (FakeUpdateSource in
// src/BloomExe/UpdateSource.cs). Its "cannotConnect" scenario answers the lookup of the upgrade
// table with the name-resolution failure that an offline computer gets, so the test needs no real
// loss of the internet. BLOOM_E2E_UPDATES_AS_RELEASE lets the update code run in a developer
// build. Bloom reads both only under --e2e, at startup, so the test restarts Bloom with them.
//
// check-updates-offline.installed.ts tests the whole case in an installed Bloom, with Windows'
// culture set to es-MX and the real network refusing Bloom's connections.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-offline", languages: ["en"] },
});

const kOfflineUpdateServer = {
    BLOOM_E2E_UPDATES_AS_RELEASE: "1",
    BLOOM_E2E_FAKE_UPDATES: "cannotConnect",
};

test("checking for updates offline says Bloom could not connect, and Bloom can check again [Test Case ID 14]", async ({
    bloomApp,
    step,
}) => {
    const page = (await step(
        "Start Bloom with an update server that cannot be reached",
        () =>
            bloomApp.restart(undefined, { environment: kOfflineUpdateServer }),
    ))!;
    const cannotConnect = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UnableToCheckForUpdate",
            "Could not connect to the server to check for an update. Are you connected to the internet?",
        ),
        { exact: true },
    );
    const alreadyChecking = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UpdateCheckInProgress",
            "Bloom is already working on checking for updates.",
        ),
        { exact: true },
    );

    await step(
        "Check for a new version while offline: Bloom says it could not connect",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                cannotConnect,
                "Bloom should say that it could not connect to check for an update",
            ).toBeVisible({ timeout: slowed(30000) });
        },
    );

    await step(
        "Check again once that message has gone: Bloom answers the same way, so it is not stuck",
        async () => {
            // The warning toast lasts 5 seconds.
            await expect(
                cannotConnect,
                "the could-not-connect message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
            // A Bloom stuck in its check would answer "already checking" instead
            // (CheckForAVelopackUpdate, UploadStatus.LookingForUpdates).
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                cannotConnect,
                "Bloom should say again that it could not connect",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                alreadyChecking,
                "Bloom should not still be busy with the first check",
            ).toHaveCount(0);
        },
    );
});
