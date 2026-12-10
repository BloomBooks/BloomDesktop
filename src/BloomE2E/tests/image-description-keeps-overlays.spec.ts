// Opening the Image Description tool on a picture that has overlays (a speech bubble, a caption, a
// video and a picture) keeps every overlay: the tool shrinks the picture to the left half of its
// box to make room for the description, and each overlay shrinks with it, staying where it was on
// the picture and out of the description's area. Closing the tool puts every overlay back where it
// was, at its old size. In 6.1 the tool made overlays disappear, or left an overlay picture tiny
// and without its handles (BL-13946), so the test also selects the overlay picture afterwards and
// checks its handles.
//
// Automates the manual test "Image Description Kills Overlay" (Test Case ID 749), as its steps were
// updated for 6.4 on BL-13946.

import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    canvasElementTextBox,
    dragPaletteItemOntoCanvas,
    getCanvasElementControlFrameRect,
    getCanvasElementText,
    getCanvasRect,
    getRect,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    describeRect,
    expectInside,
    expectNoOverlap,
    expectSameRect,
    type IRect,
} from "../helpers/geometry";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { chooseImageFile } from "../helpers/images";
import { enableToolForBook, hideToolbox } from "../helpers/toolbox";
import { chooseVideoFileFromCanvasMenu, SHORT_VIDEO } from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "image-description-keeps-overlays",
        languages: ["en"],
        // Video overlays need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const IMAGES = Path.resolve(
    Path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "fixtures",
    "images",
);
// A square picture, so that it fills the width of the canvas and leaves room on it for all four
// overlays.
const BACKGROUND_PICTURE = Path.join(IMAGES, "blue-square.png");
const OVERLAY_PICTURE = Path.join(IMAGES, "bird.png");

const BUBBLE_TEXT = "Look at the bird!";
const CAPTION_TEXT = "A house in the hills.";

/** The class the Image Description tool puts on the page's body while it shows descriptions. */
const kShowingDescriptions = "bloom-showImageDescriptions";

/** One overlay on the picture: what it is, for messages, and its index among the canvas elements. */
interface IOverlay {
    name: string;
    index: number;
    /** The words it shows, for the overlays that hold text. */
    text?: string;
    /** For the overlays that hold no text, what it shows: its picture or video. */
    content?: IOverlayContent;
}

/** The picture or video an overlay shows, and the file it shows, so a test can tell it is the same one. */
interface IOverlayContent {
    /** A selector, within the overlay, for the element that shows it. */
    shownBy: string;
    /** A selector, within the overlay, for the element whose src names the file. */
    sourceIn: string;
    /** That src, as it was when the file was put in. */
    source: string;
}

/** The src that the element `sourceIn` selects within canvas element `index` has. */
async function readOverlaySource(
    page: Page,
    index: number,
    sourceIn: string,
): Promise<string> {
    const source = await canvasElement(page, index)
        .locator(sourceIn)
        .first()
        .getAttribute("src");
    if (!source)
        throw new Error(
            `Canvas element ${index} has no ${sourceIn} with a src.`,
        );
    return source;
}

/** Where the picture behind the overlays and each overlay are drawn, by overlay name. */
interface ILayout {
    background: IRect;
    overlays: Record<string, IRect>;
}

/** The picture behind the overlays: the canvas element that is the background image. */
function backgroundPicture(page: Page): Locator {
    return editablePageFrame(page).locator(".bloom-backgroundImage").first();
}

/**
 * A drop point for dragPaletteItemOntoCanvas, which takes it as a fraction of the canvas, for the
 * point that is the given fraction of the way across and down the background picture. The picture
 * keeps its proportions, so it need not fill the canvas.
 */
async function onPicture(
    page: Page,
    xFraction: number,
    yFraction: number,
): Promise<{ xFraction: number; yFraction: number }> {
    const canvasRect = await getCanvasRect(page);
    const picture = await getRect(
        backgroundPicture(page),
        "the picture behind the overlays",
    );
    return {
        xFraction:
            (picture.x + picture.width * xFraction - canvasRect.x) /
            canvasRect.width,
        yFraction:
            (picture.y + picture.height * yFraction - canvasRect.y) /
            canvasRect.height,
    };
}

