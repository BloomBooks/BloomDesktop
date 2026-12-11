// Bloom's own part of manual Test Case 47, "Registration Saved After Reinstall": a person who
// registered in an earlier version of Bloom is still registered after they upgrade, even when the
// folders that hold each version's settings were removed.
//
// Every version of Bloom keeps its user settings (user.config) in a folder of its own,
// %LOCALAPPDATA%\SIL\Bloom\<version>, so a newer version starts with no user.config and takes the
// branch of Program.Main for the first run of a new version (Settings.Default.NeedUpgrade). The
// registration is not in user.config: it is in Registration.json, in a folder that no one version
// owns (%LOCALAPPDATA%\SIL\Bloom, or, for a Bloom that the suite launches, the folder that
// --user-settings-folder names; see helpers/registration.ts). This test registers someone, then
// takes user.config away while no Bloom runs, as removing the per-version folders and installing
// another version does, and starts Bloom again. It checks that this Bloom really started as a new
// version (it wrote a fresh user.config with NeedUpgrade turned off) and that it holds the
// registration, which its Registration dialog shows.
//
// A Bloom that the suite launches never brings in settings from a previous version's folder
// (BloomSettingsProvider.MayBringInOlderSettings), so the Bloom that starts again is the same
// build with empty settings: the test checks that the registration does not depend on any
// version's user.config, not that a newer build looks for Registration.json in the same place.
// Test Case 19 (update-keeps-registration.spec.ts) checks that updating through Bloom's own update
// keeps the registration. The case's other steps stay manual: uninstalling Bloom, installing an
// earlier version and upgrading it with the installer.

import * as fs from "node:fs";
import * as Path from "node:path";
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
import { readSavedUserSetting } from "../helpers/userSettings";
import { chooseRegistrationFromHelpMenu } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "new-version-keeps-registration",
        languages: ["en"],
    },
});

// Made up for this test, so finding it shows that this test registered it.
const kRegistrant: IRegistration = {
    firstName: "Renata",
    surname: "Reinstalada",
    email: "renata.reinstalada@example.com",
    organization: "Bloom E2E Reinstall",
    usingFor: "Checking that a new version keeps the registration",
};

/** The bytes of `file`, or undefined when there is none. */
function readFileIfAny(file: string): Buffer | undefined {
    return fs.existsSync(file) ? fs.readFileSync(file) : undefined;
}

test("a new version of Bloom keeps the person's registration [Test Case ID 47]", async ({
    bloomApp,
    step,
}) => {
    // Bloom starts three times.
    test.setTimeout(slowed(240000));
    const registrationFile = registrationFileOf(bloomApp.userSettingsDir);
    const userConfigFile = Path.join(bloomApp.userSettingsDir, "user.config");
    const registrationBefore = readRegistrationFile(registrationFile);
    let userConfigBefore: Buffer | undefined;

    try {
        const page = (await step("Start Bloom", () =>
            bloomApp.restart(undefined, { environment: {} }),
        ))!;
        await step("Register in the earlier version", async () => {
            await setRegistration(page, kRegistrant);
            await expect
                .poll(() => readFileIfAny(registrationFile)?.toString("utf8"), {
                    message: `Bloom should have saved the registration in ${registrationFile}`,
                })
                .toContain(kRegistrant.email);
        });

        const newPage = (await step(
            "Remove the earlier version's settings folder and start Bloom as a new version",
            () =>
                bloomApp.restart(() => {
                    userConfigBefore = readFileIfAny(userConfigFile);
                    expect(
                        userConfigBefore,
                        `test setup: the earlier Bloom should have saved ${userConfigFile}`,
                    ).toBeDefined();
                    fs.rmSync(userConfigFile);
                }),
        ))!;

        await step(
            "Check that Bloom started as the first run of a new version",
            () =>
                // Program.Main turns NeedUpgrade off and saves user.config only on the first run
                // of a version, when it found no user.config of its own.
                expect
                    .poll(
                        () =>
                            readSavedUserSetting(
                                bloomApp.userSettingsDir,
                                "NeedUpgrade",
                            ),
                        {
                            message: `Bloom should have saved a new ${userConfigFile} with NeedUpgrade off`,
                        },
                    )
                    .toBe("False"),
        );

        await step(
            "Verify the registration info has been saved: Help > Registration shows the person",
            async () => {
                expect(
                    await getRegistration(newPage),
                    "the new version of Bloom should hold the registration",
                ).toEqual(kRegistrant);
                await chooseRegistrationFromHelpMenu(newPage);
                // By role, because a multiline field also holds a hidden textarea that MUI sizes
                // the visible one with.
                for (const [field, value] of Object.entries(kRegistrant))
                    await expect(
                        newPage.getByTestId(field).getByRole("textbox"),
                        `the Registration dialog's ${field} should show what the person registered`,
                    ).toHaveValue(value);
                // The dialog closes only through Register, which saves the same registration.
                await newPage.getByTestId("registerButton").click();
                await expect(
                    newPage.getByTestId("registerButton"),
                    "Register should close the Registration dialog",
                ).toBeHidden();
            },
        );
    } finally {
        // Put back the registration and the user settings that the worker's Bloom had while no
        // Bloom runs, and leave a running Bloom that read them back, for the fixture's teardown and
        // any test after this one.
        await bloomApp.restart(
            () => {
                restoreRegistrationFile(registrationFile, registrationBefore);
                if (userConfigBefore !== undefined)
                    fs.writeFileSync(userConfigFile, userConfigBefore);
            },
            { environment: {} },
        );
    }
});
