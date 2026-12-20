// Manual Test Case 685, "Unplug Internet During Update": when the internet goes away while Bloom is
// downloading an update, Bloom does not crash, and once the internet is back and Bloom has
// restarted, the update downloads and installs.
//
// This is the real thing: an installed Bloom, the update feed on bloomlibrary.org, and Velopack's
// own download, which the test cuts off partway. update-download-interrupted.spec.ts tests the same
// answers in the Bloom that the suite builds, against a fake update server whose download throws;
// this file adds a real download that loses its network.
//
// A firewall rule covers only the connections opened after it (takeInstalledBloomOffline), so it
// cannot cut a download that has started, and a delta of a few megabytes downloads on a runner
// before a test could add one. So Bloom reaches the internet through a proxy that the test runs
// (helpers/unpluggableProxy.ts), which carries the real traffic slowly enough that the test sees
// the download start, and then pulls the cable: it resets Bloom's connections and refuses new
// ones. .github/workflows/installed-bloom.yml runs it (README.md, "Testing an installed Bloom").
//
// Automatic updates are on, as they are by default, so Bloom downloads the update as soon as it
// finds it. After a failed download, Bloom keeps the rest of the session away from the update code
// on purpose (ApplicationUpdateSupport.ReportFailure) and says "Restart to try again", so the test
// reconnects, checks that a second check in the same session says so, and then restarts Bloom,
// online, and updates it.
//
// Pulling a physical cable (a connection that stalls rather than one that is reset) and judging
// whether the message helps a person stay with testers.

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
import {
    type IUnpluggableProxy,
    startUnpluggableProxy,
} from "../helpers/unpluggableProxy";
import { isRunning, waitForUpdateReady } from "../helpers/updates";
import {
    chooseCheckForNewVersionFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-interrupted-installed", languages: ["en"] },
});

// The words of ApplicationUpdateSupport's failure messages (kUnableToDownloadMessage and
// kRestartToTryAgainMessage). They are "should not happen" messages, which Bloom does not
// localize, so the test cannot read them with getUiString.
const kUnableToDownload =
    "Bloom was unable to download and install updates. Restart to try again.";
const kRestartToTryAgain = "Restart Bloom to try checking for updates again";

// Slow enough that a delta of about 2 MB takes about 20 seconds, so the test sees the download
// start well before it ends; fast enough that the update feed (about 500 KB) arrives in seconds.
const kBytesPerSecond = 100 * 1024;

// How much of the download the proxy carries after Velopack says that it has started, before the
// test pulls the cable: enough that the transfer is under way, well short of a whole delta.
const kBytesBeforeUnplugging = 256 * 1024;

let proxy: IUnpluggableProxy | undefined;

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    // The alpha before the newest, so that Bloom finds an update to download.
    await installPublishedAlpha(1);
});

test.afterAll(async () => {
    await proxy?.close();
});

test("when the internet goes away during a real update download, Bloom does not crash, and the update works once Bloom is back online and restarted [Test Case ID 685]", async ({
    bloomApp,
    step,
}) => {
    // A slow download and a real one, and Bloom starts four times.
    test.setTimeout(slowed(900000));

    proxy = await startUnpluggableProxy(kBytesPerSecond);
    const page = (await step(
        "Start Bloom with its internet traffic going through a proxy whose cable the test can pull",
        () => bloomApp.restart(undefined, { proxy: proxy!.url }),
    ))!;
    const pid = bloomApp.bloomPid;
    const unableToDownload = page.getByText(kUnableToDownload, {
        exact: true,
    });
    const restartToTryAgain = page.getByText(kRestartToTryAgain, {
        exact: true,
    });
    const oldVersion = await getBloomVersion(page);
    const packagesBefore = installedPackages();
    bloomApp.takeNonFatalProblems();

    await step(
        "Check for a new version: Bloom finds one and starts to download it",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect
                .poll(
                    () =>
                        /Downloading (delta|full release)/.test(
                            readVelopackLogOf(pid),
                        ),
                    {
                        timeout: slowed(180000),
                        message:
                            "Velopack should have started to download the update",
                    },
                )
                .toBe(true);
        },
    );

    await step("Pull the cable partway through the download", async () => {
        const before = proxy!.bytesReceived();
        await expect
            .poll(() => proxy!.bytesReceived() - before, {
                timeout: slowed(60000),
                message: "the download should have come through the proxy",
            })
            .toBeGreaterThanOrEqual(kBytesBeforeUnplugging);
        expect(
            proxy!.pullCable(),
            "the download's connection should have been open when the cable was pulled",
        ).toBeGreaterThan(0);
    });

    await step(
        "Bloom says that it could not download the update, and keeps running",
        async () => {
            await expect(
                unableToDownload,
                "Bloom should say that it could not download the update",
            ).toBeVisible({ timeout: slowed(180000) });
            expect(
                readVelopackLogOf(pid),
                "the download should not have finished",
            ).not.toMatch(/download complete/i);
            // Velopack may delete packages that were there before (it removed one that an earlier
            // test file left), but a failed download should add none.
            expect(
                installedPackages().filter(
                    (name) => !packagesBefore.includes(name),
                ),
                "a failed download should leave no new package on disk",
            ).toEqual([]);
            expect(
                isRunning(pid),
                "Bloom should still be running after the failed download",
            ).toBe(true);
            expect(
                bloomApp.takeNonFatalProblems(),
                "the failed download should report no other problem",
            ).toEqual([]);
            // The error toast lasts 10 seconds. Waiting for it to go means that any message seen
            // later comes from the next check.
            await expect(
                unableToDownload,
                "the could-not-download message should go away",
            ).toBeHidden({ timeout: slowed(30000) });
        },
    );

    await step("Plug the cable in again", () => proxy!.plugIn());

    await step(
        "Check again in the same session: Bloom says to restart to try again",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                restartToTryAgain,
                "Bloom should say that a restart lets it check for updates again",
            ).toBeVisible({ timeout: slowed(60000) });
            expect(
                isRunning(pid),
                "Bloom should still be running after the second check",
            ).toBe(true);
        },
    );

    const onlinePage = (await step(
        "Restart Bloom, online without the proxy",
        () => bloomApp.restart(undefined, { proxy: "" }),
    ))!;

    const downloaded = await step(
        "Check for a new version: Bloom downloads the update and says it is ready",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(onlinePage);
            return waitForUpdateReady(onlinePage, slowed(180000));
        },
    );
    expect(downloaded).not.toBe(oldVersion);
    // The feed is read after Bloom read it, so that an alpha published meanwhile is in it.
    expect(await readAlphaFeed()).toContain(
        `BloomAlpha-${downloaded}-full.nupkg`,
    );
    expect(
        installedPackages(),
        "the new version's full package should be on disk once the download worked",
    ).toContain(`BloomAlpha-${downloaded}-full.nupkg`);

    await step(
        "Click Restart Bloom to Update: the new version starts",
        async () => {
            expect(await restartToUpdate(bloomApp)).toBe(downloaded);
        },
    );

    await step("The new version opens the collection", async () => {
        const updatedPage = await bloomApp.restart();
        expect(await getBloomVersion(updatedPage)).toBe(downloaded);
    });
});
