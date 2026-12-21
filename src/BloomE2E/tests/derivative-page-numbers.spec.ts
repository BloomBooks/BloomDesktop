// Page numbers in a derivative of a shell book, at every page size and with every Page Numbers
// choice. Automates the manual test "Derivative Page Sizes and Layouts" [Test Case ID 94].
//
// The manual test makes a fresh derivative of the "A Family Learns about Immunisations" shell, tries
// various page sizes and layouts with page numbers on and off, and checks that a page number shows
// wherever it is not meant to be hidden. Each test here makes the same derivative and goes through
// one group of the sizes that the book offers (portrait paper sizes, landscape paper sizes, and the
// Device and Ebook sizes), so that together they go through every size. At each one a test gives
// the book each Page Numbers choice (Automatic, Left, Center, Right and Hidden) and reads the page
// number on a right-hand and a left-hand content page: drawn, on the page, not drawn over, showing
// the page's own number, and on the side the choice asks for; or, with Hidden, not drawn at all.
//
// The same tests automate the manual test "Default Theme Page Numbers" [Test Case ID 406]. That case
// makes a derivative of the other sample shell, "The Moon and the Cap", in the Default theme, and
// checks each Page Numbers choice at ten sizes: A5, A4 and Half-Letter, each portrait and
// landscape, where Automatic alternates sides, and Device 16x9 portrait and landscape, Ebook 2x3
// portrait and Ebook 7x5 landscape, where Automatic centers the number. Both shells are made from
// Basic Book and are in the Default theme, so their content pages get the same page-number rules.
// Each test checks that the derivative is in the Default theme before it starts, and that the
// case's sizes of its group are among those it goes through. What stays manual of that case is a person's look at the
// margins and padding around the numbers; default-theme-common-sizes.spec.ts measures the room that
// the margins leave for the number and that the number stays below the text.
//
// Sizes and Page Numbers are set by the routes their menus post on (pageSize.ts, bookSettings.ts),
// since what they do to the pages is the subject here, not the menus.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    getContentPages,
    getPages,
    goToPage,
    makeBookFromSourceBook,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    getBookAppearance,
    setBookAppearance,
    type PageNumberPosition,
} from "../helpers/bookSettings";
import {
    expectOwnPageNumberOnPage,
    expectPageNumberCentered,
    getPageNumberShown,
} from "../helpers/pageNumbers";
import {
    getPageSize,
    getPageSizeChoices,
    setPageSize,
} from "../helpers/pageSize";

test.use({
    collectionSpec: { name: "derivative-page-numbers", languages: ["en"] },
});

const kShell = "A Family Learns about Immunisations";

/** The sizes that "Default Theme Page Numbers" [Test Case ID 406] names, by their layout ids. */
const kCase406Sizes = [
    "A5Portrait",
    "A5Landscape",
    "A4Portrait",
    "A4Landscape",
    "HalfLetterPortrait",
    "HalfLetterLandscape",
    "Device16x9Portrait",
    "Device16x9Landscape",
    "Ebook2x3Portrait",
    "Ebook7x5Landscape",
];

const kPositions: PageNumberPosition[] = [
    "automatic",
    "left",
    "center",
    "right",
    "hidden",
];

/**
 * The time a test allows for each page size it goes through. A size takes about 17 seconds on a
 * developer's machine, and the nightly's runner takes up to twice as long.
 */
const kTimePerSize = 90000;

/** Where a page number should sit across the page. */
type Placement = "left" | "center" | "right" | "none";

/**
 * Where a page number belongs. Paper sizes print as a book, so Automatic puts the number on the
 * outside edge of the spread: the left of a left-hand page, the right of a right-hand one. Device
 * and Ebook sizes, which are read one page at a time, centre it (pageNumbers.less).
 */
function expectedPlacement(
    position: PageNumberPosition,
    layoutId: string,
    side: string,
): Placement {
    switch (position) {
        case "hidden":
            return "none";
        case "left":
        case "center":
        case "right":
            return position;
        case "automatic":
            if (isScreenSize(layoutId)) return "center";
            return side === "side-left" ? "left" : "right";
    }
}

/** Read the page number of the page being edited and check it against what belongs there. */
async function expectPageNumber(
    page: Page,
    where: string,
    position: PageNumberPosition,
    layoutId: string,
    side: string,
): Promise<void> {
    const shown = await getPageNumberShown(page);
    const placement = expectedPlacement(position, layoutId, side);
    const described = `${where}: ${JSON.stringify(shown)}`;
    expect(
        shown.side,
        `the page is not on the ${side} of its spread. ${described}`,
    ).toBe(side);
    expect(
        shown.pageNumber,
        `the page has no number of its own. ${described}`,
    ).not.toBe("");
    if (placement === "none") {
        expect(
            shown.drawn,
            `the page number shows with Hidden. ${described}`,
        ).toBe(false);
        return;
    }
    // Drawn, the page's own number, and wholly on the page, where it is printed and shown.
    expectOwnPageNumberOnPage(shown, described);
    expect(
        shown.fontSizePx,
        `the page number has no size. ${described}`,
    ).toBeGreaterThan(4);
    expect(
        shown.colorAlpha,
        `the page number is transparent. ${described}`,
    ).toBeGreaterThan(0);
    expect(
        shown.onTop,
        `something is drawn over the page number. ${described}`,
    ).toBe(true);

    const middle = shown.pageWidth / 2;
    switch (placement) {
        case "left":
            expect(
                shown.box.right,
                `the page number is not on the left. ${described}`,
            ).toBeLessThan(middle);
            break;
        case "right":
            expect(
                shown.box.left,
                `the page number is not on the right. ${described}`,
            ).toBeGreaterThan(middle);
            break;
        case "center":
            expectPageNumberCentered(shown, described);
            break;
    }
}

