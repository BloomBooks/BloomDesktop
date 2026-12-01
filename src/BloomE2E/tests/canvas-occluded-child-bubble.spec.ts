// A speech bubble's child bubble can be dragged so that it lies over its parent. Once it is let go
// there, it is still the child that the person is working on: its handles show around it, over the
// parent, and they work, resizing the child and not the parent. Each bubble also still moves on its
// own: dragging the parent moves only the parent, and dragging the child, even from where it lies
// over the parent, moves only the child. A drag shows the move cursor, and no hand-shaped drag
// handle of the kind Bloom once drew beside each bubble (BL-7907, BL-11683).
//
// Automates "Occluded Child Bubble Handle" (Test Case ID 318).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    activeCanvasElement,
    addChildBubble,
    canvasElement,
    clearCanvasElementSelection,
    dragCanvasElementSide,
    dragPaletteItemOntoCanvas,
    getCanvasElementText,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import {
    getElementSize,
    getPageScale,
    type IElementSize,
} from "../helpers/canvasResize";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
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

const kParentWords = "Parent";
const kChildWords = "Child";

/** Whether two sizes and places are the same, to the pixel. */
function samePlaceAndSize(a: IElementSize, b: IElementSize): boolean {
    return (
        Math.abs(a.left - b.left) <= 1 &&
        Math.abs(a.top - b.top) <= 1 &&
        Math.abs(a.width - b.width) <= 1 &&
        Math.abs(a.height - b.height) <= 1
    );
}

/** The area, in the page's own pixels, where two elements overlap; 0 when they do not. */
function overlapArea(a: IElementSize, b: IElementSize): number {
    const width =
        Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
    const height =
        Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
    return width > 0 && height > 0 ? width * height : 0;
}

/**
 * What the pointer shows, and whether any old-style drag handle is in the page, at the point
 * (`x`, `y`) of the screen, read while a drag is under way.
 */
async function readCursorDuringDrag(
    page: Page,
    x: number,
    y: number,
): Promise<{ cursor: string; dragHandles: number }> {
    const frame = editablePageFrame(page);
    const frameBox = await (await frame.frameElement()).boundingBox();
    if (!frameBox) throw new Error("The page frame has no on-screen box.");
    return frame.locator("body").evaluate(
        (body, at) => {
            const doc = body.ownerDocument;
            const under = doc.elementFromPoint(at.x, at.y);
            if (!under)
                throw new Error(
                    `Nothing in the page is under the pointer at ${at.x},${at.y}.`,
                );
            return {
                cursor: doc.defaultView!.getComputedStyle(under).cursor,
                dragHandles: doc.querySelectorAll(
                    ".bloom-dragHandle, .bloom-dragHandleTOP",
                ).length,
            };
        },
        { x: x - frameBox.x, y: y - frameBox.y },
    );
}

/**
 * Drag the bubble `bubble` by `dx`, `dy` screen pixels, the way a person does: press at the screen
 * point `from`, which must be on the bubble, and drag. Nothing is selected when the press comes,
 * so the press is a bubble's first, which moves it, and not a click into a text box that is being
 * edited. While the button is still down, checks that the pointer shows the move cursor and that
 * no drag handle is in the page. Then checks that the bubble landed where the drag took it, on
 * Bloom's grid, and that `other` did not move or change size.
 */
