// Page Numbers "Center" puts the number's middle at the page's middle (BL-17167), in two places
// that derivative-page-numbers.spec.ts does not reach:
//
// - the BloomPUB preview, where Bloom Player draws the page with its own page-number rules
//   (`.bloomPlayer-page .numberedPage:after` in pageNumbers.less);
// - a theme that draws a circle behind the number (Rounded Border Ebook), where the number's box
//   has a fixed width of its own instead of the width of its digits. That theme also turns off
//   centering for the number unless the person chooses Center, so Center is what centers it.
//
// Both read the page number's box from its computed style (getPageNumberPlacement) and check that
// its middle is within half a pixel of the middle of the page, on a left-hand and a right-hand page.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    type IBookPage,
} from "../helpers/bookMaking";
import { setBookAppearance } from "../helpers/bookSettings";
import {
    expectOwnPageNumberOnPage,
    expectPageNumberCentered,
    getPageNumberPlacement,
} from "../helpers/pageNumbers";
import {
    getPageSize,
    getPageSizeChoices,
    setPageSize,
} from "../helpers/pageSize";
import {
    openPublishDestinationScreen,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "page-number-center", languages: ["en"] },
});

/** The theme that draws the page number in a circle, by the name of its file. */
const kCircleTheme = "rounded-border-ebook";

/** The text box of a "Basic Text & Image" page, not its picture's description. */
const kTextGroup = ".bloom-translationGroup:not(.bloom-imageDescription)";

/**
 * Make a Basic Book with two content pages, which face each other, and return them. Each gets a
 * line of text, since a BloomPUB leaves out a page with nothing on it.
 */
async function makeBookWithTwoContentPages(page: Page): Promise<IBookPage[]> {
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image", 2);
    const contentPages = await getContentPages(page);
    expect(contentPages.length, "the book's content pages").toBe(2);
    for (const [index, bookPage] of contentPages.entries()) {
        await goToPage(page, bookPage.id);
        await typeInGroup(page, kTextGroup, "en", `Page ${index + 1}`);
    }
    return contentPages;
}

/** The page the Edit tab is showing. */
function pageInEditTab(page: Page): Locator {
    return editablePageFrame(page).locator(".bloom-page").first();
}

/**
 * Check that `pageDiv` draws its own number, centered on the page; with `circle`, in the theme's
 * circle.
 */
async function expectCenteredPageNumber(
    pageDiv: Locator,
    where: string,
    circle: boolean,
): Promise<void> {
    const shown = await getPageNumberPlacement(pageDiv);
    const described = `${where}: ${JSON.stringify(shown)}`;
    expectOwnPageNumberOnPage(shown, described);
    if (circle) {
        // A circle: a round, coloured box as tall as it is wide.
        const width = shown.box.right - shown.box.left;
        expect(
            shown.box.bottom - shown.box.top,
            `the number is not drawn in the theme's circle. ${described}`,
        ).toBeCloseTo(width, 1);
        expect(
            shown.borderRadius,
            `the number's background is not round. ${described}`,
        ).toBe("50%");
        expect(
            shown.backgroundAlpha,
            `the number's circle has no colour. ${described}`,
        ).toBeGreaterThan(0);
    }
    expectPageNumberCentered(shown, described);
}

/** Show the book in the BloomPUB preview and check the number on each of `contentPages`. */
async function expectCenteredInBloomPubPreview(
    page: Page,
    contentPages: IBookPage[],
    circle: boolean,
): Promise<void> {
    await openPublishDestinationScreen(page, "BloomPUB");
    const player = await showBloomPubPreview(page);
    for (const [index, bookPage] of contentPages.entries()) {
        const previewPage = await showPreviewPage(player, bookPage.id);
        await expectCenteredPageNumber(
            previewPage,
            `the BloomPUB preview, content page ${index + 1}`,
            circle,
        );
    }
}

test("Page Numbers Center centers the number in the BloomPUB preview", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const contentPages = await makeBookWithTwoContentPages(page);
    await setBookAppearance(page, { pageNumberPosition: "center" });
    // The Edit tab first, so a failure in the preview is known to be the preview's own.
    const size = await getPageSize(page);
    for (const [index, bookPage] of contentPages.entries()) {
        await goToPage(page, bookPage.id);
        await expectCenteredPageNumber(
            pageInEditTab(page),
            `the Edit tab, ${size}, content page ${index + 1}`,
            false,
        );
    }
    await expectCenteredInBloomPubPreview(page, contentPages, false);
});

test("Page Numbers Center centers the number in a theme that draws it in a circle", async ({
    page,
}) => {
    test.setTimeout(slowed(400000));
    const contentPages = await makeBookWithTwoContentPages(page);
    await setBookAppearance(page, {
        cssThemeName: kCircleTheme,
        pageNumberPosition: "center",
    });
    // The Ebook and Device sizes, the only ones the theme draws its circle on.
    const ebookSizes = (await getPageSizeChoices(page)).choices
        .map((c) => c.id)
        .filter((id) => id.startsWith("Ebook") || id.startsWith("Device"));
    expect(ebookSizes.length, "the book's Ebook sizes").toBeGreaterThan(0);
    // Bloom is on the second content page, which typeInGroup left it on. Read the page it is on
    // first, then the other one, so that each size needs one page change.
    let order = [1, 0];
    for (const layoutId of ebookSizes) {
        await setPageSize(page, layoutId);
        for (const [step, index] of order.entries()) {
            if (step > 0) await goToPage(page, contentPages[index].id);
            await expectCenteredPageNumber(
                pageInEditTab(page),
                `the Edit tab, ${layoutId}, content page ${index + 1}`,
                true,
            );
        }
        order = [...order].reverse();
    }
    // The book is left at the last Ebook size, where the theme draws its circle in the preview too.
    await expectCenteredInBloomPubPreview(page, contentPages, true);
});
