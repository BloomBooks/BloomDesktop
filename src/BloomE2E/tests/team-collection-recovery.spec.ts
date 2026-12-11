// How a Team Collection copes when something outside Bloom goes wrong, from the "Specific
// scenarios" of the manual test. One person, User A, makes the Team Collection.
//
// - A shared folder that is gone leaves the collection disconnected, saying why, until it is back
//   and the collection is reloaded.
// - An expired subscription code leaves the collection disconnected; a good code, saved while it is
//   disconnected, connects it again and stays (BL-9862).
// - A damaged book file in the shared folder is reported, and its "here" link brings Bloom's
//   problem report about it (BL-10097).
//
// Automates part of the "Specific scenarios" steps (Dokimion TC102 and TC103) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import type { IBloomApp } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { readZip } from "../helpers/bulkBloomPub";
import {
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    readSavedSubscriptionCode,
    restartFromCollectionSettings,
    showCollectionSettingsPage,
    typeSubscriptionCode,
} from "../helpers/collectionSettings";
import { realClick } from "../helpers/realClick";
import {
    clickAndFollowReload,
    closeTeamCollectionDialog,
    createTeamCollection,
    openTeamCollectionDialog,
    pollWhileBloomCatchesUp,
    statusTabText,
    teamCollectionDialog,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-recovery";

// The manual case's expired code (see collection-expired-subscription-code.spec.ts): the
// Juarez-Guatemala subscription, whose code says it expired on 2019-08-09.
const kExpiredCode = "Juarez-Guatemala-003686-8686";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

/** Wait until the top bar's Team Collection button says `label`. */
async function expectTeamCollectionButton(
    bloomApp: IBloomApp,
    label: string,
    message: string,
): Promise<void> {
    await pollWhileBloomCatchesUp(
        bloomApp.page,
        async () =>
            (await teamCollectionButton(bloomApp.page).innerText()).trim(),
        label,
        message,
    );
}

/** The Status tab's text of the Team Collection dialog, which is then closed again. */
async function readStatusTab(bloomApp: IBloomApp): Promise<string> {
    const dialog = await openTeamCollectionDialog(bloomApp.page);
    const text = await statusTabText(dialog);
    await closeTeamCollectionDialog(dialog);
    return text;
}

/** The SubscriptionCode of the collection settings that the shared folder keeps for teammates. */
function sharedSubscriptionCode(sharedFolder: string): string | undefined {
    const zip = fs.readFileSync(
        Path.join(sharedFolder, "Other", "Other Collection Files.zip"),
    );
    const settings = readZip(zip).find((entry) =>
        entry.name.endsWith(".bloomCollection"),
    );
    return /<SubscriptionCode>([^<]*)<\/SubscriptionCode>/.exec(
        settings?.content.toString("utf8") ?? "",
    )?.[1];
}

test("A Team Collection recovers from a missing shared folder, an expired code and a damaged book file [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(8 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-recovery-"),
    );
    const sharedFolder = teamCollectionFolderIn(chosenFolder, kCollectionName);
    const movedAside = `${sharedFolder} (moved aside)`;
    let bookName = "";
    try {
        await step("User A makes a Team Collection with a book", async () => {
            const folder = await makeBookFromTemplate(
                bloomApp.page,
                "Basic Book",
            );
            bookName = Path.basename(folder);
            await switchTab(bloomApp.page, "collection");
            await createTeamCollection(bloomApp, chosenFolder);
        });

        await step(
            "With the shared folder deleted, Bloom opens the collection disconnected and says why",
            async () => {
                await bloomApp.restart(() =>
                    fs.renameSync(sharedFolder, movedAside),
                );
                await expectTeamCollectionButton(
                    bloomApp,
                    "Disconnected",
                    "the Team Collection button should say Disconnected",
                );
                const status = await readStatusTab(bloomApp);
                expect(status).toContain(
                    `Bloom could not find the Team Collection folder at '${sharedFolder}'.`,
                );
                expect(status).toContain(
                    'When you have resolved this problem, please click "Reload Collection". Until then, your Team Collection will operate in "Disconnected" mode.',
                );
            },
        );

        await step(
            "Once the folder is back, Reload Collection connects the collection again",
            async () => {
                fs.renameSync(movedAside, sharedFolder);
                const dialog = await openTeamCollectionDialog(bloomApp.page);
                await clickAndFollowReload(bloomApp, dialog.locator("#reload"));
                await expectTeamCollectionButton(
                    bloomApp,
                    "Team Collection",
                    "the Team Collection button should be back to Team Collection",
                );
            },
        );

        await step(
            "With an expired code, Bloom restarts with the collection disconnected, and says why",
            async () => {
                await openCollectionSettings(bloomApp.page);
                await showCollectionSettingsPage(bloomApp.page, "Subscription");
                await typeSubscriptionCode(bloomApp.page, kExpiredCode);
                await restartFromCollectionSettings(bloomApp);
                await expectTeamCollectionButton(
                    bloomApp,
                    "Disconnected",
                    "the Team Collection button should say Disconnected",
                );
                expect(await readStatusTab(bloomApp)).toContain(
                    'Team Collections require a Bloom subscription tier of at least "LocalCommunity".',
                );
            },
        );

        await step(
            "A good code, typed while disconnected, connects the collection again after a restart and stays (BL-9862)",
            async () => {
                await openCollectionSettings(bloomApp.page);
                await showCollectionSettingsPage(bloomApp.page, "Subscription");
                await typeSubscriptionCode(
                    bloomApp.page,
                    kEnterpriseSubscriptionCode,
                );
                await restartFromCollectionSettings(bloomApp);
                await expectTeamCollectionButton(
                    bloomApp,
                    "Team Collection",
                    "the Team Collection button should be back to Team Collection",
                );
                expect(
                    readSavedSubscriptionCode(bloomApp.collectionDir),
                    "the good code should stay in the collection's settings",
                ).toBe(kEnterpriseSubscriptionCode);
                expect(
                    sharedSubscriptionCode(sharedFolder),
                    "the good code should reach the settings that the shared folder keeps",
                ).toBe(kEnterpriseSubscriptionCode);
            },
        );

        await step(
            "The book's file in the shared folder becomes a blank text file: Bloom reports the problem (BL-10097)",
            async () => {
                fs.writeFileSync(
                    Path.join(sharedFolder, "Books", `${bookName}.bloom`),
                    "",
                    "utf8",
                );
                await expectTeamCollectionButton(
                    bloomApp,
                    "Problems Encountered",
                    "the Team Collection button should say Problems Encountered",
                );
                const dialog = await openTeamCollectionDialog(bloomApp.page);
                expect(await statusTabText(dialog)).toContain(
                    `There is a problem with the book "${bookName}" in the Team Collection system. Bloom was not able to open the zip file, which may be corrupted. Please click here to get help from the Bloom support team.`,
                );
                expect(
                    bloomApp.takeNonFatalProblems(),
                    "Sanity check: nothing should be reported before the link is clicked",
                ).toEqual([]);
                expect(
                    bloomApp.takeWouldBeDialogProblems(),
                    "Sanity check: no dialog-level problem should be reported before the link is clicked",
                ).toEqual([]);
            },
        );

        await step(
            "The message's \"here\" link brings Bloom's problem report about the damaged book",
            async () => {
                // The dialog that the step above opened is still showing.
                const dialog = teamCollectionDialog(bloomApp.page);
                await realClick(
                    dialog.getByRole("link", { name: "here", exact: true }),
                );
                // A person sees this report as a dialog.
                await expect
                    .poll(() => bloomApp.takeWouldBeDialogProblems(), {
                        timeout: slowed(30000),
                        message:
                            "the link should bring Bloom's problem report about the damaged book",
                    })
                    .toEqual([
                        `There is a problem with the book "${bookName}" in the Team Collection system. Bloom was not able to open the zip file, which may be corrupted.`,
                    ]);
            },
        );
    } finally {
        if (fs.existsSync(movedAside)) fs.renameSync(movedAside, sharedFolder);
        fs.rmSync(chosenFolder, { recursive: true, force: true });
    }
});
