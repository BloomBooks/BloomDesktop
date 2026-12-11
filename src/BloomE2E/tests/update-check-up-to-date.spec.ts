// Bloom's own part of manual Test Case 13, "Check for New Version -- up to date": when a person
// chooses Help > Check For New Version and there is nothing newer on Bloom's channel, Bloom says
// that their copy is up to date, and it offers no update. Checking again gets the same answer, so
// the first check left Bloom ready to check again rather than busy with it.
//
// The update server is the fake that BLOOM_E2E_FAKE_UPDATES chooses (FakeUpdateSource in
// src/BloomExe/UpdateSource.cs). Its "upToDate" scenario answers the check with no newer
// version, as the real server does for the latest Bloom. BLOOM_E2E_UPDATES_AS_RELEASE lets the
// update code run in a developer build, which otherwise says that checking is turned off. Bloom
// reads both only under --e2e, at startup, so the test restarts Bloom with them.
//
// The case's other step stays manual: setting the operating system's culture to es-MX. A check
// against the real update server stays with testers too.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-up-to-date", languages: ["en"] },
});

const kUpToDateUpdateServer = {
    BLOOM_E2E_UPDATES_AS_RELEASE: "1",
    BLOOM_E2E_FAKE_UPDATES: "upToDate",
};

test("checking for a new version when there is none says Bloom is up to date, and Bloom can check again [Test Case ID 13]", async ({
    bloomApp,
    step,
}) => {
    const page = (await step(
        "Start Bloom with an update server that has nothing newer",
        () =>
            bloomApp.restart(undefined, {
                environment: kUpToDateUpdateServer,
            }),
    ))!;
    const upToDate = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UpToDate",
            "Your Bloom is up to date.",
        ),
        { exact: true },
    );
    const updateOffered = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UpdatesAvailable",
            "A new version of Bloom is available.",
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
        "Check for a new version: Bloom says it is up to date",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                upToDate,
                "Bloom should say that it is up to date",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                updateOffered,
                "Bloom should not offer an update when there is none",
            ).toHaveCount(0);
        },
    );

    await step(
        "Check again once that message has gone: Bloom answers the same way, so it is not stuck",
        async () => {
            // The up-to-date toast lasts 5 seconds.
            await expect(
                upToDate,
                "the up-to-date message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
            // A Bloom that was still busy with the first check would answer "already checking"
            // instead (CheckForAVelopackUpdate, UploadStatus.LookingForUpdates).
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                upToDate,
                "Bloom should say again that it is up to date",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                alreadyChecking,
                "Bloom should not still be busy with the first check",
            ).toHaveCount(0);
        },
    );
});
