// After a speech bubble is put on a page's picture, a click in the page's own text box puts the
// caret there, so typing goes into that text box. BL-14068 once lost that caret: the click moved
// the selection away from the bubble, and Bloom then removed every text selection on the page,
// the caret just made in the text box included, so the keys typed went nowhere.
//
// Automates "Selection Lost Moving To Text" (Test Case ID 722), with the steps of its older form
// (bloom-test-cases TC506): on a "Basic Text & Picture" page, turn on the Canvas tool (once called
// Overlay Tools) in the toolbox's More... menu, drag a speech bubble onto the picture, click the
// text box, and type "This is for testing purpose". The case starts from a book made from The Moon
// and the Cap; the test starts from a Basic Book, since the source book plays no part in the
// steps that follow. The text is typed with real key presses, since the case is about where keys
// go. The test also does the same after the bubble was selected by a click, the other way a bubble
// comes to be the selected element.
//
// The test clicks as soon as the bubble is in place, which a quick person can do too. Bloom then
// puts the focus back into the new bubble 250 ms after the drop (BL-17300), so this test passes
// only once that is fixed.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getCaretOffset,
    getContentPages,
    goToPage,
    groupTextBox,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
    expectCanvasElementSelected,
    selectCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { typeWithKeys } from "../helpers/keys";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { enableToolForBook } from "../helpers/toolbox";

test.use({
    collectionSpec: {
        name: "canvas-click-back-to-text-box",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const L1 = "en";
/** The picture box of an ordinary page, which the speech bubble is put on. */
const PICTURE_BOX = ".bloom-canvas";
/** The page's own text box: not a bubble's, and not a picture's description. */
const TEXT_GROUP =
    ".bloom-translationGroup:not(.bloom-canvas-element *):not(.bloom-imageDescription)";
const TYPED = "This is for testing purpose";

/** How the bubble came to be the selected element before the click in the text box. */
const kWays: { name: string; clickBubbleFirst: boolean }[] = [
    { name: "just dropped onto the picture", clickBubbleFirst: false },
    { name: "selected by a click", clickBubbleFirst: true },
];

for (const way of kWays) {
    test(`after a speech bubble ${way.name}, a click in the text box lets typing go there [Test Case ID 722]`, async ({
        page,
        step,
    }) => {
        test.setTimeout(240000);
        const bookFolder = await makeBookFromTemplate(page, "Basic Book");
        const errors = watchForScriptErrors(page);
        try {
            await step(
                'Add a "Basic Text & Image" page and turn on the Canvas tool',
                async () => {
                    const before = (await getContentPages(page)).map(
                        (p) => p.id,
                    );
                    await addPage(page, "Basic Text & Image");
                    const added = (await getContentPages(page)).find(
                        (p) => !before.includes(p.id),
                    );
                    if (!added)
                        throw new Error(
                            'Adding a "Basic Text & Image" page added no content page.',
                        );
                    await goToPage(page, added.id);
                    await enableToolForBook(page, bookFolder, "canvas");
                },
            );

            const bubble = await step(
                "Drag a speech bubble onto the picture",
                async () => {
                    const index = await dragPaletteItemOntoCanvas(
                        page,
                        "speech",
                        { xFraction: 0.3, yFraction: 0.3 },
                        PICTURE_BOX,
                    );
                    if (way.clickBubbleFirst)
                        await selectCanvasElement(page, index);
                    const element = canvasElement(page, index);
                    // The case's point is moving away from a selected bubble, so make sure the
                    // bubble is the selected element before the click in the text box.
                    await expectCanvasElementSelected(
                        element,
                        `test setup: the speech bubble ${way.name} should be selected.`,
                    );
                    return element;
                },
            );
            if (!bubble) throw new Error("The speech bubble was not added.");

            await step(
                `Click in the text box and type "${TYPED}"`,
                async () => {
                    const box = groupTextBox(page, TEXT_GROUP, L1);
                    await box.click();
                    await expect(
                        box,
                        "Clicking in the text box after the speech bubble should give the text box the focus.",
                    ).toBeFocused({ timeout: 15000 });
                    // The bug left the focus in the text box but no caret anywhere, so check the
                    // caret itself before typing.
                    await expect
                        .poll(() => getCaretOffset(box), {
                            timeout: 15000,
                            message:
                                "Clicking in the text box after the speech bubble should put the caret in the text box.",
                        })
                        .toBeGreaterThanOrEqual(0);
                    await typeWithKeys(page, TYPED);
                    await expect(
                        box,
                        "The keys typed after clicking in the text box should appear in the text box.",
                    ).toHaveText(TYPED, { timeout: 15000, useInnerText: true });
                    await expect(
                        bubble,
                        "The keys typed after clicking in the text box should not go into the speech bubble.",
                    ).not.toContainText(TYPED);
                },
            );
            expect(errors.errors(), "Bloom raised a script error.").toEqual([]);
        } finally {
            errors.stop();
        }
    });
}
