// A first click on a canvas element selects it without putting the caret in its text. When the
// caret was in the page's own text box (one that is not in any canvas element), that click must
// still take the caret out of it: otherwise Backspace, meant to delete the element just selected,
// deletes a letter of the page's text instead, and typing goes on into the page's text.
//
// The page is a "Basic Text & Image" page, whose picture box is a canvas that takes speech
// bubbles and tables from the Canvas tool, beside a text box of the page's own.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
    getCanvasElementCount,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { getBlockText } from "../helpers/inlineImages";
import { pressKey } from "../helpers/keys";
import { realClick } from "../helpers/realClick";
import { cellTextBox, waitForTableAttached } from "../helpers/tables";
import { enableToolForBook } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "canvas-first-click-from-page-text",
        languages: ["en"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

/** The picture box of an ordinary page, which takes canvas elements. */
const PICTURE_BOX = ".bloom-canvas";
/** The page's own text box: not a canvas element's, and not a picture's description. */
const TEXT_GROUP =
    ".bloom-translationGroup:not(.bloom-canvas-element *):not(.bloom-imageDescription)";
const PAGE_TEXT = "Apple";

test("a first click on a canvas element takes the caret out of the page's text", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));
    await step(
        'Make a book with a "Basic Text & Image" page that the Canvas tool can add to',
        async () => {
            const bookFolder = await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Basic Text & Image");
            await enableToolForBook(page, bookFolder, "canvas");
            const [textPage] = await getContentPages(page);
            await goToPage(page, textPage.id);
        },
    );

    // Each kind of element is put on the picture, then the caret goes into the page's text, and
    // one click on the element and a Backspace should delete the element, not a letter.
    const kinds = [
        {
            name: "speech bubble",
            add: async () =>
                dragPaletteItemOntoCanvas(
                    page,
                    "speech",
                    { xFraction: 0.3, yFraction: 0.3 },
                    PICTURE_BOX,
                ),
            pressPoint: (index: number) => canvasElement(page, index),
        },
        {
            name: "table",
            add: async () => {
                const index = await dragPaletteItemOntoCanvas(
                    page,
                    "table",
                    { xFraction: 0.5, yFraction: 0.5 },
                    PICTURE_BOX,
                );
                await waitForTableAttached(page);
                return index;
            },
            // The text of a cell: the press this card is about.
            pressPoint: async () => cellTextBox(page, 0, 0, "en"),
        },
    ];

    for (const kind of kinds) {
        await step(
            `Type in the page's text, then click once on a ${kind.name} and press Backspace`,
            async () => {
                const index = await kind.add();
                await typeInGroup(page, TEXT_GROUP, "en", PAGE_TEXT);
                const element = canvasElement(page, index);
                // Sanity checks: the element is there and not selected, and the caret is in the
                // page's text, so the click below is a first click made while typing there.
                await expect(
                    element,
                    `Typing in the page's text should have left the ${kind.name} unselected.`,
                ).not.toHaveAttribute("data-bloom-active", "true");
                expect(await getBlockText(page, TEXT_GROUP, "en")).toBe(
                    PAGE_TEXT,
                );
                const before = await getCanvasElementCount(page);

                await realClick(await kind.pressPoint(index));
                await expect(
                    element,
                    `One click on the ${kind.name} should have selected it.`,
                ).toHaveAttribute("data-bloom-active", "true", {
                    timeout: slowed(15000),
                });
                await pressKey(page, "Backspace");

                await expect
                    .poll(async () => getCanvasElementCount(page), {
                        timeout: slowed(15000),
                        message: `Backspace should have deleted the selected ${kind.name}.`,
                    })
                    .toBe(before - 1);
                expect(
                    await getBlockText(page, TEXT_GROUP, "en"),
                    `Backspace after one click on the ${kind.name} should not have changed the ` +
                        "page's own text.",
                ).toBe(PAGE_TEXT);
            },
        );
    }
});
