// A book with canvas overlays (comic bubbles) can be published as an ePUB only in Fixed mode: the
// ePUB screen's "ePUB mode" list offers Flowable only as a disabled choice, the ePUB is made fixed
// even when the book was set to Flowable before the overlays were added, and the published page
// shows the overlays where the author put them.
//
// Automates the manual test "Publish Canvas Overlays To ePUB" (Test Case ID 247).
//
// The ePUB is read from the ePUB screen's preview, which shows the very files that Save... zips.
// Save... itself opens the operating system's save dialog, which no test can answer.
//
// What stays with a person: whether the page looks right, which includes how the bubble's outline
// and tail are drawn. Here they are known only to be drawn over the same area of the page.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    waitForPageToSettle,
} from "../helpers/bookMaking";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    chooseEpubMode,
    getEpubMode,
    getEpubModeChoices,
    getEpubPreviewLayout,
    openEpubPublishScreen,
    showEpubPreview,
    showEpubPreviewPage,
} from "../helpers/epubPublish";
import { chooseImageFile } from "../helpers/images";
import { expectSameLayout, getPageLayout } from "../helpers/pageLayout";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: {
        name: "epub-canvas-overlays-fixed-only",
        languages: ["en"],
        // Publishing an ePUB needs Pro, and so does publishing a book whose author put a canvas
        // element in it.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);
const BACKGROUND_PICTURE = Path.join(IMAGES, "house-landscape.png");
const OVERLAY_PICTURE = Path.join(IMAGES, "bird.png");

const BUBBLE_TEXT = "Look at the bird on the roof!";
const CAPTION_TEXT = "The bird sang all morning.";

test("a book with canvas overlays publishes only as a fixed-mode ePUB that shows the overlays [Test Case ID 247]", async ({
    page,
    step,
}) => {
    test.setTimeout(420000);

    await step(
        "Make a book with no overlays and set its ePUB mode to Flowable",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await openEpubPublishScreen(page);
            expect(
                await getEpubModeChoices(page),
                "test setup: before the book has overlays, the ePUB mode list should offer " +
                    "both modes",
            ).toEqual([
                { mode: "fixed", disabled: false },
                { mode: "flowable", disabled: false },
            ]);
            await chooseEpubMode(page, "flowable");
            await switchTab(page, "edit");
        },
    );

    const comicPage = await step(
        "Add a Canvas page with a picture, a speech bubble, a caption and a small picture over it",
        async () => {
            await addPage(page, "Canvas");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, BACKGROUND_PICTURE);

            const bubble = await dragPaletteItemOntoCanvas(page, "speech", {
                xFraction: 0.3,
                yFraction: 0.2,
            });
            await selectCanvasElement(page, bubble);
            await typeInCanvasElement(page, BUBBLE_TEXT);

            const caption = await dragPaletteItemOntoCanvas(page, "caption", {
                xFraction: 0.65,
                yFraction: 0.7,
            });
            await selectCanvasElement(page, caption);
            await typeInCanvasElement(page, CAPTION_TEXT);

            const picture = await dragPaletteItemOntoCanvas(page, "image", {
                xFraction: 0.25,
                yFraction: 0.6,
            });
            await chooseImageFile(
                page,
                OVERLAY_PICTURE,
                canvasElement(page, picture),
            );
            return contentPage;
        },
    );
    if (!comicPage) throw new Error("The book has no content page.");

    const layoutInEdit = await step(
        "Note where everything is on the page in Edit",
        async () => {
            await waitForPageToSettle(page);
            const layout = await getPageLayout(
                editablePageFrame(page),
                comicPage.id,
            );
            expect(
                layout.items.filter((item) => item.isPicture),
                "test setup: the page in Edit should hold the picture behind the " +
                    "canvas and the small picture",
            ).toHaveLength(2);
            expect(
                layout.items
                    .filter((item) => item.name.startsWith("the text box of"))
                    .map((item) => item.text),
                "test setup: the bubble and the caption should hold what was typed",
            ).toEqual([BUBBLE_TEXT, CAPTION_TEXT]);
            return layout;
        },
    );
    if (!layoutInEdit) throw new Error("The page's layout was not read.");

    const picturesInEdit = await getCanvasPictureFiles(
        editablePageFrame(page),
        comicPage.id,
    );
    expect(
        new Set(picturesInEdit).size,
        "test setup: the page in Edit should show two different pictures, " +
            `but shows ${JSON.stringify(picturesInEdit)}`,
    ).toBe(2);

    await step(
        "Open Publish, ePUB, and see that only Fixed mode is offered",
        async () => {
            await openEpubPublishScreen(page);
            expect(
                await getEpubModeChoices(page),
                "the ePUB mode list should offer Fixed, and Flowable only as a disabled choice",
            ).toEqual([
                { mode: "fixed", disabled: false },
                { mode: "flowable", disabled: true },
            ]);
            expect(
                await getEpubMode(page),
                "the ePUB should be made in Fixed mode, though the book was set to Flowable",
            ).toBe("fixed");
        },
    );

    const previewPage = await step(
        "Make the ePUB preview and turn to the comic page",
        async () => {
            await showEpubPreview(page);
            expect(
                await getEpubPreviewLayout(page),
                "the ePUB should declare itself a fixed-layout one",
            ).toBe("fixed");
            return showEpubPreviewPage(page, comicPage.id);
        },
    );
    if (!previewPage) throw new Error("The ePUB preview never opened.");

    await step(
        "See the overlays laid out on the page as they are in Edit",
        async () => {
            expectSameLayout(
                await getPageLayout(previewPage.frame, previewPage.pageId),
                layoutInEdit,
                "The fixed-mode ePUB",
                "the Edit tab",
            );
            // The layout knows where each picture is but not which picture it is.
            expect(
                await getCanvasPictureFiles(
                    previewPage.frame,
                    previewPage.pageId,
                ),
                "the ePUB page should show the same pictures as Edit, in the same order",
            ).toEqual(picturesInEdit);
        },
    );
});

/**
 * The file name of each picture drawn in a canvas of the page, in the order getPageLayout lists
 * the pictures: the picture behind the canvas, then each picture over it.
 */
async function getCanvasPictureFiles(
    frame: Frame,
    pageId: string,
): Promise<string[]> {
    return frame.evaluate((id) => {
        const bookPage = document.getElementById(id);
        if (!bookPage) return [];
        return [...bookPage.querySelectorAll(".bloom-canvas")].flatMap(
            (canvas) =>
                [
                    ...canvas.querySelectorAll<HTMLImageElement>(
                        ":scope > img, .bloom-imageContainer > img",
                    ),
                ]
                    .filter((picture) =>
                        picture.checkVisibility({ visibilityProperty: true }),
                    )
                    .map((picture) =>
                        decodeURIComponent(
                            (picture.getAttribute("src") ?? "")
                                .split("?")[0]
                                .split("/")
                                .pop() ?? "",
                        ),
                    ),
        );
    }, pageId);
}
