// Undo of two everyday edits in a text box, made with the keys a person uses for them [Test Case ID 380]:
// Ctrl+A then Ctrl+X cuts the whole text, and Ctrl+Z brings it back; a double-clicked word made
// underlined with Ctrl+U loses the underline again on Ctrl+Z.
//
// The manual case does this on page 1 of a book made from the sample shell "The Moon and the Cap",
// whose text there is "All of us went to the fun fair.". What it checks is the undo, not the
// shell, so this test types that sentence into a Basic Book page instead of downloading the shell.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { pressKey, typeWithKeys } from "../helpers/keys";
import { getTextRunFormatting } from "../helpers/selectionToolbar";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "undo-cut-and-underline", languages: ["en"] },
});

// The page's one text box, in English.
const TEXT_BOX = ".bloom-translationGroup";
const SENTENCE = "All of us went to the fun fair.";

test("Ctrl+Z puts back text cut with Ctrl+X, and takes off an underline added with Ctrl+U [Test Case ID 380]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);

    const box = await clickInGroup(page, TEXT_BOX, "en");
    await typeWithKeys(page, SENTENCE);
    await expect(box).toHaveText(SENTENCE);

    // Select everything in the box and cut it.
    await pressKey(page, "Control+a");
    await expect
        .poll(
            () =>
                editablePageFrame(page).evaluate(
                    () => document.getSelection()?.toString() ?? "",
                ),
            { message: "Ctrl+A did not select the whole text of the box." },
        )
        .toBe(SENTENCE);
    await pressKey(page, "Control+x");
    await expect(box, "Ctrl+X did not remove the selected text.").toHaveText(
        "",
    );

    // Undo the cut.
    await pressKey(page, "Control+z");
    await expect(
        box,
        "Ctrl+Z did not put back the text that Ctrl+X cut.",
    ).toHaveText(SENTENCE);

    // Double-click the word "fair" and underline it.
    expect((await getTextRunFormatting(box, "fair")).underline).toBe(false);
    await doubleClickWord(page, box, "fair");
    await expect
        .poll(
            () =>
                editablePageFrame(page).evaluate(() =>
                    (document.getSelection()?.toString() ?? "").trim(),
                ),
            { message: "Double-clicking did not select the word." },
        )
        .toBe("fair");
    await pressKey(page, "Control+u");
    await expect
        .poll(async () => (await getTextRunFormatting(box, "fair")).underline, {
            message: 'Ctrl+U did not underline "fair".',
        })
        .toBe(true);
    // Only the word is underlined, not the rest of the sentence.
    expect((await getTextRunFormatting(box, "All of us")).underline).toBe(
        false,
    );

    // Undo the underline: the word is plain again, and the text is unchanged.
    await pressKey(page, "Control+z");
    await expect
        .poll(async () => (await getTextRunFormatting(box, "fair")).underline, {
            message: 'Ctrl+Z did not take the underline off "fair".',
        })
        .toBe(false);
    await expect(box).toHaveText(SENTENCE);
    expect(await box.locator("u").count()).toBe(0);
});

/**
 * Double-click the middle of the first occurrence of `word` in a text box of the page being edited,
 * with a real mouse, as a person does to select a word.
 */
async function doubleClickWord(
    page: Page,
    box: Locator,
    word: string,
): Promise<void> {
    const rect = await box.evaluate((element, wanted) => {
        const walker = element.ownerDocument.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
        );
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const at = node.textContent?.indexOf(wanted) ?? -1;
            if (at < 0) continue;
            const range = element.ownerDocument.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + wanted.length);
            const r = range.getBoundingClientRect();
            return { x: r.left, y: r.top, width: r.width, height: r.height };
        }
        return null;
    }, word);
    if (!rect)
        throw new Error(
            `The box does not hold "${word}". Its text is "${await box.innerText()}".`,
        );
    const frameBox = await editablePageFrame(page)
        .frameElement()
        .then((frameElement) => frameElement.boundingBox());
    if (!frameBox) throw new Error("The page frame is not showing.");
    const x = frameBox.x + rect.x + rect.width / 2;
    const y = frameBox.y + rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.dblclick(x, y);
}
