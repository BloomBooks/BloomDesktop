// Adding and deleting books in one Team Collection shared by two teammates. User A is the fixture's
// Bloom, which makes the Team Collection; User B is a second Bloom on the same computer whose
// collection is joined to it (helpers/teammate.ts).
//
// Each teammate makes five books with a cover picture: each new book is checked out to whoever made
// it, and the teammate does not see it. Each deletes two of theirs, with no notice but the Recycle
// Bin's question. A checks A2 in: B is told that a new book arrived, closing the Team Collection
// dialog changes nothing, and Reload Collection brings A2 in, available. A checks A2 out and deletes
// it while B has it selected: B is told that its copy stays until a reload, and the reload moves it
// to the Recycle Bin. A checks A3 in, B reloads to get it, and A checks it out and deletes it while B
// has another book selected: B loses A3 silently, with no "Updates Available".
//
// Automates the "Adding and deleting books" steps of the manual test "Team Collections" (Test Case
// ID 809, from Dokimion TC100).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import type { Locator, Page } from "@playwright/test";
import { makeBookFromTemplate, typeInGroup } from "../helpers/bookMaking";
import {
    bookPaneEditButton,
    chooseFromSelectedBookMenuByTestId,
    clickBookTile,
    listEditableBooks,
    scrollToBookTile,
} from "../helpers/collection";
import type { IBookInfo } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { chooseImageFile } from "../helpers/images";
import {
    checkInSelectedBook,
    checkOutSelectedBook,
    clickAndFollowReload,
    closeTeamCollectionDialog,
    isSelectedBookSaveable,
    kTestUser,
    openTeamCollectionDialog,
    pollWhileBloomCatchesUp,
    showTeamCollectionDialogTab,
    statusPanel,
    teamCollectionButton,
    teamCollectionDialog,
    typeCheckInComment,
    type IShellOwner,
} from "../helpers/teamCollection";
import {
    kTeammateUser,
    makeTeamCollectionWithTeammate,
    stopTeammateAfterTest,
    type ITeammate,
} from "../helpers/teammate";
import { confirmRecycleBox } from "../helpers/winformsConfirmRecycle";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-add-and-delete";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

const kCoverPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "../fixtures/images/bird.png",
);

/** One teammate's Bloom, as this test drives it. */
interface IUser extends IShellOwner {
    who: string;
    initial: string;
    bloomPid: number;
}

/**
 * Make books with the titles `titles`, each with a picture on its cover, and return them in that
 * order, once the Collections tab lists them.
 */
async function makeBooksWithCoverPictures(
    user: IUser,
    titles: string[],
): Promise<IBookInfo[]> {
    for (const title of titles) {
        await makeBookFromTemplate(user.page, "Basic Book");
        await typeInGroup(user.page, ".bookTitle", "en", title);
        await chooseImageFile(user.page, kCoverPicture);
    }
    await switchTab(user.page, "collection");
    let books: IBookInfo[] = [];
    await expect
        .poll(
            async () => {
                const all = await listEditableBooks(user.page);
                books = titles.flatMap(
                    (title) => all.filter((book) => book.title === title) ?? [],
                );
                return books.map((book) => book.title);
            },
            {
                timeout: slowed(30000),
                message: `${user.who} should have the new books`,
            },
        )
        .toEqual(titles);
    return books;
}

/**
 * The text of the avatar on a book's tile, or "" when the tile shows none. Scrolls to the tile
 * first, since Bloom draws only the tiles near the view, and fails if the collection has no such
 * tile, so that a missing tile cannot pass for one with no avatar.
 */
async function tileAvatarText(page: Page, bookId: string): Promise<string> {
    const avatar = (await scrollToBookTile(page, bookId)).locator(".avatar");
    return (await avatar.count()) ? (await avatar.innerText()).trim() : "";
}

/**
 * Wait until the avatar on a book's tile, in the Bloom whose action changed it, says `initial`
 * ("" for no avatar): the tile follows the book's status a moment after the change.
 */
async function expectTileAvatar(
    page: Page,
    bookId: string,
    initial: string,
    message = initial
        ? `the tile should show the avatar ${initial}`
        : "the tile should show no avatar",
): Promise<void> {
    await expect
        .poll(() => tileAvatarText(page, bookId), {
            timeout: slowed(15000),
            message,
        })
        .toBe(initial);
}

/** The titles of the books that a Bloom's collection has, sorted. */
async function bookTitles(page: Page): Promise<string[]> {
    return (await listEditableBooks(page)).map((book) => book.title).sort();
}

/**
 * Delete the selected book through its menu and the Recycle Bin's question, and wait until the
 * collection no longer has it. Bloom leaves no book selected afterwards, and a Bloom with none
 * does not refresh its tiles for a teammate's changes (BL-17355), so `then` is selected next.
 */
