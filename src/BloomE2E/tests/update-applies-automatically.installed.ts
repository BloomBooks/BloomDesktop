// Manual Test Case 17, "Apply Automatic Update": with Windows' culture set to es-MX and automatic
// updates turned on, the alpha before the newest finds the newest by itself, downloads it without
// asking anyone, and, once the person clicks "Restart Bloom to Update", Velopack installs it and
// the new version runs.
//
// This is the real thing: an installed Bloom, the update feed on bloomlibrary.org, and Velopack's
// installer. .github/workflows/installed-bloom.yml runs it, with Windows' culture set to es-MX as
// the case asks (README.md, "Testing an installed Bloom"). update-applies-automatically.spec.ts
// tests Bloom's own part against a fake update server, in the Bloom that the suite builds; this
// file adds what only an installed Bloom does: the real check, the real download and the real
// install after Bloom quits. Nobody asks Bloom to check here, as the test of case 16
// (update-from-previous-version.installed.ts) does with Help > Check For New Version: the check is
// the one that Bloom makes by itself a minute after a collection opens (WorkspaceView's update
// timer).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installedPackages,
    installPublishedAlpha,
    kInstallTimeoutMs,
    readAlphaFeed,
    readVelopackLogOf,
    restartToUpdate,
    windowsCulture,
} from "../helpers/installedBloom";
import {
    setAutomaticUpdates,
    updateToastStrings,
    waitForUpdateReady,
} from "../helpers/updates";
import { getBloomVersion } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-automatic-installed", languages: ["en"] },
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

test("with automatic updates on, the previous alpha downloads the newest by itself, and Velopack installs it when Bloom quits [Test Case ID 17]", async ({
    bloomApp,
    step,
}) => {
    // Bloom's own check comes a minute after the collection opens, then a real download and
    // install, and Bloom starts four times.
    test.setTimeout(slowed(600000));

    const oldVersion = await getBloomVersion(bloomApp.page);
    const packagesBefore = installedPackages();

    await step("Turn on Automatically Update Bloom", () =>
        setAutomaticUpdates(bloomApp.page, bloomApp.userSettingsDir, true),
    );

    // Restarting gives a Bloom whose own update check, a minute after the collection opens, comes
    // while the test watches it, with the setting known from its start.
    const page = (await step(
        "Restart Bloom with automatic updates on, and ask nothing of it",
        () => bloomApp.restart(),
    ))!;
    expect(
        await getBloomVersion(page),
        "Bloom should not have updated itself before the restart",
    ).toBe(oldVersion);
    expect(
        installedPackages(),
        "Bloom should not have downloaded anything before the restart",
    ).toEqual(packagesBefore);

    const strings = await updateToastStrings(page);
    const offer = page.getByText(strings.available, { exact: true });
    const newVersion = await step(
        "Wait: Bloom finds the newest alpha by itself and downloads it without asking",
        async () => {
            // An offer lasts only 10 seconds, and the wait below can be longer, so watch for one
            // for the whole wait rather than look for it afterwards. The watch ends by itself, at
            // its timeout or when the page closes, and a failed watch only means no offer.
            let offered = false;
            const kWaitMs = slowed(240000);
            void offer
                .first()
                .waitFor({ state: "visible", timeout: kWaitMs })
                .then(
                    () => {
                        offered = true;
                    },
                    () => {},
                );
            // WorkspaceView's timer checks 60 seconds after the collection opens; then the
            // download.
            const version = await waitForUpdateReady(page, kWaitMs);
            await expect(
                offer,
                "Bloom should not ask about an update that it has downloaded",
            ).toHaveCount(0);
            expect(
                offered,
                "Bloom should not have asked before downloading",
            ).toBe(false);
            return version;
        },
    );
    expect(newVersion).not.toBe(oldVersion);
    // The feed is read after Bloom read it, so that an alpha published meanwhile is in it.
    expect(await readAlphaFeed()).toContain(
        `BloomAlpha-${newVersion}-full.nupkg`,
    );

    await step("Bloom downloaded the newest alpha by itself", () => {
        expect(
            readVelopackLogOf(bloomApp.bloomPid),
            "Velopack should have logged the download in the Bloom that checked by itself",
        ).toMatch(kDownloadLogLines);
        expect(installedPackages()).toContain(
            `BloomAlpha-${newVersion}-full.nupkg`,
        );
    });

    await step(
        "Click Restart Bloom to Update: Bloom quits, Velopack installs the update, and the new version starts",
        async () => {
            expect(await restartToUpdate(bloomApp)).toBe(newVersion);
        },
    );

    await step("The new version opens the collection", async () => {
        const updated = await bloomApp.restart();
        expect(await getBloomVersion(updated)).toBe(newVersion);
    });
});
