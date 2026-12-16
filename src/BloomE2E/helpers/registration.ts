// The user's registration with Bloom: the name, email address, organization and use that
// Help > Registration asks for.
//
// A Bloom that the launch fixture starts keeps its registration in Registration.json in its own
// user-settings folder (bloomApp.userSettingsDir, passed as --user-settings-folder), beside its
// user.config, so registering never touches the registration of whoever runs the suite. That folder
// lasts for the worker's Bloom, restarts included, so a test that needs a registration still uses
// withRegistration, which puts back what was there, in the running Bloom too, for the next test in
// the worker.

import * as Path from "node:path";
import { expect, type Page } from "@playwright/test";
import { apiGetJson, apiPost } from "./api";

/** The Registration.json that a Bloom keeping its user settings in `userSettingsDir` writes. */
export function registrationFileOf(userSettingsDir: string): string {
    return Path.join(userSettingsDir, "Registration.json");
}

/** What a person tells Bloom in its Registration dialog. */
export interface IRegistration {
    firstName: string;
    surname: string;
    email: string;
    organization: string;
    usingFor: string;
}

const kUserInfoEndpoint = "registration/userInfo";

/** The registration that Bloom holds now. A field nobody filled in is the empty string. */
export async function getRegistration(page: Page): Promise<IRegistration> {
    const info = await apiGetJson<Partial<IRegistration>>(
        page,
        kUserInfoEndpoint,
    );
    return {
        firstName: info.firstName ?? "",
        surname: info.surname ?? "",
        email: info.email ?? "",
        organization: info.organization ?? "",
        usingFor: info.usingFor ?? "",
    };
}

/**
 * Save `registration` as the Registration dialog's Register button does, without the dialog, and
 * return once Bloom reports it. This is the route for setup; it replaces the registration that
 * the next test in the worker starts from, so call it through withRegistration, or, in a test that
 * restarts Bloom meanwhile, put the registration file back yourself while no Bloom runs
 * (readRegistrationFile and restoreRegistrationFile in fixtures/registrationFile.ts).
 */
export async function setRegistration(
    page: Page,
    registration: IRegistration,
): Promise<void> {
    await apiPost(
        page,
        kUserInfoEndpoint,
        // hadEmailAlready keeps Bloom from counting this as a new person registering.
        JSON.stringify({ ...registration, hadEmailAlready: true }),
        "application/json",
    );
    await expect
        .poll(() => getRegistration(page), {
            message: "Bloom never reported the registration that was saved.",
        })
        .toEqual(registration);
}

/**
 * Run `body` in a Bloom registered as `registration`, and return what it returns. Whatever
 * registration Bloom held before is put back afterwards, whether or not `body` succeeded.
 */
export async function withRegistration<T>(
    page: Page,
    registration: IRegistration,
    body: () => Promise<T>,
): Promise<T> {
    const before = await getRegistration(page);
    try {
        // Inside the try, because Bloom may have saved the registration even when this fails.
        await setRegistration(page, registration);
        return await body();
    } finally {
        await setRegistration(page, before);
    }
}
