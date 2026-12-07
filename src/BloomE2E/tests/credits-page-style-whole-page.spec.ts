// Changing the font size of the credits page from one of its boxes changes all of the page's text
// (BL-4024).
//
// Every text on the credits page has the style "Credits Page": the acknowledgments, the copyright,
// the license, the ISBN label and the ISBN itself. A person who opens the Format dialog from the
// "Acknowledgments for this version" box and makes the text bigger expects the whole page to follow.
// In a collection whose Language 1 is the national language, it does. In a collection with a
// vernacular Language 1 and English as Language 2, the dialog changes only the English boxes, so
// the copyright, the license notes and the ISBN keep the old size, and the published credits page
// mixes two sizes.

import { expect, test } from "../fixtures/bloomTest";
import {
    clickInGroup,
    editablePageFrame,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import { goToCreditsPage } from "../helpers/creditsPage";
import {
    chooseFontSize,
    closeFormatDialog,
    getFontSizePtOf,
    openFormatDialog,
    showFormatDialogTab,
} from "../helpers/formatDialog";

test.use({
    collectionSpec: {
        name: "credits-page-style-whole-page",
        languages: ["tpi", "en"],
    },
});

test("A font size set from an English credits box reaches every text on the credits page", async ({
    page,
}) => {
    await makeBookFromTemplate(page, "Basic Book");
    await goToCreditsPage(page);

    await clickInGroup(page, ".versionAcknowledgments", "en");
    await openFormatDialog(page);
    await showFormatDialogTab(page, "characters");
    await chooseFontSize(page, 20);
    await closeFormatDialog(page);

    const credits = editablePageFrame(page).locator(".bloom-page");
    const edited = credits
        .locator(".versionAcknowledgments .bloom-editable[lang='en']")
        .first();
    expect(await getFontSizePtOf(edited)).toBeCloseTo(20, 0);

    const others = {
        copyright: credits.locator(".copyright").first(),
        "license notes": credits.locator(".licenseNotes").first(),
        "ISBN label": credits.locator(".ISBNContainer > span").first(),
        ISBN: credits
            .locator(".ISBNContainer .bloom-editable[lang='*']")
            .first(),
    };
    for (const [name, box] of Object.entries(others)) {
        expect
            .soft(
                await getFontSizePtOf(box),
                `The ${name} did not take the size set for the credits page.`,
            )
            .toBeCloseTo(20, 0);
    }
});
