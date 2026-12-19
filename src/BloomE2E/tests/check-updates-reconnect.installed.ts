// Manual Test Case 15, "Reconnect after Offline Check": with Windows' culture set to es-MX, a Bloom
// that checked for a new version while it had no internet, and said that it could not connect,
// reaches the update server once the internet is back, and the could-not-connect message does not
// come back.
//
// This is the real thing: an installed Bloom and its real check for updates. The test takes Bloom
// off the internet as check-updates-offline.installed.ts (Test Case 14) does: the names of Bloom's
// update servers stop resolving, and a Windows Firewall rule blocks every connection that Bloom
// opens (takeInstalledBloomOffline). Then it takes those rules away again while the same Bloom keeps
// running (bringInstalledBloomOnline), which is what reconnecting looks like to Bloom: its next
// connection gets through. .github/workflows/installed-bloom.yml runs it, with Windows' culture set
// to es-MX as the case asks (README.md, "Testing an installed Bloom").
// update-check-reconnect-after-offline.spec.ts tests the same answers in the Bloom that the suite
// builds, against a fake update server; this file adds the real check, which a developer build
// never makes, on a network that really fails it and then really comes back.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import {
    bringInstalledBloomOnline,
    installedBloomVersion,
    installPublishedAlpha,
    kInstallTimeoutMs,
    readAlphaFeed,
    takeInstalledBloomOffline,
    windowsCulture,
} from "../helpers/installedBloom";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-reconnect-installed", languages: ["en"] },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    // The newest alpha, so that once Bloom is back online the real update server tells it that it
    // is up to date.
    await installPublishedAlpha(0);
});

test.afterAll(async () => {
    // The test files after this one need Bloom online, and a failed step may leave it offline.
    await bringInstalledBloomOnline();
});

/**
 * Attach what explains a failure: the text that Bloom shows on its page now, and, since an alpha
 * published while the test ran would make Bloom offer it rather than say that it is up to date,
 * the installed version and the packages that the alpha feed lists.
 */
async function attachWhatBloomShows(page: Page, name: string) {
    const text = await page
        .locator("body")
        .innerText({ timeout: slowed(10000) })
        .catch((error: Error) => `(could not read the page: ${error.message})`);
    const installed = await installedBloomVersion().catch(
        (error: Error) => `(could not read it: ${error.message})`,
    );
    const feed = await readAlphaFeed()
        .then((names) => names.join("\n"))
        .catch((error: Error) => `(could not read it: ${error.message})`);
    await test.info().attach(name, {
        body: `${text}\n\n--- installed version ---\n${installed}\n\n--- alpha feed ---\n${feed}`,
        contentType: "text/plain",
    });
}

test("an installed Bloom that could not check for a new version offline reaches the update server once back online, and stops saying that it cannot connect [Test Case ID 15]", async ({
    bloomApp,
    step,
}) => {
    // Bloom starts twice, and the offline check may wait for its connection to fail.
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
            try {
                await expect(
                    cannotConnect,
                    "Bloom should say that it could not connect to check for an update",
                ).toBeVisible({ timeout: slowed(120000) });
            } catch (error) {
                await attachWhatBloomShows(page, "what Bloom showed instead");
                throw error;
            }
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

    await step(
        "Reconnect Bloom to the internet, without restarting it",
        bringInstalledBloomOnline,
    );

    await step(
        "Check again: Bloom reaches the update server, and does not say again that it cannot connect",
        async () => {
            // A Bloom that kept the failed check's state would answer "could not connect" or
            // "already checking" here instead of asking the server again
            // (ApplicationUpdateSupport.CheckForAVelopackUpdate stays in NothingKnown after a
            // failed address lookup).
            await chooseCheckForNewVersionFromHelpMenu(page);
            try {
                await expect(
                    upToDate,
                    "Bloom should get the update server's answer, that the newest alpha is up to date",
                ).toBeVisible({ timeout: slowed(120000) });
            } catch (error) {
                await attachWhatBloomShows(page, "what Bloom showed instead");
                throw error;
            }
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
