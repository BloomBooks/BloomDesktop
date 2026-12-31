// The "Please sign in to Bloom" invitation that a Team Collection shows to a user who is not signed
// in to BloomLibrary.org, and signing in and out from Bloom (Test Case ID 807, BL-16692).
//
// Bloom invites the user whenever it opens a Team Collection while nobody is signed in, once per
// run (AccountApi.SignInInvitationNeeded). Under --e2e it never invites, so each check runs in a
// Bloom restarted without --e2e (IRelaunchChanges.withoutE2e), on the Team Collection that the test
// made before the restart. Such a Bloom shows its dialogs in the foreground, so this runs only where
// Bloom may take it: on CI, or with BLOOM_E2E_DONT_DISTURB=0.
//
// Bloom's Sign in buttons hand BloomLibrary.org's login page to the system browser, which no test
// can drive (AUTOMATION-DEBT.md, "The Sign in button's trip through the system browser cannot be
// driven"). So the test checks the address that Bloom started, and signs in by posting a real
// dev.bloomlibrary.org login to external/login, as the website does when the browser's login
// succeeds (helpers/bloomLibraryAccount.ts).
//
// Not checked here, so still the tester's: signing in with Google (or another account) in the
// browser; whether the avatar matches the one the account has with Google or Gravatar; and whether
// the dialog's wording, buttons and link are readable and not clipped.

