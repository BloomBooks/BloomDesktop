// The Default theme at the ten page sizes that testers look at by eye.
// Automates part of Test Case ID 95, "Default Theme Common Sizes", in the Notion test inventory.
//
// The case asks a tester to check that pages and covers look reasonable in the Default theme at
// A5, A6, Letter and Half-Letter, each portrait and landscape, and at Device 16x9 portrait and
// landscape, using Image on Left rather than Image above Text for the landscape books. "Looks
// reasonable" is a person's judgment, but the faults it catches can be measured: a margin that is
// not the theme's (BL-17283 was such a fault, at 13cm Square), text or a picture that runs past
// the margin, a page number printed over the text, a box that does not fit.
//
// One book is made with a title and a picture on its front cover and two content pages, one Basic
// Text & Image and one Image on Left, each with a picture and a sentence. It stays in the Default
// theme, with page numbers in their automatic place, and the test draws it at each size in turn.
// At each size:
//
//  - The front cover's margin box is the theme's margin for that size from each edge, and the
//    title and the picture are wholly inside it.
//  - Each content page's margin box is the theme's margin from each edge, with the gutter on the
//    inner edge at the sizes that have one, and the extra room for the page number at the bottom
//    at the sizes that need it. Every text area and the picture are wholly inside it.
//  - Each content page draws its number, visible and wholly on the page, and the number's top is
//    below every text area.
//  - No page shows an overflow mark.
//
// What stays manual: whether each size looks reasonable to a person beyond those checks (how the
// words and the picture sit on the page, and how the cover looks as a whole).

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    type IBookPage,
} from "../helpers/bookMaking";
import { setBookAppearance } from "../helpers/bookSettings";
import { chooseImageFile, makeJpegFile } from "../helpers/images";
import { expectNoOverflowMarks } from "../helpers/overflowMarks";
import { getPageNumberShown } from "../helpers/pageNumbers";
import {
    expectDistancesFromEdge,
    getDistancesFromEdge,
    getMarginBoxDistancesFromEdge,
    kMarginToleranceMm,
    type IDistancesFromEdge,
} from "../helpers/pageMargins";
import { setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "default-theme-common-sizes",
        languages: ["en"],
    },
});

test.describe.configure({ mode: "serial" });

/** 10 CSS px, the Default theme's margin on Device sizes, in millimetres. */
const kTenPxInMm = (10 * 25.4) / 96;

/**
 * The sizes the case lists, with the Default theme's margins for each, in millimetres, as
 * appearance-theme-default.css gives them: the margin on every edge, the gutter added on a content
 * page's inner edge, and the room added below a numbered page's margin for its number.
 */
const kSizes: {
    id: string;
    margin: number;
    gutter: number;
    numberRoom: number;
}[] = [
    { id: "A5Portrait", margin: 12, gutter: 0, numberRoom: 0 },
    { id: "A5Landscape", margin: 12, gutter: 0, numberRoom: 0 },
    { id: "A6Portrait", margin: 10, gutter: 0, numberRoom: 0 },
    { id: "A6Landscape", margin: 10, gutter: 0, numberRoom: 0 },
    { id: "LetterPortrait", margin: 15, gutter: 10, numberRoom: 0 },
    { id: "LetterLandscape", margin: 15, gutter: 10, numberRoom: 0 },
    { id: "HalfLetterPortrait", margin: 12, gutter: 0, numberRoom: 0 },
    { id: "HalfLetterLandscape", margin: 12, gutter: 0, numberRoom: 0 },
    { id: "Device16x9Portrait", margin: kTenPxInMm, gutter: 0, numberRoom: 8 },
    { id: "Device16x9Landscape", margin: kTenPxInMm, gutter: 0, numberRoom: 8 },
];

// Set by the first test.
let frontCover: IBookPage;
let contentPages: IBookPage[];

/** The visible text boxes of the page being edited, leaving out any inside a picture. */
function textBoxes(page: Page): Locator {
    return editablePageFrame(page).locator(
        ".bloom-page .marginBox .bloom-translationGroup:not(.bloom-canvas .bloom-translationGroup):visible",
    );
}

/** The page's first picture box. */
function pictureBox(page: Page): Locator {
    return editablePageFrame(page)
        .locator(".bloom-page .marginBox .bloom-canvas")
        .first();
}

/**
 * Assert that `inner`, measured from the page's edges, lies wholly inside `marginBox`, measured the
 * same way: no side of it is nearer the edge than the margin box's.
 */
function expectInsideMarginBox(
    inner: IDistancesFromEdge,
    marginBox: IDistancesFromEdge,
    what: string,
): void {
    const outside = (Object.keys(marginBox) as (keyof IDistancesFromEdge)[])
        .filter((side) => inner[side] < marginBox[side] - kMarginToleranceMm)
        .map(
            (side) =>
                `its ${side} is ${inner[side].toFixed(1)}mm from the edge, but the margin box's is ${marginBox[side].toFixed(1)}mm`,
        );
    expect(
        outside,
        `${what} should be wholly inside the margin box: ${outside.join("; ")}`,
    ).toEqual([]);
}

