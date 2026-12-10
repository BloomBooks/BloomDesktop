// Joining a Team Collection, from "Settings, creating and joining" of the manual test.
//
// User A makes a Team Collection of two books. Its shared folder holds what a teammate needs:
// the Books and Other folders and the file that joins it. User B opens that file, as a person
// does: Bloom shows the Join dialog, and once User B presses Join, Bloom opens the joined
// collection in Documents\Bloom with both books, none of them checked out.
//
// Automates part of the "Settings, creating and joining" steps (Dokimion TC97) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    bookPaneEditButton,
    clickBookTile,
    listEditableBooks,
} from "../helpers/collection";
import {
    cancelCollectionSettings,
    getCollectionSettingsCheckbox,
    getCollectionSettingsDialog,
    kEnterpriseSubscriptionCode,
    openCollectionSettings,
    showCollectionSettingsPage,
} from "../helpers/collectionSettings";
import { closeExplorerShowing } from "../helpers/fileExplorer";
import {
    deleteJoinedCollection,
    findPageShowing,
    isProcessRunning,
    joinedCollectionFolder,
    kJoinFileName,
    startJoiningBloom,
    type IJoiningBloom,
} from "../helpers/joinTeamCollection";
import {
    bookTileAvatar,
    createTeamCollection,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";

// Joining makes the collection in Documents\Bloom under the Team Collection's name, so the name
// is one of this run's own.
const kCollectionName = `tc-join-${process.pid}`;

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

test("A teammate joins a Team Collection by opening its join file [Test Case ID 809]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(6 * 60 * 1000));
    const joinedFolder = joinedCollectionFolder(kCollectionName);
    expect(
        fs.existsSync(joinedFolder),
        `Sanity check: ${joinedFolder} is not there yet`,
    ).toBe(false);
    // The long form of the temp folder: os.tmpdir() can be an 8.3 short path (C:\Users\RUNNER~1),
    // while File Explorer reports the paths of the items selected in it in their long form.
    const chosenFolder = fs.realpathSync.native(
        fs.mkdtempSync(Path.join(os.tmpdir(), "bloom-e2e-tc-join-shared-")),
    );
    let joining: IJoiningBloom | undefined;
    try {
        const sharedFolder = teamCollectionFolderIn(
            chosenFolder,
            kCollectionName,
        );
        await step("User A makes a Team Collection of two books", async () => {
            await makeBookFromTemplate(bloomApp.page, "Basic Book");
            await makeBookFromTemplate(bloomApp.page, "Basic Book");
            await switchTab(bloomApp.page, "collection");
            await createTeamCollection(bloomApp, chosenFolder);
            await expect(teamCollectionButton(bloomApp.page)).toContainText(
                "Team Collection",
            );
        });
        const books = await listEditableBooks(bloomApp.page);

        await step(
            "In Settings, Team Collections can no longer be turned off, and the link to the shared folder shows it in File Explorer",
            async () => {
                await openCollectionSettings(bloomApp.page);
                await showCollectionSettingsPage(bloomApp.page, "Experimental");
                // The checkbox stays disabled until Bloom has said what the subscription allows.
                await expect
                    .poll(() =>
                        getCollectionSettingsCheckbox(
                            bloomApp.page,
                            "Team Collections",
                        ),
                    )
                    .toEqual({ checked: true, enabled: false });
                await showCollectionSettingsPage(
                    bloomApp.page,
                    "Team Collection",
                );
                const link = getCollectionSettingsDialog(bloomApp.page).locator(
                    "a.directory-link",
                );
                await expect(link).toHaveText(sharedFolder);
                await link.click();
                // Bloom shows the folder that holds the shared folder, with the shared folder
                // selected.
                const explorer = await closeExplorerShowing(
                    sharedFolder,
                    slowed(60000),
                );
                expect(
                    explorer.selected.map((path) =>
                        Path.resolve(path).toLowerCase(),
                    ),
                ).toContain(Path.resolve(sharedFolder).toLowerCase());
                await cancelCollectionSettings(bloomApp.page);
            },
        );

        await step(
            "While another Bloom runs, opening the join file says to close Bloom first, and joins nothing",
            async () => {
                let blocked: IJoiningBloom | undefined;
                try {
                    blocked = await startJoiningBloom(sharedFolder, {
                        asIfAnotherBloomRuns: true,
                    });
                    const page = await findPageShowing(
                        blocked.browser,
                        "text=Please close Bloom before joining a Team Collection",
                    );
                    await page
                        .getByRole("button", { name: "Close", exact: true })
                        .click();
                    const pid = blocked.launched.bloomPid;
                    await expect
                        .poll(() => isProcessRunning(pid), {
                            message:
                                "Bloom should quit once the message is closed",
                        })
                        .toBe(false);
                } finally {
                    await blocked?.stop();
                }
                expect(fs.existsSync(joinedFolder)).toBe(false);
            },
        );

        await step(
            "The shared folder holds Books, Other and the join file, with each book in Books",
            async () => {
                expect(fs.readdirSync(sharedFolder).sort()).toEqual(
                    expect.arrayContaining(["Books", "Other", kJoinFileName]),
                );
                expect(
                    fs.readdirSync(Path.join(sharedFolder, "Books")).sort(),
                ).toEqual(
                    books
                        .map(
                            (book) => `${Path.basename(book.folderPath)}.bloom`,
                        )
                        .sort(),
                );
            },
        );

        await step("User B opens the join file and presses Join", async () => {
            joining = await startJoiningBloom(sharedFolder);
            const dialog = await joining.joinDialog();
            expect(dialog.title).toContain(kCollectionName);
            await expect(dialog.goOnButton).toHaveText(/^Join$/i);
            await dialog.goOnButton.click();
        });

        await step(
            "Bloom opens the joined collection, with both books and none checked out",
            async () => {
                const page = await joining!.followToCollection(joinedFolder);
                expect(
                    (await listEditableBooks(page))
                        .map((book) => book.id)
                        .sort(),
                ).toEqual(books.map((book) => book.id).sort());
                await expect(teamCollectionButton(page)).toContainText(
                    "Team Collection",
                );
                for (const book of books) {
                    await expect(bookTileAvatar(page, book.id)).toHaveCount(0);
                    await clickBookTile(page, book.id);
                    await expect(bookPaneEditButton(page)).toBeDisabled();
                }
            },
        );
    } finally {
        await joining?.stop();
        deleteJoinedCollection(joinedFolder);
        fs.rmSync(chosenFolder, { recursive: true, force: true });
    }
});
