// Forgetting changes, the book menu, and a teammate's rename, in one Team Collection shared by two
// teammates. User A is the fixture's Bloom, which makes the Team Collection; User B is a second
// Bloom on the same computer whose collection is joined to it (helpers/teammate.ts).
//
// A checks out BOOK-B, changes it, and chooses Forget Changes & Check in Book: the book goes back
// to what it was, checked in. With a book checked in, A's book menu greys out what would change it;
// with it checked out, nothing is greyed. A renames BOOK-A while it is checked out and checks it in,
// and the status panel says "Checking in..." while it does. User B, who has a book of Templates
// selected, sees the avatar leave BOOK-A, is told that updates are available and to reload, and
// after reloading has the book under its new name, available, with a Renamed and a Check In event in
// the history.
//
// Automates the rest of the "Checking out and in" steps of the manual test "Team Collections" (Test
// Case ID 809, from Dokimion TC99): Forget Changes, the book menu, renaming, and the History tabs.

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import type { Locator, Page } from "@playwright/test";
import { findSourceBook } from "../helpers/bookMaking";
import {
    chooseFromSelectedBookMenuByTestId,
    clickBookTile,
    listEditableBooks,
    readSelectedBookMenu,
} from "../helpers/collection";
import type { IBookInfo, IBookMenuEntry } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { holdNextRequest } from "../helpers/heldRequest";
import { pressKey } from "../helpers/keys";
import { realClick } from "../helpers/realClick";
import {
    bookTileAvatar,
    checkOutSelectedBook,
    clickAndFollowReload,
    closeTeamCollectionDialog,
    isSelectedBookSaveable,
    kTestUser,
    openTeamCollectionDialog,
    pollWhileBloomCatchesUp,
    readHistoryTable,
    showSelectedBookHistory,
    showSelectedBookPreview,
    showTeamCollectionDialogTab,
    statusPanel,
    teamCollectionButton,
} from "../helpers/teamCollection";
import {
    bookFileText,
    changeBookPages,
    makeTeamCollectionWithTeammate,
    pageIdsOnDisk,
    stopTeammateAfterTest,
    type ITeammate,
} from "../helpers/teammate";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-forget-menu-rename";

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
 * The book-menu entries that change the book, which a Team Collection offers only on a book
 * checked out to me (BookButton.tsx: requiresSavePermission and requiresDeletePermission).
 */
const kEntriesThatChangeTheBook = [
    "CollectionTab.BookMenu.RenameBook",
    "CollectionTab.BookMenu.DeleteBook",
    "CollectionTab.BookMenu.ImportContentFromSpreadsheet",
    "CollectionTab.BookMenu.UpdateThumbnail",
    "CollectionTab.BookMenu.UpdateFrontMatterToolStrip",
];

/**
 * A history table (a book's, or the Team Collection dialog's) should start, newest first, with
 * User A's Check In, Renamed (to `newName`) and Check Out of BOOK-A. (The older Created event's
 * user is not checked: both Blooms of the test read one registration file, so it can name either.)
 */
async function expectHistoryOfRenamedBook(
    table: Locator,
    newName: string,
    whose: string,
): Promise<void> {
    const who = kTestUser.firstName;
    await expect
        .poll(
            async () =>
                (await readHistoryTable(table)).slice(0, 3).map((row) => ({
                    who: row.who,
                    what: row.what,
                    comment: row.comment,
                })),
            {
                timeout: slowed(15000),
                message: `${whose} should start with the check-in, rename and check-out`,
            },
        )
        .toEqual([
            { who, what: "Check In", comment: "" },
            {
                who,
                what: "Renamed",
                comment: `Book renamed to "${newName}"`,
            },
            { who, what: "Check Out", comment: "" },
        ]);
}

/** The test ids of the greyed-out entries of the selected book's menu and its More submenu. */
async function greyedOutBookMenuEntries(page: Page): Promise<string[]> {
    const menu = await readSelectedBookMenu(page, "right-click");
    const all: IBookMenuEntry[] = [...menu.entries, ...menu.more];
    return all
        .filter((entry) => !entry.enabled)
        .map((entry) => entry.testId)
        .sort();
}

