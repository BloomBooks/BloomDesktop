// Joining a Team Collection with a collection of the same name already on the computer, from
// "Joining and merging" and "Specific scenarios, continued" of the manual test.
//
// 1. User B already has a collection named like User A's Team Collection, with two books: one
//    with the same name as a book of the Team Collection but other contents, and one of B's own.
//    Opening the join file offers "Join and Merge". Joining puts B's clashing book in the Team
//    Collection's Lost and Found, says so in the Syncing Team Collection dialog, gives B the
//    team's version of the book, and adds B's own book to the Team Collection, which User A then
//    gets by reloading. A book that User A has not checked in yet does not reach B.
// 2. User B joins again from a collection whose only book has the same book id as the Team
//    Collection's book under another name, and no Team Collection status (BL-10799). Joining moves
//    it to Lost and Found, and says so.
//
// The two clashes are joined one at a time: with both in one collection, Bloom adds the copy
// under another name to the Team Collection instead (BL-17357).
//
// Automates the "Joining and merging" steps (Dokimion TC98) and part of the "Specific scenarios,
// continued" steps (Dokimion TC103) of the manual test "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { readZip } from "../helpers/bulkBloomPub";
import { listEditableBooks, type IBookInfo } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    copyBookFolder,
    deleteJoinedCollection,
    joinedCollectionFolder,
    startJoiningBloom,
    type IJoiningBloom,
} from "../helpers/joinTeamCollection";
import {
    bookTileAvatar,
    clickAndFollowReload,
    createTeamCollection,
    openTeamCollectionDialog,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";

// Joining makes the collection in Documents\Bloom under the Team Collection's name, so the name
// is one of this run's own.
const kCollectionName = `tc-join-merge-${process.pid}`;
const kMarker = "made by User B";
const kOwnBookName = "Book of User B";
const kDuplicateIdName = "Copy under another name";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

test("Joining with a collection of the same name merges them, and puts clashing books in Lost and Found [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(8 * 60 * 1000));
    const bFolder = joinedCollectionFolder(kCollectionName);
    expect(
        fs.existsSync(bFolder),
        `Sanity check: ${bFolder} is not there yet`,
    ).toBe(false);
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-merge-shared-"),
    );
    const staging = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-merge-b-"),
    );
    let joining: IJoiningBloom | undefined;
    const lostAndFound = () =>
        Path.join(
            teamCollectionFolderIn(chosenFolder, kCollectionName),
            "Lost and Found",
        );
    // User B's collection: a copy of User A's collection file and the books in `staging` named
    // `bookNames`.
    const makeUserBCollection = (bookNames: string[]) => {
        fs.mkdirSync(bFolder, { recursive: true });
        for (const file of fs.readdirSync(staging))
            if (file.endsWith(".bloomCollection") || bookNames.includes(file))
                fs.cpSync(Path.join(staging, file), Path.join(bFolder, file), {
                    recursive: true,
                });
    };
    // Open the join file, check that Bloom offers Join and Merge with User B's collection, and
    // press it.
    const joinAndMerge = async () => {
        joining = await startJoiningBloom(
            teamCollectionFolderIn(chosenFolder, kCollectionName),
        );
        const dialog = await joining.joinDialog();
        await expect(dialog.goOnButton).toHaveText(/^Join and Merge$/i);
        expect(dialog.text).toContain(
            "You already have a collection with this same name",
        );
        expect(dialog.text).toContain(bFolder);
        await dialog.goOnButton.click();
    };
    // For each book in Lost and Found, whether it is User B's version.
    const lostAndFoundBooksHaveMarker = () =>
        fs
            .readdirSync(lostAndFound())
            .sort()
            .map((file) =>
                readZip(fs.readFileSync(Path.join(lostAndFound(), file))).some(
                    (entry) =>
                        entry.name.endsWith(".htm") &&
                        entry.content.toString("utf8").includes(kMarker),
                ),
            );
    try {
        let shared: IBookInfo = (await step("User A makes a book", async () => {
            await makeBookFromTemplate(bloomApp.page, "Basic Book");
            await switchTab(bloomApp.page, "collection");
            const [book] = await listEditableBooks(bloomApp.page);
            return book;
        }))!;
        const sharedName = Path.basename(shared.folderPath);

        await step(
            "User B's books: one with the same name as A's and other contents, one of B's own, and one with A's book id under another name",
            async () => {
                const collectionFile = fs
                    .readdirSync(bloomApp.collectionDir)
                    .find((file) => file.endsWith(".bloomCollection"))!;
                fs.copyFileSync(
                    Path.join(bloomApp.collectionDir, collectionFile),
                    Path.join(staging, collectionFile),
                );
                copyBookFolder(shared.folderPath, staging, sharedName, {
                    marker: kMarker,
                });
                copyBookFolder(shared.folderPath, staging, kOwnBookName, {
                    newId: true,
                });
                copyBookFolder(shared.folderPath, staging, kDuplicateIdName, {
                    marker: kMarker,
                });
            },
        );

        const notCheckedIn = (await step(
            "User A makes it a Team Collection, then adds a book and does not check it in",
            async () => {
                await createTeamCollection(bloomApp, chosenFolder);
                await makeBookFromTemplate(bloomApp.page, "Basic Book");
                await switchTab(bloomApp.page, "collection");
                const books = await listEditableBooks(bloomApp.page);
                shared = books.find((book) => book.id === shared.id)!;
                return books.find((book) => book.id !== shared.id)!;
            },
        ))!;

        await step(
            "User B, with the book of the same name and B's own, opens the join file and presses Join and Merge",
            async () => {
                makeUserBCollection([sharedName, kOwnBookName]);
                await joinAndMerge();
            },
        );

        await step(
            "The Syncing Team Collection dialog says that B's version of A's book went to Lost and Found",
            async () => {
                const report =
                    await joining!.closeSyncDialogWithProblems(bFolder);
                expect(report.messages.join("\n")).toContain(
                    `Found different versions of '${sharedName}' in the local and team collections. The team version has been copied to the local collection, and the old local version to Lost and Found`,
                );
                expect(lostAndFoundBooksHaveMarker()).toEqual([true]);
            },
        );

        await step(
            "User B has the team's version of A's book and B's own book, none checked out, and not A's new book",
            async () => {
                const page = await joining!.followToCollection(bFolder);
                const books = await listEditableBooks(page);
                expect(
                    books.map((book) => Path.basename(book.folderPath)).sort(),
                ).toEqual([sharedName, kOwnBookName].sort());
                expect(books.map((book) => book.id)).not.toContain(
                    notCheckedIn.id,
                );
                const sharedFile = `${sharedName}/${sharedName}.htm`;
                const teamVersion = readZip(
                    fs.readFileSync(
                        Path.join(
                            teamCollectionFolderIn(
                                chosenFolder,
                                kCollectionName,
                            ),
                            "Books",
                            `${sharedName}.bloom`,
                        ),
                    ),
                ).find(
                    (entry) =>
                        entry.name === sharedFile ||
                        entry.name === `${sharedName}.htm`,
                );
                expect(
                    teamVersion,
                    "Sanity check: the team's version has its .htm",
                ).toBeDefined();
                expect(
                    fs.readFileSync(
                        Path.join(bFolder, sharedName, `${sharedName}.htm`),
                        "utf8",
                    ),
                    "User B's book of the same name should be replaced by the team's version",
                ).toBe(teamVersion!.content.toString("utf8"));
                for (const book of books)
                    await expect(bookTileAvatar(page, book.id)).toHaveCount(0);
            },
        );

        await step("User A gets User B's own book by reloading", async () => {
            await expect(teamCollectionButton(bloomApp.page)).toContainText(
                "Updates Available",
                { timeout: slowed(60000) },
            );
            const dialog = await openTeamCollectionDialog(bloomApp.page);
            const page = await clickAndFollowReload(
                bloomApp,
                dialog.locator("#reload"),
            );
            expect(
                (await listEditableBooks(page))
                    .map((book) => Path.basename(book.folderPath))
                    .sort(),
            ).toEqual(
                [
                    sharedName,
                    Path.basename(notCheckedIn.folderPath),
                    kOwnBookName,
                ].sort(),
            );
        });

        await step(
            "User B joins again from a collection whose only book has A's book id under another name (BL-10799)",
            async () => {
                await joining!.stop();
                joining = undefined;
                deleteJoinedCollection(bFolder);
                makeUserBCollection([kDuplicateIdName]);
                await joinAndMerge();
            },
        );

        await step(
            "Joining moves that book to Lost and Found, and says so",
            async () => {
                const report =
                    await joining!.closeSyncDialogWithProblems(bFolder);
                expect(report.messages.join("\n")).toContain(
                    `The book "${kDuplicateIdName}" was moved to Lost and Found, since it has the same ID as the book "${sharedName}" in the team collection.`,
                );
                expect(lostAndFoundBooksHaveMarker()).toEqual([true, true]);
                const page = await joining!.followToCollection(bFolder);
                expect(
                    (await listEditableBooks(page))
                        .map((book) => Path.basename(book.folderPath))
                        .sort(),
                ).toEqual([sharedName, kOwnBookName].sort());
            },
        );
    } finally {
        await joining?.stop();
        deleteJoinedCollection(bFolder);
        fs.rmSync(chosenFolder, { recursive: true, force: true });
        fs.rmSync(staging, { recursive: true, force: true });
    }
});
