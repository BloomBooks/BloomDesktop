// Two teammates checking books out and in of one Team Collection, each seeing the other's work. User A
// is the fixture's Bloom, which makes the Team Collection; User B is a second Bloom on the same
// computer whose collection is joined to it (helpers/teammate.ts), as a teammate's on another
// computer would be through a shared Dropbox folder.
//
// A checks out one book and B another: each sees who has which book, on its tile and in its
// status panel, and A cannot open B's book by double-clicking it. A changes its book's pages and
// checks it in with a comment in non-ASCII letters: B sees the book come free, is told to reload,
// and after reloading has A's version, with A's check-in and comment in the history. Then the same
// the other way round, B to A. Last, A checks B's book out again and finds the comment box empty.
//
// Automates the "Checking out and in" steps of the manual test "Team Collections" (Test Case ID
// 809, from Dokimion TC99).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import type { Locator, Page } from "@playwright/test";
import { describeProblems } from "../fixtures/problemDialogWatcher";
import {
    addPage,
    editBook,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { readPagesOnDisk } from "../helpers/bookHtml";
import { clickBookTile, listEditableBooks } from "../helpers/collection";
import type { IBookInfo } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    confirmRemovePageDialog,
    openRemovePageDialog,
} from "../helpers/pageList";
import {
    bookTileAvatar,
    checkInSelectedBook,
    checkOutSelectedBook,
    clickAndFollowReload,
    closeTeamCollectionDialog,
    createTeamCollection,
    kTestUser,
    openTeamCollectionDialog,
    pollWhileBloomCatchesUp,
    expectHistoryToStartWith,
    showSelectedBookHistory,
    showSelectedBookPreview,
    showTeamCollectionDialogTab,
    statusPanel,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import {
    copyWhatCanBeRead,
    kTeammateUser,
    startTeammate,
    type ITeammate,
} from "../helpers/teammate";
import { getTabs, switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-check-out-and-in";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

const kTextBoxes = ".bloom-translationGroup:not(.bloom-imageDescription)";

/**
 * Change a book the way a person does when they work on it: add pages, type on one, and remove
 * another, in the Edit tab. Leaves the Collections tab showing. Returns the text it typed.
 */
async function changeBookPages(
    page: Page,
    book: IBookInfo,
    text: string,
): Promise<void> {
    await editBook(page, book.folderPath);
    await addPage(page, "Basic Text & Image", 3);
    const pages = await getContentPages(page);
    await goToPage(page, pages[0].id);
    await typeInGroup(page, kTextBoxes, "en", text);
    await goToPage(page, pages[pages.length - 1].id);
    await openRemovePageDialog(page);
    await confirmRemovePageDialog(page);
    await switchTab(page, "collection");
}

/** The ids of a book's pages, in order, as its file on disk has them. */
async function pageIdsOnDisk(
    page: Page,
    bookFolder: string,
): Promise<string[]> {
    return (await readPagesOnDisk(page, bookFolder)).map((p) => p.id);
}

/** The text of a book's file on disk. */
function bookFileText(bookFolder: string): string {
    const name = fs
        .readdirSync(bookFolder)
        .find((file) => file.endsWith(".htm"));
    if (!name) throw new Error(`No .htm file in ${bookFolder}`);
    return fs.readFileSync(Path.join(bookFolder, name), "utf8");
}

/** The same book in the teammate's own collection folder. */
function teammatesCopy(teammate: ITeammate, book: IBookInfo): IBookInfo {
    return {
        ...book,
        folderPath: Path.join(
            teammate.collectionDir,
            Path.basename(book.folderPath),
        ),
    };
}

/**
 * What each Bloom shows of a book that one of them has checked out: the owner's avatar on the
 * tile in both, "checked out to you" with a Check in button in the owner's status panel, and
 * "checked out to <owner>" with no Check out button in the other's.
 */
async function expectCheckedOutTo(
    book: IBookInfo,
    owner: { page: Page; initial: string; name: string },
    other: { page: Page },
): Promise<void> {
    await expect(
        bookTileAvatar(owner.page, book.id),
        "the owner's tile should show the owner's avatar",
    ).toHaveText(owner.initial);
    await pollWhileBloomCatchesUp(
        other.page,
        async () =>
            (await bookTileAvatar(other.page, book.id).count())
                ? bookTileAvatar(other.page, book.id).innerText()
                : "",
        owner.initial,
        "the teammate's tile should show the owner's avatar",
    );

    await clickBookTile(owner.page, book.id);
    await expect(statusPanel(owner.page)).toContainText(
        "This book is checked out to you",
    );
    await expect(
        owner.page.locator("button.checkin-button"),
        "the owner should be offered Check in",
    ).toBeVisible();
    await expect(
        statusPanel(owner.page).locator(".sb-avatar"),
        "the owner's status panel should show the owner's avatar",
    ).toBeVisible();

    await clickBookTile(other.page, book.id);
    await expect(statusPanel(other.page)).toContainText(
        `This book is checked out to ${owner.name}`,
    );
    const lockedInfo = statusPanel(other.page).locator(".lockedInfo");
    await expect(lockedInfo).toContainText(
        `${owner.name} checked out this book on `,
    );
    // Bloom writes the date in the regional settings' short form, such as 12/5/2026 or
    // 05.12.26, so compare its numbers with today's day, month and year, in any order.
    const shownDate = (await lockedInfo.innerText())
        .trim()
        .replace(`${owner.name} checked out this book on `, "");
    const today = new Date();
    const year = today.getFullYear();
    const shownNumbers = (shownDate.match(/\d+/g) ?? []).map(Number);
    // A two-digit year stands for this year. (Only one number is the year, and replacing either
    // of two equal numbers gives the same set.)
    const twoDigitYear = shownNumbers.indexOf(year % 100);
    if (!shownNumbers.includes(year) && twoDigitYear >= 0)
        shownNumbers[twoDigitYear] = year;
    const byValue = (a: number, b: number) => a - b;
    expect(
        shownNumbers.sort(byValue),
        `the teammate should be told that the book was checked out today (shown: ${shownDate})`,
    ).toEqual([today.getDate(), today.getMonth() + 1, year].sort(byValue));
    await expect(
        other.page.locator("button.checkout-button"),
        "the teammate should not be offered Check out",
    ).toHaveCount(0);
}

/** Type a comment in "What changes did you make?" and wait until Bloom has it. */
async function typeCheckInComment(page: Page, comment: string): Promise<void> {
    const box = statusPanel(page).locator("input[type=text]");
    await expect(box).toBeVisible();
    const posted = page.waitForResponse(
        (response) =>
            response.url().includes("teamCollection/checkinMessage") &&
            response.request().postData() === comment,
    );
    await box.fill(comment);
    await posted;
}

/**
 * Check, in the Bloom that did NOT change `book`, what it shows once the other checked it in:
 * the avatar gone, and a status panel that asks for a reload.
 *
 * The case also expects "Updates Available" in the top bar. In a Team Collection in a folder,
 * Bloom never says so for a teammate's check-in (BL-17354), so this does not check it yet.
 */
async function expectTeammateCheckInNoticed(
    page: Page,
    book: IBookInfo,
): Promise<void> {
    await pollWhileBloomCatchesUp(
        page,
        () => bookTileAvatar(page, book.id).count(),
        0,
        "the avatar should leave the tile once the book is checked in",
    );
    await clickBookTile(page, book.id);
    await expect(statusPanel(page)).toContainText(
        "The Team Collection folder received a changed version of the book you have selected.",
    );
    await expect(page.locator("button.reload-button")).toBeVisible();
}

/** A history table's newest row should be the check-in that `who` made, with its comment. */
async function expectCheckInFirst(
    table: Locator,
    who: string,
    comment: string,
    message: string,
): Promise<void> {
    await expectHistoryToStartWith(
        table,
        { who, what: "Check In", comment },
        message,
    );
}

test("two teammates see each other's check-outs and check-ins, and get each other's changes [Test Case ID 809]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(15 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-checkout-"),
    );
    let teammate: ITeammate | undefined;
    let passed = false;
    try {
        await step("User A makes two books and a Team Collection", async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await makeBookFromTemplate(page, "Basic Book");
            await switchTab(page, "collection");
            await createTeamCollection(bloomApp, chosenFolder);
        });
        await step("User B joins the Team Collection", async () => {
            teammate = await startTeammate(
                teamCollectionFolderIn(chosenFolder, kCollectionName),
                { name: kCollectionName, languages: ["en"] },
                { experimentalFeatures: ["team-collections"] },
            );
        });
        const b = teammate!;
        const [bookA, bookB] = await listEditableBooks(bloomApp.page);
        expect(
            (await listEditableBooks(b.page)).map((book) => book.id).sort(),
            "Sanity check: User B has both books",
        ).toEqual([bookA.id, bookB.id].sort());
        // A Bloom with no book selected does not refresh its tiles when a teammate checks a book
        // out or in (BL-17355), so User B selects one first, as a person at work would have.
        await clickBookTile(b.page, bookB.id);
        const userA = {
            page: bloomApp.page,
            initial: kTestUser.firstName[0],
            name: `${kTestUser.firstName} ${kTestUser.surname}`,
        };
        const userB = {
            page: b.page,
            initial: kTeammateUser.firstName[0],
            name: `${kTeammateUser.firstName} ${kTeammateUser.surname}`,
        };

        await step("User A checks out BOOK-A; both see it", async () => {
            await clickBookTile(bloomApp.page, bookA.id);
            await checkOutSelectedBook(bloomApp.page);
            await expectCheckedOutTo(bookA, userA, userB);
        });

        await step("User B checks out BOOK-B; both see it", async () => {
            await clickBookTile(b.page, bookB.id);
            await checkOutSelectedBook(b.page);
            await expectCheckedOutTo(bookB, userB, userA);
        });

        await step(
            "User A double-clicks BOOK-B and stays in the Collections tab",
            async () => {
                const tile = bloomApp.page.locator(
                    `[data-book-id="${bookB.id}"] .bookButton`,
                );
                const answered = bloomApp.page.waitForResponse((response) =>
                    response.url().includes("collections/selectAndEditBook"),
                );
                await tile.dblclick();
                await answered;
                expect(
                    (await getTabs(bloomApp.page)).tabStates.collection,
                    "Bloom should not open a book checked out to a teammate",
                ).toBe("active");
            },
        );

        await step(
            "Each user's book shows its check-out in its history",
            async () => {
                for (const [app, book, who, name] of [
                    [bloomApp.page, bookA, kTestUser.firstName, "BOOK-A"],
                    [b.page, bookB, kTeammateUser.firstName, "BOOK-B"],
                ] as const) {
                    await clickBookTile(app, book.id);
                    await expectHistoryToStartWith(
                        await showSelectedBookHistory(app),
                        { who, what: "Check Out" },
                        `${name}'s history should start with its check-out`,
                    );
                    await showSelectedBookPreview(app);
                }
            },
        );

        const commentA =
            "Änderungen: Seiten ergänzt, gelöscht und geändert — ŝanĝoj";
        const textA = "Teksto de Uzanto A: ĉiuj ŝanĝoj";
        await step("User A changes BOOK-A and checks it in", async () => {
            await changeBookPages(bloomApp.page, bookA, textA);
            await clickBookTile(bloomApp.page, bookA.id);
            await typeCheckInComment(bloomApp.page, commentA);
            await checkInSelectedBook(bloomApp.page);
        });

        await step(
            "User B sees BOOK-A come free and is asked to reload",
            async () => {
                await expectTeammateCheckInNoticed(b.page, bookA);
            },
        );

        await step(
            "User B reloads, and has User A's BOOK-A with its check-in comment",
            async () => {
                await clickAndFollowReload(
                    b,
                    b.page.locator("button.reload-button"),
                );
                const bBookA = teammatesCopy(b, bookA).folderPath;
                expect(
                    await pageIdsOnDisk(b.page, bBookA),
                    "User B's BOOK-A should have the pages User A left it with",
                ).toEqual(await pageIdsOnDisk(bloomApp.page, bookA.folderPath));
                expect(
                    bookFileText(bBookA),
                    "User B's BOOK-A should have what User A typed",
                ).toContain(textA);
                await clickBookTile(b.page, bookA.id);
                await expect(statusPanel(b.page)).toContainText(
                    "This book is available for editing",
                );
                const dialog = await openTeamCollectionDialog(b.page);
                await showTeamCollectionDialogTab(dialog, "History");
                await expectCheckInFirst(
                    dialog.locator("table"),
                    kTestUser.firstName,
                    commentA,
                    "User B's Team Collection history should start with User A's check-in",
                );
                await closeTeamCollectionDialog(dialog);
            },
        );

        const commentB = "Ŝanĝoj de B: paĝoj aldonitaj, forigitaj kaj ŝanĝitaj";
        const textB = "Texte de l'utilisateur B : éèêë";
        await step("User B changes BOOK-B and checks it in", async () => {
            await changeBookPages(b.page, teammatesCopy(b, bookB), textB);
            await clickBookTile(b.page, bookB.id);
            await typeCheckInComment(b.page, commentB);
            await checkInSelectedBook(b.page);
        });

        await step(
            "User A sees BOOK-B come free and is asked to reload",
            async () => {
                await expectTeammateCheckInNoticed(bloomApp.page, bookB);
            },
        );

        await step("User A reloads, and has User B's BOOK-B", async () => {
            // The case reloads here with the Team Collection dialog's Reload Collection, which
            // Bloom offers only once it has said "Updates Available" (BL-17354), so User A
            // reloads from the status panel, as User B did.
            await clickAndFollowReload(
                bloomApp,
                bloomApp.page.locator("button.reload-button"),
            );
            const bBookB = teammatesCopy(b, bookB).folderPath;
            expect(
                await pageIdsOnDisk(bloomApp.page, bookB.folderPath),
                "User A's BOOK-B should have the pages User B left it with",
            ).toEqual(await pageIdsOnDisk(b.page, bBookB));
            expect(
                bookFileText(bookB.folderPath),
                "User A's BOOK-B should have what User B typed",
            ).toContain(textB);
        });

        await step(
            "User A sees User B's check-in and comment in BOOK-B's history and the collection's",
            async () => {
                await clickBookTile(bloomApp.page, bookB.id);
                await expectCheckInFirst(
                    await showSelectedBookHistory(bloomApp.page),
                    kTeammateUser.firstName,
                    commentB,
                    "BOOK-B's history should start with User B's check-in",
                );
                await showSelectedBookPreview(bloomApp.page);
                const dialog = await openTeamCollectionDialog(bloomApp.page);
                await showTeamCollectionDialogTab(dialog, "History");
                await expectCheckInFirst(
                    dialog.locator("table"),
                    kTeammateUser.firstName,
                    commentB,
                    "User A's Team Collection history should start with User B's check-in",
                );
                await closeTeamCollectionDialog(dialog);
            },
        );

        await step(
            "User A checks out BOOK-B, and the comment box is empty",
            async () => {
                await clickBookTile(bloomApp.page, bookB.id);
                await checkOutSelectedBook(bloomApp.page);
                await expect(
                    statusPanel(bloomApp.page).locator("input[type=text]"),
                    "What changes did you make? should not keep User B's comment",
                ).toHaveValue("");
            },
        );
        passed = true;
    } finally {
        // On a failure, keep what explains a transfer that went wrong: User B's log and
        // collection, and the shared folder (the fixture keeps only User A's).
        const evidenceDir = passed
            ? undefined
            : test.info().outputPath("teammate");
        if (evidenceDir)
            copyWhatCanBeRead(
                chosenFolder,
                Path.join(evidenceDir, "shared-folder"),
            );
        const problems = (await teammate?.stop(evidenceDir)) ?? [];
        fs.rmSync(chosenFolder, { recursive: true, force: true });
        if (problems.length > 0) {
            const description = `User B's Bloom: ${describeProblems(problems)}`;
            // A test that already failed keeps its own error; the problems go with it.
            if (passed) throw new Error(description);
            console.error(description);
        }
    }
});