async function dragBubble(
    page: Page,
    bubble: Locator,
    from: { x: number; y: number },
    dx: number,
    dy: number,
    other: Locator,
    what: string,
): Promise<void> {
    const before = await getElementSize(bubble);
    const otherBefore = await getElementSize(other);
    const scale = await getPageScale(bubble);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 });
    await expect
        .poll(
            async () => readCursorDuringDrag(page, from.x + dx, from.y + dy),
            {
                timeout: 15000,
                message: `While the ${what} was being dragged, the pointer should show the move cursor and no drag handle should be in the page.`,
            },
        )
        .toEqual({ cursor: "move", dragHandles: 0 });
    await page.mouse.up();
    // Where the drag took it, in the page's own pixels; Bloom then puts it on the grid.
    const wantedLeft = before.left + dx / scale;
    const wantedTop = before.top + dy / scale;
    await expect
        .poll(
            async () => {
                const now = await getElementSize(bubble);
                return (
                    Math.abs(now.left - wantedLeft) <= kGrid &&
                    Math.abs(now.top - wantedTop) <= kGrid
                );
            },
            {
                timeout: 15000,
                message:
                    `Dragging the ${what} by ${dx},${dy} did not move it there: it was at ` +
                    `${before.left},${before.top} and should be near ${wantedLeft},${wantedTop}.`,
            },
        )
        .toBe(true);
    const otherAfter = await getElementSize(other);
    expect(
        samePlaceAndSize(otherAfter, otherBefore),
        `Dragging the ${what} also changed the other bubble: it went from ` +
            `${JSON.stringify(otherBefore)} to ${JSON.stringify(otherAfter)}.`,
    ).toBe(true);
}

/** The screen box of `element`, after scrolling it to the middle of the page's window. */
async function screenBox(
    element: Locator,
    what: string,
): Promise<{ x: number; y: number; width: number; height: number }> {
    await element.evaluate((e) =>
        e.scrollIntoView({ block: "center", inline: "center" }),
    );
    const box = await element.boundingBox({ timeout: 30000 });
    if (!box) throw new Error(`The ${what} has no on-screen box.`);
    return box;
}

