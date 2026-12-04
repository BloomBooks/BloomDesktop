// Looking at every page of a book in the Edit tab, without editing anything, must not change how
// the book looks, nor rewrite any page of it.
//
// Each reference book (helpers/referenceBooks.ts) is kept in bloom-testing-inputs as Bloom leaves
// it once a visit changes nothing more. The test shows the book as stored, straight from the file,
// visits every page, and shows the saved file again the same way. A page that looks different,
// allowing for a move of a pixel or two, or that was written at all, fails the test, and its
// before and after images (and HTML, when it was written) are kept in the test's output folder.
//
// A failure is for a person to judge: a bug to fix, or a change that was meant or does not
// matter. In the latter case, update the reference books: run this file with
// BLOOM_E2E_UPDATE_REFERENCE_BOOKS=1 and BLOOM_TESTING_INPUTS_DIR naming a bloom-testing-inputs
// checkout. Each book is then visited until a visit changes nothing, written back into the
// checkout, and the output folder's "review" folder shows each page that differs from the book
// as it was stored, for the PR there. A book that does not settle within kMaxSettlingRounds visits
// fails, since that is a bug in itself: some page changes on every visit.
//
// Books are added with tests/reference-books-add.manual.ts.

import * as fs from "node:fs";
import * as Path from "node:path";
import { getSourceCollectionsRoot } from "../fixtures/launchBloom";
import { expect, test } from "../fixtures/bloomTest";
import {
    compareStoredBooks,
    findOnlyBookFolder,
    listReferenceCollections,
    openReferenceCollection,
    renderStoredBook,
    replaceReferenceBook,
    saveDifferences,
    visitEveryPage,
} from "../helpers/referenceBooks";

const kUpdating = !!process.env.BLOOM_E2E_UPDATE_REFERENCE_BOOKS;

/** How many visits a book may take to settle when the reference books are updated. */
const kMaxSettlingRounds = 8;

// Each test makes this collection into a copy of its reference collection (openReferenceCollection).
test.use({
    collectionSpec: { name: "reference-books", languages: ["en"] },
});

for (const collection of listReferenceCollections()) {
    test(`visiting every page of the book in ${collection} changes nothing`, async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(kUpdating ? 1800000 : 600000);
        await step(`Open ${collection}`, () =>
            openReferenceCollection(bloomApp, collection),
        );
        const page = bloomApp.page;
        const storedCollection = Path.join(
            getSourceCollectionsRoot(),
            collection,
        );
        const before = await step("Show the book as it is stored", () =>
            renderStoredBook(page, findOnlyBookFolder(storedCollection)),
        );
        await step("Visit every page in the Edit tab", () =>
            visitEveryPage(page, findOnlyBookFolder(bloomApp.collectionDir)),
        );
        const after = await step("Show the book as Bloom saved it", () =>
            renderStoredBook(page, findOnlyBookFolder(bloomApp.collectionDir)),
        );
        if (!before || !after)
            throw new Error(
                "The book was not shown before and after the visit.",
            );
        const differences = await compareStoredBooks(page, before, after);

        if (!kUpdating) {
            const lines = saveDifferences(
                test.info().outputPath("differences"),
                before,
                after,
                differences,
            );
            expect(
                lines,
                "A visit to every page changed the reference book. Compare the before and after " +
                    "images in the test's 'differences' output folder; if the change is not a bug, " +
                    "update the reference books (see the top of this file).",
            ).toEqual([]);
            return;
        }

        await step("Update the reference book", async () => {
            expect(
                process.env.BLOOM_TESTING_INPUTS_DIR,
                "Updating the reference books writes them into a bloom-testing-inputs checkout, " +
                    "which BLOOM_TESTING_INPUTS_DIR must name.",
            ).toBeTruthy();
            let previous = before;
            let settled = after;
            let round = 1;
            let lastChanges = differences;
            while (lastChanges.length > 0) {
                if (round >= kMaxSettlingRounds) {
                    const lines = saveDifferences(
                        test.info().outputPath("not-settling"),
                        previous,
                        settled,
                        lastChanges,
                    );
                    throw new Error(
                        `The book in ${collection} still changed on visit ${round}, so it has no ` +
                            `settled state to keep:\n${lines.join("\n")}`,
                    );
                }
                previous = settled;
                // Each visit in a Bloom started afresh, as the test's own visit is: Bloom does more
                // when it first opens a book in a session than when it opens it again, so a book
                // settled within one session can still change when the test opens it.
                await bloomApp.restart();
                await visitEveryPage(
                    bloomApp.page,
                    findOnlyBookFolder(bloomApp.collectionDir),
                );
                settled = await renderStoredBook(
                    bloomApp.page,
                    findOnlyBookFolder(bloomApp.collectionDir),
                );
                lastChanges = await compareStoredBooks(
                    bloomApp.page,
                    previous,
                    settled,
                );
                round++;
            }
            const review = saveDifferences(
                test.info().outputPath("review"),
                before,
                settled,
                await compareStoredBooks(bloomApp.page, before, settled),
            );
            fs.writeFileSync(
                test.info().outputPath("review", "review.txt"),
                `${collection}: settled after ${round} visit(s). Pages that differ from the book as it was stored:\n` +
                    (review.join("\n") || "(none)") +
                    "\n",
            );
            replaceReferenceBook(
                findOnlyBookFolder(bloomApp.collectionDir),
                storedCollection,
            );
        });
    });
}
