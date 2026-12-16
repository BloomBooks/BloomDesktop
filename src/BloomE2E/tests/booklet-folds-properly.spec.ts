// A Half-Letter booklet, printed on Letter paper and folded, makes a book with every page in order
// and the right way up.
// Automates Test Case ID 149, "Print Book Folds Properly", in the Notion test inventory.
//
// A person prints the Booklet Cover and the Booklet Insides of a Half-Letter book on both sides of
// Letter paper, with the settings that Bloom's print instructions give, folds the sheets and looks
// at the book. A printer prints what the PDF draws, so this test reads the two PDFs instead, and
// folds their sheets on paper of its own: it works out from where each page lands on each side of
// each sheet, and which way up, which page of the folded book every half sheet becomes.
//
// How the paper behaves, which the test's folding follows:
//
//  - A sheet printed on both sides with "Flip on short edge" (the setting that the print
//    instructions give for a Half-Letter booklet, which the test checks) is turned over on its
//    short edge. So the left half of its second side is the back of the right half of its first
//    side, and the two sides have the same top.
//  - The sheets of the Booklet Insides are stacked in the order of the PDF, first side up, with
//    the cover sheet around them, and the stack is folded down the middle so that the right halves
//    of the first sides make the front.
//  - Reading the book then goes, for a stack of S sheets: the right half of the first side of
//    sheet 1, the left half of its second side, the same for sheet 2 and so on to sheet S; then the
//    right half of the second side of sheet S, the left half of its first side, and so back out to
//    sheet 1.
//
// Each picture in the book has a size that no other picture has, and that is how it is recognized
// in a PDF, which does not keep a picture's name. Every page but the title page has a picture: the
// content pages, the front cover, the inside back cover and the back cover (the last two through
// their Custom layout, which needs a subscription), and the credits page has the book's license
// badge. The title page is the inside page with none of the book's pictures.
//
// The UI is set to English, because the PDF & Print screen and its modes are found by their labels.
//
// What stays manual: putting real paper through a real printer (the printer driver's own duplex
// handling is not Bloom's), and the case's note to watch Bloom's performance (Performance
// Measuring) while the PDFs are made, which is for a person to judge. The title page has no
// picture, so whether it stands upright is not checked; its place in the book is.

import * as fs from "node:fs";
import * as Path from "node:path";
import { expect, test } from "../fixtures/bloomTest";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    chooseImageFile,
    makeJpegFile,
    readImageFileSize,
    type IPixelSize,
} from "../helpers/images";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import {
    cancelPrintDialog,
    choosePdfMode,
    clickPrint,
    getPdfPreviewPageBoxes,
    getPdfPreviewPageDrawing,
    getPrintInstructions,
    type IPdfBox,
    type PdfMode,
} from "../helpers/pdfPrint";
import {
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "booklet-folds-properly",
        languages: ["en"],
        // A custom layout for a cover is a subscription feature.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Letter paper turned landscape, in millimetres: the sheet that a Half-Letter booklet prints on. */
const kLetterLandscapeMm = { width: 279.4, height: 215.9 };

/**
 * How far a measurement in the PDF may be from the exact figure. The PDF maker draws the page in
 * whole pixels, which makes a page a fraction of a millimetre wider than its paper size.
 */
const kToleranceMm = 0.5;

/** The pictures of the front cover, the inside back cover and the back cover. */
const kFrontCoverPicture: IPixelSize = { width: 331, height: 227 };
const kInsideBackCoverPicture: IPixelSize = { width: 353, height: 233 };
const kBackCoverPicture: IPixelSize = { width: 359, height: 239 };

/**
 * One picture for each content page, in the order of the pages. With the title page, the one
 * inside page of a Basic Book's front matter, seven content pages make eight inside pages: two
 * sheets, with no blank page added.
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

/** The ids of the pages of the saved book whose classes include "cover", as Bloom tests them. */
function readCoverPageIds(bookFolder: string): Set<string> {
    const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    const ids = new Set<string>();
    for (const tag of html.match(/<div\b[^>]*>/g) ?? []) {
        const classes = /\sclass="([^"]*)"/.exec(tag)?.[1] ?? "";
        if (!classes.split(/\s+/).includes("bloom-page")) continue;
        const id = /\sid="([^"]*)"/.exec(tag)?.[1];
        if (id && classes.toLowerCase().includes("cover")) ids.add(id);
    }
    return ids;
}

