// Checks what cutting a text block in half in Change Layout mode does to a picture placed low in
// the block.
//
// Origami (the code behind Change Layout mode) changes the shape of a block without changing the
// template or the page size: splitting a section leaves the text with part of the height it had.
// The picture's offset down the block was measured for the taller block, which is the same
// problem that inline-images-page-size.spec.ts and inline-images-change-layout.spec.ts test, and
// this way of causing it needs no dialog at all.
//
// Bloom saves nothing about the page while the person is arranging boxes. When they leave Change
// Layout mode, origami saves the page and asks Bloom to rebuild it
// (changeLayoutModeToggleClickHandler posts common/saveChangesAndRethinkPageEvent). So the code
// that measures the picture again when the page is set up is what has to fix the offset, and
// origami does not need to call it itself. This test checks that.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    addInlineImage,
    changeInlineImagePicture,
    dragInlineImageDown,
    dragInlineImageToDock,
    getBlockLineHeightPx,
    getBlockScrollOverflowPx,
    getInlineImage,
    getInlineImageRects,
    getRoomBelowInlineImagePx,
    scrollBlockToTop,
} from "../helpers/inlineImages";
import { setChangeLayoutMode, splitSection } from "../helpers/origami";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "inline-images-origami", languages: ["en"] },
});

test.describe.configure({ mode: "serial" });

const BLOCK = ".bloom-translationGroup";
const LANG = "en";

// Short enough that the shorter block left by the split can still hold all of it. With more
// text, the block overflows after the split whatever the picture does, because it has half the
// height and the same text, and then the overflow this test checks says nothing about the
// picture's offset. Plain text of that length overflows the same way, so that would be how Bloom
// already handles a split and not a problem with inline images.
const TEXT =
    "The kingfisher waits on the branch above the pool, still enough that the water forgets it " +
    "is there. It watches the shadows move under the surface.";

const fixtureImage = (name: string) =>
    Path.resolve(
        Path.dirname(fileURLToPath(import.meta.url)),
        "..",
        "fixtures",
        "images",
        name,
    );

let imageId: string;

/** Reads where the picture sits, for comparing before and after the split. */
const wherePictureSits = async (page: Page) => {
    const image = await getInlineImage(page, BLOCK, LANG, imageId);
    const rects = await getInlineImageRects(page, BLOCK, LANG, imageId);
    return {
        dock: image.dock,
        offsetPx: image.offsetPx,
        widthPercent: image.widthPercent,
        roomBelowPx: await getRoomBelowInlineImagePx(
            page,
            BLOCK,
            LANG,
            imageId,
        ),
        overflowPx: await getBlockScrollOverflowPx(page, BLOCK, LANG),
        lineHeightPx: await getBlockLineHeightPx(page, BLOCK, LANG),
        pictureTopInBlockPx: rects.picture.y - rects.block.y,
        blockHeightPx: rects.block.height,
        blockWidthPx: rects.block.width,
    };
};

/**
 * Makes a page with the picture in the full-width band, dragged as far down the text as it will
 * go, so that a shorter block could not hold it at that offset. Returns the page's id.
 */
const makePageWithAPictureLowInItsText = async (
    page: Page,
    title: string,
): Promise<string> => {
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", title);
    await addPage(page, "Just Text");
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    await typeInGroup(page, BLOCK, LANG, TEXT);

    imageId = await addInlineImage(page, BLOCK, LANG);
    await changeInlineImagePicture(
        page,
        BLOCK,
        LANG,
        imageId,
        fixtureImage("bird.png"),
    );
    await scrollBlockToTop(page, BLOCK, LANG);
    await dragInlineImageToDock(page, BLOCK, LANG, imageId, "middle");
    const roomAtStartPx = await getRoomBelowInlineImagePx(
        page,
        BLOCK,
        LANG,
        imageId,
    );
    await dragInlineImageDown(
        page,
        BLOCK,
        LANG,
        imageId,
        Math.max(
            40,
            roomAtStartPx - (await getBlockLineHeightPx(page, BLOCK, LANG)),
        ),
    );
    return contentPage.id;
};

test("a picture survives having its block cut in half in Change Layout mode [Test Case ID 815]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makePageWithAPictureLowInItsText(page, "Inline Images Origami");

    const before = await wherePictureSits(page);
    expect(
        before.overflowPx,
        "The block already held more text than it could show before the layout was changed.",
    ).toBeLessThanOrEqual(0);

    // The action under test: split the text block's section in two, which leaves the text in the
    // lower half of the height it had. Bloom saves nothing about the page until the person leaves
    // Change Layout mode. Then origami saves the page and asks Bloom to rebuild it, so the code
    // that measures the picture again when the page is set up has to fix the offset.
    await setChangeLayoutMode(page, true);
    await splitSection(page, "top");
    await setChangeLayoutMode(page, false);

    const after = await wherePictureSits(page);
    expect(
        after.widthPercent,
        "The picture did not survive the split at all.",
    ).toBeGreaterThan(0);
    expect(
        after.blockHeightPx,
        "The split did not shorten the block, so this test is not measuring what it means to.",
    ).toBeLessThan(before.blockHeightPx - 10);
    expect(
        after.overflowPx,
        `Splitting the block pushed ${Math.round(after.overflowPx)}px of text -- about ` +
            `${(after.overflowPx / after.lineHeightPx).toFixed(1)} lines -- off the end of it, ` +
            `which no drag could have done. The offset is ${Math.round(after.offsetPx)}px, ` +
            `measured when the block was ${Math.round(before.blockHeightPx)}px tall, and the ` +
            `block is now ${Math.round(after.blockHeightPx)}px tall.`,
    ).toBeLessThanOrEqual(0);
    expect(
        after.pictureTopInBlockPx,
        `Splitting the block put the top of the picture ${Math.round(after.pictureTopInBlockPx)}px ` +
            `down a block only ${Math.round(after.blockHeightPx)}px tall.`,
    ).toBeLessThan(after.blockHeightPx);
});
