// Bloom's own part of manual Test Case 19, "Keep Registration After Update": a person who has
// registered is still registered after Bloom updates itself.
//
// Bloom keeps the registration in Registration.json, in a folder that no one version of Bloom
// owns: %LOCALAPPDATA%\SIL\Bloom, which every version shares, or, for a Bloom that the suite
// launches, the folder that --user-settings-folder names (helpers/registration.ts). So the Bloom
// that an update installs reads what the old one wrote. This test registers someone, lets Bloom
// download an update from the fake update server and quit to install it, as in Test Case 17, and
// then starts Bloom again, as Velopack does once it has installed the update. It checks that the
// registration file still holds the person while no Bloom runs, and that the new Bloom's
// Registration dialog shows them.
//
// The fake update server is the one that helpers/updates.ts describes. Its installer does nothing,
// so the Bloom that starts again is the same build: the test checks that quitting to update loses
// nothing and that the next Bloom reads the registration back, not that a newer version looks for
// the file in the same place. The case's other steps stay manual: setting the operating system's
// culture to es-MX, and what Velopack does once Bloom has quit (installing the new version and
// starting it).

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import {
    readRegistrationFile,
    restoreRegistrationFile,
} from "../fixtures/registrationFile";
import { slowed } from "../fixtures/slowMode";
import {
    getRegistration,
    registrationFileOf,
    setRegistration,
    type IRegistration,
} from "../helpers/registration";
import {
    fakeUpdateServer,
    isRunning,
    setAutomaticUpdates,
    updateToastStrings,
} from "../helpers/updates";
import {
    chooseCheckForNewVersionFromHelpMenu,
    chooseRegistrationFromHelpMenu,
} from "../helpers/workspace";

test.use({
    collectionSpec: { name: "update-keeps-registration", languages: ["en"] },
});

// Made up for this test, so finding it shows that this test registered it. The accented letters
// check that the file keeps text that is not plain ASCII.
const kRegistrant: IRegistration = {
    firstName: "Iñés",
    surname: "Actualizada",
    email: "ines.actualizada@example.com",
    organization: "Bloom E2E Update",
    usingFor: "Checking that an update keeps the registration",
};

/**
 * The text of the registration file `file`, without the byte-order mark that Bloom writes at its
 * start, or "" when there is none.
 */
function fileText(file: string): string {
    return fs.existsSync(file)
        ? fs.readFileSync(file, "utf8").replace(/^﻿/, "")
        : "";
}

test("an update keeps the person's registration [Test Case ID 19]", async ({
    bloomApp,
    step,
}) => {
    // Bloom starts four times.
    test.setTimeout(slowed(360000));
    const registrationFile = registrationFileOf(bloomApp.userSettingsDir);
    const registrationBefore = readRegistrationFile(registrationFile);

    try {
        const cleanPage = (await step(
            "Start Bloom with the real update server and no update toasts",
            () => bloomApp.restart(undefined, { environment: {} }),
        ))!;
        // With automatic updates on, Check For New Version downloads the update at once and offers
        // Restart Bloom to Update. The user settings folder outlives a test, so the test before
        // this one may have left them off.
        await step("Turn on Automatically Update Bloom", () =>
            setAutomaticUpdates(cleanPage, bloomApp.userSettingsDir, true),
        );
        await step("Register", async () => {
            await setRegistration(cleanPage, kRegistrant);
            await expect
                .poll(() => fileText(registrationFile), {
                    message: `Bloom should have saved the registration in ${registrationFile}`,
                })
                .toContain(kRegistrant.email);
        });

        const page = (await step(
            "Start Bloom with an update server that offers a newer Bloom",
            () =>
                bloomApp.restart(undefined, {
                    environment: fakeUpdateServer("updateAvailable"),
                }),
        ))!;
        expect(
            await getRegistration(page),
            "test setup: the Bloom that finds the update should hold the registration",
        ).toEqual(kRegistrant);

        await step(
            "Update Bloom: check for a new version, then click Restart Bloom to Update",
            async () => {
                const strings = await updateToastStrings(page);
                await chooseCheckForNewVersionFromHelpMenu(page);
                const restartButton = page.getByRole("button", {
                    name: strings.restart,
                    exact: true,
                });
                await expect(
                    restartButton,
                    "Bloom should offer to restart to install the update it downloaded",
                ).toBeVisible({ timeout: slowed(30000) });
                const pid = bloomApp.bloomPid;
                expect(
                    isRunning(pid),
                    "test setup: Bloom should be running",
                ).toBe(true);
                await restartButton.click();
                await expect
                    .poll(() => isRunning(pid), {
                        timeout: slowed(60000),
                        message: "Bloom should have quit to install the update",
                    })
                    .toBe(false);
            },
        );

        await step(
            "While no Bloom runs, the registration file still holds the person",
            () => {
                // Compare the parsed values, since JSON may escape the accented letters.
                const saved = Object.values(
                    JSON.parse(fileText(registrationFile) || "{}"),
                );
                for (const value of Object.values(kRegistrant))
                    expect(
                        saved,
                        `${registrationFile} should still hold "${value}" after Bloom quit to update`,
                    ).toContain(value);
            },
        );

        const updatedPage = (await step(
            "Start Bloom again, as Velopack does once it has installed the update",
            () => bloomApp.restart(undefined, { environment: {} }),
        ))!;

        await step(
            "Verify the registration is not lost: Help > Registration shows the person",
            async () => {
                expect(
                    await getRegistration(updatedPage),
                    "the Bloom that starts after the update should hold the registration",
                ).toEqual(kRegistrant);
                await chooseRegistrationFromHelpMenu(updatedPage);
                // By role, because a multiline field also holds a hidden textarea that MUI sizes
                // the visible one with.
                for (const [field, value] of Object.entries(kRegistrant))
                    await expect(
                        updatedPage.getByTestId(field).getByRole("textbox"),
                        `the Registration dialog's ${field} should show what the person registered`,
                    ).toHaveValue(value);
                // The dialog closes only through Register, which saves the same registration.
                await updatedPage.getByTestId("registerButton").click();
                await expect(
                    updatedPage.getByTestId("registerButton"),
                    "Register should close the Registration dialog",
                ).toBeHidden();
            },
        );
    } finally {
        // Put back the registration that the worker's Bloom had while no Bloom runs, since a Bloom
        // may write the registration it holds as it quits, and leave a running Bloom, without the
        // fake server, that read it back, for the fixture's teardown and any test after this one.
        await bloomApp.restart(
            () => restoreRegistrationFile(registrationFile, registrationBefore),
            { environment: {} },
        );
    }
});
