// The triangle that opens a page's menu in the Edit tab's page list. Bloom draws it on the selected
// page's thumbnail only, and it belongs just under that thumbnail's bottom right corner, whichever
// column the thumbnail is in, whether the pages are portrait or landscape, whether the book's
// language is written left to right or right to left, and when the page has a long name, such as
// "Inside Back Cover", whose caption must not cover the triangle (BL-15344, BL-11291).
//
// Automates the manual test "Page Thumbnail Dropdown Position" (Test Case ID 60).

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getPages,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    restartWithCollectionSettings,
    type ICollectionSettings,
} from "../helpers/collectionSettings";
import { setPageSize } from "../helpers/pageSize";
import {
    getPageMenuTrianglePlace,
    selectPage,
    type IPageMenuTrianglePlace,
} from "../helpers/pageThumbnails";
import { switchTab } from "../helpers/workspace";
import type { Page } from "@playwright/test";

const kInsideBackCover = "Inside Back Cover";

/**
 * The pages to check: two content pages side by side, one in each column, and the Inside Back
 * Cover in the left column, where its long caption used to cover the triangle (BL-15344). Adds a
 * content page when that is needed to bring the Inside Back Cover into the left column.
 */
async function pagesToCheck(page: Page): Promise<IBookPage[]> {
    await addPage(page, "Basic Text & Image", 3);
    const insideBack = async () => {
        const pages = await getPages(page);
        const found = pages.find((p) => p.caption.trim() === kInsideBackCover);
        expect(
            found,
            `Sanity check: a Basic Book should have an ${kInsideBackCover}. Its pages: ` +
                pages.map((p) => p.caption).join(", "),
        ).toBeTruthy();
        return found!;
    };
    let back = await insideBack();
    if (
        (await measureTriangle(page, back.id, "A5Portrait")).column !== "left"
    ) {
        await addPage(page, "Basic Text & Image", 1);
        back = await insideBack();
        expect(
            (await measureTriangle(page, back.id, "A5Portrait")).column,
            `Sanity check: one more page should bring the ${kInsideBackCover} into the left column`,
        ).toBe("left");
    }
    const pages = await getPages(page);
    const firstContent = pages.findIndex((p) => p.isContentPage);
    return [pages[firstContent], pages[firstContent + 1], back];
}

/** Select the page and measure its triangle once the list draws it at `layout`. */
async function measureTriangle(
    page: Page,
    pageId: string,
    layout: string,
): Promise<IPageMenuTrianglePlace> {
    await selectPage(page, pageId);
    let place: IPageMenuTrianglePlace | undefined;
    await expect
        .poll(
            async () => {
                place = await getPageMenuTrianglePlace(page);
                return place ? `${place.pageId} ${place.layout}` : "none";
            },
            {
                timeout: 30000,
                message: `The page list never drew the triangle on page ${pageId} at ${layout}.`,
            },
        )
        .toBe(`${pageId} ${layout}`);
    return place!;
}

/** Check that the triangle is under the thumbnail's bottom right corner, and shows. */
function expectUnderBottomRightCorner(
    place: IPageMenuTrianglePlace,
    what: string,
): void {
    const { thumbnail: thumb, triangle: tri } = place;
    const where =
        `${what}: thumbnail x ${Math.round(thumb.left)}..${Math.round(thumb.right)}, ` +
        `y ${Math.round(thumb.top)}..${Math.round(thumb.bottom)}; cell y ..${Math.round(place.cell.bottom)}; triangle x ` +
        `${Math.round(tri.left)}..${Math.round(tri.right)}, y ${Math.round(tri.top)}..` +
        `${Math.round(tri.bottom)}`;
    const thumbMiddle = (thumb.left + thumb.right) / 2;
    // Across: within the right half of the thumbnail, not beyond its right edge.
    expect
        .soft(
            tri.left >= thumbMiddle && tri.right <= thumb.right + 1,
            `The triangle should be under the right half of its thumbnail. ${where}`,
        )
        .toBe(true);
    // Down: below the thumbnail (BL-11291 put it above), in the thumbnail's own grid cell.
    expect
        .soft(
            tri.top >= thumb.bottom - 1 && tri.bottom <= place.cell.bottom + 1,
            `The triangle should be below its thumbnail, in the thumbnail's grid cell. ${where}`,
        )
        .toBe(true);
    expect
        .soft(
            place.middleShows,
            `Something is drawn over the middle of the triangle. ${where}`,
        )
        .toBe(true);
}

/**
 * Check the triangle on each of the chosen pages, first with portrait pages, then with landscape
 * ones, and leave the book at portrait again.
 */
async function checkTriangles(
    page: Page,
    chosen: IBookPage[],
    direction: string,
): Promise<void> {
    for (const layout of ["A5Portrait", "A5Landscape"]) {
        await setPageSize(page, layout);
        for (const p of chosen) {
            const place = await measureTriangle(page, p.id, layout);
            expectUnderBottomRightCorner(
                place,
                `${direction}, ${layout}, page "${p.caption}" in the ${place.column} column`,
            );
        }
    }
    await setPageSize(page, "A5Portrait");
}

const SETTINGS: ICollectionSettings = { languages: ["en"] };

test.use({
    collectionSpec: { name: "thumbnail-menu-triangle", ...SETTINGS },
});

test("each page's menu triangle sits under its thumbnail's bottom right corner, left to right and right to left [Test Case ID 60]", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(300000);
    const page = bloomApp.page;
    const made = await step(
        "Make a Basic Book with content pages",
        async () => {
            const folder = await makeBookFromTemplate(page, "Basic Book");
            return { folder, chosen: await pagesToCheck(page) };
        },
    );
    if (!made)
        throw new Error("The step that makes the book returned nothing.");

    await step("Left to right: check the triangle on each page", async () => {
        await checkTriangles(page, made.chosen, "left to right");
    });

    const shell = await step(
        "Mark the language right to left, start Bloom again, and edit the book",
        async () => {
            await switchTab(page, "collection");
            const reopened = await restartWithCollectionSettings(bloomApp, {
                ...SETTINGS,
                rightToLeftLanguages: ["en"],
            });
            await selectBook(reopened, made.folder);
            await switchTab(reopened, "edit");
            return reopened;
        },
    );
    if (!shell)
        throw new Error("The step that starts Bloom again returned no page.");

    await step("Right to left: check the triangle on each page", async () => {
        await checkTriangles(shell, made.chosen, "right to left");
    });
});
