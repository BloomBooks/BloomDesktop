// The three operations that BL-12756 found getting slower from one version of Bloom to the next:
// selecting a book in a large collection, making a derivative of "A Family Learns about
// Immunisations", and Duplicate Page. The card timed each by hand, averaged over 20, 5 and 5 runs;
// with Bloom 5.6 they took about 2.3, 7.4 and 1.5 seconds.
//
// This test times each operation the same number of times, from the click to the moment Bloom
// shows the result ready to use, and judges the average two ways. Each must stay under a generous
// time limit, which catches an operation that becomes many times slower. And each must stay
// within a multiple of a cheap action timed in the same run, going to another page of the book,
// which catches an operation that becomes slower than the rest of Bloom, as Duplicate Page did from
// 5.4 to 5.5 (0.58 to 1.52 seconds), even on a machine much faster or slower than the limits
// assume. The averages go into the test's annotations, so that a run records them.
//
// Automates "Run BL-12756 Performance Tests" (Test Case ID 676), except comparing the times with
// the previous version of Bloom: the suite runs only the Bloom built from source and keeps no times
// from earlier runs, so it has no previous version to compare with.

import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    getContentPages,
    getEditTabState,
    getPages,
    goToPage,
    selectSourceBook,
    waitForEditablePage,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import {
    bookPaneEditButton,
    clickBookTile,
    collectionBookPreview,
    copyBookWithNewTitle,
    expectBookInPreview,
    getSelectedBookId,
    listEditableBooks,
    scrollToBookTile,
    waitForCollectionReady,
    type IBookInfo,
} from "../helpers/collection";
import { pageListFrame } from "../helpers/pageList";
import { pageThumbnail } from "../helpers/pageThumbnails";
import { realClick } from "../helpers/realClick";
import { switchTab, waitForActiveTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "bl-12756-performance", languages: ["en"] },
});

/** The sample shell that BL-12756 made derivatives of. */
const kShell = "A Family Learns about Immunisations";
/** How many derivatives the test makes and times, as BL-12756 did. */
const kDerivatives = 5;
/** How many books the test selects and times, each a different one, as BL-12756 did. */
const kSelections = 20;
/** How many times the test duplicates a page and times it, as BL-12756 did. */
const kDuplications = 5;
/** How many times the test goes to another page of the book, the cheap action it compares with. */
const kPageVisits = 10;

/**
 * The longest each operation may take on average. Each is about three times what Bloom 5.6 took
 * on the machine of BL-12756, which the nightly's runner, about twice as slow as a developer's
 * machine, still meets with room to spare.
 */
const kLimitMs = {
    selection: 7000,
    derivative: 22000,
    duplication: 4500,
};
/**
 * How many times as long as going to another page each operation may take on average. On a
 * developer's machine going to another page took about 1.2 seconds, selecting a book and Duplicate
 * Page about as long (both load a page, of the preview or of the book), and making a derivative
 * about 2.9 times as long. Each limit is about twice that, so a Duplicate Page that becomes 2.6
 * times slower, as it did from Bloom 5.4 to 5.5, fails.
 */
const kLimitRatio = {
    selection: 2.5,
    derivative: 6,
    duplication: 2,
};

/** How long the test waits for any one operation to finish before it gives up on it. */
const kGiveUpMs = 90000;

/** Poll this often while timing, so that the time measured ends close to when Bloom finished. */
const kPollIntervals = [50];

/** The average of `times`, rounded to the millisecond. */
function average(times: number[]): number {
    return Math.round(times.reduce((sum, t) => sum + t, 0) / times.length);
}

/** `times` and their average, for a message or an annotation. */
function describeTimes(times: number[]): string {
    return `average ${average(times)} ms of ${times.join(", ")} ms`;
}

/**
 * Whether the Edit tab's page frame holds page `pageId` and has finished loading it, pictures and
 * fonts included. Bloom starts editing a page as soon as its document is parsed, before these.
 */
