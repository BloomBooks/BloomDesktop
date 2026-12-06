// The booklet PDFs of an A5 book with full bleed off and on, and what an A4 book offers instead.
// Automates Test Case ID 154, "Check bleed on PDFs", in the Notion test inventory.
//
// A booklet PDF of an A5 book puts two pages side by side on a landscape sheet of A4. The Booklet
// Cover has the four cover pages on the two sides of one sheet; the Booklet Insides has every
// other page, arranged so that the sheets printed on both sides, stacked and folded are the book's
// pages in order. The case asks that neither leaves out a page.
//
// It asks for the same at A4. Bloom makes no booklet of an A4 book: it disables both booklet modes
// for A4 and the larger sizes (PublishModel.AllowPdfBooklet, BL-4155), and the screen says why in
// a tooltip. So at A4 the test checks that both modes are disabled, and that the PDF Bloom does
// make of an A4 book, the Simple one, has every page, in order, on A4.
//
// The case then asks what full bleed does to a booklet: either the booklet modes are disabled, or
// turning full bleed on makes no difference to them. Bloom keeps the booklet modes and makes a
// booklet from pages at their trimmed size whether the book uses full bleed or not
// (PublishModel.GetPrintingWithFullBleed), so the test makes each A5 booklet again with full bleed
// on and "Exclude print bleed around page edges" ticked, as a book starts, and checks that it has
// the same sheets, at the same size, with the same boxes and the same pages on each side. Then it
// unticks that box, which asks for the bleed: Bloom then draws crop marks around every sheet, a
// booklet's too (PublishPdfApi.MakePdf), so the paper grows by a border on each side; the test
// checks that inside that border, where the trim box says to cut, is the same sheet with the same
// pages. The case notes that all this is the behavior of today, not what is wanted in the end: a
// booklet of a full bleed book could trim only the inner edges and show the bleed and crop marks
// at the outer edges of the paper. When Bloom does that, this test's last steps must change.
//
// Each picture in the book has a size no other picture has, and that is how it is recognized in a
// PDF, which does not keep a picture's name. So the test can tell which page of the book was drawn
// on which side of which sheet. Every page but the title page has a picture, and the title page
// shows the book's title, which the test reads from the PDF's text, so no page can go missing
// unseen. The inside back cover and the back cover take a picture through their Custom layout,
// and full bleed needs a subscription too, so the collection has an Enterprise one. The inside
// front cover (the credits page) is marked by the book's license badge.
//
// The UI is set to English, because the PDF & Print screen, its modes and Book and Page Settings
// are found by their labels.
//
// What is not checked: which half of a sheet a page is drawn on.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    findBookFolder,
    getContentPages,
    getShownPageId,
    typeInGroup,
    getPages,
    goToPage,
    makeBookFromTemplate,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    isPageDrawnWithFullBleed,
    okBookSettings,
    openBookSettings,
    setFullBleedInBookSettings,
} from "../helpers/bookSettings";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import {
    chooseImageFile,
    makeJpegFile,
    readImageFileSize,
    type IPixelSize,
} from "../helpers/images";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import { selectPublishDestination } from "../helpers/publish";
import { goToTitlePage } from "../helpers/titlePage";
import {
    choosePdfMode,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageDrawing,
    getPdfPreviewPicturesByPage,
    setExcludePrintBleed,
    type IPdfBox,
    type IPdfPageBoxes,
} from "../helpers/pdfPrint";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "booklet-pdfs-full-bleed",
        languages: ["en"],
        // A custom layout for a cover, and full bleed, are subscription features.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

type BookletMode = "Booklet Cover" | "Booklet Insides";
const kBookletModes: BookletMode[] = ["Booklet Cover", "Booklet Insides"];

/**
 * The least border, in millimetres, around a sheet made with print bleed that can hold its crop
 * marks. Bloom's border is 6mm; this only says that there is one.
 */
const kMinCropMarkBorderMm = 3;

/** The landscape A4 sheet that a booklet of an A5 book is printed on, in millimetres. */
const kA4LandscapeMm = { width: 297, height: 210 };
/** The sheet of the Simple PDF of an A4 book, in millimetres. */
const kA4PortraitMm = { width: 210, height: 297 };

/**
 * How far a measurement in the PDF may be from the exact figure. The PDF maker draws the page in
 * whole pixels, which makes a page a fraction of a millimetre larger than its size in millimetres.
 */
const kToleranceMm = 0.3;

