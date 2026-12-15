// The front cover's picture is fitted again when typing in the title changes how much room the
// picture has, so that the cover never cuts part of the picture off (BL-17512).
//
// On the front cover the picture gets the height that the title leaves. A title that takes another
// line makes the picture's area (its bloom-canvas) shorter, and the bloom-canvas hides whatever of
// the picture lies outside it.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    clickInGroup,
    editablePageFrame,
    makeBookFromSourceBook,
} from "../helpers/bookMaking";
import { chooseImageFile, makeJpegFile } from "../helpers/images";
import { pressKey, typeWithKeys } from "../helpers/keys";
import { getPageSize, setPageSize } from "../helpers/pageSize";

test.use({
    collectionSpec: {
        name: "cover-picture-follows-title",
        languages: ["en"],
    },
});

/** Bloom makes a picture overhang each edge it reaches by about a pixel. */
const kOverhangPx = 2.5;

/** The heights of the front cover's picture and of the bloom-canvas that shows it, in CSS pixels. */
async function getCoverPictureHeights(
    page: Page,
): Promise<{ canvas: number; picture: number }> {
    return editablePageFrame(page)
        .locator(".bloom-page.outsideFrontCover .bloom-canvas")
        .first()
        .evaluate((canvas) => ({
            canvas: (canvas as HTMLElement).offsetHeight,
            picture: canvas.querySelector<HTMLElement>(
                ".bloom-canvas-element.bloom-backgroundImage",
            )!.offsetHeight,
        }));
}

// The shell's own cover picture is wide, so only on a landscape cover does its height decide its
// size. On a portrait cover it takes a tall picture.
for (const { layout, tallPicture } of [
    { layout: "A5Landscape", tallPicture: false },
    { layout: "A5Portrait", tallPicture: true },
]) {
    test(`typing a second title line on an ${layout} front cover leaves its whole picture showing`, async ({
        page,
    }, testInfo) => {
        await makeBookFromSourceBook(
            page,
            "Sample Shells",
            "The Moon and the Cap",
        );
        if ((await getPageSize(page)) !== layout) {
            await setPageSize(page, layout);
        }
        if (tallPicture) {
            const file = testInfo.outputPath("tall-picture.jpg");
            await makeJpegFile(page, file, 600, 1200);
            await chooseImageFile(
                page,
                file,
                editablePageFrame(page).locator(
                    ".bloom-page.outsideFrontCover",
                ),
            );
        }
        await expect
            .poll(async () => {
                const { canvas, picture } = await getCoverPictureHeights(page);
                return picture - canvas;
            }, "The picture fits before anything is typed.")
            .toBeLessThanOrEqual(kOverhangPx);
        const before = await getCoverPictureHeights(page);

        await clickInGroup(page, ".bookTitle", "en");
        await pressKey(page, "Control+End");
        await pressKey(page, "Enter");
        await typeWithKeys(page, "Another line of title");

        await expect
            .poll(
                async () => (await getCoverPictureHeights(page)).canvas,
                "The longer title leaves the picture less room.",
            )
            .toBeLessThan(before.canvas - 5);
        await expect
            .poll(async () => {
                const heights = await getCoverPictureHeights(page);
                return heights.picture - heights.canvas;
            }, "The picture is no taller than the room that the title leaves it.")
            .toBeLessThanOrEqual(kOverhangPx);
    });
}
