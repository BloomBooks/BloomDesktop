// Collection settings in one Team Collection shared by two teammates. User A is the fixture's Bloom,
// which makes the Team Collection and so is its administrator; User B is a second Bloom on the same
// computer whose collection is joined to it (helpers/teammate.ts).
//
// User B, who is not an administrator, gets a message instead of the settings, naming the
// administrators. User A's Team Collection page lists User A as administrator. User A adds User B
// as an administrator and changes settings on several pages, then restarts. User B is told that a
// teammate changed the settings, closing the Team Collection dialog changes nothing, and after
// Reload Collection User B may open Settings, which show User A's values; a book User B makes then
// gets User A's front and back matter.
//
// Automates the administrator steps of "Settings, creating and joining" (Dokimion TC97) and the
// "Changing settings" steps (Dokimion TC104) of the manual test "Team Collections" (Test Case ID
// 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import type { Locator } from "@playwright/test";
import { getUiString } from "../helpers/api";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    chooseCollectionSettingsLanguageFont,
    chooseCollectionSettingsListChoiceByValue,
    getCollectionSettingsDialog,
    getCollectionSettingsLanguageFont,
    getCollectionSettingsText,
    getSubscriptionPage,
    kEnterpriseSubscriptionCode,
    kLocalCommunitySubscriptionCode,
    cancelCollectionSettings,
    openCollectionSettings,
    readSavedCollectionSetting,
    restartFromCollectionSettings,
    setCollectionSettingsText,
    showCollectionSettingsPage,
    typeSubscriptionCode,
} from "../helpers/collectionSettings";
import { pickFont } from "../helpers/fontChooser";
import { realClick } from "../helpers/realClick";
import {
    clickAndFollowReload,
    closeTeamCollectionDialog,
    kTestUser,
    openTeamCollectionDialog,
    pollWhileBloomCatchesUp,
    showTeamCollectionDialogTab,
    teamCollectionButton,
} from "../helpers/teamCollection";
import {
    kTeammateUser,
    makeTeamCollectionWithTeammate,
    stopTeammateAfterTest,
    type ITeammate,
} from "../helpers/teammate";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-settings";
const kLanguage1 = "Written Language 1";
const kSettingsChanged =
    "One of your teammates has made changes to the collection settings.";
// Places on the Front & Back Matter page (the old Project Information tab).
const kPlaces = {
    Country: "Kenya",
    Province: "Rift Valley",
    District: "Nakuru",
};
// A front and back matter pack (the old Book Making tab) with an inside front cover, which the
// collection's starting pack (Paper Saver) leaves out.
const kTraditional = "Traditional";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

/** The Administrator Emails box on the Team Collection page of Collection Settings. */
function administratorsBox(dialog: Locator): Locator {
    return dialog.locator("#adminstratorEmails");
}

