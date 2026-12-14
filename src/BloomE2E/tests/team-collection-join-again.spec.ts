// Opening a Team Collection's join file again, before and after its shared folder moved, from the
// "Specific scenarios" of the manual test.
//
// - Opening the join file of a Team Collection that this computer has already joined offers
//   "Open", says the computer is already connected, and opens that collection (BL-9864).
// - Once the shared folder has moved, opening its join file says the collection appears to have
//   moved, and joining links the local collection to the new place. With no local collection,
//   it offers to set one up, as a first join does (BL-10183). A local collection that is not a
//   Team Collection, the fourth case of BL-10183, is "Join and Merge", in
//   team-collection-join-merge.spec.ts.
//
// Automates part of the "Specific scenarios" steps (Dokimion TC102 and TC103) of the manual test
// "Team Collections" (Test Case ID 809).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { listEditableBooks } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    deleteJoinedCollection,
    joinedCollectionFolder,
    startJoiningBloom,
    type IJoiningBloom,
} from "../helpers/joinTeamCollection";
import {
    createTeamCollection,
    teamCollectionButton,
    teamCollectionFolderIn,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";

// Joining makes the collection in Documents\Bloom under the Team Collection's name, so the name
// is one of this run's own.
const kCollectionName = `tc-join-again-${process.pid}`;

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

test("Opening a Team Collection's join file again opens the joined collection, and follows a moved shared folder [Test Case ID 809]", async ({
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
        Path.join(os.tmpdir(), "bloom-e2e-tc-again-shared-"),
    );
    const movedTo = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-again-moved-"),
    );
    const sharedFolder = teamCollectionFolderIn(chosenFolder, kCollectionName);
    const movedFolder = Path.join(movedTo, Path.basename(sharedFolder));
    let joining: IJoiningBloom | undefined;
    // Open the join file in `folder`, check what the Join dialog says, press its button, and
    // check that Bloom then has the book open, connected to the Team Collection.
    const openJoinFile = async (
        folder: string,
        button: RegExp,
        says: string,
        bookId: string,
    ) => {
        await joining?.stop();
        joining = await startJoiningBloom(folder);
        const dialog = await joining.joinDialog();
        await expect(dialog.goOnButton).toHaveText(button);
        expect(dialog.text).toContain(says);
        await dialog.goOnButton.click();
        const page = await joining.followToCollection(bFolder);
        expect((await listEditableBooks(page)).map((book) => book.id)).toEqual([
            bookId,
        ]);
        await expect(teamCollectionButton(page)).toContainText(
            "Team Collection",
        );
    };
    const linkedFolder = () =>
        fs
            .readFileSync(Path.join(bFolder, "TeamCollectionLink.txt"), "utf8")
            .trim();
    try {
        const book = await step(
            "User A makes a Team Collection of one book, and User B joins it",
            async () => {
                await makeBookFromTemplate(bloomApp.page, "Basic Book");
                await switchTab(bloomApp.page, "collection");
                await createTeamCollection(bloomApp, chosenFolder);
                const [made] = await listEditableBooks(bloomApp.page);
                await openJoinFile(
                    sharedFolder,
                    /^Join$/i,
                    "Bloom will set you up to work together with your team",
                    made.id,
                );
                return made;
            },
        );

        await step(
            "Opening the join file again offers Open, and opens the joined collection (BL-9864)",
            async () => {
                await openJoinFile(
                    sharedFolder,
                    /^Open$/i,
                    "This computer is already connected to this collection. Bloom will open it for you.",
                    book!.id,
                );
            },
        );

        await step(
            "Once the shared folder has moved, joining says so and links User B's collection to the new place (BL-10183)",
            async () => {
                await joining!.stop();
                joining = undefined;
                // User A's Bloom watches the shared folder, so it lets go of it for the move.
                await bloomApp.restart(() =>
                    fs.renameSync(sharedFolder, movedFolder),
                );
                await openJoinFile(
                    movedFolder,
                    /^Join$/i,
                    "This computer is already connected to this collection, which appears to have moved. Bloom will fix things up and open it for you.",
                    book!.id,
                );
                expect(Path.resolve(linkedFolder())).toBe(
                    Path.resolve(movedFolder),
                );
            },
        );

        await step(
            "With no local collection, joining the moved Team Collection sets one up (BL-10183)",
            async () => {
                await joining!.stop();
                joining = undefined;
                deleteJoinedCollection(bFolder);
                await openJoinFile(
                    movedFolder,
                    /^Join$/i,
                    "Bloom will set you up to work together with your team",
                    book!.id,
                );
                expect(Path.resolve(linkedFolder())).toBe(
                    Path.resolve(movedFolder),
                );
            },
        );
    } finally {
        await joining?.stop();
        deleteJoinedCollection(bFolder);
        fs.rmSync(chosenFolder, { recursive: true, force: true });
        fs.rmSync(movedTo, { recursive: true, force: true });
    }
});
