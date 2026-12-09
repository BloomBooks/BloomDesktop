// Checks that a text block that starts with an inline image keeps its text beside the picture when
// the block loses the focus and gets it back, as it does when the person switches to another
// program and comes back to Bloom (BL-17418).
//
// When a page opens, Bloom focuses a text box for the person (focusTextBoxOnNewPage in
// bloomEditing.ts). In a box whose first child is a picture, which is contenteditable=false, the
// browser puts the caret in the box itself, before the picture, and not in the text. Clicking the
// picture does not move the caret (setupInlineImageInteractions cancels that mousedown). After the
// picture has been dragged, when the box gets the focus again, CKEditor puts its filling
// character, a zero-width space, at the caret, in a text node of its own at the start of the box.
// (Without the drag, the same blur and focus leave the box as it was.) That text makes a line before the
// paragraph, so the text starts a line below the top of the picture, and text the person types
// next goes into that node, ahead of the picture.
//
// Windows' own switch to another program cannot be driven here: with Playwright attached over
// CDP, the page keeps the focus when Bloom's window is deactivated. So the test blurs the box and
// focuses it again, which gives CKEditor the same focus event that reactivating the window does,
// with the caret where the page left it.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    addInlineImage,
    changeInlineImagePicture,
    dragInlineImageDown,
    dragInlineImageToDock,
    dragInlineImageUp,
    scrollBlockToTop,
} from "../helpers/inlineImages";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "inline-images-refocus", languages: ["en"] },
});

// The only translation group on a Just Text page, and the collection's one language.
const BLOCK = ".bloom-translationGroup";
const LANG = "en";

// Several lines, so that the first ones wrap beside the picture.
const TEXT =
    "Once upon a time, there was a sweet little girl loved by everyone who met her, but most of " +
    "all by her grandmother. The old woman adored her so much that she made her a small red " +
    "velvet hood. It suited her perfectly, and from that day on, everyone called her Little Red " +
    "Riding Hood.";

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

const block = (page: Page) =>
    editablePageFrame(page)
        .locator(`${BLOCK} .bloom-editable[lang="${LANG}"]`)
        .first();

// What the start of the block holds: the kinds of its first two child nodes, how far the first
// paragraph starts below the top of the picture, and whether the block has the focus.
async function readStartOfBlock(page: Page): Promise<{
    firstNodes: string[];
    textStartsBelowPicturePx: number;
    blockHasFocus: boolean;
}> {
    return block(page).evaluate((editable: HTMLElement) => {
        const describe = (node: ChildNode) =>
            node.nodeType === Node.TEXT_NODE
                ? `text ${JSON.stringify((node as Text).data)}`
                : `${(node as Element).tagName.toLowerCase()}${
                      (node as Element).classList.contains("bloom-inlineImage")
                          ? " (picture)"
                          : ""
                  }`;
        const picture = editable.querySelector(".bloom-inlineImage")!;
        const paragraph = editable.querySelector("p")!;
        return {
            firstNodes: Array.from(editable.childNodes)
                .slice(0, 2)
                .map(describe),
            textStartsBelowPicturePx: Math.round(
                paragraph.getBoundingClientRect().top -
                    picture.getBoundingClientRect().top,
            ),
            blockHasFocus: editable.ownerDocument.activeElement === editable,
        };
    });
}

test("text beside a picture stays beside it when the block gets the focus back (BL-17418)", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await typeInGroup(page, BLOCK, LANG, TEXT);
    const id = await addInlineImage(page, BLOCK, LANG);
    await changeInlineImagePicture(
        page,
        BLOCK,
        LANG,
        id,
        fixtureImage("house-landscape.png"),
    );
    await scrollBlockToTop(page, BLOCK, LANG);
    await dragInlineImageToDock(page, BLOCK, LANG, id, "left");

    // Open the page again, as a person does, so that the caret is wherever the page puts it
    // and not at the end of the text typed above.
    const [firstPage] = await getPages(page);
    await goToPage(page, firstPage.id);
    await goToPage(page, contentPage.id);
    await scrollBlockToTop(page, BLOCK, LANG);

    // Sanity check: the page opened with the block focused, the picture first, and the text
    // starting level with the top of the picture.
    const before = await readStartOfBlock(page);
    expect(before.blockHasFocus).toBe(true);
    expect(before.firstNodes).toEqual(["div (picture)", "p"]);
    expect(before.textStartsBelowPicturePx).toBe(0);

    // The card's steps: move the picture a little down, then back up.
    expect(
        await dragInlineImageDown(page, BLOCK, LANG, id, 30),
    ).toBeGreaterThan(0);
    expect(await dragInlineImageUp(page, BLOCK, LANG, id, 60)).toBe(0);

    // THE ACTION UNDER TEST: the block loses the focus and gets it back, as when the person
    // switches to another program and returns to Bloom.
    await block(page).evaluate((editable: HTMLElement) => editable.blur());
    await block(page).evaluate((editable: HTMLElement) => editable.focus());

    const after = await readStartOfBlock(page);
    expect(after.blockHasFocus).toBe(true);
    expect(
        after.firstNodes,
        "Something was put in the block ahead of the picture when the block got the focus back.",
    ).toEqual(["div (picture)", "p"]);
    expect(
        after.textStartsBelowPicturePx,
        "The text no longer starts level with the top of the picture: a blank line came before it.",
    ).toBe(0);
});
