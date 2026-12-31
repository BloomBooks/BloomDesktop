// Manual Test Case 13, "Check for New Version -- up to date": with Windows' culture set to es-MX,
// Help > Check For New Version in the newest installed alpha asks the real update server, and Bloom
// reports that the copy is up to date. It offers no update and downloads nothing.
//
// This is the real thing: an installed Bloom, its real check for updates, and the update feed on
// bloomlibrary.org. .github/workflows/installed-bloom.yml runs it, with Windows' culture set to
// es-MX as the case asks (README.md, "Testing an installed Bloom"). update-check-up-to-date.spec.ts
// tests the same answer in the Bloom that the suite builds, against a fake update server; this file
// adds the real check, which a developer build never makes.
//
// An alpha published while the test runs makes the real server offer it, so the test skips rather
// than fails when the feed's newest alpha changed during the install and the installed one is not
// the newest, or changed after the test started and Bloom does not say "up to date".

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import {
    attachWhatInstalledBloomShows,
    installedBloomVersion,
    installedPackages,
    installPublishedAlpha,
    kInstallTimeoutMs,
    newestPublishedAlpha,
    windowsCulture,
} from "../helpers/installedBloom";
import { updateToastStrings } from "../helpers/updates";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-up-to-date-installed", languages: ["en"] },
});

/** The feed's newest alpha just before the install; the installer reads the feed after this. */
let newestBeforeInstall: string;

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    newestBeforeInstall = await newestPublishedAlpha();
    await installPublishedAlpha(0);
});

test("the newest installed alpha says that it is up to date when asked to check for a new version [Test Case ID 13]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    const page = bloomApp.page;

    const installed = await installedBloomVersion();
    const newestAtStart = await newestPublishedAlpha();
    // An alpha published after the installer read the feed leaves the one before it installed.
    test.skip(
        installed !== newestAtStart && newestAtStart !== newestBeforeInstall,
        `Alpha ${newestAtStart} was published while the test installed ${installed}.`,
    );
    expect(
        installed,
        "the installed Bloom should be the newest alpha on the update feed",
    ).toBe(newestAtStart);
    const packagesBefore = installedPackages();
    const upToDate = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UpToDate",
            "Your Bloom is up to date.",
        ),
        { exact: true },
    );
    const cannotConnect = page.getByText(
        await getUiString(
            page,
            "CollectionTab.UnableToCheckForUpdate",
            "Could not connect to the server to check for an update. Are you connected to the internet?",
        ),
        { exact: true },
    );
    const updateOffered = page.getByText(
        (await updateToastStrings(page)).available,
        { exact: true },
    );

    await step(
        "Check for a new version: Bloom says that it is up to date",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            try {
                await expect(
                    upToDate,
                    "Bloom should get the update server's answer, that the newest alpha is up to date",
                ).toBeVisible({ timeout: slowed(120000) });
            } catch (error) {
                const newestNow = await newestPublishedAlpha();
                test.skip(
                    newestNow !== newestAtStart,
                    `Alpha ${newestNow} was published while the test ran, so ${installed} is no longer up to date.`,
                );
                await attachWhatInstalledBloomShows(
                    page,
                    "what Bloom showed instead",
                );
                throw error;
            }
            await expect(
                cannotConnect,
                "Bloom should have reached the update server",
            ).toHaveCount(0);
            await expect(
                updateOffered,
                "Bloom should not offer an update when it is up to date",
            ).toHaveCount(0);
        },
    );

    await step(
        "Bloom offers nothing and downloads nothing once the message has gone",
        async () => {
            // The up-to-date toast lasts 5 seconds.
            await expect(
                upToDate,
                "the up-to-date message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
            await expect(
                updateOffered,
                "Bloom should not offer an update after saying that it is up to date",
            ).toHaveCount(0);
            expect(
                installedPackages(),
                "Bloom should not have downloaded anything",
            ).toEqual(packagesBefore);
        },
    );
});
