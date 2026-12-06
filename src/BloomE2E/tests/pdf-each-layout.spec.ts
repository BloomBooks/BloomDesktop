// A Simple PDF of the book at every page size and orientation the book offers.
// Automates Test Case ID 146, "PDF Generation Each Layout", in the Notion test inventory.
//
// The case: for each layout the book's settings offer, portrait and landscape where the layout has
// both, publish a PDF; confirm that it is made correctly and that its page numbers are there and
// right. A Basic Book offers every layout Bloom has, so the test first checks that the book offers
// exactly the layouts it knows the paper size of: a layout added to Bloom later fails that check
// until it is added here, rather than going untested.
//
// One book goes through every layout, as a person would do it. It has a picture on its front cover
// and three content pages, each with a picture of a size no other picture has (a PDF does not keep
// a picture's name, so its size is how it is recognized) and a word no other page has. For each
// layout the test sets the size, then shows every page in the Edit tab, as the case's note says a
// person must after changing the size (BL-16259), and makes the Simple PDF. Then:
//
//  - The PDF has one sheet for each page of the book, and every sheet is the layout's size.
//  - Each content page's word and picture are drawn on that page's sheet, and the front cover's
//    picture on the first sheet, each wholly on the paper, and the picture not wholly clipped.
//  - Each content page, and no other page, draws one page number, on the paper; the numbers follow
//    one after another and are the same in every layout.
//
// What stays manual: whether each PDF looks right to a person beyond those checks (how the words
// and pictures sit on the page). Which number the first content page gets is not checked against
// a rule, only that every layout gives the same numbers.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    chooseImageFile,
    makeJpegFile,
    type IPixelSize,
} from "../helpers/images";
import {
    getPageSize,
    getPageSizeChoices,
    setPageSize,
} from "../helpers/pageSize";
import {
    choosePdfMode,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageDrawing,
    type IPdfBox,
    type IPdfTextRun,
} from "../helpers/pdfPrint";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "pdf-each-layout", languages: ["en"] },
});

const kMmPerInch = 25.4;
const kMmPerCssPixel = kMmPerInch / 96;

/**
 * The paper size of each layout, in millimetres, as src/content/bookLayout/paperDimensions.less
 * gives it, in the order Bloom offers them (SizeAndOrientation.cs, GetLayoutChoices).
 */
const kLayouts: { id: string; width: number; height: number }[] = [
    { id: "A5Portrait", width: 148, height: 210 },
    { id: "A5Landscape", width: 210, height: 148 },
    { id: "A6Portrait", width: 105, height: 148 },
    { id: "A6Landscape", width: 148, height: 105 },
    { id: "A4Portrait", width: 210, height: 297 },
    { id: "A4Landscape", width: 297, height: 210 },
    { id: "A3Portrait", width: 297, height: 420 },
    { id: "A3Landscape", width: 420, height: 297 },
    { id: "B5Portrait", width: 176, height: 250 },
    { id: "LetterPortrait", width: 8.5 * kMmPerInch, height: 11 * kMmPerInch },
    { id: "LetterLandscape", width: 11 * kMmPerInch, height: 8.5 * kMmPerInch },
    { id: "LegalPortrait", width: 8.5 * kMmPerInch, height: 14 * kMmPerInch },
    { id: "LegalLandscape", width: 14 * kMmPerInch, height: 8.5 * kMmPerInch },
    {
        id: "HalfLetterPortrait",
        width: 5.5 * kMmPerInch,
        height: 8.5 * kMmPerInch,
    },
    {
        id: "HalfLetterLandscape",
        width: 8.5 * kMmPerInch,
        height: 5.5 * kMmPerInch,
    },
    {
        id: "HalfFolioPortrait",
        width: 6.5 * kMmPerInch,
        height: 8.5 * kMmPerInch,
    },
    {
        id: "QuarterLetterPortrait",
        width: 4.25 * kMmPerInch,
        height: 5.5 * kMmPerInch,
    },
    {
        id: "QuarterLetterLandscape",
        width: 5.5 * kMmPerInch,
        height: 4.25 * kMmPerInch,
    },
    { id: "Device16x9Portrait", width: 100, height: 1600 / 9 },
    { id: "Device16x9Landscape", width: 1600 / 9, height: 100 },
    {
        id: "Ebook2x3Portrait",
        width: 475 * kMmPerCssPixel,
        height: 700 * kMmPerCssPixel,
    },
    {
        id: "Ebook7x5Landscape",
        width: 959 * kMmPerCssPixel,
        height: 690 * kMmPerCssPixel,
    },
    { id: "Cm13Landscape", width: 130, height: 130 },
    {
        id: "USComicPortrait",
        width: 6.625 * kMmPerInch,
        height: 10.25 * kMmPerInch,
    },
    { id: "Size6x9Portrait", width: 6 * kMmPerInch, height: 9 * kMmPerInch },
    { id: "Size6x9Landscape", width: 9 * kMmPerInch, height: 6 * kMmPerInch },
];

