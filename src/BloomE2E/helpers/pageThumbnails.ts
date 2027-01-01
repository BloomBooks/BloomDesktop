// Drive the Edit tab's page thumbnail list: select a page, open its menu, and run a command.
//
// Three facts about this pane shape everything here, and each one has cost someone time:
//
//  1. The list lives in the Edit tab's `#pageList` iframe, but React renders it into
//     `#pageGridWrapper`, replacing the `#pageGrid` div the pug file declares. So the
//     thumbnails are under `#pageGridWrapper`, not `#pageGrid`.
//  2. The menu itself is rendered with a portal into the PARENT document, so that it can
//     extend past the narrow iframe. A test therefore clicks in the iframe to open it and
//     then queries the shell page for the items.
//  3. Opening the menu on a thumbnail that is not already selected does nothing at all
//     (pageThumbnailList.tsx bails out). Selection is a round trip through C# and back over
//     a websocket, so a test has to wait for the selection to arrive before it opens the menu.
//
// The menu items are matched by their test ids, `page-menu-<command id>`, so a test finds them
// whatever language Bloom's interface is in (see pageMenuItem).

import {
    expect,
    type FrameLocator,
    type Locator,
    type Page,
} from "@playwright/test";
import { apiGet } from "./api";
import type { IRect } from "./geometry";
import {
    waitForBloomEditing,
    waitForBloomToHavePageAsItIs,
    waitForEditTabSettled,
} from "./bookMaking";
import { slowed } from "../fixtures/slowMode";

/** A command in a page thumbnail's context menu, named as the menu shows it in English. */
export type PageMenuCommand =
    | "Copy Page"
    | "Paste Page"
    | "Copy Game"
    | "Paste Game"
    | "Duplicate Page"
    | "Duplicate Page Many Times..."
    | "Choose Different Layout"
    | "Remove Page";

// Bloom's own name for each command, which is what the enabled/clicked APIs speak. Each menu item
// also carries it in its test id, as `page-menu-<command id>`.
const COMMAND_ID: Record<PageMenuCommand, string> = {
    "Copy Page": "copyPage",
    "Paste Page": "pastePage",
    "Copy Game": "copyGame",
    "Paste Game": "pasteGame",
    "Duplicate Page": "duplicatePage",
    "Duplicate Page Many Times...": "duplicatePageManyTimes",
    "Choose Different Layout": "chooseDifferentLayout",
    "Remove Page": "removePage",
};

/** The page-thumbnail pane's iframe inside the Edit tab. */
export function pageListFrame(page: Page): FrameLocator {
    return page.frameLocator("#pageList");
}

/** The page list's thumbnail of the page with `pageId`. */
export function pageThumbnail(page: Page, pageId: string): Locator {
    // An attribute selector, not `#id`: Bloom's page ids are GUIDs that may start with a
    // digit, which a bare id selector cannot express.
    return pageListFrame(page).locator(
        `#pageGridWrapper .gridItem[id="${pageId}"]`,
    );
}

/** Every real page thumbnail, in the order the pane shows them. */
function thumbnails(page: Page): Locator {
    return pageListFrame(page).locator(
        "#pageGridWrapper .gridItem:not(.placeholder)",
    );
}

/**
 * Wait until the thumbnail pane has finished loading and report the page ids it shows, in
 * order. A thumbnail's element id is the page's own id, which is what the saved book HTML
 * uses too, so this is how a test ties a thumbnail to a page in the file.
 */
export async function getPageIds(
    page: Page,
    timeoutMs = slowed(60000),
): Promise<string[]> {
    await thumbnails(page).first().waitFor({ timeout: timeoutMs });
    return thumbnails(page).evaluateAll((elements) =>
        elements.map((element) => element.id),
    );
}

/**
 * Wait until the thumbnail pane shows exactly `count` pages.
 *
 * Bloom reloads the pane when the book's pages change (after Paste Page, for instance), and a
 * reload that lands while getPageIds is reading throws "Execution context was destroyed". That
 * is not an answer yet, so it counts as "not there yet" and the poll asks again once the new
 * pane is up. It has to be caught here: expect.poll retries a failed assertion, but a callback
 * that throws fails the test at once.
 */
export async function waitForPageCount(
    page: Page,
    count: number,
    timeoutMs = slowed(60000),
): Promise<void> {
    await expect
        .poll(
            async () =>
                (
                    await readUnlessDocumentReplaced(() =>
                        getPageIds(page, timeoutMs),
                    )
                )?.length,
            {
                timeout: timeoutMs,
                message: `The page thumbnail list never showed ${count} pages.`,
            },
        )
        .toBe(count);
}

