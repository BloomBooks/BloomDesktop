// A teammate's check-out and check-in show on the book tiles of a Bloom that has no book selected.
// User A is the fixture's Bloom, which makes the Team Collection; User B is a second Bloom on the
// same computer whose collection is joined to it (helpers/teammate.ts). User B stays on the
// Collections tab with no book selected, as Bloom leaves it right after joining, while User A
// checks a book out and then in again.
//
// On master this fails: WorkspaceView.HandleBookStatusChange returns before it tells the tiles to
// reload when no book is selected, so User B's tile never shows User A's avatar (BL-17355).

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import type { Page } from "@playwright/test";
import { clickBookTile, getSelectedBookId } from "../helpers/collection";
import type { IBookInfo } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    bookTileAvatar,
    checkInSelectedBook,
    checkOutSelectedBook,
    kTestUser,
    pollWhileBloomCatchesUp,
} from "../helpers/teamCollection";
import {
    makeTeamCollectionWithTeammate,
    stopTeammateAfterTest,
    type ITeammate,
} from "../helpers/teammate";
import { slowed } from "../fixtures/slowMode";

const kCollectionName = "tc-tiles-without-selection";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: kCollectionName,
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

/** The text of the avatar on `bookId`'s tile, or "" when the tile shows none. */
async function tileAvatarText(page: Page, bookId: string): Promise<string> {
    return (await bookTileAvatar(page, bookId).count())
        ? bookTileAvatar(page, bookId).innerText()
        : "";
}

test("a teammate's check-out and check-in show on the tiles of a Bloom with no book selected", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(10 * 60 * 1000));
    const chosenFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-noselect-"),
    );
    let teammate: ITeammate | undefined;
    let bookA!: IBookInfo;
    let passed = false;
    try {
        await step(
            "User A makes two books and a Team Collection, and User B joins it",
            async () => {
                ({ teammate, bookA } = await makeTeamCollectionWithTeammate(
                    bloomApp,
                    chosenFolder,
                    kCollectionName,
                    test.info().outputPath("teammate"),
                    { teammateSelectsABook: false },
                ));
            },
        );
        const b = teammate!;
        expect(
            await getSelectedBookId(b.page),
            "Sanity check: User B has no book selected",
        ).toBeUndefined();

        await step(
            "User A checks out BOOK-A; User B's tile shows User A's avatar",
            async () => {
                await clickBookTile(bloomApp.page, bookA.id);
                await checkOutSelectedBook(bloomApp.page);
                await pollWhileBloomCatchesUp(
                    b.page,
                    () => tileAvatarText(b.page, bookA.id),
                    kTestUser.firstName[0],
                    "User B's tile of BOOK-A should show User A's avatar, with no book selected in User B's Bloom",
                );
            },
        );

        await step(
            "User A checks BOOK-A in; the avatar leaves User B's tile",
            async () => {
                await checkInSelectedBook(bloomApp.page);
                await pollWhileBloomCatchesUp(
                    b.page,
                    () => bookTileAvatar(b.page, bookA.id).count(),
                    0,
                    "User B's tile of BOOK-A should lose User A's avatar once the book is checked in",
                );
            },
        );
        expect(
            await getSelectedBookId(b.page),
            "Sanity check: User B still has no book selected",
        ).toBeUndefined();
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
