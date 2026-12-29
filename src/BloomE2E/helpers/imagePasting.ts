// The five ways a person pastes a picture onto a page's picture area (its bloom-canvas), and what
// the canvas holds afterwards. "Image Pasting" (Test Case ID 269) names them:
//
// 1. Ctrl+V.
// 2. The Paste button on the Edit tab's top bar.
// 3. A right-click on the background image, then Paste image on the menu that opens.
// 4. The "..." menu of the selected background image, then Paste image.
// 5. The Paste image button on the selected background image's toolbar.
//
// Methods 1 and 2 go through CanvasElementClipboard.pasteImageFromClipboard, which decides where
// the picture goes from what the canvas holds and what is selected. Methods 3 to 5 act on the
// picture whose menu or toolbar they are on (doImageCommand "paste" in canvasControlRegistry.ts).
//
// The picture goes on Bloom's clipboard (helpers/clipboard.ts). Ctrl+V is a real key press: Bloom's
// keydown handler asks its C# for the clipboard, so the Windows clipboard plays no part.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";
import { editablePageFrame } from "./bookMaking";
import {
    clickCanvasElementMenuItem,
    getRect,
    selectCanvasElementAt,
    waitForCanvasElementToolbar,
} from "./canvasElements";
import { copyToClipboard } from "./clipboard";
import { readImageFileSize, type IPixelSize } from "./images";
import { pressKey } from "./keys";
import { realClickAt } from "./realClick";
import { getVisiblePartOfPageFrame } from "./pageView";
import { getSizeOfPageBeingEdited, getZoom, withZoom } from "./workspace";
import { slowed } from "../fixtures/slowMode";

/** The five ways of pasting a picture, in the order the manual case numbers them. */
export const kPasteMethods = [
    "Ctrl+V",
    "the top bar's Paste button",
    "the background image's right-click menu",
    "the background image's ... menu",
    "the background image's toolbar button",
] as const;
export type PasteMethod = (typeof kPasteMethods)[number];

/** The methods that work with nothing selected (methods 1 and 2). */
export const kPasteMethodsWithoutSelection: PasteMethod[] = [
    "Ctrl+V",
    "the top bar's Paste button",
];

/** The methods that act on the selected background image (methods 3 to 5). */
export const kPasteMethodsOnBackground: PasteMethod[] = [
    "the background image's right-click menu",
    "the background image's ... menu",
    "the background image's toolbar button",
];

/** The Paste image command on a picture's menus and toolbar, by its localization id. */
export const kPasteImageCommand = "EditTab.Image.PasteImage";
/** The Copy image command on a picture's menus, by its localization id. */
export const kCopyImageCommand = "EditTab.Image.CopyImage";
/** The Delete command on a canvas element's menu, by its localization id. */
export const kDeleteCommand = "Common.Delete";

const kFixtureImages = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);

/** A picture the tests paste, and its size in pixels, which tells it apart on the page. */
export interface ITestPicture {
    path: string;
    size: IPixelSize;
}

function testPicture(fileName: string): ITestPicture {
    const path = Path.join(kFixtureImages, fileName);
    return { path, size: readImageFileSize(path) };
}

/** The first picture the tests paste. */
export const kBird = testPicture("bird.png");
/** A second picture, of another size, for pasting over the first. */
export const kHouse = testPicture("house-landscape.png");

/**
 * The picture area that a paste with nothing selected goes to: the first bloom-canvas on the page
 * being edited (getActiveOrFirstBloomCanvasOnPage in CanvasElementManager.ts). On an interior
 * Canvas page and on a front cover it is the page's only one.
 */
export function pictureCanvas(page: Page): Locator {
    return editablePageFrame(page).locator(".bloom-page .bloom-canvas").first();
}

/** The background image of the picture area: the canvas element that fills it. */
export function backgroundImage(page: Page): Locator {
    return pictureCanvas(page)
        .locator(".bloom-canvas-element.bloom-backgroundImage")
        .first();
}

/** The canvas elements on the picture area besides its background image. */
export function overlays(page: Page): Locator {
    return pictureCanvas(page).locator(
        ".bloom-canvas-element:not(.bloom-backgroundImage)",
    );
}

