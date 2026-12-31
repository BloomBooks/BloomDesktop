// The page layout update (BookProcessor.UpdatePageLayoutIfNeededThen in Bloom): Bloom brings every
// page of a book up to its current page layout, behind an "Update Book" progress box in the Edit
// tab, and then shows the page it was on again. The Edit tab runs it straight after the save that
// records a page layout change (a new page size or theme), before showing the page again; for a
// book that was already behind when first shown, only the All Pages view runs it, once a page has
// been shown (Bloom's PageLayoutUpdateTrigger decides).
//
// The saved book records how far it is up to date in a meta element, pageLayoutUpdateLevel, which
// is missing in a book from an older Bloom. Removing it makes a book look like one of those, which
// is what decides whether Bloom runs the update (BookProcessor.NeedsPageLayoutUpdate).

import * as fs from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { apiGet, getUiString } from "./api";
import { bookHtmlPath, readMetaInHtml } from "./bookHtml";
import { holdNextRequest, type IHeldRequest } from "./heldRequest";
import { slowed } from "../fixtures/slowMode";

// The title of the progress box: BookProcessor.MakeUpdateBookProgressProps.
const kUpdateBookTitle = "Update Book";

// How long the update may take: it loads every page of the book off-screen.
export const kPageLayoutUpdateTimeout = slowed(120_000);

/**
 * The page layout update level the saved book records, "missing" when it records none, or "being
 * saved" in the moment when Bloom has moved the old file aside and not yet put the new one in its
 * place (poll around this).
 */
export function readPageLayoutUpdateLevel(bookFolder: string): string {
    let html: string;
    try {
        html = fs.readFileSync(bookHtmlPath(bookFolder), "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return "being saved";
    }
    return readMetaInHtml(html, "pageLayoutUpdateLevel") ?? "missing";
}

/**
 * Wait until the saved book records that the page layout update has run (a level above 0), for
 * instance after a Publish destination ran it.
 */
export async function waitForPageLayoutUpdateRecorded(
    bookFolder: string,
): Promise<void> {
    await expect
        .poll(() => Number(readPageLayoutUpdateLevel(bookFolder)) > 0, {
            timeout: kPageLayoutUpdateTimeout,
            message:
                "The saved book never recorded that the page layout update had run.",
        })
        .toBe(true);
}

/**
 * Make the saved book look as if an older Bloom had made it, as far as the page layout update goes:
 * remove its pageLayoutUpdateLevel. Only while Bloom is stopped (see bloomApp.restart), since a
 * running Bloom would write the book over this.
 */
export function makeBookLookOlder(bookFolder: string): void {
    const path = bookHtmlPath(bookFolder);
    const html = fs.readFileSync(path, "utf8");
    const changed = html.replace(
        /\s*<meta\b[^>]*\bname="pageLayoutUpdateLevel"[^>]*>/,
        "",
    );
    if (changed === html)
        throw new Error(
            `The book in ${bookFolder} records no pageLayoutUpdateLevel to remove.`,
        );
    fs.writeFileSync(path, changed, "utf8");
}

/**
 * Make the page layout update fail on one page of the saved book. Only while Bloom is stopped (see
 * bloomApp.restart), since a running Bloom would write the book over this.
 *
 * The update loads each page in an off-screen browser and waits for the page to set
 * window.__bloomEditablePageReady (BookProcessor.ProcessOnePage), giving up after a minute
 * (kReadyTimeoutMs). A script in the page that makes that flag ignore every assignment keeps it
 * false, so the update fails on that page. The live Edit tab never reads the flag, but saving the
 * page from the Edit tab may drop the script, so keep the page out of the Edit tab afterwards.
 * Pick a content page: Bloom makes the front and back matter afresh when it opens a book.
 */
export function makePageLayoutUpdateFailOnPage(
    bookFolder: string,
    pageId: string,
): void {
    const path = bookHtmlPath(bookFolder);
    const html = fs.readFileSync(path, "utf8");
    const pageDiv = Array.from(html.matchAll(/<div\b[^>]*>/g)).find(
        (m) =>
            /\bclass="[^"]*\bbloom-page\b/.test(m[0]) &&
            m[0].includes(`id="${pageId}"`),
    );
    if (!pageDiv || pageDiv.index === undefined)
        throw new Error(
            `test setup: the book in ${bookFolder} has no page ${pageId} to make fail.`,
        );
    const script =
        "<script>Object.defineProperty(window, '__bloomEditablePageReady', " +
        "{ get: function () { return false; }, set: function () {} });</script>";
    const at = pageDiv.index + pageDiv[0].length;
    fs.writeFileSync(path, html.slice(0, at) + script + html.slice(at), "utf8");
}

