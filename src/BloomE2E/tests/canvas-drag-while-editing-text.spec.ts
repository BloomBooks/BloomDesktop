// Dragging a canvas element whose text is being edited, with the suite's drag helper.
//
// A press on text that is being edited places the caret there and selects text as the pointer
// moves; it does not take hold of the element. Something other than a test can start editing an
// element's text between two steps: on the nightly runner Bloom's window takes the foreground,
// which can give the focus back to the text that last had a selection. So dragCanvasElementBy
// takes the element out of text editing before it presses, and this test holds it to that: it
// starts editing a speech bubble's text on purpose and checks that the helper's drag still moves
// the bubble (BL-17606).

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    dragCanvasElementBy,
    startEditingSelectedCanvasElementText,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { watchForScriptErrors } from "../helpers/scriptErrors";

test.use({
    collectionSpec: {
        name: "canvas-drag-while-editing-text",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test("Dragging a speech bubble whose text is being edited moves the bubble", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    const errors = watchForScriptErrors(page);
    try {
        const { index } = await addCanvasPageWithElement(page, "speech");
        await startEditingSelectedCanvasElementText(page);
        // Without Ctrl, as a person drags: with Ctrl held, Bloom takes hold of the element even
        // through text that is being edited, so such a drag would not show the helper's part.
        const { before, after } = await dragCanvasElementBy(page, 37, 29);
        expect(
            Math.abs(after.x - before.x) + Math.abs(after.y - before.y),
            "The bubble whose text was being edited should have moved with the pointer.",
        ).toBeGreaterThan(20);
        await expect(
            canvasElement(page, index),
            "After the drag, the bubble should still be the selected element.",
        ).toHaveAttribute("data-bloom-active", "true");
        expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
    } finally {
        errors.stop();
    }
});
