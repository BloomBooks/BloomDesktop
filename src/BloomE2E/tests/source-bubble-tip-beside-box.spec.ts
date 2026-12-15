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
    tipMiddle: number;
    groupTop: number;
    groupBottom: number;
}

/** Where the tip of each source bubble showing on the page lies, beside the group it belongs to. */
async function getTipsAndGroups(page: Page): Promise<ITipAndGroup[]> {
    return editablePageFrame(page).evaluate(() =>
        Array.from(document.querySelectorAll(".bloom-translationGroup"))
            .map((group) => {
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
                    tipMiddle: Math.round(tipRect.top + tipRect.height / 2),
                    groupTop: Math.round(groupRect.top),
                    groupBottom: Math.round(groupRect.bottom),
                };
            })
            .filter((x): x is ITipAndGroup => !!x),
    );
}

test("a source bubble's tip points at its own one-line text box on the front cover", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromSourceBook(page, "Sample Shells", "The Moon and the Cap");
    const pages = await getPages(page);
    await goToPage(page, pages[0].id);
    await waitForSourceBubbleSetup(page, ".bloom-translationGroup");
    let found: ITipAndGroup[] = [];
    await expect
        .poll(
            async () => {
                found = await getTipsAndGroups(page);
                return found.length;
            },
            { timeout: slowed(15000) },
        )
        .toBeGreaterThan(0);
    await page.screenshot({
        path: test.info().outputPath("front-cover.png"),
    });
    for (const f of found) {
        const message = `The tip of the source bubble of ${f.group} lies at ${f.tipMiddle}, outside its group (${f.groupTop} to ${f.groupBottom}).`;
        expect(f.tipMiddle, message).toBeGreaterThanOrEqual(f.groupTop);
        expect(f.tipMiddle, message).toBeLessThanOrEqual(f.groupBottom);
    }
});
