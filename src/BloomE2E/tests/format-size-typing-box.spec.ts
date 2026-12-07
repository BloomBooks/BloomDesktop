// A click in the box at the top of the font size list, where a person types a size that the list
// does not offer, must leave the Format dialog open (BL-6245). The list belongs to select2, which
// puts its dropdown at the end of the page's body, outside the dialog.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
} from "../helpers/bookMaking";
import {
    isFormatDialogOpen,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
} from "../helpers/formatDialog";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "format-size-typing-box", languages: ["en"] },
});

test("clicking the font size typing box leaves the Format dialog open", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image");
    const [textPage] = await getContentPages(page);
    await goToPage(page, textPage.id);
    await clickInGroup(page, ".bloom-translationGroup", "en");
    await scrollFormatGearIntoView(page);
    await openFormatDialog(page);
    await showFormatDialogTab(page, "characters");

    const frame = editablePageFrame(page);
    await frame.locator("#size-select + .select2 .select2-selection").click();
    const typingBox = frame.locator(
        ".select2-container--open .select2-search__field",
    );
    await expect(
        typingBox,
        "The font size list did not open with its typing box.",
    ).toBeVisible({ timeout: slowed(15000) });

    await typingBox.click();

    expect(
        await isFormatDialogOpen(page),
        "Clicking the font size typing box closed the Format dialog.",
    ).toBe(true);
    await expect(
        typingBox,
        "Clicking the font size typing box closed the font size list.",
    ).toBeVisible();
    await typingBox.pressSequentially("13");
    await typingBox.press("Enter");
    await expect
        .poll(() => frame.locator("#size-select").inputValue(), {
            timeout: slowed(15000),
            message:
                "Typing 13 into the font size box did not select that size.",
        })
        .toBe("13");
});