test.describe("the Default theme at each size the case lists [Test Case ID 95]", () => {
    test("builds a book with a cover picture and two picture pages", async ({
        page,
    }, testInfo) => {
        test.setTimeout(slowed(300000));
        await makeBookFromTemplate(page, "Basic Book");
        await setBookAppearance(page, {
            cssThemeName: "default",
            fullBleed: false,
            pageNumberPosition: "automatic",
        });
        await addPage(page, "Basic Text & Image");
        await addPage(page, "Image on Left");
        contentPages = await getContentPages(page);
        expect(
            contentPages,
            "test setup: the book should have two content pages",
        ).toHaveLength(2);
        [frontCover] = await getPages(page);

        const pictureFile = testInfo.outputPath("picture.jpg");
        await makeJpegFile(page, pictureFile, 600, 400);
        await goToPage(page, frontCover.id);
        await typeInGroup(page, ".bookTitle", "en", "The Rain Came");
        await chooseImageFile(page, pictureFile);
        for (const contentPage of contentPages) {
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, pictureFile);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                "The rain came down on the village all night.",
            );
        }
    });

    for (const size of kSizes) {
        test(`at ${size.id}, the cover and the pages keep inside the theme's margins`, async ({
            page,
        }) => {
            test.setTimeout(slowed(300000));
            await setPageSize(page, size.id);

            await goToPage(page, frontCover.id);
            const coverMargins = await getMarginBoxDistancesFromEdge(page);
            expectDistancesFromEdge(
                coverMargins,
                {
                    left: size.margin,
                    right: size.margin,
                    top: size.margin,
                    bottom: size.margin,
                },
                `${size.id} front cover: the margin box`,
            );
            expectInsideMarginBox(
                await getDistancesFromEdge(
                    editablePageFrame(page)
                        .locator(".bloom-page .marginBox .bookTitle")
                        .first(),
                ),
                coverMargins,
                `${size.id} front cover: the title`,
            );
            expectInsideMarginBox(
                await getDistancesFromEdge(pictureBox(page)),
                coverMargins,
                `${size.id} front cover: the picture`,
            );
            await expectNoOverflowMarks(
                page,
                `${size.id} front cover: nothing should be marked as overflowing`,
            );

            for (const [index, contentPage] of contentPages.entries()) {
                const what = `${size.id} content page ${index + 1}`;
                await goToPage(page, contentPage.id);

                const shown = await getPageNumberShown(page);
                expect(shown.drawn, `${what}: should show its number`).toBe(
                    true,
                );
                expect(
                    shown.colorAlpha,
                    `${what}: the page number should not be transparent`,
                ).toBeGreaterThan(0);
                const numberOffPage = [
                    shown.box.left < 0 && `its left is ${shown.box.left}px`,
                    shown.box.top < 0 && `its top is ${shown.box.top}px`,
                    shown.box.right > shown.pageWidth &&
                        `its right is ${shown.box.right}px of ${shown.pageWidth}px`,
                    shown.box.bottom > shown.pageHeight &&
                        `its bottom is ${shown.box.bottom}px of ${shown.pageHeight}px`,
                ].filter(Boolean);
                expect(
                    numberOffPage,
                    `${what}: the page number should lie wholly on the page`,
                ).toEqual([]);
                // The gutter goes on the edge at the fold: the right edge of a left-hand page.
                const onLeft = shown.side === "side-left";
                const margins = await getMarginBoxDistancesFromEdge(page);
                expectDistancesFromEdge(
                    margins,
                    {
                        left: size.margin + (onLeft ? 0 : size.gutter),
                        right: size.margin + (onLeft ? size.gutter : 0),
                        top: size.margin,
                        bottom: size.margin + size.numberRoom,
                    },
                    `${what} (${shown.side}): the margin box`,
                );

                const boxes = await textBoxes(page).all();
                expect(
                    boxes.length,
                    `${what}: should have a text box to measure`,
                ).toBeGreaterThan(0);
                const pxPerMm = shown.pageWidth / shown.pageWidthMm;
                const numberTopFromBottomMm =
                    (shown.pageHeight - shown.box.top) / pxPerMm;
                for (const [boxIndex, box] of boxes.entries()) {
                    const textArea = await getDistancesFromEdge(box, true);
                    expectInsideMarginBox(
                        textArea,
                        margins,
                        `${what}: text area ${boxIndex + 1}`,
                    );
                    expect(
                        numberTopFromBottomMm,
                        `${what}: how far the top of the page number is from the bottom of the ` +
                            `page, in mm, which must be no more than the ` +
                            `${textArea.bottom.toFixed(2)}mm between text area ${boxIndex + 1} ` +
                            `and the bottom of the page`,
                    ).toBeLessThanOrEqual(textArea.bottom + kMarginToleranceMm);
                }
                expectInsideMarginBox(
                    await getDistancesFromEdge(pictureBox(page)),
                    margins,
                    `${what}: the picture`,
                );
                await expectNoOverflowMarks(
                    page,
                    `${what}: nothing should be marked as overflowing`,
                );
            }
        });
    }
});
