// In the Default theme, a content page's number sits below the area where its text goes (BL-17283).
//
// The Default theme puts the page number --pageNumber-bottom (15px) above the bottom edge of the
// page, inside the bottom margin. On most page sizes that margin is 10mm or more, which is room
// for the number. 13cm Square has a 5mm margin, so without extra room the number reaches into the
// text box's text area, and text near the bottom of the page is printed under the number.
//
// One book with a text-only page is measured in the Edit tab at A5, whose 12mm margin leaves
// room, and at 13cm Square. Edge to Edge takes the margins off content pages and draws the number
// over the content on every page size, so the last test checks that the extra room that the Default
// theme gives 13cm Square does not reach that theme: its margin box still runs to the bottom edge.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import { setBookAppearance } from "../helpers/bookSettings";
import { getPageNumberShown } from "../helpers/pageNumbers";
import {
    getMarginBoxDistancesFromEdge,
    getTextAreaDistancesFromEdge,
    kMarginToleranceMm,
} from "../helpers/pageMargins";
import { setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "page-number-clear-of-text",
        languages: ["en"],
    },
});

test.describe.configure({ mode: "serial" });

// The book's text-only page. Set by the first test.
let textPage: IBookPage;

/** Show the text page at `size` in `theme`, with page numbers in their automatic place. */
async function showTextPage(page: Page, size: string, theme: string) {
    await setPageSize(page, size);
    await setBookAppearance(page, {
        cssThemeName: theme,
        fullBleed: false,
        pageNumberPosition: "automatic",
    });
    await goToPage(page, textPage.id);
}

test.describe("the page number and the text area", () => {
    test("builds a book with a text-only page", async ({ page }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text");
        [textPage] = await getContentPages(page);
        await goToPage(page, textPage.id);
    });

    for (const size of ["A5Portrait", "Cm13Landscape"]) {
        test(`at ${size}, the page number is below the text area`, async ({
            page,
        }) => {
            test.setTimeout(slowed(300000));
            await showTextPage(page, size, "default");

            const shown = await getPageNumberShown(page);
            expect(
                shown.drawn,
                `${size}: the page should show its number`,
            ).toBe(true);
            const pxPerMm = shown.pageWidth / shown.pageWidthMm;
            const numberTopFromBottomMm =
                (shown.pageHeight - shown.box.top) / pxPerMm;
            const textArea = await getTextAreaDistancesFromEdge(page);
            expect(
                numberTopFromBottomMm,
                `${size}: how far the top of the page number is from the bottom of the page, in mm, ` +
                    `which must be no more than the ${textArea.bottom.toFixed(2)}mm between the ` +
                    `text area and the bottom of the page`,
            ).toBeLessThanOrEqual(textArea.bottom + kMarginToleranceMm);
        });
    }

    test("at Cm13Landscape in Edge to Edge, the margin box runs to the bottom of the page", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await showTextPage(page, "Cm13Landscape", "edge-to-edge");

        const shown = await getPageNumberShown(page);
        expect(shown.drawn, "the page should show its number").toBe(true);
        const marginBox = await getMarginBoxDistancesFromEdge(page);
        expect(
            marginBox.bottom,
            "how far the margin box ends from the bottom of the page, in mm, which Edge to Edge " +
                "keeps at 0 on numbered pages",
        ).toBeLessThanOrEqual(kMarginToleranceMm);
    });
});
