// A table that Change Layout puts in a section of a page lines up with the text of the page's text
// box beside it, at every page size (BL-17477). A top-level text box gets padding of the theme's
// text padding less the page margin (the mixins in basePage.less); on paper sizes the margin is
// larger, so the padding is zero and the text's edge is the section's edge, where the table's
// border is too. On Device sizes the margin is 10px, less than the text padding, so the text is
// inset from the section's edge, and the table must be inset with it. In a side-by-side split the
// edge the two sections share is not next to the page margin, so there the table is not inset.
//
// These tests have no "[Test Case ID N]" tag because no row in the Notion test inventory covers
// table alignment yet. See README.md for the convention.

import type { Locator, Page } from "@playwright/test";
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
import { addTableInChangeLayout, sections } from "../helpers/origami";
import {
    getDistancesFromEdge,
    kMarginToleranceMm,
} from "../helpers/pageMargins";
import { getPageSize, setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "table-aligns-with-text",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

// The page's top-level text box, and the table in the other section.
function textBox(page: Page): Locator {
    return editablePageFrame(page).locator(
        ".marginBox .split-pane-component-inner > .bloom-translationGroup",
    );
}
function table(page: Page): Locator {
    return editablePageFrame(page).locator(
        ".marginBox .split-pane-component-inner > .bloom-table",
    );
}
function tableSection(page: Page): Locator {
    return sections(page).filter({
        has: editablePageFrame(page).locator(":scope > .bloom-table"),
    });
}

/** Make a book with a Just Text page, show the page, and add a table on its `edge` side. */
async function makeTextPageWithTable(
    page: Page,
    edge: "top" | "left",
): Promise<void> {
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    await addTableInChangeLayout(page, edge);
}

test("a table in a Change Layout section lines up with the text at paper and Device sizes, in Default and Rounded Border Ebook", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeTextPageWithTable(page, "top");
    // Rounded Border Ebook pads text by a different amount from Default, and draws the page and
    // its frame in different colors, so it reaches the inset by another route.
    for (const theme of ["default", "rounded-border-ebook"]) {
        if ((await getBookAppearance(page)).cssThemeName !== theme)
            await setBookAppearance(page, { cssThemeName: theme });
        for (const size of [
            "A5Portrait",
            "Device16x9Portrait",
            "Device16x9Landscape",
        ]) {
            if ((await getPageSize(page)) !== size)
                await setPageSize(page, size);
            await expect(textBox(page)).toHaveCount(1);
            await expect(table(page)).toHaveCount(1);
            // Each is how far from the page's edges, in mm.
            const box = await getDistancesFromEdge(textBox(page));
            const text = await getDistancesFromEdge(textBox(page), true);
            const tableEdges = await getDistancesFromEdge(table(page));
            const where = `in ${theme} at ${size}: text ${JSON.stringify(text)}, table ${JSON.stringify(tableEdges)}`;
            // At Device sizes the text must be inset from the text box's edge, or the test
            // would pass without checking that the table is inset with it.
            if (size.startsWith("Device"))
                expect
                    .soft(
                        text.left - box.left,
                        `the text's inset from its box ${where}`,
                    )
                    .toBeGreaterThan(kMarginToleranceMm);
            for (const side of ["left", "right"] as const)
                expect
                    .soft(
                        Math.abs(tableEdges[side] - text[side]),
                        `${side} edges ${where}`,
                    )
                    .toBeLessThanOrEqual(kMarginToleranceMm);
        }
    }
});

test("in a side-by-side split on a Device page, a table is inset on the page's edge but not on the edge it shares with the text", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeTextPageWithTable(page, "left");
    await setPageSize(page, "Device16x9Landscape");
    await expect(textBox(page)).toHaveCount(1);
    await expect(tableSection(page)).toHaveCount(1);

    // Each is how far from the page's edges, in mm.
    const box = await getDistancesFromEdge(textBox(page));
    const text = await getDistancesFromEdge(textBox(page), true);
    const tableEdges = await getDistancesFromEdge(table(page));
    const section = await getDistancesFromEdge(tableSection(page));
    const where = `text ${JSON.stringify(text)}, table ${JSON.stringify(tableEdges)}, its section ${JSON.stringify(section)}`;
    expect(
        tableEdges.right,
        `the table should be on the left of the text: ${where}`,
    ).toBeGreaterThan(text.right);
    // The text must be inset from its box on the page's edge, or the next check would pass
    // without checking that the table is inset with it.
    expect
        .soft(text.right - box.right, `the text's inset from its box ${where}`)
        .toBeGreaterThan(kMarginToleranceMm);
    // On the page's edge the table is inset as far as the text is on its own page edge.
    expect
        .soft(
            Math.abs(tableEdges.left - text.right),
            `the table's and the text's distances from the page's side edges: ${where}`,
        )
        .toBeLessThanOrEqual(kMarginToleranceMm);
    // On the edge it shares with the text's section, it reaches its own section's edge.
    expect
        .soft(
            Math.abs(tableEdges.right - section.right),
            `the table's inner edge against its section's: ${where}`,
        )
        .toBeLessThanOrEqual(kMarginToleranceMm);
});
