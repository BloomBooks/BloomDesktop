// A Bloom that the suite launches keeps its registration (Registration.json) in its own
// user-settings folder, beside its user.config, so a test that registers never replaces the
// registration of whoever runs the suite (BL-17201). The unit tests of Registration check where the
// file goes for a named folder; this test checks that a Bloom launched by the fixture really names
// one before it loads its registration.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    registrationFileOf,
    withRegistration,
    type IRegistration,
} from "../helpers/registration";

test.use({
    collectionSpec: { name: "registration-user-settings", languages: ["en"] },
});

// An address that nobody registers with, so finding it in a file shows that this test wrote it.
const kRegistrant: IRegistration = {
    firstName: "Isolda",
    surname: "Keepsown",
    email: "isolda.keepsown@example.com",
    organization: "Bloom E2E",
    usingFor: "Testing",
};

// The registration of whoever runs the suite (ProjectContext.MachineAppDataPath).
const kUsersOwnRegistrationFile = registrationFileOf(
    Path.join(process.env.LOCALAPPDATA ?? "", "SIL", "Bloom"),
);

function fileText(path: string): string {
    return fs.existsSync(path) ? fs.readFileSync(path, "utf8") : "";
}

test("A test Bloom saves its registration in its own user-settings folder", async ({
    page,
    bloomApp,
    step,
}) => {
    const ownFile = registrationFileOf(bloomApp.userSettingsDir);

    await withRegistration(page, kRegistrant, async () => {
        await step(
            "Check that the registration went to the test Bloom's user-settings folder",
            () =>
                expect
                    .poll(() => fileText(ownFile), {
                        message: `${ownFile} never held the registration that the test saved`,
                    })
                    .toContain(kRegistrant.email),
        );
        await step(
            "Check that the registration of whoever runs the suite did not get it",
            () =>
                // Other Blooms on this machine may write that file meanwhile, so the check is only
                // that this test's made-up address is not in it.
                expect(
                    fileText(kUsersOwnRegistrationFile),
                    `${kUsersOwnRegistrationFile} got the test's registration`,
                ).not.toContain(kRegistrant.email),
        );
    });
});