async function deleteBook(
    user: IUser,
    book: IBookInfo,
    then: IBookInfo,
): Promise<void> {
    await clickBookTile(user.page, book.id);
    await chooseFromSelectedBookMenuByTestId(
        user.page,
        "CollectionTab.BookMenu.DeleteBook",
    );
    await confirmRecycleBox(user.bloomPid, slowed(30000));
    await expect
        .poll(
            async () =>
                (await listEditableBooks(user.page)).some(
                    (b) => b.id === book.id,
                ),
            {
                timeout: slowed(30000),
                message: `${user.who} should no longer have ${book.title}`,
            },
        )
        .toBe(false);
    await clickBookTile(user.page, then.id);
}

/** The text of the Status tab of the open Team Collection dialog. */
async function statusTabText(dialog: Locator): Promise<string> {
    await showTeamCollectionDialogTab(dialog, "Status");
    return dialog.getByRole("tabpanel").innerText();
}

/**
 * Wait until the top bar's Team Collection button says `label`, while the Bloom catches up with
 * what its teammate did.
 */
async function expectTeamCollectionButton(
    user: IUser,
    label: string,
    message: string,
): Promise<void> {
    await pollWhileBloomCatchesUp(
        user.page,
        async () => (await teamCollectionButton(user.page).innerText()).trim(),
        label,
        message,
    );
}

/** Check the selected book in with a comment, as a person does. */
async function checkInWithComment(page: Page, comment: string): Promise<void> {
    await typeCheckInComment(page, comment);
    await checkInSelectedBook(page);
}

