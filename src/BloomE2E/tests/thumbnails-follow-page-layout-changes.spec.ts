// After a change that moves things on every page (a new theme, page size or orientation), the page
// list's thumbnails show the pages as the change leaves them, without the user opening each page
// (BL-17164).
//
// The page list draws each page as last saved. A page records where its pictures sit in pixels,
// worked out for the layout it was saved in, so a thumbnail of a page saved before the change shows
// its picture where the old layout put it: after a switch to Edge to Edge, the front cover's picture
// was pushed against the left edge of its wider picture area. Bloom records such a change in the
// book, and before it shows the page being edited again it brings every page up to date behind a
// progress box (the page layout update), which saves each page and redraws the page list.
//
// Each test makes a book from the "A Family Learns about Immunisations" shell, whose pictures are
// fitted to their picture areas, makes one change while the cover is the page being edited, and
// never opens another page. It then checks that the cover's thumbnail and the first content page's
// thumbnail each show their picture fitted to its area: centred both ways, and reaching two opposite
// edges.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { apiGetJson } from "../helpers/api";
import {
    editablePageFrame,
    getContentPages,
    getPages,
    makeBookFromSourceBook,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { setBookAppearance } from "../helpers/bookSettings";
import {
    getUpdateBookProgressCount,
    holdPageLayoutUpdate,
    kPageLayoutUpdateTimeout,
    readPageLayoutUpdateLevel,
    startCountingUpdateBookProgress,
    waitForUpdateBookProgressToClose,
    waitForUpdateBookProgressToShow,
} from "../helpers/pageLayoutUpdate";
import {
    askForPageSize,
    getAnotherPaperSizeOfThisOrientation,
    getPageSize,
    otherOrientation,
    setPageSize,
} from "../helpers/pageSize";
import {
    pageThumbnail,
    readThumbnailDrawings,
    readUnlessDocumentReplaced,
} from "../helpers/pageThumbnails";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "thumbnails-follow-page-layout-changes",
        languages: ["en"],
    },
});

