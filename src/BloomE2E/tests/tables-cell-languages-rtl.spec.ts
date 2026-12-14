// A right-to-left language ticked for a table's text cell (BL-17105). The cell gets a new box for
// that language at once, without a page load, and the box has to run right to left from the start.
//
// A file of its own because the collection needs a right-to-left language, and a collection is
// fixed for a whole file. See tables-cell-languages.spec.ts for the rest of the feature, and
// tables-core.spec.ts for why the collection is given its subscription and experiment this way.

import { expect, test } from "../fixtures/bloomTest";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseAlignment,
    closeFormatDialog,
    openFormatDialog,
    showFormatDialogTab,
} from "../helpers/formatDialog";
import {
    cellTextBox,
    clickCell,
    clickCellText,
    clickTableMenuCommand,
    getCellLanguages,
    getCellTextSide,
    getTableShape,
    getCellTextDirection,
    makeBookWithTableOnCanvasPage,
    openTableMenu,
    toggleCellLanguageInCellMenu,
    typeInCell,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-cell-languages-rtl",
        languages: ["en", "ar"],
        rightToLeftLanguages: ["ar"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test("a right-to-left language ticked for a cell runs right to left before the page is loaded again", async ({
    page,
    step,
}) => {
    // This test also pays for launching Bloom and making the book.
    test.setTimeout(slowed(300000));
    await step("Make a book with a table on a Canvas page", async () => {
        await makeBookWithTableOnCanvasPage(page, ["en"]);
        expect(await getCellLanguages(page, 0, 0)).toEqual(["en"]);
        expect(await getCellTextDirection(page, 0, 0, "en")).toBe("ltr");
    });

    await step("Tick L2, which is Arabic, in a cell's menu", async () => {
        await toggleCellLanguageInCellMenu(page, 0, 0, "L2");
        expect(await getCellLanguages(page, 0, 0)).toEqual(["en", "ar"]);
    });

    await step("Check the Arabic box runs right to left", async () => {
        expect(
            await getCellTextDirection(page, 0, 0, "ar"),
            "The new Arabic box should run right to left as soon as it appears.",
        ).toBe("rtl");
        expect(
            await getCellTextDirection(page, 0, 0, "en"),
            "The English box beside it should still run left to right.",
        ).toBe("ltr");
        expect(
            await (await cellTextBox(page, 0, 0, "ar")).getAttribute("dir"),
            "The new Arabic box should be marked dir=rtl, as page load marks the others.",
        ).toBe("rtl");
        // A box a person can type in, not only one that is drawn.
        await typeInCell(page, 0, 0, "ar", "تفاحة");
    });

    // The Format dialog works out the box's style from the box's language and direction, so a box
    // that page load did not set up has to give it the same answers as one that it did.
    await step(
        "Align the new Arabic box left and then right in the Format dialog, before the page is loaded again",
        async () => {
            // A cell centers its text until it is told otherwise, so Align Left has to move it.
            expect(
                await getCellTextSide(page, 0, 0, "ar"),
                "The Arabic text should not already be against the left side, or Align Left " +
                    "proves nothing.",
            ).not.toBe("left");
            for (const side of ["left", "right"] as const) {
                await clickCellText(page, 0, 0, "ar");
                await openFormatDialog(page);
                try {
                    await showFormatDialogTab(page, "paragraph");
                    await chooseAlignment(page, side);
                } finally {
                    await closeFormatDialog(page);
                }
                await expect
                    .poll(async () => getCellTextSide(page, 0, 0, "ar"), {
                        message: `Align ${side} should have moved the Arabic text to the ${side}.`,
                        timeout: slowed(15000),
                    })
                    .toBe(side);
            }
        },
    );

    await step("Add a row below with the row's menu", async () => {
        // A row added below copies the settings of the row it was added beside. bloom-table gives
        // the new row's cells those settings before the row is in the page, where a box's
        // direction cannot be read yet.
        const rowsBefore = (await getTableShape(page)).rows;
        await clickCell(page, 0, 0);
        await openTableMenu(page, "row", 0);
        await clickTableMenuCommand(page, "Add Row Below");
        const newRow = 1;
        await expect
            .poll(async () => (await getTableShape(page)).rows, {
                message: "Add Row Below should have added a row.",
            })
            .toBe(rowsBefore + 1);
        expect(await getCellLanguages(page, newRow, 0)).toEqual(["en", "ar"]);
        expect(
            await (
                await cellTextBox(page, newRow, 0, "ar")
            ).getAttribute("dir"),
            "The new row's Arabic box should be marked dir=rtl, as page load marks the others.",
        ).toBe("rtl");
        expect(await getCellTextDirection(page, newRow, 0, "ar")).toBe("rtl");
        // Not typed in: the added row shares the table's fixed height, so its Arabic box runs past
        // the bottom of its cell and a click on it lands on the English box (BL-17141;
        // tables-cell-languages-after-new-row.spec.ts).
    });
});
