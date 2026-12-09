// A click made while a page is still being set up keeps its focus.
//
// When the Edit tab opens a page, SetupElements (bloomEditing.ts) puts the focus in the text box
// that Bloom picks for the user (the first empty one), 250 ms after the page loads. A person who
// clicks in another text box in that time has said where they want to type, so the delayed focus
// must leave their click where it is (BL-17300; canvas-click-back-to-text-box.spec.ts covers the
// same delayed focus after a speech bubble is dropped). The test holds that delayed setup until it
// has clicked, then lets it run, and only then checks where the focus is.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    clickInGroup,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { holdDelayedSetupOfNextPage } from "../helpers/heldPageTimers";

test.use({
    collectionSpec: { name: "page-load-click-keeps-focus", languages: ["en"] },
});

const L1 = "en";
/** The page's own text boxes, not the picture's description. */
const TEXT_GROUP = ".bloom-translationGroup:not(.bloom-imageDescription)";

test("a click in a text box while the page is being set up keeps the focus there", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    // The front cover, to leave the page on and come back.
    const cover = (await getPages(page))[0];
    // A text box above the picture and one below it. With text in the top one, Bloom puts the
    // focus in the empty bottom one when the page opens.
    const pageId = await addPageAndGetId(page, "Image in Middle");
    await goToPage(page, pageId);
    await typeInGroup(page, TEXT_GROUP, L1, "Some text.");

    // Leave the page and come back by hand (not reloadPageBeingEdited), so that the hold applies
    // to this page's load and not to the cover's.
    await goToPage(page, cover.id);
    const delayedSetup = await holdDelayedSetupOfNextPage(page);
    await goToPage(page, pageId);
    await delayedSetup.waitUntilHeld();
    const top = await clickInGroup(page, TEXT_GROUP, L1, 0);
    await delayedSetup.release();
    await expect(
        top,
        "The page's delayed setup should leave the focus in the text box that was clicked while the page was being set up, not move it to the empty one below.",
    ).toBeFocused();
});