/**
 * Run `read`, and return undefined instead if a frame's document is replaced while it reads, as
 * happens when Bloom reloads the thumbnail pane or the page being edited. For a poll's callback:
 * such a read is not an answer yet, and expect.poll fails at once on a callback that throws, so
 * the error has to be caught there. Any other error is thrown.
 */
export async function readUnlessDocumentReplaced<T>(
    read: () => Promise<T>,
): Promise<T | undefined> {
    try {
        return await read();
    } catch (error) {
        if (
            error instanceof Error &&
            /Execution context was destroyed|Frame was detached/.test(
                error.message,
            )
        )
            return undefined;
        throw error;
    }
}

/**
 * Click a page's thumbnail and wait for Bloom to report it selected. The click target is the
 * transparent cover over the thumbnail, which is what a person hits; the thumbnail's own
 * content ignores clicks.
 *
 * It first waits until Bloom has the page being left as it is now (waitForBloomToHavePageAsItIs),
 * and for the Edit tab to settle: Bloom refuses a page change asked for while it is still loading a
 * page, and a test can get here just after opening a book or the Edit tab, or just after Bloom
 * reloaded the page, all faster than a person.
 */
export async function selectPage(
    page: Page,
    pageId: string,
    timeoutMs = slowed(60000),
): Promise<void> {
    await waitForBloomToHavePageAsItIs(page);
    await waitForEditTabSettled(page);
    const thumbnail = pageThumbnail(page, pageId);
    await thumbnail.waitFor({ timeout: timeoutMs });
    // The page list draws a thumbnail, and the cover that takes its clicks, only once it has
    // been scrolled into view; until then it holds an empty lazyload placeholder.
    await thumbnail.scrollIntoViewIfNeeded({ timeout: timeoutMs });
    await thumbnail
        .locator(".invisibleThumbnailCover")
        .click({ timeout: timeoutMs });
    // Selection goes to C# and comes back over a websocket, so it is not done when the click is.
    await expect(thumbnail).toHaveClass(/gridSelected/, { timeout: timeoutMs });
    await waitForEditablePage(page, pageId, timeoutMs);
}

/**
 * Wait until the page list marks `pageId`'s thumbnail as the selected one, and no other. For a
 * test that clicked thumbnails without selectPage(), which waits for this itself.
 */
export async function waitForThumbnailSelected(
    page: Page,
    pageId: string,
    timeoutMs = slowed(60000),
): Promise<void> {
    const selected = pageListFrame(page).locator(
        "#pageGridWrapper .gridItem.gridSelected",
    );
    await expect(
        selected,
        `The page list never showed only page ${pageId} as selected.`,
    ).toHaveCount(1, { timeout: timeoutMs });
    await expect(selected).toHaveAttribute("id", pageId, {
        timeout: timeoutMs,
    });
}

/**
 * Wait until the Edit tab is actually showing `pageId` and has finished loading it.
 *
 * This matters more than it looks. While the page is still loading, Bloom's editing model is in
 * its Navigating state, and several commands — Copy Page among them — quietly do nothing at all
 * in that state rather than failing. A test that clicks Copy Page too early gets no error and an
 * empty clipboard.
 *
 * So this waits on two things: the page's own document, and Bloom's editing state, which it reads
 * through the e2e/isEditingPage hook. The document reaches its final state first.
 */
export async function waitForEditablePage(
    page: Page,
    pageId: string,
    timeoutMs = slowed(60000),
): Promise<void> {
    await page
        .frameLocator("#page")
        .locator(`.bloom-page[id="${pageId}"]`)
        .waitFor({ state: "attached", timeout: timeoutMs });
    // The page's own script tells Bloom it is ready to edit once its DOM has loaded, so wait for
    // the document to be fully loaded rather than merely parsed.
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const frame = document.querySelector(
                        "#page",
                    ) as HTMLIFrameElement | null;
                    return frame?.contentDocument?.readyState ?? "none";
                }),
            {
                timeout: timeoutMs,
                message: `The Edit tab never finished loading page ${pageId}.`,
            },
        )
        .toBe("complete");
    // The document can be complete a moment before Bloom is, so ask Bloom itself: until its
    // editing model leaves Navigating, it silently ignores a command that starts by saving the
    // page, and Copy Page is one of those.
    await waitForBloomEditing(
        page,
        timeoutMs,
        `Bloom never finished loading page ${pageId} in the Edit tab (its editing state never became Editing).`,
    );
}

