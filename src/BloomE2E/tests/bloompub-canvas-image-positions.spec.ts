// Pictures put on a page's picture as canvas elements stay where the author put them when the book
// is published: the BloomPUB preview shows each page's background picture, and every picture over
// it, in the same place on the page as the Edit tab does.
//
// Automates the manual test "Positioning of image canvas elements when published" (Test Case ID
// 707).
//
// The case does this on two kinds of page: a "Just an Image" page, whose picture is expanded to
// fill its space before anything goes on it, and a Canvas page. Each gets one picture element,
// three duplicates of it, and the duplicates moved to places of their own. The Canvas tool is then
// turned off, as the case has it, before the book is published.
//
// "Properly positioned" is checked by comparing where each picture is drawn on the page, in the
// preview and in Edit, relative to the page itself (getPageLayout), and which picture file each
// one shows.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    clickCanvasElementMenuItem,
    dragCanvasElementBy,
    dragPaletteItemOntoCanvas,
    duplicateCanvasElement,
    getActiveCanvasElementRect,
    getCanvasElementCount,
    selectCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { expectNoOverlap } from "../helpers/geometry";
import { chooseImageFile } from "../helpers/images";
import {
    expectSameLayout,
    getCanvasPictureFiles,
    getPageLayout,
    type IPageLayout,
} from "../helpers/pageLayout";
import { getPageSize } from "../helpers/pageSize";
import {
    isPublishedNameOf,
    selectPublishDestination,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import { enableToolForBook, setToolTurnedOn } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "bloompub-canvas-image-positions",
        languages: ["en"],
        // Below Pro, Bloom will not publish a book whose author put a canvas element in it.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);

/** The canvas of a "Just an Image" page is its picture box, an ordinary bloom-canvas. */
const PICTURE_BOX = ".bloom-canvas";

/** A place on a canvas, as fractions of its width and height from its top left corner. */
interface IPlace {
    xFraction: number;
    yFraction: number;
}

/**
 * Where the picture element and its three duplicates end up on the "Just an Image" page, as the
 * centre of each: one in each quarter of the canvas, so that no two overlap and a misplaced one is
 * plain.
 */
const IMAGE_PAGE_PLACES: IPlace[] = [
    { xFraction: 0.27, yFraction: 0.25 },
    { xFraction: 0.73, yFraction: 0.25 },
    { xFraction: 0.27, yFraction: 0.75 },
    { xFraction: 0.73, yFraction: 0.75 },
];

/** The same on the Canvas page, which the case wants in other places: a diamond. */
const CANVAS_PAGE_PLACES: IPlace[] = [
    { xFraction: 0.5, yFraction: 0.2 },
    { xFraction: 0.2, yFraction: 0.5 },
    { xFraction: 0.8, yFraction: 0.5 },
    { xFraction: 0.5, yFraction: 0.8 },
];

/** How many pictures go over each page's background picture: one and its three duplicates. */
const PICTURES_OVER_BACKGROUND = 4;

/** "Expand image to fill space", in the background picture's menu. */
const FILL_SPACE = "EditTab.Toolbox.ComicTool.Options.FillSpace";

test("pictures placed over a page's picture are where the author put them in the BloomPUB preview [Test Case ID 707]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const book = await step(
        'Make a Basic Book with a "Just an Image" page and a Canvas page',
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            expect(
                await getPageSize(page),
                "test setup: a new Basic Book should have A5 portrait pages",
            ).toBe("A5Portrait");
            const imagePageId = await addPageAndGetId(page, "Just an Image");
            await goToPage(page, imagePageId);
            const canvasPageId = await addPageAndGetId(page, "Canvas");
            // The case opens the Canvas tool on the "Just an Image" page, whose picture box does
            // not open it when clicked; a person turns it on under the toolbox's "More...".
            await enableToolForBook(page, bookFolder, "canvas");
            return { imagePageId, canvasPageId };
        },
    );
    if (!book) throw new Error("The book was not made.");

    await step(
        'On the "Just an Image" page, choose a picture, expand it to fill the space, and put a picture and three duplicates over it',
        async () => {
            await goToPage(page, book.imagePageId);
            await chooseImageFile(
                page,
                Path.join(IMAGES, "house-landscape.png"),
            );
            await expandBackgroundPictureToFillSpace(page);
            await addPictureAndThreeMovedDuplicates(
                page,
                Path.join(IMAGES, "bird.png"),
                IMAGE_PAGE_PLACES,
                PICTURE_BOX,
            );
        },
    );

    await step(
        "On the Canvas page, do the same with different pictures in different places",
        async () => {
            await goToPage(page, book.canvasPageId);
            await chooseImageFile(page, Path.join(IMAGES, "blue-square.png"));
            await expandBackgroundPictureToFillSpace(page);
            await addPictureAndThreeMovedDuplicates(
                page,
                Path.join(IMAGES, "house-landscape.png"),
                CANVAS_PAGE_PLACES,
            );
        },
    );

    await step("Turn off the Canvas tool", async () => {
        await setToolTurnedOn(page, "canvas", false);
    });

    const inEdit = await step(
        "Note where each page's pictures are in Edit",
        async () => ({
            imagePage: await readPicturesInEdit(page, book.imagePageId),
            canvasPage: await readPicturesInEdit(page, book.canvasPageId),
        }),
    );
    if (!inEdit) throw new Error("The pages' layouts were not read.");

    const player = await step(
        "Publish the book as a BloomPUB and show it in the preview",
        async () => {
            await switchTab(page, "publish");
            await selectPublishDestination(page, "BloomPUB");
            return showBloomPubPreview(page);
        },
    );
    if (!player) throw new Error("The BloomPUB preview never opened.");

    await step(
        'See the "Just an Image" page\'s background picture with the four pictures where they were put',
        async () => {
            await expectPicturesAsInEdit(
                player,
                book.imagePageId,
                inEdit.imagePage,
                'the "Just an Image" page',
            );
        },
    );

    await step(
        "See the Canvas page's background picture with the four pictures where they were put",
        async () => {
            await expectPicturesAsInEdit(
                player,
                book.canvasPageId,
                inEdit.canvasPage,
                "the Canvas page",
            );
        },
    );
});

