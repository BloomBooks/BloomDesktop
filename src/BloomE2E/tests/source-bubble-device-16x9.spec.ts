// On an Ebook page, the source bubble of a page's only text box shows whether or not the box has
// the focus: at Ebook 16x9 Landscape it lies to the right of the text box, and at Ebook 9x16
// Portrait it still shows.
//
// Automates the manual test "Source Bubbles Device 16x9" (Test Case ID 744).
//
// The case makes a book from "The Moon and the Cap" in the Sample Shells Bloom installs, whose
// pages have English, Spanish, French and Tibetan text. The collection's Language 1 is Tok Pisin,
// which the shell has no text in, so each page's text box has a source bubble.
//
// Bloom shows a bubble whatever has the focus unless it might overlap another group's bubble
// (CreateAndShowQtipBubbleFromDiv in BloomSourceBubbles.tsx); then it shows it only while its group
// has the focus. A page of the shell has one text box beside its picture, so its bubble must show
// with the insertion point in the box, with the picture selected, and after a click outside the
// page.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import { setPageSize } from "../helpers/pageSize";
import {
    clickIntoGroup,
    clickOnPicture,
    clickOutsidePage,
    expectPictureSelected,
    getFocusedGroupIndex,
    getSourceBubbleStates,
    waitForSourceBubbleSetup,
} from "../helpers/sourceBubbles";

const kVernacular = "tpi";

test.use({
    collectionSpec: {
        name: "source-bubble-device-16x9",
        languages: [kVernacular, "en"],
    },
});

const kShell = "The Moon and the Cap";
/** The beginning of the English text of the shell's page 5, to be sure of the page. */
const kPage5English = "I cried a lot.";

/** Where a group and its source bubble lie in the page frame. */
interface IGroupAndBubble {
    group: { left: number; right: number; top: number; bottom: number };
    bubble: { left: number; right: number; top: number; bottom: number };
}

/**
 * The index (as for getSourceBubbleStates) of the one translation group that a person sees on the
 * page, failing unless there is exactly one.
 */
async function getShownGroupIndex(page: Page): Promise<number> {
    const shown = await editablePageFrame(page).evaluate(() =>
        Array.from(document.querySelectorAll(".bloom-translationGroup"))
            .map((group, index) => ({
                index,
                shown: group.checkVisibility({
                    opacityProperty: true,
                    visibilityProperty: true,
                }),
            }))
            .filter((group) => group.shown)
            .map((group) => group.index),
    );
    expect(
        shown.length,
        "The page should show exactly one text box, as each page of the shell does.",
    ).toBe(1);
    return shown[0];
}

/** Where the group and its source bubble lie, or null when the group has no bubble. */
async function getGroupAndBubble(
    page: Page,
    groupIndex: number,
): Promise<IGroupAndBubble | null> {
    return editablePageFrame(page).evaluate((groupIndex) => {
        const group = document.querySelectorAll(".bloom-translationGroup")[
            groupIndex
        ];
        const bubbleId = group?.getAttribute("aria-describedby");
        const bubble = bubbleId ? document.getElementById(bubbleId) : null;
        if (!group || !bubble) return null;
        const box = (e: Element) => {
            const r = e.getBoundingClientRect();
            return {
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
            };
        };
        return { group: box(group), bubble: box(bubble) };
    }, groupIndex);
}

/**
 * Scroll the page frame as a person would to look at the group's source bubble, wait for the
 * bubble to hold still, and say whether the whole bubble then lies within the frame's view. A
 * bubble that lies beyond the edge of the frame at a small window size is still one a person can
 * see by scrolling to it.
 */