/** The pictures of the front cover, the inside back cover and the back cover. */
const kFrontCoverPicture: IPixelSize = { width: 331, height: 227 };
const kInsideBackCoverPicture: IPixelSize = { width: 353, height: 233 };
const kBackCoverPicture: IPixelSize = { width: 359, height: 239 };

/**
 * One picture for each content page, in the order of the pages. With the one inside page of a
 * Basic Book's front matter, seven content pages make eight inside pages: two sheets, with no
 * blank page added.
 */
const kContentPictures: IPixelSize[] = [
    { width: 301, height: 203 },
    { width: 307, height: 209 },
    { width: 311, height: 211 },
    { width: 313, height: 219 },
    { width: 317, height: 221 },
    { width: 337, height: 223 },
    { width: 347, height: 229 },
];

/**
 * The book's title, which the title page shows. The title page has no picture, so this is how a
 * PDF shows that the title page is on it: its text, read through the PDF's ToUnicode maps.
 */
const kTitle = "Tc154BookletTitle";

/**
 * What the test reads from one booklet PDF: the boxes and the book's pictures of each side, and
 * which sides (counted from 0 in the PDF's page order) show the book's title.
 */
interface IBookletPdf {
    sheets: IPdfPageBoxes[];
    pictures: IPixelSize[][];
    sidesShowingTitle: number[];
}

/** The ids of the pages of the saved book whose classes include "cover", as Bloom tests them. */
const readCoverPageIds = (bookFolder: string): Set<string> => {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const ids = new Set<string>();
    for (const tag of html.match(/<div\b[^>]*>/g) ?? []) {
        const classes = /\sclass="([^"]*)"/.exec(tag)?.[1] ?? "";
        if (!classes.split(/\s+/).includes("bloom-page")) continue;
        const id = /\sid="([^"]*)"/.exec(tag)?.[1];
        if (id && classes.toLowerCase().includes("cover")) ids.add(id);
    }
    return ids;
};

/** The pictures on a side of a sheet, in an order that does not depend on how the PDF lists them. */
const sorted = (pictures: IPixelSize[]): IPixelSize[] =>
    [...pictures].sort((a, b) => a.width - b.width);

/** Whether two boxes are the same, within what the PDF maker's rounding allows. */
const sameBox = (a: IPdfBox | undefined, b: IPdfBox | undefined): boolean =>
    a === undefined || b === undefined
        ? a === b
        : Math.abs(a.left - b.left) <= kToleranceMm &&
          Math.abs(a.bottom - b.bottom) <= kToleranceMm &&
          Math.abs(a.right - b.right) <= kToleranceMm &&
          Math.abs(a.top - b.top) <= kToleranceMm;

const describeBox = (box: IPdfBox | undefined): string =>
    box
        ? `${(box.right - box.left).toFixed(1)}x${(box.top - box.bottom).toFixed(1)}mm at ${box.left.toFixed(1)},${box.bottom.toFixed(1)}`
        : "none";

/** Whether a sheet is `size`, within what the PDF maker's rounding allows. */
const isSheetOfSize = (
    sheet: IPdfPageBoxes,
    size: { width: number; height: number },
): boolean =>
    Math.abs(sheet.paper.right - sheet.paper.left - size.width) <=
        kToleranceMm &&
    Math.abs(sheet.paper.top - sheet.paper.bottom - size.height) <=
        kToleranceMm;

