// Bloom's own part of manual Test Case ID 22, "Automatic Update Shortcut Default": the suggestion
// that Bloom makes about updates after it is installed defaults to downloading them
// automatically. The "Software Updates" dialog (AutoUpdateSoftwareDialog.tsx) picks the choice
// that the AutoUpdate user setting holds, and Bloom acts on that setting when it finds a newer
// version (ApplicationUpdateSupport). This test starts Bloom as a newly installed Bloom starts,
// with neither AutoUpdate nor AutoUpdateDialogShown saved, and checks that the setting that the
// dialog reads is on and that Bloom then downloads an update without asking.
//
// Bloom does not show the dialog itself under --e2e (WorkspaceView.ShowAutoUpdateDialogIfNeeded),
// so the unit test AutoUpdateSoftwareDialog.spec.tsx checks that the dialog suggests automatic
// downloads when the setting is on. The case's other steps stay manual: setting the operating
// system's culture to es-MX, checking the shortcut icons that the installer makes, and seeing the
// dialog come up on the first start after a real install.
//
// The update server is the fake that BLOOM_E2E_FAKE_UPDATES chooses (FakeUpdateSource in
// src/BloomExe/UpdateSource.cs), which offers version 99.9.9 and "downloads" it at once, and
// BLOOM_E2E_UPDATES_AS_RELEASE lets the update code run in a developer build (helpers/updates.ts).

import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import { fakeUpdateServer, updateToastStrings } from "../helpers/updates";
import { removeSavedUserSetting } from "../helpers/userSettings";
import { chooseCheckForNewVersionFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-default", languages: ["en"] },
});

test("a newly installed Bloom suggests automatic updates and downloads an update without asking [Test Case ID 22]", async ({
    bloomApp,
    step,
}) => {
    const page = (await step(
        "Start Bloom as newly installed, with an update server that offers a newer Bloom",
        () =>
            bloomApp.restart(
                () => {
                    // The user settings folder outlives a test, so the test before this one may
                    // have saved either setting.
                    removeSavedUserSetting(
                        bloomApp.userSettingsDir,
                        "AutoUpdate",
                    );
                    removeSavedUserSetting(
                        bloomApp.userSettingsDir,
                        "AutoUpdateDialogShown",
                    );
                },
                { environment: fakeUpdateServer("updateAvailable") },
            ),
    ))!;

    await step(
        "The Software Updates suggestion would default to automatic download",
        async () => {
            // What AutoUpdateSoftwareDialog asks for to choose its suggestion.
            const autoUpdate = await apiGetJson<{ settingValue: unknown }>(
                page,
                "app/userSetting?settingName=AutoUpdate",
            );
            expect(
                autoUpdate.settingValue,
                "a Bloom with no saved AutoUpdate should have automatic updates on",
            ).toBe(true);
            const dialogShown = await apiGetJson<{ settingValue: unknown }>(
                page,
                "app/userSetting?settingName=AutoUpdateDialogShown",
            );
            expect(
                dialogShown.settingValue,
                "a newly installed Bloom should not yet have shown the Software Updates dialog",
            ).toBe(0);
        },
    );

    const strings = await updateToastStrings(page);
    await step(
        "Check for a new version: Bloom downloads it without asking",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(page);
            await expect(
                page.getByText(strings.ready, { exact: true }),
                "Bloom should say the update is ready",
            ).toBeVisible({ timeout: slowed(30000) });
            // An offer would still be on screen: it lasts 10 seconds, and the fake download
            // finishes at once.
            await expect(
                page.getByText(strings.available, { exact: true }),
                "Bloom should not have asked before downloading",
            ).toHaveCount(0);
        },
    );
});