async function isPageDrawn(page: Page, pageId: string): Promise<boolean> {
    const frame = page.frame({ name: "page" });
    if (!frame) return false;
    return frame
        .evaluate(
            (id) =>
                document.readyState === "complete" &&
                document.fonts.status === "loaded" &&
                document.querySelector(`.bloom-page[id="${id}"]`) !== null,
            pageId,
        )
        .catch(() => false); // the frame was replaced while we asked
}

/**
 * Wait, polling often, until the Edit tab is showing, Bloom is editing a page for which `isWanted`
 * is true, and the page has finished loading, and return that page's id.
 */
async function waitForEditingPage(
    page: Page,
    isWanted: (pageId: string) => boolean,
    what: string,
): Promise<string> {
    let pageId = "";
    await expect
        .poll(
            async () => {
                const state = await getEditTabState(page);
                pageId = state.pageId;
                return (
                    state.visible &&
                    state.state === "Editing" &&
                    isWanted(state.pageId) &&
                    (await isPageDrawn(page, state.pageId))
                );
            },
            {
                intervals: kPollIntervals,
                timeout: slowed(kGiveUpMs),
                message: `Bloom never finished ${what}`,
            },
        )
        .toBe(true);
    return pageId;
}

/** The ids of the pages of the book that the Edit tab has open. */
async function pageIds(page: Page): Promise<Set<string>> {
    return new Set((await getPages(page)).map((p) => p.id));
}

/**
 * Make a derivative of the shell from Sources For New Books with the book pane's MAKE A BOOK USING
 * THIS SOURCE button, and return how long Bloom took from the click to editing a page of the new
 * book, with the new book's folder. `earlierPageIds` holds the ids of the pages of every book that
 * the Edit tab has shown before, and gets the new book's added to it.
 */
async function timeMakingDerivative(
    page: Page,
    earlierPageIds: Set<string>,
): Promise<{ ms: number; folder: string }> {
    await selectSourceBook(page, "Sample Shells", kShell);
    const before = new Set(
        (await listEditableBooks(page)).map((b) => b.folderPath),
    );
    const button = page.locator(
        'button[data-testid="CollectionTab.MakeBookUsingThisTemplate"]',
    );
    await expect(
        button,
        `The book pane offers no enabled "Make a book using this source" button for "${kShell}".`,
    ).toBeEnabled({ timeout: slowed(30000) });
    // Bloom gives the pages of a new book ids of their own, so a page whose id the Edit tab has not
    // shown before is a page of the new book.
    const started = Date.now();
    await button.click({ noWaitAfter: true });
    await waitForEditingPage(
        page,
        (id) => id !== "" && !earlierPageIds.has(id),
        `making a derivative of "${kShell}"`,
    );
    const ms = Date.now() - started;

    const made = (await listEditableBooks(page)).filter(
        (b) => !before.has(b.folderPath),
    );
    // Bloom adds " - <a few letters of the id>" to the title of each derivative after the first.
    expect(
        made.map((b) => b.title.startsWith(kShell)),
        `Sanity check: the click should have made one new book from "${kShell}", but made ${made.map((b) => `"${b.title}"`).join(", ")}`,
    ).toEqual([true]);
    await expect
        .poll(
            () => decodeURIComponent(page.frame({ name: "page" })?.url() ?? ""),
            {
                timeout: slowed(30000),
                message: "Sanity check: the Edit tab should show the new book",
            },
        )
        .toContain(`/${Path.basename(made[0].folderPath)}/`);
    await waitForEditablePage(page);
    for (const id of await pageIds(page)) earlierPageIds.add(id);
    return { ms, folder: made[0].folderPath };
}

/**
 * Click the tile of `book` on the Collections tab, which must be showing, and return how long
 * Bloom took from the click to reporting the book selected and showing it in the preview.
 */
