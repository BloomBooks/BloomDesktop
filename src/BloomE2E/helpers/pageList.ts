// Drive the page list: the strip of page thumbnails down the left of the Edit tab, and the
// Add Page / Duplicate / Delete controls under it, and the dialog that confirms removing a page.
//
// The list lives in its own iframe (id "pageList"), so every locator here starts from that frame.
// Its right-click menu is the one exception: the list portals the menu into the shell document so
// the narrow sidebar cannot clip it, which is why the menu is found on `page` itself.
//
// Page ORDER is asked of Bloom (getPages), not read off the thumbnails: the thumbnails only exist
// once they scroll into view, and reordering is a WinForms-side save that finishes after the
// drag ends, so polling Bloom is the only way to know when the move has really happened.

import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { apiPost } from "./api";
import {
    editablePageFrame,
    getPages,
    getShownPageId,
    waitForEditTabSettled,
    type IBookPage,
} from "./bookMaking";
import {
    pageMenuItem,
    pageThumbnail,
    runPageMenuCommand,
    selectPage,
    type PageMenuCommand,
} from "./pageThumbnails";
import { slowed } from "../fixtures/slowMode";

/** The Edit tab's frame holding the page thumbnails. Throws if the Edit tab is not showing. */
export function pageListFrame(page: Page): Frame {
    const frame = page.frame({ name: "pageList" });
    if (!frame)
        throw new Error(
            "There is no 'pageList' frame, so Bloom is not showing the Edit tab. " +
                `Frames: ${page
                    .frames()
                    .map((f) => f.name() || "(main)")
                    .join(", ")}.`,
        );
    return frame;
}

/** The thumbnail of one page. Every thumbnail carries the page's id, and the cover over it takes the clicks. */
function thumbnail(page: Page, pageId: string) {
    return pageListFrame(page).locator(
        `.gridItem[id="${pageId}"] .invisibleThumbnailCover`,
    );
}

/**
 * Wait until the book has one more page than `before` listed, and return the new page. Every
 * way of duplicating a page ends here, so the test learns which page is the copy.
 */
async function waitForOneNewPage(
    page: Page,
    before: IBookPage[],
    action: string,
): Promise<IBookPage> {
    let added: IBookPage | undefined;
    await expect
        .poll(
            async () => {
                const after = await getPages(page);
                added = after.find((p) => !before.some((b) => b.id === p.id));
                return after.length;
            },
            {
                timeout: slowed(60000),
                message: `Bloom never added a page after ${action}.`,
            },
        )
        .toBe(before.length + 1);
    await waitForEditTabSettled(page);
    return added!;
}

/**
 * Duplicate the page Bloom is showing by clicking the Duplicate button under the page list, and
 * return the new page. The copy lands right after the page it was made from.
 */
export async function duplicatePageWithButton(page: Page): Promise<IBookPage> {
    // Duplicating saves the page being shown, so this must not be asked for while the Edit tab is
    // still loading one. See waitForEditTabSettled.
    await waitForEditTabSettled(page);
    const before = await getPages(page);
    const button = pageListFrame(page).getByTestId("duplicate-page-button");
    await button.waitFor({ state: "visible", timeout: slowed(30000) });
    await expect(
        button,
        "The Duplicate button is disabled, so this page cannot be duplicated.",
    ).toBeEnabled({ timeout: slowed(30000) });
    await button.click();
    return waitForOneNewPage(page, before, "clicking the Duplicate button");
}

/**
 * Duplicate a page by right-clicking its thumbnail and choosing Duplicate Page from the menu,
 * and return the new page.
 */
export async function duplicatePageWithContextMenu(
    page: Page,
    pageId: string,
): Promise<IBookPage> {
    // Duplicating saves the page being shown, so this must not be asked for while the Edit tab is
    // still loading one. See waitForEditTabSettled.
    await waitForEditTabSettled(page);
    const before = await getPages(page);
    await rightClickAndChoose(page, pageId, "Duplicate Page");
    return waitForOneNewPage(
        page,
        before,
        "choosing Duplicate Page from the menu",
    );
}