/** What the background image shows, read from the page. */
export interface IBackgroundShown {
    /** The file name in its src, without any query; "placeHolder.png" while it is empty. */
    fileName: string;
    /** True while it shows the placeholder, which is how Bloom draws an empty picture. */
    isPlaceholder: boolean;
    /** The size of the picture file the browser loaded; 0 x 0 until it has loaded one. */
    natural: IPixelSize;
}

/** What the background image of the picture area shows. */
export async function readBackground(page: Page): Promise<IBackgroundShown> {
    const img = backgroundImage(page).locator("img").first();
    await img.waitFor({ state: "attached", timeout: slowed(30000) });
    return img.evaluate((element) => {
        const image = element as HTMLImageElement;
        const src = (image.getAttribute("src") ?? "").split("?")[0];
        const fileName = decodeURIComponent(src.split("/").pop() ?? src);
        return {
            fileName,
            // As isPlaceHolderImage in bloomImages.ts decides it.
            isPlaceholder: src.trim() === "" || /placeholder/i.test(fileName),
            natural:
                image.complete && image.naturalWidth > 0
                    ? { width: image.naturalWidth, height: image.naturalHeight }
                    : { width: 0, height: 0 },
        };
    });
}

/**
 * Wait until the background image shows `picture`, which it does once it has loaded a file of the
 * picture's size, and fail with a message that names `what` if it never does. Returns the file name
 * Bloom gave the picture in the book.
 */
export async function expectBackgroundShows(
    page: Page,
    picture: ITestPicture,
    what: string,
): Promise<string> {
    await expect
        .poll(async () => (await readBackground(page)).natural, {
            timeout: slowed(60000),
            message: `${what}: the background image never showed ${Path.basename(picture.path)}.`,
        })
        .toEqual(picture.size);
    return (await readBackground(page)).fileName;
}

/** Wait until the background image is empty again (shows the placeholder). */
export async function expectBackgroundEmpty(
    page: Page,
    what: string,
): Promise<void> {
    await expect
        .poll(async () => (await readBackground(page)).isPlaceholder, {
            timeout: slowed(30000),
            message: `${what}: the background image did not go back to being empty.`,
        })
        .toBe(true);
}

/**
 * Select the background image by clicking it, the way a person does, and wait until Bloom marks
 * it selected and shows its toolbar.
 */
export async function selectBackgroundImage(page: Page): Promise<void> {
    await selectCanvasElementAt(backgroundImage(page), "the background image");
    await waitForCanvasElementToolbar(page);
}

/** The selected element's Paste image button, on the toolbar Bloom shows beside it. */
export function toolbarPasteImageButton(page: Page): Locator {
    return editablePageFrame(page).locator(
        '#canvas-element-context-controls [data-testid="toolbar-pasteImage"]',
    );
}

/** The top bar's Paste button. */
export function topBarPasteButton(page: Page): Locator {
    return page.getByTestId("paste-button");
}

/**
 * Right-click the middle of the background image, as a person does to get its menu, and wait for
 * the menu. Bloom selects the background image as it opens the menu (onMouseDown in
 * CanvasElementPointerInteractions.ts).
 */
export async function rightClickBackgroundImage(page: Page): Promise<void> {
    const rect = await getRect(backgroundImage(page), "the background image");
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.click(x, y, { button: "right" });
    await editablePageFrame(page)
        .locator(".MuiMenu-list:visible")
        .first()
        .waitFor({ state: "visible", timeout: slowed(30000) });
}

/**
 * Leave nothing selected, the way a person does: by clicking outside the page, in the space between
 * it and the toolbox or, in a window too narrow for that, below it. A click in the
 * page's own margin is not enough on a custom cover, whose canvas covers the whole page, so that
 * click selects the background image. Bloom clears the selection on any click in the page's
 * document outside a canvas and its controls (CanvasElementClickOutside.ts). Waits until nothing
 * is selected.
 *
 * When the page at its zoom is as wide as its frame or wider, the page fills the frame's document
 * and there is no room beside or below it. The nightly's window is that narrow for an A5 page at
 * 100% once the toolbox is open beside the side strip at the right. A person then zooms out to make
 * room, so this does that for the click, and puts the zoom back afterwards.
 */
