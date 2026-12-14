// In a table inside a table cell, dragging a row or column line cannot make the row or column
// after it vanish, and one that has shrunk to nothing can be brought back (BL-17166).
//
// A nested table gives its rows and columns no minimum size when it lays them out, because it
// usually sits in a small cell. So the table library gives drags in a nested table a minimum of
// their own, 12px, and a line inside the nested table stays the nested table's to drag even when it
// lies on the nested table's outline. (Only the line at the end of the last row or column is the
// outer table's.) Both rules are the library's (drag-to-resize.ts in bloom-table); this file
// checks them where a person meets them.
//
// Tables are a Pro-tier feature behind the "tables" experiment; see tables-core.spec.ts for why
// the collection is given both this way.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    dragBoundary,
    getTableCount,
    getTableShape,
    makeBookWithTableOnCanvasPage,
    measureTable,
    setCellContentType,
    waitForNestedTableAttached,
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
 * How much of the nested table lies after its first row (or column): the distance from the bottom
 * (or right) edge of its first cell to the nested table's own bottom (or right) edge, in screen
 * pixels. That is the size of the second row (or column) plus the gap before it. It is 0 when the
 * second one has shrunk to nothing, and then the line between the two lies on the outline.
 */
async function spaceAfterFirstTrack(
    page: Page,
    what: "row" | "column",
): Promise<number> {
    const nested = await measureTable(page, kNested);
    const first = nested.cells.find((c) => c.row === 0 && c.column === 0)!;
    return what === "row"
        ? nested.rect.y +
              nested.rect.height -
              (first.rect.y + first.rect.height)
        : nested.rect.x + nested.rect.width - (first.rect.x + first.rect.width);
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
            await setCellContentType(page, 0, 1, "table", kOuter);
            await expect
                .poll(async () => getTableCount(page), {
                    message:
                        "Choosing the table content type should have made a table inside the " +
                        "cell.",
                })
                .toBe(2);
            await waitForNestedTableAttached(page, kNested);
        });

        await step(
            `Drag the nested table's ${what} line far past its far edge`,
            async () => {
                const outerBefore = await getTableShape(page, kOuter);
                const nested = await measureTable(page, kNested);
                const extent =
                    what === "row" ? nested.rect.height : nested.rect.width;
                await dragBoundary(
                    page,
                    what,
                    0,
                    Math.round(extent * 2),
                    kNested,
                );
                expect(
                    await spaceAfterFirstTrack(page, what),
                    `The nested table's second ${what} should keep 12 CSS pixels (at least 6 ` +
                        `on screen at the page's zoom) when the line before it is dragged as far ` +
                        `as it will go, so that it stays visible and its line can be grabbed.`,
                ).toBeGreaterThan(6);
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
                if (what === "row") {
                    // The line under the outer table's first row, at the cell beside the host.
                    const outer = await measureTable(page, kOuter);
                    const firstRow = outer.cells.find(
                        (c) => c.row === 0 && c.column === 0,
                    )!;
                    await dragBoundary(
                        page,
                        "row",
                        0,
                        -Math.round(firstRow.rect.height / 2),
                        kOuter,
                    );
                } else {
                    // Widening the outer table's first column narrows the host's column, the
                    // last one, down to its minimum.
                    const outer = await measureTable(page, kOuter);
                    await dragBoundary(
                        page,
                        "column",
                        0,
                        Math.round(outer.rect.width),
                        kOuter,
                    );
                }
                expect(
                    await spaceAfterFirstTrack(page, what),
                    `Sanity check: the nested table's second ${what} should have shrunk to ` +
                        `nothing, so that the line before it lies on the nested table's ` +
                        `outline. That is the state the next step recovers from; if the nested ` +
                        `${what} now keeps a minimum here, this part of the test needs a new way ` +
                        `to get there.`,
                ).toBeLessThan(1);
            },
        );

        await step(
            `Drag that line, now on the nested table's outline, back in`,
            async () => {
                const outerBefore = await getTableShape(page, kOuter);
                const nested = await measureTable(page, kNested);
                const extent =
                    what === "row" ? nested.rect.height : nested.rect.width;
                // dragBoundary fails if the nested table's sizes do not change.
                await dragBoundary(
                    page,
                    what,
                    0,
                    -Math.round(extent / 2),
                    kNested,
                );
                expect(
                    await getTableShape(page, kOuter),
                    `A drag on the line after the nested table's first ${what} should move ` +
                        `that line, not the outer table's line it lies on.`,
                ).toEqual(outerBefore);
                expect(
                    await spaceAfterFirstTrack(page, what),
                    `The nested table's second ${what} should be back, about half the nested ` +
                        `table's ${what === "row" ? "height" : "width"}.`,
                ).toBeGreaterThan(extent / 4);
            },
        );
    });
}
