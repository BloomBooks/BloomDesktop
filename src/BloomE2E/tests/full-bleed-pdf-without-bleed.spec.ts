// The PDF of a book that uses full bleed, made without its print bleed: what a person gets who
// prints such a book at home or at an ordinary print shop (BL-15102).
// Automates Test Case ID 717 in the Notion test inventory.
//
// With "Use full bleed page layout" on, Bloom draws each page 3mm larger than the book's page on
// every side, so that a picture that fills the page runs past where the printer cuts. With
// "Exclude print bleed around page edges" ticked on the PDF & Print screen, the PDF's paper is the
// size of the book's page, and each page must show only what lies inside the cut (the trim box):
// the 3mm of bleed on each side falls off the paper. BL-15102 found two ways this went wrong for a
// full-page comic picture: a black bar across the top of the page, and, later, a white bar down
// its right-hand side with the top of the picture, which belongs in the bleed, showing on the page.
// Either way the picture no longer sat centred on the paper with its bleed cut off evenly.
//
// The manual case pages through the PDF and looks. This reads, from the PDF file the screen
// previews, where each page draws the picture and what part of it shows. A picture page passes
// when the part that shows covers the whole paper (no bar on any side), nothing is filled over it
// afterwards, and the picture is centred on the paper and runs at least the 3mm of bleed past every
// edge of it (so the bleed is cut off evenly, not shown).
//
// Full bleed needs an Enterprise subscription, so the collection has one.
//
// What is not checked: the case's note to turn on Performance Measuring and watch it, which is
// about how long the PDF takes rather than what it holds.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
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
import { chooseImageFile, readImageFileSize } from "../helpers/images";
import { kBleedMm } from "../helpers/pageMargins";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import {
    choosePdfMode,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageCount,
    getPdfPreviewPageDrawing,
    setExcludePrintBleed,
    type IPdfBox,
} from "../helpers/pdfPrint";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "full-bleed-pdf-without-bleed",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The size of an A5 portrait page, which is the size of the paper without print bleed. */
const kA5PortraitMm = { width: 148, height: 210 };

/**
 * How far a measurement in the PDF may be from the exact figure. The PDF maker draws the page in
 * whole pixels, which makes an A5 page 0.18mm wider than 148mm.
 */
const kToleranceMm = 0.3;

/** How many full-page comic pages the book gets, each with the picture. */
const kPicturePageCount = 2;

// A picture with detail in it, shipped with the suite.
const kPicture = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
    "house-landscape.png",
);

