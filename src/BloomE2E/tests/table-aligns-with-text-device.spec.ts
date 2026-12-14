// A table that Change Layout puts in a section of a page lines up with the text of the page's text
// box beside it, at every page size (BL-17477). A top-level text box gets padding of the theme's
// text padding less the page margin (the mixins in basePage.less); on paper sizes the margin is
// larger, so the padding is zero and the text's edge is the section's edge, where the table's
// border is too. On Device sizes the margin is 10px, less than the text padding, so the text is
// inset from the section's edge, and the table must be inset with it.
//
// These tests have no "[Test Case ID N]" tag because no row in the Notion test inventory covers
// table alignment yet. See README.md for the convention.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { addTableInChangeLayout } from "../helpers/origami";
import { setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "table-aligns-with-text",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

interface IEdges {
    textLeft: number;
    textRight: number;
    tableLeft: number;
    tableRight: number;
}

// Where the text of the page's top-level text box starts and ends (inside its padding), and where
// the table's border is drawn, in the page frame's pixels.
async function measureEdges(
    page: import("@playwright/test").Page,
): Promise<IEdges> {
    return editablePageFrame(page).evaluate(() => {
        const group = document.querySelector(
            ".marginBox .split-pane-component-inner > .bloom-translationGroup",
        ) as HTMLElement | null;
        const table = document.querySelector(
            ".marginBox .split-pane-component-inner > .bloom-table",
        ) as HTMLElement | null;
        if (!group || !table)
            throw new Error(
                `The page has ${group ? "" : "no top-level text box"} ${table ? "" : "no top-level table"}.`,
            );
        const g = group.getBoundingClientRect();
        const style = getComputedStyle(group);
        const t = table.getBoundingClientRect();
        return {
            textLeft: g.left + parseFloat(style.paddingLeft),
            textRight: g.right - parseFloat(style.paddingRight),
            tableLeft: t.left,
            tableRight: t.right,
        };
    });
}

test("a table in a Change Layout section lines up with the text at paper and Device sizes", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    await addTableInChangeLayout(page);
    for (const size of [
        "A5Portrait",
        "Device16x9Portrait",
        "Device16x9Landscape",
    ]) {
        await setPageSize(page, size);
        const edges = await measureEdges(page);
        console.log(size, JSON.stringify(edges));
        expect
            .soft(
                Math.abs(edges.tableLeft - edges.textLeft),
                `left edges at ${size}: ${JSON.stringify(edges)}`,
            )
            .toBeLessThanOrEqual(1);
        expect
            .soft(
                Math.abs(edges.tableRight - edges.textRight),
                `right edges at ${size}: ${JSON.stringify(edges)}`,
            )
            .toBeLessThanOrEqual(1);
    }
});