/** True for the sizes read one page at a time on a screen, where Automatic centres the number. */
function isScreenSize(layoutId: string): boolean {
    return layoutId.startsWith("Device") || layoutId.startsWith("Ebook");
}

/**
 * Make the derivative, then at each size that it offers and that `inGroup` takes, give it each Page
 * Numbers choice and check the page number of a right-hand and a left-hand content page.
 */
async function expectPageNumbersAtSizes(
    page: Page,
    inGroup: (layoutId: string) => boolean,
): Promise<void> {
    await makeBookFromSourceBook(page, "Sample Shells", kShell);
    expect(
        (await getBookAppearance(page)).cssThemeName,
        "the derivative's theme",
    ).toBe("default");

    // A right-hand and a left-hand page: Automatic puts their numbers on opposite sides.
    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "the derivative should have the shell's content pages",
    ).toBeGreaterThanOrEqual(2);
    let pagesToRead: IBookPage[] = contentPages.slice(0, 2);
    // Which side of its spread each page belongs on, from its place in the book: the front cover
    // is a right-hand page, and the sides alternate from there (left to right, as English reads).
    const allPages = await getPages(page);
    const sideOf = (bookPage: IBookPage) =>
        allPages.findIndex((p) => p.id === bookPage.id) % 2 === 0
            ? "side-right"
            : "side-left";
    expect(
        pagesToRead.map(sideOf),
        "the two pages read should face each other",
    ).toEqual(expect.arrayContaining(["side-left", "side-right"]));

    const offered = (await getPageSizeChoices(page)).choices.map((c) => c.id);
    // The shell is A5 portrait; each group of sizes below needs the derivative to offer more.
    expect(offered, "the sizes the derivative offers").toContain("A5Portrait");
    const sizes = offered.filter(inGroup);
    expect(
        sizes.length,
        `this test's sizes among those the derivative offers: ${offered.join(", ")}`,
    ).toBeGreaterThan(0);
    expect(
        sizes,
        "this test's sizes should include those of its group that Test Case ID 406 names",
    ).toEqual(expect.arrayContaining(kCase406Sizes.filter(inGroup)));
    test.setTimeout(test.info().timeout + slowed(sizes.length * kTimePerSize));

    await goToPage(page, pagesToRead[0].id);
    // The Page Numbers choice is a book setting, so it lasts through a size change.
    let positionInBook: PageNumberPosition | undefined;
    for (const [sizeIndex, layoutId] of sizes.entries()) {
        if ((await getPageSize(page)) !== layoutId)
            await setPageSize(page, layoutId);
        // Every other size goes through the choices backwards, so that it starts on the choice
        // that the book already has.
        const positions =
            sizeIndex % 2 === 0 ? kPositions : [...kPositions].reverse();
        for (const position of positions) {
            if (position !== positionInBook)
                await setBookAppearance(page, { pageNumberPosition: position });
            positionInBook = position;
            // The first page to read is the one showing; then go to the other one.
            for (const [index, bookPage] of pagesToRead.entries()) {
                if (index > 0) await goToPage(page, bookPage.id);
                await expectPageNumber(
                    page,
                    `${layoutId}, Page Numbers ${position}, the ${bookPage.id === contentPages[0].id ? "first" : "second"} content page`,
                    position,
                    layoutId,
                    sideOf(bookPage),
                );
            }
            pagesToRead = [...pagesToRead].reverse();
        }
    }
}

/**
 * The derivative's sizes are shared among three tests, so that each test stays well within its
 * time limit: the derivative offers some 25 sizes, and going through them all takes some 7
 * minutes on a developer's machine and up to twice as long on the nightly's runner.
 */
const kSizeGroups = [
    {
        name: "portrait paper sizes",
        has: (id: string) => !isScreenSize(id) && !id.endsWith("Landscape"),
    },
    {
        name: "landscape paper sizes",
        has: (id: string) => !isScreenSize(id) && id.endsWith("Landscape"),
    },
    { name: "Device and Ebook sizes", has: isScreenSize },
];

for (const group of kSizeGroups) {
    test(`a derivative of a shell shows its page numbers at its ${group.name} unless they are hidden [Test Case ID 94] [Test Case ID 406]`, async ({
        page,
    }) => {
        await expectPageNumbersAtSizes(page, group.has);
    });
}
