// The page number never covers a text box's format gear (BL-15958, BL-17132).
// Automates Test Case ID 857 in the Notion test inventory.
//
// Clicking into a text box shows the format gear at the box's bottom-left corner. Where the page
// number lands depends on the theme, the page size, full bleed and Book Settings > Page Numbers:
// on some pages it is below the text box, on others over the box's bottom-left corner. Bloom
// measures both and moves the gear to the right, just past the number, only when the number would
// cover it (StyleEditor.AdjustFormatButton).
//
// One book with a text-only page is measured in the Edit tab at several sizes, themes and
// settings, including 13cm Square, whose 5mm margin puts the number over the box in both themes,
// and the landscape ebook sizes, where Edge to Edge draws the number in a 33px circle.
//
// Full bleed needs an Enterprise subscription, so the collection has one.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    isPageDrawnWithFullBleed,
    setBookAppearance,
    type PageNumberPosition,
} from "../helpers/bookSettings";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    getFormatGearSurroundings,
    type IFormatGearSurroundings,
} from "../helpers/formatDialog";
import { expectNoOverlap, kEdgeTolerance, right } from "../helpers/geometry";
import { setPageSize } from "../helpers/pageSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "format-gear-clear-of-page-number",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test.describe.configure({ mode: "serial" });

/** Layout rounds to device pixels, and the gear's position is read through the Edit tab's zoom. */
const kTolerancePx = 1;

/**
 * The most the gear may end up past the page number's right edge, in the page's own pixels: the
 * 2px gap Bloom leaves, the gear's 3px margin, and rounding.
 */
const kMostPastNumberPx = 6;

// The book's text-only page. Set by the first test.
let textPage: IBookPage;

interface IGearCase {
    size: string;
    theme: string;
    fullBleed: boolean;
    pageNumbers: PageNumberPosition;
    /**
     * Whether the page number leaves the text box's bottom-left corner "clear", so the gear stays
     * there, or "covered", so the gear has to move. Only A5 Edge to Edge cases say; their gears
     * all start the same distance in from the box, and the first "clear" one is that corner.
     */
    corner?: "clear" | "covered";
}

const describeCase = (c: IGearCase) =>
    `${c.size}, ${c.theme}, ${c.fullBleed ? "full bleed" : "no full bleed"}, Page Numbers ${c.pageNumbers}`;

/**
 * Draw the book at the case's size with its appearance, click into the text page's text box, and
 * return where its gear and the page number are.
 */
async function measure(
    page: Page,
    c: IGearCase,
): Promise<IFormatGearSurroundings> {
    await setPageSize(page, c.size);
    await setBookAppearance(page, {
        cssThemeName: c.theme,
        fullBleed: c.fullBleed,
        pageNumberPosition: c.pageNumbers,
    });
    expect(
        await isPageDrawnWithFullBleed(page),
        `${describeCase(c)}: the page should be drawn ${c.fullBleed ? "with" : "without"} full bleed`,
    ).toBe(c.fullBleed);
    await goToPage(page, textPage.id);
    await clickInGroup(page, ".bloom-translationGroup", "en");
    return getFormatGearSurroundings(page);
}

test.describe("the format gear and the page number", () => {
    test("builds a book with a text-only page", async ({ page }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text");
        [textPage] = await getContentPages(page);
        await goToPage(page, textPage.id);
    });

    test("the page number never covers the gear, and the gear moves only when it would [Test Case ID 857]", async ({
        page,
    }) => {
        test.setTimeout(slowed(600000));
        const a5EdgeToEdge = { size: "A5Portrait", theme: "edge-to-edge" };
        const cases: IGearCase[] = [
            {
                ...a5EdgeToEdge,
                fullBleed: false,
                pageNumbers: "right",
                corner: "clear",
            },
            {
                ...a5EdgeToEdge,
                fullBleed: false,
                pageNumbers: "center",
                corner: "clear",
            },
            // With full bleed the number is below the text box.
            {
                ...a5EdgeToEdge,
                fullBleed: true,
                pageNumbers: "left",
                corner: "clear",
            },
            {
                ...a5EdgeToEdge,
                fullBleed: false,
                pageNumbers: "automatic",
                corner: "covered",
            },
            {
                ...a5EdgeToEdge,
                fullBleed: false,
                pageNumbers: "left",
                corner: "covered",
            },
            ...(["default", "edge-to-edge"] as const).flatMap((theme) =>
                [false, true].map((fullBleed) => ({
                    size: "Cm13Landscape",
                    theme,
                    fullBleed,
                    pageNumbers: "automatic" as const,
                })),
            ),
            ...["Ebook7x5Landscape", "Device16x9Landscape"].map((size) => ({
                size,
                theme: "edge-to-edge",
                fullBleed: false,
                pageNumbers: "automatic" as const,
            })),
        ];
        let cornerInset: number | undefined;
        for (const c of cases) {
            const m = await measure(page, c);
            const pageNumber = m.pageNumber;
            if (!pageNumber)
                throw new Error(
                    `${describeCase(c)}: the page should show a page number`,
                );
            expectNoOverlap(
                [
                    { name: "the format gear", rect: m.gear },
                    { name: "the page number", rect: pageNumber },
                ],
                describeCase(c),
            );
            if (c.corner === "clear") {
                cornerInset ??= m.insetFromTextBox;
                expect(
                    Math.abs(m.insetFromTextBox - cornerInset),
                    `${describeCase(c)}: how far the gear moved from the corner`,
                ).toBeLessThanOrEqual(kTolerancePx);
                continue;
            }
            if (c.corner === "covered") {
                if (cornerInset === undefined)
                    throw new Error('A "clear" case must come first.');
                // These cases are what makes the overlap check above mean anything: without
                // the move, the number would cover the gear here.
                expect(
                    m.insetFromTextBox - cornerInset,
                    `${describeCase(c)}: how far the gear moved from the corner`,
                ).toBeGreaterThan(kTolerancePx);
            }
            if (m.gear.x >= right(pageNumber) - kEdgeTolerance) {
                // A gear right of the number should be just past it, not further.
                expect(
                    (m.gear.x - right(pageNumber)) / m.scale,
                    `${describeCase(c)}: how far the gear is past the page number`,
                ).toBeLessThanOrEqual(kMostPastNumberPx);
            }
        }
    });
});
