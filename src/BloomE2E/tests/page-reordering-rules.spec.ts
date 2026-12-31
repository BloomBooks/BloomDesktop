// Reordering pages by dragging their thumbnails: a content page moves anywhere among the content
// pages, and the book keeps the new order when a person leaves it and comes back; but front and
// back matter stay where they are, and no content page can be dropped among them. Bloom refuses
// such a drag with a message box (PageThumbnailList.PageMoved) and puts the thumbnails back.
//
// Automates the manual test "Page Reordering Rules" (Test Case ID 350).
//
// The refusal is a plain WinForms message box, out of the browser's reach, so
// readAndCloseMessageBox (helpers/nativeDialogs.ts) reads and answers it over UI Automation.
//
// The tests are serial because each one starts from the book the one before it left behind.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getUiString } from "../helpers/api";
import {
    addPage,
    editBook,
    getPages,
    makeBookFromTemplate,
    type IBookPage,
} from "../helpers/bookMaking";
import {
    getForegroundWindow,
    readAndCloseMessageBox,
} from "../helpers/nativeDialogs";
import {
    dragPageOntoSlotOf,
    dragPageToPlaceAfterLastPage,
    getPageListOrderOnScreen,
    movePageToSlotOf,
} from "../helpers/pageList";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "page-reordering-rules", languages: ["en"] },
});

test.describe.configure({ mode: "serial" });

// What Bloom's message box says when it refuses a move, in English. The test compares the box
// with the string in Bloom's UI language (getUiString), not with this text.
const kRefusalId = "EditTab.PageList.CantMoveXMatter";
const kRefusalEnglish =
    "That change is not allowed. Front matter and back matter pages must remain where they are.";

/** The ids of the pages, in order, for comparing orders. */
const idsOf = (pages: IBookPage[]) => pages.map((p) => p.id);

/** The book's front matter, content pages and back matter, as Bloom lists them now. */
async function getBookParts(page: Page) {
    const pages = await getPages(page);
    const firstContent = pages.findIndex((p) => p.isContentPage);
    const lastContent = pages.map((p) => p.isContentPage).lastIndexOf(true);
    return {
        pages,
        front: pages.slice(0, firstContent),
        content: pages.slice(firstContent, lastContent + 1),
        back: pages.slice(lastContent + 1),
    };
}

/**
 * Make a drag that Bloom must refuse, and check that it did: its message box says so, the page
 * list shows the pages in their old order again, and Bloom kept the book's order.
 */
async function expectDragRefused(
    page: Page,
    bloomPid: number,
    drag: () => Promise<void>,
): Promise<void> {
    const before = idsOf(await getPages(page));
    const refusal = await getUiString(page, kRefusalId, kRefusalEnglish);

    const foregroundBefore = await getForegroundWindow();
    await drag();
    const message = await readAndCloseMessageBox(
        bloomPid,
        slowed(30000),
        foregroundBefore,
    );
    expect(message).toBe(refusal);

    // The page list puts the thumbnails back where they were...
    await expect
        .poll(() => getPageListOrderOnScreen(page), {
            timeout: slowed(30000),
            message:
                "the page list should show the pages in their old order again",
        })
        .toEqual(before);
    // ...and Bloom kept the book's order.
    expect(idsOf(await getPages(page))).toEqual(before);
}

// The book the tests reorder, and another book to leave it for.
let bookFolder: string;
let otherBookFolder: string;