import * as fs from "node:fs";
import * as Path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import type { IBloomApp } from "../fixtures/bloomTest";
import { launchWithDontDisturb } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import { apiGetJson } from "../helpers/api";
import {
    libraryAccountEmail,
    signBloomIntoLibraryForReal,
    skipIfNoLibraryPassword,
} from "../helpers/bloomLibraryAccount";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { readBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { getAddressesStartedOutsideBloom } from "../helpers/externalLinks";
import { realClick } from "../helpers/realClick";
import { createTeamCollection } from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";

// A Team Collection needs a tier above Basic and the "team-collections" experimental feature.
test.use({
    collectionSpec: {
        name: "team-collection-sign-in",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

const kDocsAddress = "https://docs.bloomlibrary.org/team-collections";
const kWaitMs = slowed(60000);

/** The invitation dialog, found by its title. */
function invitation(page: Page): Locator {
    return page
        .getByRole("dialog")
        .filter({ hasText: "Please sign in to Bloom" });
}

/** The account control at the top right of the workspace: "Sign in", or the avatar's button. */
function accountButton(page: Page): Locator {
    return page.locator("#accountMenuButton");
}

/** Who Bloom says is signed in to BloomLibrary.org: the email, or "" when nobody is. */
async function signedInEmail(page: Page): Promise<string> {
    return (await apiGetJson<{ email: string }>(page, "account/status")).email;
}

/** Whether Bloom says, now, that it owes the user the invitation. Asking does not use it up. */
async function invitationNeeded(page: Page): Promise<boolean> {
    return (
        await apiGetJson<{ needed: boolean }>(
            page,
            "account/signInInvitationNeeded",
        )
    ).needed;
}

/** Wait until Bloom has started an address outside itself that `matches`, and return it. */
async function waitForAddressStarted(
    bloomApp: IBloomApp,
    matches: (address: string) => boolean,
    what: string,
): Promise<string> {
    let found: string | undefined;
    await expect
        .poll(
            () => {
                found = getAddressesStartedOutsideBloom(bloomApp).find(matches);
                return found !== undefined;
            },
            {
                timeout: kWaitMs,
                message: `Bloom never started ${what}. Started: ${getAddressesStartedOutsideBloom(bloomApp).join(", ")}`,
            },
        )
        .toBe(true);
    return found!;
}

/**
 * Wait until the Collections tab of a Bloom started without --e2e shows the tile of book `bookId`.
 * Such a Bloom has no e2e/isCollectionReady to ask; the tile is drawn once the collection is open,
 * and the invitation's question is asked as the tab mounts.
 */
async function waitForBookTile(page: Page, bookId: string): Promise<Locator> {
    const tile = page.locator(
        `.book-button[data-book-id="${bookId}"] .bookButton`,
    );
    await expect(
        tile,
        "the Collections tab never showed the book's tile",
    ).toBeVisible({ timeout: kWaitMs });
    return tile;
}

/**
 * Make the collection a Team Collection with a book in it, unless an earlier test of this worker
 * already did, and return the book's id. Runs in a Bloom with --e2e.
 */
async function ensureTeamCollectionWithBook(
    bloomApp: IBloomApp,
): Promise<string> {
    const linkFile = Path.join(
        bloomApp.collectionDir,
        "TeamCollectionLink.txt",
    );
    if (!fs.existsSync(linkFile)) {
        await makeBookFromTemplate(bloomApp.page, "Basic Book");
        await switchTab(bloomApp.page, "collection");
        // Beside the collection, in the fixture's temp folder, which the fixture deletes when
        // the worker ends.
        const sharedFolder = Path.join(
            Path.dirname(bloomApp.collectionDir),
            "team-collection-shared",
        );
        fs.mkdirSync(sharedFolder, { recursive: true });
        await createTeamCollection(bloomApp, sharedFolder);
        expect(fs.existsSync(linkFile)).toBe(true);
    }
    // The collection's one book: its folder is the only one with a meta.json.
    const bookFolders = fs
        .readdirSync(bloomApp.collectionDir, { withFileTypes: true })
        .filter(
            (entry) =>
                entry.isDirectory() &&
                fs.existsSync(
                    Path.join(bloomApp.collectionDir, entry.name, "meta.json"),
                ),
        )
        .map((entry) => Path.join(bloomApp.collectionDir, entry.name));
    expect(bookFolders, "the collection should have one book").toHaveLength(1);
    return readBookId(bookFolders[0]);
}

test.describe("A Team Collection invites a user who is not signed in to sign in to BloomLibrary.org [Test Case ID 807]", () => {
    test.describe.configure({ mode: "serial" });
    test.skip(
        launchWithDontDisturb(),
        "Bloom runs without --e2e, so its dialogs take the foreground: this runs only where Bloom " +
            "may take it, on CI or with BLOOM_E2E_DONT_DISTURB=0.",
    );

    test("the invitation shows in a Team Collection and not in another, comes back on each start until the user signs in, and its link and buttons work", async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(900000));
        let page = bloomApp.page;
        expect(
            await signedInEmail(page),
            "the test starts with nobody signed in",
        ).toBe("");

        expect(
            fs.existsSync(
                Path.join(bloomApp.collectionDir, "TeamCollectionLink.txt"),
            ),
            "the test starts in a collection that is not a Team Collection",
        ).toBe(false);

        try {
            await step(
                "In a collection that is not a Team Collection, Bloom does not invite",
                async () => {
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: true,
                    });
                    await expect(accountButton(page)).toHaveText(/Sign in/, {
                        timeout: kWaitMs,
                    });
                    expect(await invitationNeeded(page)).toBe(false);
                    await expect(invitation(page)).toHaveCount(0);
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: false,
                    });
                },
            );

            let bookId = "";
            await step(
                "Make the collection a Team Collection with a book",
                async () => {
                    bookId = await ensureTeamCollectionWithBook(bloomApp);
                    page = bloomApp.page;
                },
            );

            await step(
                "Bloom opens the Team Collection with nobody signed in, and invites the user",
                async () => {
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: true,
                    });
                    await waitForBookTile(page, bookId);
                    const dialog = invitation(page);
                    await expect(dialog).toBeVisible({ timeout: kWaitMs });
                    await expect(
                        dialog.getByRole("button", {
                            name: "Sign in to BloomLibrary.org",
                        }),
                    ).toBeVisible();
                    await expect(
                        dialog.getByRole("button", {
                            name: "I'm not able to yet",
                        }),
                    ).toBeVisible();
                    await expect(
                        dialog.getByText("Learn about Bloom Collaboration"),
                    ).toBeVisible();
                    // Showing it used up this run's invitation.
                    await expect
                        .poll(() => invitationNeeded(page), {
                            timeout: kWaitMs,
                        })
                        .toBe(false);
                },
            );

            await step(
                "Learn about Bloom Collaboration opens the documentation in the browser, and the dialog stays",
                async () => {
                    const dialog = invitation(page);
                    await realClick(
                        dialog.getByText("Learn about Bloom Collaboration"),
                    );
                    await waitForAddressStarted(
                        bloomApp,
                        (address) => address === kDocsAddress,
                        `the documentation page ${kDocsAddress}`,
                    );
                    await expect(dialog).toBeVisible();
                },
            );

            await step(
                "I'm not able to yet closes the dialog and leaves a usable Collections tab",
                async () => {
                    await realClick(
                        invitation(page).getByRole("button", {
                            name: "I'm not able to yet",
                        }),
                    );
                    await expect(invitation(page)).toHaveCount(0, {
                        timeout: kWaitMs,
                    });
                    // A Bloom started without --e2e selects no book, so a click on the tile shows
                    // that nothing covers the tab any more.
                    const tile = await waitForBookTile(page, bookId);
                    await realClick(tile);
                    await expect(tile).toHaveClass(/\bselected\b/, {
                        timeout: kWaitMs,
                    });
                },
            );

            await step(
                "Bloom started again invites the user again",
                async () => {
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: true,
                    });
                    await waitForBookTile(page, bookId);
                    await expect(invitation(page)).toBeVisible({
                        timeout: kWaitMs,
                    });
                },
            );

            await step(
                "Sign in to BloomLibrary.org sends the browser to the login page, and the dialog stays until the login comes back",
                async () => {
                    const before =
                        getAddressesStartedOutsideBloom(bloomApp).length;
                    await realClick(
                        invitation(page).getByRole("button", {
                            name: "Sign in to BloomLibrary.org",
                        }),
                    );
                    const address = await waitForAddressStarted(
                        bloomApp,
                        (started) =>
                            getAddressesStartedOutsideBloom(bloomApp).indexOf(
                                started,
                            ) >= before &&
                            /bloomlibrary\.org\/login-for-editor\?port=\d+$/.test(
                                started,
                            ),
                        "BloomLibrary.org's login page",
                    );
                    expect(
                        new URL(address).searchParams.get("port"),
                        "the login page must report back to this Bloom's server",
                    ).toBe(String(bloomApp.httpPort));
                    await expect(invitation(page)).toBeVisible();
                    await realClick(
                        invitation(page).getByRole("button", {
                            name: "I'm not able to yet",
                        }),
                    );
                    await expect(invitation(page)).toHaveCount(0, {
                        timeout: kWaitMs,
                    });
                },
            );
        } finally {
            await bloomApp.restart(undefined, { withoutE2e: false });
        }
    });

    test("signing in closes the invitation, a signed-in user is not invited on the next start, and Sign out signs the user out", async ({
        bloomApp,
        step,
    }) => {
        skipIfNoLibraryPassword();
        test.setTimeout(slowed(900000));
        let page = bloomApp.page;
        const email = libraryAccountEmail("tester");
        expect(
            await signedInEmail(page),
            "the test starts with nobody signed in",
        ).toBe("");
        const bookId = await ensureTeamCollectionWithBook(bloomApp);

        try {
            await step(
                "The browser's login reaches Bloom: the dialog closes on its own and the avatar shows",
                async () => {
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: true,
                    });
                    await waitForBookTile(page, bookId);
                    await expect(invitation(page)).toBeVisible({
                        timeout: kWaitMs,
                    });
                    await signBloomIntoLibraryForReal(page);
                    await expect(invitation(page)).toHaveCount(0, {
                        timeout: kWaitMs,
                    });
                    // Signed in, the account control is the avatar's button, named "Account",
                    // where it said "Sign in".
                    await expect(accountButton(page)).toHaveAccessibleName(
                        "Account",
                        { timeout: kWaitMs },
                    );
                    await expect(
                        accountButton(page).locator(".sb-avatar"),
                    ).toBeVisible();
                    expect(await signedInEmail(page)).toBe(email);
                },
            );

            await step(
                "Bloom started again keeps the login and does not invite",
                async () => {
                    page = await bloomApp.restart(undefined, {
                        withoutE2e: true,
                    });
                    await waitForBookTile(page, bookId);
                    await expect(accountButton(page)).toHaveAccessibleName(
                        "Account",
                        { timeout: kWaitMs },
                    );
                    expect(await signedInEmail(page)).toBe(email);
                    expect(await invitationNeeded(page)).toBe(false);
                    await expect(invitation(page)).toHaveCount(0);
                },
            );

            await step(
                "Sign out in the account menu signs the user out, and Sign in shows again",
                async () => {
                    await realClick(accountButton(page));
                    const menuItem = page.getByRole("menuitem", {
                        name: "Sign out",
                    });
                    await expect(page.getByRole("menu")).toContainText(email);
                    await realClick(menuItem);
                    await expect(accountButton(page)).toHaveText(/Sign in/, {
                        timeout: kWaitMs,
                    });
                    expect(await signedInEmail(page)).toBe("");
                    // Signing out also signs the browser out of BloomLibrary.org.
                    await waitForAddressStarted(
                        bloomApp,
                        (address) =>
                            /bloomlibrary\.org\/login-for-editor\?port=\d+&mode=logout$/.test(
                                address,
                            ),
                        "BloomLibrary.org's logout page",
                    );
                },
            );
        } finally {
            await bloomApp.restart(undefined, { withoutE2e: false });
        }
    });
});