/** Where the background picture and every overlay are drawn now. */
async function readLayout(page: Page, overlays: IOverlay[]): Promise<ILayout> {
    const layout: ILayout = {
        background: await getRect(
            backgroundPicture(page),
            "the picture behind the overlays",
        ),
        overlays: {},
    };
    for (const overlay of overlays)
        layout.overlays[overlay.name] = await getRect(
            canvasElement(page, overlay.index),
            overlay.name,
        );
    return layout;
}

/**
 * Where `rect` would be drawn if everything on the picture shrank along with the picture, from
 * where the picture was (`from`) to where it is now (`to`).
 */
function scaledWithPicture(rect: IRect, from: IRect, to: IRect): IRect {
    const scale = to.width / from.width;
    return {
        x: to.x + (rect.x - from.x) * scale,
        y: to.y + (rect.y - from.y) * scale,
        width: rect.width * scale,
        height: rect.height * scale,
    };
}

/**
 * Check that every overlay is showing, and so is what it holds: the box of words of a bubble or
 * caption, with its words, and the picture or video of the others. The outer box of an overlay can
 * stay in place while what it holds is hidden, which is how the 6.1 bug left bubbles' outlines
 * with no words in them.
 */
async function expectOverlaysShowing(
    page: Page,
    overlays: IOverlay[],
    when: string,
): Promise<void> {
    for (const overlay of overlays) {
        await expect(
            canvasElement(page, overlay.index),
            `${when}: the ${overlay.name} should be showing`,
        ).toBeVisible();
        if (overlay.text) {
            await expect(
                canvasElementTextBox(page, overlay.index),
                `${when}: the ${overlay.name}'s words should be showing`,
            ).toBeVisible();
            expect(
                await getCanvasElementText(page, overlay.index),
                `${when}: the ${overlay.name} should still show its words`,
            ).toBe(overlay.text);
        }
        if (overlay.content) {
            await expect(
                canvasElement(page, overlay.index)
                    .locator(overlay.content.shownBy)
                    .first(),
                `${when}: what the ${overlay.name} holds should be showing`,
            ).toBeVisible();
            expect(
                await readOverlaySource(
                    page,
                    overlay.index,
                    overlay.content.sourceIn,
                ),
                `${when}: the ${overlay.name} should still show the file that was put in it`,
            ).toBe(overlay.content.source);
        }
    }
}