async function timeSelectingBook(page: Page, book: IBookInfo): Promise<number> {
    // The tab draws a tile only once it is scrolled into view; scrolling is not part of selecting.
    const tile = (await scrollToBookTile(page, book.id)).locator(".bookButton");
    const title = collectionBookPreview(page)
        .locator(".bloom-page .bookTitle")
        .getByText(book.title, { exact: true })
        .first();
    expect(
        await title.isVisible(),
        `Sanity check: "${book.title}" should not be in the preview before its tile is clicked`,
    ).toBe(false);
    const started = Date.now();
    await realClick(tile);
    await expect
        .poll(
            async () =>
                (await getSelectedBookId(page)) === book.id &&
                (await title.isVisible()),
            {
                intervals: kPollIntervals,
                timeout: slowed(kGiveUpMs),
                message: `Bloom never selected "${book.title}" and showed it in the preview`,
            },
        )
        .toBe(true);
    const ms = Date.now() - started;
    await expect(
        tile,
        `the tile of "${book.title}" should be drawn as the selected one`,
    ).toHaveClass(/\bselected\b/, { timeout: slowed(15000) });
    return ms;
}

/**
 * Click the thumbnail of page `pageId` in the Edit tab's page list, and return how long Bloom took
 * from the click to editing that page. This is the cheap action that the operations are compared
 * with.
 */
async function timeGoingToPage(page: Page, pageId: string): Promise<number> {
    await waitForEditTabSettled(page);
    // The page list draws thumbnails lazily, so bring this one into view before the click.
    const thumbnail = pageThumbnail(page, pageId);
    await thumbnail.scrollIntoViewIfNeeded();
    const cover = thumbnail.locator(".invisibleThumbnailCover");
    await cover.waitFor({ timeout: slowed(30000) });
    const started = Date.now();
    await cover.click();
    await waitForEditingPage(
        page,
        (id) => id === pageId,
        `going to page ${pageId}`,
    );
    return Date.now() - started;
}

/**
 * Click the Duplicate button under the page list, and return how long Bloom took from the click to
 * editing the new page, which it opens in place of the page it was made from.
 */
async function timeDuplicatingPage(page: Page): Promise<number> {
    await waitForEditTabSettled(page);
    const before = await pageIds(page);
    const button = pageListFrame(page).getByTestId("duplicate-page-button");
    await expect(
        button,
        "The Duplicate button is disabled, so this page cannot be duplicated.",
    ).toBeEnabled({ timeout: slowed(30000) });
    const started = Date.now();
    await button.click();
    const copyId = await waitForEditingPage(
        page,
        (id) => id !== "" && !before.has(id),
        "duplicating the page and opening the copy",
    );
    const ms = Date.now() - started;
    const after = await pageIds(page);
    expect(
        after.size,
        "Sanity check: duplicating should have added one page to the book",
    ).toBe(before.size + 1);
    expect(
        after.has(copyId),
        "Sanity check: the page Bloom opened should be the new page",
    ).toBe(true);
    return ms;
}

/**
 * Quit Bloom, copy the derivative at `derivativeFolder` into the collection `count` times, each
 * copy titled "Immunisations <n>", start Bloom again, and return the new page and the copies.
 */
async function addCopiesOfDerivative(
    bloomApp: IBloomApp,
    derivativeFolder: string,
    count: number,
): Promise<{ page: Page; copies: IBookInfo[] }> {
    const titles = Array.from(
        { length: count },
        (_, i) => `Immunisations ${i + 1}`,
    );
    const page = await bloomApp.restart(() => {
        for (const title of titles)
            copyBookWithNewTitle(derivativeFolder, kShell, title);
    });
    await waitForCollectionReady(page, slowed(120000));
    const books = await listEditableBooks(page);
    const copies = titles.map((title) => {
        const book = books.find((b) => b.title === title);
        if (!book)
            throw new Error(
                `Sanity check: the collection has no book titled "${title}"; it has ${books.map((b) => b.title).join(", ")}.`,
            );
        return book;
    });
    return { page, copies };
}

