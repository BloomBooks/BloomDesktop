// A picture on a canvas stays selected when it was selected straight after typing in a caption.
//
// Half a second after the last key comes up in a text box, the toolbox runs its markup pass
// (handlePageEditing in pageEditingMarkup.ts), which records the caret in that box and puts it
// back afterwards. Putting the caret back in a box focuses it, and a focused box makes its canvas
// element the selected one. So when a person typed in a caption and, within that half second,
// dropped a picture from the palette (which selects it), and perhaps clicked it, the pass took the
// selection back to the caption: the picture's handles and toolbar went, and the Canvas tool showed
// the caption's settings. The nightly's image-description-keeps-overlays test failed this way
// (BL-17244), when its click on a video came 0.4 s after it typed a caption.
//
// The test holds the markup pass until it has selected the picture, so that the pass always comes
// after the selection, as it did for that quick person.
//
// Then it clicks back in the caption and types. The pass takes its marker spans out of a caption
// that has lost the focus, and CKEditor's locked copy of the caption's selection still pointed
// past them, so the click back made CKEditor throw "Cannot read properties of null (reading
// 'type')" (BL-17447).

import { expect, test } from "../fixtures/bloomTest";
import { makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElement,
    canvasElementTextBox,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    getCanvasElementText,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { holdMarkupPass } from "../helpers/heldPageTimers";
import { realClick } from "../helpers/realClick";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-selection-survives-markup-pass",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const CAPTION_TEXT = "A house in the hills.";
const MORE_TEXT = " And a river.";

/** What the person does with the picture straight after the typing. */
const kWays: { name: string; clickAfterDrop: boolean }[] = [
    { name: "dropped from the palette", clickAfterDrop: false },
    { name: "dropped from the palette and clicked", clickAfterDrop: true },
];

for (const way of kWays) {
    test(`a picture ${way.name} straight after typing in a caption stays selected`, async ({
        page,
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(240000));

        const caption = await step(
            "Make a Canvas page with a caption",
            async () => {
                await makeBookFromTemplate(page, "Basic Book");
                const { index } = await addCanvasPageWithElement(
                    page,
                    "caption",
                    { xFraction: 0.6, yFraction: 0.8 },
                );
                return index;
            },
        );
        if (caption === undefined)
            throw new Error("The caption was not added.");

        const markupPass = await holdMarkupPass(page);
        const picture = await step(
            `Type in the caption, and select the picture before the markup pass runs`,
            async () => {
                await typeInCanvasElement(page, CAPTION_TEXT);
                await markupPass.waitUntilHeld();
                const index = await dragPaletteItemOntoCanvas(page, "image", {
                    xFraction: 0.3,
                    yFraction: 0.3,
                });
                const element = way.clickAfterDrop
                    ? await selectCanvasElement(page, index)
                    : canvasElement(page, index);
                await expectCanvasElementSelected(
                    element,
                    `test setup: the picture ${way.name} should be selected.`,
                );
                return element;
            },
        );
        if (!picture) throw new Error("The picture was never selected.");

        await step(
            "Let the markup pass run, and check that the picture is still the selected element",
            async () => {
                await markupPass.release();
                // Read once, now that the pass has run: the bug took the selection away in the
                // pass itself, and nothing gives it back.
                expect(
                    await picture.getAttribute("data-bloom-active"),
                    "The markup pass after typing in the caption should leave the picture selected, " +
                        "not select the caption again.",
                ).toBe("true");
                expect(
                    await canvasElement(page, caption).getAttribute(
                        "data-bloom-active",
                    ),
                    "The caption should not be selected again.",
                ).not.toBe("true");
                expect(
                    await getCanvasElementText(page, caption),
                    "The caption should keep its words through the markup pass.",
                ).toBe(CAPTION_TEXT);
            },
        );

        await step(
            "Click back in the caption and type, and check that Bloom reported no problem",
            async () => {
                // Only what the click back and the typing bring counts.
                bloomApp.takeNonFatalProblems();
                await selectCanvasElement(page, caption);
                await realClick(canvasElementTextBox(page, caption));
                // Ctrl+End, not End: the caption may wrap, and End only goes to the end of a line.
                await page.keyboard.press("Control+End");
                await page.keyboard.type(MORE_TEXT);
                await expect
                    .poll(() => getCanvasElementText(page, caption), {
                        message:
                            "The words typed after clicking back in the caption should follow its first words.",
                    })
                    .toBe(CAPTION_TEXT + MORE_TEXT);
                // Under --e2e Bloom reports a JavaScript error with NonFatalProblem only on stderr.
                expect(
                    bloomApp.takeNonFatalProblems(),
                    "Clicking back in the caption and typing should not make CKEditor throw.",
                ).toEqual([]);
            },
        );
    });
}
