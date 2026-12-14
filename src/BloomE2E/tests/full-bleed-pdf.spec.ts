// The PDF of a book that uses full bleed, made with its print bleed for a print shop.
// Automates Test Case ID 152 in the Notion test inventory.
//
// With "Use full bleed page layout" on, and "Exclude print bleed around page edges" off on the
// PDF & Print screen, Bloom makes each page of the PDF larger than the book's page, so that
// pictures can run past where the printer cuts, and records in each page two boxes that a print
// shop reads from the file and that Acrobat draws as lines: the trim box, where the cut goes, which
// is the size of the book's page; and the bleed box, 3mm outside the cut on every side. Outside
// the bleed the paper has a white strip that holds the crop marks: two short lines at each corner
// of the page, in line with the cuts, which show a printer where to cut. Bloom's PDF maker has also
// been known to put a blank page after each page of a full bleed book, so the PDF must have exactly
// one page for each page of the book.
//
// The strip for the crop marks is 6mm wide, so the paper of an A5 book is 166 x 228 mm, with the
// trim lines 9mm inside its edge. The boxes are read from the PDF file that the screen previews,
// and the crop marks, and where the cover picture lands, from its pages' drawing instructions.
// The cover picture is the shape of the page with its bleed, so that it fills the cover and must
// run past every cut.
//
// Full bleed needs an Enterprise subscription, so the collection has one.
//
// Not driven: the Save PDF button, which opens the operating system's save dialog. Without a CMYK
// colour profile chosen, saving copies the file that the screen is previewing.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    isPageDrawnWithFullBleed,
    okBookSettings,
    openBookSettings,
    setFullBleedInBookSettings,
} from "../helpers/bookSettings";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { chooseImageFile, makeJpegFile } from "../helpers/images";
import { kBleedMm } from "../helpers/pageMargins";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import {
    choosePdfMode,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageDrawing,
    setExcludePrintBleed,
    type IPdfBox,
    type IPdfLineSegment,
    type IPdfPageBoxes,
} from "../helpers/pdfPrint";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "full-bleed-pdf",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The size of an A5 portrait page, which is where the printer cuts the paper. */
const kA5PortraitMm = { width: 148, height: 210 };

/**
 * How far a measurement in the PDF may be from the exact figure. The PDF maker draws the page in
 * whole pixels, which makes an A5 page 0.18mm wider than 148mm.
 */
const kToleranceMm = 0.3;

/** The width of the strip of paper outside the bleed, on every side, that holds the crop marks. */
const kCropMarkStripMm = 6;

/**
 * The size in pixels of the picture that the cover gets: the shape of an A5 page with its bleed
 * (154 x 216 mm), so that Bloom, which fits a picture inside the cover, fills the cover with it.
 */
const kCoverPicture = { width: 1540, height: 2160 };

/**
 * How far past each cut the cover picture must run. Bloom places the picture on the page's
 * pixels, which can leave it 0.3mm short of the outer edge of the 3mm bleed.
 */
const kPictureBleedMm = 2.5;

/**
 * How far a crop mark may be from the line of the cut that it marks. Bloom draws each mark at the
 * figures of the trim box itself, so this allows only for how the PDF writes its numbers.
 */
const kCropMarkToleranceMm = 0.05;

/**
 * The crop marks of a page, each named by the cut that it is in line with and by where it lies:
 * two at each corner of the page, in the strip of paper outside the bleed.
 */
const kCropMarks = [
    "in line with the top cut, left of the bleed",
    "in line with the top cut, right of the bleed",
    "in line with the bottom cut, left of the bleed",
    "in line with the bottom cut, right of the bleed",
    "in line with the left cut, above the bleed",
    "in line with the left cut, below the bleed",
    "in line with the right cut, above the bleed",
    "in line with the right cut, below the bleed",
].sort();