test("Forget Changes, the book menu, and a teammate's rename in a Team Collection [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(15 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-forget-"),
    );
    let teammate: ITeammate | undefined;
    let bookA!: IBookInfo;
    let bookB!: IBookInfo;
    let passed = false;
    try {
        await step(
            "User A makes two books and a Team Collection, and User B joins it",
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

        await step(
            "User A changes BOOK-B and forgets the changes: it goes back as it was, checked in",
            async () => {
                const page = bloomApp.page;
                const pagesBefore = await pageIdsOnDisk(page, bookB.folderPath);
                await clickBookTile(page, bookB.id);
                await checkOutSelectedBook(page);
                const text = "Text that Forget Changes should take away";
                await changeBookPages(page, bookB, text);
                expect(
                    bookFileText(bookB.folderPath),
                    "Sanity check: the change reached the book's file",
                ).toContain(text);

                await clickBookTile(page, bookB.id);
                await realClick(
                    statusPanel(page).locator(
                        'button[aria-controls="simple-menu"]',
                    ),
                );
                await realClick(
                    page.getByRole("menuitem", {
                        name: /Forget Changes & Check in Book/,
                    }),
                );
                const dialog = page
                    .getByRole("dialog")
                    .filter({ hasText: "Forget Changes & Check in Book" });
                await expect(dialog).toBeVisible();
                await realClick(dialog.locator("#forget"));
                await expect(dialog).toBeHidden({ timeout: slowed(30000) });

                await expect
                    .poll(() => isSelectedBookSaveable(page), {
                        timeout: slowed(30000),
                        message: "BOOK-B should be checked in again",
                    })
                    .toBe(false);
                await expect(statusPanel(page)).toContainText(
                    "This book is available for editing",
                );
                expect(
                    await pageIdsOnDisk(page, bookB.folderPath),
                    "BOOK-B should have its pages from before the checkout",
                ).toEqual(pagesBefore);
                expect(
                    bookFileText(bookB.folderPath),
                    "BOOK-B should no longer have the forgotten text",
                ).not.toContain(text);
            },
        );

        await step(
            "User B selects a book of Templates, so that no book of the Team Collection is selected",
            async () => {
                const { book } = await findSourceBook(
                    b.page,
                    "Templates",
                    "Basic Book",
                );
                await clickBookTile(b.page, book.id);
            },
        );

        await step(
            "User A's menu on a checked-in book greys out what would change it, and on a checked-out one greys out nothing",
            async () => {
                const page = bloomApp.page;
                await clickBookTile(page, bookA.id);
                expect(
                    await greyedOutBookMenuEntries(page),
                    "the menu of a book that is not checked out should grey out what changes it",
                ).toEqual([...kEntriesThatChangeTheBook].sort());
                await checkOutSelectedBook(page);
                expect(
                    await greyedOutBookMenuEntries(page),
                    "the menu of a book checked out to me should grey out nothing",
                ).toEqual([]);
                // So that the avatar's leaving, after the check-in, proves something.
                await pollWhileBloomCatchesUp(
                    b.page,
                    async () =>
                        (await bookTileAvatar(b.page, bookA.id).count())
                            ? (
                                  await bookTileAvatar(
                                      b.page,
                                      bookA.id,
                                  ).innerText()
                              ).trim()
                            : "",
                    kTestUser.firstName[0],
                    "User B's tile of BOOK-A should show User A's avatar once User A checks it out",
                );
            },
        );

        const newName = "Renamed by User A";
        await step(
            "User A renames BOOK-A and checks it in, and the panel says Checking in... meanwhile",
            async () => {
                const page = bloomApp.page;
                await chooseFromSelectedBookMenuByTestId(
                    page,
                    "CollectionTab.BookMenu.RenameBook",
                );
                const renameBox = page.getByTestId("book-rename-box");
                await expect(renameBox).toBeFocused({ timeout: slowed(15000) });
                await pressKey(page, "Control+a");
                await page.keyboard.type(newName);
                await pressKey(page, "Enter");
                await expect(renameBox).toBeHidden({ timeout: slowed(15000) });
                await expect
                    .poll(
                        async () =>
                            (await listEditableBooks(page))
                                .filter((book) => book.id === bookA.id)
                                .map((book) =>
                                    Path.basename(book.folderPath),
                                )[0],
                        {
                            timeout: slowed(30000),
                            message: "BOOK-A's folder should take the new name",
                        },
                    )
                    .toBe(newName);

                // Hold the check-in request, to see the panel in the moment while it runs (BL-10549).
                const held = await holdNextRequest(
                    page,
                    "**/bloom/api/teamCollection/checkInCurrentBook*",
                );
                try {
                    await realClick(page.locator("button.checkin-button"));
                    await held.requested;
                    await expect(statusPanel(page)).toContainText(
                        "Checking in...",
                    );
                    await expect(
                        statusPanel(page),
                        "while checking in, the panel should not still ask whether you are done",
                    ).not.toContainText("Are you done for now?");
                    await held.release();
                } finally {
                    await held.stop();
                }
                await expect
                    .poll(() => isSelectedBookSaveable(page), {
                        timeout: slowed(60000),
                        message:
                            "Bloom never said the renamed book was checked in",
                    })
                    .toBe(false);
                await expect(statusPanel(page)).toContainText(
                    "This book is available for editing",
                );
            },
        );

        await step(
            "User B sees the avatar leave BOOK-A, Updates Available, and a request to reload",
            async () => {
                await pollWhileBloomCatchesUp(
                    b.page,
                    () => bookTileAvatar(b.page, bookA.id).count(),
                    0,
                    "the avatar should leave BOOK-A's tile once it is checked in",
                );
                await pollWhileBloomCatchesUp(
                    b.page,
                    () => teamCollectionButton(b.page).innerText(),
                    "Updates Available",
                    "the top bar should say that updates are available",
                );
                await clickBookTile(b.page, bookA.id);
                await expect(statusPanel(b.page)).toContainText(
                    "The Team Collection folder received a changed version of the book you have selected.",
                );
            },
        );

        await step(
            "User B reloads, is told of the rename, and has BOOK-A under its new name, available",
            async () => {
                await clickAndFollowReload(
                    b,
                    b.page.locator("button.reload-button"),
                );
                const renamed = (await listEditableBooks(b.page)).find(
                    (book) => book.id === bookA.id,
                );
                expect(
                    renamed && Path.basename(renamed.folderPath),
                    "User B's BOOK-A should have the new name",
                ).toBe(newName);
                await clickBookTile(b.page, bookA.id);
                await expect(statusPanel(b.page)).toContainText(
                    "This book is available for editing",
                );
                // The reload's progress dialog closes by itself; the messages it showed stay in
                // the Team Collection's log in the collection folder, one per line, as tab-separated
                // fields: time, kind, string id, English template, then the template's arguments.
                await expect
                    .poll(
                        () =>
                            fs
                                .readFileSync(
                                    Path.join(b.collectionDir, "log.txt"),
                                    "utf8",
                                )
                                .split(/\r?\n/)
                                .some(
                                    (line) =>
                                        line.includes(
                                            "\tTeamCollection.RenameFromRemote\t",
                                        ) && line.endsWith(`\t${newName}`),
                                ),
                        {
                            timeout: slowed(15000),
                            message:
                                "the reload should tell User B that a teammate renamed the book",
                        },
                    )
                    .toBe(true);
                const dialog = await openTeamCollectionDialog(b.page);
                await showTeamCollectionDialogTab(dialog, "History");
                await expectHistoryOfRenamedBook(
                    dialog.locator("table"),
                    newName,
                    "User B's Team Collection history",
                );
                await closeTeamCollectionDialog(dialog);
            },
        );

        await step(
            "Both Blooms' History tab for BOOK-A tells of its check-out, rename and check-in",
            async () => {
                for (const [app, who] of [
                    [bloomApp.page, "User A's"],
                    [b.page, "User B's"],
                ] as const) {
                    await clickBookTile(app, bookA.id);
                    await expectHistoryOfRenamedBook(
                        await showSelectedBookHistory(app),
                        newName,
                        `${who} History tab for BOOK-A`,
                    );
                    await showSelectedBookPreview(app);
                }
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
