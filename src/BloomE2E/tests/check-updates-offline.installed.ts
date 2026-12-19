// Manual Test Case 14, "Check Updates Offline": with Windows' culture set to es-MX and no internet,
// checking for a new version makes Bloom say that it could not connect, and Bloom does not get
// stuck: checking again gets the same answer, not "already checking".
//
// This is the real thing: an installed Bloom and its real check for updates, on a machine where the
// names of Bloom's update servers do not resolve and a Windows Firewall rule blocks every connection
// that Bloom opens, as on a computer that has lost the internet, while the runner and the suite stay
// online (takeInstalledBloomOffline). .github/workflows/installed-bloom.yml runs it, with Windows'
// culture set to es-MX as the case asks (README.md, "Testing an installed Bloom").
// update-check-offline.spec.ts tests the same answers in the Bloom that the suite builds, against a
// fake update server that answers as an offline computer would; this file adds what only an
// installed Bloom does: its real check, which a developer build never makes, on a network that
// really fails it.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import {
    bringInstalledBloomOnline,
    installPublishedAlpha,
    kInstallTimeoutMs,
    takeInstalledBloomOffline,
    windowsCulture,
} from "../helpers/installedBloom";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-offline-installed", languages: ["en"] },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    // The newest alpha, so that the automatic check that Bloom makes a minute after it starts
    // finds nothing to download while the test still has the internet.
    await installPublishedAlpha(0);
});

test.afterAll(async () => {
    // The test files after this one need Bloom online.
    await bringInstalledBloomOnline();
});

/**
 * The text that Bloom shows on its page now, for a failure's attachment: when Bloom gives another
 * answer than the one expected, that answer is what explains the failure.
 */
async function attachWhatBloomShows(page: Page, name: string) {
    const text = await page
        .locator("body")
        .innerText({ timeout: slowed(10000) })
        .catch((error: Error) => `(could not read the page: ${error.message})`);
    await test.info().attach(name, { body: text, contentType: "text/plain" });
}

test("an installed Bloom with no internet says it could not connect when asked to check for a new version, and can check again [Test Case ID 14]", async ({
    bloomApp,
    step,
}) => {
    // Bloom starts twice, and each check may wait for its connection to fail.
    test.setTimeout(slowed(300000));

    // A firewall rule covers only the connections opened after it, so Bloom starts again once
    // the rules are in place: the Bloom that the fixture started may hold a connection to the
    // update server.
    const page = (await step(
        "Disconnect Bloom from the internet, and start it again",
        async () => {
            await takeInstalledBloomOffline();
            return bloomApp.restart();
        },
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
            try {
                await expect(
                    cannotConnect,
                    "Bloom should say that it could not connect to check for an update",
                ).toBeVisible({ timeout: slowed(120000) });
            } catch (error) {
                await attachWhatBloomShows(page, "what Bloom showed instead");
                throw error;
            }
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
            try {
                await expect(
                    cannotConnect,
                    "Bloom should say again that it could not connect",
                ).toBeVisible({ timeout: slowed(120000) });
            } catch (error) {
                await attachWhatBloomShows(page, "what Bloom showed instead");
                throw error;
            }
            await expect(
                alreadyChecking,
                "Bloom should not still be busy with the first check",
            ).toHaveCount(0);
        },
    );
});
