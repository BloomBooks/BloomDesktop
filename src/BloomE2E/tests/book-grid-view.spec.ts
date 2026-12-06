// Seeing the rest of the book while editing a page: the "All pages" segment of the page view chooser
// in the Edit tab's top bar lays the book out in spreads around the page being edited, the way the printed book is read.
// Only the page being edited is editable; clicking any other page makes that one the page being
// edited, in the same place on screen. In a long book the grid holds only the pages around the page
// being edited, and pages far off screen are not rendered, so a long book stays cheap.
//
// Automates the manual test "Show All Pages While Editing" (Test Case ID 835).
//
// The tests are serial because each one starts from the book the one before it left behind.

import * as fs from "node:fs";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editBook,
    editablePageFrame,
    getContentPages,
    getPages,
    getShownPageId,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditablePage,
} from "../helpers/bookMaking";
import { bookHtmlPath } from "../helpers/bookHtml";
import {
    choosePageView,
    clickPageInGrid,
    clickPageViewSegment,
    getExpectedGridCellCount,
    getPagePlacement,
    getPagesInGrid,
    isPageChangeUnderway,
    kMaxPagesInGrid,
    scrollPageTopAboveView,
    waitForClickedPageToSettle,
} from "../helpers/pageView";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import { realClick } from "../helpers/realClick";
import { getZoom, setZoom } from "../helpers/workspace";
import type { Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "book-grid-view", languages: ["en"] },
});

test.describe.configure({ mode: "serial" });

let bookFolder: string;

/** The text typed on the content page with this index. */
const textOfPage = (index: number) => `Words on content page ${index + 1}`;

/**
 * Every cell of the grid in the page frame. The page frame is a new frame after a page change, so
 * call this again after one rather than keeping what it returns.
 */
function gridCells(page: Page) {
    return editablePageFrame(page).locator(".bloom-book-grid-cell");
}

/** The ids of the pages that the grid has cells for, in the order of the cells. */
async function gridPageIds(page: Page): Promise<(string | null)[]> {
    return gridCells(page).evaluateAll((cells) =>
        cells.map((c) => c.getAttribute("data-page-id")),
    );
}

/** The cell of the grid that holds the page with this id. */
function cell(page: Page, pageId: string) {
    return editablePageFrame(page).locator(
        `.bloom-book-grid-cell[data-page-id="${pageId}"]`,
    );
}

/** The iframe in which the grid draws the page with this id, one of the other pages. */
function cellFrame(page: Page, pageId: string) {
    return cell(page, pageId).frameLocator("iframe");
}

/** Wait until the Edit tab's zoom is `zoom`. */
async function expectZoom(page: Page, zoom: number) {
    await expect.poll(async () => (await getZoom(page)).zoom).toBe(zoom);
}

/** The page that shares a spread with the page at `index`: the cover stands alone on the right. */
function facingIndex(index: number): number {
    // The cover is page 0, on the right of the first spread, so odd indexes are left pages.
    return index % 2 === 1 ? index + 1 : index - 1;
}

/** Which segment of the page view chooser is chosen, checking that exactly one is. */
async function chosenPageView(page: Page): Promise<"one" | "all"> {
    const one = await page
        .getByTestId("view-one-page")
        .getAttribute("aria-pressed");
    const all = await page
        .getByTestId("view-all-pages")
        .getAttribute("aria-pressed");
    expect(
        [one, all].sort(),
        "Exactly one page view button should be chosen.",
    ).toEqual(["false", "true"]);
    return all === "true" ? "all" : "one";
}

/**
 * Where the page list sits in the Edit tab, and whether any container of the shell around it has
 * been scrolled. Nothing the page frame does may shove the page list aside.
 */
async function pageListPlacement(page: Page) {
    return page.evaluate(() => {
        const list = document.getElementById("pageList")!;
        let scrolled = "";
        for (
            let e: HTMLElement | null = list.parentElement;
            e;
            e = e.parentElement
        ) {
            if (e.scrollLeft !== 0 || e.scrollTop !== 0)
                scrolled += `${e.tagName}#${e.id}.${e.className} (${e.scrollLeft},${e.scrollTop}) `;
        }
        return {
            left: Math.round(list.getBoundingClientRect().left),
            scrolled,
        };
    });
}

/**
 * Where the page being edited is in its frame's viewport, and where each bubble (Bloom's hint and
 * source bubbles, which are qTip popups) showing on it is.
 */