test("the Image Description tool keeps a picture's overlays, shrunk with the picture, and restores them when it closes [Test Case ID 749]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(420000));

    const overlays = await step(
        "Make a page with a picture and put a speech bubble, a caption, a video and a picture over it",
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await enableToolForBook(page, bookFolder, "imageDescription");
            await addPage(page, "Canvas");
            const [contentPage] = await getContentPages(page);
            if (!contentPage) throw new Error("The book has no content page.");
            await goToPage(page, contentPage.id);
            await chooseImageFile(page, BACKGROUND_PICTURE);

            const bubble = await dragPaletteItemOntoCanvas(
                page,
                "speech",
                await onPicture(page, 0.3, 0.15),
            );
            await selectCanvasElement(page, bubble);
            await typeInCanvasElement(page, BUBBLE_TEXT);

            const caption = await dragPaletteItemOntoCanvas(
                page,
                "caption",
                await onPicture(page, 0.7, 0.85),
            );
            await selectCanvasElement(page, caption);
            await typeInCanvasElement(page, CAPTION_TEXT);

            const video = await dragPaletteItemOntoCanvas(
                page,
                "video",
                await onPicture(page, 0.75, 0.35),
            );
            await selectCanvasElement(page, video);
            const videoSource = await chooseVideoFileFromCanvasMenu(
                page,
                canvasElement(page, video).locator(".bloom-videoContainer"),
                SHORT_VIDEO,
            );

            const picture = await dragPaletteItemOntoCanvas(
                page,
                "image",
                await onPicture(page, 0.25, 0.6),
            );
            await chooseImageFile(
                page,
                OVERLAY_PICTURE,
                canvasElement(page, picture),
            );
            const pictureSource = await readOverlaySource(page, picture, "img");

            const result: IOverlay[] = [
                { name: "speech bubble", index: bubble, text: BUBBLE_TEXT },
                { name: "caption", index: caption, text: CAPTION_TEXT },
                {
                    name: "video",
                    index: video,
                    content: {
                        shownBy: "video",
                        sourceIn: "video source",
                        source: videoSource,
                    },
                },
                {
                    name: "overlay picture",
                    index: picture,
                    content: {
                        shownBy: "img",
                        sourceIn: "img",
                        source: pictureSource,
                    },
                },
            ];
            return result;
        },
    );
    if (!overlays) throw new Error("The overlays were never added.");

    const before = await step("Note where each overlay is", async () => {
        await expect(editablePageFrame(page).locator("body")).not.toHaveClass(
            new RegExp(`\\b${kShowingDescriptions}\\b`),
        );
        await expectOverlaysShowing(page, overlays, "Before the tool opens");
        const layout = await readLayout(page, overlays);
        for (const overlay of overlays)
            expectInside(
                layout.overlays[overlay.name],
                layout.background,
                `test setup: the ${overlay.name}`,
                "the picture behind it",
            );
        return layout;
    });
    if (!before) throw new Error("The overlays were never measured.");

    await step("Open the Image Description tool", async () => {
        await openImageDescriptionTool(page);
        await expect(editablePageFrame(page).locator("body")).toHaveClass(
            new RegExp(`\\b${kShowingDescriptions}\\b`),
        );
    });

    await step(
        "Check that every overlay is still there, shrunk with the picture and clear of the description",
        async () => {
            await expectOverlaysShowing(
                page,
                overlays,
                "With the Image Description tool open",
            );
            const description = await getRect(
                editablePageFrame(page)
                    .locator(`.bloom-canvas ${kImageDescriptionGroup}:visible`)
                    .first(),
                "the picture's description box",
            );
            // The tool shrinks the picture to make room beside it for the description; the
            // overlays are checked against the picture's new size, so first make sure it has one.
            let during: ILayout | undefined;
            await expect
                .poll(
                    async () => {
                        during = await readLayout(page, overlays);
                        return (
                            Math.round(
                                (during.background.width /
                                    before.background.width) *
                                    100,
                            ) / 100
                        );
                    },
                    {
                        message:
                            "the picture should be drawn at half its size while the tool is open",
                        timeout: slowed(15000),
                    },
                )
                .toBe(0.5);
            if (!during) throw new Error("The layout was never read.");
            expectNoOverlap(
                [
                    { name: "the picture", rect: during.background },
                    { name: "the description box", rect: description },
                ],
                "With the Image Description tool open",
            );
            for (const overlay of overlays) {
                const rect = during.overlays[overlay.name];
                expectSameRect(
                    rect,
                    scaledWithPicture(
                        before.overlays[overlay.name],
                        before.background,
                        during.background,
                    ),
                    `The ${overlay.name}, measured against the shrunk picture (it is at ` +
                        `${describeRect(rect)}),`,
                );
                expectNoOverlap(
                    [
                        { name: `the ${overlay.name}`, rect },
                        { name: "the description box", rect: description },
                    ],
                    "With the Image Description tool open",
                );
            }
        },
    );

    await step("Close the Image Description tool", async () => {
        await hideToolbox(page);
        await expect(editablePageFrame(page).locator("body")).not.toHaveClass(
            new RegExp(`\\b${kShowingDescriptions}\\b`),
        );
    });

    await step(
        "Check that every overlay is back where it was, at its old size",
        async () => {
            await expectOverlaysShowing(
                page,
                overlays,
                "After the tool closed",
            );
            const after = await readLayout(page, overlays);
            expectSameRect(
                after.background,
                before.background,
                "After the tool closed, the picture",
            );
            for (const overlay of overlays)
                expectSameRect(
                    after.overlays[overlay.name],
                    before.overlays[overlay.name],
                    `After the tool closed, the ${overlay.name}`,
                );
        },
    );

    await step(
        "Select the overlay picture and check that its handles are back around it",
        async () => {
            const picture = overlays.find(
                (overlay) => overlay.name === "overlay picture",
            );
            if (!picture) throw new Error("There is no overlay picture.");
            const element = await selectCanvasElement(page, picture.index);
            expectSameRect(
                await getCanvasElementControlFrameRect(page),
                await getRect(element, "the overlay picture"),
                "After the tool closed, the selected overlay picture's frame of handles",
            );
            for (const corner of ["nw", "ne", "sw", "se"])
                await expect(
                    editablePageFrame(page).locator(
                        `#canvas-element-control-frame .bloom-ui-canvas-element-resize-handle-${corner}`,
                    ),
                    `After the tool closed, the overlay picture should show its ${corner} resize handle`,
                ).toBeVisible();
        },
    );
});
