// The button that opens a table's Column menu sits just above the selected column. When the table
// is at the top of the page and the page has little or no margin there, as on every Device size
// and in the Edge to Edge theme, the button must still be where a person can see and click it
// (BL-17529). The page frame starts at the top edge of the page, so nothing above that edge shows.
//
// No "[Test Case ID N]" tag: no row in the Notion test inventory covers this.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { getBookAppearance, setBookAppearance } from "../helpers/bookSettings";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { addTableInChangeLayout } from "../helpers/origami";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import { cell, clickCell } from "../helpers/tables";

test.use({
    collectionSpec: {
        name: "table-column-menu-at-page-top",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

/**
 * Select a cell of the table's first row, and return how far the Column menu's button is from the
 * top of the page frame's window, in pixels. A negative number is how much of it is cut off.
 */
async function getColumnButtonTop(page: Page): Promise<number> {
    await clickCell(page, 0, 0);
    const box = await (await cell(page, 0, 0)).boundingBox();
    if (!box) throw new Error("The table's first cell is not drawn.");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const button = editablePageFrame(page).locator(
        'button[data-btable-menu-pill="column"]',
    );
    await button.waitFor({ state: "visible" });
    let last = NaN;
    // The table library places the button on an animation frame, so wait until it stops moving.
    await expect
        .poll(async () => {
            const before = last;
            last = await button.evaluate((e) => e.getBoundingClientRect().top);
            return last === before;
        })
        .toBe(true);
    return last;
}

test("the Column menu's button of a table at the top of the page shows in full at every page size and theme", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    await addTableInChangeLayout(page, "top");
    for (const { theme, size } of [
        { theme: "default", size: "A5Portrait" },
        { theme: "default", size: "Device16x9Landscape" },
        { theme: "default", size: "Device16x9Portrait" },
        { theme: "edge-to-edge", size: "Device16x9Portrait" },
        { theme: "edge-to-edge", size: "A5Portrait" },
    ]) {
        if ((await getBookAppearance(page)).cssThemeName !== theme)
            await setBookAppearance(page, { cssThemeName: theme });
        if ((await getPageSize(page)) !== size) await setPageSize(page, size);
        const top = await getColumnButtonTop(page);
        console.log(`column button top in ${theme} at ${size}: ${top}`);
        expect
            .soft(
                top,
                `the top of the Column menu's button, in pixels below the top of the page frame, in ${theme} at ${size}`,
            )
            .toBeGreaterThanOrEqual(0);
    }
});