/**
 * How far a sheet of the PDF may be from the layout's size. The PDF maker draws the page in whole
 * pixels, which can make a sheet up to a pixel (0.26mm) larger or smaller.
 */
const kToleranceMm = 0.3;

const kFrontCoverPicture: IPixelSize = { width: 331, height: 227 };

/** Each content page's word and picture, in the order of the pages. */
const kContentPages: { word: string; picture: IPixelSize }[] = [
    { word: "Aardvark", picture: { width: 301, height: 203 } },
    { word: "Buffalo", picture: { width: 307, height: 209 } },
    { word: "Chameleon", picture: { width: 311, height: 211 } },
];

/** Whether `inner` lies wholly within `outer`, allowing for rounding. */
const isWithin = (inner: IPdfBox, outer: IPdfBox): boolean =>
    inner.left >= outer.left - kToleranceMm &&
    inner.bottom >= outer.bottom - kToleranceMm &&
    inner.right <= outer.right + kToleranceMm &&
    inner.top <= outer.top + kToleranceMm;

const isPointWithin = (run: IPdfTextRun, outer: IPdfBox): boolean =>
    isWithin({ left: run.x, right: run.x, bottom: run.y, top: run.y }, outer);

/**
 * The page numbers a PDF page draws: the runs of text that are nothing but digits. Runs of digits
 * on one baseline that follow each other closely are one number, which the PDF may draw as several
 * runs.
 */
function pageNumbersIn(texts: IPdfTextRun[]): IPdfTextRun[] {
    const runs = texts
        .filter((run) => /^[0-9]+$/.test(run.text.trim()))
        .map((run) => ({ ...run, text: run.text.trim() }))
        .sort((a, b) => a.y - b.y || a.x - b.x);
    const numbers: IPdfTextRun[] = [];
    for (const run of runs) {
        const last = numbers[numbers.length - 1];
        // A digit of a page number is about 2mm wide.
        if (
            last &&
            Math.abs(last.y - run.y) < 0.5 &&
            run.x - last.x <= 4 * last.text.length
        )
            last.text += run.text;
        else numbers.push({ ...run });
    }
    return numbers;
}