/**
 * Select the picture behind the canvas of the page being edited and choose "Expand image to fill
 * space" in its menu, then wait until the picture covers the whole canvas.
 */
async function expandBackgroundPictureToFillSpace(page: Page): Promise<void> {
    // The picture a page's canvas shows behind everything is its first canvas element.
    await selectCanvasElement(page, 0);
    await clickCanvasElementMenuItem(page, FILL_SPACE);
    const coversCanvas = () =>
        editablePageFrame(page)
            .locator(PICTURE_BOX)
            .first()
            .evaluate((canvasBox) => {
                const box = canvasBox.getBoundingClientRect();
                const picture = canvasBox
                    .querySelector(".bloom-canvas-element img")
                    ?.getBoundingClientRect();
                if (!picture) return false;
                return (
                    picture.left <= box.left + 1 &&
                    picture.top <= box.top + 1 &&
                    picture.right >= box.right - 1 &&
                    picture.bottom >= box.bottom - 1
                );
            });
    await expect
        .poll(coversCanvas, {
            timeout: slowed(30000),
            message:
                "After Expand image to fill space, the picture should cover the whole canvas.",
        })
        .toBe(true);
}

/**
 * Put a picture element on the canvas of the page being edited (the Canvas page's own, or the one
 * `onto` selects), choose `picture` for it, duplicate it three times, and move the four to
 * `places`.
 */
async function addPictureAndThreeMovedDuplicates(
    page: Page,
    picture: string,
    places: IPlace[],
    onto?: string,
): Promise<void> {
    const first = await dragPaletteItemOntoCanvas(
        page,
        "image",
        places[0],
        onto,
    );
    await chooseImageFile(page, picture, canvasElement(page, first));
    const canvasBox = await editablePageFrame(page)
        .locator(onto ?? '.bloom-canvas[data-tool-id="canvas"]')
        .first()
        .boundingBox();
    if (!canvasBox) throw new Error("The page's canvas has no on-screen box.");
    // Each duplicate lands on or near the element it copies, so it is moved away before the
    // next one is made.
    for (let copy = 1; copy < places.length; copy++) {
        await selectCanvasElement(page, first);
        const added = await duplicateCanvasElement(page);
        expect(
            await getCanvasElementCount(page),
            "test setup: duplicating a picture element should add exactly one element",
        ).toBe(added + 1);
        await selectCanvasElement(page, added);
        const now = await getActiveCanvasElementRect(page);
        await dragCanvasElementBy(
            page,
            canvasBox.x +
                canvasBox.width * places[copy].xFraction -
                (now.x + now.width / 2),
            canvasBox.y +
                canvasBox.height * places[copy].yFraction -
                (now.y + now.height / 2),
        );
    }
}

/** Where a page's pictures are, and which picture files they show. */
interface IPicturesOnPage {
    layout: IPageLayout;
    files: string[];
}

