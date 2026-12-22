// A canvas element dropped on a Canvas page stays on the page when the person leaves the page
// before the element's text box has a ready editor (BL-17607).
//
// On a Canvas page with no text box, the first editor the page makes is the one on the dropped
// element's text box, and that editor has to fetch CKEditor's config file first. Until it is ready,
// the page holds back the snapshot that carries the new element (see attachToCkEditor in
// bloomEditing.ts), and a save in Bloom waits for a busy page only so long. This test holds the
// config file back, drops a speech bubble, adds a page at once, and checks that the bubble was
// saved.

import { expect, test } from "../fixtures/bloomTest";
import { addPage, goToPage, makeBookFromTemplate } from "../helpers/bookMaking";
import {
    addCanvasPageWithElement,
    canvasElements,
    dragPaletteItemOntoCanvas,
} from "../helpers/canvasElements";
import { readSavedBubbleSpecs } from "../helpers/canvasToolOptions";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { holdNextRequest } from "../helpers/heldRequest";

test.use({
    collectionSpec: {
        name: "canvas-element-kept",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

test("A speech bubble dropped on a Canvas page is saved when a page is added before its editor is ready", async ({
    page,
}) => {
    const folder = await makeBookFromTemplate(page, "Basic Book");
    // A Canvas page with an image element on it: an image element has no text box, so the page
    // still has no editor, and the Canvas tool is open, as it is when a person drops elements.
    const { pageId } = await addCanvasPageWithElement(page, "image");
    const before = await canvasElements(page).count();

    const hold = await holdNextRequest(page, "**/lib/ckeditor/config.js*");
    try {
        await dragPaletteItemOntoCanvas(page, "speech", {
            xFraction: 0.6,
            yFraction: 0.6,
        });
        // The bubble's editor is the page's first, so it asks for the config file, which is held.
        await hold.requested;

        // THE ACTION UNDER TEST: leave the bubble's page, before its editor is ready.
        await addPage(page, "Canvas");
    } finally {
        await hold.stop();
    }

    const saved = await readSavedBubbleSpecs(page, folder, pageId);
    expect(
        saved.length,
        "The book on disk should hold the dropped speech bubble on its page.",
    ).toBe(before + 1);
    expect(
        saved[before]?.style,
        "The element saved last on the page should be the speech bubble.",
    ).toBe("speech");
    await goToPage(page, pageId);
    await expect(
        canvasElements(page),
        "Back on its page, the dropped speech bubble should still be there.",
    ).toHaveCount(before + 1);
});
