// A source bubble's tip points at its own text box: the tip lies within the height of the box's
// translation group, so that a person can tell which box the bubble belongs to (BL-17499). On the
// front cover, a title box is one line tall, and a tip that lies below it points at the box below,
// beside that box's own hint bubble.
//
// The book is made from "The Moon and the Cap" in the Sample Shells, whose pages have English,
// Spanish, French and Tibetan text, in a collection whose Language 1 the shell has no text in, so
// its text boxes have source bubbles. BL-17499 was reported on that book's front cover.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    getPages,
    goToPage,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import { waitForSourceBubbleSetup } from "../helpers/sourceBubbles";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "source-bubble-tip-beside-box",
        languages: ["tpi", "en"],
    },
});

interface ITipAndGroup {
    group: string;
    /** The group's index among the page's translation groups. */
    index: number;
    tipMiddle: number;
    /** The top of the bubble's content (its language tabs and text), in the page frame's view. */
    contentTop: number;
    groupTop: number;
    groupBottom: number;
}

/** Where the tip of each source bubble showing on the page lies, beside the group it belongs to. */
async function getTipsAndGroups(page: Page): Promise<ITipAndGroup[]> {
    return editablePageFrame(page).evaluate(() =>
        Array.from(document.querySelectorAll(".bloom-translationGroup"))
            .map((group, index) => {
                const id = group.getAttribute("aria-describedby");
                const bubble = id ? document.getElementById(id) : null;
                if (
                    !bubble ||
                    !bubble.checkVisibility({
                        opacityProperty: true,
                        visibilityProperty: true,
                    })
                )
                    return null;
                const tip = bubble.querySelector(".qtip-tip");
                if (!tip) return null;
                const tipRect = tip.getBoundingClientRect();
                const groupRect = group.getBoundingClientRect();
                return {
                    group:
                        group.getAttribute("data-default-languages") +
                        " " +
                        group.className,
                    index,
                    tipMiddle: Math.round(tipRect.top + tipRect.height / 2),
                    contentTop: Math.round(
                        bubble
                            .querySelector(".qtip-content")!
                            .getBoundingClientRect().top,
                    ),
                    groupTop: Math.round(groupRect.top),
                    groupBottom: Math.round(groupRect.bottom),
                };
            })
            .filter((x): x is ITipAndGroup => !!x),
    );
}

/** Whether the tip of a source bubble lies within the height of its own group. */
function tipBesideGroup(f: ITipAndGroup): boolean {
    return f.tipMiddle >= f.groupTop && f.tipMiddle <= f.groupBottom;
}

/**
 * Make the book, go to its front cover with the page frame scrolled to the top, and return the
 * source bubbles showing there, once there are some.
 */
async function openFrontCoverWithBubbles(page: Page): Promise<ITipAndGroup[]> {
    await makeBookFromSourceBook(page, "Sample Shells", "The Moon and the Cap");
    const pages = await getPages(page);
    await goToPage(page, pages[0].id);
    await waitForSourceBubbleSetup(page, ".bloom-translationGroup");
    await editablePageFrame(page).evaluate(() => window.scrollTo(0, 0));
    let found: ITipAndGroup[] = [];
    await expect
        .poll(
            async () => {
                found = await getTipsAndGroups(page);
                return found.length;
            },
            {
                timeout: slowed(15000),
                message: "No source bubble showed on the front cover.",
            },
        )
        .toBeGreaterThan(0);
    return found;
}

test("a source bubble's tip points at its own one-line text box on the front cover", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    for (const f of await openFrontCoverWithBubbles(page))
        expect(
            tipBesideGroup(f),
            `The tip of the source bubble of ${f.group} lies at ${f.tipMiddle}, outside its group (${f.groupTop} to ${f.groupBottom}).`,
        ).toBe(true);
});

/**
 * Move the translation group at `index` (by relative positioning) so that its top is `viewTop`
 * pixels below the top of the page frame's view, or, with no `viewTop`, back where it was.
 */
async function moveGroup(page: Page, index: number, viewTop?: number) {
    await editablePageFrame(page).evaluate(
        (args) => {
            const group = document.querySelectorAll<HTMLElement>(
                ".bloom-translationGroup",
            )[args.index];
            if (args.viewTop === undefined) {
                group.style.position = "";
                group.style.top = "";
                return;
            }
            const rect = group.getBoundingClientRect();
            const scale = rect.height / group.offsetHeight;
            group.style.position = "relative";
            group.style.top = `${(args.viewTop - rect.top) / scale}px`;
        },
        { index, viewTop },
    );
}

/**
 * Bloom repositions the bubbles a moment after the page changes. Wait until the source bubble of
 * the group at `index` has followed its group, with its tip beside the group, and has held still
 * for one poll; then return where it is.
 */
async function waitForBubbleToSettle(
    page: Page,
    index: number,
    after: string,
): Promise<ITipAndGroup> {
    let found: ITipAndGroup | undefined;
    let last = "";
    await expect
        .poll(
            async () => {
                found = (await getTipsAndGroups(page)).find(
                    (f) => f.index === index,
                );
                if (!found) return false;
                const now = `${found.tipMiddle},${found.contentTop},${found.groupTop}`;
                const steady = now === last;
                last = now;
                return steady && tipBesideGroup(found);
            },
            {
                timeout: slowed(15000),
                intervals: [250],
                message: `After ${after}, its source bubble never settled with its tip beside the group.`,
            },
        )
        .toBe(true);
    return found!;
}

// A group that moves to the top of the page has its source bubble moved down, so that the bubble's
// language tabs are not above the top of the view (BL-17162), and a group that moves away from the
// top has its bubble put back beside it (BL-17499). Bloom works out how far to move each bubble
// again whenever the page changes, so this test moves the front cover's title to the top of the
// page and back, and checks the bubble follows each time.
test("a source bubble moves down when its group moves to the top of the page, and back when it moves away", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const found = await openFrontCoverWithBubbles(page);
    const original = found.reduce((a, b) => (a.groupTop <= b.groupTop ? a : b));
    expect(
        original.groupTop,
        `Sanity check: the topmost group with a source bubble (${original.group}) should start well below the top of the view before the test moves it`,
    ).toBeGreaterThan(40);
    await moveGroup(page, original.index, 2);
    const atTop = await waitForBubbleToSettle(
        page,
        original.index,
        `${original.group} moved to the top of the page`,
    );
    expect(
        atTop.groupTop,
        "Sanity check: the group should now be at the top of the view",
    ).toBeLessThan(10);
    expect(
        atTop.contentTop,
        `After ${atTop.group} moved to the top of the page, the content of its source bubble starts ${-atTop.contentTop}px above the top of the view, so its tabs are cut off.`,
    ).toBeGreaterThanOrEqual(-1);

    await moveGroup(page, original.index);
    const back = await waitForBubbleToSettle(
        page,
        original.index,
        `${original.group} moved back down`,
    );
    expect(
        back.groupTop,
        "Sanity check: the group should be back where it started",
    ).toBe(original.groupTop);
    expect(
        back.tipMiddle,
        `After ${back.group} moved back down, the tip of its source bubble lies at ${back.tipMiddle}, not at ${original.tipMiddle} where it started, so the bubble was not put back.`,
    ).toBe(original.tipMiddle);
});