async function pageAndBubbles(page: Page) {
    return editablePageFrame(page).evaluate(() => {
        const p = document
            .querySelector(".bloom-page")!
            .getBoundingClientRect();
        const bubbles = Array.from(
            document.querySelectorAll<HTMLElement>(".qtip"),
        )
            .filter(
                (q) =>
                    getComputedStyle(q).display !== "none" &&
                    q.getBoundingClientRect().height > 0,
            )
            .map((q) => {
                const r = q.getBoundingClientRect();
                const target = document.querySelector(
                    `[aria-describedby="${q.id}"]`,
                );
                return {
                    top: Math.round(r.top),
                    left: Math.round(r.left),
                    what: `${q.className} on ${target ? `${target.tagName}.${target.className}` : "nothing"}`,
                };
            });
        return {
            page: {
                top: Math.round(p.top),
                bottom: Math.round(p.bottom),
                left: Math.round(p.left),
                right: Math.round(p.right),
            },
            bubbles,
            viewportHeight: window.innerHeight,
        };
    });
}

/** Check the page is in view and every bubble is beside it, not left somewhere else. */
async function expectBubblesBesidePage(page: Page, when: string) {
    const { page: p, bubbles, viewportHeight } = await pageAndBubbles(page);
    expect(p.top, `${when}: the page is below the view`).toBeLessThan(
        viewportHeight,
    );
    expect(p.bottom, `${when}: the page is above the view`).toBeGreaterThan(0);
    expect(
        bubbles.length,
        `${when}: sanity check, the Credits page should be showing bubbles`,
    ).toBeGreaterThan(0);
    bubbles.forEach((b, i) => {
        expect(
            b.top >= p.top - 150 && b.top <= p.bottom + 150,
            `${when}: bubble ${i} (${b.what}) is at y=${b.top}, but the page runs from ${p.top} to ${p.bottom}`,
        ).toBe(true);
        expect(
            b.left >= p.left - 400 && b.left <= p.right + 400,
            `${when}: bubble ${i} (${b.what}) is at x=${b.left}, but the page runs from ${p.left} to ${p.right}`,
        ).toBe(true);
    });
}

/** Whether the page frame's view is wider than the frame, so that it scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
    return editablePageFrame(page).evaluate(() => {
        const view = document.scrollingElement!;
        // A pixel of rounding is not scrolling.
        return view.scrollWidth > view.clientWidth + 1;
    });
}

/** Check that the page frame does not scroll sideways, which it does when a spread is too wide. */
async function expectNoSidewaysScrolling(page: Page, when: string) {
    await expect
        .poll(
            async () => scrollsSideways(page),
            `${when}: the page frame should not scroll sideways`,
        )
        .toBe(false);
}

async function boxOf(locator: ReturnType<Page["locator"]>, what: string) {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`${what} has no box on screen.`);
    return box;
}