/**
 * Whether the page layout update is running on the book in the Edit tab, or is due to start
 * (EditingModel.IsPageLayoutUpdateUnderwayOrDue in Bloom).
 */
export async function isPageLayoutUpdateUnderwayOrDue(
    page: Page,
): Promise<boolean> {
    return (
        (await apiGet(page, "e2e/isPageLayoutUpdateUnderwayOrDue")).body ===
        "true"
    );
}

/**
 * From now on, count each time the Update Book progress box appears in the Edit tab, however
 * briefly. Read the count with getUpdateBookProgressCount(). The shell page is the same for the
 * whole of a Bloom session, so the count lasts until Bloom restarts.
 *
 * A box that is fading out when counting starts belongs to an update that has already finished,
 * so this waits for it to go before counting, rather than count it as a new one.
 */
export async function startCountingUpdateBookProgress(
    page: Page,
): Promise<void> {
    await expect
        .poll(() => getUpdateBookProgressState(page), {
            timeout: slowed(30000),
            message: "The Update Book progress box never finished fading out.",
        })
        .not.toBe("closing");
    await page.evaluate((title) => {
        const w = window as unknown as Record<string, unknown>;
        (
            w.__bloomE2eUpdateBookObserver as MutationObserver | undefined
        )?.disconnect();
        // A box counts as showing here until it leaves the page, fade-out included, so that
        // each box is counted once.
        let showing = false;
        w.__bloomE2eUpdateBookCount = 0;
        const check = () => {
            const now = Array.from(
                document.querySelectorAll('[role="dialog"]'),
            ).some((d) => d.textContent?.includes(title));
            if (now && !showing)
                w.__bloomE2eUpdateBookCount =
                    (w.__bloomE2eUpdateBookCount as number) + 1;
            showing = now;
        };
        const observer = new MutationObserver(check);
        observer.observe(document.body, { childList: true, subtree: true });
        w.__bloomE2eUpdateBookObserver = observer;
        check();
    }, kUpdateBookTitle);
}

/** How many times the Update Book progress box has appeared since startCountingUpdateBookProgress(). */
export async function getUpdateBookProgressCount(page: Page): Promise<number> {
    return page.evaluate(
        () =>
            ((window as unknown as Record<string, unknown>)
                .__bloomE2eUpdateBookCount as number | undefined) ?? 0,
    );
}

/**
 * Where the Update Book progress box stands in the Edit tab now: "open", "closing" while MUI fades
 * it out after it was told to close, or "gone" from the page. A closing box still covers the page
 * and catches clicks. MUI's Fade puts an inline opacity of 0 on the dialog's container while the
 * box fades out (and for the one frame before it starts to fade in), and 1 otherwise.
 */
async function getUpdateBookProgressState(
    page: Page,
): Promise<"open" | "closing" | "gone"> {
    return page.evaluate((title) => {
        const boxes = Array.from(
            document.querySelectorAll('[role="dialog"]'),
        ).filter((d) => d.textContent?.includes(title));
        if (boxes.length === 0) return "gone";
        return boxes.some(
            (d) =>
                d.closest<HTMLElement>(".MuiDialog-container")?.style
                    .opacity !== "0",
        )
            ? "open"
            : "closing";
    }, kUpdateBookTitle);
}

/**
 * Whether the Update Book progress box is showing in the Edit tab now. A box that is fading out
 * after it was told to close does not count: SimpleProgressDialog tells Bloom that it has closed as
 * the fade starts, so whatever Bloom does after the update (a Publish tool opening, say) can happen
 * before the fade ends.
 */
export async function isUpdateBookProgressShowing(
    page: Page,
): Promise<boolean> {
    return (await getUpdateBookProgressState(page)) === "open";
}

/** Wait until the Update Book progress box is showing. */
export async function waitForUpdateBookProgressToShow(
    page: Page,
): Promise<void> {
    await expect
        .poll(() => isUpdateBookProgressShowing(page), {
            timeout: slowed(60000),
            message: "The Update Book progress box never appeared.",
        })
        .toBe(true);
}

