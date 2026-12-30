// Typing with the Leveled Reader tool open leaves the caret where the person put it, even after they
// have clicked away from the text and back into it (BL-16916).
//
// While a reader tool is open, every pause in typing runs a markup pass (handlePageEditing in
// pageEditingMarkup.ts), which records the caret before it works on the text and puts it back
// afterwards. The bug: after a click on the dark area around the page, followed by a click in the
// middle of the text, that pass put the caret back where it had been BEFORE the click away (the
// end of the text, if that is where the person had been typing). So the character typed after
// the click landed in the right place, but half a second later the caret jumped, and everything
// typed after that went somewhere else.
//
// What went wrong: when the text box lost the focus, the reader tool's focusout handler marked up
// the text inside a CKEditor bookmark save-and-restore, and the restore put the focus straight back
// into the box, where CKEditor's own focus-out handler then locked its selection. The box never
// lost the focus again, so nothing unlocked it, and every later markup pass recorded the caret
// where the lock said it was. That handler now keeps the bookmarks only when the focus leaves Bloom's
// window. Clicking in the toolbox never had the bug (the restore did not pull the focus back across
// frames), and now skips the bookmarks too, so its test is here to keep it working.
//
// Switching to another program and back is the one way of leaving the box that still marks it up
// inside a bookmark save-and-restore; its test checks that the caret comes back where it was (see
// EditableDivUtils.restoreSelectionFromCkEditorBookmarks for why it could come back at the end of
// the paragraph).
//
// Each click-away test types, then checks both where the caret is once the markup pass has run and
// where the next character lands. Knowing the pass has run: the Leveled Reader's "words on this
// page" count is updated by that same pass, so the text typed after the click adds a word, and the
// count changing says the pass is over.

import { expect, test } from "../fixtures/bloomTest";
import { clickInGroup, getCaretOffset } from "../helpers/bookMaking";
import {
    leveledReaderStat,
    makeLeveledBookWithTextPage,
} from "../helpers/readerTools";
import type { Locator, Page } from "@playwright/test";
import { slowed } from "../fixtures/slowMode";
import { clickBesidePageZoomingOutIfNeeded } from "../helpers/workspace";
import { getVisiblePartOfPageFrame } from "../helpers/pageView";

test.use({
    collectionSpec: { name: "reader-tool-keeps-caret", languages: ["en"] },
});

const GROUP = ".bloom-translationGroup";
const LANG = "en";

/** Wait until the Leveled Reader tool reports this many words on the page being edited. */
async function waitForWordsOnPage(page: Page, count: number, why: string) {
    await expect(
        leveledReaderStat(page, "words-this-page"),
        `The Leveled Reader never counted ${count} words on the page ${why}.`,
    ).toHaveText(String(count), { timeout: slowed(15000) });
}

/**
 * Click in the box just after the `offset`th character of its text, the way a person clicks to put
 * the caret there.
 */
async function clickAfterCharacter(box: Locator, offset: number) {
    const position = await box.evaluate((element, characterOffset) => {
        const walker = element.ownerDocument.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
        );
        let remaining = characterOffset;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const length = (node as Text).length;
            if (remaining <= length) {
                const range = element.ownerDocument.createRange();
                range.setStart(node, remaining - 1);
                range.setEnd(node, remaining);
                const character = range.getBoundingClientRect();
                const box = element.getBoundingClientRect();
                return {
                    // Just inside the right-hand edge of the character, so the caret goes after it.
                    x: character.right - 1 - box.left,
                    y: character.top + character.height / 2 - box.top,
                };
            }
            remaining -= length;
        }
        throw new Error(
            `The box has fewer than ${characterOffset} characters.`,
        );
    }, offset);
    await box.click({ position });
}

/**
 * Click the dark area to the right of the page, inside the page's frame, level with the text box:
 * somewhere that is not text, and not part of the page. (There is little room on the left, and the
 * page may be scrolled, so the point is worked out from what the frame is actually showing.)
 *
 * At the nightly's window size an A5 page at 100% is as wide as its frame, so there is no dark area
 * beside it, and this zooms out for the click (clickBesidePageZoomingOutIfNeeded). The zoom is a
 * request to Bloom, not a click, so the text keeps the focus until the click beside the page takes
 * it.
 */
