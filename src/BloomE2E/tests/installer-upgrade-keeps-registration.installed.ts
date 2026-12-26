// Manual Test Case 47, "Registration Saved After Reinstall": on a machine with no Bloom, a person
// installs an earlier Bloom and registers in it, then upgrades by running the installer of a newer
// Bloom over it, and is still registered.
//
// This is the real thing: published alphas' installers, run silently as
// build/ci/install-published-alpha.ps1 runs them, on the Windows runner of
// .github/workflows/installed-bloom.yml (README.md, "Testing an installed Bloom"). The upgrade is the
// newest installer run over the earlier install, as a person who downloads it does, not the update
// that Bloom makes itself (update-keeps-registration.installed.ts, Test Case 19). The installer finds
// Bloom already installed and replaces it, which runs the earlier version's uninstall steps first.
//
// The fixture starts each Bloom with its own user-settings folder (helpers/registration.ts), which
// holds Registration.json. That folder is not where a person's Bloom keeps it
// (%LocalAppData%\SIL\Bloom), so what the test shows is that the installer leaves the file alone and
// that the newer version reads what the earlier one wrote.
//
// The case's step of removing the 5.x settings folders of older Blooms is not done: a runner has had
// no Bloom 5, and the fixture's Blooms keep no settings there.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installedBloomVersion,
    installPublishedAlpha,
    kInstallTimeoutMs,
    uninstallBloomAlpha,
} from "../helpers/installedBloom";
import {
    getRegistration,
    registrationFileOf,
    setRegistration,
    type IRegistration,
} from "../helpers/registration";
import {
    chooseRegistrationFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "installer-upgrade-registration",
        languages: ["en"],
    },
});

// The bloomApp fixture starts the installed Bloom before the test's body runs, so the earlier
// version is installed here, on a machine from which any Bloom that an earlier test file left has
// been uninstalled, as the case asks.
test.beforeAll(async () => {
    // Velopack's uninstaller, then the download and install.
    test.setTimeout(kInstallTimeoutMs + slowed(360000));
    await uninstallBloomAlpha();
    await installPublishedAlpha(1);
});

// Made up for this test, so finding it shows that this test registered it. The accented letters
// check that the file keeps text that is not plain ASCII.
const kRegistrant: IRegistration = {
    firstName: "Renée",
    surname: "Reinstalación",
    email: "renee.reinstalacion@example.com",
    organization: "Bloom E2E Reinstall",
    usingFor: "Checking that installing a newer Bloom keeps the registration",
};

/** The values in the registration file `file`, or none when there is no such file. */
function savedValues(file: string): string[] {
    if (!fs.existsSync(file)) return [];
    const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
    return Object.values(JSON.parse(text || "{}")).map(String);
}

test("a person registered in an earlier Bloom is still registered after installing a newer one over it [Test Case ID 47]", async ({
    bloomApp,
    step,
}) => {
    // A real download and install, and Bloom starts twice.
    test.setTimeout(kInstallTimeoutMs + slowed(300000));
    const registrationFile = registrationFileOf(bloomApp.userSettingsDir);
    const registrationBefore = await getRegistration(bloomApp.page);
    const oldVersion = await getBloomVersion(bloomApp.page);

    await step("Register in the earlier Bloom", async () => {
        await setRegistration(bloomApp.page, kRegistrant);
        await expect
            .poll(() => savedValues(registrationFile), {
                message: `Bloom ${oldVersion} should have saved the registration in ${registrationFile}`,
            })
            .toContain(kRegistrant.email);
    });

    let newVersion = "";
    const page = (await step(
        "Quit Bloom, run the newest installer over it, and start the newer Bloom",
        () =>
            bloomApp.restart(async () => {
                await installPublishedAlpha(0);
                newVersion = await installedBloomVersion();
                expect(
                    newVersion,
                    `the newest installer should have replaced Bloom ${oldVersion}`,
                ).not.toBe(oldVersion);
                const saved = savedValues(registrationFile);
                for (const value of Object.values(kRegistrant))
                    expect(
                        saved,
                        `${registrationFile} should still hold "${value}" after the installer ran`,
                    ).toContain(value);
            }),
    ))!;
    expect(
        await getBloomVersion(page),
        "the Bloom that starts after the upgrade should be the newer version",
    ).toBe(newVersion);

    await step(
        "Verify the registration info has been saved: Help > Registration shows the person",
        async () => {
            expect(
                await getRegistration(page),
                `Bloom ${newVersion} should hold the registration made in ${oldVersion}`,
            ).toEqual(kRegistrant);
            await chooseRegistrationFromHelpMenu(page);
            // By role, because a multiline field also holds a hidden textarea that MUI sizes
            // the visible one with.
            for (const [field, value] of Object.entries(kRegistrant))
                await expect(
                    page.getByTestId(field).getByRole("textbox"),
                    `the Registration dialog's ${field} should show what the person registered`,
                ).toHaveValue(value);
            // The dialog closes only through Register, which saves the same registration.
            await page.getByTestId("registerButton").click();
            await expect(
                page.getByTestId("registerButton"),
                "Register should close the Registration dialog",
            ).toBeHidden();
        },
    );

    // The user-settings folder lasts for the worker's Bloom, so put back the registration that it
    // had, for the test files after this one. Bloom writes the registration that it holds, so it
    // goes back through Bloom. A failed test needs none of this: Playwright then starts a new
    // worker, whose Bloom gets a new user-settings folder.
    await setRegistration(page, registrationBefore);
});