// Property name put on the editable page's document so a later poll can tell whether it is still
// the same document or a reload has replaced it. Bloom reloads a page to the SAME url (the
// in-memory file is named after the page id), so the url cannot answer that question.
const RELOAD_MARKER = "__bloomE2eEditablePageMarker";

/**
 * Mark the document now showing in the Edit tab, so waitForEditablePageReload can tell when
 * Bloom has replaced it. Call this before a command that reloads the page.
 */
export async function markEditablePage(page: Page): Promise<void> {
    await page.evaluate((marker) => {
        const document_ = (
            document.querySelector("#page") as HTMLIFrameElement | null
        )?.contentDocument;
        if (!document_)
            throw new Error(
                "The Edit tab is not showing a page, so there is nothing to mark.",
            );
        (document_ as unknown as Record<string, boolean>)[marker] = true;
    }, RELOAD_MARKER);
}

/**
 * Whether the document showing in the Edit tab is still the one that markEditablePage() marked,
 * that is, Bloom has not reloaded the page since.
 */
export async function isEditablePageStillMarked(page: Page): Promise<boolean> {
    return page.evaluate((marker) => {
        const document_ = (
            document.querySelector("#page") as HTMLIFrameElement | null
        )?.contentDocument;
        return !!(
            document_ as unknown as Record<string, boolean> | undefined
        )?.[marker];
    }, RELOAD_MARKER);
}

/**
 * Wait out the page reload that follows a command which makes Bloom rebuild the page, and for
 * the reloaded page to finish loading. An ordinary save does not reload the page, but a change
 * Bloom has to show by rebuilding it does: changing the book's content languages, for one.
 *
 * Call markEditablePage() before the command.
 */
export async function waitForEditablePageReload(
    page: Page,
    pageId: string,
    timeoutMs = slowed(60000),
): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(
                    (options) => {
                        const document_ = (
                            document.querySelector(
                                "#page",
                            ) as HTMLIFrameElement | null
                        )?.contentDocument;
                        if (!document_) return "no document";
                        if (
                            (document_ as unknown as Record<string, boolean>)[
                                options.marker
                            ]
                        )
                            return "not reloaded yet";
                        if (
                            !document_.querySelector(
                                `.bloom-page[id="${options.pageId}"]`,
                            )
                        )
                            return "showing some other page";
                        return document_.readyState;
                    },
                    { marker: RELOAD_MARKER, pageId },
                ),
            {
                timeout: timeoutMs,
                message: `The Edit tab never reloaded page ${pageId}.`,
            },
        )
        .toBe("complete");
}

/**
 * Wait until Bloom would enable `command` for `pageId`. This is the same question the menu asks
 * as it opens, and it has to be settled first, because the commands run asynchronously: Copy
 * Page returns long before the page is on Bloom's clipboard, so a menu opened straight after it
 * shows Paste Page still greyed out.
 */
export async function waitForPageMenuCommandEnabled(
    page: Page,
    pageId: string,
    command: PageMenuCommand,
    timeoutMs = slowed(30000),
): Promise<void> {
    await expect
        .poll(
            async () =>
                (
                    await apiGet(
                        page,
                        `pageList/contextMenuItemEnabled?commandId=${COMMAND_ID[command]}` +
                            `&pageId=${encodeURIComponent(pageId)}`,
                    )
                ).body,
            {
                timeout: timeoutMs,
                message: `Bloom never enabled the page menu's "${command}" command.`,
            },
        )
        .toBe("true");
}

/** Open the selected page's context menu with the chevron button the pane shows on it. */
export async function openPageMenu(
    page: Page,
    timeoutMs = slowed(30000),
): Promise<void> {
    await pageListFrame(page)
        .locator("#menuIconHolder")
        .click({ timeout: timeoutMs });
}

/**
 * Open a page's context menu with the chevron button the pane shows on it, and run one command.
 * The page must already be selected (see selectPage): the menu refuses to open on any other one.
 *
 * This is the real user gesture for Copy Page and Paste Page, which is why the copy-page test
 * goes through here rather than posting pageList/contextMenuItemClicked.
 */
export async function runPageMenuCommand(
    page: Page,
    pageId: string,
    command: PageMenuCommand,
    timeoutMs = slowed(30000),
): Promise<void> {
    await waitForPageMenuCommandEnabled(page, pageId, command, timeoutMs);
    await openPageMenu(page, timeoutMs);
    const item = pageMenuItem(page, command);
    await item.waitFor({ timeout: timeoutMs });
    await expect(
        item,
        `The page menu's "${command}" command is disabled.`,
    ).toBeEnabled({ timeout: timeoutMs });
    await item.click();
    await expect(page.getByRole("menu")).toHaveCount(0, { timeout: timeoutMs });
}

