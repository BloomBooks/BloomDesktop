// In the Edit tab, the bar of controls above the page is fixed across the top of the page frame and
// the page scrolls under it. When the caret moves onto a line that is under the bar, Bloom has to
// scroll that line out from under the bar, so that a person can see what they type there
// (BL-17157). This is the card's own reproduction, driven with the real mouse and keyboard.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getCaretOffset,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    clickInGroup,
    typeInGroup,
} from "../helpers/bookMaking";
import { pressKeys, typeWithKeys } from "../helpers/keys";
import {
    clickOnLineOf,
    getLineUnderBar,
    type ILineUnderBar,
    scrollLineUnderControlsBar,
} from "../helpers/pageView";
import { getZoom, setZoom } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "controls-bar-caret-line", languages: ["en"] },
});

// Short enough that no line wraps, so each paragraph is one line.
const LINES = ["First line", "Second line", "Third line", "Fourth line"];

test("moving the caret onto a line under the controls bar scrolls the line into view [Test Case ID 864]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text", 1);
    const contentPages = await getContentPages(page);
    expect(contentPages.length).toBe(1);
    await goToPage(page, contentPages[0].id);
    await typeInGroup(page, ".bloom-translationGroup", "en", LINES.join("\n"));
    const box = await clickInGroup(page, ".bloom-translationGroup", "en");

    // Drawn large, the page is taller than the window at any size the suite runs at, so it scrolls.
    const zoomBefore = (await getZoom(page)).zoom;
    await setZoom(page, 200);
    try {
        // As a person might with the mouse wheel: the top half of the first line under the bar,
        // well beyond the allowance in expectLineClearOfBar().
        const firstBefore = await scrollLineUnderControlsBar(page, box, 1, 0.5);
        // Sanity check: the first line holds the first paragraph's text. (clickOnLineOf refuses a
        // line whose middle is under the bar.)
        expect(firstBefore.text).toBe(LINES[0]);
        await clickOnLineOf(page, box, 3);

        // THE ACTION UNDER TEST: two presses of the up arrow move the caret to the first line.
        await pressKeys(page, ["ArrowUp", "ArrowUp"]);

        // Sanity check: the caret is on the first line.
        expect(await getCaretOffset(box)).toBeLessThanOrEqual(LINES[0].length);
        expectLineClearOfBar(
            await getLineUnderBar(box, 1),
            "The caret's line should have been scrolled out from under the bar of controls.",
        );

        // What is typed there goes into the first line, and the line stays in view.
        await typeWithKeys(page, "Z");
        const typedIn = await getLineUnderBar(box, 1);
        expect(typedIn.text).toContain("Z");
        expectLineClearOfBar(
            typedIn,
            "The line typed in should stay out from under the bar of controls.",
        );
    } finally {
        await setZoom(page, zoomBefore);
    }
});

/**
 * Expect a line to be out from under the bar of controls. The browser stops the caret's line a pixel
 * or two short of the bar when the page is zoomed (2.3px at 200%), which leaves only the blank
 * space above the letters under the bar, so allow an eighth of the line. Unfixed, the line does not
 * move, and stays half under the bar.
 */
function expectLineClearOfBar(line: ILineUnderBar, why: string): void {
    const allowance = (line.lineBottom - line.lineTop) / 8;
    expect(line.lineTop, why).toBeGreaterThanOrEqual(
        line.barBottom - allowance,
    );
}
