// In the Default theme, a content page's number sits below the area where its text goes (BL-17283).
//
// The Default theme puts the page number --pageNumber-bottom (15px) above the bottom edge of the
// page, inside the bottom margin. On most page sizes that margin is 10mm or more, which is room
// for the number. 13cm Square has a 5mm margin, so without extra room the number reaches into the
// text box's text area, and text near the bottom of the page is printed under the number.
//
// One book with a text-only page is measured in the Edit tab at A5, whose 12mm margin leaves
// room, and at 13cm Square. Edge to Edge is not measured: it takes the margins off content pages
// and draws the number over the content on every page size.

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

/** The width of each page size measured here, in millimetres. */
const kPageWidthMm: Record<string, number> = {
    A5Portrait: 148,
    Cm13Landscape: 130,
};

// The book's text-only page. Set by the first test.
let textPage: IBookPage;

test.describe("the page number and the text area in the Default theme", () => {
    test("builds a book with a text-only page", async ({ page }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text");
        [textPage] = await getContentPages(page);
        await goToPage(page, textPage.id);
    });

    for (const size of Object.keys(kPageWidthMm)) {
        test(`at ${size}, the page number is below the text area`, async ({
            page,
        }) => {
            test.setTimeout(slowed(300000));
            await setPageSize(page, size);
            await setBookAppearance(page, {
                cssThemeName: "default",
                fullBleed: false,
                pageNumberPosition: "automatic",
            });
            await goToPage(page, textPage.id);

            const shown = await getPageNumberShown(page);
            expect(
                shown.drawn,
                `${size}: the page should show its number`,
            ).toBe(true);
            const pxPerMm = shown.pageWidth / kPageWidthMm[size];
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
});
