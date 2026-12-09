// The Edge to Edge page theme (once called Zero Margin) on the four Ebook page sizes.
// Automates part of Test Case ID 96 in the Notion test inventory.
//
// Edge to Edge takes the margins off numbered content pages, so that pictures reach the edge of
// the screen, and gives front and back matter pages, the covers among them, a small margin of
// their own. The page number is drawn inside the page: over the content on the landscape sizes,
// and in a strip that the theme keeps for it at the bottom of the two tall portrait sizes.
//
// One book with one picture page is given the theme through Book and Page Settings, the way a
// person does, and is then drawn at each Ebook size in turn. On every size the test measures the
// content page's margins and where its page number is drawn, and then the margins of every front
// and back matter page. full-bleed-text-margins.spec.ts (Test Case ID 846) measures the same
// margins at A5, with and without full bleed.
//
// What stays manual: whether the page numbers and margins look reasonable. The test measures
// where they are; it does not judge how the page looks as a whole.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    choosePageThemeInBookSettings,
    getBookAppearance,
    isPageDrawnWithFullBleed,
    okBookSettings,
    openBookSettings,
    setBookAppearance,
} from "../helpers/bookSettings";
import { getPageNumberShown } from "../helpers/pageNumbers";
import {
    expectDistancesFromEdge,
    getMarginBoxDistancesFromEdge,
    kMarginToleranceMm,
} from "../helpers/pageMargins";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "edge-to-edge-ebook-sizes", languages: ["en"] },
});

test.describe.configure({ mode: "serial" });

/** The theme, by the name of its file and by the name the Page Theme list shows. */
const kEdgeToEdgeTheme = "edge-to-edge";
const kEdgeToEdgeThemeLabel = "Edge to Edge";

/**
 * The Ebook page sizes, by layout id, with the names the size menu shows for them, and the room
 * Edge to Edge leaves below a content page's margin box for the page number, in mm. On the two
 * tall portrait sizes a content page usually has its picture on top and its text at the bottom,
 * so the theme keeps a strip at the bottom for the number (--pageNumber-extra-height); on the
 * others the number is drawn over the content.
 */
const kEbookSizes = [
    { id: "Device16x9Portrait", name: "Ebook 9x16 Portrait", numberRoomMm: 12 },
    {
        id: "Device16x9Landscape",
        name: "Ebook 16x9 Landscape",
        numberRoomMm: 0,
    },
    { id: "Ebook2x3Portrait", name: "Ebook 2x3 Portrait", numberRoomMm: 12 },
    { id: "Ebook7x5Landscape", name: "Ebook 7x5 Landscape", numberRoomMm: 0 },
];

/** Edge to Edge's margin on front and back matter when there is no bleed
 * (appearance-theme-edge-to-edge.css). */
const kEdgeToEdgeXmatterMarginMm = 3;

/** The same distance on all four sides. */
const allSides = (mm: number) => ({ left: mm, top: mm, right: mm, bottom: mm });

// The book's picture page, and its front and back matter pages. Set by the first test.
let contentPage: IBookPage;
let xmatterPages: IBookPage[];

/** Put the book in the Edge to Edge theme, unless it is in it already. */
async function useEdgeToEdgeTheme(page: Page): Promise<void> {
    if ((await getBookAppearance(page)).cssThemeName !== kEdgeToEdgeTheme)
        await setBookAppearance(page, { cssThemeName: kEdgeToEdgeTheme });
}

