// A table's text cells when the collection's first language is right to left and the toolbar
// leaves it out (BL-17105). A cell shows L1 whatever the toolbar shows, so Bloom makes each cell a
// box in Arabic, a language that the rest of the book does not show. That box has to run right to
// left, take typing, and answer the Format dialog the way a box in one of the book's languages does
// (the last of which waits for BL-17479).
//
// A file of its own because the collection needs a right-to-left first language, and a collection
// is fixed for a whole file. See tables-cell-languages-rtl.spec.ts for a right-to-left L2, and
// tables-core.spec.ts for why the collection is given its subscription and experiment this way.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentLanguages,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
} from "../helpers/bookMaking";
import {
    dragPaletteItemOntoCanvas,
    openCanvasTool,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    cellTextBox,
    expectFormatDialogToAlignCellText,
    getCellTextDirection,
    getTableCellLanguages,
    makeBookWithTableOnCanvasPage,
    typeInCell,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-cell-languages-rtl-l1",
        languages: ["ar", "en"],
        rightToLeftLanguages: ["ar"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test("with only English on the toolbar, a table's cells show Arabic, the collection's right-to-left L1, in boxes that run right to left and take typing", async ({
    page,
    step,
}) => {
    // This test also pays for launching Bloom and making the book.
    test.setTimeout(slowed(300000));
    await step(
        "Make a book whose toolbar shows only English, with a table",
        async () => {
            await makeBookWithTableOnCanvasPage(page, ["en"]);
            expect(
                await getContentLanguages(page),
                "The toolbar should leave out Arabic, the collection's L1.",
            ).toEqual(["en"]);
        },
    );

    await step(
        "Check every cell shows Arabic, right to left, and type in one",
        async () => {
            expect(await getTableCellLanguages(page)).toEqual([
                [["ar"], ["ar"]],
                [["ar"], ["ar"]],
            ]);
            expect(await getCellTextDirection(page, 0, 0, "ar")).toBe("rtl");
            await typeInCell(page, 0, 0, "ar", "تفاحة");
        },
    );

    // BL-17479: until the page is loaded again, these boxes have no dir attribute, so the Format
    // dialog takes them for left to right and Align Left puts the text on the right. This step fails
    // until that is fixed.
    await step(
        "Check the Arabic box is marked right to left, and align it left and then right in the Format dialog",
        async () => {
            // The Format dialog reads a box's direction from this attribute.
            expect(
                await (await cellTextBox(page, 0, 0, "ar")).getAttribute("dir"),
                "The Arabic box should be marked dir=rtl, as page load marks a box in one of " +
                    "the book's right-to-left languages.",
            ).toBe("rtl");
            await expectFormatDialogToAlignCellText(page, 0, 0, "ar");
        },
    );
});

// BL-17479: a text box dragged from the Canvas tool is set up by the same page-load code as a new
// table's cells, so its Arabic box has no dir attribute either until the page is loaded again.
test("a text box dragged onto a canvas, in Arabic, the collection's right-to-left L1, is marked right to left", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await step("Make a canvas page that shows Arabic and English", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Canvas");
        const [canvasPage] = await getContentPages(page);
        await goToPage(page, canvasPage.id);
        await setContentLanguages(page, ["ar", "en"]);
    });
    await step(
        "Drag a text box onto the canvas, and check its Arabic box is marked right to left",
        async () => {
            await openCanvasTool(page);
            await dragPaletteItemOntoCanvas(page, "none");
            const box = editablePageFrame(page)
                .locator(".bloom-canvas-element .bloom-editable[lang='ar']")
                .first();
            await expect(box).toBeAttached();
            // The Format dialog reads a box's direction from this attribute.
            expect(
                await box.getAttribute("dir"),
                "The Arabic box should be marked dir=rtl, as page load marks a box in one of " +
                    "the book's right-to-left languages.",
            ).toBe("rtl");
        },
    );
});
