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
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "./bookMaking";
import {
    clickCanvasElementMenuItem,
    deleteCanvasElement,
    getRect,
    selectCanvasElementAt,
    waitForCanvasElementToolbar,
} from "./canvasElements";
import { copyToClipboard } from "./clipboard";
import { choosePageLayout } from "./customCover";
import { readImageFileSize, type IPixelSize } from "./images";
import { pressKey } from "./keys";
import { realClickAt } from "./realClick";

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
export type ClipboardPasteMethod = "Ctrl+V" | "the top bar's Paste button";
export const kPasteMethodsWithoutSelection: ClipboardPasteMethod[] = [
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
    await img.waitFor({ state: "attached", timeout: 30000 });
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
            timeout: 60000,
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
            timeout: 30000,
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
        .waitFor({ state: "visible", timeout: 30000 });
}

/**
 * Leave nothing selected, the way a person does: by clicking outside the page, in the space between
 * it and the toolbox or, in a window too narrow for that, in the strip above it. A click in the
 * page's own margin is not enough on a custom cover, whose canvas covers the whole page, so that
 * click selects the background image. Bloom clears the selection on any click in the page's
 * document outside a canvas and its controls (CanvasElementClickOutside.ts). Waits until nothing
 * is selected.
 */
export async function clearSelectionBesidePage(page: Page): Promise<void> {
    const frame = editablePageFrame(page);
    const bloomPage = frame.locator(".bloom-page").first();
    const frameBox = await (await frame.frameElement()).boundingBox();
    if (!frameBox)
        throw new Error("The page being edited has no frame on screen.");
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
    } else {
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
            throw new Error(
                `There is no room to click outside the page: ${roomOnRight}px beside it and ` +
                    `${roomBelow}px below it.`,
            );
        await realClickAt(
            page,
            rect.x + 10,
            rect.y + rect.height + roomBelow / 2,
        );
    }
    await expect(
        editablePageFrame(page).locator(
            '.bloom-canvas-element[data-bloom-active="true"]',
        ),
        "Clicking beside the page left a canvas element selected.",
    ).toHaveCount(0, { timeout: 15000 });
}

/**
 * Paste what is on Bloom's clipboard by method 1 or 2 (Ctrl+V or the top bar's Paste button),
 * leaving whatever is selected selected. Returns once the paste has been asked for.
 */
export async function pasteClipboardPicture(
    page: Page,
    method: ClipboardPasteMethod,
): Promise<void> {
    if (method === "Ctrl+V") {
        await pressKey(page, "Control+v");
        return;
    }
    const button = topBarPasteButton(page);
    await expect(
        button,
        "The top bar's Paste button is not enabled, with a picture on the clipboard.",
    ).toBeEnabled({ timeout: 30000 });
    await button.click();
}

/** The pages "Image Pasting" (Test Case ID 269) pastes onto. */
export const kPictureAreaPageTypes = [
    "an interior Canvas page",
    "the Standard Layout front cover",
    "the Custom Layout front cover",
] as const;
export type PictureAreaPageType = (typeof kPictureAreaPageTypes)[number];

/**
 * Make a book and show the page of `pageType` with a blank canvas: an empty background image and
 * nothing else on its canvas. Returns the page's id.
 */
export async function goToBlankCanvas(
    page: Page,
    pageType: PictureAreaPageType,
): Promise<string> {
    await makeBookFromTemplate(page, "Basic Book");
    let pageId: string;
    if (pageType === "an interior Canvas page") {
        await addPage(page, "Canvas");
        pageId = (await getContentPages(page))[0].id;
        await goToPage(page, pageId);
    } else {
        pageId = (await getPages(page))[0].id;
        await goToPage(page, pageId);
        if (pageType === "the Custom Layout front cover") {
            await choosePageLayout(page, "Custom");
            // Delete what the custom layout put on the canvas: the cover texts and the cover
            // picture's own element.
            for (let n = await overlays(page).count(); n > 0; n--) {
                await selectCanvasElementAt(
                    overlays(page).first(),
                    "an element on the custom cover",
                );
                await deleteCanvasElement(page);
            }
        }
    }
    await expect(
        overlays(page),
        `test setup: the canvas of ${pageType} holds nothing but its background image`,
    ).toHaveCount(0);
    expect(
        (await readBackground(page)).isPlaceholder,
        `test setup: the background image of ${pageType} starts empty`,
    ).toBe(true);
    return pageId;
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
        case "the top bar's Paste button":
            await clearSelectionBesidePage(page);
            await pasteClipboardPicture(page, method);
            return;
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