/** What one half of one side of a printed sheet shows, as the test reads it from the PDF. */
interface IHalfSheet {
    /** The page of the book whose picture is drawn there, or undefined when none of the book's pictures is. */
    pageId: string | undefined;
    /** True when that picture stands the right way up on the sheet (and true when there is none). */
    upright: boolean;
    /** Where the half sheet is, to say in a message: "side 1 of sheet 2, left half". */
    where: string;
}

/** One sheet of paper of a booklet: the left and right halves of each of its two sides. */
interface ISheet {
    first: { left: IHalfSheet; right: IHalfSheet };
    second: { left: IHalfSheet; right: IHalfSheet };
}

/**
 * The pages of the book in the order that they are read once the stack of sheets is folded, as
 * the comment at the top of this file says. `cover` is folded around `insides`.
 */
function readFoldedBook(cover: ISheet[], insides: ISheet[]): IHalfSheet[] {
    const stack = [...cover, ...insides];
    return [
        ...stack.flatMap((sheet) => [sheet.first.right, sheet.second.left]),
        ...[...stack]
            .reverse()
            .flatMap((sheet) => [sheet.second.right, sheet.first.left]),
    ];
}

test("a Half-Letter booklet printed on both sides of Letter paper, flipped on the short edge, folds into the book with every page in order and the right way up [Test Case ID 149]", async ({
    bloomApp,
    step,
}, testInfo) => {
    test.setTimeout(slowed(600000));
    if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en")
        await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;

    const book = await step(
        "Make a Half-Letter book with a different picture on the covers and on each content page",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            await setPageSize(page, "HalfLetterPortrait");
            expect(
                await getPageSize(page),
                "test setup: the book should now be Half-Letter portrait",
            ).toBe("HalfLetterPortrait");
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
            return { folder, pageIds, pictures };
        },
    );
    if (!book) throw new Error("The book was never made.");
    const { pageIds, pictures } = book;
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
    const pageWithPicture = (picture: IPixelSize): string | undefined =>
        [...pictures].find(
            ([, ours]) =>
                ours.width === picture.width && ours.height === picture.height,
        )?.[0];

    // Bloom puts in the Booklet Cover each page whose classes say "cover", and every other page in
    // the Booklet Insides (Book.cs, GetDomForPdf).
    const coverClassed = readCoverPageIds(book.folder);
    const coverIds = pageIds.filter((id) => coverClassed.has(id));
    const insideIds = pageIds.filter((id) => !coverClassed.has(id));
    expect(
        coverIds,
        "test setup: the book should have four cover pages: front, inside front, inside back and back",
    ).toEqual([
        pageIds[0],
        pageIds[1],
        pageIds[pageIds.length - 2],
        pageIds[pageIds.length - 1],
    ]);
    expect(
        insideIds.length,
        "test setup: the inside pages should fill whole sheets (four pages to a sheet), so that the PDF maker adds no blank page",
    ).toBe(8);
    const titlePageId = insideIds.find((id) => !pictures.has(id));
    expect(
        insideIds.filter((id) => !pictures.has(id)),
        "test setup: the title page should be the only page without a picture of the test's",
    ).toEqual([titlePageId]);

    /**
     * Make the PDF of `mode` and read its sheets: each side of each sheet must be Letter landscape,
     * and each of the book's pictures on it must lie wholly within one half of it.
     */
    const readSheets = async (mode: PdfMode): Promise<ISheet[]> => {
        // Leaving the Publish tab gives the PDF & Print screen a fresh start, with no mode chosen.
        await switchTab(page, "edit");
        await waitForEditablePage(page);
        await choosePdfMode(page, mode);
        const sides = await getPdfPreviewPageBoxes(page);
        expect(
            sides.length % 2,
            `The ${mode} PDF has ${sides.length} sides, which cannot be the two sides of whole sheets.`,
        ).toBe(0);
        const halves: { left: IHalfSheet; right: IHalfSheet }[] = [];
        for (const [index, side] of sides.entries()) {
            const paper: IPdfBox = side.paper;
            const width = paper.right - paper.left;
            const height = paper.top - paper.bottom;
            const sideName = `side ${(index % 2) + 1} of sheet ${Math.floor(index / 2) + 1} of the ${mode} PDF`;
            expect(
                Math.abs(width - kLetterLandscapeMm.width) <= kToleranceMm &&
                    Math.abs(height - kLetterLandscapeMm.height) <=
                        kToleranceMm,
                `The ${sideName} is ${width.toFixed(1)}mm by ${height.toFixed(1)}mm, not landscape Letter (${kLetterLandscapeMm.width}mm by ${kLetterLandscapeMm.height}mm).`,
            ).toBe(true);
            const middle = (paper.left + paper.right) / 2;
            const left: IHalfSheet = {
                pageId: undefined,
                upright: true,
                where: `${sideName}, left half`,
            };
            const right: IHalfSheet = {
                pageId: undefined,
                upright: true,
                where: `${sideName}, right half`,
            };
            const { pictures: drawn } = await getPdfPreviewPageDrawing(
                page,
                index,
            );
            for (const picture of drawn) {
                const pageId = pageWithPicture(picture);
                // Bloom draws small pictures of its own on some pages, which say nothing about
                // where the book's pages went.
                if (!pageId) continue;
                // A picture that the page clips out entirely is not printed, so it would leave
                // its half sheet blank.
                const shown = picture.shownBox;
                expect(
                    shown,
                    `The ${sideName} draws the picture of page ${pageIds.indexOf(pageId) + 1} but clips all of it away, so it does not print.`,
                ).toBeDefined();
                if (!shown) continue;
                const onLeft = shown.right <= middle + kToleranceMm;
                const onRight = shown.left >= middle - kToleranceMm;
                expect(
                    onLeft || onRight,
                    `The ${sideName} draws a page's picture across the fold, from ${shown.left.toFixed(1)}mm to ${shown.right.toFixed(1)}mm with the fold at ${middle.toFixed(1)}mm.`,
                ).toBe(true);
                const half = onLeft ? left : right;
                expect(
                    half.pageId,
                    `The ${half.where} has the pictures of two pages.`,
                ).toBeUndefined();
                half.pageId = pageId;
                half.upright = picture.upright;
            }
            halves.push({ left, right });
        }
        const sheets: ISheet[] = [];
        for (let i = 0; i < halves.length; i += 2)
            sheets.push({ first: halves[i], second: halves[i + 1] });
        return sheets;
    };

    const cover = await step(
        "Booklet Cover: one sheet of landscape Letter",
        async () => {
            const sheets = await readSheets("Booklet Cover");
            expect(
                sheets,
                "The Booklet Cover PDF should be the two sides of one sheet.",
            ).toHaveLength(1);
            return sheets;
        },
    );

    const insides = await step(
        "Booklet Insides: one sheet of landscape Letter for each four inside pages, and the print instructions for it",
        async () => {
            const sheets = await readSheets("Booklet Insides");
            expect(
                sheets,
                "The Booklet Insides PDF should have one sheet for each four inside pages.",
            ).toHaveLength(insideIds.length / 4);
            // The way the test folds the paper follows from how the person is told to print it.
            await clickPrint(page, bloomApp.bloomPid);
            const instructions = await getPrintInstructions(page);
            await cancelPrintDialog(bloomApp.bloomPid);
            expect(
                instructions,
                "Bloom should tell the person to print a Half-Letter booklet on both sides of landscape Letter, flipped on the short edge.",
            ).toEqual(
                expect.arrayContaining([
                    "1. Layout: Landscape",
                    '2. Print on both sides: "Flip on short edge"',
                    '3. More settings > Paper size: "Letter"',
                ]),
            );
            return sheets;
        },
    );
    if (!cover || !insides) throw new Error("The PDFs were never read.");

    await step(
        "Fold the printed sheets: the book has every page in order and the right way up",
        async () => {
            const folded = readFoldedBook(cover, insides);
            expect(
                folded.map((half) => half.pageId ?? titlePageId),
                "Folded, the printed sheets should give the book's pages in the book's order: " +
                    folded
                        .map(
                            (half) =>
                                `${half.where}: ${half.pageId === undefined ? "no picture of the book's" : `page ${pageIds.indexOf(half.pageId) + 1}`}`,
                        )
                        .join("; "),
            ).toEqual(pageIds);
            const upsideDown = folded
                .filter((half) => !half.upright)
                .map((half) => half.where);
            expect(
                upsideDown,
                "Every page should stand the right way up on its half sheet, so that the folded book has no page upside down or on its side.",
            ).toEqual([]);
        },
    );
});