test.describe("reordering pages", () => {
    test("builds a book with four content pages", async ({ page }) => {
        test.setTimeout(slowed(300000));
        otherBookFolder = await makeBookFromTemplate(page, "Basic Book");
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        const before = (await getBookParts(page)).content.length;
        await addPage(page, "Just Text", 4 - before);
        const { front, content, back } = await getBookParts(page);
        expect(content.length).toBe(4);
        // The refusals below need front matter before the content and back matter after it.
        expect(front.length).toBeGreaterThan(0);
        expect(back.length).toBeGreaterThan(0);
    });

    test("the first content page can be dragged to the last [Test Case ID 350]", async ({
        page,
    }) => {
        const { pages, content } = await getBookParts(page);
        const [first, ...rest] = content;
        const last = content[content.length - 1];

        // THE ACTION UNDER TEST: a real drag of the first content page onto the last one's slot.
        await movePageToSlotOf(page, first.id, last.id);

        const expected = idsOf(pages).filter((id) => id !== first.id);
        expected.splice(expected.indexOf(last.id) + 1, 0, first.id);
        expect(idsOf((await getBookParts(page)).content)).toEqual([
            ...idsOf(rest),
            first.id,
        ]);
        expect(idsOf(await getPages(page))).toEqual(expected);
        // The page list shows the order Bloom now has.
        await expect
            .poll(() => getPageListOrderOnScreen(page), {
                timeout: slowed(30000),
            })
            .toEqual(expected);
    });

    test("the new order is still there after going to another book and back [Test Case ID 350]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        const before = idsOf(await getPages(page));

        await editBook(page, otherBookFolder);
        expect(
            idsOf(await getPages(page)),
            "the other book should be the one showing",
        ).not.toEqual(before);
        await editBook(page, bookFolder);

        expect(idsOf(await getPages(page))).toEqual(before);
        await expect
            .poll(() => getPageListOrderOnScreen(page), {
                timeout: slowed(30000),
            })
            .toEqual(before);
    });

    // Each drag that Bloom refuses: which page is dragged, and onto which page's slot.
    const refusedDrags: {
        name: string;
        pick: (parts: Awaited<ReturnType<typeof getBookParts>>) => {
            dragged: IBookPage;
            target: IBookPage;
        };
    }[] = [
        {
            name: "a front matter page cannot be dragged among the content pages",
            pick: ({ front, content }) => ({
                dragged: front[front.length - 1],
                target: content[0],
            }),
        },
        {
            name: "a back matter page cannot be dragged among the content pages",
            pick: ({ content, back }) => ({
                dragged: back[0],
                target: content[content.length - 1],
            }),
        },
        {
            // Dropped on the last front matter page's slot, the page would go before it.
            name: "a content page cannot be dragged before the last front matter page",
            pick: ({ front, content }) => ({
                dragged: content[0],
                target: front[front.length - 1],
            }),
        },
        {
            // Dropped on the first back matter page's slot, a page from further up would go
            // after it.
            name: "a content page cannot be dragged after the first back matter page",
            pick: ({ content, back }) => ({
                dragged: content[content.length - 1],
                target: back[0],
            }),
        },
    ];

    for (const { name, pick } of refusedDrags) {
        test(`${name} [Test Case ID 350]`, async ({ page, bloomApp }) => {
            const { dragged, target } = pick(await getBookParts(page));
            // THE ACTION UNDER TEST: a real drag that Bloom must refuse.
            await expectDragRefused(page, bloomApp.bloomPid, () =>
                dragPageOntoSlotOf(page, dragged.id, target.id),
            );
        });
    }

    // The list's grid has an empty place after the last page when that page is in the left
    // column. A drop there counts as a drop in the last page's place, so Bloom must refuse it
    // like any other drop after the back matter (BL-17673).
    test("a content page cannot be dropped in the empty place after the outside back cover", async ({
        page,
        bloomApp,
    }) => {
        test.setTimeout(slowed(300000));
        // The list starts with an empty place before the first page, so the last page is in the
        // left column when the book has an even number of pages.
        if ((await getPages(page)).length % 2 === 1)
            await addPage(page, "Just Text");
        const { content, back } = await getBookParts(page);
        expect(
            back.length,
            "the book should end in back matter",
        ).toBeGreaterThan(0);
        const dragged = content[content.length - 1];

        // THE ACTION UNDER TEST: a real drag into the empty place after the last page.
        await expectDragRefused(page, bloomApp.bloomPid, () =>
            dragPageToPlaceAfterLastPage(page, dragged.id),
        );
    });
});