export async function clearSelectionBesidePage(page: Page): Promise<void> {
    const noRoom = await clickBesidePageIfThereIsRoom(page);
    if (noRoom) {
        const zoom = await getZoom(page);
        const frameWidth = (await getVisiblePartOfPageFrame(page)).width;
        const pageWidth = (await getSizeOfPageBeingEdited(page)).width;
        // Room for the frame's vertical scroll bar and a gap of at least 15px on each side.
        const fittingZoom =
            Math.floor((zoom.zoom * (frameWidth - 50)) / pageWidth / 10) * 10;
        if (fittingZoom < zoom.minZoom || fittingZoom >= zoom.zoom)
            throw new Error(
                `${noRoom} Zooming out from ${zoom.zoom}% to ${fittingZoom}% would not make room ` +
                    `(Bloom's smallest zoom is ${zoom.minZoom}%).`,
            );
        await withZoom(page, fittingZoom, async () => {
            const stillNoRoom = await clickBesidePageIfThereIsRoom(page);
            if (stillNoRoom)
                throw new Error(`At ${fittingZoom}%: ${stillNoRoom}`);
        });
    }
    await expect(
        editablePageFrame(page).locator(
            '.bloom-canvas-element[data-bloom-active="true"]',
        ),
        "Clicking beside the page left a canvas element selected.",
    ).toHaveCount(0, { timeout: slowed(15000) });
}

/**
 * Click in the page frame outside the page, in the space between it and the toolbox or, in a
 * window too narrow for that, below it. Returns undefined once it has clicked, or, when there is
 * no room for the click at all, why not.
 */
async function clickBesidePageIfThereIsRoom(
    page: Page,
): Promise<string | undefined> {
    const bloomPage = editablePageFrame(page).locator(".bloom-page").first();
    const frameBox = await getVisiblePartOfPageFrame(page);
    let rect = await getRect(bloomPage, "the page being edited");
    // Leave room for the frame's vertical scroll bar on the right.
    const roomOnRight =
        frameBox.x + frameBox.width - 20 - (rect.x + rect.width);
    if (roomOnRight >= 10) {
        await realClickAt(
            page,
            rect.x + rect.width + roomOnRight / 2,
            rect.y + rect.height / 2,
        );
        return undefined;
    }
    // Not above the page: the controls there (.above-page-control-container) keep the
    // selection on purpose. Below it, with the page scrolled to its end.
    await bloomPage.evaluate((el) =>
        el.ownerDocument.defaultView!.scrollTo(
            0,
            el.ownerDocument.body.scrollHeight,
        ),
    );
    rect = await getRect(bloomPage, "the page being edited");
    const roomBelow =
        frameBox.y + frameBox.height - 20 - (rect.y + rect.height);
    if (roomBelow < 10)
        return (
            `There is no room to click outside the page: ${roomOnRight}px beside it and ` +
            `${roomBelow}px below it.`
        );
    await realClickAt(page, rect.x + 10, rect.y + rect.height + roomBelow / 2);
    return undefined;
}

/**
 * Put `picture` on Bloom's clipboard and paste it by `method`. Methods 1 and 2 are used with
 * nothing selected, as the case's "Specific Case 2" means them; methods 3 to 5 select the
 * background image first, which they need. Returns once the paste has been asked for; what it
 * should do is the caller's question.
 */
export async function pastePicture(
    page: Page,
    picture: ITestPicture,
    method: PasteMethod,
): Promise<void> {
    await copyToClipboard(page, { picture: picture.path });
    switch (method) {
        case "Ctrl+V":
            await clearSelectionBesidePage(page);
            await pressKey(page, "Control+v");
            return;
        case "the top bar's Paste button": {
            await clearSelectionBesidePage(page);
            const button = topBarPasteButton(page);
            await expect(
                button,
                "The top bar's Paste button is not enabled, with a picture on the clipboard.",
            ).toBeEnabled({ timeout: slowed(30000) });
            await button.click();
            return;
        }
        case "the background image's right-click menu":
            await rightClickBackgroundImage(page);
            await clickCanvasElementMenuItem(page, kPasteImageCommand);
            return;
        case "the background image's ... menu":
            await selectBackgroundImage(page);
            await clickCanvasElementMenuItem(page, kPasteImageCommand);
            return;
        case "the background image's toolbar button":
            await selectBackgroundImage(page);
            await toolbarPasteImageButton(page).click();
            return;
    }
}
