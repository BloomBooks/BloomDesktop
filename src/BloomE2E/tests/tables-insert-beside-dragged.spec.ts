// A column or row added beside one whose boundary was dragged keeps the table inside its canvas
// element (BL-17166). A drag gives the dragged column a fixed width, and "Add Column Right"
// gives the new column the same width, so the fixed columns can add up to more than the table.
// They must then shrink so that every cell, the last one included, stays inside the canvas
// element. The same holds for rows and "Add Row Below". The rule is the table library's
// (buildTrackTemplate in bloom-table); this file checks it where a person meets it.
//
// The tests are serial and share one book and one table: the row test starts from the table the
// column test left. Tables are a Pro-tier feature behind the "tables" experiment; see
// tables-core.spec.ts for why the collection is given both this way.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { getRect } from "../helpers/canvasElements";
import { expectInside } from "../helpers/geometry";
import {
    addColumnFromMenu,
    addRowFromMenu,
    dragBoundary,
    expectCellsTile,
    getTableShape,
    makeBookWithTableOnCanvasPage,
    measureTable,
    tableElement,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-insert-beside-dragged",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

test.describe.configure({ mode: "serial" });

/**
 * Assert that every cell of the table lies inside the canvas element that holds the table, and
 * that the cells tile the table.
 */
async function expectCellsInsideCanvasElement(page: Page): Promise<void> {
    const canvasElement = await getRect(
        tableElement(page),
        "the table's canvas element",
    );
    const measurement = await expectCellsTile(page);
    for (const c of measurement.cells)
        expectInside(
            c.rect,
            canvasElement,
            `the cell in row ${c.row}, column ${c.column}`,
            "the table's canvas element",
        );
}

test.describe("a line added beside a dragged one", () => {
    test("Add Column Right beside a dragged column keeps every cell inside the canvas element", async ({
        page,
        step,
    }) => {
        // This test also pays for launching Bloom and making the book.
        test.setTimeout(slowed(300000));
        await step("Make a book with a table on a Canvas page", async () => {
            await makeBookWithTableOnCanvasPage(page, ["en"]);
        });

        await step(
            "Drag the boundary between the columns to the right",
            async () => {
                const before = await measureTable(page);
                const firstColumn = before.cells.find(
                    (c) => c.row === 0 && c.column === 0,
                )!;
                // A quarter of the first column: the first column is then wider than half the
                // table, so a copy of it cannot fit beside it.
                const { after } = await dragBoundary(
                    page,
                    "column",
                    0,
                    Math.round(firstColumn.rect.width / 4),
                );
                expect(
                    after.columnWidths[0],
                    "The dragged column should have a fixed width.",
                ).toMatch(/px$/);
                // Sanity check: the drag alone leaves the table inside its box, so a failure
                // below is the insertion's.
                await expectCellsInsideCanvasElement(page);
            },
        );

        await step("Add a column to the right of the first one", async () => {
            await addColumnFromMenu(page, "beside the dragged column");
            const shape = await getTableShape(page);
            expect(
                shape.columnWidths[1],
                "The new column should have copied the dragged column's fixed width, which is " +
                    "what makes the fixed columns add up to more than the table.",
            ).toBe(shape.columnWidths[0]);
        });

        await step(
            "Check every cell is inside the canvas element",
            async () => {
                await expectCellsInsideCanvasElement(page);
            },
        );
    });

    test("Add Row Below beside a dragged row keeps every cell inside the canvas element", async ({
        page,
        step,
    }) => {
        await step("Drag the boundary between the rows down", async () => {
            const before = await measureTable(page);
            const secondRow = before.cells.find(
                (c) => c.row === 1 && c.column === 0,
            )!;
            // Half the second row: the first row is then taller than half the table, so a copy
            // of it cannot fit below it.
            await dragBoundary(
                page,
                "row",
                0,
                Math.round(secondRow.rect.height / 2),
            );
            // Sanity check, as for the column.
            await expectCellsInsideCanvasElement(page);
        });

        await step("Add a row below the first one", async () => {
            await addRowFromMenu(page, "beside the dragged row");
            const shape = await getTableShape(page);
            expect(
                shape.rowHeights[1],
                "The new row should have copied the dragged row's fixed height.",
            ).toBe(shape.rowHeights[0]);
        });

        await step(
            "Check every cell is inside the canvas element",
            async () => {
                await expectCellsInsideCanvasElement(page);
            },
        );
    });
});
