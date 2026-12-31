// Manual Test Case 19, "Keep Registration After Update": a person who registered in the previous
// alpha is still registered once it has updated itself to the newest.
//
// This is the real thing: an installed Bloom, the update feed on bloomlibrary.org, and Velopack's
// installer. .github/workflows/installed-bloom.yml runs it, with Windows' culture set to es-MX as
// the case asks (README.md, "Testing an installed Bloom"). update-keeps-registration.spec.ts tests
// the same in the Bloom that the suite builds, against a fake update server whose installer does
// nothing; this file adds what only a real update does: a newer version, installed by Velopack,
// reads the registration that the older version wrote.
//
// The fixture starts each Bloom with its own user-settings folder (helpers/registration.ts), which
// holds Registration.json. The Bloom that Velopack starts after the update gets no arguments, so it
// is stopped (restartToUpdate), and the new version is started again on the fixture's folder, as a
// person's Bloom would start on their own.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    installPublishedAlpha,
    kInstallTimeoutMs,
    restartToUpdate,
    windowsCulture,
} from "../helpers/installedBloom";
import {
    getRegistration,
    registrationFileOf,
    setRegistration,
    type IRegistration,
} from "../helpers/registration";
import { waitForUpdateReady } from "../helpers/updates";
import {
    chooseCheckForNewVersionFromHelpMenu,
    chooseRegistrationFromHelpMenu,
    getBloomVersion,
} from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "update-registration-installed",
        languages: ["en"],
    },
});

test.beforeAll(async () => {
    test.setTimeout(kInstallTimeoutMs);
    expect(
        await windowsCulture(),
        "installed-bloom.yml should have set Windows' culture to es-MX, as the case asks",
    ).toBe("es-MX");
    await installPublishedAlpha(1);
});

// Made up for this test, so finding it shows that this test registered it. The accented letters
// check that the file keeps text that is not plain ASCII.
const kRegistrant: IRegistration = {
    firstName: "Iñés",
    surname: "Actualizada",
    email: "ines.actualizada@example.com",
    organization: "Bloom E2E Update",
    usingFor: "Checking that a real update keeps the registration",
};

/** The values in the registration file `file`, or none when there is no such file. */
function savedValues(file: string): string[] {
    if (!fs.existsSync(file)) return [];
    const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
    return Object.values(JSON.parse(text || "{}")).map(String);
}

test("a person registered in the previous alpha is still registered after it updates to the newest [Test Case ID 19]", async ({
    bloomApp,
    step,
}) => {
    // A real download and install, and Bloom starts three times.
    test.setTimeout(slowed(600000));
    const registrationFile = registrationFileOf(bloomApp.userSettingsDir);
    const registrationBefore = await getRegistration(bloomApp.page);
    const oldVersion = await getBloomVersion(bloomApp.page);

    await step("Register in the previous alpha", async () => {
        await setRegistration(bloomApp.page, kRegistrant);
        await expect
            .poll(() => savedValues(registrationFile), {
                message: `Bloom ${oldVersion} should have saved the registration in ${registrationFile}`,
            })
            .toContain(kRegistrant.email);
    });

    // Automatic updates are on, as they are by default, so Bloom downloads the update as soon
    // as it finds it (see the Case 16 test).
    const newVersion = await step(
        "Check for a new version: Bloom finds one and downloads it",
        async () => {
            await chooseCheckForNewVersionFromHelpMenu(bloomApp.page);
            return waitForUpdateReady(bloomApp.page, slowed(180000));
        },
    );
    expect(newVersion).not.toBe(oldVersion);

    await step(
        "Click Restart Bloom to Update: the new version starts",
        async () => {
            expect(await restartToUpdate(bloomApp)).toBe(newVersion);
        },
    );

    await step(
        "While no Bloom runs, the registration file still holds the person",
        () => {
            const saved = savedValues(registrationFile);
            for (const value of Object.values(kRegistrant))
                expect(
                    saved,
                    `${registrationFile} should still hold "${value}" after the update`,
                ).toContain(value);
        },
    );

    const page = (await step(
        "Start the new version on the same user settings",
        () => bloomApp.restart(),
    ))!;
    expect(
        await getBloomVersion(page),
        "the Bloom that starts after the update should be the new version",
    ).toBe(newVersion);

    await step(
        "Verify the registration is not lost: Help > Registration shows the person",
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
