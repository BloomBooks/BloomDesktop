// A speech bubble's child bubble can be dragged so that it lies over its parent. Once it is let go
// there, the child is still the selected element: its handles show around it, over the parent, and
// they work, resizing the child and not the parent. The child can also still be moved: a press on
// it where it lies over its parent takes the child (BL-17204).
//
// Automates "Occluded Child Bubble Handle" (Test Case ID 318).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    addChildBubble,
    canvasElement,
    clearCanvasElementSelection,
    dragCanvasElementSide,
    expectCanvasElementSelected,
    getCanvasElementControlFrameRect,
    getRect,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { moveHeldElement, pressToMove } from "../helpers/canvasMove";
import {
    getElementSize,
    getPageScale,
    resizeHandle,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    bottom,
    expectInside,
    expectSameRect,
    type IRect,
    rectsOverlap,
    right,
} from "../helpers/geometry";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { readBubbleFamilySpec } from "../helpers/speechBubbleTail";

test.use({
    collectionSpec: {
        name: "canvas-occluded-child-bubble",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Bloom's grid, in the page's own pixels (gridSize in CanvasSnapProvider.ts). */
const kGrid = 10;

/**
 * How much further than a text bubble the frame that carries its handles reaches on the left and
 * the right, in the page's own pixels, so that the handles stay off the words (extraPadding in
 * alignControlFrameWithActiveElement, CanvasElementSelectionUi.ts).
 */
const kHandleFrameMargin = 3;

/** An element's size and place in the page's own pixels, which scrolling does not change. */
async function pageRect(element: Locator): Promise<IRect> {
    const size = await getElementSize(element);
    return {
        x: size.left,
        y: size.top,
        width: size.width,
        height: size.height,
    };
}

/** The middle of the area that two overlapping rectangles share. */
function middleOfOverlap(a: IRect, b: IRect): { x: number; y: number } {
    return {
        x: (Math.max(a.x, b.x) + Math.min(right(a), right(b))) / 2,
        y: (Math.max(a.y, b.y) + Math.min(bottom(a), bottom(b))) / 2,
    };
}

/**
 * With nothing selected, press on `bubble` at the fractions `at` of its size and drag it `dx`, `dy`
 * screen pixels. Checks that it landed there, give or take Bloom's grid, and that `other` stayed
 * where it was.
 */
async function dragBubble(
    page: Page,
    bubble: Locator,
    at: { xFraction: number; yFraction: number },
    dx: number,
    dy: number,
    other: Locator,
    what: string,
): Promise<void> {
    const before = await pageRect(bubble);
    const otherBefore = await pageRect(other);
    const scale = await getPageScale(bubble);
    const held = await pressToMove(page, bubble, at);
    await moveHeldElement(page, held, dx, dy);
    await page.mouse.up();
    const left = before.x + dx / scale;
    const top = before.y + dy / scale;
    await expect
        .poll(
            async () => {
                const now = await pageRect(bubble);
                return (
                    Math.abs(now.x - left) <= kGrid &&
                    Math.abs(now.y - top) <= kGrid
                );
            },
            {
                timeout: slowed(15000),
                message:
                    `Dragging the ${what} by ${dx},${dy} screen pixels from ` +
                    `${before.x},${before.y} should have put it near ${left},${top}.`,
            },
        )
        .toBe(true);
    expectSameRect(
        await pageRect(other),
        otherBefore,
        `The other bubble, while the ${what} was dragged,`,
    );
}

test("a child bubble let go over its parent keeps working handles [Test Case ID 318]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const { index: parentIndex } = await addCanvasPageWithElement(
            page,
            "speech",
            { xFraction: 0.35, yFraction: 0.3 },
        );
        const parent = canvasElement(page, parentIndex);
        await typeInCanvasElement(page, "Parent");

        // Bloom appends the child, so it is the element after the parent.
        const childIndex = parentIndex + 1;
        const child = canvasElement(page, childIndex);
        await step("Give the bubble a child bubble", async () => {
            await selectCanvasElement(page, parentIndex);
            await addChildBubble(page);
            await selectCanvasElement(page, childIndex);
            await typeInCanvasElement(page, "Child");
        });
        expect(
            (await readBubbleFamilySpec(child)).tails.map((t) => t.joiner),
            "The new bubble should be a child, joined to its parent by its one tail.",
        ).toEqual([true]);
        expect(
            rectsOverlap(await pageRect(parent), await pageRect(child)),
            "Bloom should put a new child bubble beside its parent, not over it.",
        ).toBe(false);

        await step("Drag the child bubble over its parent", async () => {
            await clearCanvasElementSelection(page);
            const parentBox = await getRect(parent, "the parent bubble");
            const childBox = await getRect(child, "the child bubble");
            // The child's middle goes a little right of and below the parent's, so that part of
            // each shows, and the child's west handle lies over the parent.
            await dragBubble(
                page,
                child,
                { xFraction: 0.5, yFraction: 0.5 },
                Math.round(
                    parentBox.x +
                        parentBox.width * 0.75 -
                        (childBox.x + childBox.width / 2),
                ),
                Math.round(
                    parentBox.y +
                        parentBox.height * 0.6 -
                        (childBox.y + childBox.height / 2),
                ),
                parent,
                "child bubble",
            );
        });

        await step(
            "The child's handles show and work over its parent",
            async () => {
                await expectCanvasElementSelected(
                    child,
                    "The child should still be selected after it was let go over its parent.",
                );
                const childBox = await getRect(child, "the child bubble");
                const margin = kHandleFrameMargin * (await getPageScale(child));
                expectSameRect(
                    await getCanvasElementControlFrameRect(page),
                    {
                        ...childBox,
                        x: childBox.x - margin,
                        width: childBox.width + 2 * margin,
                    },
                    "The frame that carries the handles, measured from the child bubble,",
                );
                for (const side of ["w", "e"] as const)
                    await expect(
                        resizeHandle(page, { side }),
                        `The child's ${side} handle should show.`,
                    ).toBeVisible();
                expectInside(
                    await getRect(
                        resizeHandle(page, { side: "w" }),
                        "the child's west handle",
                    ),
                    await getRect(parent, "the parent bubble"),
                    "the child's west handle",
                    "the parent bubble",
                );

                const parentBefore = await pageRect(parent);
                const childBefore = await pageRect(child);
                await dragCanvasElementSide(page, "w", -40);
                const childAfter = await pageRect(child);
                expect(
                    childAfter.width,
                    "Dragging the child's west handle outwards should widen the child.",
                ).toBeGreaterThan(childBefore.width + kGrid);
                expect(
                    Math.abs(right(childAfter) - right(childBefore)),
                    "Dragging the child's west handle should leave its right edge in place.",
                ).toBeLessThanOrEqual(1);
                expectSameRect(
                    await pageRect(parent),
                    parentBefore,
                    "The parent bubble, while the child's handle was dragged,",
                );
            },
        );

        await step(
            "Drag the child from a point where it lies over its parent",
            async () => {
                await clearCanvasElementSelection(page);
                const childBox = await getRect(child, "the child bubble");
                const point = middleOfOverlap(
                    childBox,
                    await getRect(parent, "the parent bubble"),
                );
                await dragBubble(
                    page,
                    child,
                    {
                        xFraction: (point.x - childBox.x) / childBox.width,
                        yFraction: (point.y - childBox.y) / childBox.height,
                    },
                    50,
                    40,
                    parent,
                    "child bubble",
                );
            },
        );

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
