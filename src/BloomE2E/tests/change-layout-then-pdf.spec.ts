// A book that already has its content, changed from A5 portrait to A5 landscape, makes a Simple
// PDF in landscape with nothing clipped, overlapping or misplaced.
//
// Automates the manual test "Change Layout Then PDF" (Test Case ID 147).
//
// The case has the tester make a book from "The Moon and the Cap" in the Sample Shells Bloom
// installs, change its layout from A5 Portrait to A5 Landscape, and publish a Simple PDF. It came
// from BL-9401: after that change, the content pages' pictures were cut off at the bottom and
// pushed to the left in the PDF, unless the tester had first clicked through every page. So, unlike
// "PDF Generation Each Layout" (Test Case ID 146), this test changes the layout from the page Bloom
// shows when the book is made and goes straight to the PDF, without showing any other page.
//
// The test then reads the PDF file itself:
//
//  - It has one sheet for each page of the book, and every sheet is A5 landscape.
//  - Every picture it draws shows whole (nothing of it clipped), at the shape of its file, and lies
//    on the paper; every piece of text lies on the paper.
//  - The front cover and each content page draw the pictures that the page shows (one, or none on
//    a quiz page), and no text inside them.
//  - Each content page's picture is centred across the paper, as the page's layout places it, and
//    the page draws the page's English text.
//
// Pages that the Edit tab has not shown since the change get their pictures fitted to the new size
// by the page layout update that Book.SetLayout records (BL-16852); without it the front cover's
// picture comes out clipped.
//
// What stays manual: the case's note to turn on Performance Measuring and watch it, and whether the
// PDF looks right to a person beyond those checks.

