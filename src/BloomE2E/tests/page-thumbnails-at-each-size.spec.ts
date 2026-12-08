// Automates the manual test "Book Size Thumbnail Display" [Test Case ID 85]: try the book at
// various page sizes, and check that the Edit tab's page list shows each page correctly.
//
// The page list draws each page by putting the page's own HTML, at the book's size, into a small
// frame and scaling it down. The frame's shape and the scale are chosen for each page size
// (pageThumbnailList.less), so a size the list does not know, or knows wrongly, gets a page that
// is cut off, or drawn in a frame of the wrong shape (BL-9420: Legal pages get the A5 Portrait
// frame). The test draws the book at every size it offers and checks, for every page, that the
// thumbnail shows that page at that size: all of it, filling its frame, the right way round, with
// the page's own text.
//
// The case says the team lives with BL-9420 and BL-11841 for now. BL-9420 is Legal sizes, which
// this test skips while that card is open. BL-11841 (a style change not showing in thumbnails) is
// not about page size.
//
// The checks are soft, so that one run reports every size whose thumbnails are wrong
// (BL-17226 lists the sizes whose frames cut off the page's right and bottom edges).
//
// The size is changed through the API that the Edit tab's size menu posts to (setPageSize): the
// subject here is what the page list draws after a size change, not the menu.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { getPageSizeChoices, setPageSize } from "../helpers/pageSize";
import {
    readThumbnailDrawings,
    type IThumbnailDrawing,
} from "../helpers/pageThumbnails";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "page-thumbnails-at-each-size", languages: ["en"] },
});

/** Sizes whose thumbnails are known to be wrong, with the card that says so. */
const KNOWN_BAD_SIZES: Record<string, string> = {
    LegalPortrait: "BL-9420",
    LegalLandscape: "BL-9420",
};

const PAGE_TEXT = "TC85 the heron stands in the shallows";

// A scaled page may come out a fraction of a pixel larger than its frame's shown area, from
// rounding the scale. More than a pixel is part of the page cut off.
const CUT_OFF_TOLERANCE_PX = 1;

// How much of its frame, inside the padding, a page must fill, in each direction. Each size's frame is made to fit
// its page, leaving at most a few pixels spare. A frame of the wrong shape (a portrait frame for
// a landscape page, as in BL-9420) leaves a large part of it empty.
const MIN_FILL = 0.85;

/** The unscaled size of the page the Edit tab is showing, in CSS pixels. */
async function editedPageSize(
    page: Page,
): Promise<{ width: number; height: number }> {
    return editablePageFrame(page)
        .locator(".bloom-page")
        .first()
        .evaluate((element: HTMLElement) => ({
            width: element.offsetWidth,
            height: element.offsetHeight,
        }));
}

/**
 * Wait until the page list shows every page of the book, each filled with its content and drawn
 * at `size`, and return how it draws them.
 */
async function waitForThumbnailsAt(
    page: Page,
    size: string,
    pageIds: string[],
): Promise<IThumbnailDrawing[]> {
    let drawings: IThumbnailDrawing[] | undefined;
    await expect
        .poll(
            async () => {
                drawings = await readThumbnailDrawings(page);
                if (!drawings) return "the page list is still loading";
                const ids = drawings.map((d) => d.pageId);
                if (ids.join() !== pageIds.join())
                    return `the page list shows pages ${ids.join(", ")}`;
                const notAtSize = drawings.filter(
                    (d) =>
                        d.frameLayouts.join() !== size ||
                        !d.pageLayouts.includes(size),
                );
                if (notAtSize.length)
                    return notAtSize
                        .map(
                            (d) =>
                                `page ${d.pageId} has a ${d.frameLayouts.join() || "plain"} frame ` +
                                `and is drawn at ${d.pageLayouts.join() || "no size"}`,
                        )
                        .join("; ");
                return "ready";
            },
            {
                timeout: slowed(60000),
                message: `The page list never showed every page at ${size}.`,
            },
        )
        .toBe("ready");
    return drawings!;
}