test.describe("showing the other pages of the book", () => {
    test("builds a book with six text pages [Test Case ID 835]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        bookFolder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Just Text", 6);
        const contentPages = await getContentPages(page);
        expect(contentPages.length).toBe(6);
        for (let i = 0; i < contentPages.length; i++) {
            await goToPage(page, contentPages[i].id);
            await typeInGroup(
                page,
                ".bloom-translationGroup",
                "en",
                textOfPage(i),
            );
        }
        // Leaving the last page saves it.
        await goToPage(page, contentPages[0].id);
    });

    test("One Page and All Pages: the choice and each view's zoom last from page to page and after a restart, and All Pages always fits a spread [Test Case ID 835]", async ({
        page,
        bloomApp,
    }) => {
        const contentPages = await getContentPages(page);
        await goToPage(page, contentPages[1].id);
        expect(await chosenPageView(page)).toBe("one");
        await expect(gridCells(page)).toHaveCount(0);
        const { zoom: startingZoom, minZoom, maxZoom } = await getZoom(page);
        const control = page.getByTestId("page-view-control");
        const controlBox = await boxOf(control, "The page view chooser");

        // One Page at the largest zoom, so that a spread cannot fit at it.
        await setZoom(page, maxZoom);

        // The first choice of All Pages zooms out until a spread fits.
        await choosePageView(page, "all");
        await expect
            .poll(async () => (await getZoom(page)).zoom)
            .toBeLessThan(maxZoom);
        await expectNoSidewaysScrolling(page, "After choosing All Pages");
        const fittingZoom = (await getZoom(page)).zoom;
        expect(await boxOf(control, "The page view chooser")).toEqual(
            controlBox,
        );

        // All Pages stays chosen, at its zoom, for the next page.
        await goToPage(page, contentPages[2].id);
        expect(await chosenPageView(page)).toBe("all");
        await expect(gridCells(page)).toHaveCount(
            await getExpectedGridCellCount(page),
        );
        expect((await getZoom(page)).zoom).toBe(fittingZoom);

        // One Page gets its own zoom back, and All Pages gets the zoom it had.
        await choosePageView(page, "one");
        await expectZoom(page, maxZoom);
        expect(await boxOf(control, "The page view chooser")).toEqual(
            controlBox,
        );
        await choosePageView(page, "all");
        await expectZoom(page, fittingZoom);

        // A zoom too large for a spread, given in All Pages, is lowered the next time All Pages is
        // chosen.
        await setZoom(page, maxZoom);
        await expect
            .poll(
                async () => scrollsSideways(page),
                "Sanity check: at the largest zoom a spread should be wider than the page frame",
            )
            .toBe(true);
        await choosePageView(page, "one");
        await expectZoom(page, maxZoom);
        await choosePageView(page, "all");
        await expectZoom(page, fittingZoom);
        await expectNoSidewaysScrolling(page, "After choosing All Pages again");

        // A zoom smaller than the fit, given in All Pages, is kept.
        expect(
            minZoom,
            "Sanity check: the smallest zoom should be below the zoom that fits a spread",
        ).toBeLessThan(fittingZoom);
        await setZoom(page, minZoom);
        await choosePageView(page, "one");
        await expectZoom(page, maxZoom);
        await choosePageView(page, "all");
        await expectZoom(page, minZoom);

        // Give All Pages the zoom that fits and One Page its starting zoom, and choose All Pages.
        await setZoom(page, fittingZoom);
        await choosePageView(page, "one");
        await expectZoom(page, maxZoom);
        await setZoom(page, startingZoom);
        await choosePageView(page, "all");
        await expectZoom(page, fittingZoom);

        // The choice and the zoom of each view last after Bloom is closed and opened again.
        const shell = await bloomApp.quitAndRestart();
        await editBook(shell, bookFolder);
        expect(await chosenPageView(shell)).toBe("all");
        await expect(gridCells(shell)).toHaveCount(
            await getExpectedGridCellCount(shell),
        );
        expect((await getZoom(shell)).zoom).toBe(fittingZoom);
        await choosePageView(shell, "one");
        await expectZoom(shell, startingZoom);

        // One Page stays chosen for the next page, as the tests after this one expect.
        await goToPage(shell, contentPages[0].id);
        expect(await chosenPageView(shell)).toBe("one");
        await expect(gridCells(shell)).toHaveCount(0);
    });

    test("All Pages shows every page, with the facing page beside the page being edited [Test Case ID 835]", async ({
        page,
    }) => {
        const pages = await getPages(page);
        const contentPages = await getContentPages(page);
        const edited = contentPages[1];
        await goToPage(page, edited.id);
        expect(await chosenPageView(page)).toBe("one");
        await expect(gridCells(page)).toHaveCount(0);

        const listBefore = await pageListPlacement(page);
        expect(listBefore.scrolled).toBe("");

        // THE ACTION UNDER TEST: choose All Pages.
        await choosePageView(page, "all");

        await expect(gridCells(page)).toHaveCount(
            await getExpectedGridCellCount(page),
        );
        // Still exactly one page is editable in this document: the others are in their own frames.
        await expect(
            editablePageFrame(page).locator(".bloom-page"),
        ).toHaveCount(1);

        const editedIndex = pages.findIndex((p) => p.id === edited.id);
        const facing = pages[facingIndex(editedIndex)];
        const facingCell = cell(page, facing.id);
        await facingCell.scrollIntoViewIfNeeded();
        const facingBox = await boxOf(facingCell, "The facing page");
        const pageBox = await boxOf(
            editablePageFrame(page).locator(".bloom-page"),
            "The page being edited",
        );
        expect(Math.abs(facingBox.y - pageBox.y)).toBeLessThan(2);
        expect(Math.abs(facingBox.height - pageBox.height)).toBeLessThan(2);
        if (editedIndex % 2 === 1) {
            // A left page: the facing page is on its right.
            expect(
                Math.abs(facingBox.x - (pageBox.x + pageBox.width)),
            ).toBeLessThan(2);
        } else {
            expect(
                Math.abs(facingBox.x + facingBox.width - pageBox.x),
            ).toBeLessThan(2);
        }
        expect(pageBox.width).toBeGreaterThan(0);
        // The page view chooser is in the top bar, above the page frame, and stays put when the
        // pages scroll.
        const frameBox = await boxOf(page.locator("#page"), "The page frame");
        const viewControl = page.getByTestId("page-view-control");
        const viewControlBox = await boxOf(
            viewControl,
            "The page view chooser",
        );
        expect(viewControlBox.y + viewControlBox.height).toBeLessThanOrEqual(
            frameBox.y,
        );
        await editablePageFrame(page).evaluate(() => window.scrollBy(0, 300));
        expect(await boxOf(viewControl, "The page view chooser")).toEqual(
            viewControlBox,
        );
        await editablePageFrame(page).evaluate(() => window.scrollBy(0, -300));

        // The page list has not been shoved aside.
        expect(await pageListPlacement(page)).toEqual(listBefore);

        // The facing page shows what was typed on it.
        const facingContentIndex = contentPages.findIndex(
            (p) => p.id === facing.id,
        );
        await expect(
            cellFrame(page, facing.id)
                .locator(".bloom-editable[lang='en']")
                .first(),
        ).toHaveText(textOfPage(facingContentIndex), {
            timeout: slowed(15000),
        });
    });

    test("All Pages stays chosen for the next page, and saving a page leaves the others out of the book [Test Case ID 835]", async ({
        page,
    }) => {
        const contentPages = await getContentPages(page);
        await goToPage(page, contentPages[3].id);
        expect(await chosenPageView(page)).toBe("all");
        await expect(gridCells(page)).toHaveCount(
            await getExpectedGridCellCount(page),
        );

        await typeInGroup(
            page,
            ".bloom-translationGroup",
            "en",
            "Edited with the other pages showing",
        );
        await goToPage(page, contentPages[2].id);
        const html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
        expect(html).toContain("Edited with the other pages showing");
        expect(html).not.toContain("bloom-book-grid");
        expect((html.match(/class="bloom-page /g) ?? []).length).toBe(
            (await getPages(page)).length,
        );
    });

    test("clicking another page makes it the page being edited, where it was on screen [Test Case ID 835]", async ({
        page,
    }) => {
        const pages = await getPages(page);
        const contentPages = await getContentPages(page);
        const edited = contentPages[2];
        expect(await getShownPageId(page)).toBe(edited.id);
        const editedIndex = pages.findIndex((p) => p.id === edited.id);
        const target = pages[facingIndex(editedIndex)];
        const targetCell = cell(page, target.id);
        await targetCell.scrollIntoViewIfNeeded();
        const textBox = cellFrame(page, target.id)
            .locator(".bloom-editable[lang='en']")
            .first();
        await expect(textBox).toBeVisible({ timeout: slowed(15000) });
        const cellBox = await boxOf(targetCell, "The page to click");
        const textBoxBox = await boxOf(textBox, "The text box to click");

        // THE ACTION UNDER TEST: a real click on the other page's text.
        await page.mouse.click(
            textBoxBox.x + textBoxBox.width / 2,
            textBoxBox.y + textBoxBox.height / 2,
        );

        await expect
            .poll(() => getShownPageId(page), { timeout: slowed(30000) })
            .toBe(target.id);
        await waitForEditablePage(page);
        const newPageBox = await boxOf(
            editablePageFrame(page).locator(".bloom-page"),
            "The page now being edited",
        );
        expect(Math.abs(newPageBox.x - cellBox.x)).toBeLessThan(3);
        expect(Math.abs(newPageBox.y - cellBox.y)).toBeLessThan(3);
        // The page it came from is now one of the other pages.
        await expect(cell(page, edited.id)).toHaveCount(1);
        await expect(cell(page, edited.id)).not.toHaveClass(
            /bloom-book-grid-edited/,
        );
        // Nothing shoved the page list aside.
        expect((await pageListPlacement(page)).scrolled).toBe("");
        // And the click put the text cursor in the text box that was clicked.
        await expect
            .poll(
                () =>
                    editablePageFrame(page).evaluate(
                        () =>
                            document.activeElement
                                ?.closest(".bloom-editable")
                                ?.getAttribute("lang") ?? "",
                    ),
                { timeout: slowed(10000) },
            )
            .toBe("en");
    });

    test("the view holds steady while the clicked page becomes the page being edited [Test Case ID 835]", async ({
        page,
    }) => {
        const pages = await getPages(page);
        const leaving = await getShownPageId(page);
        const leavingIndex = pages.findIndex((p) => p.id === leaving);
        const target = pages[facingIndex(leavingIndex)];
        const targetCell = cell(page, target.id);
        await targetCell.scrollIntoViewIfNeeded();
        await expect(targetCell).toHaveClass(/bloom-book-grid-rendered/, {
            timeout: slowed(15000),
        });

        // On every animation frame, look at whichever page frame is on top (the page being left
        // stays on top until the new one is ready) and record where the two pages are on screen
        // and whether each is drawn.
        await page.evaluate(
            ({ ids }) => {
                const w = window as unknown as Record<string, unknown>;
                const samples: unknown[] = [];
                w.__steadySamples = samples;
                w.__steadyRunning = true;
                const sample = () => {
                    const top = (document.getElementById("page-outgoing") ??
                        document.getElementById("page")) as HTMLIFrameElement;
                    const doc = top.contentDocument!;
                    const frameRect = top.getBoundingClientRect();
                    samples.push({
                        frame: top.id,
                        waiting:
                            !!document.getElementById("page-loading-cover"),
                        pages: ids.map((id) => {
                            const c = doc.querySelector(
                                `.bloom-book-grid-cell[data-page-id="${id}"]`,
                            );
                            if (!c) return { id, inGrid: false };
                            const r = c.getBoundingClientRect();
                            const edited = c.classList.contains(
                                "bloom-book-grid-edited",
                            );
                            return {
                                id,
                                inGrid: true,
                                x: Math.round(frameRect.left + r.left),
                                y: Math.round(frameRect.top + r.top),
                                drawn: edited
                                    ? doc.querySelector(".bloom-page")?.id ===
                                      id
                                    : c.classList.contains(
                                          "bloom-book-grid-rendered",
                                      ),
                            };
                        }),
                    });
                    if (w.__steadyRunning) requestAnimationFrame(sample);
                };
                requestAnimationFrame(sample);
            },
            { ids: [leaving!, target.id] },
        );

        // THE ACTION UNDER TEST: a real click on the other page.
        await realClick(targetCell.locator(".bloom-book-grid-veil"));
        await expect
            .poll(() => getShownPageId(page), { timeout: slowed(30000) })
            .toBe(target.id);
        await waitForEditablePage(page);
        await expect(page.locator("#page-outgoing")).toHaveCount(0, {
            timeout: slowed(15000),
        });

        const samples = (await page.evaluate(() => {
            const w = window as unknown as Record<string, unknown>;
            w.__steadyRunning = false;
            return w.__steadySamples;
        })) as {
            frame: string;
            waiting: boolean;
            pages: {
                id: string;
                inGrid: boolean;
                x?: number;
                y?: number;
                drawn?: boolean;
            }[];
        }[];
        // Sanity check: the sampling saw both frames, the old one first and the new one last.
        expect(samples.length).toBeGreaterThan(10);
        expect(samples.some((s) => s.frame === "page-outgoing")).toBe(true);
        expect(samples[samples.length - 1].frame).toBe("page");
        expect(samples[samples.length - 1].pages.every((p) => p.inGrid)).toBe(
            true,
        );

        // The wait cursor shows for as long as the page being left is on screen, and not after.
        samples
            .filter((s) => s.frame === "page-outgoing")
            .forEach((s, i) =>
                expect(
                    s.waiting,
                    `animation frame ${i} of the page being left was not showing the wait cursor`,
                ).toBe(true),
            );
        expect(samples[samples.length - 1].waiting).toBe(false);

        const first = samples[0].pages;
        samples.forEach((s, i) => {
            s.pages.forEach((p, j) => {
                const where = `animation frame ${i} (${s.frame}), page ${p.id}`;
                expect(p.inGrid, `${where} was not in the grid`).toBe(true);
                expect(p.drawn, `${where} was not drawn`).toBe(true);
                expect(
                    Math.abs(p.x! - first[j].x!),
                    `${where} moved sideways`,
                ).toBeLessThanOrEqual(2);
                expect(
                    Math.abs(p.y! - first[j].y!),
                    `${where} moved up or down`,
                ).toBeLessThanOrEqual(2);
            });
        });
    });

    test("clicking a picture on another page selects that picture on the page being edited [Test Case ID 835]", async ({
        page,
    }) => {
        // A picture page, and a page facing it to start from.
        const before = await getPages(page);
        await addPage(page, "Basic Text & Image");
        const pages = await getPages(page);
        const pictureIndex = pages.findIndex(
            (p) => !before.some((b) => b.id === p.id),
        );
        expect(pictureIndex).toBeGreaterThan(0);
        const start = pages[facingIndex(pictureIndex)];
        const target = pages[pictureIndex];
        await goToPage(page, start.id);
        const targetCell = cell(page, target.id);
        await targetCell.scrollIntoViewIfNeeded();
        const picture = cellFrame(page, target.id)
            .locator(".bloom-canvas-element:has(img)")
            .first();
        await expect(picture).toBeVisible({ timeout: slowed(15000) });
        const pictureBox = await boxOf(picture, "The picture to click");

        // THE ACTION UNDER TEST: a real click on the picture on the other page.
        await page.mouse.click(
            pictureBox.x + pictureBox.width / 2,
            pictureBox.y + pictureBox.height / 2,
        );

        await expect
            .poll(() => getShownPageId(page), { timeout: slowed(30000) })
            .toBe(target.id);
        await waitForEditablePage(page);
        const selected = editablePageFrame(page).locator(
            '.bloom-canvas-element[data-bloom-active="true"]',
        );
        await expect(selected).toHaveCount(1, { timeout: slowed(10000) });
        await expect(selected.locator("img")).toHaveCount(1);
        const selectedBox = await boxOf(selected, "The selected picture");
        expect(Math.abs(selectedBox.x - pictureBox.x)).toBeLessThan(3);
        expect(Math.abs(selectedBox.y - pictureBox.y)).toBeLessThan(3);
    });

    test("in a long book the grid holds only the pages around the page being edited, and draws only those near the screen [Test Case ID 835]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        await addPage(page, "Just Text", 14);
        const pages = await getPages(page);
        expect(
            pages.length,
            "Sanity check: the book should have more pages than the grid lays out",
        ).toBeGreaterThan(kMaxPagesInGrid);
        await goToPage(page, pages[1].id);
        const frame = editablePageFrame(page);

        // The grid holds no more than its limit: the pages from the cover on, around the page
        // being edited, and not the back cover.
        const inGrid = getPagesInGrid(pages, pages[1].id);
        expect(inGrid.length).toBeLessThanOrEqual(kMaxPagesInGrid);
        expect(inGrid[0].id).toBe(pages[0].id);
        const lastInGrid = inGrid[inGrid.length - 1];
        expect(
            lastInGrid.id,
            "Sanity check: the back cover should be too far away to be in the grid",
        ).not.toBe(pages[pages.length - 1].id);
        await expect(gridCells(page)).toHaveCount(inGrid.length);
        expect(await gridPageIds(page)).toEqual(inGrid.map((p) => p.id));

        // Of those, only the pages near the screen are drawn.
        const rendered = frame.locator(
            ".bloom-book-grid-cell.bloom-book-grid-rendered",
        );
        await expect(rendered.first()).toBeAttached({ timeout: slowed(15000) });
        const renderedAtTop = await rendered.count();
        expect(renderedAtTop).toBeLessThan(inGrid.length - 1);
        const lastCell = cell(page, lastInGrid.id);
        await expect(lastCell).not.toHaveClass(/bloom-book-grid-rendered/);

        await frame.evaluate(() =>
            window.scrollTo(0, document.documentElement.scrollHeight),
        );
        await expect(lastCell).toHaveClass(/bloom-book-grid-rendered/, {
            timeout: slowed(15000),
        });
        // And the pages at the top, now far away, have been dropped.
        await expect(cell(page, pages[0].id)).not.toHaveClass(
            /bloom-book-grid-rendered/,
            { timeout: slowed(15000) },
        );

        // THE ACTION UNDER TEST: a real click on the last page in the grid.
        await lastCell.scrollIntoViewIfNeeded();
        const lastCellBox = await boxOf(lastCell, "The last page in the grid");
        await page.mouse.click(
            lastCellBox.x + lastCellBox.width / 2,
            lastCellBox.y + lastCellBox.height / 2,
        );

        await expect
            .poll(() => getShownPageId(page), { timeout: slowed(30000) })
            .toBe(lastInGrid.id);
        await waitForEditablePage(page);
        const newPageBox = await boxOf(
            editablePageFrame(page).locator(".bloom-page"),
            "The page now being edited",
        );
        expect(Math.abs(newPageBox.x - lastCellBox.x)).toBeLessThan(3);
        expect(Math.abs(newPageBox.y - lastCellBox.y)).toBeLessThan(3);
        // The grid now holds the pages around that page, out to the back cover.
        const aroundClicked = getPagesInGrid(pages, lastInGrid.id);
        expect(
            aroundClicked.map((p) => p.id),
            "Sanity check: the pages around the clicked page should reach the back cover",
        ).toContain(pages[pages.length - 1].id);
        await expect(gridCells(page)).toHaveCount(aroundClicked.length);
        expect(await gridPageIds(page)).toEqual(aroundClicked.map((p) => p.id));
    });

    test("in a long book, a page far from both covers has only the pages around it, and clicking the first of them opens it where it was [Test Case ID 835]", async ({
        page,
    }) => {
        test.setTimeout(slowed(300000));
        // For the grid around the middle page to hold neither cover, the book needs more pages than
        // the grid holds, with at least one spread left over at each end.
        const wanted = kMaxPagesInGrid + 4;
        const have = (await getPages(page)).length;
        if (have < wanted) await addPage(page, "Just Text", wanted - have);
        const pages = await getPages(page);
        const middle = pages[Math.floor(pages.length / 2)];
        const inGrid = getPagesInGrid(pages, middle.id);
        expect(
            inGrid.map((p) => p.id),
            "Sanity check: the cover should be too far away to be in the grid",
        ).not.toContain(pages[0].id);
        expect(
            inGrid.map((p) => p.id),
            "Sanity check: the back cover should be too far away to be in the grid",
        ).not.toContain(pages[pages.length - 1].id);

        await goToPage(page, middle.id);
        expect(await chosenPageView(page)).toBe("all");
        await expect(gridCells(page)).toHaveCount(inGrid.length);
        expect(await gridPageIds(page)).toEqual(inGrid.map((p) => p.id));
        // The page frame has one set of controls above the page, the bar across its top.
        await expect(
            editablePageFrame(page).locator(".above-page-control-container"),
        ).toHaveCount(1);
        await expect(
            editablePageFrame(page).locator("body > .bloom-controls-bar"),
        ).toHaveCount(1);

        // THE ACTION UNDER TEST: a real click on the first page in the grid, going back toward
        // the cover.
        const firstInGrid = inGrid[0];
        await editablePageFrame(page).evaluate(() => window.scrollTo(0, 0));
        const firstCell = cell(page, firstInGrid.id);
        await firstCell.scrollIntoViewIfNeeded();
        const firstCellBox = await boxOf(
            firstCell,
            "The first page in the grid",
        );
        await page.mouse.click(
            firstCellBox.x + firstCellBox.width / 2,
            firstCellBox.y + firstCellBox.height / 2,
        );

        await expect
            .poll(() => getShownPageId(page), { timeout: slowed(30000) })
            .toBe(firstInGrid.id);
        await waitForEditablePage(page);
        await waitForClickedPageToSettle(page);
        const newPageBox = await boxOf(
            editablePageFrame(page).locator(".bloom-page"),
            "The page now being edited",
        );
        expect(Math.abs(newPageBox.x - firstCellBox.x)).toBeLessThan(3);
        expect(Math.abs(newPageBox.y - firstCellBox.y)).toBeLessThan(3);
        // The grid now holds the pages around that page, which reach further toward the cover.
        const aroundClicked = getPagesInGrid(pages, firstInGrid.id);
        expect(
            pages.findIndex((p) => p.id === aroundClicked[0].id),
            "Sanity check: the pages around the clicked page should start nearer the cover",
        ).toBeLessThan(pages.findIndex((p) => p.id === firstInGrid.id));
        await expect(gridCells(page)).toHaveCount(aroundClicked.length);
        expect(await gridPageIds(page)).toEqual(aroundClicked.map((p) => p.id));
    });

    test("clicking a page whose top is above the view opens that page and no other [Test Case ID 835]", async ({
        page,
    }) => {
        // Bloom focuses the first empty text box on the page it opens, and the browser scrolls a
        // focused box that is out of view to the middle of the view. When that moved the page, the
        // click Bloom replays on the opened page landed on the page above it, which opened that
        // one, and so on back through the book. It takes a page whose first text box is near its
        // top, so the box can be wholly above the view while the rest of the page is on screen.
        const contentPages = await getContentPages(page);
        await goToPage(page, contentPages[contentPages.length - 1].id);
        const before = await getPages(page);
        await addPage(page, "Image on Bottom");
        const pages = await getPages(page);
        const targetIndex = pages.findIndex(
            (p) => !before.some((b) => b.id === p.id),
        );
        const target = pages[targetIndex];
        expect(
            targetIndex,
            "Sanity check: the page to click should have pages above it",
        ).toBeGreaterThan(5);
        // Start two rows away, so the page to click is one of the other pages.
        await goToPage(page, pages[targetIndex - 4].id);
        expect(await chosenPageView(page)).toBe("all");
        // The distances are shares of the page's height, since how tall a page is on screen
        // depends on the size of Bloom's window: over half the page above the view, and the click
        // in the part below that.
        const unscrolled = await getPagePlacement(page, target.id);
        const pageHeight = unscrolled.page.bottom - unscrolled.page.top;
        const placed = await scrollPageTopAboveView(
            page,
            target.id,
            Math.round(pageHeight * 0.55),
        );
        expect(
            placed.page.top,
            "Sanity check: the top of the page to click should be above the view",
        ).toBeLessThan(placed.visible.top);

        // THE ACTION UNDER TEST: a real click on the part of that page that is on screen.
        await clickPageInGrid(page, target.id, Math.round(pageHeight * 0.2));

        await expect
            .poll(() => getShownPageId(page), {
                timeout: slowed(30000),
                message:
                    "The clicked page never became the page being edited, or Bloom went on to other pages by itself",
            })
            .toBe(target.id);
        await waitForEditablePage(page);
        await waitForClickedPageToSettle(page);
        expect(await getShownPageId(page)).toBe(target.id);
        expect(
            await isPageChangeUnderway(page),
            "Something clicked another page after the clicked page opened",
        ).toBe(false);
        // And the page is still where it was clicked.
        const after = await getPagePlacement(page, target.id);
        expect(Math.abs(after.page.top - placed.page.top)).toBeLessThan(3);
        // Sanity check: the page's first text box is wholly above the view, which is what made
        // the browser want to scroll it into view when Bloom focused it.
        const firstBoxBottom = await editablePageFrame(page).evaluate(() => {
            const shown = Array.from(
                document.querySelectorAll(".bloom-page .bloom-editable"),
            )
                .map((box) => box.getBoundingClientRect())
                .filter((r) => r.height > 0);
            if (shown.length === 0)
                throw new Error("The opened page shows no text box.");
            return shown[0].bottom;
        });
        expect(
            firstBoxBottom,
            "Sanity check: the opened page's first text box should be above the view",
        ).toBeLessThanOrEqual(after.visible.top);
    });

    test("the page's bubbles stay beside it in All Pages and after going back to One Page [Test Case ID 835]", async ({
        page,
    }) => {
        const credits = (await getPages(page)).find(
            (p) => p.caption === "Credits Page",
        );
        expect(credits, "The book should have a Credits Page").toBeDefined();
        await goToPage(page, credits!.id);
        expect(await chosenPageView(page)).toBe("all");
        await expect
            .poll(async () => (await pageAndBubbles(page)).bubbles.length, {
                timeout: slowed(15000),
            })
            .toBeGreaterThan(0);
        await expectBubblesBesidePage(page, "With All Pages");

        // THE ACTION UNDER TEST: back to One Page.
        await choosePageView(page, "one");
        await expectBubblesBesidePage(page, "After choosing One Page");

        await choosePageView(page, "all");
        await expectBubblesBesidePage(page, "After choosing All Pages again");
    });

    test("All Pages brings the book's page layout up to date at once: when chosen, and after a page size change [Test Case ID 835]", async ({
        page,
    }) => {
        expect(await chosenPageView(page)).toBe("all");
        const startingSize = await getPageSize(page);
        expect(
            startingSize,
            "Sanity check: the book should start at A5 portrait",
        ).toBe("A5Portrait");
        expect(
            savedBook().layoutUpdateLevel,
            "Sanity check: a new book starts with its page layout up to date",
        ).toBe("1");

        // With One Page, a page size change leaves the update for later (the AI image editor or a
        // Publish tool runs it when it needs it).
        await choosePageView(page, "one");
        await setPageSize(page, "A5Landscape");
        await expect
            .poll(() => savedBook().size, {
                message: "The new page size never reached the saved book.",
            })
            .toBe("A5Landscape");
        expect(
            savedBook().layoutUpdateLevel,
            "With One Page, the update should wait",
        ).toBe("0");

        // THE ACTION UNDER TEST: choosing All Pages runs it now. The grid cannot be counted here, as
        // choosePageView would: the update this click starts gives the front and back matter pages
        // new ids and loads the page again, so the page on screen can be one the book no longer
        // has. The count is checked below, once the update is done.
        await clickPageViewSegment(page, "all");
        await expect
            .poll(() => savedBook().layoutUpdateLevel, {
                message:
                    "Choosing All Pages never brought the book's page layout up to date.",
                timeout: kPageLayoutUpdateTimeout,
            })
            .toBe("1");
        await waitForEditablePage(page);
        await expect(
            gridCells(page),
            "After the update, Bloom should come back to the page with all the pages around it",
        ).toHaveCount(await getExpectedGridCellCount(page));

        // And with All Pages showing, a page size change runs it as soon as the page is back. A
        // saved book at the new size and up to date can only come from an update run after the
        // change, which records the book as needing it.
        await setPageSize(page, "A5Portrait");
        await expect
            .poll(() => savedBook(), {
                message:
                    "After a page size change in All Pages, the book's page layout was never brought up to date.",
                timeout: kPageLayoutUpdateTimeout,
            })
            .toEqual({ size: "A5Portrait", layoutUpdateLevel: "1" });
        await waitForEditablePage(page);
    });
});

// How long BL-16893's page layout update may take. It loads every page of the book off-screen, and
// against the Vite dev server that has taken longer than the suite's 30 seconds for this book.
const kPageLayoutUpdateTimeout = slowed(120_000);

/**
 * What the saved book records about its page layout: the size its first page is drawn at, and the
 * page layout update level (see BookProcessor.NeedsPageLayoutUpdate in Bloom). Bloom saves the book
 * by moving the old file aside and the new one into its place, so for a moment there is no file;
 * then both values are "being saved", which matches no expectation, so an expect.poll around this
 * looks again.
 */
function savedBook(): { size: string; layoutUpdateLevel: string } {
    let html: string;
    try {
        html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return { size: "being saved", layoutUpdateLevel: "being saved" };
    }
    const meta = /<meta\b[^>]*\bname="pageLayoutUpdateLevel"[^>]*>/.exec(html);
    const level = meta ? /\bcontent="([^"]*)"/.exec(meta[0]) : null;
    const size =
        /class="[^"]*\bbloom-page\b[^"]*\b(A5Portrait|A5Landscape)\b/.exec(
            html,
        );
    return {
        size: size ? size[1] : "none",
        layoutUpdateLevel: level ? level[1] : "missing",
    };
}