/**
 * Right-click a page's thumbnail and choose an item from its menu, e.g. "Duplicate Page", and
 * return at once, without waiting for Bloom to carry the command out. For a test of what a person
 * gets by doing something else straight away; duplicatePageWithContextMenu() waits for the copy.
 */
export async function clickPageMenuItem(
    page: Page,
    pageId: string,
    itemName: PageMenuCommand,
): Promise<void> {
    await waitForEditTabSettled(page);
    await rightClickAndChoose(page, pageId, itemName);
}

// Right-click a page's thumbnail and click an item of its menu. The caller has already waited for
// the Edit tab to settle.
async function rightClickAndChoose(
    page: Page,
    pageId: string,
    itemName: PageMenuCommand,
): Promise<void> {
    const target = thumbnail(page, pageId);
    await target.waitFor({ state: "visible", timeout: slowed(30000) });
    await target.click({ button: "right" });
    // The menu is portaled into the shell document, not the page list's own frame.
    const item = pageMenuItem(page, itemName);
    await item.waitFor({ state: "visible", timeout: slowed(30000) });
    await expect(
        item,
        `${itemName} is disabled in the page's right-click menu.`,
    ).toBeEnabled();
    await item.click();
}

/**
 * Move a page by dragging its thumbnail onto another page's slot, the way a person reorders
 * pages, and wait until Bloom lists the moved page in that slot.
 *
 * Both pages must be content pages: Bloom refuses to move front or back matter, with a WinForms
 * message box. A test of that refusal drags with dragPageOntoSlotOf and answers the box with
 * readAndCloseMessageBox (nativeDialogs.ts).
 */
export async function movePageToSlotOf(
    page: Page,
    pageId: string,
    targetPageId: string,
): Promise<void> {
    // Moving a page saves the page being shown, so this must not be asked for while the Edit tab
    // is still loading one. See waitForEditTabSettled.
    await waitForEditTabSettled(page);
    const before = await getPages(page);
    const targetIndex = before.findIndex((p) => p.id === targetPageId);
    if (targetIndex < 0 || !before.some((p) => p.id === pageId))
        throw new Error(
            `Cannot move page ${pageId} to the slot of ${targetPageId}: the book's pages are ` +
                before.map((p) => p.id).join(", "),
        );
    for (const id of [pageId, targetPageId]) {
        const info = before.find((p) => p.id === id)!;
        if (!info.isContentPage)
            throw new Error(
                `Page ${id} (${info.caption}) is front or back matter, which Bloom does not let ` +
                    `a drag move. Move content pages only.`,
            );
    }

    await dragPageOntoSlotOf(page, pageId, targetPageId);

    await expect
        .poll(async () => (await getPages(page))[targetIndex]?.id, {
            timeout: slowed(60000),
            message: `Bloom never listed page ${pageId} in the slot of ${targetPageId}.`,
        })
        .toBe(pageId);
    await waitForEditTabSettled(page);
}

/**
 * The ids of the pages that the page list shows, in the order a person sees them: row by row,
 * left to right. A drag moves thumbnails on screen without moving them in the document, so this,
 * and not the document's order, tells whether the list put the thumbnails back after a drag that
 * Bloom refused.
 */
export async function getPageListOrderOnScreen(page: Page): Promise<string[]> {
    return pageListFrame(page)
        .locator("#pageGridWrapper .gridItem[id]:not(.placeholder)")
        .evaluateAll((elements) =>
            elements
                .map((element) => {
                    const box = element.getBoundingClientRect();
                    return {
                        id: element.id,
                        top: Math.round(box.top),
                        left: Math.round(box.left),
                    };
                })
                .sort((a, b) => a.top - b.top || a.left - b.left)
                .map((item) => item.id),
        );
}

/**
 * Drag a page's thumbnail onto another page's slot, the way a person reorders pages, and return
 * as soon as the mouse button is released, without waiting for Bloom to move the page. Either
 * page may be front or back matter, so a test can make the drags that Bloom refuses; Bloom then
 * shows a WinForms message box, which readAndCloseMessageBox (nativeDialogs.ts) answers.
 * movePageToSlotOf is the drag that is meant to move a page, and waits until it has.
 */
