// Pasting a picture onto a page's picture area, by each of the five ways Bloom offers, with an
// Enterprise subscription. Automates "Image Pasting" (Test Case ID 269); image-pasting-basic.spec.ts
// covers the parts of the case that differ with no subscription.
//
// helpers/imagePasting.ts names the five methods and says how each one is driven. Where the
// picture goes is decided by CanvasElementClipboard.finishPasteImageFromClipboard for methods 1
// and 2, and by the picture whose menu or toolbar was used for methods 3 to 5:
//
// - On a blank canvas (a background image that is still empty, and nothing else on the canvas)
//   every method puts the picture in the background image.
// - When the background image already holds a picture, methods 3 to 5 replace it. Methods 1 and 2,
//   with nothing selected, add the picture as a new image element on top, because an Enterprise
//   subscription allows canvas elements. The exception is a Standard Layout cover: a front matter
//   page cannot hold canvas elements (pageAllowsCanvasElements), so there methods 1 and 2 replace
//   the background image too (BL-16542). The manual case does not say what that page does.
//
// The three pages the case names are an interior Canvas page, the front cover in its Standard
// Layout, and the front cover in its Custom Layout. A custom cover holds the title, the other cover
// texts and the cover picture as canvas elements on its canvas, so the test deletes them all to
// make it the blank canvas the case means ("there are no text overlays ..., including topic").

import * as Path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { readSavedPagePictures } from "../helpers/bookHtml";
import {
    clearCanvasElementSelection,
    clickCanvasElementMenuItem,
    closeCanvasElementMenu,
    deleteCanvasElement,
    getCanvasElementMenuItems,
    selectCanvasElementAt,
} from "../helpers/canvasElements";
import { copyToClipboard, getClipboard } from "../helpers/clipboard";
import { findBookFolderById, getSelectedBookId } from "../helpers/collection";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { choosePageLayout } from "../helpers/customCover";
import { chooseImageFile, readImageFileSize } from "../helpers/images";
import {
    backgroundImage,
    expectBackgroundEmpty,
    expectBackgroundShows,
    kBird,
    kCopyImageCommand,
    kDeleteCommand,
    kHouse,
    kPasteImageCommand,
    kPasteMethods,
    kPasteMethodsOnBackground,
    kPasteMethodsWithoutSelection,
    overlays,
    pastePicture,
    readBackground,
    rightClickBackgroundImage,
    selectBackgroundImage,
    toolbarPasteImageButton,
} from "../helpers/imagePasting";
import { clickUndoButton } from "../helpers/undo";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "image-pasting",
        languages: ["en"],
        // A custom cover needs a subscription, and so does pasting a picture as a new image
        // element.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** The three pages the manual case pastes onto. */
const kPageTypes = [
    "an interior Canvas page",
    "the Standard Layout front cover",
    "the Custom Layout front cover",
] as const;
type PageType = (typeof kPageTypes)[number];

/**
 * Make a book and show the page of `pageType` with a blank canvas: an empty background image and
 * nothing else on its canvas. Returns the page's id.
 */
