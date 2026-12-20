// Dragging a new bubble out of the Canvas tool's palette and onto the canvas selects it, and
// unselects whatever was selected before: the new element is the one with the handles, and no
// other element keeps them.
//
// Automates "New Bubble Auto-Selects" (Test Case ID 344).

import { type Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    canvasElements,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    getCanvasElementControlFrameRect,
    getRect,
    type PaletteItem,
    selectCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { type IRect } from "../helpers/geometry";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-new-element-selected",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * The kinds of bubble a person drags onto the canvas, each with where it is dropped, as a fraction
 * of the canvas's width and height. The places are apart, so that no element covers another.
 */
const kNewBubbles: {
    item: PaletteItem;
    what: string;
    at: { xFraction: number; yFraction: number };
}[] = [
    {
        item: "speech",
        what: "speech bubble",
        at: { xFraction: 0.7, yFraction: 0.25 },
    },
    {
        item: "caption",
        what: "caption",
        at: { xFraction: 0.3, yFraction: 0.6 },
    },
    {
        item: "none",
        what: "text block",
        at: { xFraction: 0.7, yFraction: 0.8 },
    },
];

/**
 * The indexes of the canvas elements that Bloom marks as selected (data-bloom-active), in document
 * order.
 */
async function getSelectedIndexes(page: Page): Promise<number[]> {
    return canvasElements(page).evaluateAll((elements) =>
        elements
            .map((element, index) =>
                element.getAttribute("data-bloom-active") === "true"
                    ? index
                    : -1,
            )
            .filter((index) => index >= 0),
    );
}

test("A bubble dragged onto the canvas is selected, and the one selected before is not [Test Case ID 344]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(240000));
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

        // The element that each new bubble's drag should take the selection from.
        const firstIndex = await dragPaletteItemOntoCanvas(page, "speech", {
            xFraction: 0.3,
            yFraction: 0.25,
        });

        for (const bubble of kNewBubbles) {
            await step(`Drag a ${bubble.what} onto the canvas`, async () => {
                // Select the first element by clicking it, as a person would before reaching
                // for the palette, so that the selection the drag replaces is a deliberate one
                // and not just the previous drag's.
                await selectCanvasElement(page, firstIndex);
                expect(
                    await getSelectedIndexes(page),
                    `Before the ${bubble.what} was dragged, only the clicked element should be selected.`,
                ).toEqual([firstIndex]);

                const newIndex = await dragPaletteItemOntoCanvas(
                    page,
                    bubble.item,
                    bubble.at,
                );
                const added = canvasElement(page, newIndex);
                await expectCanvasElementSelected(
                    added,
                    `Dragging a ${bubble.what} onto the canvas did not select it.`,
                );
                await expect
                    .poll(() => getSelectedIndexes(page), {
                        timeout: slowed(15000),
                        message:
                            `After a ${bubble.what} was dragged onto the canvas, it should be the ` +
                            `only selected element; the element selected before should not be.`,
                    })
                    .toEqual([newIndex]);

                // The handles a person sees are on the control frame, which Bloom places over the
                // selected element. So the new element is the one that shows as selected only
                // when the frame's middle is on it, and not on the element selected before.
                await expect
                    .poll(
                        async () => {
                            const frame =
                                await getCanvasElementControlFrameRect(page);
                            const middle = {
                                x: frame.x + frame.width / 2,
                                y: frame.y + frame.height / 2,
                            };
                            const isOn = (rect: IRect) =>
                                middle.x >= rect.x &&
                                middle.x <= rect.x + rect.width &&
                                middle.y >= rect.y &&
                                middle.y <= rect.y + rect.height;
                            return (
                                isOn(
                                    await getRect(
                                        added,
                                        `the new ${bubble.what}`,
                                    ),
                                ) &&
                                !isOn(
                                    await getRect(
                                        canvasElement(page, firstIndex),
                                        "the element selected before",
                                    ),
                                )
                            );
                        },
                        {
                            timeout: slowed(15000),
                            message:
                                `After a ${bubble.what} was dragged onto the canvas, the ` +
                                `selection's handles should be on it.`,
                        },
                    )
                    .toBe(true);
            });
        }

        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
