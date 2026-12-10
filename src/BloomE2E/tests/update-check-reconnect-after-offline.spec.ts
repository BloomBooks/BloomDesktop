// Bloom's own part of manual Test Case 15, "Reconnect after Offline Check": when a person chooses
// Help > Check For New Version while Bloom cannot reach the update server, Bloom says that it
// could not connect. Once the connection is back, checking again reaches the server: Bloom
// answers with what the server says, and the "could not connect" message does not come back.
//
// The update server is the fake that BLOOM_E2E_FAKE_UPDATES chooses (FakeUpdateSource in
// src/BloomExe/UpdateSource.cs). Its "cannotConnect" scenario fails the lookup of the update
// address as a lost connection does, and its "upToDate" scenario answers with no newer version.
// The test starts Bloom offline, then switches the running Bloom to "upToDate" with the
// e2e/fakeUpdates hook (setFakeUpdateServer), which is what reconnecting looks like to Bloom.
// BLOOM_E2E_UPDATES_AS_RELEASE lets the update code run in a developer build, which otherwise
// says that checking is turned off. Bloom reads it only under --e2e, at startup, so the test
// restarts Bloom with it.
//
// The case's other step stays manual: setting the operating system's culture to es-MX. Turning a
// real network connection off and on, against the real update server, stays with testers too.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import {
    chooseCheckForNewVersionFromHelpMenu,
    setFakeUpdateServer,
} from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-reconnect", languages: ["en"] },
});

const kOfflineUpdateServer = {
    BLOOM_E2E_UPDATES_AS_RELEASE: "1",
    BLOOM_E2E_FAKE_UPDATES: "cannotConnect",
};

test("after a check for a new version fails offline, a check once back online does not say it cannot connect [Test Case ID 15]", async ({
    bloomApp,
    step,
}) => {
    const page = (await step(
        "Start Bloom with no connection to the update server",
        () =>
            bloomApp.restart(undefined, {
                environment: kOfflineUpdateServer,
            }),
    ))!;
    const cannotConnect = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UnableToCheckForUpdate",
            "Could not connect to the server to check for an update. Are you connected to the internet?",
        ),
        { exact: true },
    );
    const upToDate = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UpToDate",
            "Your Bloom is up to date.",
        ),
        { exact: true },
    );

    await step(
        "Check for a new version while offline: Bloom says it could not connect",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                cannotConnect,
                "Bloom should say that it could not connect to the update server",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                upToDate,
                "Bloom should not claim to be up to date when it could not check",
            ).toHaveCount(0);
            // The warning toast lasts 5 seconds. Waiting for it to go means that any "could not
            // connect" seen later comes from the second check.
            await expect(
                cannotConnect,
                "the could-not-connect message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
        },
    );

    await step("Reconnect to the update server", () =>
        setFakeUpdateServer(page, "upToDate"),
    );

    await step(
        "Check again: Bloom reaches the server and does not say again that it cannot connect",
        async () => {
            // A Bloom that kept the failed check's state would answer "could not connect" or
            // "already checking" here instead of asking the server again
            // (ApplicationUpdateSupport.CheckForAVelopackUpdate stays in NothingKnown after a
            // failed address lookup).
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                upToDate,
                "Bloom should get the server's answer once it is back online",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                cannotConnect,
                "the could-not-connect message should not come back once Bloom is online",
            ).toHaveCount(0);
            await expect(
                upToDate,
                "the up-to-date message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
            await expect(
                cannotConnect,
                "the could-not-connect message should not follow the up-to-date answer",
            ).toHaveCount(0);
        },
    );
});