async function goToBlankCanvas(
    page: Page,
    pageType: PageType,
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
 * Leave the page so that Bloom saves it, and expect the saved page to show the picture file
 * `fileName`. The book is the one being edited, found by its id, since every test in this file
 * makes a book in the same collection.
 */
async function expectSavedPageShows(
    page: Page,
    collectionDir: string,
    pageId: string,
    fileName: string,
    what: string,
): Promise<void> {
    const otherPage = (await getPages(page)).find((p) => p.id !== pageId)!;
    await goToPage(page, otherPage.id);
    const bookId = await getSelectedBookId(page);
    if (!bookId)
        throw new Error("No book is selected while it is being edited.");
    const bookFolder = findBookFolderById(collectionDir, bookId);
    await expect
        .poll(
            async () =>
                (await readSavedPagePictures(page, bookFolder, pageId))
                    .elsewhere,
            {
                timeout: slowed(30000),
                message: `${what}: the saved page does not show ${fileName}.`,
            },
        )
        .toContain(fileName);
    await goToPage(page, pageId);
}

test("the paste commands on a picture's menus and toolbar are offered only once it is selected, and Copy and Delete work on it [Test Case ID 269]", async ({
    page,
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await goToBlankCanvas(page, "an interior Canvas page");

    await step(
        "Check that nothing offers Paste image while nothing is selected",
        async () => {
            await clearCanvasElementSelection(page);
            await expect(
                toolbarPasteImageButton(page),
                "The Paste image button shows with nothing selected.",
            ).toHaveCount(0);
        },
    );

    await step(
        "Select the background image and find Paste image on its toolbar and menu",
        async () => {
            await selectBackgroundImage(page);
            await expect(
                toolbarPasteImageButton(page),
                "The selected background image's toolbar has no Paste image button.",
            ).toBeVisible();
            expect(
                await getCanvasElementMenuItems(page),
                "The selected background image's ... menu does not offer Paste image.",
            ).toContainEqual({ id: kPasteImageCommand, enabled: true });
            await closeCanvasElementMenu(page);
        },
    );

    await step(
        "Right-click the background image and find Paste image on its menu",
        async () => {
            await clearCanvasElementSelection(page);
            await rightClickBackgroundImage(page);
            expect(
                await getCanvasElementMenuItems(page),
                "The background image's right-click menu does not offer Paste image.",
            ).toContainEqual({ id: kPasteImageCommand, enabled: true });
            await closeCanvasElementMenu(page);
        },
    );

    let fileName = "";
    await step("Paste a picture into the background image", async () => {
        await pastePicture(page, kBird, "Ctrl+V");
        fileName = await expectBackgroundShows(page, kBird, "Ctrl+V");
    });

    await step("Copy the background image", async () => {
        // The paste left the fixture's bird.png on the clipboard, and the book's copy of it has
        // the same name. So put the other picture there first: only a working Copy can then
        // bring back a bird, and it must be the book's own file.
        await copyToClipboard(page, { picture: kHouse.path });
        const bookId = await getSelectedBookId(page);
        if (!bookId)
            throw new Error("No book is selected while it is being edited.");
        const expected = Path.join(
            findBookFolderById(bloomApp.collectionDir, bookId),
            fileName,
        );
        await selectBackgroundImage(page);
        await clickCanvasElementMenuItem(page, kCopyImageCommand);
        await expect
            .poll(
                async () =>
                    Path.resolve(
                        (await getClipboard(page)).picture ?? "",
                    ).toLowerCase(),
                {
                    timeout: slowed(30000),
                    message:
                        "Copy image did not put the background image's file from the book on the clipboard.",
                },
            )
            .toBe(Path.resolve(expected).toLowerCase());
        expect(
            readImageFileSize((await getClipboard(page)).picture!),
            "The picture Copy image put on the clipboard is not the one the background shows.",
        ).toEqual(kBird.size);
    });

    await step("Delete the background image, then undo", async () => {
        await selectBackgroundImage(page);
        await clickCanvasElementMenuItem(page, kDeleteCommand);
        await expectBackgroundEmpty(page, "Delete");
        await expect(
            backgroundImage(page),
            "Delete removed the background image's element instead of emptying it.",
        ).toHaveCount(1);
        await clickUndoButton(page);
        expect(
            await expectBackgroundShows(page, kBird, "Undo after Delete"),
            "Undo did not bring back the picture that was deleted.",
        ).toBe(fileName);
    });
});

for (const pageType of kPageTypes) {
    test(`on a blank canvas, every way of pasting puts the picture in the background image of ${pageType} [Test Case ID 269]`, async ({
        page,
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(420000));
        const pageId = await goToBlankCanvas(page, pageType);
        let fileName = "";
        for (const method of kPasteMethods) {
            await step(
                `Paste a picture onto the blank canvas with ${method}`,
                async () => {
                    await pastePicture(page, kBird, method);
                    fileName = await expectBackgroundShows(page, kBird, method);
                    await expect(
                        overlays(page),
                        `Pasting with ${method} onto the blank canvas of ${pageType} added an element instead of filling the background.`,
                    ).toHaveCount(0);
                },
            );
            if (method !== kPasteMethods[kPasteMethods.length - 1]) {
                await step(
                    "Delete the pasted picture, so the canvas is blank again",
                    async () => {
                        await selectBackgroundImage(page);
                        await clickCanvasElementMenuItem(page, kDeleteCommand);
                        await expectBackgroundEmpty(
                            page,
                            `Delete after ${method}`,
                        );
                    },
                );
            }
        }
        await step("Check the saved page", async () => {
            await expectSavedPageShows(
                page,
                bloomApp.collectionDir,
                pageId,
                fileName,
                pageType,
            );
        });
    });
}

for (const pageType of kPageTypes) {
    test(`with a picture in the background, pasting from its menus and toolbar replaces the background image of ${pageType} [Test Case ID 269]`, async ({
        page,
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(420000));
        const pageId = await goToBlankCanvas(page, pageType);
        let fileName = "";
        for (const method of kPasteMethodsOnBackground) {
            await step("Put a picture in the background image", async () => {
                await chooseImageFile(page, kBird.path);
                await expectBackgroundShows(page, kBird, "test setup");
            });
            await step(`Paste another picture with ${method}`, async () => {
                await pastePicture(page, kHouse, method);
                fileName = await expectBackgroundShows(page, kHouse, method);
                await expect(
                    overlays(page),
                    `Pasting with ${method} onto the picture of ${pageType} added an element instead of replacing the background.`,
                ).toHaveCount(0);
            });
        }
        await step("Check the saved page", async () => {
            await expectSavedPageShows(
                page,
                bloomApp.collectionDir,
                pageId,
                fileName,
                pageType,
            );
        });
    });
}

/**
 * What a paste with nothing selected does to a background image that holds a picture: on a page
 * that can hold canvas elements it adds a new image element (Enterprise); on a Standard Layout
 * cover, which cannot, it replaces the background image.
 */
const kWithoutSelectionOnPicture: {
    pageType: PageType;
    result: "adds" | "replaces";
}[] = [
    { pageType: "an interior Canvas page", result: "adds" },
    { pageType: "the Standard Layout front cover", result: "replaces" },
    { pageType: "the Custom Layout front cover", result: "adds" },
];

for (const { pageType, result } of kWithoutSelectionOnPicture) {
    const outcome =
        result === "adds"
            ? "adds a new image element"
            : "replaces the background image";
    test(`with a picture in the background and nothing selected, Ctrl+V and the Paste button ${outcome} on ${pageType} [Test Case ID 269]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(slowed(420000));
        await goToBlankCanvas(page, pageType);
        let backgroundFile = "";
        await step("Put a picture in the background image", async () => {
            await chooseImageFile(page, kBird.path);
            backgroundFile = await expectBackgroundShows(
                page,
                kBird,
                "test setup",
            );
        });
        for (const method of kPasteMethodsWithoutSelection) {
            await step(`Paste another picture with ${method}`, async () => {
                await pastePicture(page, kHouse, method);
                if (result === "adds") {
                    await expect(
                        overlays(page),
                        `Pasting with ${method} did not add a new image element.`,
                    ).toHaveCount(1, { timeout: slowed(60000) });
                    await expect
                        .poll(
                            async () =>
                                overlays(page)
                                    .first()
                                    .locator("img")
                                    .first()
                                    .evaluate((img) => ({
                                        width: (img as HTMLImageElement)
                                            .naturalWidth,
                                        height: (img as HTMLImageElement)
                                            .naturalHeight,
                                    })),
                            {
                                timeout: slowed(60000),
                                message: `The image element that ${method} added never showed the pasted picture.`,
                            },
                        )
                        .toEqual(kHouse.size);
                    const background = await readBackground(page);
                    expect(
                        background.fileName,
                        `Pasting with ${method} changed the background image as well as adding an element.`,
                    ).toBe(backgroundFile);
                } else {
                    await expectBackgroundShows(page, kHouse, method);
                    await expect(
                        overlays(page),
                        `Pasting with ${method} added an element to ${pageType}, which cannot hold one.`,
                    ).toHaveCount(0);
                }
            });
            await step("Put the page back as it was", async () => {
                if (result === "adds") {
                    await selectCanvasElementAt(
                        overlays(page).first(),
                        "the new image element",
                    );
                    await deleteCanvasElement(page);
                } else {
                    await chooseImageFile(page, kBird.path);
                    await expectBackgroundShows(page, kBird, "test setup");
                }
            });
        }
    });
}