test("Adding and deleting books in a Team Collection [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(20 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-add-delete-"),
    );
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
        const a: IUser = {
            who: "User A",
            initial: kTestUser.firstName[0],
            get page() {
                return bloomApp.page;
            },
            reattachToShell: () => bloomApp.reattachToShell(),
            get bloomPid() {
                return bloomApp.bloomPid;
            },
        };
        const b: IUser = {
            who: "User B",
            initial: kTeammateUser.firstName[0],
            get page() {
                return teammate!.page;
            },
            reattachToShell: () => teammate!.reattachToShell(),
            get bloomPid() {
                return teammate!.bloomPid;
            },
        };

        let booksOfA!: IBookInfo[];
        let booksOfB!: IBookInfo[];
        await step(
            "Each teammate makes five books with a cover picture: each is checked out to its maker, and the teammate does not have it",
            async () => {
                booksOfA = await makeBooksWithCoverPictures(a, [
                    "A1",
                    "A2",
                    "A3",
                    "A4",
                    "A5",
                ]);
                booksOfB = await makeBooksWithCoverPictures(b, [
                    "B1",
                    "B2",
                    "B3",
                    "B4",
                    "B5",
                ]);
                for (const [maker, other, books, othersBooks] of [
                    [a, b, booksOfA, booksOfB],
                    [b, a, booksOfB, booksOfA],
                ] as const) {
                    for (const book of books) {
                        await expectTileAvatar(
                            maker.page,
                            book.id,
                            maker.initial,
                            `${maker.who}'s tile of ${book.title} should show ${maker.who}'s avatar`,
                        );
                        await clickBookTile(maker.page, book.id);
                        await expect(
                            statusPanel(maker.page),
                            `${book.title} should be checked out to ${maker.who}`,
                        ).toContainText("This book is checked out to you");
                    }
                    // Give the teammate time to notice anything there were to notice.
                    await pollWhileBloomCatchesUp(
                        other.page,
                        () => bookTitles(other.page),
                        [
                            bookA.title,
                            bookB.title,
                            ...othersBooks.map((book) => book.title),
                        ].sort(),
                        `${other.who} should not have ${maker.who}'s new books`,
                    );
                }
            },
        );
        const [a1, a2, a3, , a5] = booksOfA;
        const [b1, b2, , b4] = booksOfB;

        await step(
            "User A deletes A1 and A5, and User B deletes B2 and B4, with no notice but the Recycle Bin's",
            async () => {
                // The fixture fails the test on any problem dialog of User A's, and
                // stopTeammateAfterTest on any of User B's.
                await deleteBook(a, a1, bookA);
                await deleteBook(a, a5, bookA);
                await deleteBook(b, b2, bookB);
                await deleteBook(b, b4, bookB);
                expect(await bookTitles(a.page)).toEqual(
                    [bookA.title, bookB.title, "A2", "A3", "A4"].sort(),
                );
                expect(await bookTitles(b.page)).toEqual(
                    [bookA.title, bookB.title, "B1", "B3", "B5"].sort(),
                );
            },
        );

        await step(
            "User A checks A2 in: it is available, and its tile no longer shows the avatar",
            async () => {
                await clickBookTile(a.page, a2.id);
                await checkInWithComment(a.page, "Première version d'A2");
                await expect(statusPanel(a.page)).toContainText(
                    "This book is available for editing",
                );
                await expectTileAvatar(
                    a.page,
                    a2.id,
                    "",
                    "A2's tile should no longer show an avatar",
                );
            },
        );

        await step(
            "User B is told that A2 arrived; closing the dialog changes nothing",
            async () => {
                await expectTeamCollectionButton(
                    b,
                    "Updates Available",
                    "User B should be told that there are updates",
                );
                const dialog = await openTeamCollectionDialog(b.page);
                expect(await statusTabText(dialog)).toContain(
                    "A new book called 'A2' was added by a teammate.",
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
            "User B reloads from the dialog, and has A2, available",
            async () => {
                const dialog = await openTeamCollectionDialog(b.page);
                expect(await statusTabText(dialog)).toContain(
                    "A new book called 'A2' was added by a teammate.",
                );
                await clickAndFollowReload(b, dialog.locator("#reload"));
                expect(await bookTitles(b.page)).toContain("A2");
                await expectTileAvatar(b.page, a2.id, "");
                await clickBookTile(b.page, a2.id);
                await expect(statusPanel(b.page)).toContainText(
                    "This book is available for editing",
                );
            },
        );

        await step(
            "User A checks A2 out: User B, who has A2 selected, sees it checked out to User A",
            async () => {
                await clickBookTile(a.page, a2.id);
                await checkOutSelectedBook(a.page);
                await expectTileAvatar(a.page, a2.id, a.initial);
                await pollWhileBloomCatchesUp(
                    b.page,
                    () => tileAvatarText(b.page, a2.id),
                    a.initial,
                    "User B's tile of A2 should show User A's avatar",
                );
                await clickBookTile(b.page, a2.id);
                await expect(statusPanel(b.page)).toContainText(
                    `This book is checked out to ${kTestUser.firstName}`,
                );
                await expect(
                    bookPaneEditButton(b.page),
                    "User B should not be able to edit A2",
                ).toBeDisabled();
            },
        );

        await step(
            "User A deletes A2: User B, who has it selected, is told that its copy stays until a reload",
            async () => {
                await deleteBook(a, a2, bookA);
                await expectTeamCollectionButton(
                    b,
                    "Problems Encountered",
                    "User B should be told of a problem",
                );
                const dialog = await openTeamCollectionDialog(b.page);
                expect(await statusTabText(dialog)).toContain(
                    'One of your teammates has deleted the book "A2". Since this book is selected, your copy will not be deleted until you reload the collection.',
                );
                await clickAndFollowReload(b, dialog.locator("#reload"));
            },
        );

        await step(
            "After the reload, User B no longer has A2, and is told that it went to the Recycle Bin",
            async () => {
                expect(await bookTitles(b.page)).not.toContain("A2");
                // The case expects the button to say "Problems Encountered" until User B opens
                // the dialog. Since BL-16327 a reload marks its own messages as read, because its
                // progress dialog showed them, so that is not checked here.
                const dialog = await openTeamCollectionDialog(b.page);
                expect(await statusTabText(dialog)).toContain(
                    "Moving 'A2' to your recycle bin as it was deleted in the Team Collection.",
                );
                await closeTeamCollectionDialog(dialog);
                await expect(
                    teamCollectionButton(b.page),
                    "the Team Collection button should be back to normal",
                ).toHaveText("Team Collection");
                await clickBookTile(b.page, b1.id);
                await expect(statusPanel(b.page)).toContainText(
                    "This book is checked out to you",
                );
            },
        );

        await step(
            "User A checks A3 in; User B is told and reloads from the dialog, and has A3",
            async () => {
                await clickBookTile(a.page, a3.id);
                await checkInWithComment(a.page, "Première version d'A3");
                await expect(statusPanel(a.page)).toContainText(
                    "This book is available for editing",
                );
                await expectTileAvatar(a.page, a3.id, "");

                await expectTeamCollectionButton(
                    b,
                    "Updates Available",
                    "User B should be told that there are updates",
                );
                const dialog = await openTeamCollectionDialog(b.page);
                expect(await statusTabText(dialog)).toContain(
                    "A new book called 'A3' was added by a teammate.",
                );
                await expect(
                    dialog.locator("#reload"),
                    "the dialog should offer Reload Collection",
                ).toBeVisible();
                await clickAndFollowReload(b, dialog.locator("#reload"));
                expect(await bookTitles(b.page)).toContain("A3");
                await expectTileAvatar(b.page, a3.id, "");
            },
        );

        await step(
            "User A checks A3 out and deletes it: User B, with B1 selected, loses A3 silently",
            async () => {
                await clickBookTile(b.page, b1.id);
                await clickBookTile(a.page, a3.id);
                await checkOutSelectedBook(a.page);
                await expectTileAvatar(a.page, a3.id, a.initial);
                await pollWhileBloomCatchesUp(
                    b.page,
                    () => tileAvatarText(b.page, a3.id),
                    a.initial,
                    "User B's tile of A3 should show User A's avatar",
                );

                await deleteBook(a, a3, bookA);
                await pollWhileBloomCatchesUp(
                    b.page,
                    async () => (await bookTitles(b.page)).includes("A3"),
                    false,
                    "User B should no longer have A3",
                );
                await expect(
                    teamCollectionButton(b.page),
                    'User B should not be told of "Updates Available"',
                ).toHaveText("Team Collection");
                await expect(teamCollectionDialog(b.page)).toBeHidden();
                expect(
                    await isSelectedBookSaveable(b.page),
                    "User B should still have B1 selected and checked out",
                ).toBe(true);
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