test("the PDF of a full bleed book marks the trim at the size of the page and the bleed 3mm outside it, runs the cover picture into the bleed, draws crop marks at the corners of the page, and has one page for each page of the book [Test Case ID 152]", async ({
    page,
    step,
}, testInfo) => {
    test.setTimeout(slowed(420000));

    await step(
        "Make an A5 book from the Paper Comic Book template",
        async () => {
            await makeBookFromTemplate(page, "Paper Comic Book");
            await setPageSize(page, "A5Portrait");
            // Content pages as well as front and back matter, so a page added or dropped anywhere
            // in the book shows in the count.
            await addPage(page, "Comic Full Page", 2);
        },
    );

    await step(
        "Give the cover a custom layout, with a picture that fills it",
        async () => {
            const cover = (await getPages(page))[0];
            await goToPage(page, cover.id);
            await choosePageLayout(page, "Custom");
            const pictureFile = testInfo.outputPath("cover.jpg");
            await makeJpegFile(
                page,
                pictureFile,
                kCoverPicture.width,
                kCoverPicture.height,
            );
            await chooseImageFile(page, pictureFile);
        },
    );

    await step(
        "Turn on Use full bleed page layout in Book and Page Settings",
        async () => {
            await openBookSettings(page, "Print Publishing");
            await setFullBleedInBookSettings(page, true);
            await okBookSettings(page);
            // Sanity checks: the rest stands on an A5 book that Bloom draws with its bleed.
            expect(await getPageSize(page)).toBe("A5Portrait");
            expect(
                await isPageDrawnWithFullBleed(page),
                "Bloom is not drawing the book's pages with full bleed.",
            ).toBe(true);
        },
    );

    const bookPageCount = (await getPages(page)).length;

    let pdfPages: IPdfPageBoxes[] = [];
    await step("Make the PDF with its print bleed", async () => {
        await setExcludePrintBleed(page, false);
        await choosePdfMode(page, "Simple");
        pdfPages = await getPdfPreviewPageBoxes(page);
    });

    await step(
        "Check the PDF's page count, trim lines, bleed and paper size",
        () => {
            expect(
                pdfPages.length,
                "The PDF should have one page for each page of the book, with none added or missing.",
            ).toBe(bookPageCount);

            for (const [index, pdfPage] of pdfPages.entries()) {
                const which = `page object ${index + 1} of the PDF`;
                const trim = requireBox(pdfPage.trim, "trim", which);
                const bleed = requireBox(pdfPage.bleed, "bleed", which);

                // The printer cuts the paper to the size of the book's page.
                expectMm(
                    trim.right - trim.left,
                    kA5PortraitMm.width,
                    `the width between the trim lines of ${which}`,
                );
                expectMm(
                    trim.top - trim.bottom,
                    kA5PortraitMm.height,
                    `the height between the trim lines of ${which}`,
                );

                // The trim lines sit 3mm inside the bleed, on every side.
                expectMm(
                    trim.left - bleed.left,
                    kBleedMm,
                    `the bleed left of the trim line of ${which}`,
                );
                expectMm(
                    trim.bottom - bleed.bottom,
                    kBleedMm,
                    `the bleed below the trim line of ${which}`,
                );
                expectMm(
                    bleed.right - trim.right,
                    kBleedMm,
                    `the bleed right of the trim line of ${which}`,
                );
                expectMm(
                    bleed.top - trim.top,
                    kBleedMm,
                    `the bleed above the trim line of ${which}`,
                );

                // The paper is the page, its bleed and the strip for the crop marks:
                // 166 x 228 mm for A5, with the trim lines 9mm inside its edge on every side.
                const paper = pdfPage.paper;
                const trimFromEdge = kBleedMm + kCropMarkStripMm;
                expectMm(
                    paper.right - paper.left,
                    kA5PortraitMm.width + 2 * trimFromEdge,
                    `the paper width of ${which}`,
                );
                expectMm(
                    paper.top - paper.bottom,
                    kA5PortraitMm.height + 2 * trimFromEdge,
                    `the paper height of ${which}`,
                );
                expectMm(
                    trim.left - paper.left,
                    trimFromEdge,
                    `the left trim line of ${which}, from the paper's left edge`,
                );
                expectMm(
                    trim.bottom - paper.bottom,
                    trimFromEdge,
                    `the bottom trim line of ${which}, from the paper's bottom edge`,
                );
                expectMm(
                    paper.right - trim.right,
                    trimFromEdge,
                    `the right trim line of ${which}, from the paper's right edge`,
                );
                expectMm(
                    paper.top - trim.top,
                    trimFromEdge,
                    `the top trim line of ${which}, from the paper's top edge`,
                );
            }
        },
    );

    await step("Check the crop marks of every page of the PDF", async () => {
        // Every page of the book is the same size, so every page of the PDF has the same boxes,
        // and the marks of each can be placed against the first page's.
        for (const pdfPage of pdfPages) expect(pdfPage).toEqual(pdfPages[0]);
        const trim = requireBox(pdfPages[0].trim, "trim", "the PDF");
        const bleed = requireBox(pdfPages[0].bleed, "bleed", "the PDF");
        const paper = pdfPages[0].paper;

        for (let index = 0; index < pdfPages.length; index++) {
            const { strokes } = await getPdfPreviewPageDrawing(page, index);
            // A crop mark is a line in the strip of paper outside the bleed. What the book's own
            // page draws is inside the bleed, and is not looked at here.
            const linesOutsideBleed = strokes
                .flatMap((stroke) => stroke.lines)
                .filter((line) =>
                    [line.from, line.to].every(
                        (end) =>
                            end.x < bleed.left ||
                            end.x > bleed.right ||
                            end.y < bleed.bottom ||
                            end.y > bleed.top,
                    ),
                );
            expect(
                linesOutsideBleed
                    .map((line) => describeCropMark(line, trim, bleed, paper))
                    .sort(),
                `Page ${index + 1} of the PDF should have two crop marks at each corner of the page, each in line with a cut, outside the bleed and on the paper, and nothing else outside the bleed.`,
            ).toEqual(kCropMarks);
        }
    });

    await step("Check that the cover picture runs into the bleed", async () => {
        const trim = requireBox(pdfPages[0].trim, "trim", "the PDF");
        // The cover is the first page of the PDF. A page can draw small pictures of Bloom's own
        // as well, so the cover picture is found by the size of its file.
        const { pictures } = await getPdfPreviewPageDrawing(page, 0);
        const cover = pictures.filter(
            (picture) =>
                picture.width === kCoverPicture.width &&
                picture.height === kCoverPicture.height,
        );
        expect(
            cover.length,
            `The first page of the PDF should draw the cover picture once. It draws: ${JSON.stringify(pictures)}`,
        ).toBe(1);
        const shown = cover[0].shownBox;
        if (!shown)
            throw new Error(
                "None of the cover picture shows on the first page of the PDF.",
            );
        // What the printer cuts off must be picture, on every side, or a cut that lands a little
        // outside its line leaves a white edge.
        const pastCut = {
            left: trim.left - shown.left,
            bottom: trim.bottom - shown.bottom,
            right: shown.right - trim.right,
            top: shown.top - trim.top,
        };
        const short = Object.entries(pastCut)
            .filter(([, mm]) => mm < kPictureBleedMm)
            .map(([side, mm]) => `${side}: ${mm.toFixed(2)}mm`);
        expect(
            short,
            `The cover picture should run at least ${kPictureBleedMm}mm past every cut, into the bleed. Where it shows: ${describeBox(shown)}; the trim box: ${describeBox(trim)}.`,
        ).toEqual([]);
    });
});

