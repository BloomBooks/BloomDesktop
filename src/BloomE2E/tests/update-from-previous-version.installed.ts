// Manual Test Case 16, "Update from Previous Version": the alpha before the newest updates itself to
// the newest, downloading only what changed and not something the size of the full installer.
//
// This is the real thing: an installed Bloom, the update feed on bloomlibrary.org, and Velopack's
// installer. .github/workflows/installed-bloom.yml runs it, with Windows' culture set to es-MX as
// the case asks (README.md, "Testing an installed Bloom"). Automatic updates are on, as they are by
// default, so Bloom downloads the update as soon as it finds it, and the person accepts it by
// clicking "Restart Bloom to Update".

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installedPackages,
    installPublishedAlpha,
    kInstallTimeoutMs,
    readAlphaFeed,
    readVelopackLogOf,
    restartToUpdate,
} from "../helpers/installedBloom";
import { waitForUpdateReady } from "../helpers/updates";
import {
    chooseCheckForNewVersionFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-installed", languages: ["en"] },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    await installPublishedAlpha(1);
});

test("the previous alpha updates itself to the newest, downloading only a delta [Test Case ID 16]", async ({
    bloomApp,
    step,
}) => {
    // A real download and install, and Bloom starts three times.
    test.setTimeout(slowed(600000));

    const oldVersion = await getBloomVersion(bloomApp.page);
    const newVersion = await step(
        "Check for a new version: Bloom finds one and downloads it",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(bloomApp.page);
            return waitForUpdateReady(bloomApp.page, slowed(180000));
        },
    );
    expect(newVersion).not.toBe(oldVersion);
    // The feed is read after Bloom read it, so that an alpha published meanwhile is in it.
    expect(await readAlphaFeed()).toContain(
        `BloomAlpha-${newVersion}-full.nupkg`,
    );

    await step("Bloom downloaded a delta, not the full package", () => {
        const log = readVelopackLogOf(bloomApp.bloomPid);
        expect(log).toContain(`Downloading delta ${newVersion}`);
        expect(log).toContain("Delta update download complete");
        expect(log).not.toContain("Downloading full release");
        expect(
            installedPackages(),
            "applying the delta should have made the new version's full package",
        ).toEqual([`BloomAlpha-${newVersion}-full.nupkg`]);
    });

    await step(
        "Click Restart Bloom to Update: the new version starts",
        async () => {
            expect(await restartToUpdate(bloomApp)).toBe(newVersion);
        },
    );

    await step("The new version opens the collection", async () => {
        const page = await bloomApp.restart();
        expect(await getBloomVersion(page)).toBe(newVersion);
    });
});
