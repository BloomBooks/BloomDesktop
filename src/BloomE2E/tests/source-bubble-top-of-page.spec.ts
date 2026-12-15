// A source bubble of a text box near the top of the page shows its content, language tabs
// included, with nothing cutting off its top (BL-17162). Only the bubble's border may be above the
// view. The bar of controls above the page is above the
// page frame, not over the top of it, so the top of the page frame's view is the top of what a
// person can see, and a bubble scrolled to the top of the page must start below it.
//
// The book is made from "The Moon and the Cap" in the Sample Shells, whose pages have English,
// Spanish, French and Tibetan text, in a collection whose Language 1 the shell has no text in, so
// its text boxes have source bubbles. BL-17162 was seen at Ebook 9x16 Portrait and 80% zoom.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import { setPageSize } from "../helpers/pageSize";
import { choosePageView } from "../helpers/pageView";
import { waitForSourceBubbleSetup } from "../helpers/sourceBubbles";
import { setZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "source-bubble-top-of-page",
        languages: ["tpi", "en"],
    },
});

/**
 * The top of the content (tabs and text) of each source bubble showing on the page being edited, in
 * the page frame's view.
 */
async function getBubbleTops(page: Page): Promise<number[]> {
    return editablePageFrame(page).evaluate(() =>
        Array.from(document.querySelectorAll(".bloom-translationGroup"))
            .map((group) => {
                const id = group.getAttribute("aria-describedby");
                return id ? document.getElementById(id) : null;
            })
            .filter(
                (bubble): bubble is HTMLElement =>
                    !!bubble &&
                    bubble.checkVisibility({
                        opacityProperty: true,
                        visibilityProperty: true,
                    }),
            )
            .map((bubble) =>
                Math.round(
                    bubble
                        .querySelector(".qtip-content")!
                        .getBoundingClientRect().top,
                ),
            ),
    );
}

/**
 * Scroll the page frame to the top of the page being edited, and return where its source bubbles
 * then lie, once they hold still. qTip slides a bubble to its new place after a scroll.
 */
async function getBubbleTopsAtTopOfPage(page: Page): Promise<number[]> {
    await editablePageFrame(page).evaluate(() => window.scrollTo(0, 0));
    let last = "";
    let tops: number[] = [];
    await expect
        .poll(
            async () => {
                tops = await getBubbleTops(page);
                const now = tops.join(",");
                const steady = now === last;
                last = now;
                return steady;
            },
            {
                timeout: slowed(15000),
                intervals: [250],
                message: "The source bubbles never held still.",
            },
        )
        .toBe(true);
    return tops;
}

test("a source bubble near the top of the page is not cut off at the top of the view, with one page or all pages showing", async ({
    page,
}) => {
    test.setTimeout(slowed(600000));
    await makeBookFromSourceBook(page, "Sample Shells", "The Moon and the Cap");
    await setPageSize(page, "Device16x9Portrait");
    await setZoom(page, 80);
    const pages = await getPages(page);
    let bubblesSeen = 0;

    for (const view of ["one", "all"] as const) {
        await choosePageView(page, view);
        for (const bookPage of pages) {
            await goToPage(page, bookPage.id);
            await waitForSourceBubbleSetup(page, ".bloom-translationGroup");
            const tops = await getBubbleTopsAtTopOfPage(page);
            bubblesSeen += tops.length;
            for (const top of tops)
                expect(
                    top,
                    `${view === "all" ? "All Pages" : "One Page"}, ${bookPage.caption.trim()}: the content of a source bubble starts ${-top}px above the top of the view, so its tabs are cut off.`,
                ).toBeGreaterThanOrEqual(-1);
        }
    }
    expect(
        bubblesSeen,
        "Sanity check: the book's text boxes should have shown source bubbles",
    ).toBeGreaterThan(0);
});
