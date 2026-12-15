// A Basic Book can take every kind of page Bloom comes with. The Add Page dialog of a Basic Book
// offers the Basic Book's own pages first and then the pages of the other templates installed with
// Bloom (Arithmetic, Comic, Games, Sign Language, Special); this test adds each of them in turn
// through the dialog, and then checks that the saved book holds one page made from each. What the dialog must offer is read
// from the template files on disk.
// Automates the manual test "Basic Book Add All Pages" (Test Case ID 59).
//
// The dialog also lists templates the person has downloaded or made, which differ from machine to
// machine, so the test adds only the pages of the templates in Bloom's own installed folder.

import { expect, test } from "../fixtures/bloomTest";
import {
    addOfferedPages,
    expectSavedBookHoldsAddedPages,
    firstGroupInstalledPages,
    INSTALLED_TEMPLATES_WITH_PAGES,
    readInstalledTemplatePagesOffered,
} from "../helpers/addAllPages";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { slowed } from "../fixtures/slowMode";

// Canvas, the comic pages, the games and the book grid page need a subscription; without one the
// dialog shows a notice in place of its Add Page button for them.
test.use({
    collectionSpec: {
        name: "basic-book-add-all-pages",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BASIC_BOOK = "Basic Book";

test("every page of every template installed with Bloom can be added to a Basic Book [Test Case ID 59]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(900000));

    const bookFolder = await step("Make a Basic Book", () =>
        makeBookFromTemplate(page, BASIC_BOOK),
    );
    if (!bookFolder) throw new Error("No book was made.");

    const offer = await step(
        "Open Add Page and read the pages it offers",
        async () => {
            const offer = await readInstalledTemplatePagesOffered(
                page,
                INSTALLED_TEMPLATES_WITH_PAGES,
            );
            // The book's own template comes first: every one of the Basic Book's pages is in the
            // first group.
            expect(
                firstGroupInstalledPages(offer),
                `the first group in Add Page does not hold exactly ${BASIC_BOOK}'s pages`,
            ).toEqual(
                offer.expectedByTemplate[BASIC_BOOK].map(
                    (label) => `${BASIC_BOOK}: ${label}`,
                ),
            );
            return offer;
        },
    );
    if (!offer) throw new Error("No pages were read from Add Page.");

    const added = await addOfferedPages(page, step, offer.offered);
    await expectSavedBookHoldsAddedPages(page, step, bookFolder, added);
});
