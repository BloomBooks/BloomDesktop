// With the UI in French, the Format dialog writes its decimal numbers with a comma: the line
// spacings on the Characters tab and the spaces between paragraphs on the Paragraph tab.
// Automates the manual test "French UI Comma Decimals" [Test Case ID 373] (BL-12451 was this
// going wrong in the line spacing list).
//
// The dialog formats each number in the UI language (StyleEditor.populateSelect), not in the
// regional format Windows is set to (BL-16254), so the test needs no particular Windows setting.
// It reads the lists in English first, which is what shows that the comma comes from the change
// of language. The case's restart is needed: Bloom reloads its workspace by itself when the UI
// language changes, but its web views keep the language they started with until Bloom restarts
// (WebView2Browser.cs), so until then the dialog still writes points.
//
// The book is made in English, before the UI language changes, because the helpers that make it
// find the template and its pages by their English names.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    clickInGroup,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { selectBook } from "../helpers/collection";
import {
    chooseLineSpacing,
    closeFormatDialog,
    getTextBoxFormatting,
    openFormatDialog,
    readSpacingListShown,
    scrollFormatGearIntoView,
    showFormatDialogTab,
    type ISpacingListShown,
} from "../helpers/formatDialog";
import {
    chooseUiLanguage,
    getCurrentUiLanguageTag,
    setUiStateViaApi,
} from "../helpers/uiLanguage";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "french-ui-comma-decimals", languages: ["en"] },
});

const LANG = "en";
const GROUP = ".bloom-translationGroup";

/** The line spacings the Characters tab lists, as it writes them in English. */
const LINE_SPACINGS_EN = [
    "0.7",
    "0.8",
    "1",
    "1.1",
    "1.2",
    "1.3",
    "1.4",
    "1.5",
    "1.6",
    "1.8",
    "2",
    "2.5",
    "3",
];
/** The same spacings as it writes them in French. */
const LINE_SPACINGS_FR = [
    "0,7",
    "0,8",
    "1",
    "1,1",
    "1,2",
    "1,3",
    "1,4",
    "1,5",
    "1,6",
    "1,8",
    "2",
    "2,5",
    "3",
];
/** The spaces between paragraphs the Paragraph tab lists, in English and in French. */
const PARAGRAPH_SPACINGS_EN = ["0", "0.5", "0.75", "1", "1.25"];
const PARAGRAPH_SPACINGS_FR = ["0", "0,5", "0,75", "1", "1,25"];

test("with the UI in French, the Format dialog writes decimals with a comma [Test Case ID 373]", async ({
    bloomApp,
    step,
}) => {
    // Launching Bloom, making the book and a change of UI language, which reloads the workspace.
    test.setTimeout(slowed(420000));

    const made = await step(
        "Make a book with a text page, in English",
        async () => {
            // On a machine where Bloom starts in another language, its web views keep that
            // language until Bloom restarts, so the English baseline needs a restart too.
            if ((await getCurrentUiLanguageTag(bloomApp.page)) !== "en") {
                await setUiStateViaApi(bloomApp, "en", false);
                await bloomApp.restart();
            }
            const page = bloomApp.page;
            const folder = await makeBookFromTemplate(page, "Basic Book");
            const id = await addPageAndGetId(page, "Basic Text & Image");
            await goToPage(page, id);
            await typeInGroup(page, GROUP, LANG, "Some text.\nMore text.");
            return { bookFolder: folder, pageId: id };
        },
    );
    // step returns undefined only for a step marked fixme, which this one is not.
    const { bookFolder, pageId } = made!;

    /** Open the Format dialog on the page's text box and read both lists of numbers. */
    const readBothLists = async (): Promise<{
        line: ISpacingListShown;
        paragraph: ISpacingListShown;
    }> => {
        const page = bloomApp.page;
        await goToPage(page, pageId);
        await clickInGroup(page, GROUP, LANG);
        await scrollFormatGearIntoView(page);
        await openFormatDialog(page);
        await showFormatDialogTab(page, "characters");
        const line = await readSpacingListShown(page, "lineSpacing");
        await showFormatDialogTab(page, "paragraph");
        const paragraph = await readSpacingListShown(page, "paragraphSpacing");
        return { line, paragraph };
    };

    await step("Read the spacing lists in English, with points", async () => {
        const { line, paragraph } = await readBothLists();
        expect(
            line.entries,
            "In English the line spacings should be written with a point.",
        ).toEqual(LINE_SPACINGS_EN);
        expect(
            paragraph.entries,
            "In English the paragraph spacings should be written with a point.",
        ).toEqual(PARAGRAPH_SPACINGS_EN);
        await closeFormatDialog(bloomApp.page);
    });

    await step("Change the UI language to French", async () => {
        await switchTab(bloomApp.page, "collection");
        await chooseUiLanguage(bloomApp, "fr");
    });

    await step("Restart Bloom", async () => {
        // The language of Bloom's web views is set once, when Bloom starts (see
        // WebView2Browser.cs), which is why the case asks for a restart.
        await bloomApp.restart();
        expect(
            await getCurrentUiLanguageTag(bloomApp.page),
            "Bloom should come back with its UI in French.",
        ).toBe("fr");
        await selectBook(bloomApp.page, bookFolder);
        await switchTab(bloomApp.page, "edit");
    });

    await step("Read the spacing lists in French, with commas", async () => {
        const { line, paragraph } = await readBothLists();
        expect(
            line.entries,
            "In French the line spacings should be written with a comma.",
        ).toEqual(LINE_SPACINGS_FR);
        expect(
            LINE_SPACINGS_FR,
            "The control should show one of the entries of its list.",
        ).toContain(line.chosen);
        expect(
            paragraph.entries,
            "In French the paragraph spacings should be written with a comma.",
        ).toEqual(PARAGRAPH_SPACINGS_FR);
        expect(
            PARAGRAPH_SPACINGS_FR,
            "The control should show one of the entries of its list.",
        ).toContain(paragraph.chosen);
    });

    await step("Choose 2,5 as the line spacing", async () => {
        const page = bloomApp.page;
        const before = (await getTextBoxFormatting(page)).find(
            (b) => b.lang === LANG,
        )!;
        // Sanity check: the text must not already have the spacing about to be chosen.
        expect(before.lineSpacing).not.toBe(2.5);
        await showFormatDialogTab(page, "characters");
        await chooseLineSpacing(page, "2.5");
        expect(
            (await readSpacingListShown(page, "lineSpacing")).chosen,
            "After choosing 2,5 the control should show it with a comma.",
        ).toBe("2,5");
        const after = (await getTextBoxFormatting(page)).find(
            (b) => b.lang === LANG,
        )!;
        expect(
            after.lineSpacing,
            "Choosing the entry written 2,5 should give the text a line spacing of 2.5.",
        ).toBe(2.5);
        await closeFormatDialog(page);
    });
});