export async function dragPageOntoSlotOf(
    page: Page,
    pageId: string,
    targetPageId: string,
): Promise<void> {
    await dragThumbnail(page, pageId, thumbnail(page, targetPageId));
}

/**
 * Drag a page's thumbnail into the empty place to the right of the last page, the way a person
 * might try to put a page at the very end of the book, and return as soon as the mouse button is
 * released. That place exists only when the last page (normally the outside back cover) is in
 * the list's left column; the helper throws when it is not, so a test sets the number of pages
 * first. Bloom refuses the drop when the last page is back matter, with the WinForms message box
 * that readAndCloseMessageBox (nativeDialogs.ts) answers.
 */
export async function dragPageToPlaceAfterLastPage(
    page: Page,
    pageId: string,
): Promise<void> {
    const pages = await getPages(page);
    if (pages.length < 2)
        throw new Error(
            `The book has ${pages.length} page(s); the empty place after the last page needs at least two.`,
        );
    const last = thumbnail(page, pages[pages.length - 1].id);
    // The page before the last one ends the row above, in the right column, so its middle gives
    // the x of the empty place. Its grid cell is enough for that, drawn or not.
    const beforeLast = pageThumbnail(page, pages[pages.length - 2].id);
    await dragThumbnail(page, pageId, last, async () => {
        const lastBox = (await last.boundingBox())!;
        const rightColumnBox = (await beforeLast.boundingBox())!;
        if (rightColumnBox.x <= lastBox.x)
            throw new Error(
                "The last page is in the right column of the page list, so there is no empty place after it. Give the book one page more or fewer.",
            );
        return {
            x: rightColumnBox.x + rightColumnBox.width / 2,
            y: lastBox.y + lastBox.height / 2,
        };
    });
}

/**
 * Press on a page's thumbnail and release at `endPoint()`, a point that lies over or beside the
 * thumbnail `target` and is, unless given, the middle of `target`. Both thumbnails are first
 * scrolled until their middles are on screen, as a person would scroll, and `endPoint` is worked
 * out after that scrolling.
 */
async function dragThumbnail(
    page: Page,
    pageId: string,
    target: Locator,
    endPoint = async () => {
        const to = (await target.boundingBox())!;
        return { x: to.x + to.width / 2, y: to.y + to.height / 2 };
    },
): Promise<void> {
    const source = thumbnail(page, pageId);
    await source.waitFor({ state: "visible", timeout: slowed(30000) });
    await target.waitFor({ state: "visible", timeout: slowed(30000) });
    // In a small window the page list scrolls, and a thumbnail Playwright calls visible may be
    // only partly on screen. A person scrolls until both pages show, so we do too: the target
    // first, then the source, which scrolls no further than it must. The drag presses and
    // releases at the middle of each thumbnail, so that is what has to be on screen.
    await target.scrollIntoViewIfNeeded();
    await source.scrollIntoViewIfNeeded();
    for (const [name, thumb] of [
        ["dragged page", source],
        ["target page", target],
    ] as const) {
        // Empty when the middle of the thumbnail is on screen; otherwise says what hides it.
        const hiddenBy = await thumb.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const middle = (box.top + box.bottom) / 2;
            const span = `its middle is at ${Math.round(middle)}`;
            for (
                let ancestor = element.parentElement;
                ancestor;
                ancestor = ancestor.parentElement
            ) {
                const overflow = getComputedStyle(ancestor).overflowY;
                if (overflow !== "auto" && overflow !== "scroll") continue;
                const area = ancestor.getBoundingClientRect();
                if (middle < area.top || middle > area.bottom)
                    return `${span}, but its scrolling ancestor <${ancestor.tagName.toLowerCase()} id="${ancestor.id}" class="${ancestor.className}"> shows only ${Math.round(area.top)}-${Math.round(area.bottom)}`;
            }
            if (middle < 0 || middle > window.innerHeight)
                return `${span}, but the page list is only ${window.innerHeight} high`;
            return "";
        });
        if (hiddenBy)
            throw new Error(
                `The ${name} is not on screen in the page list even after scrolling, so it cannot be dragged as a person would (${hiddenBy}). Choose pages that are closer together.`,
            );
    }
    const from = (await source.boundingBox())!;
    const startX = from.x + from.width / 2;
    const startY = from.y + from.height / 2;
    const { x: endX, y: endY } = await endPoint();
    // A real drag: press, travel in steps so the grid sees the movement, release at the end point.
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 5, startY + 5, { steps: 2 });
    await page.mouse.move(endX, endY, { steps: 15 });
    await page.mouse.up();
}