test("selecting a book, making a derivative and duplicating a page stay quick [Test Case ID 676]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(900000));

    const derivativeTimes: number[] = [];
    let derivativeFolder = "";
    await step(
        `Make ${kDerivatives} derivatives of "${kShell}", timing each`,
        async () => {
            const earlierPageIds = new Set<string>();
            for (let i = 0; i < kDerivatives; i++) {
                const made = await timeMakingDerivative(page, earlierPageIds);
                derivativeTimes.push(made.ms);
                if (!derivativeFolder) derivativeFolder = made.folder;
            }
        },
    );

    const selectionTimes: number[] = [];
    await step(
        `Copy a derivative into ${kSelections} books with titles of their own, and select each in turn, timing each`,
        async () => {
            const restarted = await addCopiesOfDerivative(
                bloomApp,
                derivativeFolder,
                kSelections,
            );
            page = restarted.page;
            await switchTab(page, "collection");
            await waitForCollectionReady(page);
            for (const book of restarted.copies)
                selectionTimes.push(await timeSelectingBook(page, book));
        },
    );

    const visitTimes: number[] = [];
    const duplicationTimes: number[] = [];
    await step(
        `Open a derivative in the Edit tab, go to another page ${kPageVisits} times and duplicate a page ${kDuplications} times, timing each`,
        async () => {
            const books = await listEditableBooks(page);
            const derivative = books.find(
                (b) => b.folderPath === derivativeFolder,
            );
            if (!derivative)
                throw new Error(
                    `Sanity check: the collection should still hold the derivative at ${derivativeFolder}`,
                );
            await clickBookTile(page, derivative.id);
            await expectBookInPreview(page, kShell);
            await realClick(bookPaneEditButton(page));
            await waitForActiveTab(page, "edit");
            await waitForEditablePage(page);

            const contentPages = await getContentPages(page);
            expect(
                contentPages.length,
                `Sanity check: the derivative should have more than ${kPageVisits} pages to go to`,
            ).toBeGreaterThan(kPageVisits);
            for (let i = 0; i < kPageVisits; i++)
                visitTimes.push(
                    await timeGoingToPage(page, contentPages[i].id),
                );

            await goToPage(page, contentPages[0].id);
            for (let i = 0; i < kDuplications; i++)
                duplicationTimes.push(await timeDuplicatingPage(page));
        },
    );

    test.info().annotations.push({
        type: "BL-12756 times",
        description:
            `book selection: ${describeTimes(selectionTimes)}; ` +
            `making a derivative: ${describeTimes(derivativeTimes)}; ` +
            `Duplicate Page: ${describeTimes(duplicationTimes)}; ` +
            `going to another page: ${describeTimes(visitTimes)}`,
    });

    const visit = average(visitTimes);
    const operations = [
        {
            name: "Selecting a book",
            times: selectionTimes,
            limitMs: kLimitMs.selection,
            limitRatio: kLimitRatio.selection,
        },
        {
            name: "Making a derivative",
            times: derivativeTimes,
            limitMs: kLimitMs.derivative,
            limitRatio: kLimitRatio.derivative,
        },
        {
            name: "Duplicate Page",
            times: duplicationTimes,
            limitMs: kLimitMs.duplication,
            limitRatio: kLimitRatio.duplication,
        },
    ];
    for (const operation of operations) {
        const ms = average(operation.times);
        expect
            .soft(
                ms,
                `${operation.name} took too long: ${describeTimes(operation.times)}`,
            )
            .toBeLessThan(slowed(operation.limitMs));
        expect
            .soft(
                ms / visit,
                `${operation.name} took too long compared with going to another page: ${describeTimes(operation.times)}, against ${describeTimes(visitTimes)} for going to another page`,
            )
            .toBeLessThan(operation.limitRatio);
    }
});
