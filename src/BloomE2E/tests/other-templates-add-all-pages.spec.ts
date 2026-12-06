// A book made from any template other than the Basic Book can take every kind of page. For each
// such template, this test makes a book from it, checks that its Add Page dialog offers its own
// template's pages first and every page of the other templates installed with Bloom (read from
// the template files on disk), and then adds, through the dialog, every page of the book's own
// template and the first page of each other installed template, and checks that the saved book
// holds one page made from each.
// Automates the manual test "Other Templates Add All Pages" (Test Case ID 61), whose one step is
// "Other books: ensure you can add all different pages". "Basic Book Add All Pages" (Test Case ID
// 59, basic-book-add-all-pages.spec.ts) adds every page of every installed template to a Basic
// Book; adding all of them again to each of ten more books would take most of an hour, so here a
// book takes all of its own template's pages and one page from each of the others.
//
// Not covered: Wall Calendar. Making a book from it opens its WinForms setup dialog
// (Edit/ConfigurationDialog.cs), which the browser's debugging port cannot see.

import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import {
    addOfferedPages,
    expectSavedBookHoldsAddedPages,
    firstGroupInstalledPages,
    INSTALLED_TEMPLATES_WITH_PAGES,
    type IOfferedPage,
    readInstalledTemplatePagesOffered,
} from "../helpers/addAllPages";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { slowed } from "../fixtures/slowMode";

// Canvas, the comic pages, the games and the book grid page need a subscription; without one the
// dialog shows a notice in place of its Add Page button for them.
test.use({
    collectionSpec: {
        name: "other-templates-add-all-pages",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

// Each template that Bloom lists under Templates in Sources For New Books, other than the Basic
// Book and Wall Calendar, with the template whose pages its books get first in Add Page: its own,
// or the Basic Book's for a template that has no pages of its own to add.
const OTHER_TEMPLATES: { template: string; ownPagesFrom: string }[] = [
    { template: "Arithmetic Template", ownPagesFrom: "Arithmetic Template" },
    { template: "Big Book", ownPagesFrom: "Big Book" },
    { template: "Decodable Reader", ownPagesFrom: "Basic Book" },
    { template: "Digital Comic Book", ownPagesFrom: "Digital Comic Book" },
    { template: "eBook", ownPagesFrom: "Basic Book" },
    { template: "Leveled Reader", ownPagesFrom: "Basic Book" },
    { template: "Paper Comic Book", ownPagesFrom: "Paper Comic Book" },
    { template: "Playground", ownPagesFrom: "Basic Book" },
    { template: "Sign Language", ownPagesFrom: "Sign Language" },
    { template: "Template Starter", ownPagesFrom: "Basic Book" },
];

for (const { template, ownPagesFrom } of OTHER_TEMPLATES) {
    test(`every page of its own template, and a page of each other template, can be added to a book made from ${template} [Test Case ID 61]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(600000));

        const bookFolder = await step(`Make a book from ${template}`, () =>
            makeBookFromTemplate(page, template),
        );
        if (!bookFolder) throw new Error("No book was made.");

        const pagesToAdd = await step(
            "Open Add Page and read the pages it offers",
            async () => {
                const offer = await readInstalledTemplatePagesOffered(page, [
                    ...INSTALLED_TEMPLATES_WITH_PAGES,
                    ownPagesFrom,
                ]);
                expect(
                    firstGroupInstalledPages(offer),
                    `the first group in Add Page does not hold exactly ${ownPagesFrom}'s pages`,
                ).toEqual(
                    offer.expectedByTemplate[ownPagesFrom].map(
                        (label) => `${ownPagesFrom}: ${label}`,
                    ),
                );
                // All of the book's own template's pages, then the first page of each other
                // installed template, in the dialog's order.
                const isOwn = (o: IOfferedPage) =>
                    Path.basename(o.templateBookFolder) === ownPagesFrom;
                const firstOfOthers = offer.offered.filter(
                    (o, i, all) =>
                        !isOwn(o) &&
                        all.findIndex(
                            (other) =>
                                other.templateBookFolder ===
                                o.templateBookFolder,
                        ) === i,
                );
                return [...offer.offered.filter(isOwn), ...firstOfOthers];
            },
        );
        if (!pagesToAdd) throw new Error("No pages were read from Add Page.");

        const added = await addOfferedPages(page, step, pagesToAdd);
        await expectSavedBookHoldsAddedPages(page, step, bookFolder, added);
    });
}
