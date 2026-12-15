// A table that Change Layout puts in a section of a page lines up with the text of the page's text
// box beside it, at every page size (BL-17477). A top-level text box gets padding of the theme's
// text padding less the page margin (the mixins in basePage.less); on paper sizes the margin is
// larger, so the padding is zero and the text's edge is the section's edge, where the table's
// border is too. On Device sizes the margin is 10px, less than the text padding, so the text is
// inset from the section's edge, and the table must be inset with it. In a side-by-side split the
// edge the two sections share is not next to the page margin, so there the table is not inset.
// Two kinds of text box are inset further, and the table with them: on a full-bleed page in the
// Edge to Edge theme the box itself is inset from the section's edge, at the top and bottom of the
// page as well as its sides, and a gray box keeps its full padding at every size.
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
import {
    getBookAppearance,
    isPageDrawnWithFullBleed,
    setBookAppearance,
} from "../helpers/bookSettings";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { addTableInChangeLayout, sections } from "../helpers/origami";
import {
    expectDistancesFromEdge,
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
/** The section that holds, as its direct child, what `childSelector` matches. */
function sectionHolding(page: Page, childSelector: string): Locator {
    return sections(page).filter({
        has: editablePageFrame(page).locator(`:scope > ${childSelector}`),
    });
}

/**
 * Turn the text box's gray background on or off. The gray choice in the box's format dialog
 * (TextBoxProperties.ts) adds this class, which is all the layout responds to.
 */
async function setTextBoxGray(page: Page, gray: boolean): Promise<void> {
    await textBox(page).evaluate(
        (element, on) => element.classList.toggle("bloom-background-gray", on),
        gray,
    );
}

/**
 * Mark the edited page right-to-left, the way EPUB export marks the body for a right-to-left
 * language, or take the mark off again.
 */
async function setPageRightToLeft(page: Page, rtl: boolean): Promise<void> {
    await editablePageFrame(page)
        .locator("body")
        .evaluate((body, on) => {
            if (on) body.setAttribute("dir", "rtl");
            else body.removeAttribute("dir");
        }, rtl);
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

/** How far the text box's text is inset from the box's own left edge, in mm. */
async function getTextInsetFromBox(page: Page): Promise<number> {
    const box = await getDistancesFromEdge(textBox(page));
    const text = await getDistancesFromEdge(textBox(page), true);
    return text.left - box.left;
}

/**
 * Check, softly, that the table above or below the text box has its left and right edges where
 * the text's are. `where` says which case this is, for the failure messages.
 */
async function expectTableLinedUpWithText(
    page: Page,
    where: string,
): Promise<void> {
    await expect(textBox(page)).toHaveCount(1);
    await expect(table(page)).toHaveCount(1);
    // Each is how far from the page's edges, in mm.
    const text = await getDistancesFromEdge(textBox(page), true);
    const tableEdges = await getDistancesFromEdge(table(page));
    const edges = `text ${JSON.stringify(text)}, table ${JSON.stringify(tableEdges)}`;
    for (const side of ["left", "right"] as const)
        expect
            .soft(
                Math.abs(tableEdges[side] - text[side]),
                `${side} edges ${where}: ${edges}`,
            )
            .toBeLessThanOrEqual(kMarginToleranceMm);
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
            const where = `in ${theme} at ${size}`;
            // At Device sizes the text must be inset from the text box's edge, or the test
            // would pass without checking that the table is inset with it.
            if (size.startsWith("Device"))
                expect
                    .soft(
                        await getTextInsetFromBox(page),
                        `the text's inset from its box ${where}`,
                    )
                    .toBeGreaterThan(kMarginToleranceMm);
            await expectTableLinedUpWithText(page, where);
            // EPUB export, which uses the Device sizes, marks the page right-to-left for a
            // right-to-left language (EpubMaker.SetDirAttributes), and the browser then lays out
            // the table's margins from the right.
            if (size.startsWith("Device")) {
                await setPageRightToLeft(page, true);
                await expectTableLinedUpWithText(
                    page,
                    `${where}, right to left`,
                );
                await setPageRightToLeft(page, false);
            }
        }
    }
});

test("on a full-bleed page in Edge to Edge, a table is inset as far as the text box is", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeTextPageWithTable(page, "top");
    // Full bleed needs a paper size, such as the book's A5 Portrait.
    expect(await getPageSize(page)).toBe("A5Portrait");
    await setBookAppearance(page, {
        cssThemeName: "edge-to-edge",
        fullBleed: true,
    });
    expect(
        await isPageDrawnWithFullBleed(page),
        "the page should be drawn with full bleed",
    ).toBe(true);
    // The text box must be inset from its section's edge, or the test would pass without
    // checking that the table is inset with it.
    const box = await getDistancesFromEdge(textBox(page));
    const section = await getDistancesFromEdge(
        sectionHolding(page, ".bloom-translationGroup"),
    );
    expect(
        box.left - section.left,
        "the text box's full-bleed inset from its section",
    ).toBeGreaterThan(kMarginToleranceMm);
    await expectTableLinedUpWithText(page, "on a full-bleed Edge to Edge page");

    // The table is at the top of the page and the text box at the bottom. Each is as far from its
    // end of the page (measured from the cut line) as the other, and the table still reaches the
    // edge it shares with the text's section.
    // The text box must be clear of the bottom cut line, or the next check would pass without
    // checking that the table is inset at the top.
    expect(
        box.bottom,
        "the text box's distance from the bottom cut line",
    ).toBeGreaterThan(kMarginToleranceMm);
    const tableSection = await getDistancesFromEdge(
        sectionHolding(page, ".bloom-table"),
    );
    expectDistancesFromEdge(
        await getDistancesFromEdge(table(page)),
        { top: box.bottom, bottom: tableSection.bottom },
        "the table on a full-bleed Edge to Edge page",
    );
});

test("beside a gray text box, a table lines up with the gray box's text at paper and Device sizes", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeTextPageWithTable(page, "top");
    for (const size of ["A5Portrait", "Device16x9Portrait"]) {
        if ((await getPageSize(page)) !== size) await setPageSize(page, size);
        // Bloom saved the page with the gray class at the last size, so it is turned off first.
        await setTextBoxGray(page, false);
        const plainInset = await getTextInsetFromBox(page);
        await setTextBoxGray(page, true);
        // A gray box pads its text by more than a plain one, or the test would pass without
        // checking that the table follows the gray box's padding.
        expect(
            (await getTextInsetFromBox(page)) - plainInset,
            `how much further a gray box insets its text than a plain one at ${size}`,
        ).toBeGreaterThan(kMarginToleranceMm);
        await expectTableLinedUpWithText(page, `beside a gray box at ${size}`);
    }
});

test("in a side-by-side split on a Device page, a table is inset on the page's edge but not on the edge it shares with the text", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeTextPageWithTable(page, "left");
    await setPageSize(page, "Device16x9Landscape");
    await expect(textBox(page)).toHaveCount(1);
    await expect(sectionHolding(page, ".bloom-table")).toHaveCount(1);

    // Each is how far from the page's edges, in mm.
    const box = await getDistancesFromEdge(textBox(page));
    const text = await getDistancesFromEdge(textBox(page), true);
    const tableEdges = await getDistancesFromEdge(table(page));
    const section = await getDistancesFromEdge(
        sectionHolding(page, ".bloom-table"),
    );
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