/**
 * Duplicate the page Bloom is showing, `times` times, through the API, and wait for the new pages
 * to appear. This is the SETUP route: it posts what the "Duplicate Page Many Times" dialog posts,
 * so a test can give a book more content pages without driving any UI. duplicatePageWithButton and
 * duplicatePageWithContextMenu are the routes a test drives when duplicating IS the action under
 * test.
 */
export async function duplicateCurrentPage(
    page: Page,
    times = 1,
): Promise<void> {
    // Duplicating saves the page being shown, so this must not be asked for while the Edit tab is
    // still loading one. See waitForEditTabSettled.
    await waitForEditTabSettled(page);
    const before = (await getPages(page)).length;
    // Bloom duplicates only the page the request names, and only if it is still the current page.
    const pageId = await getShownPageId(page);
    if (!pageId)
        throw new Error(
            "duplicateCurrentPage: the Edit tab is not showing a page.",
        );
    await apiPost(
        page,
        "editView/duplicatePageMany",
        JSON.stringify({ numberOfTimes: times, pageId }),
        "application/json",
    );
    await expect
        .poll(async () => (await getPages(page)).length, {
            timeout: slowed(60000),
            message: "Bloom never added the duplicated page(s).",
        })
        .toBe(before + times);
    await waitForEditTabSettled(page);
}

/**
 * Open "Duplicate Page Many Times..." on a page from its menu, the way a person does, and return
 * the dialog. The dialog opens inside the Edit tab (duplicateManyDialog.tsx), in the shell
 * document. Finish with finishDuplicatePageManyTimes or cancelDuplicatePageManyTimes.
 */
export async function openDuplicatePageManyTimes(
    page: Page,
    pageId: string,
): Promise<Locator> {
    await selectPage(page, pageId);
    await runPageMenuCommand(page, pageId, "Duplicate Page Many Times...");
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ state: "visible", timeout: slowed(30000) });
    return dialog;
}

/**
 * In the open Duplicate Page Many Times dialog, ask for `times` copies and press OK. Waits until
 * Bloom lists that many more pages and the dialog has closed.
 */
export async function finishDuplicatePageManyTimes(
    page: Page,
    dialog: Locator,
    times: number,
): Promise<void> {
    const before = (await getPages(page)).length;
    // The number box is the dialog's one text input (SmallNumberPicker).
    await dialog.locator("input").fill(String(times));
    await dialog.getByTestId("dialog-ok").click();
    await expect(dialog).toBeHidden({ timeout: slowed(30000) });
    await expect
        .poll(async () => (await getPages(page)).length, {
            timeout: slowed(60000),
            message: `Bloom never had ${times} more pages after Duplicate Page Many Times.`,
        })
        .toBe(before + times);
    await waitForEditTabSettled(page);
}

/** Close the open Duplicate Page Many Times dialog with Cancel, and wait for it to go away. */
export async function cancelDuplicatePageManyTimes(
    dialog: Locator,
): Promise<void> {
    await dialog.getByTestId("dialog-cancel").click();
    await expect(dialog).toBeHidden({ timeout: slowed(30000) });
}

/** The dialog Bloom shows to confirm removing a page, in the shell document. */
function removePageDialog(page: Page) {
    return page.getByRole("dialog").filter({ hasText: "Really Remove Page?" });
}

/**
 * Click the Remove button under the page list, which asks to remove the page being edited, and
 * wait for the dialog that asks the user to confirm. Nothing is removed until the dialog's Remove
 * button is clicked.
 */