test("A child bubble let go over its parent keeps working handles [Test Case ID 318]", async ({
    page,
    step,
}) => {
    test.setTimeout(240000);
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const before = (await getContentPages(page)).map((p) => p.id);
        await addPage(page, "Canvas");
        const canvasPage = (await getContentPages(page)).find(
            (p) => !before.includes(p.id),
        );
        if (!canvasPage)
            throw new Error("Adding a Canvas page added no content page.");
        await goToPage(page, canvasPage.id);

        const parentIndex = await dragPaletteItemOntoCanvas(page, "speech", {
            xFraction: 0.25,
            yFraction: 0.3,
        });
        const parent = canvasElement(page, parentIndex);
        await selectCanvasElement(page, parentIndex);
        await typeInCanvasElement(page, kParentWords);

        // Bloom appends the child, so it is the element after the parent.
        const childIndex = parentIndex + 1;
        await step("Give the bubble a child bubble", async () => {
            await selectCanvasElement(page, parentIndex);
            await addChildBubble(page);
            await selectCanvasElement(page, childIndex);
            await typeInCanvasElement(page, kChildWords);
        });
        const child = canvasElement(page, childIndex);
        expect(
            (await readBubbleFamilySpec(child)).tails.map((t) => t.joiner),
            "The new bubble should be a child, joined to its parent by its one tail.",
        ).toEqual([true]);
        expect(
            overlapArea(
                await getElementSize(parent),
                await getElementSize(child),
            ),
            "Bloom should put a new child bubble beside its parent, not over it.",
        ).toBe(0);

        await step("Drag the parent bubble to the right", async () => {
            await clearCanvasElementSelection(page);
            const box = await screenBox(parent, "parent bubble");
            await dragBubble(
                page,
                parent,
                {
                    x: Math.round(box.x + box.width / 4),
                    y: Math.round(box.y + box.height / 4),
                },
                60,
                0,
                child,
                "parent bubble",
            );
        });

        // Lay the child over the parent: its middle goes onto the parent's middle.
        await step("Drag the child bubble over its parent", async () => {
            await clearCanvasElementSelection(page);
            const parentBox = await screenBox(parent, "parent bubble");
            const childBox = await screenBox(child, "child bubble");
            const from = {
                x: Math.round(childBox.x + childBox.width / 2),
                y: Math.round(childBox.y + childBox.height / 2),
            };
            await dragBubble(
                page,
                child,
                from,
                Math.round(parentBox.x + parentBox.width / 2) - from.x,
                Math.round(parentBox.y + parentBox.height / 2) - from.y,
                parent,
                "child bubble",
            );
        });
        const parentPlace = await getElementSize(parent);
        const childPlace = await getElementSize(child);
        expect(
            overlapArea(parentPlace, childPlace),
            `The child should now lie over its parent: parent ${JSON.stringify(parentPlace)}, ` +
                `child ${JSON.stringify(childPlace)}.`,
        ).toBeGreaterThan(
            (Math.min(parentPlace.width, childPlace.width) *
                Math.min(parentPlace.height, childPlace.height)) /
                2,
        );

        await step(
            "The child's handles show and work over its parent",
            async () => {
                // Letting go of the drag leaves the child selected, with its handles drawn around it.
                await expect(
                    activeCanvasElement(page),
                    "The child should still be selected after it was let go over its parent.",
                ).toContainText(kChildWords, { timeout: 15000 });
                const frame = editablePageFrame(page).locator(
                    "#canvas-element-control-frame",
                );
                await expect(
                    frame,
                    "The child's handles should show once it was let go over its parent.",
                ).toBeVisible({ timeout: 15000 });
                const childBox = await screenBox(child, "child bubble");
                const frameBox = await frame.boundingBox({ timeout: 30000 });
                if (!frameBox)
                    throw new Error(
                        "The child's control frame has no on-screen box.",
                    );
                // The frame of a text bubble is a few pixels bigger than the bubble on each side.
                expect(
                    Math.abs(
                        frameBox.x +
                            frameBox.width / 2 -
                            (childBox.x + childBox.width / 2),
                    ) <= 6 &&
                        Math.abs(
                            frameBox.y +
                                frameBox.height / 2 -
                                (childBox.y + childBox.height / 2),
                        ) <= 6 &&
                        Math.abs(frameBox.width - childBox.width) <= 12 &&
                        Math.abs(frameBox.height - childBox.height) <= 12,
                    `The handles should be drawn around the child (${JSON.stringify(childBox)}), ` +
                        `not elsewhere (${JSON.stringify(frameBox)}).`,
                ).toBe(true);

                // The child's west handle lies over the parent; dragging it widens the child alone.
                const parentBefore = await getElementSize(parent);
                const childBefore = await getElementSize(child);
                await dragCanvasElementSide(page, "w", -40);
                const childAfter = await getElementSize(child);
                expect(
                    childAfter.width,
                    "Dragging the child's west handle outwards should widen the child.",
                ).toBeGreaterThan(childBefore.width + 10);
                const parentAfter = await getElementSize(parent);
                expect(
                    samePlaceAndSize(parentAfter, parentBefore),
                    `Dragging the child's handle also changed the parent: it went from ` +
                        `${JSON.stringify(parentBefore)} to ${JSON.stringify(parentAfter)}.`,
                ).toBe(true);
                expect(
                    await getCanvasElementText(page, childIndex),
                    "The handle should have resized the child.",
                ).toBe(kChildWords);
            },
        );

        await step(
            "Drag the child to the left from where it lies over its parent",
            async () => {
                await clearCanvasElementSelection(page);
                const parentBox = await screenBox(parent, "parent bubble");
                const childBox = await screenBox(child, "child bubble");
                // A point of the child that is also inside the parent.
                const from = {
                    x: Math.round(
                        (Math.max(childBox.x, parentBox.x) +
                            Math.min(
                                childBox.x + childBox.width,
                                parentBox.x + parentBox.width,
                            )) /
                            2,
                    ),
                    y: Math.round(
                        (Math.max(childBox.y, parentBox.y) +
                            Math.min(
                                childBox.y + childBox.height,
                                parentBox.y + parentBox.height,
                            )) /
                            2,
                    ),
                };
                await dragBubble(
                    page,
                    child,
                    from,
                    -50,
                    0,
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