async function clickBesideThePage(page: Page, box: Locator) {
    await clickBesidePageZoomingOutIfNeeded(page, () =>
        clickBesideThePageIfThereIsRoom(page, box),
    );
}

/**
 * Click halfway between the page's right edge and the frame's visible right edge, level with the
 * part of the text box that is in view. Returns undefined once it has clicked, or, when that point
 * is not beside the page, why not.
 */
async function clickBesideThePageIfThereIsRoom(
    page: Page,
    box: Locator,
): Promise<string | undefined> {
    await expect(
        box,
        "test setup: the text should have the focus until the click beside the page",
    ).toBeFocused();
    const frameRect = await getVisiblePartOfPageFrame(page);
    const spot = await box.evaluate((element) => {
        const document = element.ownerDocument;
        const pageRect = element
            .closest(".bloom-page")!
            .getBoundingClientRect();
        const boxRect = element.getBoundingClientRect();
        // clientWidth leaves out the frame's scroll bar.
        const visibleRight = document.documentElement.clientWidth;
        const x = (pageRect.right + visibleRight) / 2;
        // Level with the part of the box that is scrolled into view.
        const y =
            (Math.max(boxRect.top, 0) +
                Math.min(
                    boxRect.bottom,
                    document.documentElement.clientHeight,
                )) /
            2;
        const hit = document.elementFromPoint(x, y);
        let lands: string;
        if (!hit) lands = "nothing";
        else if (hit.closest(".bloom-page")) lands = "the page";
        else lands = "beside the page";
        return { x, y, lands, room: visibleRight - pageRect.right };
    });
    if (spot.lands !== "beside the page")
        return `A click beside the page would land on ${spot.lands} (with ${spot.room}px beside the page).`;
    await page.mouse.click(frameRect.x + spot.x, frameRect.y + spot.y);
    return undefined;
}

/**
 * Click the Leveled Reader's "words on this page" count, which does nothing: a click in the
 * toolbox that takes the focus out of the page altogether.
 */
async function clickInTheToolbox(page: Page) {
    await leveledReaderStat(page, "words-this-page").click();
}

/**
 * Type in a text box with the Leveled Reader tool open, click away with `clickAway`, click back into
 * the middle of the text, type, and check that the caret stays where the click put it.
 */
async function typeClickAwayAndBack(
    page: Page,
    clickAway: (page: Page, box: Locator) => Promise<void>,
) {
    await makeLeveledBookWithTextPage(page);

    const box = await clickInGroup(page, GROUP, LANG);
    // Real key presses, not one insertion: the markup pass is started by keyup.
    await page.keyboard.type("one two three four five");
    await expect(box).toHaveText("one two three four five");
    await waitForWordsOnPage(page, 5, "after the first typing");
    expect(
        await getCaretOffset(box),
        "test setup: the caret should be at the end of the typing",
    ).toBe(23);

    await clickAway(page, box);
    await expect(
        box,
        "Clicking away from the text should take the focus out of it.",
    ).not.toBeFocused();

    // Put the caret just after "two".
    await clickAfterCharacter(box, 7);
    await expect(box).toBeFocused();
    expect(
        await getCaretOffset(box),
        "test setup: the click should put the caret just after 'two'",
    ).toBe(7);

    await page.keyboard.type(" six");
    await expect(box).toHaveText("one two six three four five");
    await waitForWordsOnPage(page, 6, "after typing ' six' in the middle");

    expect(
        await getCaretOffset(box),
        "Once the Leveled Reader had marked up the text, the caret should still be just after " +
            "the ' six' that was typed, not back where it was before the click away.",
    ).toBe(11);
    await page.keyboard.type("Z");
    await expect(
        box,
        "The next character typed should go where the caret was put.",
    ).toHaveText("one two sixZ three four five");
}