import { expect, test } from "../fixtures/bloomTest";
import {
    getContentPages,
    getPages,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import {
    readSavedPagePictures,
    readSavedTextBoxTexts,
} from "../helpers/bookHtml";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import {
    choosePdfMode,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageDrawing,
    type IPdfBox,
    type IPdfPicture,
    type IPdfTextRun,
} from "../helpers/pdfPrint";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";

test.use({
    collectionSpec: { name: "change-layout-then-pdf", languages: ["en"] },
});

const kShell = "The Moon and the Cap";

/** A5 landscape paper, in millimetres (src/content/bookLayout/paperDimensions.less). */
const kPaper = { width: 210, height: 148 };

/**
 * How far a sheet, or the part of a picture that shows, may be from the size expected. The PDF
 * maker draws the page in whole pixels, which can move an edge by up to a pixel (0.26mm).
 */
const kToleranceMm = 0.5;

/** How far a content page's picture may be from the middle of the paper, across it. */
const kCentringToleranceMm = 1;

/** How much the shape of a drawn picture may differ from the shape of its file. */
const kShapeTolerance = 0.02;

const isWithin = (inner: IPdfBox, outer: IPdfBox): boolean =>
    inner.left >= outer.left - kToleranceMm &&
    inner.bottom >= outer.bottom - kToleranceMm &&
    inner.right <= outer.right + kToleranceMm &&
    inner.top <= outer.top + kToleranceMm;

const isPointInside = (run: IPdfTextRun, box: IPdfBox): boolean =>
    run.x > box.left &&
    run.x < box.right &&
    run.y > box.bottom &&
    run.y < box.top;

const describeBox = (box: IPdfBox): string =>
    `left ${box.left.toFixed(1)}, bottom ${box.bottom.toFixed(1)}, right ${box.right.toFixed(1)}, top ${box.top.toFixed(1)} (mm)`;

const withoutSpaces = (text: string): string => text.replace(/\s+/g, "");

test("a shell book changed from A5 portrait to A5 landscape makes a landscape Simple PDF with nothing clipped, overlapping or misplaced [Test Case ID 147]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(300000);
    // The PDF & Print screen's modes are found by their English labels.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    let bookFolder = "";
    await step(`Make a book from "${kShell}"`, async () => {
        bookFolder = await makeBookFromSourceBook(
            page,
            "Sample Shells",
            kShell,
        );
        expect(
            await getPageSize(page),
            `test setup: a book made from "${kShell}" should start as A5 portrait`,
        ).toBe("A5Portrait");
    });

    await step(
        "Change its layout to A5 landscape, without showing any other page",
        async () => {
            await setPageSize(page, "A5Landscape");
        },
    );

    await step(
        "The Simple PDF is landscape, with nothing clipped, overlapping or misplaced",
        async () => {
            const pages = await getPages(page);
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                `test setup: a book made from "${kShell}" should have content pages`,
            ).toBeGreaterThan(0);
            // Each content page's English text, as the book has it.
            const texts = new Map<string, string>();
            for (const contentPage of contentPages) {
                const text =
                    (
                        await readSavedTextBoxTexts(
                            page,
                            bookFolder,
                            contentPage.id,
                            ".bloom-translationGroup:not(.bloom-imageDescription)",
                        )
                    ).en ?? "";
                expect(
                    text,
                    `test setup: content page ${contentPage.caption} should have English text`,
                ).not.toBe("");
                texts.set(contentPage.id, text);
            }
            // How many pictures the front cover and each content page show, as the book has it
            // (a quiz page shows none).
            const pictureCounts = new Map<string, number>();
            for (const bookPage of [pages[0], ...contentPages])
                pictureCounts.set(
                    bookPage.id,
                    (await readSavedPagePictures(page, bookFolder, bookPage.id))
                        .elsewhere.length,
                );
            expect(
                pictureCounts.get(pages[0].id),
                "test setup: the front cover should show a picture",
            ).toBe(1);
            expect(
                contentPages.filter((p) => pictureCounts.get(p.id) === 1)
                    .length,
                "test setup: most content pages should show one picture",
            ).toBeGreaterThan(contentPages.length / 2);

            await choosePdfMode(page, "Simple");

            const sheets = await getPdfPreviewPageBoxes(page);
            expect(
                sheets,
                "The PDF should have one sheet for each page of the book.",
            ).toHaveLength(pages.length);
            for (const [index, sheet] of sheets.entries()) {
                const width = sheet.paper.right - sheet.paper.left;
                const height = sheet.paper.top - sheet.paper.bottom;
                expect(
                    Math.abs(width - kPaper.width) <= kToleranceMm &&
                        Math.abs(height - kPaper.height) <= kToleranceMm,
                    `Sheet ${index + 1} of the PDF is ${width.toFixed(1)}mm by ${height.toFixed(1)}mm, not A5 landscape (${kPaper.width}mm by ${kPaper.height}mm).`,
                ).toBe(true);
            }
            // The sheets are all one size, so any of them gives the paper.
            const paper = sheets[0].paper;

            for (const [index, bookPage] of pages.entries()) {
                const sheetName = `Sheet ${index + 1} (page "${bookPage.caption}")`;
                const drawing = await getPdfPreviewPageDrawing(page, index);

                for (const picture of drawing.pictures) {
                    const pictureName = `the ${picture.width}x${picture.height} picture on ${sheetName}`;
                    expect(
                        picture.shownBox,
                        `None of ${pictureName} shows.`,
                    ).toBeDefined();
                    const shown = picture.shownBox!;
                    expect(
                        isWithin(picture.box, shown),
                        `Part of ${pictureName} is clipped: the picture is at ${describeBox(picture.box)}, but only ${describeBox(shown)} shows.`,
                    ).toBe(true);
                    expect(
                        isWithin(shown, paper),
                        `${pictureName} runs off the paper: ${describeBox(shown)}.`,
                    ).toBe(true);
                    const drawnShape =
                        (picture.box.right - picture.box.left) /
                        (picture.box.top - picture.box.bottom);
                    const fileShape = picture.width / picture.height;
                    expect(
                        Math.abs(drawnShape / fileShape - 1),
                        `${pictureName} is drawn stretched: ${describeBox(picture.box)}.`,
                    ).toBeLessThanOrEqual(kShapeTolerance);
                }
                for (const run of drawing.texts)
                    expect(
                        isWithin(
                            {
                                left: run.x,
                                right: run.x,
                                bottom: run.y,
                                top: run.y,
                            },
                            paper,
                        ),
                        `${sheetName} draws "${run.text}" off the paper, at ${run.x.toFixed(1)}mm, ${run.y.toFixed(1)}mm.`,
                    ).toBe(true);

                const isFrontCover = index === 0;
                if (!isFrontCover && !bookPage.isContentPage) continue;

                const mainPictures: IPdfPicture[] = drawing.pictures.filter(
                    (p) => !p.inForm,
                );
                expect(
                    mainPictures,
                    `${sheetName} should draw the pictures that the page shows.`,
                ).toHaveLength(pictureCounts.get(bookPage.id)!);
                for (const picture of mainPictures) {
                    const overlapping = drawing.texts.filter(
                        (run) =>
                            run.text.trim() !== "" &&
                            isPointInside(run, picture.shownBox!),
                    );
                    expect(
                        overlapping.map((run) => run.text),
                        `${sheetName} draws text over its picture, which is at ${describeBox(picture.shownBox!)}.`,
                    ).toEqual([]);
                    if (!bookPage.isContentPage) continue;
                    const pictureMiddle =
                        (picture.box.left + picture.box.right) / 2;
                    const paperMiddle = (paper.left + paper.right) / 2;
                    expect(
                        Math.abs(pictureMiddle - paperMiddle),
                        `${sheetName} draws its picture off the middle of the paper: ${describeBox(picture.box)} on paper ${(paper.right - paper.left).toFixed(1)}mm wide.`,
                    ).toBeLessThanOrEqual(kCentringToleranceMm);
                }

                if (!bookPage.isContentPage) continue;
                const drawnText = withoutSpaces(
                    drawing.texts.map((run) => run.text).join(""),
                );
                expect(
                    drawnText,
                    `${sheetName} should draw the page's English text.`,
                ).toContain(withoutSpaces(texts.get(bookPage.id)!));
            }
        },
    );
});
