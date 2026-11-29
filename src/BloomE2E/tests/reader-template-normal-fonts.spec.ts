// A book made from one of the reader templates gets the Normal style's font and size that the
// template gives it, both on the page and in the Format dialog. Automates the manual test "LR
// Template Normal Fonts" (Test Case ID 454): "The fonts/sizes in Normal that come from each
// template should be there."
//
// Bloom has two reader templates. The Decodable Reader template makes Normal bigger than usual,
// 22pt with a line spacing of 1.5, for beginning readers (its own stylesheet, "Decodable
// Reader.less", which Bloom copies into each book made from it). The Leveled Reader template keeps
// Basic Book's Normal. So the test makes a Basic Book first, to learn what Normal is there, and
// then a book from each reader template, and compares.
//
// Each book gets a "Just Text" page, whose one text box is in Normal. What the box shows is read
// twice, the second time after the page has been saved and opened again, so that a style that
// lasted only until the first save would fail. The Format dialog of the box must show the same
// style, font, size and line spacing, since that is where a person sees "the fonts/sizes in
// Normal".

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    clickInGroup,
    getShownPageId,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    closeFormatDialog,
    getFontShown,
    getFontSizeShown,
    getLineSpacingShown,
    getStyleIdShown,
    getTextBoxFormatting,
    openFormatDialog,
    scrollFormatGearIntoView,
    showFormatDialogTab,
} from "../helpers/formatDialog";

const LANG = "en";
const GROUP = ".bloom-translationGroup";

test.use({
    collectionSpec: { name: "reader-template-normal-fonts", languages: [LANG] },
});

/** How the Normal text of a book looks: on the page, and in the Format dialog of its box. */
interface INormalLook {
    fontFamily: string;
    fontSizePt: number;
    /** As a multiple of the font size, to one decimal. */
    lineSpacing: number;
}

/** The look of the one text box on the "Just Text" page being shown, which must be in Normal. */
const readNormalBox = async (page: Page): Promise<INormalLook> => {
    const boxes = await getTextBoxFormatting(page);
    expect(
        boxes.map((b) => ({ group: b.group, lang: b.lang, style: b.style })),
        'A "Just Text" page should have one text box, in Normal.',
    ).toEqual([{ group: 0, lang: LANG, style: "normal" }]);
    const { fontFamily, fontSizePt, lineSpacing } = boxes[0];
    return { fontFamily, fontSizePt, lineSpacing };
};

/**
 * Make a book from `template`, give it a "Just Text" page with some text, and return how its Normal
 * text looks, after checking that it looks the same once the page was saved and opened again, and
 * that the Format dialog of the box shows the same.
 */
const makeBookAndReadNormal = async (
    page: Page,
    template: string,
): Promise<INormalLook> => {
    await makeBookFromTemplate(page, template);
    const pageId = await addPageAndGetId(page, "Just Text");
    await expect
        .poll(() => getShownPageId(page), {
            timeout: 30000,
            message: `Bloom did not show the new "Just Text" page of the ${template} book.`,
        })
        .toBe(pageId);
    await typeInGroup(page, GROUP, LANG, "The cat sat on the mat.");

    const shown = await readNormalBox(page);
    await reloadPageBeingEdited(page);
    expect(
        await readNormalBox(page),
        `Normal in the ${template} book should look the same after the page was saved and opened again.`,
    ).toEqual(shown);

    await clickInGroup(page, GROUP, LANG);
    await scrollFormatGearIntoView(page);
    await openFormatDialog(page);
    await showFormatDialogTab(page, "styleName");
    const styleInDialog = await getStyleIdShown(page);
    await showFormatDialogTab(page, "characters");
    const inDialog = {
        style: styleInDialog,
        font: await getFontShown(page),
        sizePt: await getFontSizeShown(page),
        lineSpacing: Number(await getLineSpacingShown(page)),
    };
    await closeFormatDialog(page);
    expect(
        inDialog,
        `The Format dialog of the ${template} book's text box should show Normal as the page draws it.`,
    ).toEqual({
        style: "normal",
        font: shown.fontFamily,
        sizePt: shown.fontSizePt,
        lineSpacing: shown.lineSpacing,
    });
    return shown;
};

test("books made from the reader templates get the Normal font and size of their template [Test Case ID 454]", async ({
    page,
}) => {
    const basicBook = await makeBookAndReadNormal(page, "Basic Book");
    // Sanity check: the Decodable Reader's size must differ from Basic Book's, or the check below
    // could not tell its template's Normal from Basic Book's.
    expect(basicBook.fontSizePt).not.toBe(22);

    expect(
        await makeBookAndReadNormal(page, "Leveled Reader"),
        "The Leveled Reader template keeps Basic Book's Normal.",
    ).toEqual(basicBook);

    expect(
        await makeBookAndReadNormal(page, "Decodable Reader"),
        "The Decodable Reader template makes Normal 22pt with a line spacing of 1.5, in the collection's font.",
    ).toEqual({
        fontFamily: basicBook.fontFamily,
        fontSizePt: 22,
        lineSpacing: 1.5,
    });
});
