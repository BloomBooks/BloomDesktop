// A video element on a Canvas page can be dragged around, both while its box is still empty and
// once it holds a video, and it goes where the pointer takes it: onto Bloom's grid without Ctrl,
// exactly with the pointer with Ctrl held. A drag starts on the video box itself, which once took
// the press and left the element where it was (BL-13848, an empty video element). The element's
// video is unchanged by the drags, and its place is kept when the page is saved and opened again.
//
// Automates "Video canvas element can be dragged around" (Test Case ID 737).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    dragCanvasElementBy,
    expectCanvasElementSelected,
    selectCanvasElement,
} from "../helpers/canvasElements";
import {
    getElementSize,
    getPageScale,
    type IElementSize,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import {
    chooseVideoFileFromCanvasMenu,
    getVideoFileName,
    SHORT_VIDEO,
} from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-video-drag",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Bloom's grid, in the page's own pixels (gridSize in CanvasSnapProvider.ts). */
const kGrid = 10;

/**
 * Where the video element is dropped, as a fraction of the canvas: up and to the left, so that
 * the drags below, which add up to a move down and to the right, keep it on the canvas.
 */
const kDropAt = { xFraction: 0.3, yFraction: 0.3 };

/** The video box inside a video canvas element. */
function videoBoxOf(element: Locator): Locator {
    return element.locator(".bloom-videoContainer");
}

/**
 * Select the element at `index` unless it is already the selected one. Clicking a selected video
 * element again is not needed, and the page rebuild after a video is chosen may leave it selected.
 */
async function ensureSelected(page: Page, index: number): Promise<void> {
    const element = canvasElement(page, index);
    if ((await element.getAttribute("data-bloom-active")) !== "true")
        await selectCanvasElement(page, index);
    await expectCanvasElementSelected(
        element,
        `The video element (canvas element ${index}) should be selected before it is dragged.`,
    );
}

/**
 * Drag the selected element by `dx`, `dy` screen pixels, pressing on its video box, with Ctrl held
 * when `ctrl` says so, and return its place before and after, in the page's own pixels.
 */
async function dragBy(
    page: Page,
    element: Locator,
    dx: number,
    dy: number,
    ctrl: boolean,
): Promise<{ before: IElementSize; after: IElementSize }> {
    const before = await getElementSize(element);
    if (ctrl) await page.keyboard.down("Control");
    try {
        await dragCanvasElementBy(page, dx, dy);
    } finally {
        if (ctrl) await page.keyboard.up("Control");
    }
    return { before, after: await getElementSize(element) };
}

/**
 * Check that a drag without Ctrl of `dx`, `dy` screen pixels put the element on the grid, within
 * half a grid square of where the pointer took it, and left its size alone.
 */
function expectMovedOnGrid(
    what: string,
    moved: { before: IElementSize; after: IElementSize },
    dx: number,
    dy: number,
    scale: number,
): void {
    const { before, after } = moved;
    for (const [side, from, to, by] of [
        ["left", before.left, after.left, dx],
        ["top", before.top, after.top, dy],
    ] as const) {
        expect(
            to % kGrid,
            `After a drag without Ctrl, ${what}'s ${side} (${to}) should be on the grid.`,
        ).toBeCloseTo(0, 5);
        // The grid can take it up to half a square either way from the pointer.
        expect(
            Math.abs(to - (from + by / scale)),
            `Dragging ${what} ${by} screen pixels should move its ${side} about ${by / scale} page pixels, and moved it from ${from} to ${to}.`,
        ).toBeLessThanOrEqual(kGrid / 2 + 1 / scale);
    }
    expect(
        [after.width, after.height],
        `Dragging ${what} should not change its size.`,
    ).toEqual([before.width, before.height]);
}

/**
 * Check that a drag with Ctrl of `dx`, `dy` screen pixels moved the element exactly with the
 * pointer, and left its size alone.
 */
function expectMovedExactly(
    what: string,
    moved: { before: IElementSize; after: IElementSize },
    dx: number,
    dy: number,
    scale: number,
): void {
    const { before, after } = moved;
    // The pointer moves in whole screen pixels, so a page position can be off by half of one.
    const tolerance = 0.5 / scale + 0.01;
    for (const [side, from, to, by] of [
        ["left", before.left, after.left, dx],
        ["top", before.top, after.top, dy],
    ] as const) {
        expect(
            Math.abs(to - (from + by / scale)),
            `Dragging ${what} ${by} screen pixels with Ctrl should move its ${side} from ${from} to ${from + by / scale}, and moved it to ${to}.`,
        ).toBeLessThanOrEqual(tolerance);
    }
    expect(
        [after.width, after.height],
        `Dragging ${what} with Ctrl should not change its size.`,
    ).toEqual([before.width, before.height]);
}

test("a video element can be dragged around, empty or holding a video, and stays where it was put [Test Case ID 737]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        let index = -1;
        let video: Locator = canvasElement(page, 0);
        let scale = 1;
        let canvasPageId = "";

        await step(
            "A Canvas page with an empty video element from the Canvas tool",
            async () => {
                const added = await addCanvasPageWithElement(
                    page,
                    "video",
                    kDropAt,
                );
                index = added.index;
                canvasPageId = added.pageId;
                video = canvasElement(page, index);
                await expect(
                    videoBoxOf(video),
                    "test setup: the new video element's box should be empty",
                ).toHaveClass(/bloom-noVideoSelected/);
                scale = await getPageScale(video);
            },
        );

        await step(
            "The empty video element moves with the pointer, onto the grid",
            async () => {
                const dx = 83;
                const dy = 47;
                expectMovedOnGrid(
                    "the empty video element",
                    await dragBy(page, video, dx, dy, false),
                    dx,
                    dy,
                    scale,
                );
            },
        );

        await step(
            "With Ctrl held, the empty video element moves exactly with the pointer",
            async () => {
                const dx = -37;
                const dy = 29;
                expectMovedExactly(
                    "the empty video element",
                    await dragBy(page, video, dx, dy, true),
                    dx,
                    dy,
                    scale,
                );
            },
        );

        let fileName = "";
        await step(
            "Choose Video from your Computer puts a video in the element",
            async () => {
                await chooseVideoFileFromCanvasMenu(
                    page,
                    videoBoxOf(video),
                    SHORT_VIDEO,
                );
                fileName = await getVideoFileName(videoBoxOf(video));
                expect(
                    fileName,
                    "test setup: the element should hold a video",
                ).not.toBe("");
                await ensureSelected(page, index);
            },
        );

        await step(
            "The video element holding a video moves with the pointer, and keeps its video",
            async () => {
                const dx = 64;
                const dy = 76;
                expectMovedOnGrid(
                    "the video element holding a video",
                    await dragBy(page, video, dx, dy, false),
                    dx,
                    dy,
                    scale,
                );
                const ctrlDx = 41;
                const ctrlDy = -23;
                expectMovedExactly(
                    "the video element holding a video",
                    await dragBy(page, video, ctrlDx, ctrlDy, true),
                    ctrlDx,
                    ctrlDy,
                    scale,
                );
                await expect(videoBoxOf(video)).not.toHaveClass(
                    /bloom-noVideoSelected/,
                );
                expect(
                    await getVideoFileName(videoBoxOf(video)),
                    "Dragging the element changed its video.",
                ).toBe(fileName);
            },
        );

        await step(
            "The element stays where it was dragged after the page is saved and opened again",
            async () => {
                const placed = await getElementSize(video);
                await addPage(page, "Just Text");
                const otherPage = (await getContentPages(page)).find(
                    (p) => p.id !== canvasPageId,
                );
                if (!otherPage)
                    throw new Error(
                        "test setup: adding a page should give the book a content page besides the Canvas page.",
                    );
                // Leaving the page saves it; coming back reads it from what was saved.
                await goToPage(page, otherPage.id);
                await goToPage(page, canvasPageId);
                const reopened = await getElementSize(
                    canvasElement(page, index),
                );
                expect(
                    [
                        reopened.left,
                        reopened.top,
                        reopened.width,
                        reopened.height,
                    ],
                    "The video element's place or size changed when the page was saved and opened again.",
                ).toEqual([
                    placed.left,
                    placed.top,
                    placed.width,
                    placed.height,
                ]);
                expect(
                    await getVideoFileName(
                        videoBoxOf(canvasElement(page, index)),
                    ),
                    "The video element lost its video when the page was saved and opened again.",
                ).toBe(fileName);
            },
        );

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
