// A change made in the Format dialog changes a named style (such as normal-style) for the whole
// book. The Edit tab's page list should show it in the thumbnails once the person moves to another
// page, as it shows any other change to a page (BL-4514).
//
// The page list's document takes the book's <head>, and with it the userModifiedStyles <style>
// element, only when Bloom builds that document; a thumbnail's refresh fetches the page's own div
// and nothing else. So a style that the Format dialog changes keeps its old look in the
// thumbnails until the page list is built again.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    clickInGroup,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    chooseAlignment,
    closeFormatDialog,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
} from "../helpers/formatDialog";
import { pageListFrame } from "../helpers/pageThumbnails";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "thumbnails-show-style-changes",
        languages: ["en"],
    },
});

const GROUP = ".bloom-translationGroup";

test("a style change in the Format dialog shows in the page's thumbnail (BL-4514)", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Just Text");
    await addPage(page, "Just Text");
    const [styledPage, otherPage] = await getContentPages(page);
    await goToPage(page, styledPage.id);
    await typeInGroup(page, GROUP, "en", "Text that the Format dialog centres");

    await clickInGroup(page, GROUP, "en", 0);
    await scrollFormatGearIntoView(page);
    await openFormatDialog(page);
    await showFormatDialogTab(page, "paragraph");
    await chooseAlignment(page, "center");
    await closeFormatDialog(page);

    const alignmentOnPage = await editablePageFrame(page)
        .locator(`${GROUP} .bloom-editable[lang='en']:visible`)
        .first()
        .evaluate((box) => getComputedStyle(box).textAlign);
    expect(
        alignmentOnPage,
        "test setup: the Format dialog did not centre the text on the page",
    ).toBe("center");

    // Moving to another page saves the styled page and refreshes its thumbnail.
    await goToPage(page, otherPage.id);

    const boxInThumbnail = pageListFrame(page)
        .locator(
            `#pageGridWrapper .gridItem[id="${styledPage.id}"] ${GROUP} .bloom-editable[lang='en']`,
        )
        .first();
    await expect
        .poll(
            () =>
                boxInThumbnail
                    .evaluate((box) => getComputedStyle(box).textAlign)
                    .catch(() => "not drawn yet"),
            {
                timeout: slowed(20000),
                message:
                    "The page's thumbnail never showed the alignment that the Format dialog gave its style.",
            },
        )
        .toBe("center");
});
