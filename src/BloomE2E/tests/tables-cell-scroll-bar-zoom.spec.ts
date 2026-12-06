// The scroll bar of an overflowing table cell, made while the Edit tab is zoomed to other than
// 100% (BL-17168). Each text box whose text does not fit gets a scroll bar drawn over its right
// edge (textBoxScrollBars.ts says how). On master, a scroll bar made at 70% is drawn away from its
// cell, up and to the left by an amount that grows with the cell's distance from the table's
// corner, because bloom-player's addScrollbarsToPage gives every box on the page the rail offset
// it worked out for one box, and works that offset out from the box's translation group padding
// alone (src/shared/scrolling.ts in bloom-player: ComputeNiceScrollOffsets).
//
// Tables are a Pro-tier feature behind the "tables" experiment; see tables-core.spec.ts for why
// the collection is given both this way.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { fillTextBoxPastItsBottom } from "../helpers/overflowMarks";
import {
    cellTextBox,
    makeBookWithTableOnCanvasPage,
    waitForCellOverflowMarks,
} from "../helpers/tables";
import { withZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-cell-scroll-bar-zoom",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

// How far, in screen pixels, a scroll bar's top and right edges may be from its box's.
const kTolerance = 3;

/**
 * How far the scroll bar drawn nearest to the box's top right corner is from that corner, in
 * screen pixels, or undefined when no vertical scroll bar shows on the page.
 */
async function getNearestScrollBarOffset(
    box: Locator,
): Promise<{ right: number; top: number } | undefined> {
    return box.evaluate((element) => {
        const boxRect = element.getBoundingClientRect();
        let best: { right: number; top: number } | undefined;
        for (const rail of Array.from(
            element.ownerDocument.querySelectorAll<HTMLElement>(
                ".nicescroll-rails",
            ),
        )) {
            if (getComputedStyle(rail).display === "none") continue;
            const railRect = rail.getBoundingClientRect();
            if (railRect.height <= railRect.width) continue;
            const offset = {
                right: Math.round(railRect.right - boxRect.right),
                top: Math.round(railRect.top - boxRect.top),
            };
            if (
                !best ||
                Math.hypot(offset.right, offset.top) <
                    Math.hypot(best.right, best.top)
            )
                best = offset;
        }
        return best;
    });
}

async function expectScrollBarOnCell(
    page: Page,
    row: number,
    column: number,
): Promise<void> {
    const box = await cellTextBox(page, row, column, "en");
    await expect
        .poll(
            async () => {
                const offset = await getNearestScrollBarOffset(box);
                return (
                    !!offset &&
                    Math.abs(offset.right) <= kTolerance &&
                    Math.abs(offset.top) <= kTolerance
                );
            },
            {
                timeout: slowed(10000),
                message: `The cell at row ${row}, column ${column} should have its scroll bar over its right edge; the nearest one is ${JSON.stringify(await getNearestScrollBarOffset(box))} px from its top right corner.`,
            },
        )
        .toBe(true);
}

test("scroll bars made at 70% zoom are drawn over their cells", async ({
    page,
    step,
}) => {
    // This test also pays for launching Bloom and making the book.
    test.setTimeout(slowed(300000));
    await step("Make a book with a table", async () => {
        await makeBookWithTableOnCanvasPage(page, ["en"]);
    });
    await withZoom(page, 70, async () => {
        await step(
            "At 70%, type more than fits into the top left and bottom right cells",
            async () => {
                for (const cell of [0, 1]) {
                    await fillTextBoxPastItsBottom(
                        page,
                        await cellTextBox(page, cell, cell, "en"),
                    );
                    await waitForCellOverflowMarks(page, cell, cell, true);
                }
            },
        );
        await step("Check each cell's scroll bar is over it", async () => {
            for (const cell of [0, 1])
                await expectScrollBarOnCell(page, cell, cell);
        });
    });
});