/**
 * Wait until the Update Book progress box has gone from the page, its fade-out over, so that
 * nothing it leaves behind catches the next click.
 */
export async function waitForUpdateBookProgressToClose(
    page: Page,
): Promise<void> {
    await expect
        .poll(() => getUpdateBookProgressState(page), {
            timeout: kPageLayoutUpdateTimeout,
            message: "The Update Book progress box never went away.",
        })
        .toBe("gone");
}

/**
 * From now on, hold the next page layout update with its progress box showing, before it changes
 * anything: the box tells Bloom it is ready for progress reports, and Bloom starts the work only
 * then (BrowserProgressDialog.HandleProgressReady), so holding that request holds the update.
 * Bloom counts the update as under way from before the box opens.
 */
export async function holdPageLayoutUpdate(page: Page): Promise<IHeldRequest> {
    return holdNextRequest(page, "**/bloom/api/progress/ready*");
}

/**
 * From now on, hold the Edit tab's next request to Bloom to run the page layout update if it is due
 * (editView/updatePageLayoutIfNeeded, which every page shown makes), so that something the person
 * does next reaches Bloom first.
 */
export async function holdRequestForPageLayoutUpdate(
    page: Page,
): Promise<IHeldRequest> {
    return holdNextRequest(
        page,
        "**/bloom/api/editView/updatePageLayoutIfNeeded*",
    );
}

/** The Update Book progress box, while it is on the page. */
export function updateBookProgressBox(page: Page): Locator {
    return page
        .locator('[role="dialog"]')
        .filter({ hasText: kUpdateBookTitle });
}

/** What the Update Book progress box shows once the update has ended with a problem. */
export interface IUpdateBookProblemShown {
    /** The computed background color of the box's title bar. */
    titleBackground: string;
    /** Each problem the box lists, with its computed text color. */
    problems: { text: string; color: string }[];
    /** The labels of the buttons at the bottom of the box. */
    buttons: string[];
}

/**
 * Wait until the Update Book progress box has ended with a problem, which is when it shows its
 * buttons (SimpleProgressDialog shows none while the job runs, and the box closes by itself when a
 * job ends without one), and return what it shows.
 */
export async function waitForUpdateBookProblem(
    page: Page,
): Promise<IUpdateBookProblemShown> {
    const box = updateBookProgressBox(page);
    await expect(
        box.getByRole("button").filter({ hasText: /\S/ }).first(),
        "The Update Book progress box never ended with a problem and its buttons.",
    ).toBeVisible({ timeout: kPageLayoutUpdateTimeout });
    return box.evaluate((dialog) => {
        const title = dialog.querySelector("#draggable-dialog-title");
        const middle = dialog.querySelector("#draggable-dialog-middle");
        // The problems follow the progress bar's row, each a div of its own.
        const problems = Array.from(middle?.children ?? [])
            .slice(1)
            .map((el) => ({
                text: (el.textContent ?? "").trim(),
                color: getComputedStyle(el).color,
            }));
        const buttons = Array.from(dialog.querySelectorAll("button"))
            .filter((b) => !b.closest("#draggable-dialog-title"))
            .map((b) => (b.textContent ?? "").trim());
        return {
            titleBackground: title
                ? getComputedStyle(title).backgroundColor
                : "",
            problems,
            buttons,
        };
    });
}

/**
 * The labels that the Update Book progress box gives its Report and Close buttons, in Bloom's UI
 * language, as the box shows them in buttons: some of them in capitals.
 */
export async function getUpdateBookButtonLabels(
    page: Page,
): Promise<{ report: string; close: string }> {
    return {
        report: (
            await getUiString(page, "Common.Report", "Report")
        ).toLocaleUpperCase(),
        close: (
            await getUiString(page, "Common.Close", "Close")
        ).toLocaleUpperCase(),
    };
}

/** Press the Close button of the Update Book progress box. */
export async function closeUpdateBookProgressBox(page: Page): Promise<void> {
    const { close } = await getUpdateBookButtonLabels(page);
    // Not the title bar's close icon: the button at the bottom with this label.
    await updateBookProgressBox(page)
        .locator("button:not(#draggable-dialog-title button)")
        .filter({
            hasText: new RegExp(
                `^\\s*${close.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`,
                "i",
            ),
        })
        .click();
}
