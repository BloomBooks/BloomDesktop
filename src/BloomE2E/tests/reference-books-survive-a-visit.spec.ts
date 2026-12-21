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
// checkout. Each book is then visited until a visit changes nothing and written back into the
// checkout, and the output folder's "review" folder shows each page that differs from the book as
// it was stored, for the PR there (settleReferenceBook).
//
// Books are added with tests/reference-books-add.manual.ts.

import * as Path from "node:path";
import { getSourceCollectionsRoot } from "../fixtures/launchBloom";
import { expect, test } from "../fixtures/bloomTest";
import {
    compareStoredBooks,
    findOnlyBookFolder,
    listReferenceCollections,
    openReferenceCollection,
    renderStoredBook,
    saveDifferences,
    settleReferenceBook,
    visitEveryPage,
} from "../helpers/referenceBooks";

const kUpdating = process.env.BLOOM_E2E_UPDATE_REFERENCE_BOOKS === "1";

// Each test makes this collection into a copy of its reference collection (openReferenceCollection).
test.use({
    collectionSpec: { name: "reference-books", languages: ["en"] },
});

// Reference collections whose test does not run, because a visit is known to change the book.
// visit-gradient-bubbles: a visit changes how its gradient bubbles look (BL-17564) until PR 8903
// fixes how Bloom saves gradient bubbles.
const kSkippedCollections = new Set(["visit-gradient-bubbles"]);

for (const collection of listReferenceCollections()) {
    if (kSkippedCollections.has(collection)) continue;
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
        // Looked up each time: Bloom can rename the folder after the book's title.
        const bookFolder = () => findOnlyBookFolder(bloomApp.collectionDir);
        const before = await step("Show the book as it is stored", () =>
            renderStoredBook(
                page,
                bookFolder(),
                findOnlyBookFolder(storedCollection),
            ),
        );
        await step("Visit every page in the Edit tab", () =>
            visitEveryPage(page, bookFolder()),
        );
        const after = await step("Show the book as Bloom saved it", () =>
            renderStoredBook(page, bookFolder()),
        );
        if (!before || !after)
            throw new Error(
                "The book was not shown before and after the visit.",
            );

        if (kUpdating) {
            expect(
                process.env.BLOOM_TESTING_INPUTS_DIR,
                "Updating the reference books writes them into a bloom-testing-inputs checkout, " +
                    "which BLOOM_TESTING_INPUTS_DIR must name.",
            ).toBeTruthy();
            await step("Settle the book and write it back", () =>
                settleReferenceBook(
                    bloomApp,
                    storedCollection,
                    before,
                    after,
                    test.info().outputPath(),
                ),
            );
            return;
        }

        const lines = saveDifferences(
            test.info().outputPath("differences"),
            before,
            after,
            await compareStoredBooks(page, before, after),
        );
        expect(
            lines,
            "A visit to every page changed the reference book. Compare the before and after " +
                "images in the test's 'differences' output folder; if the change is not a bug, " +
                "update the reference books (see the top of this file).",
        ).toEqual([]);
    });
}
