// Checking a book in to a Team Collection sends it to the rest of the team, so a book whose page
// layout has changed since Bloom last brought its pages up to date (it records level -1, as after a
// new page size or theme that Bloom has not yet caught up with) gets the page layout update first,
// behind the Update Book progress box, and only then is checked in. A book that records no such
// change is checked in straight away, with no progress box.
//
// The test makes a Team Collection of one book (which Bloom checks in), checks it out and in again
// with nothing changed, then makes the saved book record a layout change while Bloom is stopped,
// and checks it in once more. It reads the level from the copy in the Team Collection's folder, so
// it shows that the update ran before the book was sent, not merely at some point.

import * as fs from "node:fs";
import * as os from "node:os";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { setBookMeta } from "../helpers/bookHtml";
import { readZip } from "../helpers/bulkBloomPub";
import { clickBookTile, listEditableBooks } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getUpdateBookProgressCount,
    readPageLayoutUpdateLevel,
    startCountingUpdateBookProgress,
} from "../helpers/pageLayoutUpdate";
import {
    checkInSelectedBook,
    checkOutSelectedBook,
    createTeamCollection,
} from "../helpers/teamCollection";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

// Team Collections need a tier above Basic and their experimental feature.
test.use({
    collectionSpec: {
        name: "check-in-pages-up-to-date",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["team-collections"],
});

/**
 * The page layout update level that the copy of the book in the Team Collection's folder records:
 * the .bloom file named for the book's folder, somewhere under `sharedFolder`.
 */
function levelCheckedIn(sharedFolder: string, bookFolder: string): string {
    const fileName = `${Path.basename(bookFolder)}.bloom`;
    const found = (
        fs.readdirSync(sharedFolder, {
            recursive: true,
            encoding: "utf8",
        }) as string[]
    ).find((p) => Path.basename(p) === fileName);
    if (!found)
        throw new Error(`No ${fileName} in the Team Collection's folder.`);
    const htm = readZip(fs.readFileSync(Path.join(sharedFolder, found))).find(
        (e) => e.name.endsWith(".htm") && !e.name.includes("/"),
    );
    if (!htm) throw new Error(`${fileName} holds no book file.`);
    const html = htm.content.toString("utf8");
    const meta = /<meta\b[^>]*\bname="pageLayoutUpdateLevel"[^>]*>/.exec(html);
    const level = meta ? /\bcontent="([^"]*)"/.exec(meta[0]) : null;
    return level ? level[1] : "missing";
}

test("checking in a book whose page layout has changed brings its pages up to date first", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));
    const sharedFolder = fs.mkdtempSync(
        Path.join(os.tmpdir(), "bloom-e2e-tc-check-in-pages-"),
    );
    try {
        const bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await switchTab(page, "collection");
        const [book] = await listEditableBooks(page);
        const upToDate = readPageLayoutUpdateLevel(bookFolder);
        expect(
            upToDate,
            "Sanity check: a new book records the current level",
        ).toMatch(/^[1-9]\d*$/);

        let tcPage = page;
        await step(
            "Make the collection a Team Collection, which checks the book in",
            async () => {
                tcPage = await createTeamCollection(bloomApp, sharedFolder);
            },
        );

        await step(
            "A book with no layout change is checked in with no Update Book box",
            async () => {
                await clickBookTile(tcPage, book.id);
                await checkOutSelectedBook(tcPage);
                await startCountingUpdateBookProgress(tcPage);
                await checkInSelectedBook(tcPage);
                expect(
                    await getUpdateBookProgressCount(tcPage),
                    "Nothing about the book's layout changed, so it should go straight in",
                ).toBe(0);
            },
        );

        await step(
            "Check the book out, and make it record a layout change while Bloom is stopped",
            async () => {
                await checkOutSelectedBook(tcPage);
                tcPage = await bloomApp.restart(() =>
                    setBookMeta(bookFolder, "pageLayoutUpdateLevel", "-1"),
                );
                await switchTab(tcPage, "collection");
                await clickBookTile(tcPage, book.id);
                expect(
                    readPageLayoutUpdateLevel(bookFolder),
                    "Sanity check: the saved book records a layout change",
                ).toBe("-1");
            },
        );

        await step(
            "THE ACTION UNDER TEST: check in the book that records a layout change",
            async () => {
                await startCountingUpdateBookProgress(tcPage);
                await checkInSelectedBook(tcPage);
                expect(
                    await getUpdateBookProgressCount(tcPage),
                    "Bloom should bring the pages up to date, behind its Update Book box, before checking the book in",
                ).toBe(1);
                expect(
                    levelCheckedIn(sharedFolder, bookFolder),
                    "The copy the team gets should already be up to date",
                ).toBe(upToDate);
                expect(
                    readPageLayoutUpdateLevel(bookFolder),
                    "The book here should be up to date too",
                ).toBe(upToDate);
            },
        );
    } finally {
        fs.rmSync(sharedFolder, { recursive: true, force: true });
    }
});