test("an A5 book's booklet cover and insides leave out no page and are the same with full bleed on, and an A4 book offers no booklet but a Simple PDF with every page [Test Case ID 154]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(900000));
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        "Make an A5 book with a different picture on the covers and on each content page",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            expect(
                await getPageSize(page),
                "test setup: a Basic Book should be A5 portrait",
            ).toBe("A5Portrait");
            await addPage(page, "Basic Text & Image", kContentPictures.length);
            const contentPages = await getContentPages(page);
            expect(
                contentPages,
                "test setup: the book should have a content page for each picture",
            ).toHaveLength(kContentPictures.length);
            const pageIds = (await getPages(page)).map((p) => p.id);
            // The inside back cover and the back cover are the last two pages.
            const pictures = new Map<string, IPixelSize>([
                [pageIds[0], kFrontCoverPicture],
                [pageIds[pageIds.length - 2], kInsideBackCoverPicture],
                [pageIds[pageIds.length - 1], kBackCoverPicture],
                ...contentPages.map(
                    (p, i) =>
                        [p.id, kContentPictures[i]] as [string, IPixelSize],
                ),
            ]);
            for (const [index, [pageId, size]] of [...pictures].entries()) {
                const file = testInfo.outputPath(`picture-${index}.jpg`);
                await makeJpegFile(page, file, size.width, size.height);
                await goToPage(page, pageId);
                if (
                    size !== kFrontCoverPicture &&
                    !contentPages.some((p) => p.id === pageId)
                )
                    await choosePageLayout(page, "Custom");
                await chooseImageFile(page, file);
            }
            // The title is typed on the front cover, and Bloom shows it on the title page too.
            // Leaving the cover saves it.
            await goToPage(page, pageIds[0]);
            await typeInGroup(page, ".bookTitle", "en", kTitle);
            await goToTitlePage(page);
            const titlePageId = await getShownPageId(page);
            // Bloom renames the book's folder to match its new title.
            const folder = await findBookFolder(page, kTitle);
            return { folder, pageIds, pictures, titlePageId };
        },
    );
    if (!book) throw new Error("The book was never made.");
    const { pageIds, pictures, titlePageId } = book;
    // The credits page, the inside front cover, shows the book's license badge, which Bloom keeps
    // in the book folder.
    const licenseBadge = readImageFileSize(
        Path.join(book.folder, "license.png"),
    );
    expect(
        [...pictures.values()].some(
            (p) =>
                p.width === licenseBadge.width &&
                p.height === licenseBadge.height,
        ),
        "test setup: the license badge should differ in size from the test's own pictures",
    ).toBe(false);
    pictures.set(pageIds[1], licenseBadge);

    /**
     * The pictures on one side of a sheet that mark a page of the book, sorted. Bloom draws
     * pictures of its own on some pages, which say nothing about where the book's pages went.
     */
    const ourPictures = (drawn: IPixelSize[]): IPixelSize[] =>
        sorted(
            drawn.filter((p) =>
                [...pictures.values()].some(
                    (ours) =>
                        ours.width === p.width && ours.height === p.height,
                ),
            ),
        );
    const pictureOfPage = (id: string): IPixelSize[] => {
        const picture = pictures.get(id);
        return picture ? [picture] : [];
    };

    // Bloom puts in the Booklet Cover each page whose classes say "cover", and every other page in
    // the Booklet Insides (Book.cs, GetDomForPdf).
    const coverClassed = readCoverPageIds(book.folder);
    const pagesOf: Record<BookletMode, string[]> = {
        "Booklet Cover": pageIds.filter((id) => coverClassed.has(id)),
        "Booklet Insides": pageIds.filter((id) => !coverClassed.has(id)),
    };
    expect(
        pagesOf["Booklet Cover"],
        "test setup: the book should have four cover pages: front, inside front, inside back and back",
    ).toEqual([
        pageIds[0],
        pageIds[1],
        pageIds[pageIds.length - 2],
        pageIds[pageIds.length - 1],
    ]);
    expect(
        pagesOf["Booklet Insides"].length,
        "test setup: the inside pages should fill whole sheets (four pages to a sheet), so that the PDF maker adds no blank page",
    ).toBe(8);
    expect(
        titlePageId,
        "test setup: the title page should be the first inside page",
    ).toBe(pagesOf["Booklet Insides"][0]);

    /** The sides (or sheets) of the previewed PDF that show the book's title, counted from 0. */
    const sidesShowingTitle = async (sideCount: number): Promise<number[]> => {
        const sides: number[] = [];
        for (let i = 0; i < sideCount; i++) {
            const { texts } = await getPdfPreviewPageDrawing(page, i);
            if (
                texts
                    .map((t) => t.text)
                    .join("")
                    .includes(kTitle)
            )
                sides.push(i);
        }
        return sides;
    };

    // A booklet's pages, numbered from 1 in the order they are read, go on the sheets so that
    // folding the stack puts them in order: of N pages, the first side of the first sheet has
    // pages N and 1, its other side 2 and N-1, the next sheet N-2 and 3, then 4 and N-3, and so on.
    const sidesOfBooklet = (ids: string[]): IPixelSize[][] => {
        const sides: IPixelSize[][] = [];
        for (
            let low = 0, high = ids.length - 1;
            low < high;
            low += 2, high -= 2
        ) {
            sides.push(
                sorted([
                    ...pictureOfPage(ids[high]),
                    ...pictureOfPage(ids[low]),
                ]),
            );
            sides.push(
                sorted([
                    ...pictureOfPage(ids[low + 1]),
                    ...pictureOfPage(ids[high - 1]),
                ]),
            );
        }
        return sides;
    };

    /**
     * Make one booklet PDF from the Edit tab, the way a person does, and read it. Leaving the
     * Publish tab gives the PDF & Print screen a fresh start, with no mode chosen.
     */
    const makeBooklet = async (mode: BookletMode): Promise<IBookletPdf> => {
        await switchTab(page, "edit");
        await waitForEditablePage(page);
        await choosePdfMode(page, mode);
        const sheets = await getPdfPreviewPageBoxes(page);
        return {
            sheets,
            pictures: (await getPdfPreviewPicturesByPage(page, true)).map(
                ourPictures,
            ),
            sidesShowingTitle: await sidesShowingTitle(sheets.length),
        };
    };

    /** Check one booklet of the A5 book: its sides, their size, and the pages on each. */
    const expectWholeA5Booklet = (pdf: IBookletPdf, mode: BookletMode) => {
        const ids = pagesOf[mode];
        expect(
            pdf.sheets,
            `The ${mode} PDF should have two sides of a sheet for each four of its ${ids.length} pages.`,
        ).toHaveLength(ids.length / 2);
        for (const [index, sheet] of pdf.sheets.entries())
            expect(
                isSheetOfSize(sheet, kA4LandscapeMm),
                `Side ${index + 1} of the ${mode} PDF should be landscape A4, but its paper is ${describeBox(sheet.paper)}.`,
            ).toBe(true);
        expect(
            pdf.pictures,
            `The ${mode} PDF should draw each of its pages' pictures on the side of the sheet that puts it in order when folded, with none missing.`,
        ).toEqual(sidesOfBooklet(ids));
        // The pictures leave one gap: the title page, which has none. Its title fills it. The
        // title page is the first inside page, so it goes on the first side, beside the last.
        if (mode === "Booklet Insides")
            expect(
                pdf.sidesShowingTitle,
                "The Booklet Insides PDF should show the book's title on its first side, where the title page goes, and on no other.",
            ).toEqual([0]);
    };

    const madeWithoutBleed = new Map<BookletMode, IBookletPdf>();
    for (const mode of kBookletModes) {
        await step(
            `Full bleed off, A5: the ${mode} has every page, on landscape A4`,
            async () => {
                const pdf = await makeBooklet(mode);
                expectWholeA5Booklet(pdf, mode);
                madeWithoutBleed.set(mode, pdf);
            },
        );
    }

    await step(
        "A4: both booklet modes are disabled, and the Simple PDF has every page, in order, on A4",
        async () => {
            await switchTab(page, "edit");
            await waitForEditablePage(page);
            await setPageSize(page, "A4Portrait");
            await selectPublishDestination(page, "PDF & Print");
            for (const mode of kBookletModes)
                await expect(
                    page.locator("button", {
                        has: page.getByText(mode, { exact: true }),
                    }),
                    `Bloom makes no booklet of an A4 book, so the ${mode} mode should be disabled.`,
                ).toBeDisabled({ timeout: slowed(30000) });
            await switchTab(page, "edit");
            await waitForEditablePage(page);
            await choosePdfMode(page, "Simple");
            const sheets = await getPdfPreviewPageBoxes(page);
            expect(
                sheets,
                "The Simple PDF of the A4 book should have one sheet for each page of the book.",
            ).toHaveLength(pageIds.length);
            for (const [index, sheet] of sheets.entries())
                expect(
                    isSheetOfSize(sheet, kA4PortraitMm),
                    `Sheet ${index + 1} of the A4 book's Simple PDF should be portrait A4, but its paper is ${describeBox(sheet.paper)}.`,
                ).toBe(true);
            expect(
                (await getPdfPreviewPicturesByPage(page)).map(ourPictures),
                "The Simple PDF of the A4 book should draw each page's picture on that page's sheet, in the book's order.",
            ).toEqual(pageIds.map(pictureOfPage));
            const titleSheet = pageIds.indexOf(titlePageId!);
            expect(
                await sidesShowingTitle(sheets.length),
                `The Simple PDF of the A4 book should show the book's title on the title page's sheet, sheet ${titleSheet + 1}.`,
            ).toContain(titleSheet);
        },
    );

    await step(
        "Back at A5, turn on Use full bleed page layout, leaving Exclude print bleed around page edges ticked",
        async () => {
            await switchTab(page, "edit");
            await waitForEditablePage(page);
            await setPageSize(page, "A5Portrait");
            await openBookSettings(page, "Print Publishing");
            await setFullBleedInBookSettings(page, true);
            await okBookSettings(page);
            expect(
                await isPageDrawnWithFullBleed(page),
                "test setup: Bloom is not drawing the book's pages with full bleed.",
            ).toBe(true);
            await setExcludePrintBleed(page, true);
        },
    );

    for (const mode of kBookletModes) {
        await step(
            `Full bleed on, A5: the ${mode} is the same as with full bleed off`,
            async () => {
                const before = madeWithoutBleed.get(mode);
                if (!before)
                    throw new Error(
                        `The ${mode} PDF made with full bleed off was never read.`,
                    );
                const pdf = await makeBooklet(mode);
                expect(
                    pdf.sheets,
                    `With full bleed on, the ${mode} PDF should have as many sides as with it off.`,
                ).toHaveLength(before.sheets.length);
                for (const [index, sheet] of pdf.sheets.entries()) {
                    const was = before.sheets[index];
                    for (const box of ["paper", "trim", "bleed"] as const)
                        expect(
                            sameBox(sheet[box], was[box]),
                            `With full bleed on, side ${index + 1} of the ${mode} PDF has a ${box} box of ${describeBox(sheet[box])}, where with it off it had ${describeBox(was[box])}.`,
                        ).toBe(true);
                }
                expect(
                    pdf.pictures,
                    `With full bleed on, the ${mode} PDF should draw the same pages on each side as with it off.`,
                ).toEqual(before.pictures);
                expect(
                    pdf.sidesShowingTitle,
                    `With full bleed on, the ${mode} PDF should show the book's title on the same sides as with it off.`,
                ).toEqual(before.sidesShowingTitle);
            },
        );
    }

    await step(
        "Untick Exclude print bleed around page edges, which asks for the bleed and crop marks",
        async () => {
            await switchTab(page, "edit");
            await waitForEditablePage(page);
            await setExcludePrintBleed(page, false);
        },
    );

    for (const mode of kBookletModes) {
        await step(
            `Full bleed on with print bleed, A5: the ${mode} is the same sheet as with full bleed off, inside a border for crop marks`,
            async () => {
                const before = madeWithoutBleed.get(mode);
                if (!before)
                    throw new Error(
                        `The ${mode} PDF made with full bleed off was never read.`,
                    );
                const pdf = await makeBooklet(mode);
                expect(
                    pdf.sheets,
                    `With print bleed, the ${mode} PDF should have as many sides as with full bleed off.`,
                ).toHaveLength(before.sheets.length);
                // Bloom draws crop marks around every sheet when the PDF has its print bleed
                // (PublishPdfApi.MakePdf), so the paper grows by a border on every side. The cut
                // (the trim box) is still where the sheet made without full bleed ends.
                for (const [index, sheet] of pdf.sheets.entries()) {
                    const was = before.sheets[index].paper;
                    const trim = sheet.trim;
                    if (!trim)
                        throw new Error(
                            `With print bleed, side ${index + 1} of the ${mode} PDF records no trim box.`,
                        );
                    const border = trim.left - sheet.paper.left;
                    const where = `side ${index + 1} of the ${mode} PDF made with print bleed`;
                    expect(
                        border,
                        `The paper of ${where} should have a border for crop marks around its trim box, but the border is ${border.toFixed(1)}mm.`,
                    ).toBeGreaterThan(kMinCropMarkBorderMm);
                    expect(
                        sameBox(
                            {
                                left: trim.left - border,
                                bottom: trim.bottom - border,
                                right: trim.right - border,
                                top: trim.top - border,
                            },
                            was,
                        ),
                        `The trim box of ${where} is ${describeBox(trim)}; it should be the ${describeBox(was)} sheet made with full bleed off.`,
                    ).toBe(true);
                    expect(
                        sameBox(sheet.paper, {
                            left: trim.left - border,
                            bottom: trim.bottom - border,
                            right: trim.right + border,
                            top: trim.top + border,
                        }),
                        `The paper of ${where} is ${describeBox(sheet.paper)}; it should have the same border on every side of its trim box, ${describeBox(trim)}.`,
                    ).toBe(true);
                }
                expect(
                    pdf.pictures,
                    `With print bleed, the ${mode} PDF should draw the same pages on each side as with full bleed off.`,
                ).toEqual(before.pictures);
                expect(
                    pdf.sidesShowingTitle,
                    `With print bleed, the ${mode} PDF should show the book's title on the same sides as with full bleed off.`,
                ).toEqual(before.sidesShowingTitle);
            },
        );
    }
});