export async function openRemovePageDialog(page: Page): Promise<void> {
    const button = pageListFrame(page).getByTestId("remove-page-button");
    await button.waitFor({ state: "visible", timeout: slowed(30000) });
    await expect(
        button,
        "The Remove button is disabled, so this page cannot be removed.",
    ).toBeEnabled({ timeout: slowed(30000) });
    await button.click();
    await expect(
        removePageDialog(page),
        "Clicking the Remove button never brought up the dialog asking to confirm.",
    ).toBeVisible({ timeout: slowed(30000) });
}

/** Click Cancel in the dialog that confirms removing a page, and wait for the dialog to close. */
export async function cancelRemovePageDialog(page: Page): Promise<void> {
    const dialog = removePageDialog(page);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(
        dialog,
        "The dialog asking to confirm removing a page did not close after Cancel.",
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/**
 * Click Remove in the dialog that confirms removing a page, and wait until the dialog has closed
 * and the book has one page fewer.
 */
export async function confirmRemovePageDialog(page: Page): Promise<void> {
    const before = (await getPages(page)).length;
    const dialog = removePageDialog(page);
    await dialog.getByRole("button", { name: "Remove" }).click();
    await expect(
        dialog,
        "The dialog asking to confirm removing a page did not close after Remove.",
    ).toHaveCount(0, { timeout: slowed(30000) });
    await expect
        .poll(async () => (await getPages(page)).length, {
            timeout: slowed(60000),
            message: "Bloom never removed the page.",
        })
        .toBe(before - 1);
    await waitForEditTabSettled(page);
}

/** Press Escape in the dialog that confirms removing a page, and wait for the dialog to close. */
export async function escapeRemovePageDialog(page: Page): Promise<void> {
    const dialog = removePageDialog(page);
    await dialog.press("Escape");
    await expect(
        dialog,
        "The dialog asking to confirm removing a page did not close after Escape.",
    ).toHaveCount(0, { timeout: slowed(30000) });
}

/**
 * Click a page's thumbnail in the page list and return at once, without waiting for Bloom to show
 * that page. This is for a test of what a user gets by clicking pages faster than Bloom shows
 * them; selectPage() in pageThumbnails.ts is the route for everything else.
 */
export async function clickPageThumbnail(
    page: Page,
    pageId: string,
): Promise<void> {
    const target = thumbnail(page, pageId);
    await target.scrollIntoViewIfNeeded();
    await target.click();
}

/**
 * Deliver a click on a page's thumbnail the way Bloom gets it when the user clicks the thumbnail
 * and then, at once, another workspace tab, and Bloom handles the tab change first (BL-17089). Both
 * requests wait for the same lock in Bloom, which does not take them in order, so a person can
 * produce this order but cannot choose it; a test can only get it by sending the page list's own
 * request, pageList/pageClicked, after it has left the Edit tab. Call it with the Edit tab hidden.
 *
 * Returns whether Bloom started opening the page, which is what the page list itself is told.
 */
export async function deliverLatePageThumbnailClick(
    page: Page,
    pageId: string,
): Promise<boolean> {
    return sendPageThumbnailClick(page, pageId, "late click");
}

/**
 * Send Bloom the request that a click on a page's thumbnail sends, pageList/pageClicked, without
 * going through the page list. Use it only for a timing the page list cannot be made to produce,
 * such as two clicks reaching Bloom before the first page has loaded (BL-17258): a real click goes
 * through the browser's own event handling and cannot be timed against a page load in Bloom.
 *
 * order numbers the click as the page list does (a session and the click's place in it; see
 * numberPageClick), so that a test can deliver clicks out of the order they were made in; without
 * it, Bloom takes the click as current.
 *
 * Returns whether Bloom is on its way to the page, which is what the page list itself is told.
 */
export async function sendPageThumbnailClick(
    page: Page,
    pageId: string,
    detail: string,
    order?: { session: string; number: number },
): Promise<boolean> {
    const response = await apiPost(
        page,
        "pageList/pageClicked",
        JSON.stringify({
            pageId,
            detail,
            clickSession: order?.session,
            clickNumber: order?.number,
        }),
        "application/json",
    );
    const reply = JSON.parse(response.body) as unknown;
    if (typeof reply !== "boolean")
        throw new Error(
            `pageList/pageClicked should answer true or false, but answered: ${response.body}`,
        );
    return reply;
}

/** The red X Bloom draws across a page while it asks to confirm removing it. */
export interface IRemovalMark {
    left: number;
    top: number;
    width: number;
    height: number;
    // Each line of the X as [x1, y1, x2, y2], relative to the mark's top left.
    lines: number[][];
    lineColors: string[];
    lineWidths: number[];
}

/**
 * The red X across the page Bloom is asking to confirm removing, in the page frame's viewport, or
 * undefined when there is none. There is never more than one.
 */
export async function getRemovalMark(
    page: Page,
): Promise<IRemovalMark | undefined> {
    const marks = await editablePageFrame(page).evaluate(() =>
        Array.from(
            document.querySelectorAll("svg.bloom-page-removal-mark"),
        ).map((svg) => {
            const r = svg.getBoundingClientRect();
            const lines = Array.from(svg.querySelectorAll("line"));
            return {
                left: r.left,
                top: r.top,
                width: r.width,
                height: r.height,
                lines: lines.map((line) =>
                    ["x1", "y1", "x2", "y2"].map((name) =>
                        Number(line.getAttribute(name)),
                    ),
                ),
                lineColors: lines.map((line) => line.getAttribute("stroke")!),
                lineWidths: lines.map((line) =>
                    Number(line.getAttribute("stroke-width")),
                ),
            };
        }),
    );
    if (marks.length > 1)
        throw new Error(
            `The page frame shows ${marks.length} red X's; Bloom should draw one at most.`,
        );
    return marks[0];
}

/** Where the page list is scrolled to, and which thumbnails it shows. */
export interface IPageListScroll {
    /** How far down the list is scrolled, in CSS pixels. */
    scrollTop: number;
    /** The furthest down it can scroll; 0 when every thumbnail fits and there is no scroll bar. */
    maxScrollTop: number;
    /** The pages whose thumbnails show from top to bottom in the list's visible area, in order. */
    pageIdsFullyShown: string[];
}

/**
 * Where the page list is scrolled to, and which pages' thumbnails show whole in it.
 *
 * The thumbnails scroll inside `#pageGridWrapper` (pageThumbnailList.less), not the frame's own
 * document.
 */
export async function getPageListScroll(page: Page): Promise<IPageListScroll> {
    return pageListFrame(page).evaluate(() => {
        const wrapper = document.getElementById("pageGridWrapper");
        if (!wrapper) throw new Error("The page list has no #pageGridWrapper.");
        const area = wrapper.getBoundingClientRect();
        const top = area.top + wrapper.clientTop;
        const bottom = top + wrapper.clientHeight;
        const pageIdsFullyShown = Array.from(
            wrapper.querySelectorAll(".gridItem:not(.placeholder)"),
        )
            .filter((item) => {
                const box = item.getBoundingClientRect();
                return box.height > 0 && box.top >= top && box.bottom <= bottom;
            })
            .map((item) => item.id);
        return {
            scrollTop: wrapper.scrollTop,
            maxScrollTop: wrapper.scrollHeight - wrapper.clientHeight,
            pageIdsFullyShown,
        };
    });
}

/** Wait until the page list has stopped scrolling, and say where it came to rest. */
async function waitForPageListToStopScrolling(
    page: Page,
): Promise<IPageListScroll> {
    let previous = -1;
    let latest: IPageListScroll | undefined;
    await expect
        .poll(
            async () => {
                latest = await getPageListScroll(page);
                const still = latest.scrollTop === previous;
                previous = latest.scrollTop;
                return still;
            },
            {
                timeout: slowed(10000),
                intervals: [100],
                message: "The page list never stopped scrolling.",
            },
        )
        .toBe(true);
    return latest!;
}

/**
 * Drag the page list's scroll bar with the mouse, the way a person moves through a long book's
 * thumbnails: press on the bar's thumb, move it until its top is `fraction` of the way down the
 * track (0 the top, 1 the bottom), and let go. Returns where the list came to rest.
 *
 * The thumb's place is worked out from the list's scroll position, as the browser draws it: the
 * track runs between the bar's two arrow buttons, each as tall as the bar is wide, and the thumb's
 * length is the visible share of the list. Fails when the list has no scroll bar, or when the drag
 * did not move the list although it had room to go.
 */
export async function dragPageListScrollBar(
    page: Page,
    fraction: number,
): Promise<IPageListScroll> {
    await waitForPageListToStopScrolling(page);
    const wrapper = pageListFrame(page).locator("#pageGridWrapper");
    const box = await wrapper.boundingBox();
    if (!box) throw new Error("The page list is not on screen.");
    const bar = await wrapper.evaluate((element: HTMLElement) => ({
        width:
            element.offsetWidth - element.clientWidth - element.clientLeft * 2,
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
        borderTop: element.clientTop,
    }));
    const maxScrollTop = bar.scrollHeight - bar.clientHeight;
    if (bar.width <= 0 || maxScrollTop <= 0)
        throw new Error(
            `The page list has no scroll bar to drag: it is ${bar.clientHeight} high and its thumbnails need ${bar.scrollHeight}.`,
        );
    const trackTop = box.y + bar.borderTop + bar.width;
    const trackLength = bar.clientHeight - 2 * bar.width;
    const thumbLength = Math.max(
        bar.width,
        (trackLength * bar.clientHeight) / bar.scrollHeight,
    );
    const travel = trackLength - thumbLength;
    const x = box.x + box.width - bar.width / 2;
    const startY =
        trackTop + (travel * bar.scrollTop) / maxScrollTop + thumbLength / 2;
    const endY =
        trackTop +
        travel * Math.min(1, Math.max(0, fraction)) +
        thumbLength / 2;
    await page.mouse.move(x, startY);
    await page.mouse.down();
    await page.mouse.move(x, endY, { steps: 10 });
    await page.mouse.up();
    const after = await waitForPageListToStopScrolling(page);
    const wanted = Math.round(maxScrollTop * fraction);
    if (
        after.scrollTop === bar.scrollTop &&
        Math.abs(wanted - bar.scrollTop) > 1
    )
        throw new Error(
            `Dragging the page list's scroll bar from ${Math.round(startY)} to ${Math.round(endY)} ` +
                `did not scroll the list; it stayed at ${after.scrollTop} of ${maxScrollTop}.`,
        );
    return after;
}

/**
 * Start recording every position the page list scrolls to. The returned function stops recording
 * and returns the positions in the order the list reached them, an empty list when it never
 * moved. For a test that something does not scroll the list, even for a moment.
 */
export async function recordPageListScrolling(
    page: Page,
): Promise<() => Promise<number[]>> {
    const frame = pageListFrame(page);
    await frame.evaluate(() => {
        const wrapper = document.getElementById("pageGridWrapper")!;
        const record = window as unknown as {
            e2eScrollPositions?: number[];
            e2eScrollListener?: () => void;
        };
        record.e2eScrollPositions = [];
        record.e2eScrollListener = () =>
            record.e2eScrollPositions!.push(wrapper.scrollTop);
        wrapper.addEventListener("scroll", record.e2eScrollListener);
    });
    return async () => {
        if (frame.isDetached())
            throw new Error(
                "Bloom reloaded the page list while its scrolling was being recorded.",
            );
        return frame.evaluate(() => {
            const record = window as unknown as {
                e2eScrollPositions?: number[];
                e2eScrollListener?: () => void;
            };
            const wrapper = document.getElementById("pageGridWrapper");
            if (!record.e2eScrollListener || !wrapper)
                throw new Error(
                    "Bloom reloaded the page list while its scrolling was being recorded.",
                );
            wrapper.removeEventListener("scroll", record.e2eScrollListener);
            const positions = record.e2eScrollPositions ?? [];
            delete record.e2eScrollPositions;
            delete record.e2eScrollListener;
            return positions;
        });
    };
}