async function scrollBubbleIntoView(
    page: Page,
    groupIndex: number,
): Promise<boolean> {
    const frame = editablePageFrame(page);
    // Where the bubble lies in the frame's view, and whether all of it is in the view.
    const read = () =>
        frame.evaluate((groupIndex) => {
            const group = document.querySelectorAll(".bloom-translationGroup")[
                groupIndex
            ];
            const bubbleId = group?.getAttribute("aria-describedby");
            const bubble = bubbleId ? document.getElementById(bubbleId) : null;
            if (!bubble) return { at: "none", inView: false };
            const r = bubble.getBoundingClientRect();
            return {
                at: [r.left, r.top, r.width, r.height].join(","),
                inView:
                    r.width > 0 &&
                    r.height > 0 &&
                    r.left >= -1 &&
                    r.top >= -1 &&
                    r.right <= document.documentElement.clientWidth + 1 &&
                    r.bottom <= document.documentElement.clientHeight + 1,
            };
        }, groupIndex);
    await frame.evaluate((groupIndex) => {
        const group = document.querySelectorAll(".bloom-translationGroup")[
            groupIndex
        ];
        const bubbleId = group?.getAttribute("aria-describedby");
        const bubble = bubbleId ? document.getElementById(bubbleId) : null;
        bubble?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, groupIndex);
    // qTip slides a bubble to its new place over 200 ms after a scroll (the effect in
    // jquery.qtip.js's position defaults), so wait until the bubble holds still.
    let last = "";
    let inView = false;
    await expect
        .poll(
            async () => {
                const now = await read();
                const steady = now.at === last;
                last = now.at;
                inView = now.inView;
                return steady;
            },
            {
                timeout: 15000,
                intervals: [100],
                message: "The source bubble never held still after the scroll.",
            },
        )
        .toBe(true);
    return inView;
}

/**
 * Check that the text box's source bubble shows in full (not cut down, as Bloom cuts the bubble of a
 * group without the focus when bubbles might overlap) and, when `toTheRight`, that it lies to the
 * right of the text box, level with it. `when` says what the focus is, for the failure message.
 */
async function expectBubbleShows(
    page: Page,
    groupIndex: number,
    toTheRight: boolean,
    when: string,
): Promise<void> {
    await expect
        .poll(async () => (await getSourceBubbleStates(page))[groupIndex], {
            timeout: 15000,
            message: `${when}, the text box's source bubble does not show in full.`,
        })
        .toBe("full");
    expect(
        await scrollBubbleIntoView(page, groupIndex),
        `${when}, the source bubble cannot be brought into the Edit tab's view, even by scrolling.`,
    ).toBe(true);
    if (!toTheRight) return;
    const where = await getGroupAndBubble(page, groupIndex);
    expect(where, `${when}, the text box has no source bubble.`).not.toBeNull();
    const { group, bubble } = where!;
    const detail = `The text box spans x ${Math.round(group.left)}-${Math.round(group.right)}, y ${Math.round(group.top)}-${Math.round(group.bottom)}; the bubble x ${Math.round(bubble.left)}-${Math.round(bubble.right)}, y ${Math.round(bubble.top)}-${Math.round(bubble.bottom)}.`;
    expect(
        bubble.left,
        `${when}, the source bubble is not to the right of the text box. ${detail}`,
    ).toBeGreaterThanOrEqual(group.right - 1);
    expect(
        bubble.top < group.bottom && bubble.bottom > group.top,
        `${when}, the source bubble is not level with the text box. ${detail}`,
    ).toBe(true);
}

/**
 * Check that the bubble shows (and, when `toTheRight`, lies to the right of the text box) with the
 * insertion point in the box, with the picture selected, and after a click outside the page.
 */
async function expectBubbleShowsWhateverHasFocus(
    page: Page,
    toTheRight: boolean,
    size: string,
): Promise<void> {
    const groupIndex = await getShownGroupIndex(page);

    await clickIntoGroup(page, groupIndex, kVernacular);
    await expectBubbleShows(
        page,
        groupIndex,
        toTheRight,
        `At ${size}, with the insertion point in the text box`,
    );

    await clickOnPicture(page);
    await expectPictureSelected(page, `At ${size}:`);
    await expectBubbleShows(
        page,
        groupIndex,
        toTheRight,
        `At ${size}, with the picture selected`,
    );

    // Put the insertion point back in the text box first, so that it is the click outside the page
    // that takes the focus from the box.
    await clickIntoGroup(page, groupIndex, kVernacular);
    await clickOutsidePage(page);
    await expect
        .poll(() => getFocusedGroupIndex(page), {
            timeout: 15000,
            message: `At ${size}, the text box kept the insertion point after a click outside the page.`,
        })
        .not.toBe(groupIndex);
    await expectBubbleShows(
        page,
        groupIndex,
        toTheRight,
        `At ${size}, after a click outside the page`,
    );
}

test("the source bubble shows whatever has the focus at Ebook 16x9 Landscape and Ebook 9x16 Portrait [Test Case ID 744]", async ({
    page,
}) => {
    await makeBookFromSourceBook(page, "Sample Shells", kShell);
    await setPageSize(page, "Device16x9Landscape");

    const contentPages = await getContentPages(page);
    expect(
        contentPages.length,
        "The book has fewer than five pages.",
    ).toBeGreaterThanOrEqual(5);
    await goToPage(page, contentPages[4].id);
    await waitForSourceBubbleSetup(page, ".bloom-translationGroup");
    const groupIndex = await getShownGroupIndex(page);
    await expect(
        editablePageFrame(page)
            .locator(".bloom-translationGroup")
            .nth(groupIndex)
            .locator('.bloom-editable[lang="en"]'),
        "Page 5 is not the shell's page 5.",
    ).toContainText(kPage5English);

    await expectBubbleShowsWhateverHasFocus(page, true, "Ebook 16x9 Landscape");

    // Bloom rebuilds the page at the new size. The insertion point was outside the page, and Bloom
    // does not always put it back in the text box after the rebuild, so wait for the bubble itself.
    await setPageSize(page, "Device16x9Portrait");
    await expect
        .poll(
            async () => (await getGroupAndBubble(page, groupIndex)) !== null,
            {
                timeout: 30000,
                message:
                    "At Ebook 9x16 Portrait, Bloom never made the text box's source bubble.",
            },
        )
        .toBe(true);
    await expectBubbleShowsWhateverHasFocus(page, false, "Ebook 9x16 Portrait");
});
