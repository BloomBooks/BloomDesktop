// Particular situations in one Team Collection shared by two teammates, from the "Specific
// scenarios" of the manual test. User A is the fixture's Bloom, which makes the Team Collection;
// User B is a second Bloom on the same computer whose collection is joined to it
// (helpers/teammate.ts).
//
// - A click on another book while a checkout is under way checks out only the first (BL-10703).
// - Checking a book out and in again quickly, several times, leaves no problem (BL-10010).
// - Check In All Books checks in only the books checked out to me (BL-12779).
// - Renaming a book by its title and by the book menu, then checking it in, leaves its local
//   folder, the shared folder's file and the teammate's copy with the same name (BL-10529).
// - Several administrators survive a restart, and an administrator removed is removed from the
//   shared folder's settings at once (BL-13211).
//
// Automates part of the "Specific scenarios" steps (Dokimion TC102 and TC103) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import type { Page } from "@playwright/test";
import {
    editBook,
    getPages,
    goToPage,
    typeInGroup,
} from "../helpers/bookMaking";
import { holdNextResponse } from "../helpers/heldRequest";
import { readZip } from "../helpers/bulkBloomPub";
import {
    chooseFromSelectedBookMenuByTestId,
    clickBookTile,
    expectBookTileSelected,
    listEditableBooks,
    scrollToBookTile,
} from "../helpers/collection";
import type { IBookInfo } from "../helpers/collection";
import {
    getCollectionSettingsDialog,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    restartFromCollectionSettings,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";
import { pressKey } from "../helpers/keys";
import { realClick } from "../helpers/realClick";
import {
    checkInSelectedBook,
    checkOutSelectedBook,
    clickAndFollowReload,
    isSelectedBookSaveable,
    kTestUser,
    openTeamCollectionDialog,
    closeTeamCollectionDialog,
    pollWhileBloomCatchesUp,
    showTeamCollectionDialogTab,
    statusPanel,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import {
    kTeammateUser,
    makeTeamCollectionWithTeammate,
    stopTeammateAfterTest,
    type ITeammate,
} from "../helpers/teammate";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-scenarios";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

/**
 * The text of the avatar on a book's tile, or "" when the tile shows none. Fails if the
 * collection has no such tile.
 */
async function tileAvatarText(page: Page, bookId: string): Promise<string> {
    const avatar = (await scrollToBookTile(page, bookId)).locator(".avatar");
    return (await avatar.count()) ? (await avatar.innerText()).trim() : "";
}

/** The names of the books in the shared folder's Books folder, sorted. */
function sharedBookNames(sharedFolder: string): string[] {
    return fs
        .readdirSync(Path.join(sharedFolder, "Books"))
        .filter((name) => name.endsWith(".bloom"))
        .map((name) => name.slice(0, -".bloom".length))
        .sort();
}

/** The folder name that a Bloom's collection has for the book with this id. */
async function folderNameOf(page: Page, bookId: string): Promise<string> {
    const book = (await listEditableBooks(page)).find((b) => b.id === bookId);
    return book ? Path.basename(book.folderPath) : "";
}

/**
 * The Administrators of the collection settings that the shared folder keeps for teammates, in
 * "Other/Other Collection Files.zip".
 */
function sharedAdministrators(sharedFolder: string): string | undefined {
    const zip = fs.readFileSync(
        Path.join(sharedFolder, "Other", "Other Collection Files.zip"),
    );
    const settings = readZip(zip).find((entry) =>
        entry.name.endsWith(".bloomCollection"),
    );
    return /<Administrators>([^<]*)<\/Administrators>/.exec(
        settings?.content.toString("utf8") ?? "",
    )?.[1];
}

/** Set Administrator Emails in Collection Settings and restart, as an administrator does. */
async function setAdministrators(
    bloomApp: Parameters<typeof restartFromCollectionSettings>[0],
    emails: string,
): Promise<void> {
    await openCollectionSettings(bloomApp.page);
    await showCollectionSettingsPage(bloomApp.page, "Team Collection");
    await getCollectionSettingsDialog(bloomApp.page)
        .locator("#adminstratorEmails")
        .fill(emails);
    await restartFromCollectionSettings(bloomApp);
}

test("Particular situations in a Team Collection [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(20 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-scenarios-"),
    );
    const sharedFolder = teamCollectionFolderIn(chosenFolder, kCollectionName);
    let teammate: ITeammate | undefined;
    let bookA!: IBookInfo;
    let bookB!: IBookInfo;
    let passed = false;
    try {
        await step(
            "User A makes a Team Collection with two books, and User B joins it",
            async () => {
                ({ teammate, bookA, bookB } =
                    await makeTeamCollectionWithTeammate(
                        bloomApp,
                        chosenFolder,
                        kCollectionName,
                        test.info().outputPath("teammate"),
                    ));
            },
        );
        const b = teammate!;
        const initialA = kTestUser.firstName[0];
        const initialB = kTeammateUser.firstName[0];

        await step(
            "User A clicks another book while checking out BOOK-A: only BOOK-A is checked out (BL-10703)",
            async () => {
                const page = bloomApp.page;
                await clickBookTile(page, bookA.id);
                const tileB = (await scrollToBookTile(page, bookB.id)).locator(
                    ".bookButton",
                );
                // Bloom checks BOOK-A out, but its answer waits until the click on BOOK-B has
                // landed, so the click always comes while the page is still checking BOOK-A out.
                const checkout = await holdNextResponse(
                    page,
                    "**/bloom/api/teamCollection/attemptLockOfCurrentBook*",
                );
                try {
                    await realClick(page.locator("button.checkout-button"));
                    await checkout.answered;
                    await realClick(tileB);
                    await expectBookTileSelected(page, bookB.id);
                } finally {
                    await checkout.release();
                }
                await expect
                    .poll(() => tileAvatarText(page, bookA.id), {
                        timeout: slowed(30000),
                        message: "BOOK-A should be checked out to User A",
                    })
                    .toBe(initialA);
                expect(
                    await tileAvatarText(page, bookB.id),
                    "BOOK-B should not be checked out",
                ).toBe("");
                await expect(statusPanel(page)).toContainText(
                    "This book is available for editing",
                );
                expect(await isSelectedBookSaveable(page)).toBe(false);
                await clickBookTile(page, bookA.id);
                await expect(statusPanel(page)).toContainText(
                    "This book is checked out to you",
                );
                await checkInSelectedBook(page);
            },
        );

        await step(
            "User A checks BOOK-A out and in again three times in quick succession, with no problem (BL-10010)",
            async () => {
                const page = bloomApp.page;
                await clickBookTile(page, bookA.id);
                for (let round = 0; round < 3; round++) {
                    await checkOutSelectedBook(page);
                    await checkInSelectedBook(page);
                }
                // The fixture fails the test on any problem dialog.
                await expect(teamCollectionButton(page)).toHaveText(
                    "Team Collection",
                );
                await expect(statusPanel(page)).toContainText(
                    "This book is available for editing",
                );
            },
        );

        await step(
            "Check In All Books checks in User A's book, and leaves User B's checked out to User B (BL-12779)",
            async () => {
                await clickBookTile(bloomApp.page, bookA.id);
                await checkOutSelectedBook(bloomApp.page);
                await clickBookTile(b.page, bookB.id);
                await checkOutSelectedBook(b.page);
                await pollWhileBloomCatchesUp(
                    bloomApp.page,
                    () => tileAvatarText(bloomApp.page, bookB.id),
                    initialB,
                    "Sanity check: User A should see BOOK-B checked out to User B",
                );

                const dialog = await openTeamCollectionDialog(bloomApp.page);
                await showTeamCollectionDialogTab(dialog, "Status");
                await realClick(dialog.locator("#checkInAll"));
                await expect
                    .poll(() => tileAvatarText(bloomApp.page, bookA.id), {
                        timeout: slowed(60000),
                        message: "Check In All Books should check BOOK-A in",
                    })
                    .toBe("");
                await closeTeamCollectionDialog(dialog);
                expect(
                    await tileAvatarText(bloomApp.page, bookB.id),
                    "User B's BOOK-B should still be checked out to User B",
                ).toBe(initialB);
                await clickBookTile(b.page, bookB.id);
                await expect(statusPanel(b.page)).toContainText(
                    "This book is checked out to you",
                );
                await checkInSelectedBook(b.page);
            },
        );

        const titleName = "Renamed by its title";
        const menuName = "Renamed by the menu";
        /**
         * User B is told of User A's rename of BOOK-A and reloads; User B's copy of BOOK-A then
         * has the new name, and no copy has the old one.
         */
        const expectTeammateToTakeRename = async (
            teammateNow: ITeammate,
            newName: string,
            oldName: string,
        ) => {
            await pollWhileBloomCatchesUp(
                teammateNow.page,
                async () =>
                    (
                        await teamCollectionButton(teammateNow.page).innerText()
                    ).trim(),
                "Updates Available",
                "User B should be told of the rename",
            );
            const dialog = await openTeamCollectionDialog(teammateNow.page);
            await clickAndFollowReload(teammateNow, dialog.locator("#reload"));
            expect(
                await folderNameOf(teammateNow.page, bookA.id),
                "User B's copy of BOOK-A should have the same name",
            ).toBe(newName);
            expect(
                (await listEditableBooks(teammateNow.page)).map((book) =>
                    Path.basename(book.folderPath),
                ),
                "User B should have no copy under the old name",
            ).not.toContain(oldName);
        };
        await step(
            "User A renames BOOK-A by changing its title and checks it in: its folder, the shared file and User B's copy agree (BL-10529)",
            async () => {
                const page = bloomApp.page;
                await clickBookTile(page, bookA.id);
                await checkOutSelectedBook(page);
                await editBook(page, bookA.folderPath);
                const [cover] = await getPages(page);
                await goToPage(page, cover.id);
                await typeInGroup(page, ".bookTitle", "en", titleName);
                await switchTab(page, "collection");
                await expect
                    .poll(() => folderNameOf(page, bookA.id), {
                        timeout: slowed(30000),
                        message: "BOOK-A's folder should take its new title",
                    })
                    .toBe(titleName);
                await clickBookTile(page, bookA.id);
                await checkInSelectedBook(page);
                expect(
                    sharedBookNames(sharedFolder),
                    "the shared folder should have BOOK-A under its new name only",
                ).toEqual([Path.basename(bookB.folderPath), titleName].sort());
                // User B takes in this rename before User A renames BOOK-A again: a second rename
                // that reaches User B before User B has handled the first one makes User B's Bloom
                // quit (BL-17356).
                await expectTeammateToTakeRename(
                    b,
                    titleName,
                    Path.basename(bookA.folderPath),
                );
            },
        );

        await step(
            "User A renames BOOK-A with the book menu and checks it in: they agree again",
            async () => {
                const page = bloomApp.page;
                await clickBookTile(page, bookA.id);
                await checkOutSelectedBook(page);
                await chooseFromSelectedBookMenuByTestId(
                    page,
                    "CollectionTab.BookMenu.RenameBook",
                );
                const renameBox = page.getByTestId("book-rename-box");
                await expect(renameBox).toBeFocused({ timeout: slowed(15000) });
                await pressKey(page, "Control+a");
                await page.keyboard.type(menuName);
                await pressKey(page, "Enter");
                await expect(renameBox).toBeHidden({ timeout: slowed(15000) });
                await expect
                    .poll(() => folderNameOf(page, bookA.id), {
                        timeout: slowed(30000),
                        message: "BOOK-A's folder should take the new name",
                    })
                    .toBe(menuName);
                await clickBookTile(page, bookA.id);
                await checkInSelectedBook(page);
                expect(
                    sharedBookNames(sharedFolder),
                    "the shared folder should have BOOK-A under its new name only",
                ).toEqual([Path.basename(bookB.folderPath), menuName].sort());
                await expectTeammateToTakeRename(b, menuName, titleName);
            },
        );

        await step(
            "Several administrators survive a restart, and one removed leaves the shared settings at once (BL-13211)",
            async () => {
                const third = "third.admin@example.com";
                const all = `${kTestUser.email},${kTeammateUser.email},${third}`;
                await setAdministrators(bloomApp, all.replaceAll(",", ", "));
                expect(
                    sharedAdministrators(sharedFolder),
                    "the shared settings should list all three administrators",
                ).toBe(all);
                await openCollectionSettings(bloomApp.page);
                await showCollectionSettingsPage(
                    bloomApp.page,
                    "Team Collection",
                );
                await expect(
                    getCollectionSettingsDialog(bloomApp.page).locator(
                        "#adminstratorEmails",
                    ),
                    "all three administrators should survive the restart",
                ).toHaveValue(all.replaceAll(",", ", "));
                await realClick(
                    getCollectionSettingsDialog(bloomApp.page).getByRole(
                        "button",
                        { name: "Cancel", exact: true },
                    ),
                );

                await setAdministrators(
                    bloomApp,
                    `${kTestUser.email}, ${third}`,
                );
                expect(
                    sharedAdministrators(sharedFolder),
                    "the shared settings should no longer list the removed administrator",
                ).toBe(`${kTestUser.email},${third}`);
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