/**
 * The menu item for a command, in the shell page (the menu is portaled out of the iframe).
 * Exported so a test can assert on a command's enabled state without running it.
 *
 * It matches the item's test id, which holds the command id, so it finds the item whatever
 * language Bloom's interface is in.
 */
export function pageMenuItem(page: Page, command: PageMenuCommand): Locator {
    return page.getByTestId(`page-menu-${COMMAND_ID[command]}`);
}

/** How one thumbnail in the page list draws its page, in CSS pixels of the pane's document. */
export interface IThumbnailDrawing {
    /** The page's id, which is the thumbnail's element id. */
    pageId: string;
    /** The layout classes (e.g. "A5Landscape") on the thumbnail's frame, which sizes it. */
    frameLayouts: string[];
    /** The layout classes on the page drawn inside it. */
    pageLayouts: string[];
    /** The part of the frame that shows the page: its box inside the border. */
    shownArea: IRect;
    /**
     * The part of the frame that the page is drawn in: the shown area less the frame's padding,
     * which the page never covers.
     */
    pageArea: IRect;
    /** Where the page is drawn, scaled down, and so how much of it the frame could show. */
    drawnPage: IRect;
    /** The page's own size before the thumbnail scales it, in CSS pixels. */
    unscaledWidth: number;
    unscaledHeight: number;
    /** The page's text, as the thumbnail holds it. */
    text: string;
}

const kLayoutClass = /^[A-Za-z0-9]+(Portrait|Landscape|Square)$/;

/**
 * Read how every page thumbnail draws its page, once each one has been filled with its page's
 * content (a thumbnail starts as an empty page of the book's size, and asks Bloom for the page
 * itself afterwards; the real page carries the page's id). Returns undefined while any thumbnail
 * is still empty, or while Bloom is reloading the pane, so that a poll can ask again.
 */
export async function readThumbnailDrawings(
    page: Page,
): Promise<IThumbnailDrawing[] | undefined> {
    return readUnlessDocumentReplaced(async () => {
        const drawings = await thumbnails(page).evaluateAll(
            (elements, layoutPattern) => {
                const layoutClass = new RegExp(layoutPattern);
                const layoutClasses = (element: Element) =>
                    [...element.classList].filter((c) => layoutClass.test(c));
                return elements.map((item) => {
                    const frame = item.querySelector(".pageContainer");
                    const drawn = frame?.querySelector(".bloom-page[id]");
                    if (!frame || !(drawn instanceof HTMLElement)) return null;
                    // The frame's overflow: hidden clips the page at its padding box, so that is
                    // the part of the frame that shows.
                    const frameBox = frame.getBoundingClientRect();
                    const drawnBox = drawn.getBoundingClientRect();
                    const style = getComputedStyle(frame);
                    const padding = {
                        left: parseFloat(style.paddingLeft),
                        top: parseFloat(style.paddingTop),
                        right: parseFloat(style.paddingRight),
                        bottom: parseFloat(style.paddingBottom),
                    };
                    return {
                        pageId: item.id,
                        frameLayouts: layoutClasses(frame),
                        pageLayouts: layoutClasses(drawn),
                        shownArea: {
                            x: frameBox.left + frame.clientLeft,
                            y: frameBox.top + frame.clientTop,
                            width: frame.clientWidth,
                            height: frame.clientHeight,
                        },
                        pageArea: {
                            x: frameBox.left + frame.clientLeft + padding.left,
                            y: frameBox.top + frame.clientTop + padding.top,
                            width:
                                frame.clientWidth -
                                padding.left -
                                padding.right,
                            height:
                                frame.clientHeight -
                                padding.top -
                                padding.bottom,
                        },
                        drawnPage: {
                            x: drawnBox.left,
                            y: drawnBox.top,
                            width: drawnBox.width,
                            height: drawnBox.height,
                        },
                        unscaledWidth: drawn.offsetWidth,
                        unscaledHeight: drawn.offsetHeight,
                        text: drawn.textContent ?? "",
                    };
                });
            },
            kLayoutClass.source,
        );
        if (drawings.length === 0 || drawings.some((d) => d === null))
            return undefined;
        return drawings as IThumbnailDrawing[];
    });
}