test("Collection settings and administrators in a Team Collection [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(15 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-settings-"),
    );
    let teammate: ITeammate | undefined;
    let passed = false;
    try {
        await step(
            "User A makes a Team Collection with two books, and User B joins it",
            async () => {
                ({ teammate } = await makeTeamCollectionWithTeammate(
                    bloomApp,
                    chosenFolder,
                    kCollectionName,
                    test.info().outputPath("teammate"),
                ));
            },
        );
        const b = teammate!;

        await step(
            "User B, who is not an administrator, is told so instead of getting the settings",
            async () => {
                const settings = await getUiString(
                    b.page,
                    "CollectionTab.SettingsButton",
                    "Settings",
                );
                await realClick(
                    b.page.getByRole("button", { name: settings, exact: true }),
                );
                const message = b.page.getByTestId("not-allowed-message");
                await expect(message).toBeVisible({ timeout: slowed(30000) });
                await expect(message).toContainText(
                    "You must be an administrator to change collection settings",
                );
                await expect(message).toContainText(
                    `Administrator Emails: ${kTestUser.email}`,
                );
                await realClick(
                    b.page
                        .getByRole("dialog")
                        .filter({ has: message })
                        .getByTestId("Common.Close"),
                );
                await expect(message).toBeHidden();
            },
        );

        let newFont!: string;
        await step(
            "User A, the administrator, adds User B as one and changes the languages, front and back matter, places and subscription, then restarts",
            async () => {
                const page = bloomApp.page;
                await openCollectionSettings(page);
                const dialog = getCollectionSettingsDialog(page);
                await showCollectionSettingsPage(page, "Team Collection");
                await expect(
                    administratorsBox(dialog),
                    "the Team Collection page should list User A as administrator",
                ).toHaveValue(kTestUser.email);
                await administratorsBox(dialog).fill(
                    `${kTestUser.email}, ${kTeammateUser.email}`,
                );

                await showCollectionSettingsPage(page, "Languages");
                newFont = await pickFont(page, "microsoft", [
                    "Times New Roman",
                ]);
                expect(
                    await getCollectionSettingsLanguageFont(page, kLanguage1),
                    "Sanity check: the new font should be a change",
                ).not.toBe(newFont);
                await chooseCollectionSettingsLanguageFont(
                    page,
                    kLanguage1,
                    newFont,
                );

                await showCollectionSettingsPage(page, "Front & Back Matter");
                await chooseCollectionSettingsListChoiceByValue(
                    page,
                    "Style",
                    kTraditional,
                );
                for (const [field, value] of Object.entries(kPlaces))
                    await setCollectionSettingsText(page, field, value);

                await showCollectionSettingsPage(page, "Subscription");
                await typeSubscriptionCode(
                    page,
                    kLocalCommunitySubscriptionCode,
                );

                await restartFromCollectionSettings(bloomApp);
                expect(
                    readSavedCollectionSetting(
                        bloomApp.collectionDir,
                        "XMatterPack",
                    ),
                    "Sanity check: User A's Bloom saved the new pack",
                ).toBe(kTraditional);
            },
        );

        await step(
            "User B is told that a teammate changed the settings; closing the dialog changes nothing",
            async () => {
                await pollWhileBloomCatchesUp(
                    b.page,
                    async () =>
                        (await teamCollectionButton(b.page).innerText()).trim(),
                    "Updates Available",
                    "User B should be told that there are updates",
                );
                const dialog = await openTeamCollectionDialog(b.page);
                await showTeamCollectionDialogTab(dialog, "Status");
                await expect(dialog.getByRole("tabpanel")).toContainText(
                    kSettingsChanged,
                );
                const pageBefore = b.page;
                await closeTeamCollectionDialog(dialog);
                expect(
                    pageBefore.isClosed(),
                    "closing the dialog should not reload User B's collection",
                ).toBe(false);
                await expect(teamCollectionButton(b.page)).toHaveText(
                    "Updates Available",
                );
            },
        );

        await step(
            "User B reloads, and may now open Settings, which show User A's values",
            async () => {
                const dialog = await openTeamCollectionDialog(b.page);
                await showTeamCollectionDialogTab(dialog, "Status");
                await expect(dialog.getByRole("tabpanel")).toContainText(
                    kSettingsChanged,
                );
                await clickAndFollowReload(b, dialog.locator("#reload"));
                await expect(teamCollectionButton(b.page)).toHaveText(
                    "Team Collection",
                );

                const page = b.page;
                await openCollectionSettings(page);
                const settings = getCollectionSettingsDialog(page);
                await showCollectionSettingsPage(page, "Team Collection");
                await expect(administratorsBox(settings)).toHaveValue(
                    `${kTestUser.email}, ${kTeammateUser.email}`,
                );
                await showCollectionSettingsPage(page, "Languages");
                await expect
                    .poll(() =>
                        getCollectionSettingsLanguageFont(page, kLanguage1),
                    )
                    .toBe(newFont);
                expect(
                    readSavedCollectionSetting(b.collectionDir, "XMatterPack"),
                    "User B's collection should have User A's front and back matter pack",
                ).toBe(kTraditional);
                await showCollectionSettingsPage(page, "Front & Back Matter");
                for (const [field, value] of Object.entries(kPlaces))
                    expect(
                        (await getCollectionSettingsText(page, field)).value,
                        `User B's ${field}`,
                    ).toBe(value);
                await showCollectionSettingsPage(page, "Subscription");
                expect((await getSubscriptionPage(page)).code).toBe(
                    kLocalCommunitySubscriptionCode,
                );
                await cancelCollectionSettings(page);
            },
        );

        await step(
            "A book that User B makes now gets User A's front and back matter",
            async () => {
                const folder = await makeBookFromTemplate(b.page, "Basic Book");
                await switchTab(b.page, "collection");
                const htm = fs
                    .readdirSync(folder)
                    .find((name) => name.endsWith(".htm"));
                expect(
                    fs.readFileSync(Path.join(folder, htm!), "utf8"),
                    "User B's new book should have the Traditional pack's inside front cover",
                ).toContain('data-xmatter-page="insideFrontCover"');
            },
        );
        passed = true;
    } finally {
        await stopTeammateAfterTest(
            teammate,
            chosenFolder,
            passed,
            test.info().outputPath("teammate"),
        );
    }
});