test.describe("Edge to Edge theme on the Ebook sizes", () => {
    test("builds a book with a picture page", async ({ page }) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        [contentPage] = await getContentPages(page);
        xmatterPages = (await getPages(page)).filter((p) => !p.isContentPage);
        // The covers are among the pages measured, as the case asks.
        expect(
            xmatterPages.map((p) => p.caption).join(", "),
            "the book's front and back matter pages",
        ).toMatch(/cover/i);
        expect((await getBookAppearance(page)).cssThemeName).toBe("default");
    });

    test("choosing the theme in Book and Page Settings takes the margins off an Ebook content page [Test Case ID 96]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await setPageSize(page, kEbookSizes[0].id);
        await goToPage(page, contentPage.id);
        // In the Default theme the content page has margins, so what is measured after the change
        // is the theme's doing.
        const before = await getMarginBoxDistancesFromEdge(page);
        expect(
            Math.min(...Object.values(before)),
            "the Default theme's smallest margin on the content page, in mm",
        ).toBeGreaterThan(1);

        // THE ACTION UNDER TEST: choose the theme in the dialog and press OK.
        await openBookSettings(page, "Theme & Layout");
        await choosePageThemeInBookSettings(page, kEdgeToEdgeThemeLabel);
        await okBookSettings(page);

        expect((await getBookAppearance(page)).cssThemeName).toBe(
            kEdgeToEdgeTheme,
        );
        await goToPage(page, contentPage.id);
        expectDistancesFromEdge(
            await getMarginBoxDistancesFromEdge(page),
            { ...allSides(0), bottom: kEbookSizes[0].numberRoomMm },
            "the content page's margins",
        );
    });

    for (const size of kEbookSizes) {
        test(`at ${size.name}, content pages have no margin but the page number's room, show their page number on the page, and front and back matter pages have a small margin [Test Case ID 96]`, async ({
            page,
        }) => {
            test.setTimeout(slowed(300000));
            await useEdgeToEdgeTheme(page);
            if ((await getPageSize(page)) !== size.id)
                await setPageSize(page, size.id);

            await goToPage(page, contentPage.id);
            expect(await getPageSize(page)).toBe(size.id);
            // The margins below are the ones without bleed, which an Ebook never has.
            expect(await isPageDrawnWithFullBleed(page)).toBe(false);
            expectDistancesFromEdge(
                await getMarginBoxDistancesFromEdge(page),
                { ...allSides(0), bottom: size.numberRoomMm },
                `at ${size.name}, the content page's margins`,
            );

            const shown = await getPageNumberShown(page);
            expect(
                shown.drawn,
                `at ${size.name}, the content page should show its number`,
            ).toBe(true);
            expect(shown.pageNumber).not.toBe("");
            expect(shown.text).toBe(shown.pageNumber);
            // drawn does not look at the number's colour or size, so a number that could not be
            // seen would still count as drawn.
            expect(
                shown.colorAlpha,
                `at ${size.name}, the opacity of the page number's colour`,
            ).toBeGreaterThan(0);
            expect(
                shown.fontSizePx,
                `at ${size.name}, the page number's font size in px`,
            ).toBeGreaterThan(0);
            const outside = [
                shown.box.left < 0 && `its left is ${shown.box.left}px`,
                shown.box.top < 0 && `its top is ${shown.box.top}px`,
                shown.box.right > shown.pageWidth &&
                    `its right is ${shown.box.right}px of ${shown.pageWidth}px`,
                shown.box.bottom > shown.pageHeight &&
                    `its bottom is ${shown.box.bottom}px of ${shown.pageHeight}px`,
            ].filter(Boolean);
            expect(
                outside,
                `at ${size.name}, the page number should be drawn inside the page`,
            ).toEqual([]);
            expect(
                shown.onTop,
                `at ${size.name}, the page number should not be covered (${shown.coveredBy})`,
            ).toBe(true);
            if (size.numberRoomMm > 0) {
                const pxPerMm = shown.pageWidth / shown.pageWidthMm;
                const topFromBottomMm =
                    (shown.pageHeight - shown.box.top) / pxPerMm;
                expect(
                    topFromBottomMm,
                    `at ${size.name}, how far the top of the page number is from the bottom of the ` +
                        `page, in mm, which must be within the ${size.numberRoomMm}mm kept for it`,
                ).toBeLessThanOrEqual(size.numberRoomMm + kMarginToleranceMm);
            }

            for (const xmatterPage of xmatterPages) {
                await goToPage(page, xmatterPage.id);
                expectDistancesFromEdge(
                    await getMarginBoxDistancesFromEdge(page),
                    allSides(kEdgeToEdgeXmatterMarginMm),
                    `at ${size.name}, the ${xmatterPage.caption} page's margins`,
                );
            }
        });
    }
});
