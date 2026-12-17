// At the Device (ebook) page sizes, a text box's text is inset from the edge of its Change Layout
// section, so that it does not sit against the narrow page margin. The inset must not depend on
// how deeply the page has been split: a text box in a section that was split again has its text
// inset on the page's edges as far as a text box in a section of the page's top-level split
// (BL-17533).
//
// These tests have no "[Test Case ID N]" tag because no row in the Notion test inventory covers
// text padding in nested splits yet. See README.md for the convention.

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
    chooseSectionType,
    findEmptySection,
    setChangeLayoutMode,
    splitSection,
    type SplitEdge,
} from "../helpers/origami";
import {
    getDistancesFromEdge,
    kMarginToleranceMm,
    type IDistancesFromEdge,
} from "../helpers/pageMargins";
import { setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "nested-text-box-device-padding",
        languages: ["en"],
    },
});

/** Every text box in a section of the page, however deeply the page is split. */
function textBoxes(page: Page): Locator {
    return editablePageFrame(page).locator(
        ".marginBox .split-pane-component-inner > .bloom-translationGroup",
    );
}

/** The page's text box in a section of the page's top-level split. */
function topLevelTextBox(page: Page): Locator {
    return editablePageFrame(page).locator(
        ".marginBox > .split-pane > .split-pane-component > .split-pane-component-inner > .bloom-translationGroup",
    );
}

/** Split the section at `sectionIndex` from `edge`, and make the new section a text box. */
async function addTextSection(
    page: Page,
    edge: SplitEdge,
    sectionIndex: number,
): Promise<void> {
    await setChangeLayoutMode(page, true);
    await splitSection(page, edge, sectionIndex);
    await chooseSectionType(page, "text", await findEmptySection(page));
    await setChangeLayoutMode(page, false);
}

test("at a Device size, a text box in a nested split has its text inset on the page's edges as far as a top-level text box", async ({
    bloomApp,
}) => {
    const page = bloomApp.page;
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    // A text box below the first one, then that lower section split again side by side, the way
    // a person lays out a heading above two columns in Change Layout.
    await addTextSection(page, "bottom", 0);
    await addTextSection(page, "right", 1);
    await expect(textBoxes(page)).toHaveCount(3);
    await expect(topLevelTextBox(page)).toHaveCount(1);
    await setPageSize(page, "Device16x9Landscape");

    // Each is how far the text is from the page's edges, in mm.
    const top = await getDistancesFromEdge(topLevelTextBox(page), true);
    const nested: IDistancesFromEdge[] = [];
    const count = await textBoxes(page).count();
    for (let index = 0; index < count; index++) {
        const box = textBoxes(page).nth(index);
        const isTopLevel = await box.evaluate(
            (element) =>
                element.parentElement?.parentElement?.parentElement?.parentElement?.classList.contains(
                    "marginBox",
                ) ?? false,
        );
        if (!isTopLevel) nested.push(await getDistancesFromEdge(box, true));
    }
    expect(nested, "the text boxes in the nested split").toHaveLength(2);
    const leftmost = nested.reduce((a, b) => (a.left <= b.left ? a : b));
    const rightmost = nested.reduce((a, b) => (a.right <= b.right ? a : b));
    const where = `top-level text ${JSON.stringify(top)}, nested texts ${JSON.stringify(nested)}`;
    expect
        .soft(
            Math.abs(leftmost.left - top.left),
            `the left edges of the text: ${where}`,
        )
        .toBeLessThanOrEqual(kMarginToleranceMm);
    expect
        .soft(
            Math.abs(rightmost.right - top.right),
            `the right edges of the text: ${where}`,
        )
        .toBeLessThanOrEqual(kMarginToleranceMm);
});