/** Where a page's picture sits in its picture area, as fractions of that area's width and height. */
interface IPicturePlacement {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/**
 * Measure the picture in the first picture area (bloom-canvas) of the page in `root`. Fractions of
 * the area's size, so the page in the Edit tab and its scaled-down thumbnail can be compared.
 */
function measurePicture(root: Element): IPicturePlacement | undefined {
    const area = root.querySelector(".bloom-page .bloom-canvas");
    const picture = area?.querySelector(
        ".bloom-canvas-element.bloom-backgroundImage img",
    );
    if (!area || !picture) return undefined;
    const a = area.getBoundingClientRect();
    const p = picture.getBoundingClientRect();
    if (a.width === 0 || a.height === 0 || p.width === 0) return undefined;
    return {
        left: (p.left - a.left) / a.width,
        right: (a.right - p.right) / a.width,
        top: (p.top - a.top) / a.height,
        bottom: (a.bottom - p.bottom) / a.height,
    };
}

// The functions passed to evaluate() must not refer to anything outside themselves, so the
// measurement goes in as source.
const measurePictureInPage = new Function(
    "root",
    `return (${measurePicture.toString()})(root);`,
) as (root: Element) => IPicturePlacement | undefined;

/**
 * How far a thumbnail's picture may be from fitted, as a fraction of its picture area's size. A
 * thumbnail left as the old layout put its picture is much further off: 12% for the cover after a
 * switch to Edge to Edge.
 */
const kThumbnailTolerance = 0.01;

/**
 * The same for the page in the Edit tab. After a change of page size the Edit tab can show the
 * cover's picture up to 1% of the area's height off centre, while the page list shows the saved
 * page fitted.
 */
const kEditTabTolerance = 0.02;

/**
 * "fitted" if `placement` is a picture fitted to its area within `tolerance` (centred both ways
 * and reaching two opposite edges, or slightly past them), otherwise a description of where it is.
 */
function describeFit(
    placement: IPicturePlacement | undefined,
    tolerance: number,
): string {
    if (!placement) return "no picture shown yet";
    const centred =
        Math.abs(placement.left - placement.right) < tolerance &&
        Math.abs(placement.top - placement.bottom) < tolerance;
    const reachesEdges =
        placement.left < tolerance || placement.top < tolerance;
    if (centred && reachesEdges) return "fitted";
    const f = (n: number) => n.toFixed(3);
    return `gaps left ${f(placement.left)}, right ${f(placement.right)}, top ${f(placement.top)}, bottom ${f(placement.bottom)} of the picture area`;
}

async function measureInEditTab(
    page: Page,
): Promise<IPicturePlacement | undefined> {
    return readUnlessDocumentReplaced(() =>
        editablePageFrame(page).locator("body").evaluate(measurePictureInPage),
    );
}

async function measureInThumbnail(
    page: Page,
    pageId: string,
): Promise<IPicturePlacement | undefined> {
    const thumbnail = pageThumbnail(page, pageId);
    if ((await thumbnail.count()) === 0) return undefined;
    return readUnlessDocumentReplaced(() =>
        thumbnail.evaluate(measurePictureInPage),
    );
}

interface ILayoutChange {
    name: string;
    /** Make the change. The cover is the page being edited. */
    make: (page: Page) => Promise<void>;
}

const changes: ILayoutChange[] = [
    {
        name: "the Edge to Edge theme",
        make: (page) =>
            setBookAppearance(page, { cssThemeName: "edge-to-edge" }),
    },
    {
        name: "another page size",
        make: async (page) =>
            setPageSize(page, await getAnotherPaperSizeOfThisOrientation(page)),
    },
    {
        name: "the other orientation",
        make: async (page) =>
            setPageSize(page, otherOrientation(await getPageSize(page))),
    },
];

for (const change of changes) {
    test(`after a change to ${change.name}, the page list's thumbnails show the pictures where the new layout puts them, without the pages being opened`, async ({
        page,
    }) => {
        test.setTimeout(kPageLayoutUpdateTimeout + slowed(180000));
        const bookFolder = await makeBookFromSourceBook(
            page,
            "Sample Shells",
            "A Family Learns about Immunisations",
        );
        const levelWhenMade = readPageLayoutUpdateLevel(bookFolder);
        expect(
            Number(levelWhenMade),
            "test setup: the new book should record that its pages are up to date",
        ).toBeGreaterThan(0);

        await change.make(page);

        // The change can rebuild the front cover with a new id, so find the pages again.
        const [cover] = await getPages(page);
        expect(cover.caption, "The book's first page should be its cover").toBe(
            "Front Cover",
        );
        const [firstContentPage] = await getContentPages(page);
        // Sanity check: the Edit tab, which fits the picture of the page it shows to the new
        // layout, shows the cover's picture fitted. If it does not, this book's pictures are not
        // meant to fit their areas and the checks of the thumbnails say nothing.
        await expect
            .poll(
                async () =>
                    describeFit(
                        await measureInEditTab(page),
                        kEditTabTolerance,
                    ),
                {
                    timeout: slowed(30000),
                    message:
                        "test setup: the Edit tab never showed the cover's picture fitted to its area",
                },
            )
            .toBe("fitted");

        // The content page has not been opened since the change, so only Bloom's update of every
        // page can have fitted its picture to the new layout. The cover was the page being edited,
        // but the page list shows it as saved.
        for (const [label, pageId] of [
            ["front cover", cover.id],
            ["first content page", firstContentPage.id],
        ]) {
            await expect
                .poll(
                    async () =>
                        describeFit(
                            await measureInThumbnail(page, pageId),
                            kThumbnailTolerance,
                        ),
                    {
                        timeout: kPageLayoutUpdateTimeout,
                        message: `The ${label}'s thumbnail never showed its picture fitted to its area.`,
                    },
                )
                .toBe("fitted");
        }
        await expect
            .poll(() => readPageLayoutUpdateLevel(bookFolder), {
                timeout: slowed(30000),
                message:
                    "The saved book should record that its pages are up to date again.",
            })
            .toBe(levelWhenMade);
    });
}

// Moving the page number between left, centre and right, like a change of colour, moves nothing
// that the page layout update records, so Bloom does not bring every page up to date for it. A
// theme change afterwards does, which shows the count would have caught an update.
test("moving the page number to the other side starts no page layout update, but a theme change does", async ({
    page,
}) => {
    test.setTimeout(kPageLayoutUpdateTimeout + slowed(120000));
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    const levelWhenMade = readPageLayoutUpdateLevel(bookFolder);
    expect(
        Number(levelWhenMade),
        "test setup: the new book should record that its pages are up to date",
    ).toBeGreaterThan(0);
    await startCountingUpdateBookProgress(page);

    await setBookAppearance(page, { pageNumberPosition: "left" });
    await setBookAppearance(page, { pageNumberPosition: "right" });

    expect(
        await getUpdateBookProgressCount(page),
        "Moving the page number should not show the Update Book progress box",
    ).toBe(0);
    expect(
        readPageLayoutUpdateLevel(bookFolder),
        "Moving the page number should leave the book recording that its pages are up to date",
    ).toBe(levelWhenMade);

    await setBookAppearance(page, { cssThemeName: "edge-to-edge" });

    expect(
        await getUpdateBookProgressCount(page),
        "A theme change should show the Update Book progress box once",
    ).toBe(1);
});

// The page list asks Bloom for its list of pages, and for each page's content, on threads of
// Bloom's server, so it can ask while the page layout update is rewriting the book on another
// thread. A page that the update is replacing is then not in the book, and Bloom reported "FindPageDiv
// could not find page" as a problem (BL-17492). While the update runs, Bloom now gives the page
// list nothing to draw, and once it is done the page list is drawn afresh.
//
// The update is held with its progress box showing, before it changes anything, so that the page
// list's requests reach Bloom while it is under way. They are made from the test, as the page list
// makes them: the page list asks for a page's content only while it is drawing thumbnails, and
// nothing in the UI can make it draw them at a chosen moment.
test("while the page layout update runs, the page list gets no pages to draw, and once it is done the page list draws every page at the new size", async ({
    page,
}) => {
    test.setTimeout(kPageLayoutUpdateTimeout + slowed(120000));
    await makeBookFromTemplate(page, "Basic Book");
    const pageIds = (await getPages(page)).map((p) => p.id);
    const newSize = otherOrientation(await getPageSize(page));
    const hold = await holdPageLayoutUpdate(page);
    await askForPageSize(page, newSize);
    await hold.requested;
    await waitForUpdateBookProgressToShow(page);

    // THE ACTION UNDER TEST: the page list's requests while the update is under way.
    try {
        for (const pageId of pageIds) {
            const answer = await apiGetJson<{ content: string }>(
                page,
                `pageList/pageContent?page-id=${pageId}`,
            );
            expect(
                answer.content,
                `While the page layout update runs, Bloom should give the page list nothing to draw for page ${pageId}`,
            ).toBe("");
        }
        const list = await apiGetJson<{ pages: unknown[] }>(
            page,
            "pageList/pages",
        );
        expect(
            list.pages,
            "While the page layout update runs, Bloom should give the page list no pages",
        ).toEqual([]);
    } finally {
        await hold.release();
    }

    await waitForUpdateBookProgressToClose(page);
    // A new orientation keeps every page, though the front and back matter get new ids.
    const pageCount = pageIds.length;
    await expect
        .poll(
            async () =>
                (await readThumbnailDrawings(page))?.map((drawing) =>
                    drawing.pageLayouts.includes(newSize),
                ),
            {
                timeout: slowed(30000),
                message: `Once the update is done, the page list should draw each of the ${pageCount} pages at ${newSize}.`,
            },
        )
        .toEqual(Array(pageCount).fill(true));
});
