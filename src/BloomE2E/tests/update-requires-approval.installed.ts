// Manual Test Case 18, "Require Approval for Update": with automatic updates turned off, the
// previous alpha finds the newest on the real update feed, offers it, downloads nothing until the
// person clicks Update Now, and then downloads and installs it.
//
// This is the real thing: an installed Bloom, the update feed on bloomlibrary.org, and Velopack's
// installer. .github/workflows/installed-bloom.yml runs it, with Windows' culture set to es-MX as
// the case asks (README.md, "Testing an installed Bloom"). update-waits-for-approval.spec.ts tests
// the same approval against a fake update server, in the Bloom that the suite builds; this file
// adds what only an installed Bloom does: the real check, the real download and the real install.
//
// It also covers manual Test Case 21, "Check New Version Available": with Windows' culture set to
// es-MX, Help > Check For New Version in an older installed alpha asks the real update server, and
// Bloom reports that a new version is available. With automatic updates off, as here, Bloom says
// so in its offer ("A new version of Bloom is available."). The test of case 16,
// update-from-previous-version.installed.ts, makes the same check with automatic updates on, as
// by default, where Bloom reports the update as ready.

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { getUiString } from "../helpers/api";
import {
    installedPackages,
    installPublishedAlpha,
    kInstallTimeoutMs,
    readVelopackLogOf,
    restartToUpdate,
    windowsCulture,
} from "../helpers/installedBloom";
import {
    setAutomaticUpdates,
    updateToastStrings,
    waitForUpdateReady,
} from "../helpers/updates";
import {
    chooseCheckForNewVersionFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-approval-installed", languages: ["en"] },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    await installPublishedAlpha(1);
});

/** Velopack's log lines for a download, in Bloom's process (see the Case 16 test). */
const kDownloadLogLines = /Downloading (delta|full release)/;

test("with automatic updates off, the previous alpha waits for approval, then downloads and installs the newest [Test Case ID 18] [Test Case ID 21]", async ({
    bloomApp,
    step,
}) => {
    // A real download and install, and Bloom starts four times.
    test.setTimeout(slowed(600000));

    const oldVersion = await getBloomVersion(bloomApp.page);
    const packagesBefore = installedPackages();

    await step("Turn off Automatically Update Bloom", () =>
        setAutomaticUpdates(bloomApp.page, bloomApp.userSettingsDir, false),
    );

    // A Bloom checks for updates by itself a minute after it opens a collection, and the one
    // that the fixture started had automatic updates on until the step above. Restarting gives a
    // Bloom that has known the setting from its start.
    const page = (await step("Restart Bloom with automatic updates off", () =>
        bloomApp.restart(),
    ))!;
    expect(
        await getBloomVersion(page),
        "Bloom should not have updated itself before automatic updates were turned off",
    ).toBe(oldVersion);
    expect(installedPackages()).toEqual(packagesBefore);

    const strings = await updateToastStrings(page);
    const offer = page.getByText(strings.available, { exact: true });
    const updateNow = page.getByRole("button", {
        name: strings.updateNow,
        exact: true,
    });
    const [readyBeforeVersion] = (
        await getUiString(
            page,
            "CollectionTab.UpdateInstalled",
            "Update for {0} is ready",
        )
    ).split("{0}");
    const ready = page.getByText(readyBeforeVersion);

    await step(
        "Check for a new version: Bloom finds the newest alpha and offers it",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                offer,
                "Bloom should report that a new version is available (Test Case 21)",
            ).toBeVisible({ timeout: slowed(120000) });
            await expect(
                updateNow,
                "the offer should come with an Update Now button",
            ).toBeVisible();
        },
    );

    await step(
        "Check again once the offer has gone: Bloom offers it again and has downloaded nothing",
        async () => {
            // The offer toast lasts 10 seconds.
            await expect(offer, "the offer toast should go away").toBeHidden({
                timeout: slowed(30000),
            });
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                offer.first(),
                "Bloom should offer the update again",
            ).toBeVisible({ timeout: slowed(30000) });
            await expect(
                ready,
                "Bloom should not have downloaded the update without approval",
            ).toHaveCount(0);
            expect(
                readVelopackLogOf(bloomApp.bloomPid),
                "Velopack should have downloaded nothing without approval",
            ).not.toMatch(kDownloadLogLines);
            expect(
                installedPackages(),
                "no new package should be on disk before approval",
            ).toEqual(packagesBefore);
        },
    );

    const newVersion = await step(
        "Approve the update: Bloom downloads it and offers to restart",
        async () => {
            await updateNow.first().click();
            return waitForUpdateReady(page, slowed(180000));
        },
    );
    expect(newVersion).not.toBe(oldVersion);
    await step("Bloom downloaded the newest alpha once approved", () => {
        expect(readVelopackLogOf(bloomApp.bloomPid)).toMatch(kDownloadLogLines);
        expect(installedPackages()).toContain(
            `BloomAlpha-${newVersion}-full.nupkg`,
        );
    });

    await step(
        "Click Restart Bloom to Update: the new version starts",
        async () => {
            expect(await restartToUpdate(bloomApp)).toBe(newVersion);
        },
    );

    await step("The new version opens the collection", async () => {
        const updated = await bloomApp.restart();
        expect(await getBloomVersion(updated)).toBe(newVersion);
    });
});
