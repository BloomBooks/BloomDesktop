// Checks the language of the cells of a table inserted into the text of a text box (BL-17178): a
// table in the second language's text has cells in that language, not in the collection's first
// language as every other new table cell is, and so do the cells of a row added to it later. They
// keep that language when the page is rebuilt.
//
// A file of its own because it needs a collection with two languages, and the collection is set
// for a whole file (tables-in-text.spec.ts has the other tests of tables in text).

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { addRowFromMenu, getLanguagesOfEveryCell } from "../helpers/tables";
import { insertTableInTextAfter } from "../helpers/tablesInText";

// Tables need a subscription and the experimental Tables feature, as for the other table tests.
test.use({
    collectionSpec: {
        name: "tables-in-text-languages",
        languages: ["en", "fr"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

const GROUP = ".bloom-translationGroup";

test("A table inserted into the second language's text has cells in that language, also in a row added later", async ({
    page,
    step,
}) => {
    test.setTimeout(300000);
    await step(
        "Make a page that shows English and French, and insert a table into the French text",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Just Text");
            await goToPage(page, (await getContentPages(page))[0].id);
            await setContentLanguages(page, ["en", "fr"]);
            await typeInGroup(
                page,
                GROUP,
                "fr",
                "Le martin-pêcheur attend. Il voit un poisson.",
            );
            await insertTableInTextAfter(page, GROUP, "fr", "attend.");
        },
    );
    const twoRows = [["fr"], ["fr"], ["fr"], ["fr"]];
    expect(await getLanguagesOfEveryCell(page)).toEqual(twoRows);

    await step("Add a row from the row menu", async () =>
        addRowFromMenu(page, "to the table in the French text"),
    );
    const threeRows = [...twoRows, ["fr"], ["fr"]];
    expect(await getLanguagesOfEveryCell(page)).toEqual(threeRows);

    await step("Leave the page and come back", async () =>
        reloadPageBeingEdited(page),
    );
    expect(await getLanguagesOfEveryCell(page)).toEqual(threeRows);
});
