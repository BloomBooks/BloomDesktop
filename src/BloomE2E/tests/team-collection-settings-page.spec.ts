// The Team Collection page of the Settings dialog before there is a Team Collection, from the first
// steps of "Settings, creating and joining" of the manual test.
//
// - With Team Collections off, Settings has no Team Collection page.
// - With Team Collections on but no subscription that includes it, the page says which tier it
//   needs, and its button opens the Subscription page. A code for a tier that includes it makes
//   Bloom restart, and the page then offers to create a Team Collection.
// - The page's links ask Bloom to open the documentation, the email address for the experimental
//   feature, and the help topics on joining and on adding someone. The test answers those requests
//   itself, so nothing opens on the computer running it.
//
// Automates the first steps of "Settings, creating and joining" (Dokimion TC97) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import type { Page } from "@playwright/test";
import {
    cancelCollectionSettings,
    getCollectionSettingsDialog,
    getCollectionSettingsOkLabel,
    getShowingCollectionSettingsPage,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    restartFromCollectionSettings,
    restartWithCollectionSettings,
    showCollectionSettingsPage,
    typeSubscriptionCode,
} from "../helpers/collectionSettings";
import { createTeamCollection } from "../helpers/teamCollection";

const kLanguages = ["en"];

test.use({
    collectionSpec: { name: "tc-settings-page", languages: kLanguages },
});

/** The names of the pages that the open Collection Settings dialog offers. */
async function settingsPageNames(page: Page): Promise<string[]> {
    return (
        await getCollectionSettingsDialog(page).getByRole("tab").allInnerTexts()
    ).map((name) => name.trim());
}

/**
 * Click `link` on the open Collection Settings dialog and return what it asked Bloom to open: the
 * address it posted to Bloom's link API, or the help topic it asked for. The request is answered
 * here and never reaches Bloom.
 */
async function clickAndReadWhatItOpens(
    page: Page,
    link: ReturnType<Page["locator"]>,
): Promise<string> {
    const request = /\/bloom\/api\/(link|help)(\?|$)/;
    let asked: string | undefined;
    await page.route(request, async (route) => {
        const url = new URL(route.request().url());
        asked = url.pathname.endsWith("/help")
            ? `help: ${url.searchParams.get("topic")}`
            : `link: ${route.request().postData()}`;
        await route.fulfill({ status: 200, body: "" });
    });
    try {
        await link.click();
        await expect
            .poll(() => asked, {
                message: "The link never asked Bloom to open anything",
            })
            .toBeDefined();
    } finally {
        await page.unroute(request);
    }
    return asked!;
}

test("The Team Collection page needs Team Collections turned on and a subscription, and its links ask Bloom to open the right pages [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(5 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-settings-page-"),
    );
    try {
        await step(
            "With Team Collections off, Settings has no Team Collection page",
            async () => {
                await openCollectionSettings(bloomApp.page);
                const names = await settingsPageNames(bloomApp.page);
                expect(
                    names,
                    "Sanity check: the dialog lists its pages",
                ).toContain("Experimental");
                expect(names).not.toContain("Team Collection");
                await cancelCollectionSettings(bloomApp.page);
            },
        );

        await step(
            "With Team Collections on and no subscription, the Team Collection page says which tier it needs, and its button opens the Subscription page",
            async () => {
                await restartWithCollectionSettings(
                    bloomApp,
                    { languages: kLanguages },
                    { experimentalFeatures: ["team-collections"] },
                );
                const page = bloomApp.page;
                await openCollectionSettings(page);
                await showCollectionSettingsPage(page, "Team Collection");
                const dialog = getCollectionSettingsDialog(page);
                const gate = dialog.locator(
                    '[data-testid="requires-subscription-overlay-wrapper"][data-feature-name="TeamCollection"]',
                );
                await expect(gate).toHaveAttribute(
                    "data-feature-status",
                    "disabled",
                );
                await expect(gate).toContainText(
                    /This feature requires a Bloom subscription tier of at least "[^"]+"/,
                );
                await gate
                    .getByRole("button", {
                        name: "Bloom Subscription Settings",
                    })
                    .click();
                await expect
                    .poll(() => getShowingCollectionSettingsPage(page))
                    .toBe("Subscription");
            },
        );

        await step(
            "A code for a tier that includes Team Collections makes Bloom restart, and the page then offers to create one",
            async () => {
                await typeSubscriptionCode(
                    bloomApp.page,
                    kEnterpriseSubscriptionCode,
                );
                await expect
                    .poll(() => getCollectionSettingsOkLabel(bloomApp.page))
                    .toMatch(/^Restart$/i);
                const page = await restartFromCollectionSettings(bloomApp);
                await openCollectionSettings(page);
                await showCollectionSettingsPage(page, "Team Collection");
                const dialog = getCollectionSettingsDialog(page);
                await expect(
                    dialog.locator(
                        '[data-testid="requires-subscription-overlay-wrapper"][data-feature-name="TeamCollection"]',
                    ),
                ).toHaveAttribute("data-feature-status", "enabled");
                await expect(
                    dialog.getByRole("button", {
                        name: "Create a Team Collection",
                    }),
                ).toBeEnabled();
            },
        );

        await step(
            "The page's links ask Bloom to open the documentation, the email address, and the help on joining",
            async () => {
                const page = bloomApp.page;
                const dialog = getCollectionSettingsDialog(page);
                expect(
                    await clickAndReadWhatItOpens(
                        page,
                        dialog.getByRole("link", { name: "here", exact: true }),
                    ),
                ).toBe(
                    "link: https://docs.bloomlibrary.org/team-collections-intro",
                );
                expect(
                    await clickAndReadWhatItOpens(
                        page,
                        dialog.getByRole("link", {
                            name: "experimental@bloomlibrary.org",
                        }),
                    ),
                ).toMatch(/^link: mailto:experimental@bloomlibrary\.org\?/);
                expect(
                    await clickAndReadWhatItOpens(
                        page,
                        dialog.getByRole("button", {
                            name: "How to join an existing Team Collection",
                        }),
                    ),
                ).toBe(
                    "help: Tasks/Basic_tasks/Team_Collections/Join_a_Team_Collection.htm",
                );
                await cancelCollectionSettings(page);
            },
        );

        await step(
            "Once it is a Team Collection, the page's button asks Bloom for the help on adding someone",
            async () => {
                await createTeamCollection(bloomApp, chosenFolder);
                const page = bloomApp.page;
                await openCollectionSettings(page);
                await showCollectionSettingsPage(page, "Team Collection");
                expect(
                    await clickAndReadWhatItOpens(
                        page,
                        getCollectionSettingsDialog(page).getByRole("button", {
                            name: "How to add someone to this Team Collection",
                        }),
                    ),
                ).toBe(
                    "help: Tasks/Basic_tasks/Team_Collections/Add_someone_to_a_Team_Collection.htm",
                );
                await cancelCollectionSettings(page);
            },
        );
    } finally {
        fs.rmSync(chosenFolder, { recursive: true, force: true });
    }
});