/**
 * Where a line that a PDF page draws lies as a crop mark of a page with these trim and bleed boxes
 * on this paper: one of kCropMarks, or a description of the line when it is not where a crop mark
 * belongs. A mark that runs off the paper would not print, so it is not a crop mark.
 */
function describeCropMark(
    line: IPdfLineSegment,
    trim: IPdfBox,
    bleed: IPdfBox,
    paper: IPdfBox,
): string {
    const isAt = (a: number, b: number) =>
        Math.abs(a - b) <= kCropMarkToleranceMm;
    const xs = [line.from.x, line.to.x];
    const ys = [line.from.y, line.to.y];
    const cuts: string[] = [];
    if (ys.every((y) => isAt(y, trim.top))) cuts.push("top");
    if (ys.every((y) => isAt(y, trim.bottom))) cuts.push("bottom");
    if (xs.every((x) => isAt(x, trim.left))) cuts.push("left");
    if (xs.every((x) => isAt(x, trim.right))) cuts.push("right");
    const sides: string[] = [];
    if (xs.every((x) => x < bleed.left)) sides.push("left of");
    if (xs.every((x) => x > bleed.right)) sides.push("right of");
    if (ys.every((y) => y > bleed.top)) sides.push("above");
    if (ys.every((y) => y < bleed.bottom)) sides.push("below");
    const onPaper = [line.from, line.to].every(
        (end) =>
            end.x >= paper.left &&
            end.x <= paper.right &&
            end.y >= paper.bottom &&
            end.y <= paper.top,
    );
    if (cuts.length === 1 && sides.length === 1 && onPaper)
        return `in line with the ${cuts[0]} cut, ${sides[0]} the bleed`;
    const point = (p: { x: number; y: number }) =>
        `${p.x.toFixed(2)}, ${p.y.toFixed(2)}`;
    return `a line from ${point(line.from)} to ${point(line.to)} (mm), which ${onPaper ? "marks no cut" : "runs off the paper"}`;
}

/** The box of a PDF page that the test needs, or a failure that says the PDF records none. */
function requireBox(
    box: IPdfBox | undefined,
    name: string,
    which: string,
): IPdfBox {
    if (!box)
        throw new Error(
            `${which} records no ${name} box, so a PDF reader has no ${name} lines to show.`,
        );
    return box;
}

/** A box's edges, for a failure message. */
function describeBox(box: IPdfBox): string {
    return `left ${box.left.toFixed(2)}, bottom ${box.bottom.toFixed(2)}, right ${box.right.toFixed(2)}, top ${box.top.toFixed(2)} (mm)`;
}

/** Assert that a measurement from the PDF, in millimetres, is the expected one within rounding. */
function expectMm(actual: number, expected: number, what: string): void {
    expect(
        Math.abs(actual - expected),
        `${what} should be ${expected}mm, and is ${actual.toFixed(3)}mm`,
    ).toBeLessThanOrEqual(kToleranceMm);
}