/**
 * Go to the page with id `pageId` in Edit and read where its pictures are and which files they
 * show, checking that it holds its background picture and four pictures in four separate places.
 */
async function readPicturesInEdit(
    page: Page,
    pageId: string,
): Promise<IPicturesOnPage> {
    await goToPage(page, pageId);
    const frame = editablePageFrame(page);
    await waitForPicturesToLoad(frame, pageId);
    // Bloom fits the background picture to its canvas once the picture has loaded, so read the
    // layout until two readings in a row agree.
    let layout = await getPageLayout(frame, pageId);
    await expect
        .poll(
            async () => {
                const previous = JSON.stringify(layout);
                layout = await getPageLayout(frame, pageId);
                return JSON.stringify(layout) === previous;
            },
            {
                timeout: slowed(30000),
                message: "The page's layout in Edit never stopped changing.",
            },
        )
        .toBe(true);
    const pictures = layout.items.filter((item) => item.isPicture);
    expect(
        pictures,
        "test setup: the page in Edit should hold its background picture and four pictures over it",
    ).toHaveLength(1 + PICTURES_OVER_BACKGROUND);
    // Leaving out the background picture, which every other picture is on.
    expectNoOverlap(
        pictures.slice(1).map((item) => ({ name: item.name, rect: item.rect })),
        "test setup: the four pictures over the background in Edit",
    );
    const files = await getCanvasPictureFiles(frame, pageId);
    expect(
        new Set(files).size,
        `test setup: the page in Edit should show two different pictures, but shows ${JSON.stringify(files)}`,
    ).toBe(2);
    return { layout, files };
}

/**
 * Turn the BloomPUB preview to the page with id `pageId` and check that it shows the same pictures,
 * in the same places on the page, as Edit did. `what` names the page in failure messages.
 */
async function expectPicturesAsInEdit(
    player: Frame,
    pageId: string,
    inEdit: IPicturesOnPage,
    what: string,
): Promise<void> {
    await showPreviewPage(player, pageId);
    await waitForPicturesToLoad(player, pageId);
    expectSameLayout(
        await getPageLayout(player, pageId),
        inEdit.layout,
        `The BloomPUB preview of ${what}`,
        "the Edit tab",
    );
    // A BloomPUB may carry a picture under a new name, once Bloom has resized or converted it for
    // the device (isPublishedNameOf). A cropped picture whose file another picture also shows is
    // given an unrelated name instead (ReallyCropImage in ImageUtils.cs). Here the only cropped
    // pictures are the two backgrounds, and no other picture shows either one's file: the
    // duplicates share their original's file, but are not cropped, and Bloom keeps a picture
    // chosen a second time as a file of its own.
    const shown = await getCanvasPictureFiles(player, pageId);
    expect(
        shown.length === inEdit.files.length &&
            shown.every((name, i) => isPublishedNameOf(name, inEdit.files[i])),
        `The BloomPUB preview of ${what} should show the same pictures as Edit, in the same ` +
            `order: it shows ${JSON.stringify(shown)}, and Edit ${JSON.stringify(inEdit.files)}.`,
    ).toBe(true);
}

/**
 * Wait until every picture on the page with id `pageId` in `frame` is there to be measured: each
 * <img> loaded, and each picture that a BloomPUB draws as its box's background-image given its
 * source (Bloom Player fills those in lazily, as their page comes near).
 */
async function waitForPicturesToLoad(
    frame: Frame,
    pageId: string,
): Promise<void> {
    await expect
        .poll(
            () =>
                frame.evaluate((id) => {
                    const bookPage = document.getElementById(id);
                    if (!bookPage) return [`(no page "${id}")`];
                    const images = [
                        ...bookPage.querySelectorAll<HTMLImageElement>(
                            ".bloom-canvas img",
                        ),
                    ];
                    const backgrounds = [
                        ...bookPage.querySelectorAll(
                            ".bloom-background-image-in-style-attr",
                        ),
                    ];
                    if (images.length + backgrounds.length === 0)
                        return ["(the page has no pictures)"];
                    return [
                        ...images.filter(
                            (picture) =>
                                !picture.complete || picture.naturalWidth === 0,
                        ),
                        ...backgrounds.filter(
                            (box) =>
                                !getComputedStyle(
                                    box,
                                ).backgroundImage.startsWith("url("),
                        ),
                    ].map((picture) => picture.outerHTML.slice(0, 200));
                }, pageId),
            {
                timeout: slowed(30000),
                message: `These pictures on page "${pageId}" never finished loading.`,
            },
        )
        .toEqual([]);
}
