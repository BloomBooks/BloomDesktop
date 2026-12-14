// In a table inside a table cell, dragging a row or column line cannot make the row or column
// after it vanish, and one that has shrunk to nothing can be brought back (BL-17166).
//
// Both rules belong to the table library (drag-to-resize.ts in bloom-table), whose unit tests check
// the exact minimum; this file checks them where a person meets them.
//
// Tables are a Pro-tier feature behind the "tables" experiment; see tables-core.spec.ts for why
// the collection is given both this way.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { bottom, right, sameEdge } from "../helpers/geometry";
import {
    dragBoundary,
    getTableShape,
    makeBookWithTableOnCanvasPage,
    makeTableInCell,
    measureTable,
} from "../helpers/tables";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-nested-drag",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

// The outer table is table 0 and the nested one, coming second in the document, is table 1.
const kOuter = 0;
const kNested = 1;

/**
 * Where the nested table's first row (or column) ends, and where the nested table itself ends.
 * They are the same edge when the second row (or column) has shrunk to nothing.
 */
async function nestedEdges(
    page: Page,
    what: "row" | "column",
): Promise<{ firstTrackEnd: number; tableEnd: number; extent: number }> {
    const nested = await measureTable(page, kNested);
    const first = nested.cells.find((c) => c.row === 0 && c.column === 0)!;
    const end = what === "row" ? bottom : right;
    return {
        firstTrackEnd: end(first.rect),
        tableEnd: end(nested.rect),
        extent: what === "row" ? nested.rect.height : nested.rect.width,
    };
}

for (const what of ["row", "column"] as const) {
    test(`a ${what} of a table inside a cell cannot be dragged away, and comes back from nothing`, async ({
        page,
        step,
    }) => {
        // The test also pays for launching Bloom and making the book.
        test.setTimeout(slowed(300000));
        await step("Make a book with a table on a Canvas page", async () => {
            await makeBookWithTableOnCanvasPage(page, ["en"]);
        });

        await step("Turn the top right cell into a table", async () => {
            await makeTableInCell(page, 0, 1);
        });

        await step(
            `Drag the nested table's ${what} line far past its far edge`,
            async () => {
                const outerBefore = await getTableShape(page, kOuter);
                const { extent } = await nestedEdges(page, what);
                await dragBoundary(page, what, 0, extent * 2, kNested);
                const after = await nestedEdges(page, what);
                expect(
                    sameEdge(after.firstTrackEnd, after.tableEnd),
                    `The nested table's second ${what} should keep some size when the line before ` +
                        `it is dragged as far as it will go, so that it stays visible and its line ` +
                        `can be grabbed.`,
                ).toBe(false);
                expect(
                    await getTableShape(page, kOuter),
                    "Sanity check: the drag should have resized only the nested table.",
                ).toEqual(outerBefore);
            },
        );

        await step(
            `Shrink the outer table's ${what} that holds the nested table, until the nested ` +
                `table's second ${what} is squeezed to nothing`,
            async () => {
                // The nested table's first track is now fixed and its second is "fill". When
                // the host cell is too small for the fixed one, it takes the whole cell, and the
                // second, which has no minimum when laid out, gets nothing.
                // For a row, the line under the outer table's first row moves up half that row;
                // for a column, widening the outer table's first column narrows the host's
                // column, the last one, down to its minimum.
                const outer = await measureTable(page, kOuter);
                const distance =
                    what === "row"
                        ? -outer.cells.find(
                              (c) => c.row === 0 && c.column === 0,
                          )!.rect.height / 2
                        : outer.rect.width;
                await dragBoundary(page, what, 0, distance, kOuter);
                const squeezed = await nestedEdges(page, what);
                expect(
                    sameEdge(squeezed.firstTrackEnd, squeezed.tableEnd),
                    `Sanity check: the nested table's second ${what} should have shrunk to ` +
                        `nothing, so that the line before it lies on the nested table's ` +
                        `outline. That is the state the next step recovers from; if the nested ` +
                        `${what} now keeps a minimum here, this part of the test needs a new way ` +
                        `to get there.`,
                ).toBe(true);
            },
        );

        await step(
            `Drag that line, now on the nested table's outline, back in`,
            async () => {
                const outerBefore = await getTableShape(page, kOuter);
                const { extent } = await nestedEdges(page, what);
                // dragBoundary fails if the nested table's sizes do not change.
                await dragBoundary(page, what, 0, -extent / 2, kNested);
                expect(
                    await getTableShape(page, kOuter),
                    `A drag on the line after the nested table's first ${what} should move ` +
                        `that line, not the outer table's line it lies on.`,
                ).toEqual(outerBefore);
                const after = await nestedEdges(page, what);
                expect(
                    after.tableEnd - after.firstTrackEnd,
                    `The nested table's second ${what} should be back, about half the nested ` +
                        `table's ${what === "row" ? "height" : "width"}.`,
                ).toBeGreaterThan(extent / 4);
            },
        );
    });
}
