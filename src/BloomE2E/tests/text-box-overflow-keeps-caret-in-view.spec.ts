// A person who types on past the bottom of a text box keeps seeing the line they are typing,
// whatever the box's vertical alignment. (BL-17362)
//
// When a box's text starts to overflow, Bloom gives the box a scroll bar and, because niceScroll
// cannot scroll a box laid out to centre its text or put it at the bottom, sets that alignment
// aside, so the text is then laid out from the top (OverflowChecker.fixScrollBarsSoon calls
// bloom-player's addScrollbarsToPage). The box keeps the scroll position it had. On master a
// bottom-aligned box is then left scrolled to the top, so the line with the caret sits below the
// box's bottom edge, out of sight, until the next key scrolls it into view. A centre-aligned box
// happens to end up scrolled to its end, so the caret stays in view.
//
// The test types lines key by key into the text box of a Basic Text & Image page with the chosen
// alignment until the text no longer fits, waits for Bloom to set the alignment aside, and then
// checks that the paragraph holding the caret is inside what the box shows.

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { emptyTextBox } from "../helpers/overflowMarks";
import { setTextBoxVerticalAlignment } from "../helpers/textBoxProperties";
import {
    waitForVerticalAlignment,
    type VerticalAlignment,
} from "../helpers/textBoxScrollBars";
import { typeWithKeys } from "../helpers/keys";
import { slowed } from "../fixtures/slowMode";

const GROUP = ".bloom-translationGroup";
const LANG = "en";

test.use({
    collectionSpec: {
        name: "text-box-overflow-keeps-caret-in-view",
        languages: [LANG],
    },
});

/** Whether the box's text is taller than the box. */
async function overflows(box: Locator): Promise<boolean> {
    return box.evaluate(
        (element) => element.scrollHeight > element.clientHeight + 1,
    );
}

/**
 * How many pixels of the paragraph that holds the caret are out of sight below the bottom of what
 * the box shows (0 when it shows whole), or a message when the caret is not in the box.
 */
async function caretParagraphHiddenBelow(box: Locator): Promise<number> {
    return box.evaluate((element) => {
        const selection = element.ownerDocument.getSelection();
        const node = selection?.anchorNode;
        if (!node || !element.contains(node))
            throw new Error("The caret is not in the text box.");
        const paragraph = (
            node.nodeType === Node.ELEMENT_NODE
                ? (node as Element)
                : node.parentElement
        )?.closest("p");
        if (!paragraph || !element.contains(paragraph))
            throw new Error("The caret is not in a paragraph of the text box.");
        const boxRect = element.getBoundingClientRect();
        const shownBottom =
            boxRect.top + element.clientTop + element.clientHeight;
        return Math.max(
            0,
            Math.round(paragraph.getBoundingClientRect().bottom - shownBottom),
        );
    });
}

const alignments: VerticalAlignment[] = ["center", "bottom"];

for (const alignment of alignments) {
    test(`typing past the bottom of a ${alignment}-aligned text box keeps the line being typed in view`, async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(300000));
        const page = bloomApp.page;
        // Found once the page shows: the page's frame is not there before that.
        let box: Locator | undefined;

        await step(
            `Make a Basic Text & Image page whose text box is ${alignment}-aligned`,
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                const pageId = await addPageAndGetId(
                    page,
                    "Basic Text & Image",
                );
                await goToPage(page, pageId);
                await setTextBoxVerticalAlignment(page, alignment);
                await waitForVerticalAlignment(
                    page,
                    GROUP,
                    alignment,
                    `The text box did not become ${alignment}-aligned.`,
                );
            },
        );

        await step(
            "Type lines key by key until the text no longer fits the box",
            async () => {
                box = groupTextBox(page, GROUP, LANG);
                await emptyTextBox(box);
                for (let line = 1; ; line++) {
                    if (line > 80)
                        throw new Error(
                            "80 lines did not fill the text box past its bottom.",
                        );
                    await typeWithKeys(page, `Line ${line}`);
                    if (await overflows(box)) break;
                    await box.press("Enter");
                    if (await overflows(box)) break;
                }
                // Bloom sets the alignment aside once it gives the box its scroll bar.
                await waitForVerticalAlignment(
                    page,
                    GROUP,
                    "top",
                    `Bloom did not set the ${alignment} alignment aside once the text overflowed.`,
                );
            },
        );

        await step("The line with the caret shows inside the box", async () => {
            const typedIn = box;
            if (!typedIn) throw new Error("No text box was typed in.");
            await expect
                .poll(async () => caretParagraphHiddenBelow(typedIn), {
                    message: `In the ${alignment}-aligned box, the line being typed should show, not sit below the box's bottom edge`,
                    timeout: slowed(5000),
                })
                .toBeLessThanOrEqual(1);
        });
    });
}
