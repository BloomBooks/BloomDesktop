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
// The collection's font is not Andika, Bloom's fallback, so that a template that ignored the
// collection's font would fail.
//
// Each book gets a "Just Text" page, whose one text box is in Normal. What the box shows (measured
// on the box and on its text's paragraph) is read twice, the second time after the page has been saved and opened again, so that a style that
// lasted only until the first save would fail. The Format dialog of the box must show the same
// style, font, size and line spacing, since that is where a person sees "the fonts/sizes in
// Normal".

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    clickInGroup,
    editablePageFrame,
    getShownPageId,
    makeBookFromTemplate,
    reloadPageBeingEdited,
    typeInGroup,
} from "../helpers/bookMaking";
import { cssPxToPt } from "../helpers/cssValues";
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
import { slowed } from "../fixtures/slowMode";
import {
    waitForLevelToBeRecordedInTheBook,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";

const LANG = "en";
const GROUP = ".bloom-translationGroup";
/**
 * The collection's font for its language. Not Andika, which is Bloom's fallback, so that a book
 * that ignored the collection's font would show something else.
 */
const COLLECTION_FONT = "ABeeZee";

test.use({
    collectionSpec: {
        name: "reader-template-normal-fonts",
        languages: [LANG],
        fonts: [COLLECTION_FONT],
    },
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
    const look = { fontFamily, fontSizePt, lineSpacing };
    // The box's computed style is what the Format dialog reads too, so also measure the text's own
    // paragraph, which a rule of its own could draw differently from the box.
    expect(
        await readTextParagraphs(page),
        "The text's paragraph should be drawn as its box's style says.",
    ).toEqual([look]);
    return look;
};

/** The look of each paragraph of text in the page's text box, measured on the paragraph itself. */
const readTextParagraphs = async (page: Page): Promise<INormalLook[]> => {
    const raw = await editablePageFrame(page).evaluate((lang) => {
        const paragraphs = Array.from(
            document.querySelectorAll(
                `.bloom-page .bloom-translationGroup .bloom-editable[lang="${lang}"] p`,
            ),
        ).filter((p) => (p.textContent ?? "").trim() !== "");
        return paragraphs.map((p) => {
            const style = getComputedStyle(p);
            return {
                fontFamily: style.fontFamily,
                fontSize: style.fontSize,
                lineHeight: style.lineHeight,
            };
        });
    }, LANG);
    return raw.map((r) => ({
        fontFamily: r.fontFamily.replace(/^["']|["']$/g, ""),
        fontSizePt: cssPxToPt(r.fontSize),
        lineSpacing:
            Math.round(
                (parseFloat(r.lineHeight) / parseFloat(r.fontSize)) * 10,
            ) / 10,
    }));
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
    const bookFolder = await makeBookFromTemplate(page, template);
    if (template === "Leveled Reader") {
        // The Leveled Reader opens with the book and restores its level; for a new book Bloom
        // then saves that level on the body and reloads the page (EditingModel.
        // EnsureLevelAttrCorrect). Bloom drops an add-page request that arrives during that
        // reload, so wait it out first.
        await waitForReaderToolToRestore(page, "leveledReader", bookFolder);
        await waitForLevelToBeRecordedInTheBook(page, bookFolder);
    }
    const pageId = await addPageAndGetId(page, "Just Text");
    await expect
        .poll(() => getShownPageId(page), {
            timeout: slowed(30000),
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
        basicBook.fontFamily,
        "Basic Book's Normal should be in the collection's font.",
    ).toBe(COLLECTION_FONT);

    expect(
        await makeBookAndReadNormal(page, "Leveled Reader"),
        "The Leveled Reader template keeps Basic Book's Normal.",
    ).toEqual(basicBook);

    expect(
        await makeBookAndReadNormal(page, "Decodable Reader"),
        "The Decodable Reader template makes Normal 22pt with a line spacing of 1.5, in the collection's font.",
    ).toEqual({
        fontFamily: COLLECTION_FONT,
        fontSizePt: 22,
        lineSpacing: 1.5,
    });
});