test("a book's Simple PDF is made right, with its page numbers, at every page size and orientation it offers [Test Case ID 146]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(kLayouts.length * slowed(90000) + slowed(120000));
    // The PDF & Print screen's modes are found by their English labels.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    await step(
        "Make a Basic Book with a picture on the front cover, and three content pages, each with its own word and picture",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image", kContentPages.length);
            const contentPages = await getContentPages(page);
            expect(
                contentPages,
                "test setup: the book should have one content page for each word",
            ).toHaveLength(kContentPages.length);
            const frontCoverFile = testInfo.outputPath("front-cover.jpg");
            await makeJpegFile(
                page,
                frontCoverFile,
                kFrontCoverPicture.width,
                kFrontCoverPicture.height,
            );
            await goToPage(page, (await getPages(page))[0].id);
            await chooseImageFile(page, frontCoverFile);
            for (const [index, contentPage] of contentPages.entries()) {
                const { word, picture } = kContentPages[index];
                const file = testInfo.outputPath(`picture-${index}.jpg`);
                await makeJpegFile(page, file, picture.width, picture.height);
                await goToPage(page, contentPage.id);
                await chooseImageFile(page, file);
                await typeInGroup(page, ".bloom-translationGroup", "en", word);
            }
        },
    );

    await step(
        "The book offers every layout this test knows the size of, and no other",
        async () => {
            const choices = (await getPageSizeChoices(page)).choices.map(
                (c) => c.id,
            );
            expect(
                choices,
                "The book should offer exactly the layouts this test checks; add a new one to kLayouts.",
            ).toEqual(kLayouts.map((l) => l.id));
            expect(
                await getPageSize(page),
                "test setup: a Basic Book should start as A5 portrait",
            ).toBe("A5Portrait");
        },
    );

    let numbersOfFirstLayout: string[] | undefined;

    for (const layout of kLayouts) {
        await step(
            `${layout.id}: make the Simple PDF and check it`,
            async () => {
                await switchTab(page, "edit");
                await waitForEditablePage(page);
                if ((await getPageSize(page)) !== layout.id)
                    await setPageSize(page, layout.id);
                // Show every page at the new size before publishing (BL-16259).
                const pages = await getPages(page);
                for (const bookPage of pages) await goToPage(page, bookPage.id);

                await choosePdfMode(page, "Simple");
                const sheets = await getPdfPreviewPageBoxes(page);
                expect(
                    sheets,
                    `The ${layout.id} PDF should have one sheet for each page of the book.`,
                ).toHaveLength(pages.length);
                for (const [index, sheet] of sheets.entries()) {
                    const width = sheet.paper.right - sheet.paper.left;
                    const height = sheet.paper.top - sheet.paper.bottom;
                    expect(
                        Math.abs(width - layout.width),
                        `Sheet ${index + 1} of the ${layout.id} PDF is ${width.toFixed(2)}mm wide, not ${layout.width.toFixed(2)}mm.`,
                    ).toBeLessThanOrEqual(kToleranceMm);
                    expect(
                        Math.abs(height - layout.height),
                        `Sheet ${index + 1} of the ${layout.id} PDF is ${height.toFixed(2)}mm high, not ${layout.height.toFixed(2)}mm.`,
                    ).toBeLessThanOrEqual(kToleranceMm);
                }
                // The sheets as getPdfPreviewPageBoxes lists them need not be in page order, but they
                // are all one size, so any of them gives the paper.
                const paper = sheets[0].paper;

                const drawings: Awaited<
                    ReturnType<typeof getPdfPreviewPageDrawing>
                >[] = [];
                for (let i = 0; i < pages.length; i++)
                    drawings.push(await getPdfPreviewPageDrawing(page, i));

                const expectPictureShown = (
                    pageIndex: number,
                    picture: IPixelSize,
                    what: string,
                ) => {
                    const drawn = drawings[pageIndex].pictures.filter(
                        (p) =>
                            p.width === picture.width &&
                            p.height === picture.height,
                    );
                    expect(
                        drawn,
                        `The ${layout.id} PDF should draw ${what} once on sheet ${pageIndex + 1}.`,
                    ).toHaveLength(1);
                    expect(
                        drawn[0].shownBox,
                        `The ${layout.id} PDF draws ${what} on sheet ${pageIndex + 1}, but none of it shows.`,
                    ).toBeDefined();
                    expect(
                        isWithin(drawn[0].shownBox!, paper),
                        `The part of ${what} that the ${layout.id} PDF shows on sheet ${pageIndex + 1} runs off the paper: ${JSON.stringify(drawn[0].shownBox)} on ${JSON.stringify(paper)}.`,
                    ).toBe(true);
                };

                expectPictureShown(
                    0,
                    kFrontCoverPicture,
                    "the front cover's picture",
                );
                const contentIndexes = pages
                    .map((p, index) => ({ ...p, index }))
                    .filter((p) => p.isContentPage)
                    .map((p) => p.index);
                for (const [n, pageIndex] of contentIndexes.entries()) {
                    const { word, picture } = kContentPages[n];
                    expectPictureShown(
                        pageIndex,
                        picture,
                        `the picture of content page ${n + 1}`,
                    );
                    const runs = drawings[pageIndex].texts.filter((run) =>
                        run.text.includes(word),
                    );
                    expect(
                        runs,
                        `The ${layout.id} PDF should draw "${word}" on sheet ${pageIndex + 1}, the sheet of content page ${n + 1}.`,
                    ).toHaveLength(1);
                    expect(
                        isPointWithin(runs[0], paper),
                        `The ${layout.id} PDF draws "${word}" off the paper, at ${runs[0].x.toFixed(1)}mm, ${runs[0].y.toFixed(1)}mm.`,
                    ).toBe(true);
                }

                const numbers = drawings.map((d) => pageNumbersIn(d.texts));
                for (const [pageIndex, drawn] of numbers.entries()) {
                    const isContent = contentIndexes.includes(pageIndex);
                    expect(
                        drawn.map((n) => n.text),
                        `Sheet ${pageIndex + 1} of the ${layout.id} PDF should draw ${isContent ? "one page number" : "no page number"}.`,
                    ).toHaveLength(isContent ? 1 : 0);
                    if (isContent)
                        expect(
                            isPointWithin(drawn[0], paper),
                            `The ${layout.id} PDF draws the page number of sheet ${pageIndex + 1} off the paper.`,
                        ).toBe(true);
                }
                const contentNumbers = contentIndexes.map(
                    (index) => numbers[index][0].text,
                );
                const first = Number(contentNumbers[0]);
                expect(
                    contentNumbers,
                    `The ${layout.id} PDF should number the content pages one after another.`,
                ).toEqual(contentNumbers.map((_, i) => String(first + i)));
                if (numbersOfFirstLayout === undefined)
                    numbersOfFirstLayout = contentNumbers;
                else
                    expect(
                        contentNumbers,
                        `The ${layout.id} PDF should number the pages as the ${kLayouts[0].id} PDF does.`,
                    ).toEqual(numbersOfFirstLayout);
            },
        );
    }
});
