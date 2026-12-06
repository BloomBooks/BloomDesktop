// Every text box's selection toolbar offers the hyperlink button, however long Bloom takes to
// answer the request for the button's label (BL-16238).
//
// BloomField.WireToCKEditor adds the button ("SetupLink") in the callback of getLocalization, which
// asks Bloom over HTTP for "EditTab.SetupHyperlink", once for every text box. CKEditor's
// floatingspace plugin builds a box's toolbar from the buttons that exist when the editor fires
// "loaded". A box whose answer arrives after that gets a toolbar without the button, and it never
// gets one. A page with many boxes, such as one that Bloom has just rebuilt after Change Layout,
// makes many such requests at once, and the late ones can lose the race.

import { expect, test } from "../fixtures/bloomTest";
import {
    editablePageFrame,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { addCustomTextPage, setChangeLayoutMode } from "../helpers/origami";
import { waitForEditorsToBeReady } from "../helpers/ckeditorStartup";
import { selectLastWordIn } from "../helpers/selectionToolbar";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "selection-toolbar-hyperlink-button",
        languages: ["en"],
    },
});

const kLabelRequest = "**/i18n/translate?*key=EditTab.SetupHyperlink*";
const kLabelDelayMs = 4000;

test("the hyperlink button is on the toolbar when its label comes back after the editor has loaded", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addCustomTextPage(page);
    await typeInGroup(page, ".bloom-translationGroup", "en", "January link");

    // Turning Change Layout off makes Bloom rebuild the page, whose box then asks for the label.
    // Bloom answers late here, as it may while it serves the many requests of a rebuilt page.
    await setChangeLayoutMode(page, true);
    let answersDelayed = 0;
    await page.context().route(kLabelRequest, async (route) => {
        answersDelayed++;
        await new Promise((resolve) => setTimeout(resolve, kLabelDelayMs));
        await route.continue().catch(() => {});
    });
    await setChangeLayoutMode(page, false);
    await waitForEditorsToBeReady(page);
    // Let the late answer reach the page before looking at the toolbar.
    await page.waitForTimeout(kLabelDelayMs + 1000);
    expect(
        answersDelayed,
        "The rebuilt page should have asked Bloom for the hyperlink button's label.",
    ).toBeGreaterThan(0);

    const box = editablePageFrame(page)
        .locator(".bloom-translationGroup .bloom-editable[lang='en']")
        .first();
    await selectLastWordIn(page, box);
    await expect(
        editablePageFrame(page).locator(
            "div.cke:not(.cke_panel):visible .cke_button__setuplink",
        ),
        "The selection toolbar should offer the hyperlink button.",
    ).toHaveCount(1);
});