test("the PDF of a full bleed book made without its bleed shows each full-page picture cut at the trim, with no bar on any side [Test Case ID 717]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(420000));

    const pictureSize = readImageFileSize(kPicture);

    // The helpers for Book and Page Settings and the PDF & Print screen find their controls by
    // their English labels, and a fresh Bloom takes the operating system's UI language.
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    await step(
        "Make an A5 book from the Paper Comic Book template, with full-page comic pages that each hold a picture",
        async () => {
            await makeBookFromTemplate(page, "Paper Comic Book");
            await setPageSize(page, "A5Portrait");
            await addPage(page, "Comic Full Page", kPicturePageCount);
            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                "The book should have just the comic pages this test added as its content pages.",
            ).toBe(kPicturePageCount);
            for (const contentPage of contentPages) {
                await goToPage(page, contentPage.id);
                await chooseImageFile(page, kPicture);
            }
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

    const bookPages = await getPages(page);
    const picturePageIds = (await getContentPages(page)).map((p) => p.id);

    await step("Make the PDF without its print bleed", async () => {
        await setExcludePrintBleed(page, true);
        await choosePdfMode(page, "Simple");
    });

    // Every page's paper, which is the same box on every page. (getPdfPreviewPageBoxes lists the
    // pages in the order the file holds them, which need not be the order of the book's pages, so
    // the test reads one box for them all rather than pairing a page's paper with its drawing.)
    let paper: IPdfBox = { left: 0, bottom: 0, right: 0, top: 0 };
    await step(
        "Check that the PDF is on paper the size of the page, the same on every page, with one page for each page of the book",
        async () => {
            expect(
                await getPdfPreviewPageCount(page),
                "The PDF should have one page for each page of the book, with none added or missing.",
            ).toBe(bookPages.length);
            const papers = (await getPdfPreviewPageBoxes(page)).map(
                (boxes) => boxes.paper,
            );
            paper = papers[0];
            expectMm(
                paper.right - paper.left,
                kA5PortraitMm.width,
                "the paper width of the PDF's first page object",
            );
            expectMm(
                paper.top - paper.bottom,
                kA5PortraitMm.height,
                "the paper height of the PDF's first page object",
            );
            for (const [index, other] of papers.entries())
                expect(
                    other,
                    `Page object ${index + 1} of the PDF should have the same paper as the first: ${describeBox(other)} against ${describeBox(paper)}.`,
                ).toEqual(paper);
        },
    );

    for (const [n, pageId] of picturePageIds.entries()) {
        const pageIndex = bookPages.findIndex((p) => p.id === pageId);
        const which = `full-page comic page ${n + 1} (page ${pageIndex + 1} of the PDF)`;
        await step(
            `Check that ${which} shows the picture cut at the trim, with no bar on any side`,
            async () => {
                const { pictures, fills } = await getPdfPreviewPageDrawing(
                    page,
                    pageIndex,
                );
                // The collection's subscription stamps its branding on pages as pictures of its
                // own, so the test's picture is told apart by the size of its file.
                const ours = pictures.filter(
                    (p) =>
                        p.width === pictureSize.width &&
                        p.height === pictureSize.height &&
                        p.shownBox,
                );
                expect(
                    ours.length,
                    `${which} should draw the picture once. It draws: ${JSON.stringify(pictures)}`,
                ).toBe(1);
                const { box, shownBox } = ours[0];
                const shown = shownBox!;

                // No black bar across the top, no white bar down the right, and none on the other
                // two sides: the part of the picture that shows covers the whole paper.
                expectEdge(
                    shown.top,
                    paper.top,
                    `the top of the part of the picture that ${which} shows, against the top of the paper`,
                    shown,
                );
                expectEdge(
                    shown.right,
                    paper.right,
                    `the right of the part of the picture that ${which} shows, against the right of the paper`,
                    shown,
                );
                expectEdge(
                    shown.bottom,
                    paper.bottom,
                    `the bottom of the part of the picture that ${which} shows, against the bottom of the paper`,
                    shown,
                );
                expectEdge(
                    shown.left,
                    paper.left,
                    `the left of the part of the picture that ${which} shows, against the left of the paper`,
                    shown,
                );
                // Nor is a bar filled over the picture once it is painted.
                const ourPaintOrder = pictures.indexOf(ours[0]);
                const over = fills.filter(
                    (fill) =>
                        fill.picturesPaintedBefore > ourPaintOrder &&
                        overlapArea(fill.box, shown) > 0,
                );
                expect(
                    over.map((fill) => describeBox(fill.box)),
                    `${which} should fill nothing over the picture.`,
                ).toEqual([]);

                // What belongs in the bleed is cut off evenly: the picture is centred on the
                // paper, up and down and across. A page drawn from the top of its bleed rather
                // than from the cut, which shows the bleed's strip of the picture at the top,
                // moves the picture 3mm down.
                expectEdge(
                    (box.bottom + box.top) / 2,
                    (paper.bottom + paper.top) / 2,
                    `the middle of the picture on ${which}, up and down, against the middle of the paper`,
                    box,
                );
                expectEdge(
                    (box.left + box.right) / 2,
                    (paper.left + paper.right) / 2,
                    `the middle of the picture on ${which}, across, against the middle of the paper`,
                    box,
                );
                // And the picture fills the page with its bleed, so it runs at least the 3mm of
                // bleed past every edge of the paper.
                expect(
                    Math.min(
                        paper.left - box.left,
                        paper.bottom - box.bottom,
                        box.right - paper.right,
                        box.top - paper.top,
                    ),
                    `The picture on ${which} should run at least the 3mm of bleed past every edge of the paper: picture ${describeBox(box)}, paper ${describeBox(paper)}.`,
                ).toBeGreaterThanOrEqual(kBleedMm - kToleranceMm);
            },
        );
    }
});

/** The area, in square millimetres, that two boxes share; 0 when they do not meet. */
function overlapArea(a: IPdfBox, b: IPdfBox): number {
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const height = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
    return width > 0 && height > 0 ? width * height : 0;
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

/**
 * Assert that a measurement from the PDF, in millimetres, is the expected one within rounding,
 * naming in the failure the box it was measured on.
 */
function expectEdge(
    actual: number,
    expected: number,
    what: string,
    box: IPdfBox,
): void {
    expect(
        Math.abs(actual - expected),
        `${what} should be ${expected.toFixed(2)}mm, and is ${actual.toFixed(3)}mm (box: ${describeBox(box)})`,
    ).toBeLessThanOrEqual(kToleranceMm);
}
