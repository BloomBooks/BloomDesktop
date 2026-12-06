// The arrow keys move the selected canvas element: one grid step (10 pixels) a press, or one pixel
// with Ctrl held. While the caret is in a text element's text, they move the caret instead and leave
// the element where it is; once that element is clicked away from and selected again, they move it.
// (CanvasElementKeyboardProvider.ts, gridSize in CanvasSnapProvider.ts.)
//
// Automates "Move canvas elements with keyboard" (Test Case ID 788).

import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    clearCanvasElementSelection,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    expectCaretInSelectedCanvasElement,
    getCanvasElementPlacement,
    getCaretOffsetInSelectedCanvasElement,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { pressKey } from "../helpers/keys";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-arrow-keys-move-element",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** Bloom's grid, in the page's own pixels (gridSize in CanvasSnapProvider.ts). */
const kGrid = 10;

/** Each arrow key, and which way it moves an element: right and down are positive. */
const kArrows: { key: string; dx: number; dy: number }[] = [
    { key: "ArrowLeft", dx: -1, dy: 0 },
    { key: "ArrowRight", dx: 1, dy: 0 },
    { key: "ArrowUp", dx: 0, dy: -1 },
    { key: "ArrowDown", dx: 0, dy: 1 },
];

/** The text typed into the text block, so the arrow keys have a caret to move. */
const kText = "Arrow keys";

/** Where `element` sits on its canvas, in the page's own pixels. */
async function getPlace(
    element: Locator,
): Promise<{ left: number; top: number }> {
    const placement = await getCanvasElementPlacement(element);
    return { left: placement.left, top: placement.top };
}

/** How far `element` has moved from `from`, to a thousandth of a pixel. */
async function movedFrom(
    element: Locator,
    from: { left: number; top: number },
): Promise<{ dx: number; dy: number }> {
    const now = await getPlace(element);
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return { dx: round(now.left - from.left), dy: round(now.top - from.top) };
}

/**
 * Press each arrow key once, holding Ctrl when `withCtrl`, and check that each press moves the
 * selected `element` by `step` pixels in the key's direction and no other way.
 */
async function expectEachArrowMoves(
    page: Page,
    element: Locator,
    what: string,
    step: number,
    withCtrl: boolean,
): Promise<void> {
    for (const arrow of kArrows) {
        const key = withCtrl ? `Control+${arrow.key}` : arrow.key;
        const before = await getPlace(element);
        await pressKey(page, key);
        await expect
            .poll(() => movedFrom(element, before), {
                timeout: slowed(5000),
                message: `Pressing ${key} with ${what} selected should have moved it ${step} pixels.`,
            })
            .toEqual({ dx: arrow.dx * step, dy: arrow.dy * step });
    }
}

test("The arrow keys move the selected canvas element, by a pixel with Ctrl, and move the caret instead while its text is being edited [Test Case ID 788]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(240000));
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const { index: pictureIndex } = await addCanvasPageWithElement(
            page,
            "image",
        );
        const picture = canvasElement(page, pictureIndex);

        await step(
            "Press each arrow key with the picture selected",
            async () => {
                await expectEachArrowMoves(
                    page,
                    picture,
                    "the picture",
                    kGrid,
                    false,
                );
            },
        );

        await step(
            "Press each arrow key with Ctrl held and the picture selected",
            async () => {
                await expectEachArrowMoves(
                    page,
                    picture,
                    "the picture",
                    1,
                    true,
                );
            },
        );

        // Above the picture, so the two do not overlap.
        const textIndex = await dragPaletteItemOntoCanvas(page, "none", {
            xFraction: 0.5,
            yFraction: 0.2,
        });
        const textBlock = canvasElement(page, textIndex);

        await step(
            "Drag a text block onto the canvas and press each arrow key",
            async () => {
                await expectCanvasElementSelected(
                    textBlock,
                    "Bloom did not select the text block it had just added.",
                );
                await expectCaretInSelectedCanvasElement(
                    page,
                    "The text block Bloom had just added did not have the caret in its text.",
                );
                const before = await getPlace(textBlock);
                for (const arrow of kArrows) {
                    await pressKey(page, arrow.key);
                    expect(
                        await movedFrom(textBlock, before),
                        `Pressing ${arrow.key} in the text block that had just been added moved it.`,
                    ).toEqual({ dx: 0, dy: 0 });
                }
            },
        );

        await step(
            "Type in the text block and press the arrow keys in its text",
            async () => {
                await typeInCanvasElement(page, kText);
                await expect
                    .poll(() => getCaretOffsetInSelectedCanvasElement(page), {
                        timeout: slowed(5000),
                        message:
                            "Typing did not leave the caret at the end of the text.",
                    })
                    .toBe(kText.length);
                const before = await getPlace(textBlock);
                // Where each press should leave the caret. In a one-line text, Up and Down need
                // not move it anywhere in particular, so only the block's place is checked for them.
                const presses: { key: string; caret?: number }[] = [
                    { key: "ArrowLeft", caret: kText.length - 1 },
                    { key: "ArrowRight", caret: kText.length },
                    { key: "ArrowUp" },
                    { key: "ArrowDown" },
                ];
                for (const press of presses) {
                    await pressKey(page, press.key);
                    if (press.caret !== undefined)
                        await expect
                            .poll(
                                () =>
                                    getCaretOffsetInSelectedCanvasElement(page),
                                {
                                    timeout: slowed(5000),
                                    message: `${press.key} in the text block's text did not move the caret one character.`,
                                },
                            )
                            .toBe(press.caret);
                    expect(
                        await movedFrom(textBlock, before),
                        `Pressing ${press.key} in the text block's text moved the text block.`,
                    ).toEqual({ dx: 0, dy: 0 });
                }
            },
        );

        await step(
            "Click away from the text block, select it again, and press each arrow key",
            async () => {
                await clearCanvasElementSelection(page);
                await selectCanvasElement(page, textIndex);
                await expectEachArrowMoves(
                    page,
                    textBlock,
                    "the text block",
                    kGrid,
                    false,
                );
            },
        );

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