test("page thumbnails show each page whole at every book size [Test Case ID 85]", async ({
    page,
}) => {
    test.setTimeout(slowed(600000));
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", "Thumbnail Sizes");
    await addPage(page, "Just Text");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await typeInGroup(page, ".bloom-translationGroup", "en", PAGE_TEXT);
    // Leave the page, so that Bloom saves it and its thumbnail has the text.
    const pageIds = (await getPages(page)).map((p) => p.id);
    await goToPage(page, pageIds[0]);

    const sizeChoices = await getPageSizeChoices(page);
    const choices = sizeChoices.choices.map((c) => c.id);
    const sizes = choices.filter((size) => !(size in KNOWN_BAD_SIZES));
    // The case asks for various sizes; a book offering only a few would make this test much
    // weaker than it looks.
    expect
        .soft(sizes.length, `Basic Book offers only ${choices.join(", ")}.`)
        .toBeGreaterThan(5);
    // Start the round from a size other than the book's own, so that every size in the list,
    // including the one the book was made at, is reached by a change.
    const startingSize = sizeChoices.currentLayoutChoiceId;
    const order = [
        ...sizes.filter((s) => s !== startingSize),
        ...sizes.filter((s) => s === startingSize),
    ];

    for (const size of order) {
        await test.step(`the book at ${size}`, async () => {
            await setPageSize(page, size);
            const pageSize = await editedPageSize(page);
            const drawings = await waitForThumbnailsAt(page, size, pageIds);
            // waitForThumbnailsAt returns the drawings in page order.
            for (const [index, drawing] of drawings.entries()) {
                const what = `At ${size}, the thumbnail of page ${index + 1}`;
                // The thumbnail holds the page at the book's size, before scaling it down.
                expect
                    .soft(
                        {
                            width: drawing.unscaledWidth,
                            height: drawing.unscaledHeight,
                        },
                        `${what} holds a page of another size than the page being edited.`,
                    )
                    .toEqual(pageSize);
                // All of the page is in the part of the frame that shows.
                const shown = drawing.shownArea;
                const drawn = drawing.drawnPage;
                const cutOff = {
                    left: shown.x - drawn.x,
                    top: shown.y - drawn.y,
                    right: drawn.x + drawn.width - (shown.x + shown.width),
                    bottom: drawn.y + drawn.height - (shown.y + shown.height),
                };
                for (const [side, px] of Object.entries(cutOff))
                    expect
                        .soft(
                            px,
                            `${what} cuts ${px.toFixed(1)}px off the page's ${side} side ` +
                                `(page drawn ${drawn.width.toFixed(1)}x${drawn.height.toFixed(1)}px ` +
                                `in a ${shown.width}x${shown.height}px frame).`,
                        )
                        .toBeLessThanOrEqual(CUT_OFF_TOLERANCE_PX);
                // The page fills the part of its frame inside the padding, so the frame is the
                // page's shape. (The padding is never covered, so it does not count.)
                const pageArea = drawing.pageArea;
                expect
                    .soft(
                        Math.min(
                            drawn.width / pageArea.width,
                            drawn.height / pageArea.height,
                        ),
                        `${what} draws the page ${drawn.width.toFixed(1)}x${drawn.height.toFixed(1)}px ` +
                            `in a ${pageArea.width}x${pageArea.height}px space inside its frame's ` +
                            `padding, leaving much of it empty.`,
                    )
                    .toBeGreaterThanOrEqual(MIN_FILL);
            }
            // The content page's thumbnail shows its own text at this size too.
            const content = drawings.find((d) => d.pageId === contentPage.id)!;
            expect
                .soft(
                    content.text,
                    `At ${size}, the content page's thumbnail lacks its text.`,
                )
                .toContain(PAGE_TEXT);
        });
    }
});