/**
 * Take the focus away from the box's window, or give it back, as switching to another program and
 * back (Alt+Tab) does.
 *
 * A test cannot really switch programs without taking the developer's foreground, and Playwright
 * makes the pages it drives behave as if their window always had the focus anyway. So this does to
 * the text box what the browser does when its window loses the focus, as logged in a running Bloom:
 * the box stays the page's active element and keeps its selection, it gets blur, focusout and (the
 * one CKEditor listens for) DOMFocusOut, and while those run the document already reports that it
 * does not have the focus. Coming back, it gets focus, focusin and DOMFocusIn, and the document has
 * the focus again.
 */
async function setWindowFocus(box: Locator, hasFocus: boolean) {
    await box.evaluate((element, focused) => {
        const document = element.ownerDocument;
        // An own property hides Document.prototype.hasFocus; deleting it shows the real one again.
        if (focused)
            delete (document as unknown as { hasFocus?: () => boolean })
                .hasFocus;
        else document.hasFocus = () => false;
        // blur and focus don't bubble; the others do.
        const events = focused
            ? ["focus", "focusin", "DOMFocusIn"]
            : ["blur", "focusout", "DOMFocusOut"];
        events.forEach((type, index) =>
            element.dispatchEvent(new FocusEvent(type, { bubbles: index > 0 })),
        );
    }, hasFocus);
}

type CaretNodeHolder = HTMLElement & {
    caretNodeBeforeLeaving?: Node;
    bloomCkEditor: { _: { savedSelection?: unknown } };
};

test("switching to another program and back leaves the caret where it was (BL-16916)", async ({
    page,
}) => {
    await makeLeveledBookWithTextPage(page);

    // The text in the card's screenshot: a paragraph of three sentences, a blank line, and another
    // paragraph.
    const box = await clickInGroup(page, GROUP, LANG);
    const first =
        "First sentence goes like this. And the second one is similar. And the third is quite different.";
    const second = "Another paragraph.";
    await page.keyboard.type(first);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.type(second);
    await expect(box).toHaveText(first + second);
    await waitForWordsOnPage(page, 19, "after the typing");

    // Put the caret just after "this.", in the middle of the first paragraph.
    const afterThis = "First sentence goes like this.".length;
    await clickAfterCharacter(box, afterThis);
    await expect(box).toBeFocused();
    expect(
        await getCaretOffset(box),
        "test setup: the click should put the caret just after 'this.'",
    ).toBe(afterThis);

    await box.evaluate((element) => {
        (element as CaretNodeHolder).caretNodeBeforeLeaving =
            element.ownerDocument.getSelection()!.focusNode!;
    });
    await setWindowFocus(box, false);
    // The blank line is what makes the difference: the browser holds it as <p><br></p>, which
    // CKEditor reports as <p>&nbsp;</p>, and that difference makes the Leveled Reader replace the
    // box's content with CKEditor's version when the box loses the focus. CKEditor meanwhile keeps
    // a copy of the selection, to put back when the focus returns.
    expect(
        await box.evaluate((element) => {
            const holder = element as CaretNodeHolder;
            return {
                caretNodeReplaced: !holder.caretNodeBeforeLeaving!.isConnected,
                selectionKept: !!holder.bloomCkEditor._.savedSelection,
            };
        }),
        "test setup: leaving the window should replace the text the caret was in, and CKEditor should keep the selection",
    ).toEqual({ caretNodeReplaced: true, selectionKept: true });
    await setWindowFocus(box, true);

    expect(
        await getCaretOffset(box),
        "Coming back to Bloom should leave the caret where it was, just after 'this.', not at " +
            "the end of the paragraph.",
    ).toBe(afterThis);
    await page.keyboard.type("Z");
    await expect(
        box,
        "The next character typed should go where the caret was.",
    ).toHaveText(first.replace("this.", "this.Z") + second);
});

test("clicking beside the page and back into the text does not make the caret jump (BL-16916)", async ({
    page,
}) => {
    await typeClickAwayAndBack(page, clickBesideThePage);
});

test("clicking in the toolbox and back into the text does not make the caret jump (BL-16916)", async ({
    page,
}) => {
    await typeClickAwayAndBack(page, clickInTheToolbox);
});
