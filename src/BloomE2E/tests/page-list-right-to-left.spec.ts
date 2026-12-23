// In a book whose first language reads from right to left, the page list shows the spreads as they
// are in the book: the front cover at the left, and the first page of each spread at the right. A page
// dragged onto another's place takes that page's place in the book.
//
// A file of its own because the collection needs a right-to-left first language, and a collection is
// fixed for a whole file. pageGridPlaces.spec.ts checks the places of the pages in either direction.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    makeBookFromTemplate,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import {
    getPageListOrderOnScreen,
    movePageToSlotOf,
} from "../helpers/pageList";
import { waitForPageCount } from "../helpers/pageThumbnails";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "page-list-right-to-left",
        languages: ["ar", "en"],
        rightToLeftLanguages: ["ar"],
    },
});

/**
 * The pages of a book in the order that getPageListOrderOnScreen sees them, row by row from left to
 * right. The front cover is alone in the first row; after it, the first page of each pair is at the
 * right.
 */
function asSeenFromLeftToRight(pageIds: string[]): string[] {
    const [cover, ...others] = pageIds;
    const seen = [cover];
    for (let i = 0; i < others.length; i += 2)
        seen.push(...others.slice(i, i + 2).reverse());
    return seen;
}

test("the page list of a right-to-left book runs from right to left, and a page can be dragged to another's place", async ({
    page,
    step,
}) => {
    // This test also pays for launching Bloom and making the book.
    test.setTimeout(slowed(180000));
    await step("Make a right-to-left book with three pages", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 3);
        await waitForPageCount(page, (await getPages(page)).length);
        await waitForEditTabSettled(page);
    });

    const expectListToShowTheBook = async () => {
        const ids = (await getPages(page)).map((p) => p.id);
        await expect
            .poll(() => getPageListOrderOnScreen(page))
            .toEqual(asSeenFromLeftToRight(ids));
    };
    await step("Check the list shows its spreads from right to left", () =>
        expectListToShowTheBook(),
    );

    await step("Drag the first content page onto the third", async () => {
        const [first, second, third] = await getContentPages(page);
        await movePageToSlotOf(page, first.id, third.id);
        expect((await getContentPages(page)).map((p) => p.id)).toEqual([
            second.id,
            third.id,
            first.id,
        ]);
        await expectListToShowTheBook();
    });
});
